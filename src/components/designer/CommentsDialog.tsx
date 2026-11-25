import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Clipboard,
  MessageSquareText,
  Play,
  Settings,
  Sparkles,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { forgetStructures, proposeComments } from '../../lib/aiActions';
import { batches, missingComments, type CommentProposal } from '../../lib/aiComments';
import { backend } from '../../lib/backend';
import { documentationScript, type DocumentedObject } from '../../lib/ddl/documentation';
import { refreshSchema, runScript, type ScriptFailure } from '../../lib/ddlActions';
import { insertIntoSheet } from '../../lib/editors';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import { joinStatements } from '../../lib/sql/split';
import type { Provider } from '../../lib/types';
import { openAiSettings, useAiReady } from '../../store/assist';
import { sessionOf } from '../../store/sessions';
import { errorText, notify } from '../../store/toasts';
import { ObjectIcon } from '../objectIcons';
import { Modal, Spinner } from '../ui';
import { SqlPreview } from './SqlPreview';

type Decision = 'pending' | 'approved' | 'refused';

/** Commentaire proposé en revue : texte modifiable, décision de l'utilisateur. */
interface Item {
  id: number;
  proposal: CommentProposal;
  text: string;
  decision: Decision;
}

/** Tables et vues envoyées par demande : de quoi rester dans le contexte du modèle. */
const BATCH = 10;

const keyOf = (o: { schema: string; name: string }) => `${o.schema}.${o.name}`;

/** Tables et vues du schéma, avec leurs colonnes et leurs commentaires. */
async function readObjects(tabId: string, schema: string): Promise<DocumentedObject[]> {
  const sessionId = sessionOf(tabId)?.info?.sessionId;
  if (!sessionId) return [];
  const [columns, kinds] = await Promise.all([
    backend.schemaColumns(sessionId, schema),
    backend.completion(sessionId, schema).catch(() => []),
  ]);
  const kindOf = new Map(kinds.map((k) => [k.table, k.kind]));
  return columns
    .map((c): DocumentedObject | null => {
      const kind = kindOf.get(c.table) ?? 'table';
      if (kind !== 'table' && kind !== 'view') return null;
      return { schema, name: c.table, kind, comment: c.comment, columns: c.columns };
    })
    .filter((o): o is DocumentedObject => !!o);
}

/**
 * « Documenter avec l'IA » : l'IA propose les commentaires des tables, des vues et de leurs
 * colonnes d'après leur structure (jamais leurs données) ; chacun est relu, corrigé au besoin,
 * approuvé ou refusé. Seuls les approuvés forment le script, affiché puis exécuté comme celui
 * des fenêtres de conception.
 */
export function CommentsDialog({
  tabId,
  provider,
  schema,
  object,
  onClose,
}: {
  tabId: string;
  provider: Provider;
  schema: string;
  /** Table ou vue à documenter seule (menu d'un objet) ; sinon tout le schéma. */
  object?: string;
  onClose: () => void;
}) {
  const t = useT();
  const ready = useAiReady();
  const [objects, setObjects] = useState<DocumentedObject[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [instruction, setInstruction] = useState('');
  const [overwrite, setOverwrite] = useState(false);
  const [running, setRunning] = useState<{ opId: string; batch: number; of: number } | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [note, setNote] = useState<string | undefined>();
  const [unknown, setUnknown] = useState(0);
  const [executing, setExecuting] = useState(false);
  const [failure, setFailure] = useState<ScriptFailure | null>(null);
  const job = useRef<string | null>(null);
  const nextId = useRef(0);
  useEffect(() => {
    return () => {
      if (job.current) void backend.aiCancel(job.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    // La structure gardée pour les aides IA peut dater d'avant des commentaires posés.
    forgetStructures();
    readObjects(tabId, schema)
      .then((list) => {
        if (cancelled) return;
        setObjects(list);
        // Proposés d'office : l'objet du menu, sinon ceux à qui il manque des commentaires.
        setSelected(
          new Set(
            list.filter((o) => (object ? o.name === object : missingComments(o) > 0)).map(keyOf),
          ),
        );
      })
      .catch((error) => {
        if (cancelled) return;
        setObjects([]);
        notify.error(t('assist.comments.title'), error);
      });
    return () => {
      cancelled = true;
    };
  }, [tabId, schema, object, t]);

  const propose = async () => {
    if (running || !objects) return;
    const chosen = objects.filter((o) => selected.has(keyOf(o)));
    if (!chosen.length) return;
    const lots = batches(chosen, BATCH);
    let missing = 0;
    let lastNote: string | undefined;
    setItems(null);
    setNote(undefined);
    setFailure(null);
    try {
      for (let i = 0; i < lots.length; i++) {
        const opId = crypto.randomUUID();
        job.current = opId;
        setRunning({ opId, batch: i + 1, of: lots.length });
        const read = await proposeComments(
          tabId,
          { objects: lots[i], instruction: instruction.trim(), overwrite },
          opId,
        );
        // Arrêtée : les lots déjà reçus restent en revue.
        if (!read || job.current !== opId) break;
        missing += read.unknown;
        lastNote = read.note ?? lastNote;
        // Astuce React : chaque lot s'ajoute à la suite (forme fonctionnelle de `setState`),
        // sans toucher aux décisions déjà prises sur les lots précédents.
        const added = read.proposals.map((proposal) => ({
          id: nextId.current++,
          proposal,
          text: proposal.comment,
          decision: 'pending' as const,
        }));
        setItems((list) => [...(list ?? []), ...added]);
      }
      setItems((list) => list ?? []);
      setNote(lastNote);
      setUnknown(missing);
    } catch (error) {
      notify.error(t('assist.comments.failed'), error);
    } finally {
      job.current = null;
      setRunning(null);
    }
  };

  const update = (id: number, patch: Partial<Item>) =>
    setItems((list) => list?.map((i) => (i.id === id ? { ...i, ...patch } : i)) ?? null);
  // Rien à poser : texte vide sans commentaire actuel, ou identique à l'actuel.
  const empty = (i: Item) => i.text.trim() === i.proposal.current;
  const decideAll = (decision: Decision) =>
    setItems(
      (list) =>
        list?.map((i) => (decision === 'approved' && empty(i) ? i : { ...i, decision })) ?? null,
    );

  const approved = useMemo(
    () => (items ?? []).filter((i) => i.decision === 'approved' && !empty(i)),
    [items],
  );
  const statements = useMemo(
    () =>
      documentationScript(
        provider,
        approved.map((i) => ({
          object: i.proposal.object,
          column: i.proposal.column,
          comment: i.text.trim(),
        })),
      ),
    [provider, approved],
  );

  const execute = async () => {
    if (!statements.length || executing) return;
    setExecuting(true);
    setFailure(null);
    const failed = await runScript(tabId, statements);
    setExecuting(false);
    if (failed) {
      setFailure(failed);
      return;
    }
    notify.success(t('assist.comments.saved', { count: approved.length }), schema);
    // Posés : retirés de la revue ; commentaires relus (tableau, arborescence, aides IA).
    const done = new Set(approved.map((i) => i.id));
    setItems((list) => list?.filter((i) => !done.has(i.id)) ?? null);
    forgetStructures();
    refreshSchema(tabId, schema, ['table', 'view']);
    void readObjects(tabId, schema)
      .then(setObjects)
      .catch(() => undefined);
  };

  const shown = objects ?? [];
  const groups = useMemo(() => {
    const map = new Map<DocumentedObject, Item[]>();
    for (const item of items ?? [])
      map.set(item.proposal.object, [...(map.get(item.proposal.object) ?? []), item]);
    return [...map];
  }, [items]);
  const dialect = PROVIDER_DIALECTS[provider];

  return (
    <Modal
      open
      onClose={onClose}
      title={t('assist.comments.title')}
      icon={<MessageSquareText size={18} />}
      width={980}
      className="designer comments-dialog"
      footer={
        <>
          <button
            type="button"
            className="btn ghost footer-start"
            disabled={!statements.length}
            onClick={() => {
              insertIntoSheet(tabId, `${joinStatements(statements, dialect)}\n`);
              onClose();
            }}
          >
            <Clipboard size={14} /> {t('designer.toSheet')}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!statements.length || executing}
            onClick={() => void execute()}
          >
            {executing ? <Spinner size={13} /> : <Play size={14} />}{' '}
            {t('assist.comments.execute', { count: approved.length })}
          </button>
        </>
      }
    >
      <span className="faint">{t('assist.comments.intro')}</span>
      {!ready ? (
        <div className="ai-write-setup">
          <span className="grow faint">{t('assist.write.setup')}</span>
          <button type="button" className="btn small" onClick={openAiSettings}>
            <Settings size={14} /> {t('assist.write.openSettings')}
          </button>
        </div>
      ) : (
        <>
          <div className="edmx-sections">
            <strong>
              {t('assist.comments.objects', {
                selected: selected.size,
                total: shown.length,
              })}
            </strong>
            <span className="grow" />
            <button
              type="button"
              className="btn small ghost"
              disabled={!!running}
              onClick={() =>
                setSelected(new Set(shown.filter((o) => missingComments(o) > 0).map(keyOf)))
              }
            >
              {t('assist.comments.undocumented')}
            </button>
            <button
              type="button"
              className="btn small ghost"
              disabled={!!running}
              onClick={() => setSelected(new Set(shown.map(keyOf)))}
            >
              {t('edmx.all')}
            </button>
            <button
              type="button"
              className="btn small ghost"
              disabled={!!running}
              onClick={() => setSelected(new Set())}
            >
              {t('edmx.none')}
            </button>
          </div>
          <div className="edmx-tables modal-grow">
            {objects === null ? (
              <Spinner size={14} />
            ) : (
              shown.map((o) => {
                const missing = missingComments(o);
                return (
                  <label key={keyOf(o)} className="add-tables-item" title={o.comment ?? undefined}>
                    <input
                      type="checkbox"
                      checked={selected.has(keyOf(o))}
                      disabled={!!running}
                      onChange={() =>
                        setSelected((set) => {
                          const next = new Set(set);
                          if (next.has(keyOf(o))) next.delete(keyOf(o));
                          else next.add(keyOf(o));
                          return next;
                        })
                      }
                    />
                    <ObjectIcon kind={o.kind} size={14} />
                    <span className="ellipsis">{o.name}</span>
                    <span className={`faint comments-missing${missing ? '' : ' done'}`}>
                      {missing
                        ? t('assist.comments.missing', { count: missing })
                        : t('assist.comments.complete')}
                    </span>
                  </label>
                );
              })
            )}
          </div>
          <form
            className="ai-write-form comments-form"
            onSubmit={(e) => {
              e.preventDefault();
              void propose();
            }}
          >
            <textarea
              className="textarea"
              rows={2}
              value={instruction}
              placeholder={t('assist.comments.placeholder')}
              aria-label={t('assist.comments.placeholder')}
              disabled={!!running}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void propose();
                }
              }}
            />
            {running ? (
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  void backend.aiCancel(running.opId);
                  job.current = null;
                }}
              >
                <Square size={11} /> {t('assist.write.stop')}
              </button>
            ) : (
              <button
                type="submit"
                className="btn small primary"
                disabled={!selected.size || !objects}
              >
                <Sparkles size={14} /> {t('assist.comments.propose')}
              </button>
            )}
          </form>
          <label className="check">
            <input
              type="checkbox"
              checked={overwrite}
              disabled={!!running}
              onChange={(e) => setOverwrite(e.target.checked)}
            />
            {t('assist.comments.overwrite')}
          </label>
          {running && (
            <p className="faint ai-write-note">
              <Spinner size={12} />{' '}
              {t('assist.comments.proposing', { batch: running.batch, of: running.of })}
            </p>
          )}
        </>
      )}

      {items && (
        <div className="model-changes-review comments-review modal-grow-path">
          {note && <p className="model-changes-note">{note}</p>}
          {unknown > 0 && (
            <p className="faint model-changes-note">
              {t('assist.comments.unknown', { count: unknown })}
            </p>
          )}
          {items.length === 0 && !running ? (
            <p className="faint model-changes-note">{t('assist.comments.none')}</p>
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
              <div className="comments-groups modal-grow">
                {groups.map(([o, list]) => (
                  <section key={keyOf(o)} className="comments-group">
                    <div className="comments-group-head">
                      <ObjectIcon kind={o.kind} size={14} />
                      <strong className="mono">{o.name}</strong>
                    </div>
                    <ul className="model-changes-list">
                      <AnimatePresence initial={false}>
                        {list.map((item) => (
                          <motion.li
                            key={item.id}
                            layout="position"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0, height: 0 }}
                            className={`model-change comment-change ${item.decision}`}
                          >
                            <div className="model-change-body">
                              <div className="model-change-line">
                                <span className="comment-target mono">
                                  {item.proposal.column ?? t('assist.comments.objectItself')}
                                </span>
                                {item.proposal.low && (
                                  <span className="badge warn">{t('assist.comments.low')}</span>
                                )}
                              </div>
                              {item.proposal.current && (
                                <div className="model-change-reason faint comment-current">
                                  {t('assist.comments.current', {
                                    comment: item.proposal.current,
                                  })}
                                </div>
                              )}
                              <input
                                className="input comment-text"
                                value={item.text}
                                aria-label={t('assist.comments.text', {
                                  name: item.proposal.column ?? o.name,
                                })}
                                disabled={item.decision === 'refused'}
                                onChange={(e) => update(item.id, { text: e.target.value })}
                              />
                            </div>
                            {item.decision === 'pending' ? (
                              <>
                                <button
                                  type="button"
                                  className="icon-btn small model-change-approve"
                                  title={t('assist.design.approve')}
                                  aria-label={t('assist.design.approve')}
                                  disabled={empty(item)}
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
                        ))}
                      </AnimatePresence>
                    </ul>
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {statements.length > 0 && (
        <SqlPreview id={`comments-${tabId}`} dialect={dialect} statements={statements} />
      )}
      {failure && (
        <div className="designer-error">
          <strong>{t('designer.failed', { n: failure.index })}</strong>
          <pre>{errorText(failure.error)}</pre>
        </div>
      )}
    </Modal>
  );
}
