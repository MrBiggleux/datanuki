import { describe, expect, it } from 'vitest';
import { gatherStatsScript, lastAnalyzed, statsTime, statsWarning } from './tableStats';
import type { TableStats } from './types';

const stats = (patch: Partial<TableStats>): TableStats => ({
  analyzed: null,
  autoAnalyzed: null,
  rows: null,
  modified: null,
  stale: null,
  locked: null,
  ...patch,
});

describe('statistiques de table', () => {
  it('lit les dates du serveur', () => {
    expect(statsTime('2026-11-25 14:32:07')).toBe(new Date(2026, 10, 25, 14, 32, 7).getTime());
    expect(statsTime('2026-11-25T14:32')).toBe(new Date(2026, 10, 25, 14, 32).getTime());
    expect(statsTime(null)).toBeNull();
    expect(statsTime('jamais')).toBeNull();
  });

  it('garde le calcul le plus récent, manuel ou automatique', () => {
    const last = lastAnalyzed(
      stats({ analyzed: '2026-11-01 10:00:00', autoAnalyzed: '2026-11-20 03:00:00' }),
    );
    expect(last).toMatchObject({ text: '2026-11-20 03:00:00', auto: true });
    expect(lastAnalyzed(stats({}))).toBeNull();
  });

  it('signale les statistiques périmées ou anciennes', () => {
    const now = new Date(2026, 10, 27, 12).getTime();
    expect(statsWarning(stats({ analyzed: '2026-11-26 10:00:00', stale: true }), now)).toBe(
      'stale',
    );
    expect(
      statsWarning(stats({ analyzed: '2026-11-26 10:00:00', rows: 1000, modified: 150 }), now),
    ).toBe('stale');
    expect(
      statsWarning(stats({ analyzed: '2026-11-26 10:00:00', rows: 1000, modified: 50 }), now),
    ).toBeNull();
    expect(statsWarning(stats({ analyzed: '2026-09-01 10:00:00' }), now)).toBe('old');
  });

  it('écrit le script de recalcul selon la base', () => {
    expect(gatherStatsScript('oracle', 'HR', "O'NEIL")).toContain(
      "DBMS_STATS.GATHER_TABLE_STATS(ownname => 'HR', tabname => 'O''NEIL', cascade => TRUE)",
    );
    expect(gatherStatsScript('postgres', 'public', 'Orders')).toBe('ANALYZE public."Orders";');
    expect(gatherStatsScript('sql-server', 'dbo', 'Orders')).toBe(
      'UPDATE STATISTICS dbo.Orders WITH FULLSCAN;',
    );
    expect(gatherStatsScript('mysql', 'shop', 'orders')).toBe('ANALYZE TABLE shop.orders;');
    expect(gatherStatsScript('sqlite', 'main', 'orders')).toBeNull();
  });
});
