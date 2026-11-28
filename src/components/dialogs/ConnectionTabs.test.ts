import { describe, expect, it } from 'vitest';
import { moveTab, tabOrder } from './ConnectionTabs';

describe('onglets de la fenêtre de connexion', () => {
  it('garde « Connexion » en tête, même dans un ordre enregistré autrement', () => {
    expect(tabOrder(['security', 'connection', 'nope'])).toEqual([
      'connection',
      'security',
      'network',
      'organisation',
    ]);
    expect(tabOrder([])[0]).toBe('connection');
  });

  it('réordonne les autres onglets sans passer devant « Connexion »', () => {
    const order = tabOrder([]);
    expect(moveTab(order, 'organisation', 'network')).toEqual([
      'connection',
      'organisation',
      'network',
      'security',
    ]);
    expect(moveTab(order, 'security', 'connection')).toEqual([
      'connection',
      'security',
      'network',
      'organisation',
    ]);
    expect(moveTab(order, 'connection', 'security')).toBe(order);
  });
});
