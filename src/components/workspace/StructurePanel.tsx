import {
  Braces,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleAlert,
  Columns3,
  Database,
  Equal,
  GitBranch,
  GitFork,
  Hash,
  Layers,
  ListFilter,
  ListTree,
  Package,
  Repeat,
  Search,
  SquareFunction,
  Table2,
  Variable,
  Workflow,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { editorOf } from '../../lib/editors';
import {
  filterOutline,
  outline,
  outlinePath,
  type OutlineKind,
  type OutlineNode,
} from '../../lib/sql/outline';
import type { Dialect } from '../../lib/sql/dialect';
import { useSheetValue } from '../../store/tabs';
import { EditorView } from '@codemirror/view';
import { Empty } from '../ui';

const ICONS: Partial<Record<OutlineKind, LucideIcon>> = {
  package: Package,
  'package-body': Package,
  type: Package,
  procedure: Workflow,
  function: SquareFunction,
  trigger: Zap,
  parameter: Hash,
  variable: Variable,
  constant: Variable,
  cursor: Database,
  exception: CircleAlert,
  'type-decl': Braces,
  block: Layers,
  if: GitBranch,
  elsif: GitBranch,
  else: GitBranch,
  loop: Repeat,
  case: GitFork,
  when: GitFork,
  handler: CircleAlert,
  exceptions: CircleAlert,
  sql: Database,
  statement: Database,
  cte: Layers,
  select: Columns3,
  column: Columns3,
  from: Table2,
  table: Table2,
  join: GitFork,
  on: ListFilter,
  where: ListFilter,
  condition: Equal,
  having: ListFilter,
};

/** Clé stable d'un nœud : chemin des libellés (les positions changent à la frappe). */
const keyOf = (parent: string, n: OutlineNode, index: number) =>
  `${parent}/${n.kind}:${n.label}#${index}`;

/** Les grands nœuds placent le curseur à leur début ; les petits sont sélectionnés en entier. */
const SELECT_UP_TO = 400;

/**
 * Panneau « Structure » (comme l'Outline de DBeaver) : structure de la feuille active —
 * unités PL/SQL, membres, déclarations, blocs et conditions, ou clauses d'une requête —, le
 * nœud sous le curseur surligné ; un clic y place le curseur (`lib/sql/outline.ts`).
 */
export function StructurePanel({
  tabId,
  sheetId,
  dialect,
  editable,
}: {
  tabId: string;
  sheetId: string;
  dialect: Dialect;
  /** Feuille d'éditeur SQL (pas un diagramme, un concepteur, un runbook…). */
  editable: boolean;
}) {
  const t = useT();
  const text = useSheetValue(tabId, sheetId, (s) => s.sql) ?? '';
  const head = useSheetValue(tabId, sheetId, (s) => s.selection?.[1] ?? 0) ?? 0;
  // Astuce React : `useDeferredValue` laisse la frappe prioritaire ; la structure suit dès
  // que l'éditeur a la main libre (gros packages).
  const deferred = useDeferredValue(text);
  const tree = useMemo(
    () => (editable ? outline(deferred, dialect) : []),
    [deferred, dialect, editable],
  );
  const [query, setQuery] = useState('');
  const shown = useMemo(() => filterOutline(tree, query), [tree, query]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const path = useMemo(() => outlinePath(tree, head), [tree, head]);
  const current = path.at(-1);
  const listRef = useRef<HTMLDivElement>(null);

  // Nœud courant gardé visible dans la liste.
  useEffect(() => {
    listRef.current?.querySelector('.structure-row.current')?.scrollIntoView({ block: 'nearest' });
  }, [current?.from, current?.to]);

  const go = (n: OutlineNode) => {
    const view = editorOf(sheetId);
    if (!view) return;
    const head = n.to - n.from <= SELECT_UP_TO ? n.to : n.from;
    view.dispatch({
      selection: { anchor: n.from, head },
      effects: EditorView.scrollIntoView(n.from, { y: 'center' }),
    });
    view.focus();
  };

  const allKeys = (nodes: OutlineNode[], parent = '', out: string[] = []) => {
    nodes.forEach((n, i) => {
      const key = keyOf(parent, n, i);
      if (n.children.length) out.push(key);
      allKeys(n.children, key, out);
    });
    return out;
  };

  if (!editable) return <Empty icon={<ListTree size={26} />} title={t('structure.unavailable')} />;

  const render = (nodes: OutlineNode[], depth: number, parent: string): ReactNode =>
    nodes.map((n, i) => {
      const key = keyOf(parent, n, i);
      const Icon = ICONS[n.kind] ?? Braces;
      const open = !collapsed.has(key) || !!query;
      const isCurrent =
        n === current ||
        (current && n.from === current.from && n.to === current.to && n.kind === current.kind);
      const onPath = path.some((p) => p.from === n.from && p.to === n.to && p.kind === n.kind);
      return (
        <div key={key}>
          <div
            className={`structure-row kind-${n.kind}${isCurrent ? ' current' : onPath ? ' on-path' : ''}`}
            style={{ paddingLeft: 6 + depth * 14 }}
          >
            {n.children.length ? (
              <button
                type="button"
                className="structure-toggle"
                aria-label={t(open ? 'structure.collapse' : 'structure.expand')}
                onClick={() =>
                  setCollapsed((c) => {
                    const next = new Set(c);
                    if (next.has(key)) next.delete(key);
                    else next.add(key);
                    return next;
                  })
                }
              >
                <ChevronRight size={12} className={`tree-chevron${open ? ' open' : ''}`} />
              </button>
            ) : (
              <span className="structure-toggle" />
            )}
            <button
              type="button"
              className="structure-label"
              title={n.detail ? `${n.label} : ${n.detail}` : n.label}
              onClick={() => go(n)}
            >
              <Icon size={13} className="structure-icon" />
              <span className="ellipsis">{n.label}</span>
              {n.detail && <span className="structure-detail ellipsis">{n.detail}</span>}
            </button>
          </div>
          {open && n.children.length > 0 && render(n.children, depth + 1, key)}
        </div>
      );
    });

  return (
    <div className="structure-panel">
      <div className="structure-head">
        <div className="structure-search">
          <Search size={13} />
          <input
            value={query}
            placeholder={t('structure.filter')}
            aria-label={t('structure.filter')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button
          type="button"
          className="icon-btn small"
          title={t('structure.expandAll')}
          aria-label={t('structure.expandAll')}
          onClick={() => setCollapsed(new Set())}
        >
          <ChevronsUpDown size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('structure.collapseAll')}
          aria-label={t('structure.collapseAll')}
          onClick={() => setCollapsed(new Set(allKeys(tree)))}
        >
          <ChevronsDownUp size={14} />
        </button>
      </div>
      <div className="structure-list" ref={listRef}>
        {shown.length === 0 ? (
          <p className="faint structure-empty">
            {t(query ? 'structure.noMatch' : 'structure.empty')}
          </p>
        ) : (
          render(shown, 0, '')
        )}
      </div>
    </div>
  );
}
