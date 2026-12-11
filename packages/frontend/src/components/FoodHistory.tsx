import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { itemAllergenStatus, type Entry, type Food, type Who } from '@mbft/shared';
import { apiGet } from '@/api/client';
import { setSelectedDate } from '@/lib/appState';
import { formatDate, formatTime, localDate } from '@/lib/dates';
import { qtyText } from '@/lib/format';
import { AllergenChips, EmptyState, Segmented, Sheet, Skeleton } from './ui';

const STATUS = { checked: 'checked', guessed: 'suggested, not checked', unsure: 'marked not sure', not_recorded: 'status not recorded' } as const;

function title(e: Entry): string {
  if (e.label) return e.label;
  const names = e.items.map((i) => i.foodName.split(',')[0]);
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3} more` : names.join(', ');
}

/**
 * Every logged meal that used one food, newest first, found by the food's id so a rename does not hide older meals.
 * It lists what was recorded, as it was recorded then. It does not rank foods or say what caused anything.
 */
export function FoodHistorySheet({ food, onClose }: { food?: Food; onClose: () => void }) {
  const navigate = useNavigate();
  const [who, setWho] = useState<Who | 'all'>('all');
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['food-history', food?._id ?? ''],
    queryFn: () => apiGet<Entry[]>(`/entries/food/${food!._id}`),
    enabled: !!food,
    staleTime: 15_000,
  });
  const rows = (data ?? []).filter((e) => who === 'all' || e.who === who);
  const last = data?.[0];

  return (
    <Sheet open={!!food} onClose={onClose} title="Food history" subtitle={food ? `Meals logged with ${food.name}` : undefined}>
      {food && (
        <div className="flex flex-col gap-3" data-food-history>
          {isLoading ? (
            <Skeleton className="h-40 rounded-2xl" />
          ) : isError || !data ? (
            <EmptyState title="The history could not be loaded" actions={<button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button>}>Check the connection to your server.</EmptyState>
          ) : (
            <>
              <div className="card flex flex-wrap items-baseline justify-between gap-2 p-3">
                <p className="text-[15px] font-semibold" role="status">{data.length} recorded meal{data.length === 1 ? '' : 's'}</p>
                {last && <p className="num text-[13px] text-slate-600">Last: {formatDate(localDate(new Date(last.time)), { month: 'short', day: 'numeric' })}</p>}
              </div>
              {data.length > 0 && <Segmented label="Whose meals" value={who} onChange={setWho} options={[{ value: 'all', label: 'All' }, { value: 'baby', label: 'Baby' }, { value: 'mom', label: 'Mom' }]} />}
              {rows.length === 0 ? (
                <p className="text-sm text-slate-700">{data.length === 0 ? 'No logged meal uses this food yet. A meal where it was typed by name without being matched to this food is not listed.' : 'No meals for this filter.'}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {rows.map((e) => {
                    const it = e.items.find((i) => i.foodId === food._id)!;
                    const date = localDate(new Date(e.time));
                    return (
                      <li key={e._id}>
                        <button type="button" className="card flex min-h-[64px] w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-100" aria-label={`${formatDate(date, { month: 'long', day: 'numeric' })}, ${formatTime(e.time)}: ${title(e)}. Open that day`} onClick={() => { setSelectedDate(date); onClose(); navigate('/'); }}>
                          <span className="min-w-0 flex-1">
                            <span className="num block text-[13px] text-slate-600">{formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' })} · {formatTime(e.time)}</span>
                            <span className="block break-words text-[15px] font-semibold leading-snug">{title(e)}</span>
                            <span className="block text-[13px] text-slate-600">
                              {e.who === 'mom' ? 'Mom · amount not recorded' : `Baby · ${qtyText(it.qty, it.unit)} went into the food, before the share eaten`}
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[13px] text-slate-600">
                              {it.allergens.length ? <AllergenChips allergens={it.allergens} tone={itemAllergenStatus(it) === 'checked' ? 'confirmed' : 'inferred'} detail /> : `No allergen tags, ${STATUS[itemAllergenStatus(it)]}`}
                            </span>
                          </span>
                          <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="hint">Recorded meals only, with the tags as they were when each was logged. Days with nothing logged are gaps, not days without this food. Timing does not establish a cause: review any concern with your clinician.</p>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
