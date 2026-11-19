import { describe, expect, it } from 'vitest';
import { exportText, isJsonNumber, markdownCell, quoteColumn, sqlLiteral } from './exportText';
import type { ColumnMeta, ExportOptions, Row } from './types';

// Mêmes données et mêmes sorties que les tests de `export.rs` (moteur).
const columns: ColumnMeta[] = [
  { name: 'id', typeName: 'int', kind: 'number' },
  { name: 'nom', typeName: 'text', kind: 'text' },
  { name: 'prix', typeName: 'numeric', kind: 'number' },
];
const rows: Row[] = [
  [1, 'Café; « crème »', '2.50'],
  [2, null, '12345678901234567890.1'],
];
const options = (patch: Partial<ExportOptions>): ExportOptions => ({
  format: 'csv',
  delimiter: ';',
  header: true,
  ...patch,
});

describe('exportText', () => {
  it('CSV avec BOM, guillemets et NULL au choix', () => {
    expect(exportText(columns, rows, options({}))).toBe(
      '﻿id;nom;prix\n1;"Café; « crème »";2.50\n2;;12345678901234567890.1\n',
    );
    expect(exportText(columns, rows, options({ nullText: 'NULL' }))).toContain('2;NULL;');
  });

  it('JSON : décimaux exacts gardés tels quels', () => {
    const text = exportText(columns, rows, options({ format: 'json' }));
    expect(text).toContain('"prix": 12345678901234567890.1');
    const parsed = JSON.parse(text) as Record<string, unknown>[];
    expect(parsed[0].nom).toBe('Café; « crème »');
    expect(parsed[1].nom).toBeNull();
    expect(exportText(columns, [], options({ format: 'json' }))).toBe('[]\n');
  });

  it('SQL : un INSERT par ligne, selon la base', () => {
    expect(
      exportText(
        columns,
        rows,
        options({ format: 'sql', table: 'ventes."Produits"', provider: 'sql-server' }),
      ),
    ).toBe(
      'INSERT INTO ventes."Produits" (id, nom, prix) VALUES (1, N\'Café; « crème »\', 2.50);\n' +
        'INSERT INTO ventes."Produits" (id, nom, prix) VALUES (2, NULL, 12345678901234567890.1);\n',
    );
    expect(quoteColumn('oracle', 'EMPLOYEE_ID')).toBe('EMPLOYEE_ID');
    expect(quoteColumn('oracle', 'camelCase')).toBe('"camelCase"');
    expect(quoteColumn('postgres', 'Total')).toBe('"Total"');
    expect(quoteColumn('sql-server', 'order')).toBe('[order]');
    expect(quoteColumn('mysql', 'a b')).toBe('`a b`');
    expect(sqlLiteral('postgres', columns[1], true)).toBe('TRUE');
    const day: ColumnMeta = { name: 'd', typeName: 'DATE', kind: 'date' };
    expect(sqlLiteral('oracle', day, '2006-03-29')).toBe("DATE '2006-03-29'");
    expect(sqlLiteral('oracle', day, '2006-03-29 10:00:00')).toBe(
      "TIMESTAMP '2006-03-29 10:00:00'",
    );
    expect(sqlLiteral('postgres', day, '2006-03-29')).toBe("'2006-03-29'");
    expect(sqlLiteral('mysql', columns[1], "l'a\\b")).toBe("'l''a\\\\b'");
  });

  it('Markdown : tableau, nombres alignés à droite', () => {
    expect(exportText(columns, rows, options({ format: 'markdown', nullText: 'NULL' }))).toBe(
      '| id | nom | prix |\n| ---: | --- | ---: |\n| 1 | Café; « crème » | 2.50 |\n| 2 | NULL | 12345678901234567890.1 |\n',
    );
    expect(markdownCell('a|b\nc')).toBe('a\\|b<br>c');
  });

  it('nombres JSON', () => {
    expect(isJsonNumber('-0.5e10')).toBe(true);
    expect(isJsonNumber('01')).toBe(false);
    expect(isJsonNumber('.5')).toBe(false);
  });
});
