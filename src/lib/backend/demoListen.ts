// Démonstration : écouteur de notifications simulé, comme le moteur (`notifications.rs`). Une
// notification d'essai arrive aux écoutes de la même connexion ; une modification exécutée
// dans une feuille (INSERT, UPDATE, DELETE) arrive aux écoutes CQN qui lisent sa table ; une
// file reçoit de temps en temps une commande, comme si une application la remplissait.

import type { EngineError } from '../../i18n/errors';
import { listenKinds, queryTable } from '../listen';
import type { DbNotification, ListenKind, ListenRequest, NotifyMessage, Provider } from '../types';

interface DemoListener {
  connectionId: string;
  kind: ListenKind;
  sources: string[];
  emit: (notification: DbNotification) => void;
  stop: () => void;
}

const listeners = new Map<string, DemoListener>();

const unsupported = (): EngineError => ({ code: 'unsupported', subject: 'notifications' });

/** Noms comparés comme la base : casse ignorée sous Oracle et SQL Server, gardée ailleurs. */
const sameName = (kind: ListenKind, a: string, b: string) =>
  kind === 'pg-notify' ? a === b : a.trim().toLowerCase() === b.trim().toLowerCase();

/** Table sans schéma ni délimiteurs, en minuscules. */
const bareTable = (name: string) =>
  (name.split('.').pop() ?? name).replace(/["[\]`]/g, '').toLowerCase();

let orderNumber = 1041;

/** Commande simulée d'une file (JSON, comme souvent dans une file de messages). */
function demoOrder(kind: ListenKind, queue: string): DbNotification {
  orderNumber += 1;
  const order = {
    commande: orderNumber,
    client: ['Kochhar', 'De Haan', 'Hunold', 'Ernst'][orderNumber % 4],
    montant: Math.round(((orderNumber * 37) % 900) + 99.9),
    statut: 'validee',
  };
  return {
    kind,
    source: queue,
    payload: JSON.stringify(order),
    details:
      kind === 'oracle-queue'
        ? [
            { name: 'message-type', value: 'RAW' },
            { name: 'message-id', value: `0x${(orderNumber * 7919).toString(16).toUpperCase()}` },
            { name: 'priority', value: '1' },
          ]
        : [
            { name: 'message-type', value: 'DEFAULT' },
            {
              name: 'conversation',
              value: `2B6F${orderNumber}-9C1E-4D2A-B5F0-7E3A1C0D${orderNumber}`,
            },
          ],
  };
}

/** Écoute simulée, jusqu'à `demoListenStop`. */
export function demoListen(
  connectionId: string,
  provider: Provider,
  request: ListenRequest,
  opId: string,
  emit: (notification: DbNotification) => void,
): Promise<void> {
  if (!listenKinds(provider).includes(request.kind)) return Promise.reject(unsupported());
  const sources = request.sources.map((s) => s.trim()).filter(Boolean);
  if (!sources.length) return Promise.reject({ code: 'missingParameter', subject: 'sources' });
  return new Promise((resolve) => {
    // Files : une application qui les remplit de temps en temps.
    const queue = request.kind === 'oracle-queue' || request.kind === 'sql-server-queue';
    const timer = queue
      ? setInterval(() => emit(demoOrder(request.kind, sources[0])), 9000)
      : undefined;
    listeners.set(opId, {
      connectionId,
      kind: request.kind,
      sources,
      emit,
      stop: () => {
        if (timer) clearInterval(timer);
        listeners.delete(opId);
        resolve();
      },
    });
  });
}

export function demoListenStop(opId: string) {
  // Le moteur rend la main au plus tard après un tour d'attente.
  setTimeout(() => listeners.get(opId)?.stop(), 300);
}

/** Notification d'essai, reçue par les écoutes de la connexion sur la même source. */
export function demoNotify(connectionId: string, provider: Provider, message: NotifyMessage) {
  if (!listenKinds(provider).includes(message.kind) || message.kind === 'oracle-change')
    throw unsupported();
  if (message.kind === 'sql-server-queue') throw unsupported();
  const target = message.target.trim();
  const payload = message.payload === '' ? null : message.payload;
  setTimeout(() => {
    for (const l of listeners.values()) {
      if (l.connectionId !== connectionId || l.kind !== message.kind) continue;
      const source = l.sources.find((s) => sameName(l.kind, s, target));
      if (!source) continue;
      l.emit({
        kind: l.kind,
        source,
        payload,
        details:
          l.kind === 'pg-notify'
            ? [{ name: 'sender', value: String(4000 + (target.length % 97)) }]
            : l.kind === 'oracle-queue'
              ? [{ name: 'message-type', value: 'RAW' }]
              : [],
      });
    }
  }, 150);
}

/** Modification exécutée dans une feuille : signalée aux écoutes CQN qui lisent sa table. */
export function demoDataChanged(connectionId: string, sql: string, affected: number | null) {
  const m =
    /^\s*(insert\s+into|update|delete\s+from)\s+((?:"[^"]+"|[\w$#]+)(?:\.(?:"[^"]+"|[\w$#]+))?)/i.exec(
      sql,
    );
  if (!m) return;
  const operation = m[1].split(/\s+/)[0].toUpperCase();
  const table = bareTable(m[2]);
  for (const l of listeners.values()) {
    if (l.connectionId !== connectionId || l.kind !== 'oracle-change') continue;
    const watched = l.sources.some((q) => {
      const t = queryTable(q);
      return t !== null && bareTable(t) === table;
    });
    if (!watched) continue;
    const rows = Math.max(1, Math.min(affected ?? 1, 5));
    for (let i = 0; i < rows; i++)
      l.emit({
        kind: 'oracle-change',
        source: `HR.${table.toUpperCase()}`,
        payload: null,
        details: [
          { name: 'operation', value: operation },
          { name: 'rowid', value: `AAAR5kAAEAAAACX${String.fromCharCode(65 + i)}AA` },
        ],
      });
  }
}
