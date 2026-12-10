import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileDown } from 'lucide-react';
import { rangeStats } from '@mbft/shared';
import { useRangeChoice } from '@/api/hooks';
import { localDate } from '@/lib/dates';
import { EmptyState, PageHeader, Skeleton } from '@/components/ui';
import { Growth } from './insights/Growth';
import { Nutrition } from './insights/Nutrition';
import { Reactions } from './insights/Reactions';
import { RangeControl, UnderlineTabs, spanText, useInsightsScope, type Tab } from './insights/shared';

const PANEL = 'insights-panel';

export function InsightsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (['nutrition', 'reactions', 'growth'].includes(params.get('tab') ?? '') ? params.get('tab') : 'nutrition') as Tab;
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });
  const scope = useInsightsScope();

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Insights"
        right={
          <Link to="/insights/report" aria-label="Visit summary: preview and export" className="icon-btn -mr-2 text-primary-700" title="Visit summary">
            <FileDown className="h-5 w-5" aria-hidden />
          </Link>
        }
      />
      <div className="-mt-3">
        <UnderlineTabs
          label="Insights section"
          panelId={PANEL}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'nutrition', label: 'Nutrition' },
            { value: 'reactions', label: 'Reactions' },
            { value: 'growth', label: 'Growth' },
          ]}
        />
      </div>
      <div id={PANEL} role="tabpanel" aria-labelledby={`${PANEL}-tab-${tab}`} className="flex flex-col gap-4">
        {tab === 'nutrition' && <NutritionTab scope={scope} />}
        {tab === 'reactions' && <Reactions choice={scope.choice} onChoice={scope.setChoice} />}
        {tab === 'growth' && <Growth openAdd={params.get('add') === '1'} />}
      </div>
    </div>
  );
}

function NutritionTab({ scope }: { scope: ReturnType<typeof useInsightsScope> }) {
  const { choice, setChoice, includeToday, setIncludeToday } = scope;
  // A preset period is N full days: when today is left out, ask for one more day so N days remain before it
  const { data, isLoading, isError, refetch, isFetching, isPlaceholderData } = useRangeChoice(choice, choice.kind === 'days' && !includeToday);
  const today = data?.today ?? localDate();
  const hasToday = !!data?.days.some((d) => d.date === today);
  const days = useMemo(() => (data ? (includeToday ? data.days : data.days.filter((d) => d.date !== today)) : []), [data, includeToday, today]);
  const stats = useMemo(() => rangeStats(days), [days]);

  return (
    <>
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1" aria-live="polite">
            <p className="num text-[15px] font-semibold" data-scope-dates>
              {stats.from && stats.to ? spanText(stats.from, stats.to) : isLoading ? 'Loading…' : 'No days in this period'}
              {choice.kind === 'all' && data ? ' · all time' : ''}
            </p>
            <p className="num text-[13px] text-slate-600" data-scope-coverage>
              {data ? `${stats.loggedDays} of ${stats.days} days logged${data.truncated ? ' · limited to the last two years' : ''}` : ' '}
            </p>
          </div>
          <RangeControl choice={choice} onChange={setChoice} />
        </div>
        {hasToday && (
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[13px] text-slate-700">
            <input type="checkbox" role="switch" className="peer sr-only" checked={includeToday} onChange={(e) => setIncludeToday(e.target.checked)} />
            <span aria-hidden className="relative h-6 w-10 shrink-0 rounded-full bg-slate-300 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-primary-600 peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-primary-500 peer-focus-visible:ring-offset-2" />
            <span>
              <span className="font-semibold text-slate-900">Include today</span> · {includeToday ? 'today counts in every figure below, and may not be finished' : 'today is left out of the figures below'}
            </span>
          </label>
        )}
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-56 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
        </div>
      ) : isError || !data ? (
        <EmptyState title="Insights could not be loaded" actions={<button type="button" className="btn-secondary" disabled={isFetching} onClick={() => refetch()}>Try again</button>}>
          Check the connection to your server. Your period and settings are kept.
        </EmptyState>
      ) : (
        <div className={`flex flex-col gap-4 ${isPlaceholderData ? 'opacity-60' : ''}`} aria-busy={isPlaceholderData || undefined}>
          <Nutrition days={days} allDays={data.days} today={today} target={data.showTarget ? data.target : undefined} includeToday={includeToday} canExcludeToday={hasToday} />
        </div>
      )}
    </>
  );
}
