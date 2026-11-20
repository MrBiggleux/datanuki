import { describe, expect, it } from 'vitest';
import { binaryLiteral, shortBinaryText } from './binaryText';

const HASH = '0x5F4DCC3B5AA765D61D8327DEB882CF99';
const LONG = `0x${'AB'.repeat(64)}… (500 octets)`;

describe('valeur binaire courte', () => {
  it('affiche l’hexadécimal entier, sans 0x pour Oracle', () => {
    // RAW(20) qui contient 16 octets (une empreinte) : comme SQL Developer.
    expect(shortBinaryText(HASH, true)).toBe('5F4DCC3B5AA765D61D8327DEB882CF99');
    expect(shortBinaryText(HASH, false)).toBe(HASH);
    // Au-delà de 64 octets, l'aperçu est tronqué : nature et taille à la place.
    expect(shortBinaryText(LONG, true)).toBeNull();
    expect(shortBinaryText('texte', false)).toBeNull();
    expect(shortBinaryText('0xABC', false)).toBeNull();
  });

  it('écrit un littéral binaire selon la base', () => {
    const hex = '5F4DCC3B5AA765D61D8327DEB882CF99';
    expect(binaryLiteral('oracle', HASH)).toBe(`HEXTORAW('${hex}')`);
    expect(binaryLiteral('sql-server', HASH)).toBe(`0x${hex}`);
    expect(binaryLiteral('postgres', HASH)).toBe(`decode('${hex}', 'hex')`);
    expect(binaryLiteral('duckdb', HASH)).toBe(`from_hex('${hex}')`);
    expect(binaryLiteral('mysql', HASH)).toBe(`X'${hex}'`);
    expect(binaryLiteral('sqlite', '0xabcd')).toBe("X'ABCD'");
    // Valeur tronquée : son contenu n'est pas dans la grille.
    expect(binaryLiteral('oracle', LONG)).toBeNull();
  });
});
