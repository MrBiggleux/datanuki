import { describe, expect, it } from 'vitest';
import { tabsToCheck } from './sessionHealth';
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
});
