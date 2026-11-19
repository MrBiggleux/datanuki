import { describe, expect, it } from 'vitest';
import {
  fuzzyMatch,
  highlight,
  parseQuery,
  pushRecent,
  rankItems,
  type PaletteItem,
  type PaletteKind,
} from './palette';

const item = (id: string, kind: PaletteKind, label: string, extra: Partial<PaletteItem> = {}) => ({
  id,
  kind,
  label,
  run: () => undefined,
  ...extra,
});

const labels = (ranked: { item: PaletteItem }[]) => ranked.map((r) => r.item.label);

describe('fuzzyMatch', () => {
  it('sous-chaîne, lettres dans l’ordre, ou rien', () => {
    expect(fuzzyMatch('ord', 'orders')!.positions).toEqual([0, 1, 2]);
    expect(fuzzyMatch('oi', 'order_items')!.positions).toEqual([0, 6]);
    expect(fuzzyMatch('xyz', 'orders')).toBeNull();
    expect(fuzzyMatch('', 'orders')).toEqual({ score: 0, positions: [] });
  });

  it('sans tenir compte de la casse ni des accents', () => {
    expect(fuzzyMatch('reglages', 'Ouvrir les Réglages')).not.toBeNull();
    expect(fuzzyMatch('ORDERS', 'public.orders')).not.toBeNull();
  });

  it('chaque mot de la recherche doit se trouver, dans n’importe quel ordre', () => {
    expect(fuzzyMatch('items hr', 'hr.order_items')).not.toBeNull();
    expect(fuzzyMatch('items sales', 'hr.order_items')).toBeNull();
  });

  it('débuts de mots, début du texte et textes courts devant', () => {
    const score = (q: string, t: string) => fuzzyMatch(q, t)!.score;
    expect(score('ord', 'orders')).toBeGreaterThan(score('ord', 'reorders'));
    expect(score('cus', 'customers')).toBeGreaterThan(score('cus', 'customers_archive_2019'));
    expect(score('ns', 'newSheet')).toBeGreaterThan(score('ns', 'unsaved'));
  });
});

describe('parseQuery', () => {
  it('« > » en tête : commandes seulement, dans les deux modes', () => {
    expect(parseQuery('> réglages', 'goto')).toEqual({ kinds: ['command'], query: 'réglages' });
    expect(parseQuery('>', 'commands')).toEqual({ kinds: ['command'], query: '' });
  });

  it('« Aller à… » : tout sauf les commandes ; palette : tout', () => {
    expect(parseQuery(' orders ', 'goto').kinds).not.toContain('command');
    expect(parseQuery('orders', 'commands')).toEqual({ kinds: null, query: 'orders' });
  });
});

describe('rankItems', () => {
  const items = [
    item('cmd:settings', 'command', 'Ouvrir les réglages', { keywords: 'settings preferences' }),
    item('cmd:sheet', 'command', 'Nouvelle feuille'),
    item('ob:orders', 'object', 'public.orders', { detail: 'Boutique' }),
    item('ob:items', 'object', 'public.order_items', { detail: 'Boutique' }),
    item('cn:prod', 'connection', 'Boutique — production'),
  ];

  it('sans recherche : récentes d’abord, puis selon le mode', () => {
    expect(labels(rankItems(items, '', 'commands'))[0]).toBe('Ouvrir les réglages');
    expect(labels(rankItems(items, '', 'goto'))[0]).toBe('public.orders');
    expect(labels(rankItems(items, '', 'goto')).includes('Nouvelle feuille')).toBe(false);
    expect(labels(rankItems(items, '', 'commands', ['cn:prod']))[0]).toBe('Boutique — production');
  });

  it('libellé avant détail et mots-clés ; mots-clés trouvés quand même', () => {
    expect(labels(rankItems(items, 'orders', 'goto'))[0]).toBe('public.orders');
    expect(labels(rankItems(items, 'oi', 'goto'))[0]).toBe('public.order_items');
    expect(labels(rankItems(items, 'settings', 'commands'))).toEqual(['Ouvrir les réglages']);
    // Détail : la connexion d'un objet.
    expect(labels(rankItems(items, 'boutique items', 'goto'))).toEqual(['public.order_items']);
    // Jamais des lettres piochées à la fois dans le libellé et les mots-clés.
    const dml = [item('ob:dml', 'object', 'HR.SECURE_DML', { keywords: 'procedure' })];
    expect(rankItems(dml, 'emp', 'goto')).toEqual([]);
    expect(labels(rankItems(dml, 'procedure dml', 'goto'))).toEqual(['HR.SECURE_DML']);
  });

  it('limite, et positions limitées au libellé', () => {
    expect(rankItems(items, '', 'commands', [], 2)).toHaveLength(2);
    const [first] = rankItems(items, 'boutique items', 'goto');
    expect(first.positions.every((p) => p < first.item.label.length)).toBe(true);
  });
});

describe('highlight et récentes', () => {
  it('découpe le libellé en morceaux trouvés ou non', () => {
    expect(highlight('orders', [0, 1, 4])).toEqual([
      { text: 'or', hit: true },
      { text: 'de', hit: false },
      { text: 'r', hit: true },
      { text: 's', hit: false },
    ]);
  });

  it('dernière choisie en tête, sans doublon, bornée', () => {
    expect(pushRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    expect(pushRecent(['a', 'b'], 'c', 2)).toEqual(['c', 'a']);
  });
});
