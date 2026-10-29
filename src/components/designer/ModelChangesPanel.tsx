import { AnimatePresence, motion } from 'motion/react';
import {
  Box,
  Check,
  Compass,
  FunctionSquare,
  Layers,
  Lock,
  Save,
  Settings,
  Sparkles,
  Square,
  TextCursorInput,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { proposeModelChanges } from '../../lib/aiActions';
import { backend } from '../../lib/backend';
import { edmxSummary, edmxTables } from '../../lib/edmx/edmx';
import {
  applyModelChanges,
  checkModelChange,
  type ModelChange,
  type ModelChangeError,
  type ModelChangeKind,
  type ProposedChange,
} from '../../lib/edmx/refactor';
import { openAiSettings, useAiReady } from '../../store/assist';
import { notify } from '../../store/toasts';
import { Spinner } from '../ui';

type Decision = 'pending' | 'approved' | 'refused';

/** Modification proposée en revue : nom modifiable, décision de l'utilisateur. */
interface Item {
  id: number;
  change: ProposedChange;
  name: string;
  decision: Decision;
}

const KIND_ICONS: Record<ModelChangeKind, typeof Box> = {
  'rename-entity': Box,
  'rename-set': Layers,
  'rename-property': TextCursorInput,
  'rename-navigation': Compass,
  'rename-function': FunctionSquare,
  concurrency: Lock,
};

/** Modification telle qu'elle sera appliquée (nom éventuellement corrigé par l'utilisateur). */
const changeOf = (item: Item): ModelChange =>
  item.change.kind === 'concurrency' ? item.change : { ...item.change, name: item.name.trim() };

/**
 * « Améliorer avec l'IA » : l'IA propose des modifications du modèle conceptuel (renommages,
 * jetons de concurrence) ; chacune est contrôlée (nom valide et libre), puis approuvée ou
 * refusée, son nom corrigé au besoin. Seules les approuvées sont enregistrées, ensemble ; la
 * base et les correspondances ne changent pas.
 */
export function ModelChangesPanel({
  tabId,
  xml,
  diagramXml,
  review,
  onSave,
  onClose,
}: {
  tabId: string;
  xml: string;
  diagramXml?: string;
  /** Relecture du modèle affichée, jointe à la demande. */
  review?: string;
  onSave: (out: { xml: string; diagramXml?: string }) => Promise<void>;
  onClose: () => void;
}) {
  const t = useT();
  const ready = useAiReady();
  const [instruction, setInstruction] = useState('');
  const [running, setRunning] = useState<string | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [note, setNote] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  // Erreurs des approuvées appliquées ensemble (deux renommages vers le même nom…).
  const [conflicts, setConflicts] = useState<Map<number, ModelChangeError>>(new Map());
  const [saved, setSaved] = useState<number | null>(null);
  const job = useRef<string | null>(null);
  useEffect(() => {
    return () => {
      if (job.current) void backend.aiCancel(job.current);
    };
  }, []);

  // Contrôle de chaque modification seule, sur le modèle actuel. Astuce React : `useMemo`
  // évite de relire l'EDMX à chaque rendu, seulement quand les noms ou le fichier changent.
  const checked = items
    ?.map((i) => `${i.change.kind}|${i.change.entity}|${i.change.target}|${i.name}`)
    .join('\n');
  const errors = useMemo(() => {
    const out = new Map<number, ModelChangeError>();
    for (const item of items ?? []) {
      const error = checkModelChange(xml, changeOf(item), diagramXml);
      if (error) out.set(item.id, error);
    }
    return out;
    // Les décisions ne changent pas le contrôle : seuls les modifications et le fichier comptent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked, xml, diagramXml]);
  const errorOf = (item: Item) => errors.get(item.id) ?? conflicts.get(item.id);

  const propose = async () => {
    if (running) return;
    const opId = crypto.randomUUID();
    job.current = opId;
    setRunning(opId);
    setSaved(null);
    try {
      const proposal = await proposeModelChanges(
        tabId,
        {
          model: edmxSummary(xml),
          instruction: instruction.trim(),
          review: review ?? '',
          tables: edmxTables(xml),
        },
        opId,
      );
      if (!proposal || job.current !== opId) return;
      setItems(
        proposal.changes.map((change, id) => ({
          id,
          change,
          name: change.name ?? '',
          decision: 'pending',
        })),
      );
      setNote(proposal.note);
      setConflicts(new Map());
    } catch (error) {
      notify.error(t('assist.design.proposeFailed'), error);
    } finally {
      if (job.current === opId) job.current = null;
      setRunning(null);
    }
  };

  const update = (id: number, patch: Partial<Item>) => {
    setItems((list) => list?.map((i) => (i.id === id ? { ...i, ...patch } : i)) ?? null);
    setConflicts(new Map());
  };
  const decideAll = (decision: Decision) => {
    setItems(
      (list) =>
        list?.map((i) => (decision === 'approved' && errors.has(i.id) ? i : { ...i, decision })) ??
        null,
    );
    setConflicts(new Map());
  };

  const approved = (items ?? []).filter((i) => i.decision === 'approved' && !errors.has(i.id));
  const save = async () => {
    if (!approved.length || saving) return;
    const out = applyModelChanges(xml, approved.map(changeOf), diagramXml);
    const failed = new Map<number, ModelChangeError>();
    out.results.forEach((r, i) => r.error && failed.set(approved[i].id, r.error));
    if (failed.size) {
      setConflicts(failed);
      return;
    }
    setSaving(true);
    try {
      await onSave(out);
      setSaved(approved.length);
      // Les modifications enregistrées quittent la revue ; les refusées et en attente restent.
      const done = new Set(approved.map((i) => i.id));
      setItems((list) => list?.filter((i) => !done.has(i.id)) ?? null);
      notify.success(t('assist.design.saved', { count: approved.length }));
    } catch (error) {
      notify.error(t('assist.design.saveFailed'), error);
    } finally {
      setSaving(false);
    }
  };

  const label = (change: ProposedChange) =>
    t(`assist.design.changeKinds.${change.kind}`, { entity: change.entity ?? '' });

  return (
    <motion.div
      className="ai-write model-changes"
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.16 }}
    >
      <div className="ai-write-head">
        <Wand2 size={14} />
        <span className="grow">{t('assist.design.improveTitle')}</span>
        <button
          type="button"
          className="icon-btn small"
          title={t('assist.write.close')}
          aria-label={t('assist.write.close')}
          disabled={!!running || saving}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>
      {!ready ? (
        <div className="ai-write-setup">
          <span className="grow faint">{t('assist.write.setup')}</span>
          <button type="button" className="btn small" onClick={openAiSettings}>
            <Settings size={14} /> {t('assist.write.openSettings')}
          </button>
        </div>
      ) : (
        <>
          <form
            className="ai-write-form"
            onSubmit={(e) => {
              e.preventDefault();
              void propose();
            }}
          >
            <textarea
              className="textarea"
              rows={2}
              autoFocus
              data-own-escape
              value={instruction}
              placeholder={t('assist.design.improvePlaceholder')}
              aria-label={t('assist.design.improveTitle')}
              disabled={!!running}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void propose();
                } else if (e.key === 'Escape' && !running) {
                  e.preventDefault();
                  onClose();
                }
              }}
            />
            {running ? (
              <button
                type="button"
                className="btn small"
                onClick={() => void backend.aiCancel(running)}
              >
                <Square size={11} /> {t('assist.write.stop')}
              </button>
            ) : (
              <button type="submit" className="btn small primary">
                <Sparkles size={14} /> {t('assist.design.propose')}
              </button>
            )}
          </form>
          {running ? (
            <p className="faint ai-write-note">
              <Spinner size={12} /> {t('assist.design.proposing')}
            </p>
          ) : (
            <p className="faint ai-write-note">
              {t('assist.design.improveDesc')}
              {review ? ` ${t('assist.design.withReview')}` : ''}
            </p>
          )}
        </>
      )}

      {items && (
        <div className="model-changes-review">
          {note && <p className="model-changes-note">{note}</p>}
          {items.length === 0 ? (
            <p className="faint model-changes-note">
              {saved ? t('assist.design.afterSave') : t('assist.design.noProposal')}
            </p>
          ) : (
            <>
              <div className="model-changes-bar">
                <span className="grow">
                  {t('assist.design.approvedCount', {
                    count: approved.length,
                    total: items.length,
                  })}
                </span>
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={() => decideAll('approved')}
                >
                  <Check size={13} /> {t('assist.design.approveAll')}
                </button>
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={() => decideAll('refused')}
                >
                  <X size={13} /> {t('assist.design.refuseAll')}
                </button>
              </div>
              <ul className="model-changes-list">
                <AnimatePresence initial={false}>
                  {items.map((item) => {
                    const Icon = KIND_ICONS[item.change.kind];
                    const error = errorOf(item);
                    return (
                      <motion.li
                        key={item.id}
                        layout="position"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0, height: 0 }}
                        className={`model-change ${item.decision}${error ? ' invalid' : ''}`}
                      >
                        <Icon size={14} className="model-change-icon" />
                        <div className="model-change-body">
                          <div className="model-change-line">
                            <span className="faint">{label(item.change)}</span>
                            <code>{item.change.target}</code>
                            <span className="faint">→</span>
                            {item.change.kind === 'concurrency' ? (
                              <span>{t('assist.design.concurrencyLabel')}</span>
                            ) : (
                              <input
                                className="input mono model-change-name"
                                value={item.name}
                                aria-label={t('assist.design.newName', {
                                  target: item.change.target,
                                })}
                                disabled={item.decision === 'refused'}
                                onChange={(e) => update(item.id, { name: e.target.value })}
                              />
                            )}
                          </div>
                          {(item.change.reason || error) && (
                            <div className="model-change-reason">
                              {error ? (
                                <span className="model-change-error">
                                  {t(`assist.design.changeErrors.${error}`)}
                                </span>
                              ) : (
                                <span className="faint">{item.change.reason}</span>
                              )}
                            </div>
                          )}
                        </div>
                        {item.decision === 'pending' ? (
                          <>
                            <button
                              type="button"
                              className="icon-btn small model-change-approve"
                              title={t('assist.design.approve')}
                              aria-label={t('assist.design.approve')}
                              disabled={errors.has(item.id)}
                              onClick={() => update(item.id, { decision: 'approved' })}
                            >
                              <Check size={14} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn small model-change-refuse"
                              title={t('assist.design.refuse')}
                              aria-label={t('assist.design.refuse')}
                              onClick={() => update(item.id, { decision: 'refused' })}
                            >
                              <X size={14} />
                            </button>
                          </>
                        ) : (
                          <>
                            <span
                              className={`badge model-change-decision${item.decision === 'approved' ? ' ok' : ''}`}
                            >
                              {t(`assist.design.decisions.${item.decision}`)}
                            </span>
                            <button
                              type="button"
                              className="icon-btn small"
                              title={t('assist.design.undoDecision')}
                              aria-label={t('assist.design.undoDecision')}
                              onClick={() => update(item.id, { decision: 'pending' })}
                            >
                              <Undo2 size={13} />
                            </button>
                          </>
                        )}
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ul>
              {conflicts.size > 0 && (
                <p className="model-change-error model-changes-note">
                  {t('assist.design.conflicts')}
                </p>
              )}
              <div className="model-changes-bar">
                <span className="grow faint">
                  {saved ? t('assist.design.afterSave') : t('assist.design.saveHint')}
                </span>
                <button
                  type="button"
                  className="btn small primary"
                  disabled={!approved.length || saving}
                  onClick={() => void save()}
                >
                  {saving ? <Spinner size={13} /> : <Save size={14} />}{' '}
                  {t('assist.design.save', { count: approved.length })}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </motion.div>
  );
}
