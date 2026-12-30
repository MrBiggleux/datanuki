import { ArrowLeft, ArrowUpRight, FilePlus2, Link2, TriangleAlert, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAnimations } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { linkTarget, useRelations, type LinkTarget } from '../../hooks/useResultLinks';
import { lookupStatement, resultLinks } from '../../lib/foreignKeys';
import type { CellValue, ColumnMeta, Provider, Row } from '../../lib/types';
import { connectionById } from '../../store/connections';
import { useSessions } from '../../store/sessions';
import { tabById, useTabs } from '../../store/tabs';
import { errorText } from '../../store/toasts';
import { Spinner } from '../ui';
import { visibleBottom, visibleTop } from '../../store/softKeyboard';

/** Base de l'onglet (fournisseur), ou `undefined` sans connexion. */
const providerOf = (tabId: string) => {
  const id = tabById(tabId)?.connectionId;
  return id ? connectionById(id)?.provider : undefined;
};

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'done'; columns: ColumnMeta[]; row: Row | null };

/** Lit l'enregistrement référencé dans la session de l'onglet (une ligne au plus). */
async function lookup(tabId: string, sql: string): Promise<Loaded> {
  try {
    const info = await useSessions.getState().ensure(tabId);
    if (!info) return { status: 'error', error: null };
    const outcome = await backend.execute(info.sessionId, sql, 1);
    if (outcome.resultId) void backend.releaseResult(outcome.resultId);
    return { status: 'done', columns: outcome.columns, row: outcome.firstRows[0] ?? null };
  } catch (error) {
    return { status: 'error', error };
  }
}

const cellText = (value: CellValue) =>
  value === null ? 'NULL' : typeof value === 'boolean' ? String(value) : String(value);

/**
 * Fiche de l'enregistrement lié par une clé étrangère, ouverte près de la cellule : lu à la
 * demande (une requête sur la clé de la table cible), ses propres clés étrangères suivies de
 * proche en proche (fil d'Ariane, retour), « Ouvrir dans une feuille » pour aller plus loin.
 * Échap ou un clic ailleurs la ferme.
 */
export function LinkedRecordCard({
  tabId,
  start,
  anchor,
  onClose,
}: {
  tabId: string;
  start: LinkTarget;
  anchor: DOMRect;
  onClose: () => void;
}) {
  const t = useT();
  const animations = useAnimations();
  const provider = providerOf(tabId) as Provider;
  const [stack, setStack] = useState<LinkTarget[]>([start]);
  const current = stack[stack.length - 1];
  const sql = useMemo(
    () => lookupStatement(provider, current.relation, current.values, current.metas),
    [provider, current],
  );
  // Astuce React : un cache dans une ref survit aux rendus sans en provoquer ; revenir en
  // arrière ne relit pas la base.
  const cache = useRef(new Map<string, Loaded>());
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  useEffect(() => {
    const known = cache.current.get(sql);
    if (known) {
      setLoaded(known);
      return;
    }
    setLoaded({ status: 'loading' });
    let alive = true;
    void lookup(tabId, sql).then((result) => {
      cache.current.set(sql, result);
      if (alive) setLoaded(result);
    });
    return () => {
      alive = false;
    };
  }, [tabId, sql]);

  // Clés étrangères de la table affichée : ses valeurs mènent plus loin.
  const relations = useRelations(tabId, [current.relation.refSchema]);
  const links = useMemo(
    () =>
      loaded.status === 'done'
        ? resultLinks(
            loaded.columns,
            [{ schema: current.relation.refSchema, table: current.relation.refTable }],
            relations,
            current.relation.refSchema,
          )
        : {},
    [loaded, relations, current],
  );

  // Position : sous la cellule, gardée dans la fenêtre (au-dessus si la place manque).
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: anchor.left, top: anchor.bottom + 4 });
  useLayoutEffect(() => {
    if (!ref.current) return;
    // Tailles sans l'animation d'ouverture (offset*, pas getBoundingClientRect).
    const { offsetWidth: width, offsetHeight: height } = ref.current;
    const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
    const below = anchor.bottom + 4;
    const top =
      below + height > visibleBottom() - 8
        ? Math.max(visibleTop() + 8, anchor.top - height - 4)
        : below;
    setPosition({ left, top });
  }, [anchor, loaded, stack.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onDown, true);
    };
  }, [onClose]);

  const label = (target: LinkTarget) =>
    `${target.relation.refTable} · ${target.relation.refColumns
      .map((c, i) => `${c} = ${cellText(target.values[i])}`)
      .join(', ')}`;
  const openSheet = () => {
    useTabs.getState().addSheet(tabId, { sql: `${sql};\n` });
    onClose();
  };

  return createPortal(
    <motion.div
      ref={ref}
      className="linked-record"
      role="dialog"
      aria-label={label(current)}
      style={position}
      initial={animations ? { opacity: 0, y: -4, scale: 0.98 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.12 }}
    >
      <header className="linked-head">
        {stack.length > 1 ? (
          <button
            type="button"
            className="icon-btn small"
            title={t('workspace.linked.back')}
            aria-label={t('workspace.linked.back')}
            onClick={() => setStack((s) => s.slice(0, -1))}
          >
            <ArrowLeft size={14} />
          </button>
        ) : (
          <Link2 size={14} className="linked-icon" />
        )}
        <div className="linked-title">
          {stack.length > 1 && (
            <span className="linked-trail faint ellipsis">
              {stack
                .slice(0, -1)
                .map((s) => s.relation.refTable)
                .join(' › ')}{' '}
              ›
            </span>
          )}
          <strong className="ellipsis" title={label(current)}>
            {label(current)}
          </strong>
        </div>
        <button
          type="button"
          className="icon-btn small"
          title={t('common.close')}
          aria-label={t('common.close')}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </header>
      <div className="linked-body">
        {loaded.status === 'loading' ? (
          <div className="linked-state faint">
            <Spinner size={14} /> {t('workspace.linked.loading')}
          </div>
        ) : loaded.status === 'error' ? (
          <div className="linked-state error">
            <TriangleAlert size={14} />
            <span>{loaded.error ? errorText(loaded.error) : t('workspace.linked.noSession')}</span>
          </div>
        ) : !loaded.row ? (
          <div className="linked-state faint">{t('workspace.linked.notFound')}</div>
        ) : (
          <dl className="linked-fields">
            {loaded.columns.map((column, i) => {
              const value = loaded.row![i];
              const link = links[i];
              const next = link ? linkTarget(link, loaded.row!, loaded.columns) : null;
              return (
                <div key={i} className="linked-field">
                  <dt className="ellipsis" title={`${column.name} · ${column.typeName}`}>
                    {column.name}
                  </dt>
                  <dd className={`mono kind-${column.kind}${value === null ? ' null' : ''}`}>
                    <span className="linked-value" title={cellText(value)}>
                      {cellText(value)}
                    </span>
                    {next && (
                      <button
                        type="button"
                        className="cell-link visible"
                        title={t('workspace.results.linked', { table: next.relation.refTable })}
                        aria-label={t('workspace.results.linked', {
                          table: next.relation.refTable,
                        })}
                        onClick={() => setStack((s) => [...s, next])}
                      >
                        <ArrowUpRight size={12} />
                      </button>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </div>
      <footer className="linked-foot">
        <code className="linked-sql ellipsis" title={sql}>
          {sql}
        </code>
        <button type="button" className="btn small" onClick={openSheet}>
          <FilePlus2 size={13} /> {t('workspace.linked.openSheet')}
        </button>
      </footer>
    </motion.div>,
    document.body,
  );
}
