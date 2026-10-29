// Icônes des snippets : liste proposée (`lucide:<nom>`) ou emoji (`components/snippetIcons.tsx`).

import {
  Bookmark,
  Braces,
  Bug,
  Calendar,
  ChartColumn,
  Clock,
  Database,
  FileText,
  Filter,
  Flag,
  Gauge,
  KeyRound,
  Layers,
  Lock,
  Mail,
  Package,
  Search,
  ShieldCheck,
  Sigma,
  Sparkles,
  Star,
  Table2,
  Trash2,
  Users,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';

/** Icônes proposées pour un snippet (`lucide:<nom>`), dans l'ordre du choix. */
export const SNIPPET_ICONS = {
  braces: Braces,
  database: Database,
  table: Table2,
  search: Search,
  filter: Filter,
  sigma: Sigma,
  chart: ChartColumn,
  calendar: Calendar,
  clock: Clock,
  users: Users,
  key: KeyRound,
  lock: Lock,
  shield: ShieldCheck,
  gauge: Gauge,
  zap: Zap,
  bug: Bug,
  wrench: Wrench,
  trash: Trash2,
  package: Package,
  layers: Layers,
  file: FileText,
  mail: Mail,
  star: Star,
  flag: Flag,
  bookmark: Bookmark,
  sparkles: Sparkles,
} satisfies Record<string, LucideIcon>;

export type SnippetIconName = keyof typeof SNIPPET_ICONS;

const LUCIDE = 'lucide:';

/** Icône d'une valeur `lucide:<nom>`, sinon `undefined` (emoji ou rien). */
export const lucideIcon = (icon: string | null | undefined) =>
  icon?.startsWith(LUCIDE)
    ? (SNIPPET_ICONS as Record<string, LucideIcon>)[icon.slice(LUCIDE.length)]
    : undefined;

export const lucideValue = (name: string) => `${LUCIDE}${name}`;

/** Premier caractère visible d'un texte (un emoji composé compte pour un). */
export function firstGrapheme(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  for (const { segment } of segmenter.segment(trimmed)) return segment;
  return '';
}
