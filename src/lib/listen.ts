// Écouteur de notifications de la base (panneau « Écouteur ») : mécanismes de chaque moteur
// (miroir de `ListenKind::for_provider`, `notifications.rs`), ce que chacun accepte, scripts
// d'envoi d'essai à exécuter dans une feuille, sources saisies, texte d'une notification.
// Module sans état, testé (`listen.test.ts`).

import type { DbNotification, ListenKind, Provider } from './types';

/** Mécanismes que chaque moteur sait écouter (aucun : MySQL, MariaDB, SQLite, DuckDB…). */
export const LISTEN_KINDS: Partial<Record<Provider, ListenKind[]>> = {
  postgres: ['pg-notify'],
  oracle: ['oracle-alert', 'oracle-pipe', 'oracle-queue', 'oracle-change'],
  'sql-server': ['sql-server-queue'],
};

export const listenKinds = (provider: Provider): ListenKind[] => LISTEN_KINDS[provider] ?? [];

/** Une seule source (une file) ; les autres mécanismes en acceptent plusieurs. */
export const singleSource = (kind: ListenKind) =>
  kind === 'oracle-queue' || kind === 'sql-server-queue';

/** Sources saisies sur plusieurs lignes : requêtes SQL (CQN), sinon des noms. */
export const queryKind = (kind: ListenKind) => kind === 'oracle-change';

/** Envoi d'essai depuis le panneau (sinon : script à exécuter dans une feuille). */
export const sendable = (kind: ListenKind) =>
  kind === 'pg-notify' ||
  kind === 'oracle-alert' ||
  kind === 'oracle-pipe' ||
  kind === 'oracle-queue';

/**
 * Sources d'une saisie : une requête par bloc séparé d'une ligne vide (CQN), sinon un nom par
 * ligne ou séparé par des virgules ; vides et doublons retirés.
 */
export function parseSources(kind: ListenKind, text: string): string[] {
  const parts = queryKind(kind) ? text.split(/\n\s*\n|;\s*(?:\n|$)/) : text.split(/[\n,]/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const value = part.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return singleSource(kind) ? out.slice(0, 1) : out;
}

/** Littéral SQL entre apostrophes (doublées). */
const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** Dernière partie d'un nom (`dbo.MaFile` → `MaFile`), délimiteurs retirés. */
function baseName(name: string): string {
  const last = name.trim().split('.').pop() ?? name;
  return last.replace(/^[["]|[\]"]$/g, '');
}

/** Table lue par une requête (première après FROM), pour l'exemple de modification. */
export function queryTable(query: string): string | null {
  const m = /\bfrom\s+((?:"[^"]+"|[\w$#]+)(?:\.(?:"[^"]+"|[\w$#]+))?)/i.exec(query);
  return m ? m[1] : null;
}

/**
 * Script d'envoi d'une notification d'essai, à exécuter dans une feuille (depuis une autre
 * session que l'écoute : c'est le cas d'une feuille) ; `null` sans source.
 */
export function sendScript(kind: ListenKind, target: string, payload: string): string | null {
  const name = target.trim();
  if (!name) return null;
  switch (kind) {
    case 'pg-notify':
      return `SELECT pg_notify(${literal(name)}, ${literal(payload)});`;
    case 'oracle-alert':
      return `BEGIN\n  DBMS_ALERT.SIGNAL(${literal(name)}, ${literal(payload)});\n  COMMIT;\nEND;`;
    case 'oracle-pipe':
      return [
        'DECLARE',
        '  status INTEGER;',
        'BEGIN',
        `  DBMS_PIPE.PACK_MESSAGE(${literal(payload)});`,
        `  status := DBMS_PIPE.SEND_MESSAGE(${literal(name)});`,
        'END;',
      ].join('\n');
    case 'oracle-queue':
      return [
        'DECLARE',
        '  options DBMS_AQ.ENQUEUE_OPTIONS_T;',
        '  props DBMS_AQ.MESSAGE_PROPERTIES_T;',
        '  id RAW(16);',
        'BEGIN',
        `  DBMS_AQ.ENQUEUE(${literal(name)}, options, props,`,
        `    UTL_RAW.CAST_TO_RAW(${literal(payload)}), id);`,
        '  COMMIT;',
        'END;',
      ].join('\n');
    case 'oracle-change': {
      const table = queryTable(name) ?? 'ma_table';
      return [
        '-- Modifier une ligne d’une table lue par la requête enregistrée, puis valider :',
        `UPDATE ${table} SET colonne = colonne WHERE ROWNUM = 1;`,
        'COMMIT;',
      ].join('\n');
    }
    case 'sql-server-queue': {
      const service = `${baseName(name)}_Service`;
      return [
        '-- Préparation (une fois) : la file et un service sur elle.',
        `-- CREATE QUEUE ${name};`,
        `-- CREATE SERVICE [${service}] ON QUEUE ${name} ([DEFAULT]);`,
        'DECLARE @h uniqueidentifier;',
        `BEGIN DIALOG CONVERSATION @h FROM SERVICE [${service}] TO SERVICE N${literal(service)}`,
        '  ON CONTRACT [DEFAULT] WITH ENCRYPTION = OFF;',
        `SEND ON CONVERSATION @h MESSAGE TYPE [DEFAULT] (CAST(N${literal(payload)} AS varbinary(max)));`,
      ].join('\n');
    }
  }
}

/** Contenu mis en forme : JSON indenté, sinon tel quel. */
export function prettyPayload(payload: string): string {
  const text = payload.trim();
  if (!/^[[{]/.test(text)) return payload;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return payload;
  }
}

/** Notification en une ligne de texte (copie, export) : heure, source, contenu, détails. */
export function notificationLine(n: DbNotification, at: number): string {
  const time = new Date(at).toISOString();
  const details = n.details.map((d) => `${d.name}=${d.value}`).join(' ');
  return [time, n.kind, n.source, n.payload ?? '', details].join('\t').trimEnd();
}

/** Notifications gardées au plus par connexion (les plus anciennes partent). */
export const MAX_RECEIVED = 2000;
