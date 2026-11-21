import { describe, expect, it } from 'vitest';
import type { ColumnMeta } from '../types';
import { formatNumber, formatTable, newTextSettings } from './spool';

const ID: ColumnMeta = { name: 'ID', typeName: 'NUMBER', kind: 'number' };
const NOM: ColumnMeta = { name: 'NOM', typeName: 'VARCHAR2', kind: 'text' };
const SALAIRE: ColumnMeta = { name: 'SALAIRE', typeName: 'NUMBER', kind: 'number' };

describe('formatTable', () => {
  it('aligne les colonnes comme SQL*Plus', () => {
    const text = formatTable(
      [ID, NOM],
      [
        [7, 'Bertrand'],
        [1234, null],
      ],
    );
    expect(text).toBe(['  ID NOM', '---- --------', '   7 Bertrand', '1234'].join('\n'));
  });

  it('COLUMN : titre, format, NOPRINT, NULL', () => {
    const settings = newTextSettings();
    settings.columns.set('NOM', { heading: 'Nom|complet', format: 'A6', null: '(vide)' });
    settings.columns.set('SALAIRE', { format: '99,990.00' });
    settings.columns.set('ID', { noprint: true });
    const text = formatTable(
      [ID, NOM, SALAIRE],
      [
        [1, 'Bertrand', 2500.5],
        [2, null, 0.25],
      ],
      settings,
    );
    expect(text).toBe(
      [
        'Nom       SALAIRE',
        'comple',
        '------ ----------',
        'Bertra   2,500.50',
        'nd',
        '(vide)       0.25',
      ].join('\n'),
    );
  });

  it('LINESIZE : enregistrement sur plusieurs lignes ; TRUNCATED ; COLUMN OFF', () => {
    const settings = newTextSettings();
    settings.linesize = 12;
    settings.columns.set('NOM', { format: 'A8', truncated: true });
    settings.columns.set('SALAIRE', { format: '9999', off: true });
    expect(formatTable([ID, NOM, SALAIRE], [[1, 'Bertrand-Lefebvre', 2500]], settings)).toBe(
      ['ID NOM', '-- --------', 'SALAIRE', '-------', ' 1 Bertrand', '   2500'].join('\n'),
    );
  });

  it('PAGESIZE, HEADING OFF, COLSEP', () => {
    const settings = newTextSettings();
    settings.pagesize = 4;
    const rows = [[1], [2], [3]];
    expect(formatTable([ID], rows, settings)).toBe(
      ['ID', '--', ' 1', '', 'ID', '--', ' 2', '', 'ID', '--', ' 3'].join('\n'),
    );
    settings.pagesize = 0;
    settings.colsep = ';';
    expect(
      formatTable(
        [ID, NOM],
        [
          [1, 'a'],
          [2, 'b'],
        ],
        settings,
      ),
    ).toBe(['1;a', '2;b'].join('\n'));
  });

  it('texte sur plusieurs lignes et lignes longues sans titres : comme SQL*Plus', () => {
    // Installation d'utPLSQL : une valeur génère trois commandes DEFINE, écrites dans un
    // fichier (SPOOL) puis exécutées.
    const settings = newTextSettings();
    settings.heading = false;
    settings.pagesize = 0;
    settings.linesize = 1000;
    const value = "define a='x'\r\n      define b=''\n      define c='PUBLIC'";
    expect(formatTable([NOM], [[value]], settings)).toBe(
      ["define a='x'", "      define b=''", "      define c='PUBLIC'"].join('\n'),
    );
    // Ligne de 120 caractères : entière sans titres (LINESIZE 1000), coupée à 80 avec.
    const long = 'x'.repeat(120);
    expect(formatTable([NOM], [[long]], settings)).toBe(long);
    expect(formatTable([NOM], [[long]], newTextSettings()).split('\n')).toHaveLength(4);
  });
});

describe('formatNumber', () => {
  it('masques SQL*Plus', () => {
    expect(formatNumber(1234.567, '9,999.99')).toBe(' 1,234.57');
    expect(formatNumber(-5, '999')).toBe('  -5');
    expect(formatNumber(0.5, '999.99')).toBe('    .50');
    expect(formatNumber(0.5, '990.99')).toBe('   0.50');
    expect(formatNumber(42, '0999')).toBe(' 0042');
    expect(formatNumber(12345, '999')).toBe('####');
    expect(formatNumber(1500, '$9,999')).toBe(' $1,500');
    expect(formatNumber(7, 'FM990.0')).toBe('7.0');
  });
});
