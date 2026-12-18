import { describe, expect, it } from 'vitest';
import { emptyCounts, type ActivitySample } from '../activityChart';
import type { JobList, ServerJob } from '../admin/jobs';
import type { ParameterList, ServerParameter } from '../admin/parameters';
import type { StorageList } from '../admin/storage';
import type { CheckResult } from '../checkup/model';
import type { Activity, ActivitySession } from '../types';
import {
  catalogText,
  checkBrief,
  diagnosisSupported,
  diagnosisTools,
  jobsBrief,
  localNow,
  looksLikeRequest,
  MAX_TOOLS,
  parametersBrief,
  parseReply,
  sessionsBrief,
  stepResults,
  storageBrief,
  trendBrief,
} from './tools';

describe('catalogue du diagnostic guidé', () => {
  it('serveurs seulement : sessions, contrôles du bilan de la base, structure, administration', () => {
    expect(diagnosisSupported('sqlite')).toBe(false);
    expect(diagnosisTools('duckdb', { trend: true })).toEqual([]);
    const pg = diagnosisTools('postgres', { trend: false }).map((t) => t.id);
    expect(pg[0]).toBe('sessions');
    expect(pg).not.toContain('activityTrend');
    expect(pg).toContain('pgTopSql');
    expect(pg).toContain('pgWraparound');
    expect(pg).not.toContain('mssqlTopWaits');
    expect(pg.slice(-4)).toEqual(['structure', 'parameters', 'storage', 'jobs']);
    const ora = diagnosisTools('oracle', { trend: true }).map((t) => t.id);
    expect(ora.slice(0, 2)).toEqual(['sessions', 'activityTrend']);
    expect(ora).toContain('oraTopWaits');
    // MySQL et MariaDB : leurs contrôles du bilan, puis les autres lectures.
    for (const provider of ['mysql', 'mariadb'] as const)
      expect(diagnosisTools(provider, { trend: false }).map((t) => t.id)).toEqual([
        'sessions',
        'mysqlSettings',
        'mysqlBinlog',
        'mysqlAccounts',
        'mysqlReplication',
        'mysqlTopSql',
        'structure',
        'parameters',
        'storage',
        'jobs',
      ]);
  });

  it('catalogue en texte : identifiant et ce qu’il lit, en anglais', () => {
    const text = catalogText(diagnosisTools('sql-server', { trend: false }));
    expect(text).toMatch(/^- sessions: Live server sessions/);
    expect(text).toMatch(/\n- mssqlTopWaits: [A-Z]/);
    expect(text).not.toMatch(/[éèà]/);
  });
});

describe('réponses du modèle', () => {
  const allowed = diagnosisTools('sql-server', { trend: true }).map((t) => t.id);

  it('demande de lectures en JSON, seule ou dans un bloc ```json', () => {
    expect(
      parseReply('{"reason":"Voir les attentes","tools":["mssqlTopWaits","sessions"]}', allowed),
    ).toEqual({
      kind: 'tools',
      reason: 'Voir les attentes',
      tools: ['mssqlTopWaits', 'sessions'],
      unknown: [],
    });
    expect(
      parseReply(
        'Je regarde les sessions.\n```json\n{"tools": ["sessions", "sessions", "DROP TABLE x"]}\n```',
        allowed,
      ),
    ).toEqual({
      kind: 'tools',
      reason: 'Je regarde les sessions.',
      tools: ['sessions'],
      unknown: ['DROP TABLE x'],
    });
  });

  it('jamais plus de MAX_TOOLS lectures, jamais un outil hors du catalogue', () => {
    const reply = parseReply(
      JSON.stringify({ reason: 'r', tools: [...allowed.slice(0, 6), 'pgTopSql', 42] }),
      allowed,
    );
    expect(reply.kind === 'tools' && reply.tools).toHaveLength(MAX_TOOLS);
    expect(reply.kind === 'tools' && reply.unknown).toEqual(['pgTopSql']);
  });

  it('diagnostic : du Markdown, même avec un bloc SQL ou du JSON sans « tools »', () => {
    expect(
      parseReply('  **Cause probable** : verrous.\n\n```sql\nSELECT 1;\n```', allowed),
    ).toEqual({ kind: 'answer', text: '**Cause probable** : verrous.\n\n```sql\nSELECT 1;\n```' });
    expect(parseReply('```json\n{"a": 1}\n```', allowed).kind).toBe('answer');
    expect(parseReply('{ pas du json', allowed).kind).toBe('answer');
  });

  it('début de réponse qui ressemble à une demande : masqué pendant la réception', () => {
    expect(looksLikeRequest('')).toBe(true);
    expect(looksLikeRequest('  {"rea')).toBe(true);
    expect(looksLikeRequest('``')).toBe(true);
    expect(looksLikeRequest('```json\n{')).toBe(true);
    expect(looksLikeRequest('**Cause')).toBe(false);
    expect(looksLikeRequest('```sql\nSELECT')).toBe(false);
  });
});

const session = (s: Partial<ActivitySession>): ActivitySession => ({
  id: '1',
  killId: '1',
  user: 'alice',
  program: 'Billing service',
  host: 'pc-alice',
  database: 'Sales',
  state: 'running',
  active: true,
  query: null,
  elapsedMs: null,
  wait: null,
  blockedBy: [],
  current: false,
  ...s,
});

describe('résultats envoyés au modèle, sans données', () => {
  it('contrôle du bilan : constats sans littéraux, non vérifié avec sa raison', () => {
    const result: CheckResult = {
      id: 'pgTopSql',
      category: 'performance',
      status: 'findings',
      findings: [
        {
          check: 'pgTopSql',
          variant: 'finding',
          severity: 'warning',
          schema: 'app',
          object: '42',
          params: {
            owner: 'app',
            percent: '62',
            elapsed: '1 h 30 min',
            executions: '1,200',
            average: '4.5 s',
            excerpt: "SELECT * FROM orders WHERE note LIKE '%vip%'",
          },
          script: "EXPLAIN\nSELECT * FROM orders WHERE note LIKE '%vip%';",
        },
      ],
    };
    const text = checkBrief(result, 'postgres');
    expect(text).toMatch(/^.+ \(performance\): 1 finding\(s\):\n- \[warning\] /);
    expect(text).toContain('LIKE ?');
    expect(text).toContain('\n  Proposed fix: EXPLAIN SELECT * FROM orders WHERE note LIKE ?;');
    expect(text).not.toContain('vip');
    expect(
      checkBrief(
        {
          id: 'mssqlTopWaits',
          category: 'performance',
          status: 'unavailable',
          findings: [],
          error: 'denied',
        },
        'tsql',
      ),
    ).toMatch(/: not checked\. .*denied/);
    expect(
      checkBrief(
        { id: 'pgWraparound', category: 'storage', status: 'passed', findings: [] },
        'postgres',
      ),
    ).toMatch(/: no finding\.$/);
  });

  it('sessions : décomptes, familles, attentes, bloqueurs, requêtes longues ; ni compte ni machine', () => {
    const activity: Activity = {
      limited: false,
      sessions: [
        session({ id: '51', current: true, query: 'SELECT * FROM sys.dm_exec_sessions' }),
        session({ id: '52', active: false, state: 'sleeping' }),
        session({
          id: '53',
          wait: 'LCK_M_X',
          blockedBy: ['52'],
          elapsedMs: 754_000,
          query: "UPDATE accounts SET balance = 10 WHERE owner = N'Dupont'",
        }),
        session({ id: '54', wait: 'PAGEIOLATCH_SH', elapsedMs: 3_200, query: 'SELECT 42' }),
        session({ id: '55', wait: 'LCK_M_S', blockedBy: ['52'] }),
      ],
    };
    const text = sessionsBrief('sql-server', activity, 'tsql');
    expect(text).toContain('4 open, 3 active, 2 blocked by a lock.');
    expect(text).toContain('Active sessions by kind of work: io 1, lock 2.');
    expect(text).toContain(
      'Most frequent waits of active sessions: LCK_M_S (1), LCK_M_X (1), PAGEIOLATCH_SH (1).',
    );
    expect(text).toContain(
      '- session 52 blocks 2 session(s); it is idle (sleeping): likely an open transaction',
    );
    expect(text).toContain(
      '- 13 min (wait LCK_M_X, blocked): UPDATE accounts SET balance = ? WHERE owner = ?',
    );
    expect(text).toContain('- 3.2 s (wait PAGEIOLATCH_SH): SELECT ?');
    for (const secret of ['alice', 'pc-alice', 'Billing', 'Dupont', 'dm_exec_sessions'])
      expect(text).not.toContain(secret);
    expect(sessionsBrief('postgres', { limited: true, sessions: [] }, 'postgres')).toContain(
      'sees only its own sessions',
    );
  });

  it('activité des dernières minutes : moyenne par minute', () => {
    const sample = (at: number, cpu: number, lock: number): ActivitySample => ({
      at,
      counts: { ...emptyCounts(), cpu, lock },
      sessions: 20,
      blocked: lock,
    });
    const base = Date.UTC(2026, 11, 17, 9, 2);
    const text = trendBrief(
      [sample(base, 2, 0), sample(base + 30_000, 4, 2), sample(base + 125_000, 1, 0)],
      (at) => new Date(at).toISOString().slice(11, 16),
    );
    expect(text).toBe(
      [
        'Active sessions per minute (average of the readings; minutes without a reading are missing), 09:02 to 09:04:',
        '- 09:02: 4 active (cpu 3, lock 1), 1 blocked, 20 open',
        '- 09:04: 1 active (cpu 1), 0 blocked, 20 open',
      ].join('\n'),
    );
    expect(trendBrief([], String)).toBe('No reading of the activity center yet.');
  });

  it('paramètres changés seulement, avec le défaut et le redémarrage en attente', () => {
    const param = (p: Partial<ServerParameter>): ServerParameter => ({
      name: 'x',
      value: '',
      kind: 'text',
      defaultValue: null,
      modified: true,
      restart: false,
      readOnly: false,
      pending: null,
      category: null,
      description: null,
      level: 'server',
      ...p,
    });
    const list: ParameterList = {
      parameters: [
        param({ name: 'work_mem', value: '64MB', defaultValue: '4MB' }),
        param({ name: 'shared_buffers', value: '128MB', modified: false }),
        param({ name: 'max_connections', value: '100', defaultValue: '100', pending: '300' }),
      ],
    };
    expect(parametersBrief(list)).toBe(
      [
        'Parameters changed from their defaults: 2 (of 3).',
        '- work_mem = 64MB (default 4MB)',
        '- max_connections = 100 (default 100; pending restart: 300)',
      ].join('\n'),
    );
  });

  it('stockage : du plus rempli au moins rempli', () => {
    const list: StorageList = {
      groups: [
        {
          id: 'a',
          name: 'USERS',
          kind: 'permanent',
          status: 'ONLINE',
          used: 1 << 20,
          size: 1 << 30,
          max: null,
          system: false,
          items: [],
        },
        {
          id: 'b',
          name: 'SYSAUX',
          kind: 'permanent',
          status: 'ONLINE',
          used: 900 << 20,
          size: 1000 << 20,
          max: 1000 << 20,
          system: true,
          items: [],
        },
      ],
    };
    const text = storageBrief(list);
    expect(text.split('\n')[1]).toMatch(
      /^- SYSAUX \(permanent, system\): used 900 MB of 1,000 MB, max 1,000 MB, 90% full, ONLINE$/,
    );
    expect(text.split('\n')[2]).toMatch(/^- USERS .*0% full/);
  });

  it('tâches : en échec et en cours d’abord, sans leur texte ni leurs messages', () => {
    const job = (j: Partial<ServerJob>): ServerJob => ({
      id: j.name ?? 'j',
      name: 'j',
      owner: null,
      enabled: true,
      running: false,
      system: false,
      schedule: null,
      nextRun: null,
      lastRun: null,
      lastStatus: null,
      lastDuration: null,
      lastMessage: null,
      command: null,
      description: null,
      category: null,
      database: null,
      runs: null,
      failures: null,
      oneTime: false,
      ...j,
    });
    const list: JobList = {
      scheduler: 'on',
      jobs: [
        job({
          name: 'nightly',
          lastRun: '2026-12-17T02:00:00Z',
          lastStatus: 'succeeded',
          lastDuration: 45,
        }),
        job({
          name: 'purge',
          lastRun: '2026-12-17T09:58:00Z',
          lastStatus: 'failed',
          lastMessage: "duplicate key value (42, 'Dupont')",
          command: "DELETE FROM logs WHERE at < '2026-01-01'",
          schedule: '*/5 * * * *',
        }),
        job({ name: 'reindex', running: true, enabled: false }),
        job({ name: 'internal', system: true, lastStatus: 'failed' }),
      ],
    };
    const text = jobsBrief(list);
    expect(text.split('\n')).toEqual([
      'Scheduler: on. Jobs: 3, 1 failed on their last run, 1 running now.',
      'Failed, running, then most recent jobs:',
      '- purge: last run 2026-12-17T09:58:00Z, failed, schedule */5 * * * *',
      '- reindex (disabled) (running): last run never',
      '- nightly: last run 2026-12-17T02:00:00Z, succeeded, took 45 s',
    ]);
    expect(text).not.toContain('Dupont');
    expect(text).not.toContain('DELETE');
  });

  it('étape : un bloc par outil, les outils inconnus signalés', () => {
    expect(stepResults([{ tool: 'sessions', text: '3 active' }], ['rm -rf'])).toBe(
      '[sessions]\n3 active\n\n[not run]\nUnknown tools (not in the catalog): rm -rf.',
    );
  });

  it('heure locale avec son décalage', () => {
    expect(localNow(new Date(2026, 11, 17, 10, 42))).toMatch(
      /^2026-12-17 10:42 \(UTC[+-]\d\d:\d\d\)$/,
    );
  });
});
