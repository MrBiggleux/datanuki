import { describe, expect, it } from 'vitest';
import type { TabSession } from '../store/sessions';
import { restoredSessions, touched } from './restoredTabs';

const closed: TabSession = { status: 'disconnected', completion: {} };
const info = { sessionId: 's1' } as TabSession['info'];

describe('onglets restaurés', () => {
  it('désactivé : les onglets restaurés jamais ouverts restent déconnectés', () => {
    const next = restoredSessions({}, ['a', 'b'], false);
    expect(next).toEqual({ a: closed, b: closed });
  });

  it('activé : ils se connecteront à l’affichage (plus de session)', () => {
    const byTab = { a: closed, c: { status: 'connected', completion: {}, info } as TabSession };
    expect(restoredSessions(byTab, ['a'], true)).toEqual({ c: byTab.c });
  });

  it('ne touche ni un onglet déconnecté par l’utilisateur ni un onglet ouvert', () => {
    const user: TabSession = { status: 'disconnected', completion: {}, info };
    const failed: TabSession = { status: 'disconnected', completion: {}, error: 'x' };
    const open: TabSession = { status: 'connected', completion: {}, info };
    const byTab = { a: user, b: failed, c: open };
    expect(restoredSessions(byTab, ['a', 'b', 'c'], true)).toBe(byTab);
    expect(restoredSessions(byTab, ['a', 'b', 'c'], false)).toBe(byTab);
  });

  it('un onglet restauré cesse de suivre le réglage dès qu’on le connecte', () => {
    expect(touched(undefined)).toBe(false);
    expect(touched(closed)).toBe(false);
    expect(touched({ status: 'idle', completion: {} })).toBe(false);
    expect(touched({ status: 'connecting', completion: {} })).toBe(true);
    expect(touched({ status: 'disconnected', completion: {}, info })).toBe(true);
  });
});
