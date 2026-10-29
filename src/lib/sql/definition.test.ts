import { describe, expect, it } from 'vitest';
import { definitionCandidates, objectRefAt, sameName } from './definition';

const at = (text: string, marker = '|') => {
  const pos = text.indexOf(marker);
  return objectRefAt(text.replace(marker, ''), pos);
};
const summary = (text: string) => {
  const ref = at(text);
  if (!ref) return null;
  return definitionCandidates(ref).map((c) => `${c.schema?.text ?? '∅'}.${c.name.text}`);
};

describe('aller à la définition', () => {
  it('nom simple, qualifié, entre délimiteurs', () => {
    expect(summary('select * from cust|omers')).toEqual(['∅.customers']);
    expect(summary('select * from sales.cust|omers')).toEqual(['sales.customers', '∅.customers']);
    expect(summary('select * from [dbo].[Commandes cl|ients]')).toEqual([
      'dbo.Commandes clients',
      '∅.Commandes clients',
    ]);
    expect(summary('select * from "Ventes" . "Cli|ents" c')).toEqual([
      'Ventes.Clients',
      '∅.Clients',
    ]);
    expect(summary('select * from `boutique`.`pro|duits`')).toEqual([
      'boutique.produits',
      '∅.produits',
    ]);
  });

  it('survol du schéma, alias.colonne, nom à trois parties', () => {
    expect(summary('from sa|les.customers')).toEqual(['sales.customers', '∅.sales']);
    expect(summary('where c.na|me = 1')).toEqual(['c.name', '∅.name']);
    expect(summary('from Ventes.dbo.Comm|andes')).toEqual([
      'dbo.Commandes',
      'Ventes.dbo',
      '∅.Commandes',
    ]);
  });

  it('étendue soulignée et position en fin de nom', () => {
    const text = 'exec dbo.maj_stock 3';
    const ref = objectRefAt(text, text.indexOf('stock') + 5)!;
    expect(text.slice(ref.from, ref.to)).toBe('dbo.maj_stock');
    expect(objectRefAt('select 1 + 2', 9)).toBeNull();
    expect(objectRefAt('a\nselect * from t', 16)?.parts[0].text).toBe('t');
  });

  it('casse ignorée hors délimiteurs', () => {
    const [plain] = at('|customers')!.parts;
    expect(sameName(plain, 'CUSTOMERS')).toBe(true);
    const [quoted] = at('"|Customers"')!.parts;
    expect(sameName(quoted, 'CUSTOMERS')).toBe(false);
    expect(sameName(quoted, 'Customers')).toBe(true);
  });
});
