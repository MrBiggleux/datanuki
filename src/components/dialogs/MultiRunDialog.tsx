import { AnimatePresence, motion } from 'motion/react';
import {
  CircleCheck,
  CircleDashed,
  CircleSlash,
  CircleX,
  ClipboardCopy,
  FlaskConical,
  Folder,
  Layers,
  Play,
  Square,
  Tag,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT, type Translate } from '../../i18n';
import { allFolders, folderTree, normalizeFolder, tagCounts } from '../../lib/connectionList';
import { formatDuration } from '../../lib/format';
import {
  countStatuses,
  reportText,
  scriptNature,
  scriptStatements,
  skipReason,
  targetConnections,
  type BaseOutcome,
  type BaseStatus,
  type MultiTarget,
} from '../../lib/multiRun';
import { runOnConnections, type MultiRunJob, type MultiRunMode } from '../../lib/multiRunActions';
import { isProduction } from '../../lib/safeguards';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import type { SavedConnection } from '../../lib/types';
import { useConnections } from '../../store/connections';
import { useMultiRun } from '../../store/multiRun';
import { errorText, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { Select, type SelectItem } from '../Select';
import { ProviderBadge } from '../objectIcons';
import { Modal, Segmented, Spinner } from '../ui';

/** Bases traitées en même temps (`lib/multiRunActions.ts`), rappelé dans l'introduction. */
const PARALLEL = 4;

/** Dossiers (avec des connexions) et étiquettes de l'accueil, pour choisir les bases visées. */
function useTargets(connections: SavedConnection[]) {
  return useMemo(() => {
    const folders = allFolders(folderTree(connections))
      .map((path) => ({
        path,
        count: targetConnections(connections, { kind: 'folder', folder: path }).length,
      }))
      .filter((f) => f.count > 0);
    return { folders, tags: tagCounts(connections) };
  }, [connections]);
}

/** Cible encore valable (dossier ou étiquette toujours présents), sinon la première venue. */
function initialTarget(
  wanted: MultiTarget | null | undefined,
  { folders, tags }: ReturnType<typeof useTargets>,
): MultiTarget | null {
  const exists = (t: MultiTarget) =>
    t.kind === 'folder'
      ? folders.some((f) => f.path === normalizeFolder(t.folder))
      : tags.some((x) => x.tag.toLowerCase() === t.tag.toLowerCase());
  if (wanted && exists(wanted)) return wanted;
  if (folders.length) return { kind: 'folder', folder: folders[0].path };
  if (tags.length) return { kind: 'tag', tag: tags[0].tag };
  return null;
}

/**
 * Choix des bases visées : un dossier de l'accueil (sous-dossiers compris) ou une étiquette,
 * avec leur nombre de bases. Repris par « Écrire avec l'IA » (`SqlAiPanel`).
 */
export function MultiTargetPicker({
  value,
  onChange,
  disabled,
}: {
  value: MultiTarget | null;
  onChange: (target: MultiTarget) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const connections = useConnections((s) => s.list);
  const targets = useTargets(connections);
  const kind = value?.kind ?? (targets.folders.length ? 'folder' : 'tag');
  const items: SelectItem<string>[] =
    kind === 'folder'
      ? targets.folders.map((f) => ({
          value: f.path,
          label: f.path.replaceAll('/', ' / '),
          icon: <Folder size={14} />,
          hint: t('multiRun.bases', { count: f.count }),
        }))
      : targets.tags.map((x) => ({
          value: x.tag,
          label: x.tag,
          icon: <Tag size={14} />,
          hint: t('multiRun.bases', { count: x.count }),
        }));
  const current = value ? (value.kind === 'folder' ? value.folder : value.tag) : '';
  return (
    <div className="multi-target">
      <Segmented
        value={kind}
        options={[
          { value: 'folder', label: t('multiRun.folder') },
          { value: 'tag', label: t('multiRun.tag') },
        ]}
        onChange={(next) => {
          if (disabled || next === kind) return;
          if (next === 'folder' && targets.folders.length)
            onChange({ kind: 'folder', folder: targets.folders[0].path });
          if (next === 'tag' && targets.tags.length)
            onChange({ kind: 'tag', tag: targets.tags[0].tag });
        }}
      />
      <Select
        value={current}
        options={items}
        disabled={disabled || items.length === 0}
        placeholder={t('multiRun.choose')}
        aria-label={t('multiRun.choose')}
        onChange={(v) =>
          onChange(kind === 'folder' ? { kind: 'folder', folder: v } : { kind: 'tag', tag: v })
        }
      />
    </div>
  );
}

/** Texte de l'état d'une base (ligne de la liste et rapport). */
function describe(t: Translate, outcome: BaseOutcome): string {
  switch (outcome.status) {
    case 'skipped':
      return outcome.skip ? t(`multiRun.skip.${outcome.skip}`) : t('multiRun.status.skipped');
    case 'failed':
      return outcome.statement
        ? t('multiRun.failedAt', { index: outcome.statement, error: errorText(outcome.error) })
        : errorText(outcome.error);
    case 'done': {
      const parts: string[] = [];
      if (outcome.affected !== null && outcome.affected !== undefined)
        parts.push(t('multiRun.affected', { count: outcome.affected }));
      else if (outcome.rows !== null && outcome.rows !== undefined)
        parts.push(t('multiRun.rows', { count: outcome.rows }));
      else parts.push(t('multiRun.status.done'));
      return parts.join(' · ');
    }
    default:
      return t(`multiRun.status.${outcome.status}`);
  }
}

/** Demande de confirmation sous forme de promesse : `true` si l'utilisateur accepte. */
const ask = (confirmation: Omit<Parameters<typeof confirm>[0], 'onConfirm' | 'onCancel'>) =>
  new Promise<boolean>((resolve) =>
    confirm({ ...confirmation, onConfirm: () => resolve(true), onCancel: () => resolve(false) }),
  );

/**
 * « Exécuter sur plusieurs bases » : le même script sur toutes les bases d'un dossier ou d'une
 * étiquette de l'accueil. Script qui modifie : « Simuler » (transaction annulée sur chaque
 * base, lignes touchées et aperçu), puis « Appliquer » (confirmé, bases de production
 * nommées) ; les bases en lecture seule ou sans mot de passe sont laissées de côté. Les
 * résultats arrivent base par base ; le rapport se copie.
 */
export function MultiRunDialog({
  sql,
  target: wanted,
  onClose,
}: {
  sql: string;
  target?: MultiTarget | null;
  onClose: () => void;
}) {
  const t = useT();
  const connections = useConnections((s) => s.list);
  const targets = useTargets(connections);
  const last = useMultiRun((s) => s.last);
  // Astuce React : l'initialiseur de `useState` ne s'exécute qu'au premier rendu ; la cible
  // choisie ensuite vit dans l'état, et devient la « dernière » pour la fois suivante.
  const [target, setTargetState] = useState(() => initialTarget(wanted ?? last, targets));
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set());
  const [outcomes, setOutcomes] = useState<Record<string, BaseOutcome>>({});
  const [phase, setPhase] = useState<{ mode: MultiRunMode; running: boolean } | null>(null);
  const job = useRef<MultiRunJob | null>(null);
  // Fenêtre fermée pendant l'exécution : les bases en cours sont arrêtées (et annulées).
  useEffect(() => {
    return () => job.current?.cancel();
  }, []);

  const bases = useMemo(
    () => (target ? targetConnections(connections, target) : []),
    [connections, target],
  );
  // Nature et taille du script, d'après la première base (les dialectes découpent pareil
  // un script simple) ; chaque base le redécoupe selon sa base à l'exécution.
  const script = useMemo(() => {
    const { statements, ignored } = scriptStatements(bases[0]?.provider ?? 'postgres', sql);
    return { statements, ignored, ...scriptNature(statements) };
  }, [bases, sql]);
  const writes = script.writes;
  const chosen = bases.filter((c) => !excluded.has(c.id));
  const runnable = chosen.filter((c) => !skipReason(c, writes));
  const production = runnable.filter(isProduction);
  const running = !!phase?.running;
  const ids = chosen.map((c) => c.id);
  const counts = countStatuses(outcomes, ids);

  const setTarget = (next: MultiTarget) => {
    setTargetState(next);
    useMultiRun.getState().setLast(next);
    setExcluded(new Set());
    setOutcomes({});
    setPhase(null);
  };

  const start = async (mode: MultiRunMode) => {
    setOutcomes({});
    setPhase({ mode, running: true });
    const current = runOnConnections(chosen, sql, mode, (id, outcome) =>
      setOutcomes((all) => ({ ...all, [id]: outcome })),
    );
    job.current = current;
    await current.done;
    job.current = null;
    setPhase({ mode, running: false });
  };

  // Les résultats arrivent en état : le bilan se fait quand la dernière base est finie.
  useEffect(() => {
    if (!phase || phase.running || phase.mode !== 'apply') return;
    if (counts.failed)
      notify.error(t('multiRun.doneWithErrors', { done: counts.done, failed: counts.failed }));
    else notify.success(t('multiRun.done', { count: counts.done }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const apply = async () => {
    const simulated = phase?.mode === 'simulate' && !phase.running;
    const lines = [
      simulated
        ? t('multiRun.confirmSimulated', { done: counts.done, failed: counts.failed })
        : t('multiRun.confirmNoSimulation'),
      t('multiRun.confirmMessage'),
      ...(production.length
        ? [t('multiRun.confirmProduction', { names: production.map((c) => c.name).join(', ') })]
        : []),
    ];
    const ok = await ask({
      title: t('multiRun.confirmTitle', { count: runnable.length }),
      message: lines.join('\n\n'),
      confirm: t('multiRun.confirm'),
      danger: true,
      script: {
        dialect: PROVIDER_DIALECTS[runnable[0]?.provider ?? 'postgres'],
        statements: script.statements,
        warnings: script.risks.map((kind) => t(`safeguards.risks.${kind}`)),
      },
    });
    if (ok) await start('apply');
  };

  const copyReport = async () => {
    try {
      await navigator.clipboard.writeText(
        reportText(chosen, outcomes, (outcome) => describe(t, outcome)),
      );
      notify.flash(t('multiRun.copied'));
    } catch (error) {
      notify.error(t('multiRun.copy'), error);
    }
  };

  const noTarget = !targets.folders.length && !targets.tags.length;
  return (
    <Modal
      open
      title={t('multiRun.title')}
      icon={<Layers size={18} />}
      onClose={onClose}
      width={780}
      className="check-dialog multi-run"
      footer={
        <>
          <span className="grow faint">
            {phase && !phase.running && phase.mode === 'simulate' && t('multiRun.simulated')}
            {phase && !phase.running && phase.mode === 'apply' && t('multiRun.applied')}
          </span>
          {phase && !running && (
            <button type="button" className="btn" onClick={() => void copyReport()}>
              <ClipboardCopy size={14} /> {t('multiRun.copy')}
            </button>
          )}
          {running ? (
            <button type="button" className="btn" onClick={() => job.current?.cancel()}>
              <Square size={12} /> {t('multiRun.stop')}
            </button>
          ) : writes ? (
            <>
              <button
                type="button"
                className={`btn${phase?.mode === 'simulate' ? '' : ' primary'}`}
                disabled={!runnable.length || !script.statements.length}
                onClick={() => void start('simulate')}
              >
                <FlaskConical size={14} /> {t('multiRun.simulate')}
              </button>
              <button
                type="button"
                className={`btn ${phase?.mode === 'simulate' && !running && !counts.failed ? 'danger' : 'danger-outline'}`}
                disabled={!runnable.length || !script.statements.length}
                onClick={() => void apply()}
              >
                <Play size={14} /> {t('multiRun.apply')}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={!runnable.length || !script.statements.length}
              onClick={() => void start('read')}
            >
              <Play size={14} /> {t('multiRun.run')}
            </button>
          )}
        </>
      }
    >
      {noTarget ? (
        <p className="check-intro muted">{t('multiRun.noTarget')}</p>
      ) : (
        <>
          <div className="multi-run-head">
            <MultiTargetPicker value={target} onChange={setTarget} disabled={running} />
            <span className="multi-run-facts">
              <span className={`multi-run-nature ${writes ? 'writes' : 'reads'}`}>
                {t(writes ? 'multiRun.writes' : 'multiRun.reads')}
              </span>
              <span className="faint">
                {t('multiRun.statements', { count: script.statements.length })}
                {script.ignored > 0 && ` · ${t('multiRun.ignored', { count: script.ignored })}`}
              </span>
            </span>
          </div>
          <pre className="multi-run-sql mono">{sql.trim()}</pre>
          <p className="check-intro muted">
            {t(writes ? 'multiRun.intro' : 'multiRun.introRead', { parallel: PARALLEL })}
          </p>
          <div className="check-summary" aria-live="polite">
            <span className="check-chip">
              <Layers size={14} /> {t('multiRun.bases', { count: chosen.length })}
            </span>
            {production.length > 0 && (
              <span className="check-chip production">
                <span className="env-badge">{t('safeguards.badge')}</span>
                {t('multiRun.production', { count: production.length })}
              </span>
            )}
            {phase && (
              <>
                <Chip status="done" count={counts.done} t={t} />
                <Chip status="failed" count={counts.failed} t={t} />
                <Chip status="skipped" count={counts.skipped} t={t} />
                {running && <Chip status="running" count={counts.running} t={t} />}
              </>
            )}
          </div>
          <div className="check-list" role="list">
            {/* Astuce React : `layout` anime le déplacement des lignes quand la liste change
                (autre dossier) ; `AnimatePresence` laisse aux lignes retirées leur sortie. */}
            <AnimatePresence initial={false}>
              {bases.map((c) => (
                <motion.div
                  key={c.id}
                  layout
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.16 }}
                >
                  <BaseRow
                    connection={c}
                    included={!excluded.has(c.id)}
                    outcome={
                      outcomes[c.id] ??
                      (skipReason(c, writes)
                        ? { status: 'skipped', skip: skipReason(c, writes)! }
                        : undefined)
                    }
                    disabled={running}
                    onInclude={(on) =>
                      setExcluded((set) => {
                        const next = new Set(set);
                        if (on) next.delete(c.id);
                        else next.add(c.id);
                        return next;
                      })
                    }
                  />
                </motion.div>
              ))}
            </AnimatePresence>
            {bases.length === 0 && <div className="import-empty faint">{t('multiRun.empty')}</div>}
          </div>
        </>
      )}
    </Modal>
  );
}

function Chip({ status, count, t }: { status: BaseStatus; count: number; t: Translate }) {
  const key = status === 'cancelled' || status === 'waiting' ? 'skipped' : status;
  return (
    <span className={`check-chip ${status}${count ? '' : ' zero'}`}>
      <StatusIcon status={status} size={14} />
      {t(`multiRun.summary.${key}`, { count })}
    </span>
  );
}

/** Icône d'un état (vert : terminé, rouge : erreur, gris : laissée de côté ou arrêtée). */
function StatusIcon({ status, size = 16 }: { status: BaseStatus; size?: number }) {
  switch (status) {
    case 'done':
      return <CircleCheck size={size} className="health-icon ok" />;
    case 'failed':
      return <CircleX size={size} className="health-icon failed" />;
    case 'skipped':
    case 'cancelled':
      return <CircleSlash size={size} className="health-icon unknown" />;
    case 'running':
      return <Spinner size={size - 2} />;
    default:
      return <CircleDashed size={size} className="health-icon unknown" />;
  }
}

function BaseRow({
  connection,
  included,
  outcome,
  disabled,
  onInclude,
}: {
  connection: SavedConnection;
  included: boolean;
  outcome?: BaseOutcome;
  disabled: boolean;
  onInclude: (on: boolean) => void;
}) {
  const t = useT();
  const folder = normalizeFolder(connection.folder);
  const status: BaseStatus = included ? (outcome?.status ?? 'waiting') : 'skipped';
  return (
    <div
      role="listitem"
      className={`check-row multi-run-row ${status}${included ? '' : ' excluded'}`}
    >
      <input
        type="checkbox"
        checked={included}
        disabled={disabled}
        title={t('multiRun.include')}
        aria-label={t('multiRun.include')}
        onChange={(e) => onInclude(e.target.checked)}
      />
      <StatusIcon status={status} />
      <ProviderBadge provider={connection.provider} size={22} />
      <div className="check-row-text">
        <span className="check-row-name ellipsis">
          {folder && <span className="faint">{folder.replaceAll('/', ' / ')} / </span>}
          {connection.name}
          {isProduction(connection) && (
            <span className="env-badge" title={t('safeguards.environments.production')}>
              {t('safeguards.badge')}
            </span>
          )}
        </span>
        {outcome?.preview && (
          <span className="multi-run-preview mono ellipsis" title={outcome.preview}>
            {outcome.preview.replaceAll('\n', ' · ')}
          </span>
        )}
      </div>
      <div className="check-row-detail">
        {included && outcome && outcome.status !== 'waiting' && (
          <>
            {outcome.ms !== undefined && outcome.status === 'done' && (
              <span className="check-ms">{formatDuration(outcome.ms)}</span>
            )}
            <span
              className={`ellipsis${outcome.status === 'failed' ? ' check-error' : outcome.status === 'done' ? '' : ' faint'}`}
              title={describe(t, outcome)}
            >
              {outcome.status === 'done' && outcome.affected === 0
                ? t('multiRun.noEffect')
                : describe(t, outcome)}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
