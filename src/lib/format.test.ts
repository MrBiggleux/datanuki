import { describe, expect, it } from 'vitest';
import { columnList } from './format';

describe('columnList', () => {
  it('textes entre apostrophes (doublées), nombres et NULL tels quels', () => {
    expect(columnList(['Paris', "l'Isle", null, 'Lyon'], 'text', "'")).toBe(
      "'Paris', 'l''Isle', NULL, 'Lyon'",
    );
  });

  it('entre guillemets', () => {
    expect(columnList(['a"b', 'c'], 'text', '"')).toBe('"a""b", "c"');
  });

  it('nombres, y compris les décimaux exacts reçus en texte', () => {
    expect(columnList([1, 2.5, '12.30', null], 'number', "'")).toBe('1, 2.5, 12.30, NULL');
    // Texte qui ressemble à un nombre dans une colonne de texte : entre apostrophes.
    expect(columnList(['007'], 'text', "'")).toBe("'007'");
    expect(columnList([true], 'bool', "'")).toBe('true');
  });

  it('barres obliques doublées pour MySQL et MariaDB (sinon la chaîne se fermerait)', () => {
    const value = "\\'); DROP TABLE users; -- ";
    expect(columnList([value], 'text', "'", 'mysql')).toBe("'\\\\''); DROP TABLE users; -- '");
    expect(columnList(['a\\b'], 'text', "'", 'postgres')).toBe("'a\\b'");
  });

  it('valeurs binaires courtes en littéral binaire de la base', () => {
    expect(columnList(['0x5F4D', null, '0xAB'], 'binary', "'", 'oracle')).toBe(
      "HEXTORAW('5F4D'), NULL, HEXTORAW('AB')",
    );
    expect(columnList(['0x5F4D'], 'binary', "'", 'mysql')).toBe("X'5F4D'");
  });
});
