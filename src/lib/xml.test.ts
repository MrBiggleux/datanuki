import { describe, expect, it } from 'vitest';
import { formatXml, xmlTokens } from './longText';
import { find, parseXml } from './xml';

/** Durée d'un appel, en millisecondes. */
const timed = (f: () => unknown) => {
  const start = performance.now();
  f();
  return performance.now() - start;
};

describe('lecture XML', () => {
  it('lit balises, attributs, texte, CDATA et entités', () => {
    const doc = parseXml(
      '<?xml version="1.0"?><!-- c --><w:p a="1" b=\'x &amp; y\'><w:t>A &lt; B</w:t><br/><![CDATA[<brut>]]></w:p>',
    );
    const p = find(doc, 'w:p')!;
    expect(p.attrs).toEqual({ a: '1', b: 'x & y' });
    expect(find(p, 'w:t')!.children).toEqual(['A < B']);
    expect(p.children[1]).toMatchObject({ name: 'br', children: [] });
    expect(p.children[2]).toBe('<brut>');
  });

  it('reste linéaire sur un contenu malveillant', () => {
    const n = 200_000;
    for (const text of [
      '<a'.repeat(n),
      '<'.repeat(n) + '>',
      '<!--'.repeat(n),
      '<![CDATA['.repeat(n),
      `<a ${'x'.repeat(n)}>`,
      `<a b="${'x '.repeat(n)}>`,
    ]) {
      expect(timed(() => parseXml(text))).toBeLessThan(1000);
      expect(timed(() => formatXml(text))).toBeLessThan(1000);
    }
  });

  it('découpe un document pour la mise en forme', () => {
    expect(xmlTokens('<a><b>x</b><!-- c --></a> fin')).toEqual([
      '<a>',
      '<b>',
      'x',
      '</b>',
      '<!-- c -->',
      '</a>',
      ' fin',
    ]);
    // Commentaire jamais fermé : lu comme une balise jusqu'au `>` suivant.
    expect(xmlTokens('<!-- a > b')).toEqual(['<!-- a >', ' b']);
    expect(formatXml('<a><b>Steven</b></a>')).toBe('<a>\n  <b>Steven</b>\n</a>');
  });
});
