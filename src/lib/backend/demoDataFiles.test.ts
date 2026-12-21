import { describe, expect, it } from 'vitest';
import { columnType, jsonRecords } from './demoDataFiles';

describe('fichiers de données de la démonstration', () => {
  it('lit un tableau JSON ou des JSON Lines', () => {
    expect(
      jsonRecords('[{"id": 1, "nom": "Ada"}, {"id": 2, "tags": ["a"], "actif": true}]'),
    ).toEqual({
      columns: ['id', 'nom', 'tags', 'actif'],
      rows: [
        [1, 'Ada', null, null],
        [2, null, '["a"]', 1],
      ],
    });
    expect(jsonRecords('{"a": 1}\n\n{"a": 2}\n').rows).toEqual([[1], [2]]);
    expect(jsonRecords('[3, "x"]')).toEqual({ columns: ['value'], rows: [[3], ['x']] });
  });

  it('type les colonnes d’après leurs valeurs', () => {
    expect(columnType(['1', '22', null, ''])).toBe('INTEGER');
    expect(columnType(['1', '2.5'])).toBe('REAL');
    expect(columnType(['1', 'a'])).toBe('TEXT');
    expect(columnType([null])).toBe('TEXT');
  });
});
