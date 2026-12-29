import { describe, expect, it } from 'vitest';
import { checkOnReturn, HEALTH_EVERY, SUSPENDED_AFTER, tabsToCheck } from './sessionHealth';
import type { TabSession } from '../store/sessions';
import type { Provider, SessionInfo } from './types';

const info = { sessionId: 's' } as SessionInfo;

describe('vérification des sessions', () => {
  it('ne vérifie que les sessions ouvertes sur une base réseau', () => {
    const byTab: Record<string, TabSession> = {
      ora: { status: 'connected', info, completion: {} },
      mssql: { status: 'connected', info, completion: {}, lost: new Error('x') },
      file: { status: 'connected', info, completion: {} },
      sf: { status: 'connected', info, completion: {} },
      closed: { status: 'disconnected', completion: {} },
      opening: { status: 'connecting', completion: {} },
    };
    const providers: Record<string, Provider> = {
      ora: 'oracle',
      mssql: 'sql-server',
      file: 'sqlite',
      sf: 'salesforce',
      closed: 'postgres',
      opening: 'postgres',
    };
    expect(tabsToCheck(byTab, (id) => providers[id])).toEqual(['ora', 'mssql']);
    expect(tabsToCheck(byTab, () => undefined)).toEqual([]);
  });

  it('au retour sur l’application : aussitôt sur une tablette, qui a pu être suspendue', () => {
    expect(checkOnReturn(true, SUSPENDED_AFTER, 0)).toBe(true);
    expect(checkOnReturn(true, 500, 0)).toBe(false);
    // Reprise du focus sans avoir quitté l'écran.
    expect(checkOnReturn(true, null, 0)).toBe(false);
    // Sur un ordinateur, elle continuait de tourner.
    expect(checkOnReturn(false, 60_000, 60_000)).toBe(false);
    expect(checkOnReturn(false, null, HEALTH_EVERY)).toBe(true);
  });
});
