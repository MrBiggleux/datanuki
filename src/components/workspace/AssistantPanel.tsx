import { AnimatePresence, motion } from 'motion/react';
import {
  Bug,
  ChevronRight,
  DatabaseZap,
  HeartPulse,
  History,
  List,
  ListOrdered,
  MessageSquarePlus,
  MessagesSquare,
  Network,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Rows3,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import {
  askAi,
  askChat,
  explainPlan,
  insertSql,
  optimizeQuery,
  replaceSql,
  resumeChat,
  stopAnswer,
} from '../../lib/aiActions';
import { relativeTime } from '../../lib/format';
import { indexKey, scheduleIndex, schemaIndex, useSchemaIndex } from '../../lib/schemaIndex';
import type { Dialect } from '../../lib/sql/dialect';
import {
  answerTitle,
  chatThread,
  chatThreads,
  currentThread,
  showThread,
  threadOf,
  useAiAnswers,
  useAssistantView,
  useSamplesOn,
  type AiAnswer,
  type AnswerKind,
  type ChatThreadInfo,
} from '../../store/aiAnswers';
import { openAiSettings, useAiEnabled, useAiReady } from '../../store/assist';
import { useResults } from '../../store/results';
import { useSessions } from '../../store/sessions';
import { useSettings } from '../../store/settings';
import { useTabs } from '../../store/tabs';
import { AiAnswerView } from '../AiAnswerView';
import { confirm } from '../../store/ui';
import { Empty, Segmented, Spinner, Switch } from '../ui';
import { AiSampleSwitch } from './AiSampleSwitch';

const KIND_ICONS: Record<AnswerKind, typeof Bug> = {
  'explain-error': Bug,
  'explain-query': Sparkles,
  'explain-plan': Network,
  optimize: Zap,
  chat: MessagesSquare,
  'explain-finding': HeartPulse,
  'checkup-summary': ListOrdered,
};

/** Exemples de questions proposés quand la discussion est vide. */
const CHAT_EXAMPLES = ['appError', 'timeout', 'design'] as const;

// Astuce React (zustand) : un sélecteur doit renvoyer la même référence si rien ne change.
const NO_ANSWERS: AiAnswer[] = [];

/**
 * Panneau « Assistant IA » (ancrable, à droite d'origine) : les réponses de l'IA pour la
 * feuille affichée, la plus récente en haut, ou l'historique de la connexion (gardé par le
 * moteur, par jour) ; le SQL proposé s'insère dans l'éditeur ou remplace l'instruction
 * d'origine.
 */
export function AssistantView(props: { tabId: string; sheetId: string; dialect: Dialect }) {
  return (
    <div className="assistant-view">
      <SchemaIndexStatus tabId={props.tabId} />
      <Answers {...props} />
    </div>
  );
}

/**
 * État de l'index du schéma (`lib/schemaIndex.ts`) : la structure que l'IA connaît, lue en
 * arrière-plan, et de quoi la relire.
 */
function SchemaIndexStatus({ tabId }: { tabId: string }) {
  const t = useT();
  const info = useSessions((s) => s.byTab[tabId]?.info);
  const tabSchema = useTabs((s) => s.tabs.find((x) => x.id === tabId)?.schema);
  const schema = tabSchema || info?.server.defaultSchema || '';
  const key = info ? indexKey(info.sessionId, schema) : '';
  const entry = useSchemaIndex((s) => s.byKey[key]);
  // Panneau ouvert sur une session pas encore indexée (IA activée après la connexion).
  useEffect(() => {
    if (info && schema) scheduleIndex(info.sessionId, schema);
  }, [info, schema]);
  if (!info || !entry) return null;
  const text =
    entry.status === 'indexing'
      ? t('assist.panel.indexing', { schema })
      : entry.status === 'error'
        ? t('assist.panel.indexFailed', { schema })
        : t('assist.panel.indexed', {
            schema,
            tables: entry.tables,
            relations: entry.relations,
          });
  return (
    <div className="assistant-index" title={`${text}\n${t('assist.panel.indexHint')}`}>
      {entry.status === 'indexing' ? <Spinner size={12} /> : <DatabaseZap size={13} />}
      <span>{text}</span>
      <button
        type="button"
        className="icon-btn small"
        title={t('assist.panel.reindex')}
        aria-label={t('assist.panel.reindex')}
        disabled={entry.status === 'indexing'}
        onClick={() => void schemaIndex(info.sessionId, schema, true).catch(() => undefined)}
      >
        <RefreshCw size={12} />
      </button>
    </div>
  );
}

/** Jour d'une réponse : aujourd'hui, hier, sinon la date. */
function dayLabel(at: number, t: ReturnType<typeof useT>, locale: string) {
  const day = new Date(at).setHours(0, 0, 0, 0);
  const today = new Date().setHours(0, 0, 0, 0);
  if (day === today) return t('assist.panel.today');
  if (today - day <= 86_400_000 * 1.5) return t('assist.panel.yesterday');
  return new Date(at).toLocaleDateString(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

type View = 'sheet' | 'chat' | 'history';

function Answers({
  tabId,
  sheetId,
  dialect,
}: {
  tabId: string;
  sheetId: string;
  dialect: Dialect;
}) {
  const t = useT();
  const connectionId = useTabs((s) => s.tabs.find((x) => x.id === tabId)?.connectionId) ?? '';
  const all = useAiAnswers((s) => s.byConnection[connectionId] ?? NO_ANSWERS);
  // Vue gardée dans un store : « Discuter avec l'IA » (menu) ouvre directement la discussion.
  const view = useAssistantView((s) => s.view);
  const setView = (v: View) => useAssistantView.setState({ view: v });
  const [filter, setFilter] = useState('');
  // Dates relatives retraduites au changement de langue.
  const locale = useSettings((s) => s.language);
  // Historique de la connexion relu à la première ouverture du panneau.
  useEffect(() => {
    if (connectionId) void useAiAnswers.getState().load(connectionId);
  }, [connectionId]);
  // « Cette feuille » : les explications ; la discussion a sa propre vue.
  const mine = useMemo(
    () => all.filter((a) => a.sheetId === sheetId && a.kind !== 'chat'),
    [all, sheetId],
  );
  // Discussions gardées pour la connexion (toutes feuilles confondues).
  const chatCount = useMemo(() => chatThreads(all).length, [all]);
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q
      ? all.filter((a) =>
          [answerTitle(a), a.text, a.sheetTitle ?? ''].some((x) => x.toLowerCase().includes(q)),
        )
      : all;
  }, [all, filter]);

  const switcher = (
    <div className="assistant-views">
      <Segmented
        value={view}
        options={[
          { value: 'sheet', label: `${t('assist.panel.views.sheet')} · ${mine.length}` },
          {
            value: 'chat',
            label: chatCount
              ? `${t('assist.panel.views.chat')} · ${chatCount}`
              : t('assist.panel.views.chat'),
          },
          { value: 'history', label: `${t('assist.panel.views.history')} · ${all.length}` },
        ]}
        onChange={(v) => setView(v as View)}
      />
    </div>
  );

  if (view === 'chat') {
    return (
      <>
        {switcher}
        <ChatView tabId={tabId} sheetId={sheetId} dialect={dialect} connectionId={connectionId} />
      </>
    );
  }

  if (view === 'sheet') {
    return (
      <>
        {switcher}
        {mine.length === 0 ? (
          <Empty icon={<Sparkles size={26} />} title={t('assist.panel.empty')}>
            <span className="faint">{t('assist.panel.emptyHint')}</span>
          </Empty>
        ) : (
          <div className="assistant">
            <AnimatePresence initial={false}>
              {mine.map((answer) => (
                <AnswerCard
                  key={answer.id}
                  answer={answer}
                  tabId={tabId}
                  sheetId={sheetId}
                  dialect={dialect}
                />
              ))}
            </AnimatePresence>
            <p className="faint assistant-note">{t('assist.panel.note')}</p>
          </div>
        )}
      </>
    );
  }

  // Historique : toutes les réponses de la connexion, par jour, repliées.
  const days: { label: string; answers: AiAnswer[] }[] = [];
  for (const answer of shown) {
    const label = dayLabel(answer.at, t, locale);
    if (days.at(-1)?.label === label) days.at(-1)!.answers.push(answer);
    else days.push({ label, answers: [answer] });
  }
  return (
    <>
      {switcher}
      <div className="assistant-history-bar">
        <label className="tree-filter">
          <Search size={13} />
          <input
            value={filter}
            placeholder={t('assist.panel.historyFilter')}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="icon-btn small"
          title={t('assist.panel.clearHistory')}
          aria-label={t('assist.panel.clearHistory')}
          disabled={!all.some((a) => !a.opId)}
          onClick={() =>
            confirm({
              title: t('assist.panel.confirmClearHistory'),
              message: t('assist.panel.confirmClearHistoryBody', { count: all.length }),
              confirm: t('common.delete'),
              danger: true,
              onConfirm: () => useAiAnswers.getState().clearConnection(connectionId),
            })
          }
        >
          <Trash2 size={13} />
        </button>
      </div>
      {shown.length === 0 ? (
        <Empty icon={<History size={26} />} title={t('assist.panel.historyEmpty')}>
          <span className="faint">{t('assist.panel.historyHint')}</span>
        </Empty>
      ) : (
        <div className="assistant">
          {days.map((day) => (
            <section key={day.label} className="assistant-day">
              <h4 className="assistant-day-title">{day.label}</h4>
              {day.answers.map((answer) => (
                <AnswerCard
                  key={answer.id}
                  answer={answer}
                  tabId={tabId}
                  sheetId={sheetId}
                  dialect={dialect}
                  history
                />
              ))}
            </section>
          ))}
          <p className="faint assistant-note">{t('assist.panel.historyHint')}</p>
        </div>
      )}
    </>
  );
}

/**
 * Réponse de l'IA : demande, texte (SQL à insérer ou à substituer). Dans l'historique, repliée
 * (un clic sur l'en-tête la déplie), avec la feuille d'où venait la demande.
 */
function AnswerCard({
  answer,
  tabId,
  sheetId,
  dialect,
  history = false,
}: {
  answer: AiAnswer;
  tabId: string;
  sheetId: string;
  dialect: Dialect;
  history?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(!history);
  const locale = useSettings((s) => s.language);
  const Icon = KIND_ICONS[answer.kind];
  const store = useAiAnswers.getState();
  return (
    <motion.article
      className={`assistant-card${history ? ' in-history' : ''}${open ? '' : ' closed'}`}
      layout="position"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.16 }}
    >
      <header
        className="assistant-head"
        onClick={history ? () => setOpen((o) => !o) : undefined}
        title={history ? t(open ? 'assist.panel.collapse' : 'assist.panel.expand') : undefined}
      >
        {history && (
          <ChevronRight size={13} className={`tree-chevron${open ? ' open' : ''}`} aria-hidden />
        )}
        <Icon size={14} />
        <strong>{t(`assist.panel.kinds.${answer.kind}`)}</strong>
        <span className="faint">
          {history
            ? new Date(answer.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
            : relativeTime(answer.at)}
        </span>
        {history && answer.sheetTitle && (
          <span className="faint ellipsis assistant-sheet">· {answer.sheetTitle}</span>
        )}
        <span className="grow" />
        {history && answer.kind === 'chat' && (
          <button
            type="button"
            className="icon-btn small"
            title={t('assist.chat.resume')}
            aria-label={t('assist.chat.resume')}
            onClick={(e) => {
              e.stopPropagation();
              resumeChat(sheetId, threadOf(answer));
            }}
          >
            <MessagesSquare size={13} />
          </button>
        )}
        {answer.opId ? (
          <button
            type="button"
            className="btn small"
            onClick={(e) => {
              e.stopPropagation();
              stopAnswer(answer);
            }}
          >
            <Square size={11} /> {t('assist.panel.stop')}
          </button>
        ) : (
          <button
            type="button"
            className="icon-btn small"
            title={t('assist.panel.again')}
            aria-label={t('assist.panel.again')}
            onClick={(e) => {
              e.stopPropagation();
              // Dans la feuille, la nouvelle réponse remplace l'ancienne ; l'historique la garde.
              if (!history) store.remove(answer.connectionId, answer.id);
              void askAi(tabId, sheetId, answer.task);
            }}
          >
            <RotateCcw size={13} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn small"
          title={t('assist.panel.remove')}
          aria-label={t('assist.panel.remove')}
          disabled={!!answer.opId}
          onClick={(e) => {
            e.stopPropagation();
            store.remove(answer.connectionId, answer.id);
          }}
        >
          <X size={14} />
        </button>
      </header>
      <code className="assistant-sql" title={answerTitle(answer)}>
        {answerTitle(answer).slice(0, 160)}
      </code>
      {open &&
        (answer.text ? (
          <AiAnswerView
            text={answer.text}
            dialect={dialect}
            actions={{
              insert: (sql) => insertSql(tabId, sheetId, sql),
              replace:
                answer.kind === 'explain-error' || answer.kind === 'optimize'
                  ? (sql) => replaceSql(tabId, sheetId, answer.sql, sql)
                  : undefined,
            }}
          />
        ) : (
          <p className="faint assistant-note">
            <Spinner size={12} /> {t('assist.panel.writing')}
          </p>
        ))}
      {open && answer.cancelled && (
        <p className="faint assistant-note">{t('assist.panel.cancelled')}</p>
      )}
    </motion.article>
  );
}

/**
 * Discussion avec l'IA sur les bases de données : questions et réponses dans l'ordre de
 * lecture, la plus récente en bas ; chaque question part avec les échanges précédents de la
 * discussion (l'IA s'en souvient), la structure du schéma et, au choix, un échantillon des
 * tables citées. Les discussions sont gardées avec l'historique de la connexion : la liste
 * les rouvre (même depuis une autre feuille) pour les relire ou les poursuivre.
 */
function ChatView({
  tabId,
  sheetId,
  dialect,
  connectionId,
}: {
  tabId: string;
  sheetId: string;
  dialect: Dialect;
  connectionId: string;
}) {
  const t = useT();
  const ready = useAiReady();
  const all = useAiAnswers((s) => s.byConnection[connectionId] ?? NO_ANSWERS);
  const chosen = useAssistantView((s) => s.threads[sheetId]);
  const current = useMemo(() => currentThread(all, sheetId, chosen), [all, sheetId, chosen]);
  const thread = useMemo(() => (current ? chatThread(all, current) : NO_ANSWERS), [all, current]);
  const threads = useMemo(() => chatThreads(all), [all]);
  const busy = thread.some((a) => a.opId);
  const sampling = useSamplesOn(sheetId);
  const [draft, setDraft] = useState('');
  const [attach, setAttach] = useState(false);
  const [listing, setListing] = useState(false);
  const info = useSessions((s) => s.byTab[tabId]?.info);
  const tabSchema = useTabs((s) => s.tabs.find((x) => x.id === tabId)?.schema);
  const schema = tabSchema || info?.server.defaultSchema || '…';
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // Astuce React : l'effet suit le nombre d'échanges et la longueur de la dernière réponse
  // (qui arrive au fil de l'eau) ; la discussion reste collée en bas pendant qu'elle s'écrit.
  const last = thread.at(-1)?.text.length ?? 0;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread.length, last, listing]);
  useEffect(() => {
    if (!listing) input.current?.focus();
  }, [listing]);

  const send = () => {
    if (!draft.trim() || busy) return;
    void askChat(tabId, sheetId, draft, attach);
    setDraft('');
  };
  const newThread = () => {
    showThread(sheetId, crypto.randomUUID());
    setListing(false);
    input.current?.focus();
  };
  const title = thread.length ? answerTitle(thread[0]) : t('assist.chat.newThread');

  return (
    <div className="assistant-chat">
      <div className="assistant-chat-head">
        <MessagesSquare size={13} />
        <span className="ellipsis grow" title={title}>
          {title}
        </span>
        <button
          type="button"
          className={`btn small ghost${listing ? ' active' : ''}`}
          title={t('assist.chat.threadsHint')}
          aria-pressed={listing}
          onClick={() => setListing((l) => !l)}
        >
          <List size={13} /> {t('assist.chat.threads')}
          {threads.length > 0 && <span className="faint"> · {threads.length}</span>}
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('assist.chat.newThreadHint')}
          aria-label={t('assist.chat.newThread')}
          disabled={!listing && thread.length === 0}
          onClick={newThread}
        >
          <MessageSquarePlus size={14} />
        </button>
      </div>
      {listing ? (
        <ChatThreadList
          threads={threads}
          current={current}
          connectionId={connectionId}
          onOpen={(id) => {
            showThread(sheetId, id);
            setListing(false);
          }}
        />
      ) : (
        <>
          <div className="assistant-chat-thread" ref={scroller}>
            {thread.length === 0 ? (
              <Empty icon={<MessagesSquare size={26} />} title={t('assist.chat.empty')}>
                <span className="faint">
                  {t(sampling ? 'assist.chat.emptyHintSamples' : 'assist.chat.emptyHint', {
                    schema,
                  })}
                </span>
                {ready && (
                  <div className="assistant-chat-examples">
                    {CHAT_EXAMPLES.map((key) => (
                      <button
                        key={key}
                        type="button"
                        className="assistant-chat-example"
                        onClick={() => {
                          setDraft(t(`assist.chat.examples.${key}`));
                          input.current?.focus();
                        }}
                      >
                        {t(`assist.chat.examples.${key}`)}
                      </button>
                    ))}
                  </div>
                )}
              </Empty>
            ) : (
              <AnimatePresence initial={false}>
                {thread.map((answer) => (
                  <ChatExchange
                    key={answer.id}
                    answer={answer}
                    tabId={tabId}
                    sheetId={sheetId}
                    dialect={dialect}
                  />
                ))}
              </AnimatePresence>
            )}
          </div>
          {ready ? (
            <form
              className="assistant-chat-composer"
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
            >
              <textarea
                ref={input}
                className="textarea"
                rows={3}
                value={draft}
                placeholder={t('assist.chat.placeholder')}
                aria-label={t('assist.chat.placeholder')}
                title={t('assist.chat.sendHint')}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  // Entrée envoie, Maj+Entrée va à la ligne (comme une messagerie).
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
              />
              <div className="assistant-chat-bar">
                <div className="assistant-chat-options">
                  <label className="assistant-chat-attach" title={t('assist.chat.attach')}>
                    <Switch on={attach} onChange={setAttach} label={t('assist.chat.attach')} />
                    <Paperclip size={13} />
                    <span className="ellipsis">{t('assist.chat.attach')}</span>
                  </label>
                  <AiSampleSwitch sheetId={sheetId} />
                </div>
                <span className="grow" />
                {busy ? (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      const running = thread.find((a) => a.opId);
                      if (running) stopAnswer(running);
                    }}
                  >
                    <Square size={11} /> {t('assist.panel.stop')}
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="btn small primary"
                    disabled={!draft.trim()}
                    title={t('assist.chat.sendHint')}
                  >
                    <Send size={13} /> {t('assist.chat.send')}
                  </button>
                )}
              </div>
              <p className="faint assistant-chat-note">
                {t(sampling ? 'assist.chat.noteSamples' : 'assist.chat.note')}
              </p>
            </form>
          ) : (
            <div className="ai-write-setup">
              <span className="grow faint">{t('assist.write.setup')}</span>
              <button type="button" className="btn small" onClick={openAiSettings}>
                {t('assist.write.openSettings')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Discussions gardées pour la connexion, la plus récemment poursuivie en haut : un clic la
 * rouvre dans la feuille ; la corbeille la supprime (après confirmation).
 */
function ChatThreadList({
  threads,
  current,
  connectionId,
  onOpen,
}: {
  threads: ChatThreadInfo[];
  current: string | null;
  connectionId: string;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const [filter, setFilter] = useState('');
  const all = useAiAnswers((s) => s.byConnection[connectionId] ?? NO_ANSWERS);
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return threads;
    // Recherche dans les questions et les réponses de chaque discussion.
    const hits = new Set(
      all
        .filter(
          (a) =>
            a.kind === 'chat' && [answerTitle(a), a.text].some((x) => x.toLowerCase().includes(q)),
        )
        .map(threadOf),
    );
    return threads.filter((th) => hits.has(th.id));
  }, [threads, all, filter]);
  return (
    <div className="assistant-chat-threads">
      {threads.length > 0 && (
        <label className="tree-filter">
          <Search size={13} />
          <input
            value={filter}
            autoFocus
            placeholder={t('assist.chat.threadsFilter')}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
      )}
      {shown.length === 0 ? (
        <Empty icon={<MessagesSquare size={26} />} title={t('assist.chat.noThreads')}>
          <span className="faint">{t('assist.chat.noThreadsHint')}</span>
        </Empty>
      ) : (
        <ul className="chat-threads">
          {shown.map((th) => (
            <li key={th.id} className={th.id === current ? 'current' : undefined}>
              <button type="button" className="chat-thread" onClick={() => onOpen(th.id)}>
                <span className="chat-thread-title ellipsis" title={th.title}>
                  {th.running && <Spinner size={10} />} {th.title}
                </span>
                <span className="chat-thread-meta faint ellipsis">
                  {t('assist.chat.exchanges', { count: th.count })} · {relativeTime(th.last)}
                  {th.sheetTitle ? ` · ${th.sheetTitle}` : ''}
                </span>
              </button>
              <button
                type="button"
                className="icon-btn small"
                title={t('assist.chat.removeThread')}
                aria-label={t('assist.chat.removeThread')}
                disabled={th.running}
                onClick={() =>
                  confirm({
                    title: t('assist.chat.confirmRemoveThread'),
                    message: t('assist.chat.confirmRemoveThreadBody', {
                      title: th.title.slice(0, 80),
                      count: th.count,
                    }),
                    confirm: t('common.delete'),
                    danger: true,
                    onConfirm: () => useAiAnswers.getState().removeThread(connectionId, th.id),
                  })
                }
              >
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Un échange de la discussion : la question (et l'instruction jointe), puis la réponse. */
function ChatExchange({
  answer,
  tabId,
  sheetId,
  dialect,
}: {
  answer: AiAnswer;
  tabId: string;
  sheetId: string;
  dialect: Dialect;
}) {
  const t = useT();
  const task = answer.task.kind === 'chat' ? answer.task : null;
  const store = useAiAnswers.getState();
  return (
    <motion.div
      className="chat-exchange"
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.18 }}
    >
      <div className="chat-msg user">
        <div className="chat-who">{t('assist.chat.you')}</div>
        <div className="chat-text">{task?.question}</div>
        {!!task?.sampled && (
          <div className="chat-sampled faint">
            <Rows3 size={11} /> {t('assist.chat.sampled', { count: task.sampled })}
          </div>
        )}
        {task?.sql && (
          <details className="chat-attached">
            <summary>
              <Paperclip size={11} /> {t('assist.chat.attached')}
            </summary>
            <pre className="mono">{task.sql}</pre>
          </details>
        )}
      </div>
      <div className="chat-msg ai">
        <div className="chat-who">
          <Sparkles size={12} /> {answer.model || t('assist.panel.title')}
          <span className="grow" />
          {!answer.opId && (
            <>
              <button
                type="button"
                className="icon-btn small"
                title={t('assist.panel.again')}
                aria-label={t('assist.panel.again')}
                onClick={() => {
                  store.remove(answer.connectionId, answer.id);
                  void askAi(tabId, sheetId, answer.task);
                }}
              >
                <RotateCcw size={12} />
              </button>
              <button
                type="button"
                className="icon-btn small"
                title={t('assist.panel.remove')}
                aria-label={t('assist.panel.remove')}
                onClick={() => store.remove(answer.connectionId, answer.id)}
              >
                <X size={13} />
              </button>
            </>
          )}
        </div>
        {answer.text ? (
          <AiAnswerView
            text={answer.text}
            dialect={dialect}
            actions={{ insert: (sql) => insertSql(tabId, sheetId, sql) }}
          />
        ) : (
          <p className="faint assistant-note">
            <Spinner size={12} /> {t('assist.panel.writing')}
          </p>
        )}
        {answer.cancelled && <p className="faint assistant-note">{t('assist.panel.cancelled')}</p>}
      </div>
    </motion.div>
  );
}

/** Bouton de l'en-tête du panneau : effacer les réponses de la feuille. */
export function AssistantActions({
  connectionId,
  sheetId,
}: {
  connectionId: string;
  sheetId: string;
}) {
  const t = useT();
  const count = useAiAnswers(
    (s) => (s.byConnection[connectionId] ?? NO_ANSWERS).filter((a) => a.sheetId === sheetId).length,
  );
  const running = useAiAnswers((s) =>
    (s.byConnection[connectionId] ?? NO_ANSWERS).some((a) => a.sheetId === sheetId && a.opId),
  );
  if (!count) return null;
  return (
    <button
      type="button"
      className="icon-btn small"
      title={t('assist.panel.clear')}
      aria-label={t('assist.panel.clear')}
      disabled={running}
      onClick={() => useAiAnswers.getState().clearSheet(connectionId, sheetId)}
    >
      <Trash2 size={13} />
    </button>
  );
}

/** Pastille de l'onglet : une réponse en cours d'arrivée. */
export function AssistantBadge({
  connectionId,
  sheetId,
}: {
  connectionId: string;
  sheetId: string;
}) {
  const running = useAiAnswers((s) =>
    (s.byConnection[connectionId] ?? NO_ANSWERS).some((a) => a.sheetId === sheetId && a.opId),
  );
  return running ? <Spinner size={10} /> : null;
}

/** Boutons du panneau Plan : expliquer le plan, aider à optimiser sa requête. */
export function PlanAiActions({ tabId, sheetId }: { tabId: string; sheetId: string }) {
  const t = useT();
  const enabled = useAiEnabled();
  const plan = useResults((s) => s.bySheet[sheetId]?.plan);
  if (!enabled || plan?.status !== 'done') return null;
  // Icônes seules : l'en-tête de la zone garde la place pour ses onglets.
  return (
    <>
      <button
        type="button"
        className="icon-btn small ai-action"
        title={t('assist.actions.explainPlan')}
        aria-label={t('assist.actions.explainPlan')}
        onClick={() => explainPlan(tabId, sheetId)}
      >
        <Sparkles size={14} />
      </button>
      <button
        type="button"
        className="icon-btn small ai-action"
        title={t('assist.actions.optimize')}
        aria-label={t('assist.actions.optimize')}
        onClick={() => void optimizeQuery(tabId, sheetId, plan.sql)}
      >
        <Zap size={14} />
      </button>
    </>
  );
}
