import { describe, expect, it } from 'vitest';
import { appendNotification, notificationText, type AppNotification } from './notifications';

const entry = { kind: 'error' as const, title: 'Erreur SQL', detail: 'ORA-00942' };

describe('appendNotification', () => {
  it('ajoute en tête et réunit les répétitions', () => {
    let list: AppNotification[] = [];
    list = appendNotification(list, entry, 'a', 1);
    list = appendNotification(list, { ...entry, source: { connectionId: 'c1' } }, 'b', 2);
    list = appendNotification(list, { ...entry, source: { connectionId: 'c1' } }, 'c', 3);
    expect(list.map((n) => [n.id, n.count, n.at])).toEqual([
      ['b', 2, 3],
      ['a', 1, 1],
    ]);
  });

  it('borne l’historique', () => {
    let list: AppNotification[] = [];
    for (let i = 0; i < 5; i++)
      list = appendNotification(list, { ...entry, title: `n${i}` }, `${i}`, i, 3);
    expect(list.map((n) => n.title)).toEqual(['n4', 'n3', 'n2']);
  });

  it('texte copié', () => {
    expect(notificationText(entry)).toBe('Erreur SQL\nORA-00942');
    expect(notificationText({ title: 'Enregistré' })).toBe('Enregistré');
  });
});
