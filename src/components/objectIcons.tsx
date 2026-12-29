import {
  ArrowDownAZ,
  ArrowRightLeft,
  CalendarClock,
  Binary,
  Braces,
  Calendar,
  Database,
  Eye,
  Hash,
  KeyRound,
  Layers,
  Link2,
  ListOrdered,
  Package,
  Shapes,
  ShieldCheck,
  SquareFunction,
  Table2,
  ToggleLeft,
  Type,
  Workflow,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import duckdbLogo from '../assets/providers/duckdb.svg';
import mariadbLogo from '../assets/providers/mariadb.svg';
import mysqlLogo from '../assets/providers/mysql.svg';
import oracleLogo from '../assets/providers/oracle.svg';
import salesforceLogo from '../assets/providers/salesforce.svg';
import postgresLogo from '../assets/providers/postgresql.svg';
import sqlServerLogo from '../assets/providers/sql-server.svg';
import sqliteLogo from '../assets/providers/sqlite.svg';
import type { ObjectKind, Provider, ValueKind } from '../lib/types';

/**
 * Icône et couleur de chaque sorte d'objet : l'arborescence se lit d'un coup d'œil (tables
 * en bleu, vues en cyan, déclencheurs en orange, packages en rouge…). Les couleurs sont des
 * variables du thème (`--ft-*`, styles/themes.css).
 */
export const OBJECT_ICONS: Record<ObjectKind | 'schema', { icon: LucideIcon; color: string }> = {
  schema: { icon: Database, color: 'var(--ft-yellow)' },
  table: { icon: Table2, color: 'var(--ft-blue)' },
  view: { icon: Eye, color: 'var(--ft-cyan)' },
  'materialized-view': { icon: Layers, color: 'var(--ft-green)' },
  column: { icon: Type, color: 'var(--ft-grey)' },
  index: { icon: ArrowDownAZ, color: 'var(--ft-yellow)' },
  'primary-key': { icon: KeyRound, color: 'var(--ft-yellow)' },
  'foreign-key': { icon: Link2, color: 'var(--ft-purple)' },
  constraint: { icon: ShieldCheck, color: 'var(--ft-green)' },
  trigger: { icon: Zap, color: 'var(--ft-orange)' },
  function: { icon: SquareFunction, color: 'var(--ft-purple)' },
  procedure: { icon: Workflow, color: 'var(--ft-pink)' },
  package: { icon: Package, color: 'var(--ft-red)' },
  sequence: { icon: ListOrdered, color: 'var(--ft-green)' },
  type: { icon: Shapes, color: 'var(--ft-cyan)' },
  synonym: { icon: ArrowRightLeft, color: 'var(--ft-grey)' },
  event: { icon: CalendarClock, color: 'var(--ft-orange)' },
  job: { icon: CalendarClock, color: 'var(--ft-purple)' },
};

export function ObjectIcon({ kind, size = 15 }: { kind: ObjectKind | 'schema'; size?: number }) {
  const { icon: Icon, color } = OBJECT_ICONS[kind];
  return <Icon size={size} style={{ color }} className="object-icon" aria-hidden />;
}

/** Icône d'une colonne selon son type (clé primaire en premier). */
const COLUMN_ICONS: Record<ValueKind, { icon: LucideIcon; color: string }> = {
  number: { icon: Hash, color: 'var(--ft-blue)' },
  text: { icon: Type, color: 'var(--ft-grey)' },
  bool: { icon: ToggleLeft, color: 'var(--ft-green)' },
  date: { icon: Calendar, color: 'var(--ft-orange)' },
  binary: { icon: Binary, color: 'var(--ft-red)' },
  json: { icon: Braces, color: 'var(--ft-purple)' },
  other: { icon: Type, color: 'var(--ft-grey)' },
};

/** Famille d'un type déclaré (varchar(40), NUMBER(10,2), timestamptz…). */
export function typeKind(dataType: string): ValueKind {
  const type = dataType.toLowerCase();
  if (/int|num|dec|real|float|double|money|serial|number/.test(type)) return 'number';
  if (/bool|bit\b/.test(type)) return 'bool';
  if (/date|time|interval/.test(type)) return 'date';
  if (/json|xml/.test(type)) return 'json';
  if (/blob|bytea|binary|raw|image/.test(type)) return 'binary';
  return 'text';
}

export function ColumnIcon({
  dataType,
  primaryKey,
  size = 14,
}: {
  dataType: string;
  primaryKey?: boolean;
  size?: number;
}) {
  const { icon: Icon, color } = primaryKey
    ? OBJECT_ICONS['primary-key']
    : COLUMN_ICONS[typeKind(dataType)];
  return <Icon size={size} style={{ color }} className="object-icon" aria-hidden />;
}

/** Couleurs des connexions (repère visuel des onglets). */
export const CONNECTION_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'grey',
] as const;

export const connectionColor = (color: string | null | undefined) =>
  color ? `var(--tg-${color})` : undefined;

/** Logos des bases (voir src/assets/providers/README.md pour leur origine et leur licence). */
const PROVIDER_LOGOS: Record<Provider, string> = {
  sqlite: sqliteLogo,
  postgres: postgresLogo,
  'sql-server': sqlServerLogo,
  mysql: mysqlLogo,
  mariadb: mariadbLogo,
  duckdb: duckdbLogo,
  oracle: oracleLogo,
  salesforce: salesforceLogo,
};

/**
 * Logo d'une base. En petit (onglets, menus), le logo seul ; en grand (accueil, fenêtre de
 * connexion), posé sur une tuile aux couleurs du thème pour rester lisible en clair comme en
 * sombre.
 */
export function ProviderBadge({ provider, size = 22 }: { provider: Provider; size?: number }) {
  const tile = size >= 26;
  return (
    <span
      className={`provider-badge${tile ? ' tile' : ''}`}
      // Marge en pixels : un pourcentage serait relatif au conteneur, pas à la tuile.
      style={
        {
          width: size,
          height: size,
          borderRadius: size * 0.26,
          '--logo-pad': `${Math.round(size * 0.17)}px`,
        } as React.CSSProperties
      }
      aria-hidden
    >
      <img src={PROVIDER_LOGOS[provider]} alt="" draggable={false} />
    </span>
  );
}
