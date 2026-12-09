import { Link } from 'react-router-dom';
import { AlertTriangle, Milk, Soup, Utensils } from 'lucide-react';
import { PageHeader } from '@/components/ui';

const ITEMS = [
  { to: '/log/meal?who=baby', icon: Soup, title: 'Baby meal', sub: 'Solids, cereal, formula, pouches', color: 'text-primary-600' },
  { to: '/log/nursing', icon: Milk, title: 'Nursing', sub: 'Side and minutes', color: 'text-primary-600' },
  { to: '/log/meal?who=mom', icon: Utensils, title: 'Mom meal', sub: 'What mom ate, for reaction patterns', color: 'text-mom-600' },
  { to: '/log/reaction', icon: AlertTriangle, title: 'Reaction', sub: 'Rash, fussiness, stool changes…', color: 'text-red-700' },
];

export function LogHubPage() {
  return (
    <div className="flex flex-col gap-3">
      <PageHeader title="Log" />
      {ITEMS.map(({ to, icon: Icon, title, sub, color }) => (
        <Link key={to} to={to} className="card flex items-center gap-4 p-4 hover:ring-primary-300">
          <Icon className={`h-7 w-7 ${color}`} />
          <span>
            <span className="block font-semibold">{title}</span>
            <span className="block text-sm text-slate-600">{sub}</span>
          </span>
        </Link>
      ))}
    </div>
  );
}
