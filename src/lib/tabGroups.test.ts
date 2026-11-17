import { describe, expect, it } from 'vitest';
import { contiguous, liveGroups, neighbour, nextColor, stripItems } from './tabGroups';

const tabs = [
  { id: 'a' },
  { id: 'b', group: 'g1' },
  { id: 'c' },
  { id: 'd', group: 'g1' },
  { id: 'e', group: 'g2' },
];
const groups = [
  { id: 'g1', name: 'Prod', color: 'red' },
  { id: 'g2', name: 'Recette', color: 'blue', collapsed: true },
  { id: 'g3', name: 'Vide', color: 'green' },
];

describe('groupes d’onglets', () => {
  it('place chaque groupe à son premier onglet, ses onglets à la suite', () => {
    const items = stripItems(tabs, groups, 'a').map((i) =>
      i.kind === 'group' ? `[${i.group.name} ${i.count}]` : i.tab.id,
    );
    // Groupe replié : son onglet caché, sauf s'il est affiché.
    expect(items).toEqual(['a', '[Prod 2]', 'b', 'd', 'c', '[Recette 1]']);
    expect(stripItems(tabs, groups, 'e').at(-1)).toMatchObject({ kind: 'tab', tab: { id: 'e' } });
  });

  it('garde les onglets d’un groupe côte à côte', () => {
    expect(contiguous(tabs).map((t) => t.id)).toEqual(['a', 'b', 'd', 'c', 'e']);
  });

  it('oublie les groupes vides, choisit une couleur libre', () => {
    expect(liveGroups(groups, tabs).map((g) => g.id)).toEqual(['g1', 'g2']);
    expect(nextColor(groups, ['red', 'blue', 'green', 'purple'])).toBe('purple');
    expect(nextColor([], ['red'])).toBe('red');
  });

  it('passe d’un onglet visible à l’autre à la molette, sans boucler', () => {
    const visible = ['a', 'b', 'd', 'c'];
    expect(neighbour(visible, 'b', 1)).toBe('d');
    expect(neighbour(visible, 'a', -1)).toBe('a');
    expect(neighbour(visible, 'c', 1)).toBe('c');
    expect(neighbour(visible, null, 1)).toBe('a');
    expect(neighbour([], 'a', 1)).toBeNull();
  });
});
