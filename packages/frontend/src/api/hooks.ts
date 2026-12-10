import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DaySummary, Entry, Food, Growth, RangeDay, Reaction, SavedMeal, Settings } from '@mbft/shared';
import { apiGet } from './client';
import { send } from '@/lib/offlineQueue';
import { dayRange } from '@/lib/dates';

export const keys = {
  settings: ['settings'] as const,
  foods: ['foods'] as const,
  saved: ['saved-meals'] as const,
  day: (d: string) => ['day', d] as const,
  days: ['days'] as const,
  entries: ['entries'] as const,
  reactions: ['reactions'] as const,
  entry: (id: string) => ['entry', id] as const,
  growth: ['growth'] as const,
  batches: ['batches'] as const,
};

export const useSettings = () => useQuery({ queryKey: keys.settings, queryFn: () => apiGet<Settings>('/settings') });
export const useFoods = () => useQuery({ queryKey: keys.foods, queryFn: () => apiGet<Food[]>('/foods'), staleTime: 60_000 });
export const useSavedMeals = () => useQuery({ queryKey: keys.saved, queryFn: () => apiGet<SavedMeal[]>('/meals/saved') });
export const useGrowth = () => useQuery({ queryKey: keys.growth, queryFn: () => apiGet<Growth[]>('/growth') });
export const useEntry = (id?: string) =>
  useQuery({ queryKey: keys.entry(id ?? ''), queryFn: () => apiGet<Entry>(`/entries/${id}`), enabled: !!id, gcTime: 0 });

export const useReaction = (id?: string) =>
  useQuery({ queryKey: ['reaction', id ?? ''], queryFn: () => apiGet<Reaction>(`/reactions/${id}`), enabled: !!id, gcTime: 0 });

export function useDay(date: string) {
  return useQuery({
    queryKey: keys.day(date),
    queryFn: () => {
      const { from, to } = dayRange(date);
      return apiGet<DaySummary>('/summary/day', { from: from.toISOString(), to: to.toISOString() });
    },
    staleTime: 10_000,
  });
}

export interface RangeData {
  target: number;
  showTarget: boolean;
  from: string;
  to: string;
  days: RangeDay[];
  /** The local date the server took as today, from the device's offset. */
  today?: string;
  allTime?: boolean;
  truncated?: boolean;
}
/** A period chosen in Insights. `days` and `all` end today; custom dates are both inclusive. */
export type RangeChoice = { kind: 'days'; days: number } | { kind: 'all' } | { kind: 'custom'; start: string; end: string };
/** Per-day totals for a chosen period, always through today so the current day stays available. `extraDay` asks for one more day at the start. */
export function useRangeChoice(choice: RangeChoice, extraDay = false) {
  const params: Record<string, unknown> =
    choice.kind === 'all' ? { all: 1 } : choice.kind === 'custom' ? { start: choice.start, end: choice.end } : { days: choice.days + (extraDay ? 1 : 0) };
  return useQuery({
    queryKey: [...keys.days, 'choice', params],
    queryFn: () => apiGet<RangeData>('/summary/range', { ...params, tzOffset: new Date().getTimezoneOffset() }),
    staleTime: 30_000,
    // Keep showing the previous period while the next one loads, so a slow or failed request does not blank the page
    placeholderData: (prev) => prev,
  });
}
/** Per-day totals for the `days` local days ending on `end` (YYYY-MM-DD, default today). */
export function useRange(days: number, end?: string) {
  return useQuery({
    queryKey: [...keys.days, days, end ?? 'today'],
    queryFn: () => apiGet<RangeData>('/summary/range', { days, tzOffset: new Date().getTimezoneOffset(), ...(end ? { end } : {}) }),
    staleTime: 30_000,
  });
}

/** Entries of the last `days` days, newest first: for recent amounts, recent foods and shortcuts. */
export function useRecentEntries(days = 14) {
  return useQuery({
    queryKey: [...keys.entries, 'recent', days],
    queryFn: () => apiGet<Entry[]>('/entries', { from: new Date(Date.now() - days * 864e5).toISOString(), to: new Date(Date.now() + 864e5).toISOString() }),
    staleTime: 30_000,
  });
}

export function useEntriesBetween(from: Date, to: Date, enabled = true) {
  return useQuery({
    queryKey: [...keys.entries, from.toISOString(), to.toISOString()],
    queryFn: () => apiGet<Entry[]>('/entries', { from: from.toISOString(), to: to.toISOString() }),
    enabled,
    staleTime: 30_000,
  });
}

export function useReactions(from: Date, to: Date) {
  return useQuery({
    queryKey: [...keys.reactions, from.toISOString(), to.toISOString()],
    queryFn: () => apiGet<Reaction[]>('/reactions', { from: from.toISOString(), to: to.toISOString() }),
    staleTime: 30_000,
  });
}

export interface Lookback {
  window: { min: number; max: number };
  from: string;
  to: string;
  /** Everything logged from the far edge of the window up to the reaction, newest first. */
  entries: Entry[];
}
export function useLookback(at: string, enabled = true) {
  return useQuery({ queryKey: ['lookback', at], queryFn: () => apiGet<Lookback>('/reactions/lookback', { at }), enabled });
}

/** Generic write that works offline; refreshes the day views afterwards. */
export function useWrite<TBody = unknown, TResult = unknown>(
  method: 'post' | 'put' | 'delete',
  url: string | ((body: TBody) => string),
  invalidate: ReadonlyArray<readonly unknown[]> = []
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TBody) => send<TResult>(method, typeof url === 'function' ? url(body) : url, method === 'delete' ? undefined : body),
    onSuccess: () => {
      for (const k of [['day'], keys.days, keys.entries, keys.reactions, ['lookback'], ...invalidate]) qc.invalidateQueries({ queryKey: k as unknown[] });
    },
  });
}

export type { Entry, Food, Reaction, SavedMeal, Settings };
