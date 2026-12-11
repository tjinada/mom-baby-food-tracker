import { Link, useSearchParams } from 'react-router-dom';
import { FileDown } from 'lucide-react';
import { PageHeader } from '@/components/ui';
import { Growth } from './insights/Growth';
import { NutritionTab } from './insights/Nutrition';
import { Reactions } from './insights/Reactions';
import { UnderlineTabs, useInsightsScope, type Tab } from './insights/shared';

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
          <Link to="/insights/report" className="-mr-1 flex min-h-[44px] items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-primary-700 hover:bg-slate-100" title="Preview and export the period you are looking at">
            <FileDown className="h-5 w-5" aria-hidden /> Visit summary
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
      <div id={PANEL} role="tabpanel" aria-labelledby={`${PANEL}-tab-${tab}`} className={tab === 'nutrition' ? 'flex flex-col gap-3' : 'flex flex-col gap-4'}>
        {tab === 'nutrition' && <NutritionTab scope={scope} />}
        {tab === 'reactions' && <Reactions choice={scope.choice} onChoice={scope.setChoice} />}
        {tab === 'growth' && <Growth openAdd={params.get('add') === '1'} />}
      </div>
    </div>
  );
}
