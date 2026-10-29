import { AnimatePresence, motion } from 'motion/react';
import { BellOff, Copy, Eraser, FileCode2, Radio, Send, Square } from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { currentLocale, useT } from '../../i18n';
import {
  draftFor,
  copyReceived,
  insertSendScript,
  sendTest,
  startListening,
  stopListening,
} from '../../lib/listenActions';
import { listenKinds, prettyPayload, queryKind, sendable, singleSource } from '../../lib/listen';
import type { ListenKind, Provider } from '../../lib/types';
import { useListeners, type ListenDraft, type Received } from '../../store/listeners';
import { Select } from '../Select';
import { Empty } from '../ui';

/** Heure d'une notification, à la milliseconde (plusieurs peuvent arriver dans la seconde). */
const timeOf = (at: number) =>
  new Date(at).toLocaleTimeString(currentLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3,
  });

/**
 * Panneau « Écouteur » : écoute à la demande des notifications que la base envoie (LISTEN /
 * NOTIFY, alertes et tubes Oracle, files AQ ou Service Broker, changements CQN), sur une
 * connexion à part ; essai d'envoi, liste des notifications reçues.
 */
export function ListenerPanel({
  tabId,
  connectionId,
  provider,
}: {
  tabId: string;
  connectionId: string;
  provider: Provider;
}) {
  const t = useT();
  const kinds = listenKinds(provider);
  // Astuce React : un sélecteur zustand doit rendre une valeur stable ; la saisie par défaut,
  // recréée à chaque appel, est donc calculée à part (`useMemo`), pas dans le sélecteur.
  const saved = useListeners((s) => s.drafts[connectionId]);
  const draft = useMemo(() => draftFor(saved, provider), [saved, provider]);
  const active = useListeners((s) => s.active[tabId]);
  const received = useListeners((s) => s.received[tabId]);
  // Panneau affiché : ce qui arrive est vu (la pastille de l'onglet retombe à zéro).
  const unseen = useListeners((s) => s.unseen[tabId] ?? 0);
  useEffect(() => {
    if (unseen) useListeners.getState().markSeen(tabId);
  }, [tabId, unseen]);

  if (!kinds.length)
    return (
      <Empty icon={<BellOff size={26} />} title={t('listen.unsupported')}>
        <span className="faint">{t('listen.unsupportedHint')}</span>
      </Empty>
    );

  const edit = (patch: Partial<ListenDraft>) =>
    useListeners.getState().setDraft(connectionId, { ...draft, ...patch });
  const listening = !!active;
  const list = received ?? [];

  return (
    <div className="listener-panel">
      <div className="listener-form">
        {kinds.length > 1 && (
          <label className="field">
            <span className="field-label">{t('listen.kind')}</span>
            <Select<ListenKind>
              value={draft.kind}
              disabled={listening}
              aria-label={t('listen.kind')}
              options={kinds.map((value) => ({ value, label: t(`listen.kinds.${value}`) }))}
              onChange={(kind) => edit({ kind })}
            />
          </label>
        )}
        <label className="field">
          <span className="field-label">{t(`listen.sources.${draft.kind}`)}</span>
          {singleSource(draft.kind) ? (
            <input
              className="input"
              value={draft.sources}
              disabled={listening}
              spellCheck={false}
              placeholder={t(`listen.placeholders.${draft.kind}`)}
              onChange={(e) => edit({ sources: e.target.value })}
            />
          ) : (
            <textarea
              className={`input${queryKind(draft.kind) ? ' mono' : ''}`}
              rows={queryKind(draft.kind) ? 4 : 2}
              value={draft.sources}
              disabled={listening}
              spellCheck={false}
              placeholder={t(`listen.placeholders.${draft.kind}`)}
              onChange={(e) => edit({ sources: e.target.value })}
            />
          )}
          <span className="field-help">{t(`listen.hints.${draft.kind}`)}</span>
        </label>
        {draft.kind === 'oracle-queue' && (
          <div className="listener-queue">
            <input
              className="input"
              value={draft.consumer}
              disabled={listening}
              aria-label={t('listen.consumer')}
              placeholder={`${t('listen.consumer')} · ${t('listen.consumerPlaceholder')}`}
              onChange={(e) => edit({ consumer: e.target.value })}
            />
            <label className="check">
              <input
                type="checkbox"
                checked={draft.browse}
                disabled={listening}
                onChange={(e) => edit({ browse: e.target.checked })}
              />
              {t('listen.browse')}
            </label>
          </div>
        )}
        <div className="listener-actions">
          {listening ? (
            <button
              type="button"
              className="btn"
              disabled={active.stopping}
              onClick={() => stopListening(tabId)}
            >
              <Square size={13} /> {active.stopping ? t('listen.stopping') : t('listen.stop')}
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              onClick={() => void startListening(tabId, draft)}
            >
              <Radio size={14} /> {t('listen.start')}
            </button>
          )}
          <span className={`listener-status${listening ? ' on' : ''}`}>
            <span className="listener-dot" />
            {listening
              ? t('listen.listening', {
                  time: new Date(active.startedAt).toLocaleTimeString(currentLocale()),
                })
              : t('listen.idle')}
          </span>
        </div>
        <fieldset className="listener-test">
          <legend>{t('listen.test')}</legend>
          {!queryKind(draft.kind) && (
            <input
              className="input"
              value={draft.payload}
              aria-label={t('listen.payload')}
              placeholder={t('listen.payloadPlaceholder')}
              onChange={(e) => edit({ payload: e.target.value })}
            />
          )}
          <div className="listener-test-actions">
            {sendable(draft.kind) && (
              <button
                type="button"
                className="btn small"
                title={t('listen.sendHint')}
                onClick={() => void sendTest(tabId, draft)}
              >
                <Send size={12} /> {t('listen.send')}
              </button>
            )}
            <button
              type="button"
              className="btn small ghost"
              title={t('listen.scriptHint')}
              onClick={() => insertSendScript(tabId, draft)}
            >
              <FileCode2 size={12} /> {t('listen.script')}
            </button>
          </div>
        </fieldset>
      </div>
      <div className="listener-received-head">
        <span>
          {t('listen.received')}{' '}
          <span className="faint">{t('listen.count', { count: list.length })}</span>
        </span>
        <span className="grow" />
        <button
          type="button"
          className="icon-btn"
          disabled={!list.length}
          title={t('listen.copy')}
          aria-label={t('listen.copy')}
          onClick={() => copyReceived(tabId)}
        >
          <Copy size={13} />
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!list.length}
          title={t('listen.clear')}
          aria-label={t('listen.clear')}
          onClick={() => useListeners.getState().clear(tabId)}
        >
          <Eraser size={13} />
        </button>
      </div>
      {list.length === 0 ? (
        <div className="listener-empty faint">
          <strong>{t('listen.empty')}</strong>
          <span>{t(listening ? 'listen.emptyListening' : 'listen.emptyIdle')}</span>
        </div>
      ) : (
        <ul className="listener-list">
          {/* Astuce React : `initial={false}` sur AnimatePresence n'anime pas les lignes déjà
              là au montage du panneau, seulement celles qui arrivent ensuite. */}
          <AnimatePresence initial={false}>
            {list.map((item) => (
              <NotificationRow key={item.id} item={item} />
            ))}
          </AnimatePresence>
        </ul>
      )}
    </div>
  );
}

/** Une notification reçue ; un clic déplie son contenu (JSON indenté). */
const NotificationRow = memo(function NotificationRow({ item }: { item: Received }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { notification: n } = item;
  return (
    <motion.li
      className={`listener-item${open ? ' open' : ''}`}
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      onClick={() => setOpen((o) => !o)}
    >
      <div className="listener-item-head">
        <span className="listener-time">{timeOf(item.at)}</span>
        <span className="listener-source">{n.source}</span>
        {n.details.map((d, i) => (
          <span key={i} className="listener-detail" title={t(`listen.fields.${d.name}`)}>
            <span className="faint">{t(`listen.fields.${d.name}`)}</span> {d.value}
          </span>
        ))}
      </div>
      {n.payload !== null ? (
        <pre className="listener-payload">{open ? prettyPayload(n.payload) : n.payload}</pre>
      ) : (
        // Changement (CQN) : la table, l'opération et la ligne disent tout.
        n.kind !== 'oracle-change' && (
          <span className="listener-payload faint">{t('listen.noPayload')}</span>
        )
      )}
    </motion.li>
  );
});

/** Pastille de l'onglet : notifications pas encore vues, ou un point quand l'écoute tourne. */
export function ListenerBadge({ tabId }: { tabId: string }) {
  const unseen = useListeners((s) => s.unseen[tabId] ?? 0);
  const listening = useListeners((s) => !!s.active[tabId]);
  if (unseen > 0) return <span className="results-badge">{unseen > 99 ? '99+' : unseen}</span>;
  return listening ? <span className="listener-dot listener-badge-dot" /> : null;
}
