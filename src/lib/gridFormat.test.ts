import { describe, expect, it } from 'vitest';
import { compileFormats, ruleMatches, rulesFor, type FormatRule } from './gridFormat';
import type { ColumnMeta, Row } from './types';

const rule = (extra: Partial<FormatRule>): FormatRule => ({
  id: 'r',
  column: 'statut',
  kind: 'condition',
  operator: 'eq',
  value: '',
  tone: 'red',
  target: 'cell',
  connectionId: null,
  ...extra,
});

const columns: ColumnMeta[] = [
  { name: 'STATUT', typeName: 'varchar', kind: 'text' },
  { name: 'montant', typeName: 'numeric', kind: 'number' },
  { name: 'echeance', typeName: 'date', kind: 'date' },
];
const rows: Row[] = [
  ['ERREUR', '100', '2024-01-10'],
  ['ok', 50, '2024-03-01'],
  [null, 0, null],
];

describe('conditions', () => {
  it('nombres, dates, texte', () => {
    expect(ruleMatches(rule({ operator: 'gt', value: '60' }), '100')).toBe(true);
    expect(ruleMatches(rule({ operator: 'gt', value: '60' }), 50)).toBe(false);
    expect(ruleMatches(rule({ operator: 'lt', value: '2024-02-01' }), '2024-01-10')).toBe(true);
    expect(ruleMatches(rule({ operator: 'between', value: '10', value2: '60' }), 50)).toBe(true);
    expect(ruleMatches(rule({ operator: 'eq', value: 'erreur' }), 'ERREUR')).toBe(true);
    expect(ruleMatches(rule({ operator: 'contains', value: 'reu' }), 'ERREUR')).toBe(true);
    expect(ruleMatches(rule({ operator: 'starts', value: 'ok' }), 'ok')).toBe(true);
    expect(ruleMatches(rule({ operator: 'null' }), null)).toBe(true);
    expect(ruleMatches(rule({ operator: 'ne', value: 'x' }), null)).toBe(false);
  });
});

describe('règles appliquées à un résultat', () => {
  it('cellule, ligne, barres, colonne retrouvée par son nom', () => {
    const formats = compileFormats(
      [
        rule({ value: 'erreur', tone: 'red', bold: true }),
        rule({ column: 'MONTANT', kind: 'bars', tone: 'blue' }),
        rule({ column: 'echeance', operator: 'null', target: 'row', tone: 'gray' }),
      ],
      columns,
      rows,
    );
    expect(formats.cell(0, 0)).toEqual({ tone: 'red', bold: true });
    expect(formats.cell(1, 0)).toBeNull();
    expect(formats.cell(0, 1)).toEqual({ bar: { part: 1, tone: 'blue' } });
    expect(formats.cell(1, 1)?.bar?.part).toBe(0.5);
    expect(formats.cell(2, 1)?.bar?.part).toBe(0);
    expect(formats.row(2)).toEqual({ tone: 'gray', bold: undefined });
    expect(formats.row(0)).toBeNull();
    expect([...formats.columns]).toEqual([0, 1, 2]);
  });

  it('condition et barre ensemble : chacune sa couleur', () => {
    const formats = compileFormats(
      [
        rule({ column: 'montant', kind: 'bars', tone: 'blue' }),
        rule({ column: 'montant', operator: 'ge', value: '100', tone: 'green', bold: true }),
      ],
      columns,
      rows,
    );
    expect(formats.cell(0, 1)).toEqual({
      tone: 'green',
      bold: true,
      bar: { part: 1, tone: 'blue' },
    });
  });

  it('règles de la connexion et de toutes les connexions', () => {
    const list = [
      rule({ id: 'a', connectionId: 'c1' }),
      rule({ id: 'b' }),
      rule({ id: 'c', connectionId: 'c2' }),
    ];
    expect(rulesFor(list, 'c1').map((r) => r.id)).toEqual(['a', 'b']);
    expect(compileFormats([], columns, rows).cell(0, 0)).toBeNull();
  });
});
