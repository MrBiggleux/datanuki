import { ChartNoAxesColumn, FileCode2, Lock, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { relativeTime } from '../../lib/format';
import { gatherStatsScript, lastAnalyzed, statsWarning } from '../../lib/tableStats';
import type { Provider, TableStats } from '../../lib/types';
import { sessionOf } from '../../store/sessions';
import { useTabs } from '../../store/tabs';

/**
 * Statistiques de l'optimiseur d'une table existante, sous son nom dans la fenêtre de
 * conception : date du dernier calcul (et son âge), lignes estimées, lignes modifiées depuis,
 * état signalé par la base (périmées, verrouillées). « Script de recalcul » ouvre la commande de
 * la base dans une feuille, à relire avant de l'exécuter. Rien n'est montré pour une base qui
 * ne date pas ses statistiques (SQLite, DuckDB) ou si la lecture échoue (droits).
 */
export function TableStatsBar({
  tabId,
  provider,
  schema,
  table,
}: {
  tabId: string;
  provider: Provider;
  schema: string;
  table: string;
}) {
  const t = useT();
  const key = `${tabId}\n${schema}\n${table}`;
  // Astuce React : l'état garde la clé de sa lecture ; une autre table l'invalide sans effet
  // de bord (pas de setState synchrone dans l'effet).
  const [state, setState] = useState<{
    key: string;
    stats: TableStats | null;
    /** Moment de la lecture, pour l'âge des statistiques. */
    now: number;
  } | null>(null);
  useEffect(() => {
    const sessionId = sessionOf(tabId)?.info?.sessionId;
    if (!sessionId) return;
    let cancelled = false;
    backend
      .tableStats(sessionId, schema, table)
      .catch(() => null)
      .then((stats) => {
        if (!cancelled) setState({ key, stats, now: Date.now() });
      });
    return () => {
      cancelled = true;
    };
  }, [key, tabId, schema, table]);

  const stats = state?.key === key ? state.stats : null;
  if (!state || !stats) return null;
  const { now } = state;
  const last = lastAnalyzed(stats);
  const warning = statsWarning(stats, now);
  const script = gatherStatsScript(provider, schema, table);
  const number = (n: number) => n.toLocaleString();
  return (
    <div className="designer-stats">
      <ChartNoAxesColumn size={13} className="faint" />
      <span className="faint">{t('designer.stats.label')}</span>
      {last ? (
        <span title={t(last.auto ? 'designer.stats.autoHint' : 'designer.stats.hint')}>
          <span className="mono">{last.text}</span>
          {last.at <= now && <span className="faint"> · {relativeTime(last.at, now)}</span>}
          {last.auto && <span className="faint"> · {t('designer.stats.auto')}</span>}
        </span>
      ) : (
        <span className="warn-text">{t('designer.stats.never')}</span>
      )}
      {stats.rows !== null && last && (
        <span className="faint">
          · {t('designer.stats.rows', { count: stats.rows, rows: number(stats.rows) })}
        </span>
      )}
      {!!stats.modified && last && (
        <span className="faint">
          · {t('designer.stats.modified', { count: stats.modified, rows: number(stats.modified) })}
        </span>
      )}
      {warning && last && (
        <span
          className="badge warn"
          title={t(warning === 'stale' ? 'designer.stats.staleHint' : 'designer.stats.oldHint')}
        >
          <TriangleAlert size={11} />{' '}
          {t(warning === 'stale' ? 'designer.stats.stale' : 'designer.stats.old')}
        </span>
      )}
      {stats.locked && (
        <span className="badge" title={t('designer.stats.lockedHint')}>
          <Lock size={11} /> {t('designer.stats.locked')}
        </span>
      )}
      {script && (
        <button
          type="button"
          className="btn small ghost"
          title={t('designer.stats.scriptHint')}
          onClick={() =>
            useTabs.getState().addSheet(tabId, {
              title: t('designer.stats.sheetTitle', { name: table }),
              sql: `${script}\n`,
            })
          }
        >
          <FileCode2 size={13} /> {t('designer.stats.script')}
        </button>
      )}
    </div>
  );
}
