import { describe, expect, it } from 'vitest';
import { defaultMode, writeTarget } from './aiInsert';

const at = (head: number, to = head) => ({ from: head, to, head });

describe('place du SQL écrit par l’IA', () => {
  it('sélection : remplacée', () => {
    const text = 'SELECT 1;\nSELECT 2;';
    expect(defaultMode(at(10, 19))).toBe('selection');
    expect(writeTarget(text, 'sql', at(10, 19), 'selection')).toEqual({
      from: 10,
      to: 19,
      prefix: '',
      suffix: '',
      current: 'SELECT 2;',
    });
  });

  it('instruction sous le curseur : remplacée', () => {
    const text = 'SELECT 1;\n\nSELECT *\nFROM t;';
    const target = writeTarget(text, 'sql', at(14), 'edit');
    expect(text.slice(target.from, target.to)).toMatch(/^SELECT \*\nFROM t/);
    expect(target.current).toBe(text.slice(target.from, target.to));
  });

  it('nouvelle requête : à la suite de l’instruction, après une ligne vide', () => {
    const text = 'SELECT 1;\nSELECT 2;';
    expect(defaultMode(at(3))).toBe('new');
    const target = writeTarget(text, 'sql', at(3), 'new');
    expect(target.from).toBe(9);
    expect(target.prefix).toBe('\n\n');
    expect(target.suffix).toBe('\n\n');
    // Instruction sans `;` : il lui est ajouté.
    const open = writeTarget('SELECT 1', 'sql', at(8), 'new');
    expect(open).toMatchObject({ from: 8, prefix: ';\n\n', suffix: '\n' });
  });

  it('feuille vide : la requête prend toute la place', () => {
    expect(writeTarget('', 'sql', at(0), 'new')).toEqual({
      from: 0,
      to: 0,
      prefix: '',
      suffix: '',
      current: '',
    });
    // Sans instruction sous le curseur, mode « modifier » : nouvelle requête.
    expect(writeTarget('', 'sql', at(0), 'edit').current).toBe('');
  });
});
