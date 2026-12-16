// Exécution d'un script sur plusieurs bases : celles d'un dossier ou d'une étiquette de
// l'accueil (une application déployée par client, par pays…), ou choisies une à une. Ici, sans état et testé
// (`multiRun.test.ts`) : bases visées, celles laissées de côté, instructions qu'une simulation
// (transaction annulée) ne peut pas couvrir, aperçu d'un résultat et rapport.
// Exécution : `lib/multiRunActions.ts` ; fenêtre : `MultiRunDialog`.

import { isInside, normalizeFolder, normalizeTag, normalizeTags } from './connectionList';
import { PROVIDER_DIALECTS } from './sql/dialect';
import { statementRisk, type RiskKind } from './sql/risk';
import { splitStatements } from './sql/split';
import { parseSqlPlus } from './sql/sqlplus';
import { needsPassword, type ExecOutcome, type Provider, type SavedConnection } from './types';

/**
 * Bases visées : un dossier de l'accueil (sous-dossiers compris), une étiquette, ou des
 * connexions choisies une à une (`ids`).
 */
export type MultiTarget =
  | { kind: 'folder'; folder: string }
  | { kind: 'tag'; tag: string }
  | { kind: 'manual'; ids: string[] };

/** Connexions visées, triées par dossier puis par nom (ordre stable du rapport). */
export function targetConnections(
  connections: SavedConnection[],
  target: MultiTarget,
): SavedConnection[] {
  const wanted = (c: SavedConnection) => {
    switch (target.kind) {
      case 'folder':
        return isInside(normalizeFolder(c.folder), normalizeFolder(target.folder));
      case 'tag': {
        const tag = normalizeTag(target.tag).toLowerCase();
        return normalizeTags(c.tags).some((t) => t.toLowerCase() === tag);
      }
      case 'manual':
        return target.ids.includes(c.id);
    }
  };
  return connections
    .filter(wanted)
    .sort(
      (a, b) =>
        normalizeFolder(a.folder).localeCompare(normalizeFolder(b.folder)) ||
        a.name.localeCompare(b.name),
    );
}

/** Pourquoi une base est laissée de côté. */
export type SkipReason = 'read-only' | 'password' | 'salesforce' | 'auto-commit';

/**
 * Base qu'on ne peut pas modifier d'ici : en lecture seule (garde-fou de la connexion),
 * Salesforce (lecture seule), ou sans mot de passe enregistré (à saisir d'abord, par
 * « Vérifier les connexions »). `writes` : le script modifie la base.
 */
export function skipReason(connection: SavedConnection, writes: boolean): SkipReason | null {
  if (needsPassword(connection) && !connection.hasPassword) return 'password';
  if (!writes) return null;
  if (connection.provider === 'salesforce') return 'salesforce';
  if (connection.readOnly) return 'read-only';
  return null;
}

/** Premier mot de l'instruction, commentaires de tête ôtés. */
function firstWord(sql: string): string {
  const text = sql.replace(/^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/, '');
  return /^[A-Za-z]+/.exec(text)?.[0].toUpperCase() ?? '';
}

/** Instructions de structure, validées d'elles-mêmes par Oracle, MySQL et MariaDB. */
const DDL = new Set([
  'CREATE',
  'ALTER',
  'DROP',
  'TRUNCATE',
  'RENAME',
  'GRANT',
  'REVOKE',
  'COMMENT',
]);

/**
 * L'instruction valide-t-elle la transaction d'elle-même ? DDL d'Oracle, MySQL et MariaDB
 * (PostgreSQL, SQL Server, SQLite et DuckDB l'annulent comme le reste) : une simulation
 * l'appliquerait pour de bon, elle n'est pas faite sur ces bases.
 */
export function autoCommits(provider: Provider, sql: string): boolean {
  if (provider !== 'oracle' && provider !== 'mysql' && provider !== 'mariadb') return false;
  return DDL.has(firstWord(sql));
}

/** Commandes SQL*Plus des variables de substitution, utilisées par `prepareScript`. */
const VARIABLE_COMMANDS = new Set(['define', 'undefine', 'accept']);
const isDefineSet = (command: NonNullable<ReturnType<typeof parseSqlPlus>>) =>
  command.kind === 'set' && command.options.define !== undefined;

/**
 * Instructions du script pour une base, telles qu'écrites : découpées selon son dialecte ;
 * sous Oracle, `EXEC` devient son bloc, les scripts appelés (`@fichier`, START) sont comptés
 * (`calls` : lus et déroulés au lancement par `prepareScript`) et les autres commandes
 * SQL*Plus (PROMPT, SPOOL…) laissées de côté (`ignored`).
 */
export function scriptStatements(
  provider: Provider,
  sql: string,
): { statements: string[]; ignored: number; calls: number } {
  const statements: string[] = [];
  let ignored = 0;
  let calls = 0;
  for (const s of splitStatements(sql, PROVIDER_DIALECTS[provider])) {
    const text = s.text.trim();
    if (!text) continue;
    const command = provider === 'oracle' ? parseSqlPlus(text) : null;
    if (command?.kind === 'exec') statements.push(command.sql);
    else if (command?.kind === 'run') calls++;
    // Variables (DEFINE, ACCEPT, SET DEFINE…) : servent à la préparation, pas « ignorées ».
    else if (command && !VARIABLE_COMMANDS.has(command.kind) && !isDefineSet(command)) ignored++;
    else statements.push(text);
  }
  return { statements, ignored, calls };
}

/** Nature du script : modifie-t-il les bases, et ses risques (confirmés avant d'appliquer). */
export function scriptNature(statements: string[]): { writes: boolean; risks: RiskKind[] } {
  const risks: RiskKind[] = [];
  let writes = false;
  for (const sql of statements) {
    const { writes: w, risk } = statementRisk(sql);
    writes ||= w;
    if (risk && !risks.includes(risk)) risks.push(risk);
  }
  return { writes, risks };
}

/** Lignes et colonnes au plus pour montrer un résultat dans le rapport (`SELECT` de contrôle). */
const PREVIEW_ROWS = 3;
const PREVIEW_COLUMNS = 4;

/**
 * Aperçu d'un résultat court (valeur d'un réglage avant ou après) : `col = valeur` par
 * colonne, une ligne par ligne de résultat ; `null` s'il est trop grand pour le rapport.
 */
export function resultPreview(outcome: Pick<ExecOutcome, 'columns' | 'firstRows' | 'rowCount'>) {
  const { columns, firstRows, rowCount } = outcome;
  if (!columns.length || rowCount > PREVIEW_ROWS || columns.length > PREVIEW_COLUMNS) return null;
  const value = (v: unknown) =>
    v === null || v === undefined ? 'NULL' : typeof v === 'string' ? v : String(v);
  return firstRows
    .slice(0, PREVIEW_ROWS)
    .map((row) =>
      columns.length === 1
        ? value(row[0])
        : columns.map((c, i) => `${c.name} = ${value(row[i])}`).join(', '),
    )
    .join('\n');
}

/** État d'une base pendant et après l'exécution. */
export type BaseStatus = 'waiting' | 'running' | 'done' | 'failed' | 'skipped' | 'cancelled';

export interface BaseOutcome {
  status: BaseStatus;
  /** Lignes modifiées (somme des instructions qui le disent). */
  affected?: number | null;
  /** Lignes lues par la dernière instruction qui renvoie un résultat. */
  rows?: number | null;
  /** Résultat court de la dernière lecture (`resultPreview`). */
  preview?: string | null;
  /** Raison d'une base laissée de côté. */
  skip?: SkipReason;
  /** Erreur, et rang (à partir de 1) de l'instruction en échec. */
  error?: unknown;
  statement?: number;
  ms?: number;
}

/** Nombre de bases par état. */
export function countStatuses(outcomes: Record<string, BaseOutcome>, ids: string[]) {
  const counts: Record<BaseStatus, number> = {
    waiting: 0,
    running: 0,
    done: 0,
    failed: 0,
    skipped: 0,
    cancelled: 0,
  };
  for (const id of ids) counts[outcomes[id]?.status ?? 'waiting']++;
  return counts;
}

/**
 * Rapport en texte (presse-papiers, ticket) : une ligne par base, son état et ce qu'elle a
 * donné ; `describe` écrit l'état dans la langue de l'interface.
 */
export function reportText(
  connections: SavedConnection[],
  outcomes: Record<string, BaseOutcome>,
  describe: (outcome: BaseOutcome) => string,
): string {
  return connections
    .map((c) => {
      const folder = normalizeFolder(c.folder);
      const name = folder ? `${folder}/${c.name}` : c.name;
      const outcome = outcomes[c.id] ?? { status: 'waiting' };
      const preview = outcome.preview ? `\n    ${outcome.preview.replaceAll('\n', '\n    ')}` : '';
      return `${name}\t${describe(outcome)}${preview}`;
    })
    .join('\n');
}
