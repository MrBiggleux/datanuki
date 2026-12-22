import { describe, expect, it } from 'vitest';
import { NO_CHANGES, type EditTarget } from './gridEdit';
import { applyPaste, headerMapping, parseClipboard, pastedValue } from './gridPaste';
import type { ColumnInfo, ColumnMeta } from './types';

const meta = (name: string, kind: ColumnMeta['kind'], masked = false): ColumnMeta => ({
  name,
  typeName: kind,
  kind,
  ...(masked ? { masked } : {}),
});
const info = (name: string, primaryKey = false): ColumnInfo =>
  ({ name, dataType: 'x', nullable: true, primaryKey }) as ColumnInfo;

const columns = [
  meta('ID', 'number'),
  meta('NAME', 'text'),
  meta('PRICE', 'number'),
  meta('ACTIVE', 'bool'),
];
const table = [info('ID', true), info('NAME'), info('PRICE'), info('ACTIVE')];
const target: EditTarget = { schema: 's', table: 't', columns: table, mapping: table };
const rows = [
  [1, 'a', '10', true],
  [2, 'b', '20', false],
];

describe('coller dans la grille', () => {
  it('lit le texte d’un tableur ou d’un CSV', () => {
    expect(parseClipboard('a\tb\n1\t2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    // Cellule entre guillemets à la façon d'Excel : retour à la ligne et guillemets doublés.
    expect(parseClipboard('x\t"ligne 1\nligne ""2"""\r\ny\tz')).toEqual([
      ['x', 'ligne 1\nligne "2"'],
      ['y', 'z'],
    ]);
    expect(parseClipboard('a;b;c\n1;2;3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
    expect(parseClipboard('')).toEqual([]);
  });

  it('convertit les valeurs selon la colonne', () => {
    expect(pastedValue('1 234,56', meta('n', 'number'))).toBe('1234.56');
    expect(pastedValue('1.234,5', meta('n', 'number'))).toBe('1234.5');
    expect(pastedValue('1,234.5', meta('n', 'number'))).toBe('1234.5');
    expect(pastedValue('12,5', meta('n', 'number'))).toBe('12.5');
    expect(pastedValue('oui', meta('b', 'bool'))).toBe(true);
    expect(pastedValue('FAUX', meta('b', 'bool'))).toBe(false);
    expect(pastedValue('31/12/2024 9:05', meta('d', 'date'))).toBe('2024-12-31 09:05:00');
    expect(pastedValue('', meta('t', 'text'))).toBeNull();
    expect(pastedValue(' garde ', meta('t', 'text'))).toBe(' garde ');
  });

  it('reconnaît une ligne d’en-têtes', () => {
    expect(headerMapping(['name', 'Price'], columns)).toEqual([1, 2]);
    expect(headerMapping(['name', 'autre'], columns)).toBeNull();
    expect(headerMapping(['NAME'], columns)).toEqual([1]);
  });

  it('modifie puis ajoute autant de lignes que nécessaire', () => {
    const { changes, updated, added } = applyPaste(
      target,
      columns,
      rows,
      NO_CHANGES,
      [
        ['x', '11'],
        ['y', '21'],
        ['z', '31'],
      ],
      { row: 1, col: 1 },
    );
    expect([updated, added]).toEqual([1, 2]);
    expect(changes.edits).toEqual({ 1: { 1: 'x', 2: '11' } });
    expect(changes.inserted).toEqual([
      [undefined, 'y', '21', undefined],
      [undefined, 'z', '31', undefined],
    ]);
  });

  it('suit les lignes et les colonnes affichées (filtre, tri, colonnes déplacées)', () => {
    const { changes, updated, added } = applyPaste(
      target,
      columns,
      rows,
      NO_CHANGES,
      [
        ['11', 'x'],
        ['21', 'y'],
      ],
      { row: 0, col: 0 },
      // Seule la deuxième ligne est visible, PRICE placée avant NAME.
      { rows: [1], cols: [2, 1, 0, 3] },
    );
    expect([updated, added]).toEqual([1, 1]);
    expect(changes.edits).toEqual({ 1: { 1: 'x', 2: '11' } });
    expect(changes.inserted).toEqual([[undefined, 'y', '21', undefined]]);
  });

  it('ajoute à la fin, par nom de colonne, sans toucher aux colonnes masquées', () => {
    const masked = [columns[0], meta('NAME', 'text', true), columns[2], columns[3]];
    const { changes, added } = applyPaste(
      target,
      masked,
      rows,
      NO_CHANGES,
      parseClipboard('PRICE\tNAME\tACTIVE\n5\tnouveau\toui'),
      null,
    );
    expect(added).toBe(1);
    expect(changes.inserted).toEqual([[undefined, undefined, '5', true]]);
  });
});
