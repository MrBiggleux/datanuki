import { Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { sessionIdOf } from '../../lib/diagramActions';
import { autoLayout, bounds, nodeHeight } from '../../lib/diagram/layout';
import type { DiagramNode, Provider, Relation, SchemaInfo, TableColumns } from '../../lib/types';
import { EMPTY_TREE, useTree } from '../../store/tree';
import { ObjectIcon } from '../objectIcons';
import { Spinner } from '../ui';

const NO_SCHEMAS: SchemaInfo[] = [];

/**
 * Choix des tables et vues d'un schéma sur le diagramme : cochées si déjà présentes ;
 * les nouvelles sont disposées à droite des tables existantes.
 */
export function AddTablesPanel({
  tabId,
  nodes,
  defaultSchema,
  onApply,
  onClose,
}: {
  tabId: string;
  provider: Provider;
  nodes: DiagramNode[];
  defaultSchema: string;
  onApply: (nodes: DiagramNode[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const schemas = useTree((s) => (s.byTab[tabId] ?? EMPTY_TREE).schemas?.items ?? NO_SCHEMAS);
  const [schema, setSchema] = useState(defaultSchema);
  const [items, setItems] = useState<TableColumns[] | null>(null);
  const [relations, setRelations] = useState<Relation[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');

  useEffect(() => {
    const sessionId = sessionIdOf(tabId);
    if (!sessionId || !schema) return;
    let cancelled = false;
    void Promise.all([
      backend.completion(sessionId, schema),
      backend.relations(sessionId, schema).catch(() => []),
    ]).then(([tables, keys]) => {
      if (cancelled) return;
      setItems(tables);
      setRelations(keys);
      setChecked(new Set(nodes.filter((n) => n.schema === schema).map((n) => n.name)));
    });
    return () => {
      cancelled = true;
    };
    // Les tables cochées sont relues seulement au changement de schéma.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, schema]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (items ?? []).filter((i) => !q || i.table.toLowerCase().includes(q));
  }, [items, filter]);

  const toggle = (name: string) =>
    setChecked((set) => {
      const next = new Set(set);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const apply = () => {
    const kept = nodes.filter((n) => n.schema !== schema || checked.has(n.name));
    const present = new Set(kept.filter((n) => n.schema === schema).map((n) => n.name));
    const added = (items ?? []).filter((i) => checked.has(i.table) && !present.has(i.table));
    // Nouvelles tables : disposées entre elles, à droite de l'existant.
    const box = bounds(kept.map((n) => ({ x: n.x, y: n.y, height: nodeHeight(8) })));
    const left = kept.length ? box.x + box.width + 120 : 0;
    const positions = autoLayout(
      added.map((i) => ({ id: i.table, height: nodeHeight(i.columns.length) })),
      relations.map((r) => [r.table, r.refTable] as [string, string]),
    );
    onApply([
      ...kept,
      ...added.map((i): DiagramNode => ({
        schema,
        name: i.table,
        kind: i.kind === 'table' ? 'table' : 'view',
        x: left + positions[i.table].x,
        y: (kept.length ? box.y : 0) + positions[i.table].y,
      })),
    ]);
  };

  return (
    <div className="add-tables">
      <div className="add-tables-head">
        <strong>{t('diagram.add.title')}</strong>
        <button
          type="button"
          className="icon-btn small"
          onClick={onClose}
          aria-label={t('common.close')}
        >
          <X size={14} />
        </button>
      </div>
      <div className="add-tables-filters">
        <select
          className="select"
          value={schema}
          onChange={(e) => {
            // Astuce React : l'état dérivé se remet à zéro dans le gestionnaire, pas dans l'effet.
            setItems(null);
            setSchema(e.target.value);
          }}
        >
          {(schemas.length ? schemas.filter((s) => !s.isSystem) : [{ name: schema }]).map((s) => (
            <option key={s.name} value={s.name}>
              {s.name}
            </option>
          ))}
        </select>
        <label className="tree-filter">
          <Search size={13} />
          <input
            value={filter}
            placeholder={t('diagram.add.search')}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
      </div>
      <div className="add-tables-list">
        {items === null ? (
          <div className="add-tables-loading">
            <Spinner size={14} />
          </div>
        ) : (
          visible.map((i) => (
            <label key={i.table} className="add-tables-item">
              <input
                type="checkbox"
                checked={checked.has(i.table)}
                onChange={() => toggle(i.table)}
              />
              <ObjectIcon kind={i.kind === 'table' ? 'table' : 'view'} size={14} />
              <span className="ellipsis">{i.table}</span>
              <span className="tree-count">{i.columns.length}</span>
            </label>
          ))
        )}
      </div>
      <div className="add-tables-actions">
        <button
          type="button"
          className="btn small ghost"
          onClick={() => setChecked(new Set(visible.map((i) => i.table)))}
        >
          {t('diagram.add.all')}
        </button>
        <button type="button" className="btn small ghost" onClick={() => setChecked(new Set())}>
          {t('diagram.add.none')}
        </button>
        <span className="grow" />
        <button type="button" className="btn small primary" disabled={!items} onClick={apply}>
          {t('diagram.add.apply')}
        </button>
      </div>
    </div>
  );
}
