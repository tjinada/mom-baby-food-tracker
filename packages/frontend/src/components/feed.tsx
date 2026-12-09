import { AlertTriangle, Baby, Milk, Scale, Soup, Utensils, type LucideIcon } from 'lucide-react';
import type { FeedKind } from '@mbft/shared';
import { cn } from '@/lib/utils';

/** One look for each kind of record everywhere it appears: an icon, a colour and a word. */
export type RecordKind = FeedKind | 'reaction' | 'weight';

export const KIND: Record<RecordKind, { label: string; icon: LucideIcon; text: string; bg: string; bar: string }> = {
  breast_milk: { label: 'Breast milk', icon: Milk, text: 'text-milk', bg: 'bg-milk/15', bar: 'bg-milk' },
  formula: { label: 'Formula', icon: Milk, text: 'text-formula', bg: 'bg-formula/15', bar: 'bg-formula' },
  nursing: { label: 'Nursing', icon: Baby, text: 'text-milk', bg: 'bg-milk/15', bar: 'bg-milk' },
  solid: { label: 'Solids', icon: Soup, text: 'text-solid', bg: 'bg-solid/15', bar: 'bg-solid' },
  mom: { label: 'Mom', icon: Utensils, text: 'text-momc', bg: 'bg-momc/15', bar: 'bg-momc' },
  reaction: { label: 'Reaction', icon: AlertTriangle, text: 'text-rx', bg: 'bg-rx/15', bar: 'bg-rx' },
  weight: { label: 'Weight', icon: Scale, text: 'text-milk', bg: 'bg-milk/15', bar: 'bg-milk' },
};

export function KindIcon({ kind, size = 'md', className }: { kind: RecordKind; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const k = KIND[kind];
  const Icon = k.icon;
  const box = size === 'sm' ? 'h-8 w-8 rounded-lg' : size === 'lg' ? 'h-11 w-11 rounded-xl' : 'h-10 w-10 rounded-xl';
  return (
    <span aria-hidden className={cn('flex shrink-0 items-center justify-center', box, k.bg, k.text, className)}>
      <Icon className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} strokeWidth={2} />
    </span>
  );
}
