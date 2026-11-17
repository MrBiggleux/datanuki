import { describe, expect, it } from 'vitest';
import { editorFor, fromInput, toggled, toInput, validInput } from './cellEditors';

const col = (kind: 'bool' | 'number' | 'date' | 'text', typeName: string) => ({ kind, typeName });

describe('éditeurs de cellule', () => {
  it('choisit l’éditeur selon le type et la valeur', () => {
    expect(editorFor(col('bool', 'boolean'), true)).toBe('checkbox');
    expect(editorFor(col('number', 'NUMBER'), 3)).toBe('number');
    expect(editorFor(col('text', 'VARCHAR2'), 'x')).toBe('text');
    expect(editorFor(col('date', 'date'), '2024-03-05')).toBe('date');
    expect(editorFor(col('date', 'DATE'), '2024-03-05 10:20:30')).toBe('datetime');
    expect(editorFor(col('date', 'time'), '10:20:30')).toBe('time');
    // Avec un décalage ou un fuseau : texte (le champ du navigateur les perdrait).
    expect(editorFor(col('date', 'timestamptz'), '2024-03-05 10:20:30+02:00')).toBe('text');
    expect(editorFor(col('date', 'TIMESTAMP(6) WITH TIME ZONE'), null)).toBe('text');
    // Vide : d'après le type.
    expect(editorFor(col('date', 'DATE'), null)).toBe('datetime');
    expect(editorFor(col('date', 'date'), null)).toBe('date');
    expect(editorFor(col('date', 'datetime2'), null)).toBe('datetime');
  });

  it('convertit vers et depuis les champs du navigateur', () => {
    expect(toInput('datetime', '2024-03-05 10:20:30.123')).toBe('2024-03-05T10:20:30');
    expect(toInput('date', '2024-03-05 00:00:00')).toBe('2024-03-05');
    expect(toInput('time', '10:20:30.5')).toBe('10:20:30');
    expect(fromInput('datetime', '2024-03-05T10:20')).toBe('2024-03-05 10:20:00');
    expect(fromInput('datetime', '2024-03-05T10:20:30')).toBe('2024-03-05 10:20:30');
    expect(fromInput('date', '')).toBeNull();
    expect(fromInput('time', '08:15')).toBe('08:15:00');
    expect(fromInput('number', ' 42 ')).toBe(42);
    expect(fromInput('number', '0.10000000000000000001')).toBe('0.10000000000000000001');
  });

  it('vérifie la saisie et bascule une case', () => {
    expect(validInput('number', '-1.5e3')).toBe(true);
    expect(validInput('number', '12abc')).toBe(false);
    expect(validInput('date', '2024-3-5')).toBe(false);
    expect(validInput('text', 'n’importe quoi')).toBe(true);
    expect([toggled(true), toggled(false), toggled(null)]).toEqual([false, true, true]);
  });
});
