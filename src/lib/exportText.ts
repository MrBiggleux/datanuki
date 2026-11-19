// Formats texte de l'export (CSV, JSON, SQL, Markdown), miroir de `export.rs` pour la
// démonstration (fichier téléchargé par le navigateur) ; mêmes sorties, testées des deux côtés.
// Excel : la démonstration écrit un CSV, qu'Excel ouvre.

import type { CellValue, ColumnMeta, ExportOptions, Provider } from './types';

const text = (value: CellValue) => (value === null ? null : String(value));

/** Nombre écrit comme JSON l'accepte (`-12.5e3`, pas `+1`, `.5` ni `NaN`). */
export const isJsonNumber = (value: string) =>
  /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(value);

/** Littéral SQL d'une valeur, selon la base (comme l'import de données du moteur). */
export function sqlLiteral(provider: Provider, column: ColumnMeta, value: CellValue): string {
  if (value === null) return 'NULL';
  if (typeof value === 'boolean')
    return provider === 'postgres' || provider === 'duckdb'
      ? value
        ? 'TRUE'
        : 'FALSE'
      : value
        ? '1'
        : '0';
  if (typeof value === 'number') return String(value);
  if (column.kind === 'number' && isJsonNumber(value)) return value;
  // Oracle : dates écrites comme littéraux typés (comme le moteur).
  if (provider === 'oracle' && column.kind === 'date' && /^\d{4}-\d{2}-\d{2}/.test(value))
    return value.length === 10 ? `DATE '${value}'` : `TIMESTAMP '${value.replace('T', ' ')}'`;
  let body = value.replace(/'/g, "''");
  if (provider === 'mysql' || provider === 'mariadb') body = body.replace(/\\/g, '\\\\');
  return provider === 'sql-server' ? `N'${body}'` : `'${body}'`;
}

const RESERVED = new Set([
  'select',
  'from',
  'where',
  'order',
  'group',
  'by',
  'table',
  'user',
  'date',
  'time',
  'key',
  'value',
  'values',
  'level',
  'number',
  'comment',
  'size',
  'index',
  'type',
  'desc',
  'asc',
  'check',
  'default',
  'column',
  'row',
  'rows',
  'start',
  'end',
  'limit',
  'offset',
  'session',
]);

/** Nom de colonne cité si besoin (caractères, mot réservé, casse que la base changerait). */
export function quoteColumn(provider: Provider, name: string): string {
  const simple = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
  const caseKept =
    provider === 'oracle'
      ? !/[a-z]/.test(name)
      : provider === 'postgres' || provider === 'duckdb'
        ? !/[A-Z]/.test(name)
        : true;
  if (simple && caseKept && !RESERVED.has(name.toLowerCase())) return name;
  if (provider === 'sql-server') return `[${name.replace(/]/g, ']]')}]`;
  if (provider === 'mysql' || provider === 'mariadb') return `\`${name.replace(/`/g, '``')}\``;
  return `"${name.replace(/"/g, '""')}"`;
}

/** Cellule Markdown : `|` échappé, retours à la ligne en `<br>`. */
export const markdownCell = (value: string) =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r\n|\n|\r/g, '<br>');

/** Fichier texte d'un export (Excel : CSV). */
export function exportText(
  columns: ColumnMeta[],
  rows: CellValue[][],
  options: ExportOptions,
): string {
  const nullText = options.nullText ?? '';
  switch (options.format) {
    case 'json': {
      if (rows.length === 0) return '[]\n';
      const value = (column: ColumnMeta, cell: CellValue) => {
        if (cell === null) return 'null';
        if (typeof cell === 'number' || typeof cell === 'boolean') return String(cell);
        if (column.kind === 'number' && isJsonNumber(cell)) return cell;
        return JSON.stringify(cell);
      };
      const objects = rows.map(
        (row) =>
          `  {${columns.map((c, i) => `${JSON.stringify(c.name)}: ${value(c, row[i])}`).join(', ')}}`,
      );
      return `[\n${objects.join(',\n')}\n]\n`;
    }
    case 'sql': {
      const provider = options.provider ?? 'postgres';
      const prefix = `INSERT INTO ${options.table} (${columns
        .map((c) => quoteColumn(provider, c.name))
        .join(', ')}) VALUES (`;
      return rows
        .map(
          (row) =>
            `${prefix}${columns.map((c, i) => sqlLiteral(provider, c, row[i])).join(', ')});\n`,
        )
        .join('');
    }
    case 'markdown': {
      const line = (cells: string[]) => `| ${cells.join(' | ')} |\n`;
      return [
        line(columns.map((c) => markdownCell(c.name))),
        line(columns.map((c) => (c.kind === 'number' ? '---:' : '---'))),
        ...rows.map((row) => line(row.map((cell) => markdownCell(text(cell) ?? nullText)))),
      ].join('');
    }
    default: {
      const delimiter = options.delimiter || ';';
      const escape = (cell: string) =>
        /["\n\r]/.test(cell) || cell.includes(delimiter) ? `"${cell.replace(/"/g, '""')}"` : cell;
      const lines = [
        ...(options.header ? [columns.map((c) => escape(c.name)).join(delimiter)] : []),
        ...rows.map((row) => row.map((cell) => escape(text(cell) ?? nullText)).join(delimiter)),
      ];
      return `\uFEFF${lines.join('\n')}\n`;
    }
  }
}
