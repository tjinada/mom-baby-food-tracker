/**
 * Unsaved work kept on the phone, so a meal half typed when the baby needs you is still there afterwards.
 * A draft is only ever on this device: it is not an entry and is never counted.
 */
const PREFIX = 'mbft-draft-';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface Stored<T> {
  savedAt: number;
  data: T;
}

export function loadDraft<T>(key: string): { data: T; savedAt: Date } | undefined {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return undefined;
    const s = JSON.parse(raw) as Stored<T>;
    if (Date.now() - s.savedAt > MAX_AGE_MS) {
      localStorage.removeItem(PREFIX + key);
      return undefined;
    }
    return { data: s.data, savedAt: new Date(s.savedAt) };
  } catch {
    return undefined;
  }
}

export function saveDraft<T>(key: string, data: T) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ savedAt: Date.now(), data } satisfies Stored<T>));
  } catch {
    /* storage full or blocked: a draft is a convenience */
  }
}

export function clearDraft(key: string) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}

/** Sent with each new entry so the server stores a repeated save (double tap, retry) once. */
export function newClientId(): string {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
