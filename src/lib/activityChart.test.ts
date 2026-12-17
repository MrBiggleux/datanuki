import { describe, expect, it } from 'vitest';
import {
  activeCount,
  activityFamily,
  activitySample,
  appendSample,
  emptyCounts,
  niceMax,
  runsOf,
  sampleNear,
  stackedAreas,
  type ActivitySample,
} from './activityChart';
import type { ActivitySession } from './types';

const session = (over: Partial<ActivitySession>): ActivitySession => ({
  id: '1',
  killId: '1',
  user: 'app',
  program: null,
  host: null,
  database: null,
  state: null,
  active: true,
  query: 'SELECT 1',
  elapsedMs: 10,
  wait: null,
  blockedBy: [],
  current: false,
  ...over,
});

const sample = (at: number, counts: Partial<ActivitySample['counts']> = {}): ActivitySample => ({
  at,
  counts: { ...emptyCounts(), ...counts },
  sessions: 10,
  blocked: counts.lock ?? 0,
});

describe('familles d’attente', () => {
  it('PostgreSQL : type et évènement de pg_stat_activity', () => {
    const family = (wait: string | null) => activityFamily('postgres', { wait, blockedBy: [] });
    expect(family(null)).toBe('cpu');
    expect(family('Lock:transactionid')).toBe('lock');
    expect(family('IO:DataFileRead')).toBe('io');
    expect(family('IO:WALSync')).toBe('commit');
    expect(family('LWLock:WALWrite')).toBe('commit');
    expect(family('Client:ClientWrite')).toBe('network');
    expect(family('IPC:ParallelFinish')).toBe('other');
  });

  it('SQL Server : wait_type de sys.dm_exec_requests', () => {
    const family = (wait: string) => activityFamily('sql-server', { wait, blockedBy: [] });
    expect(family('LCK_M_X')).toBe('lock');
    expect(family('PAGEIOLATCH_SH')).toBe('io');
    expect(family('WRITELOG')).toBe('commit');
    expect(family('ASYNC_NETWORK_IO')).toBe('network');
    expect(family('CXPACKET')).toBe('cpu');
    expect(family('RESOURCE_SEMAPHORE')).toBe('other');
  });

  it('Oracle : évènement de V$SESSION', () => {
    const family = (wait: string) => activityFamily('oracle', { wait, blockedBy: [] });
    expect(family('enq: TX - row lock contention')).toBe('lock');
    expect(family('db file sequential read')).toBe('io');
    expect(family('log file sync')).toBe('commit');
    expect(family('SQL*Net more data to client')).toBe('network');
    expect(family('latch: cache buffers chains')).toBe('other');
  });

  it('MySQL : état du fil', () => {
    const family = (wait: string) => activityFamily('mysql', { wait, blockedBy: [] });
    expect(family('Waiting for table metadata lock')).toBe('lock');
    expect(family('waiting for handler commit')).toBe('commit');
    expect(family('Sending to client')).toBe('network');
    expect(family('Copying to tmp table on disk')).toBe('io');
    expect(family('executing')).toBe('cpu');
  });

  it('une session bloquée est un verrou, quoi qu’elle attende', () => {
    expect(activityFamily('sql-server', { wait: null, blockedBy: ['52'] })).toBe('lock');
  });
});

describe('échantillon', () => {
  it('compte les sessions actives par famille, sans la connexion qui lit', () => {
    const s = activitySample(
      'sql-server',
      [
        session({ id: '52' }),
        session({ id: '61', wait: 'LCK_M_U', blockedBy: ['52'] }),
        session({ id: '70', wait: 'PAGEIOLATCH_SH' }),
        session({ id: '71', active: false, query: null }),
        session({ id: '90', current: true }),
      ],
      1000,
    );
    expect(s.counts).toMatchObject({ cpu: 1, lock: 1, io: 1 });
    expect(activeCount(s)).toBe(3);
    expect(s.sessions).toBe(4);
    expect(s.blocked).toBe(1);
  });

  it('garde un historique borné, sans point plus ancien que le nouveau', () => {
    const list = [sample(0), sample(5_000), sample(10_000)];
    expect(appendSample(list, sample(12_000), 10_000).map((s) => s.at)).toEqual([
      5_000, 10_000, 12_000,
    ]);
    // Horloge revenue en arrière : les points « futurs » sont oubliés.
    expect(appendSample(list, sample(6_000)).map((s) => s.at)).toEqual([0, 5_000, 6_000]);
  });
});

describe('tracé', () => {
  it('arrondit le maximum de l’axe', () => {
    expect(niceMax(0)).toBe(2);
    expect(niceMax(3)).toBe(3);
    expect(niceMax(7)).toBe(8);
    expect(niceMax(37)).toBe(40);
    expect(niceMax(130)).toBe(150);
  });

  it('coupe le tracé là où le panneau était fermé', () => {
    const runs = runsOf([sample(0), sample(5_000), sample(60_000), sample(65_000)], 12_500);
    expect(runs.map((r) => r.map((s) => s.at))).toEqual([
      [0, 5_000],
      [60_000, 65_000],
    ]);
  });

  it('empile les familles, du processeur aux verrous', () => {
    const { areas, max } = stackedAreas([sample(0, { cpu: 1, lock: 1 }), sample(10, { cpu: 2 })], {
      from: 0,
      to: 10,
      width: 100,
      height: 50,
      gapMs: 100,
    });
    expect(max).toBe(2);
    const cpu = areas.find((a) => a.family === 'cpu')!;
    // Haut : 1 puis 2 sessions ; bas : l'axe.
    expect(cpu.path).toBe('M0,25L100,0L100,50L0,50Z');
    const lock = areas.find((a) => a.family === 'lock')!;
    // Au-dessus des cinq autres familles : de 1 à 2 au début, rien à la fin.
    expect(lock.path).toBe('M0,0L100,0L100,0L0,25Z');
  });

  it('élargit un point seul pour qu’il se voie', () => {
    const { areas } = stackedAreas([sample(50, { cpu: 1 })], {
      from: 0,
      to: 100,
      width: 100,
      height: 10,
      gapMs: 50,
    });
    expect(areas[0].path).toBe('M40,5L60,5L60,10L40,10Z');
  });

  it('retrouve l’échantillon le plus proche du pointeur', () => {
    const list = [sample(0), sample(5_000), sample(10_000)];
    expect(sampleNear(list, 6_000, 5_000)?.at).toBe(5_000);
    expect(sampleNear(list, 40_000, 5_000)).toBeNull();
  });
});
