import axios from 'axios';
import { apiClient, type ApiResponse } from '@/api/client';

/**
 * Writes made with no connection are kept here and sent when the phone is back online,
 * so a 3 AM feed with bad signal is never lost.
 */
interface Pending {
  id: string;
  method: 'post' | 'put' | 'delete';
  url: string;
  body?: unknown;
  queuedAt: string;
}

const KEY = 'mbft-offline-queue';
const listeners = new Set<(n: number) => void>();

function read(): Pending[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
}
function write(items: Pending[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  listeners.forEach((l) => l(items.length));
}

export function pendingCount(): number {
  return read().length;
}
export function onQueueChange(fn: (n: number) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function isNetworkError(e: unknown): boolean {
  return axios.isAxiosError(e) && !e.response;
}

export type SendResult<T> = { queued: false; data: T } | { queued: true };

/** Send a write. If there is no connection, queue it and resolve with { queued: true }. */
export async function send<T>(method: Pending['method'], url: string, body?: unknown): Promise<SendResult<T>> {
  if (navigator.onLine) {
    try {
      const res = await apiClient.request<ApiResponse<T>>({ method, url, data: body });
      return { queued: false, data: res.data?.data };
    } catch (e) {
      if (!isNetworkError(e)) throw e;
    }
  }
  write([...read(), { id: crypto.randomUUID(), method, url, body, queuedAt: new Date().toISOString() }]);
  return { queued: true };
}

let flushing = false;
/** Try to send everything queued. Returns how many were sent. */
export async function flushQueue(): Promise<number> {
  if (flushing || !navigator.onLine) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const item of read()) {
      try {
        await apiClient.request({ method: item.method, url: item.url, data: item.body });
      } catch (e) {
        if (isNetworkError(e)) break; // still offline, keep the rest
        console.error('Dropping queued write the server rejected', item, e);
      }
      write(read().filter((x) => x.id !== item.id));
      sent++;
    }
  } finally {
    flushing = false;
  }
  return sent;
}
