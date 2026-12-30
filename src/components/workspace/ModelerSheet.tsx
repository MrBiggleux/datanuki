import { AnimatePresence, motion } from 'motion/react';
import {
  Ban,
  Check,
  ChevronRight,
  Database,
  FileCode2,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
  Wand2,
} from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import type { Outcome } from '../../lib/modeler/apply';
import type { ModelChange, ModelRequest } from '../../lib/modeler/changes';
import { describe } from '../../lib/modeler/describe';
import { modelScript } from '../../lib/modeler/script';
import {
  applyModel,
  askModeler,
  loadModeler,
  modelerKey,
  modelerSupported,
  openModelScript,
  removeRequest,
  stopModeler,
  toggleChanges,
  workingModel,
} from '../../lib/modelerActions';
import { withShortcut } from '../../lib/shortcuts';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import { openAiSettings, useAiEnabled } from '../../store/assist';
import { useModeler } from '../../store/modeler';
import { useSessions } from '../../store/sessions';
import { useSheetValue } from '../../store/tabs';
import { SqlPreview } from '../designer/SqlPreview';
import { Spinner } from '../ui';
import { ModelPreview } from './ModelPreview';

const NO_REQUESTS: ModelRequest[] = [];
const EXAMPLES_EMPTY = ['shop', 'library', 'projects'] as const;
const EXAMPLES = ['review', 'audit', 'tags'] as const;

/**
 * Feuille « Modéliser avec l'IA » : une demande en langage courant, les changements proposés à
 * cocher, l'aperçu du schéma obtenu et son script, appliqué une fois confirmé.
 */
export function ModelerSheet({
  tabId,
  sheetId,
  schema,
}: {
  tabId: string;
  sheetId: string;
  schema: string;
}) {
  const t = useT();
  const ai = useAiEnabled();
  const key = modelerKey(tabId, sheetId);
  const run = useModeler((s) => s.runs[key]);
  const session = useSessions((s) => s.byTab[tabId]?.info?.sessionId);
  const provider = useSessions((s) => s.byTab[tabId]?.info?.provider);
  const requests = useSheetValue(tabId, sheetId, (s) => s.modeler?.requests) ?? NO_REQUESTS;
  const [text, setText] = useState('');
  const [view, setView] = useState<'preview' | 'script'>('preview');
  const [focus, setFocus] = useState<{ table: string; n: number } | null>(null);
  const supported = !provider || modelerSupported(provider);

  // Structure lue à l'ouverture, et relue quand la connexion est rouverte.
  useEffect(() => {
    if (session && supported) void loadModeler(tabId, sheetId);
  }, [session, supported, tabId, sheetId]);
  useEffect(() => {
    return () => {
      void stopModeler(tabId, sheetId);
      useModeler.getState().clear(modelerKey(tabId, sheetId));
    };
  }, [tabId, sheetId]);

  const tables = run?.tables;
  const model = useMemo(
    () => (provider && tables ? workingModel(provider, schema, tables, requests) : null),
    [provider, schema, tables, requests],
  );
  // Astuce React : la case cochée répond tout de suite ; l'aperçu et le script, plus lourds,
  // suivent dans un rendu différé que React peut interrompre.
  const shown = useDeferredValue(model);
  const statements = useMemo(() => (shown ? modelScript(shown) : []), [shown]);
  const kept = model ? Object.values(model.outcomes).filter((o) => o.applied).length : 0;
  const empty = !!model && model.base.length === 0;
  const asking = run?.asking !== undefined;
  const busy = asking || !!run?.applying;
  const blank = empty && requests.length === 0;

  // La demande envoyée, puis sa réponse, s'amènent à l'écran sous les précédentes (pas à
  // l'ouverture de la feuille).
  const list = useRef<HTMLDivElement>(null);
  const last = asking ? 'asking' : requests.at(-1)?.id;
  const seen = useRef(last);
  useEffect(() => {
    if (!last || seen.current === last) return;
    seen.current = last;
    list.current
      ?.querySelector(`[data-request="${last}"]`)
      ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [last]);

  const send = async () => {
    if (!text.trim() || !model || busy || !ai) return;
    const sent = text;
    if (await askModeler(tabId, sheetId, sent)) setText((now) => (now === sent ? '' : now));
  };

  return (
    <div className="designer-sheet modeler-sheet">
      <div className="designer-sheet-title">
        <Wand2 size={16} />
        <span className="ellipsis">{t('modeler.title')}</span>
        <span className="faint ellipsis">{schema}</span>
        <span className="grow" />
        <button
          type="button"
          className="icon-btn"
          title={t('modeler.refresh')}
          aria-label={t('modeler.refresh')}
          disabled={!session || !!run?.reading || busy}
          onClick={() => void loadModeler(tabId, sheetId)}
        >
          <RefreshCw size={14} className={run?.reading ? 'spinning' : undefined} />
        </button>
      </div>
      {!supported ? (
        <div className="designer-sheet-body">
          <p className="faint">{t('modeler.unsupported')}</p>
        </div>
      ) : (
        <div className="modeler-body">
          <div className="modeler-side">
            <p className="faint modeler-intro">
              {t(empty ? 'modeler.introEmpty' : 'modeler.intro')}
            </p>
            {!ai && (
              <div className="diagnosis-notice">
                <Sparkles size={14} />
                <span>{t('modeler.aiOff')}</span>
                <button type="button" className="btn small" onClick={openAiSettings}>
                  {t('modeler.openSettings')}
                </button>
              </div>
            )}
            {run?.readError && (
              <p className="field-error">{t('modeler.readFailed', { error: run.readError })}</p>
            )}

            <div className="modeler-requests" ref={list}>
              <AnimatePresence initial={false}>
                {requests.map((request) => (
                  <motion.section
                    key={request.id}
                    data-request={request.id}
                    layout="position"
                    className="modeler-request"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.22 }}
                  >
                    <RequestHead
                      request={request}
                      onToggle={(on) =>
                        toggleChanges(
                          tabId,
                          sheetId,
                          request.changes.filter((c) => !c.done).map((c) => c.id),
                          on,
                        )
                      }
                      onRemove={() => removeRequest(tabId, sheetId, request.id)}
                    />
                    <ul>
                      {request.changes.map((change) => (
                        <ChangeRow
                          key={change.id}
                          change={change}
                          outcome={model?.outcomes[change.id]}
                          disabled={!!run?.applying}
                          onToggle={(on) => toggleChanges(tabId, sheetId, [change.id], on)}
                          onShow={() => {
                            setView('preview');
                            setFocus((f) => ({
                              table: change.operation.table,
                              n: (f?.n ?? 0) + 1,
                            }));
                          }}
                        />
                      ))}
                    </ul>
                  </motion.section>
                ))}
                {asking && (
                  <motion.section
                    key="asking"
                    data-request="asking"
                    className="modeler-request"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                  >
                    <p className="modeler-question">{run?.asking}</p>
                    <p className="modeler-waiting">
                      <Spinner size={13} />{' '}
                      {run?.received
                        ? t('modeler.received', { count: run.received })
                        : t('modeler.thinking')}
                    </p>
                  </motion.section>
                )}
              </AnimatePresence>
            </div>

            <div className="modeler-ask">
              {run?.askError && (
                <p className="field-error">
                  {t('modeler.askFailed', { error: run.askError })}{' '}
                  <button type="button" className="link-btn" onClick={openAiSettings}>
                    {t('modeler.openSettings')}
                  </button>
                </p>
              )}
              <textarea
                className="textarea"
                value={text}
                rows={3}
                placeholder={t(blank ? 'modeler.placeholderEmpty' : 'modeler.placeholder')}
                aria-label={t('modeler.title')}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              <div className="modeler-ask-bar">
                {!requests.length &&
                  !asking &&
                  model &&
                  (blank
                    ? EXAMPLES_EMPTY.map((e) => ({ id: e, text: t(`modeler.examplesEmpty.${e}`) }))
                    : EXAMPLES.map((e) => ({ id: e, text: t(`modeler.examples.${e}`) }))
                  ).map((example) => (
                    <button
                      key={example.id}
                      type="button"
                      className="chip"
                      onClick={() => setText(example.text)}
                    >
                      {example.text}
                    </button>
                  ))}
                {asking ? (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => void stopModeler(tabId, sheetId)}
                  >
                    <Square size={13} /> {t('modeler.stop')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn small primary"
                    title={withShortcut(t('modeler.send'), 'run', t)}
                    disabled={!text.trim() || !model || !ai || busy}
                    onClick={() => void send()}
                  >
                    <Sparkles size={13} /> {t('modeler.send')}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="modeler-main">
            <div className="modeler-main-bar">
              <div className="segmented" role="tablist">
                {(['preview', 'script'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="tab"
                    aria-selected={view === v}
                    className={view === v ? 'active' : ''}
                    onClick={() => setView(v)}
                  >
                    {t(`modeler.views.${v}`)}
                  </button>
                ))}
              </div>
              <span className="grow" />
              {kept > 0 && (
                <span className="faint modeler-kept">{t('modeler.selected', { count: kept })}</span>
              )}
              <button
                type="button"
                className="btn small"
                disabled={!statements.length || busy}
                onClick={() => openModelScript(tabId, sheetId)}
              >
                <FileCode2 size={13} /> {t('modeler.openScript')}
              </button>
              <button
                type="button"
                className="btn small primary"
                disabled={!statements.length || busy || shown !== model}
                onClick={() => void applyModel(tabId, sheetId)}
              >
                {run?.applying ? <Spinner size={13} /> : <Database size={13} />}{' '}
                {t('modeler.apply')}
              </button>
            </div>
            {!shown || !provider ? (
              <p className="modeler-canvas-empty faint">
                {run?.readError ? null : (
                  <>
                    <Spinner size={14} /> {t('modeler.reading')}
                  </>
                )}
              </p>
            ) : view === 'preview' ? (
              <ModelPreview model={shown} focus={focus} />
            ) : (
              <SqlPreview
                id={`${sheetId}-model`}
                dialect={PROVIDER_DIALECTS[provider]}
                statements={statements}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Demande et réponse en quelques mots, avec les actions sur tous ses changements. */
function RequestHead({
  request,
  onToggle,
  onRemove,
}: {
  request: ModelRequest;
  onToggle: (on: boolean) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const pending = request.changes.filter((c) => !c.done);
  const all = pending.every((c) => c.on);
  return (
    <header>
      <div className="modeler-request-title">
        <p className="modeler-question">{request.text}</p>
        {pending.length > 1 && (
          <button type="button" className="link-btn" onClick={() => onToggle(!all)}>
            {t(all ? 'modeler.selectNone' : 'modeler.selectAll')}
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          title={t('modeler.removeRequest')}
          aria-label={t('modeler.removeRequest')}
          onClick={onRemove}
        >
          <Trash2 size={13} />
        </button>
      </div>
      {request.note && <p className="modeler-note">{request.note}</p>}
      {!request.changes.length && <p className="faint modeler-note">{t('modeler.noChange')}</p>}
      {!!request.ignored && (
        <p className="faint modeler-note">{t('modeler.ignored', { count: request.ignored })}</p>
      )}
    </header>
  );
}

/** Un changement : case, titre, raison, ce qui l'empêche ou ce qu'il faut savoir. */
function ChangeRow({
  change,
  outcome,
  disabled,
  onToggle,
  onShow,
}: {
  change: ModelChange;
  outcome: Outcome | undefined;
  disabled: boolean;
  onToggle: (on: boolean) => void;
  onShow: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { title, detail, columns } = describe(t, change.operation);
  const problem = change.done ? undefined : outcome?.problem;
  return (
    <li className={`modeler-change${change.done ? ' done' : ''}${problem ? ' blocked' : ''}`}>
      {change.done ? (
        <span className="modeler-change-state" title={t('modeler.done')}>
          <Check size={14} />
        </span>
      ) : problem ? (
        <span className="modeler-change-state">
          <Ban size={14} />
        </span>
      ) : (
        <input
          type="checkbox"
          checked={change.on}
          disabled={disabled}
          aria-label={title}
          onChange={(e) => onToggle(e.target.checked)}
        />
      )}
      <div className="modeler-change-text">
        <button type="button" className="modeler-change-title" onClick={onShow}>
          {title}
        </button>
        {detail &&
          (columns ? (
            <button
              type="button"
              className="modeler-change-detail"
              aria-expanded={open}
              title={t('modeler.details')}
              onClick={() => setOpen(!open)}
            >
              <ChevronRight size={12} className={open ? 'rotated' : undefined} /> {detail}
            </button>
          ) : (
            <span className="modeler-change-detail mono">{detail}</span>
          ))}
        <AnimatePresence initial={false}>
          {open && columns && (
            <motion.dl
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18 }}
            >
              {columns.map((c) => (
                <div key={c.name}>
                  <dt>{c.name}</dt>
                  <dd>
                    {c.text}
                    {c.comment && <span className="faint"> — {c.comment}</span>}
                  </dd>
                </div>
              ))}
            </motion.dl>
          )}
        </AnimatePresence>
        {change.reason && <p className="modeler-change-reason">{change.reason}</p>}
        {problem && (
          <p className="modeler-change-problem">
            {t(`modeler.problems.${problem.code}`, { name: problem.name })}
          </p>
        )}
        {!change.done &&
          outcome?.warnings.map((w, i) => (
            <p key={i} className="modeler-change-warning">
              <TriangleAlert size={12} /> {t(`modeler.warnings.${w.code}`, { name: w.name })}
            </p>
          ))}
      </div>
    </li>
  );
}
