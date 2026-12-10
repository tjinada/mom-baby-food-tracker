import axios from 'axios';

export const apiClient = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
});

export interface ApiResponse<T> {
  status: 'success' | 'error';
  data: T;
  message?: string;
}

export async function apiGet<T>(url: string, params?: Record<string, unknown>): Promise<T> {
  const res = await apiClient.get<ApiResponse<T>>(url, { params });
  return res.data.data;
}

export function getErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: string; errors?: Array<{ field: string; message: string }> } | undefined;
    if (data?.errors?.length) return `${data.message}: ${data.errors.map((e) => `${e.field} ${e.message}`).join(', ')}`;
    if (data?.message) return data.message;
    // No message from the app itself: the answer came from a proxy in front of it (Cloudflare, a tunnel) or not at all
    const status = error.response?.status;
    if (status === 502 || status === 504 || (status !== undefined && status >= 520 && status <= 524)) {
      return `The connection to your server dropped before it could answer (${status}). Nothing was saved or lost: try again. If it keeps happening, the server may be restarting.`;
    }
    if (status === 413) return 'That was too large to send. Try fewer or smaller photos.';
    return error.message || 'Something went wrong';
  }
  if (error instanceof Error) return error.message;
  return 'Something went wrong';
}
