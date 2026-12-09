import { useSyncExternalStore } from 'react';
import { localDate } from './dates';

/**
 * The day being looked at on Today, shared so the Log button and every logging screen it opens
 * keep that day. A plain module store: small enough not to need a state library.
 */
let selected = localDate();
let quickLogOpen = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const getSelectedDate = () => selected;
export function setSelectedDate(d: string) {
  if (d === selected) return;
  selected = d;
  emit();
}
export const useSelectedDate = () => useSyncExternalStore(subscribe, () => selected);

export function setQuickLogOpen(open: boolean) {
  if (open === quickLogOpen) return;
  quickLogOpen = open;
  emit();
}
export const useQuickLogOpen = () => useSyncExternalStore(subscribe, () => quickLogOpen);

/** "?date=2026-12-06" for links into logging screens, empty when the selected day is today. */
export function dateQuery(prefix: '?' | '&', date: string = selected): string {
  return date === localDate() ? '' : `${prefix}date=${date}`;
}
