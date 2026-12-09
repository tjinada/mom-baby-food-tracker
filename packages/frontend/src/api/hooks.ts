import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DaySummary, Entry, Food, Growth, Reaction, SavedMeal, Settings } from '@mbft/shared';
import { apiGet } from './client';
import { send } from '@/lib/offlineQueue';
import { dayRange } from '@/lib/dates';

export const keys = {
  settings: ['settings'] as const,
  foods: ['foods'] as const,
  saved: ['saved-meals'] as const,
  day: (d: string) => ['day', d] as const,
  days: ['days'] as const,
  entry: (id: string) => ['entry', id] as const,
  growth: ['growth'] as const,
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

export function useLastDays(days = 7) {
  return useQuery({
    queryKey: [...keys.days, days],
    queryFn: () =>
      apiGet<{ target: number; days: Array<{ date: string; kcal: number }> }>('/summary/days', {
        days,
        tzOffset: new Date().getTimezoneOffset(),
      }),
    staleTime: 30_000,
  });
}

export function useLookback(at: string) {
  return useQuery({
    queryKey: ['lookback', at],
    queryFn: () => apiGet<{ window: { min: number; max: number }; entries: Entry[] }>('/reactions/lookback', { at }),
  });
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
      for (const k of [['day'], keys.days, ...invalidate]) qc.invalidateQueries({ queryKey: k as unknown[] });
    },
  });
}

export type { Entry, Food, Reaction, SavedMeal, Settings };
