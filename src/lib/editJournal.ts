// Journal des modifications faites dans la grille (« Appliquer » d'un résultat, de la feuille
// « Données » ou d'un collage) : instructions envoyées et script d'annulation calculé avant
// l'envoi, à partir des valeurs lues — UPDATE qui remet les anciennes valeurs, DELETE des
// lignes ajoutées, INSERT des lignes supprimées. Ce qu'on ne peut pas rétablir (clé générée
// par la base, valeur masquée, binaire trop long) est signalé, jamais inventé. Module sans
// état, testé (`editJournal.test.ts`) ; gardé par `store/editJournal.ts`.

import { binaryLiteral } from './binaryText';
import { keyCondition, literal, targetTable, type EditTarget, type GridChanges } from './gridEdit';
import { quoteIdent } from './sql/ident';
import type { CellValue, ColumnMeta, Provider, Row } from './types';

/** Ce qui manque à une étape d'annulation (message traduit par l'interface). */
export type UndoWarning = 'generated-key' | 'masked' | 'binary';

export interface UndoStep {
  /** Instruction d'annulation, ou `null` quand elle ne peut pas être écrite. */
  sql: string | null;
  warning?: UndoWarning;
  /** Instruction d'origine, rappelée quand l'annulation est impossible. */
  original?: string;
}

export interface JournalEntry {
  id: string;
  at: number;
  /** Table modifiée, `schéma.table`. */
  table: string;
  provider: Provider;
  statements: string[];
  undo: UndoStep[];
  counts: { updated: number; inserted: number; deleted: number };
  /** Validation manuelle : les changements attendent Valider ou Annuler dans l'onglet. */
  manual: boolean;
}

/** Ligne telle qu'elle est après les changements (clé modifiée comprise). */
const after = (row: Row, cells: Record<number, CellValue> | undefined): Row =>
  cells ? row.map((v, i) => (i in cells ? cells[i] : v)) : row;

/**
 * Étapes qui défont les changements, dans l'ordre inverse de leur application : lignes
 * ajoutées supprimées, valeurs modifiées remises, lignes supprimées réinsérées.
 */
export function undoSteps(
  provider: Provider,
  target: EditTarget,
  result: ColumnMeta[],
  rows: Row[],
  changes: GridChanges,
  statements: string[] = [],
): UndoStep[] {
  const q = (name: string) => quoteIdent(provider, name);
  const table = targetTable(provider, target);
  const keys = result.map((_, i) => i).filter((i) => target.mapping[i]?.primaryKey);
  const deleted = new Set(changes.deleted);
  const steps: UndoStep[] = [];
  const inserts = statements.filter((s) => s.startsWith('INSERT'));

  // Lignes ajoutées : retrouvées par leur clé, si elle a été saisie.
  changes.inserted.forEach((row, n) => {
    if (keys.length && keys.every((i) => row[i] !== undefined && row[i] !== null))
      steps.push({
        sql: `DELETE FROM ${table} WHERE ${keyCondition(provider, target, result, row)}`,
      });
    else steps.push({ sql: null, warning: 'generated-key', original: inserts[n] });
  });

  // Valeurs modifiées : remises telles qu'elles avaient été lues.
  for (const [rowText, cells] of Object.entries(changes.edits)) {
    const index = Number(rowText);
    const row = rows[index];
    if (deleted.has(index) || !row) continue;
    const sets = Object.keys(cells)
      .map(Number)
      .filter((i) => target.mapping[i])
      .map((i) => `${q(target.mapping[i]!.name)} = ${literal(provider, row[i], result[i])}`);
    if (sets.length)
      steps.push({
        sql: `UPDATE ${table} SET ${sets.join(', ')} WHERE ${keyCondition(provider, target, result, after(row, cells))}`,
      });
  }

  // Lignes supprimées : réinsérées avec les valeurs lues.
  const identity: string[] = [];
  for (const index of [...deleted].sort((a, b) => a - b)) {
    const row = rows[index];
    if (!row) continue;
    let warning: UndoWarning | undefined;
    const cols: { name: string; value: string }[] = [];
    result.forEach((meta, i) => {
      const column = target.mapping[i];
      if (!column) return;
      if (meta.masked) {
        warning = 'masked';
        return;
      }
      const value = row[i];
      if (meta.kind === 'binary' && value !== null) {
        const bytes = typeof value === 'string' ? binaryLiteral(provider, value) : null;
        if (bytes === null) {
          warning ??= 'binary';
          return;
        }
        cols.push({ name: q(column.name), value: bytes });
        return;
      }
      if (column.autoIncrement && !identity.includes(column.name)) identity.push(column.name);
      cols.push({ name: q(column.name), value: literal(provider, value, meta) });
    });
    if (cols.length)
      steps.push({
        sql: `INSERT INTO ${table} (${cols.map((c) => c.name).join(', ')}) VALUES (${cols.map((c) => c.value).join(', ')})`,
        ...(warning ? { warning } : {}),
      });
  }
  // SQL Server refuse une valeur dans une colonne IDENTITY sans IDENTITY_INSERT.
  if (provider === 'sql-server' && identity.length && deleted.size) {
    const first = steps.findIndex((s) => s.sql?.startsWith('INSERT'));
    steps.splice(first, 0, { sql: `SET IDENTITY_INSERT ${table} ON` });
    steps.push({ sql: `SET IDENTITY_INSERT ${table} OFF` });
  }
  return steps;
}

/** Nombre de lignes modifiées, ajoutées et supprimées. */
export function changeCounts(changes: GridChanges): JournalEntry['counts'] {
  const deleted = new Set(changes.deleted);
  return {
    updated: Object.keys(changes.edits).filter((r) => !deleted.has(Number(r))).length,
    inserted: changes.inserted.length,
    deleted: deleted.size,
  };
}

/**
 * Script d'annulation à relire dans une feuille : une instruction par ligne terminée par `;`,
 * les étapes impossibles en commentaires (`notes` : textes traduits), l'instruction d'origine
 * rappelée en commentaire.
 */
export function undoScript(
  steps: UndoStep[],
  notes: Record<UndoWarning, string>,
  header: string[] = [],
): string {
  const lines = header.map((h) => `-- ${h}`);
  for (const step of steps) {
    if (step.warning) lines.push(`-- ${notes[step.warning]}`);
    if (step.sql) lines.push(`${step.sql};`);
    else if (step.original) lines.push(`-- ${step.original.replace(/\s+/g, ' ')}`);
  }
  return `${lines.join('\n')}\n`;
}

/** Entrées qui contiennent le texte cherché (table ou instructions), sans tenir compte de la casse. */
export function filterJournal(entries: JournalEntry[], query: string): JournalEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  return entries.filter(
    (e) =>
      e.table.toLowerCase().includes(q) || e.statements.some((s) => s.toLowerCase().includes(q)),
  );
}
