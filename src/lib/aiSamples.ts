// Échantillon de données pour l'IA (option, désactivable : Réglages › IA) : quelques lignes
// réelles des tables utiles à une demande, pour que le modèle comprenne les valeurs (codes,
// formats, unités) et écrive des filtres justes. Ici, sans état et testé (`aiSamples.test.ts`) :
// la requête de lecture selon la base, et le texte envoyé — valeurs raccourcies, binaires
// omis, colonnes sensibles (mots de passe, jetons, IBAN…) masquées. Lecture dans la session
// de l'onglet : `readSamples` de `lib/aiActions.ts`.

import { quoteIdent, schemaIdent } from './sql/ident';
import type { ColumnMeta, Provider, Row } from './types';

/** Réglage : jamais d'échantillon, au choix à chaque demande, ou joint d'office. */
export type AiSamplesMode = 'never' | 'ask' | 'always';

/** Lignes par table proposées dans les réglages. */
export const SAMPLE_ROWS = [3, 5, 10, 20] as const;
/** Tables échantillonnées au plus (les plus utiles : citées par la demande, puis liées). */
export const SAMPLE_TABLES = 5;
/** Colonnes montrées au plus par table. */
const MAX_COLUMNS = 30;
/** Longueur d'une valeur montrée au plus. */
const MAX_VALUE = 60;

/** Requête des premières lignes d'une table ; `null` quand la base ne s'y prête pas. */
export function sampleStatement(
  provider: Provider,
  schema: string,
  table: string,
  rows: number,
): string | null {
  const n = Math.max(1, Math.min(100, Math.floor(rows)));
  // Salesforce : SOQL, objets nommés seuls ; FIELDS(ALL) demande LIMIT 200 au plus.
  if (provider === 'salesforce') return `SELECT FIELDS(ALL) FROM ${table} LIMIT ${n}`;
  const name = schema
    ? `${schemaIdent(provider, schema)}.${quoteIdent(provider, table)}`
    : quoteIdent(provider, table);
  switch (provider) {
    case 'sql-server':
      return `SELECT TOP ${n} * FROM ${name}`;
    case 'oracle':
      // ROWNUM plutôt que FETCH FIRST : lu aussi par les versions d'avant 12c.
      return `SELECT * FROM ${name} WHERE ROWNUM <= ${n}`;
    default:
      return `SELECT * FROM ${name} LIMIT ${n}`;
  }
}

/**
 * Colonne dont les valeurs ne partent jamais, d'après son nom : mots de passe, secrets, jetons,
 * clés, empreintes, données bancaires ou d'identité.
 */
export function sensitiveColumn(name: string): boolean {
  const n = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  return /password|passwd|passphrase|pwd|secret|token|apikey|privatekey|salt|hash|iban|cvv|cvc|creditcard|cardnumber|ssn|socialsecurity|otp|pin$/.test(
    n,
  );
}

/** Valeur montrée : sur une ligne, raccourcie. */
function shown(value: Row[number], column: ColumnMeta): string {
  if (value === null || value === undefined) return 'NULL';
  if (column.kind === 'binary') return '(binary)';
  const text = String(value).replace(/\s+/g, ' ').trim();
  const cut = text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE - 1)}…` : text;
  return cut.replace(/\|/g, '¦');
}

/**
 * Texte d'un échantillon : nom de la table, puis les colonnes et une ligne par
 * enregistrement, séparées par « | ». Colonnes sensibles masquées (`***`), binaires omis.
 */
export function sampleText(table: string, columns: ColumnMeta[], rows: Row[]): string {
  if (!columns.length) return '';
  const kept = columns.slice(0, MAX_COLUMNS);
  const hidden = kept.map((c) => sensitiveColumn(c.name));
  const lines = [
    `${table} (${rows.length} ${rows.length === 1 ? 'row' : 'rows'}${
      columns.length > kept.length ? `, first ${kept.length} of ${columns.length} columns` : ''
    })`,
    kept.map((c) => c.name).join(' | '),
    ...rows.map((row) =>
      kept.map((c, i) => (hidden[i] && row[i] !== null ? '***' : shown(row[i], c))).join(' | '),
    ),
  ];
  return lines.join('\n');
}

/**
 * Échantillon joint à une demande : interdit par le poste (`DATANUKI_AI=nodata`) ou par le
 * réglage `never` d'abord, puis le choix de la demande.
 */
export const samplesWanted = (
  mode: AiSamplesMode,
  choice: boolean | undefined,
  forbidden = false,
) => !forbidden && mode !== 'never' && (choice ?? mode === 'always');
