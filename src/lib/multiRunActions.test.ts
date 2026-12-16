import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BaseOutcome } from './multiRun';
import type { ExecOutcome, SavedConnection } from './types';

// Moteur simulé : journal des appels par session, une erreur sur la base « Mueller ».
const calls: string[] = [];
vi.mock('./backend', () => {
  const outcome = (sql: string): ExecOutcome => ({
    resultId: null,
    columns: sql.startsWith('SELECT') ? [{ name: 'Value' } as ExecOutcome['columns'][number]] : [],
    firstRows: sql.startsWith('SELECT') ? [['smtp.new.com']] : [],
    rowCount: sql.startsWith('SELECT') ? 1 : 0,
    truncated: false,
    affected: sql.startsWith('UPDATE') ? 1 : null,
    messages: [],
    elapsedMs: 1,
  });
  return {
    backend: {
      openSession: vi.fn(async (id: string) => {
        calls.push(`${id}:open`);
        return { sessionId: id, provider: 'sql-server', server: {} };
      }),
      setAutoCommit: vi.fn(async (id: string, on: boolean) => calls.push(`${id}:auto=${on}`)),
      execute: vi.fn(async (id: string, sql: string) => {
        calls.push(`${id}:${sql.split(' ')[0]}`);
        if (id === 'Mueller' && sql.startsWith('UPDATE')) throw new Error('invalid column');
        return outcome(sql);
      }),
      commit: vi.fn(async (id: string) => calls.push(`${id}:commit`)),
      rollback: vi.fn(async (id: string) => calls.push(`${id}:rollback`)),
      closeSession: vi.fn(async (id: string) => calls.push(`${id}:close`)),
      releaseResult: vi.fn(async () => undefined),
      cancel: vi.fn(async () => undefined),
    },
  };
});

const { runOnConnections } = await import('./multiRunActions');

const conn = (id: string, extra: Partial<SavedConnection> = {}): SavedConnection => ({
  id,
  name: id,
  provider: 'sql-server',
  host: 'h',
  port: null,
  database: 'db',
  username: 'app',
  file: '',
  ssl: 'prefer',
  integrated: false,
  color: null,
  folder: null,
  hasPassword: true,
  ...extra,
});

const SCRIPT = `UPDATE GlobalSetting SET Value = 'smtp.new.com' WHERE SettingName = 'Smtp'
GO
SELECT Value FROM GlobalSetting WHERE SettingName = 'Smtp'`;

async function run(
  connections: SavedConnection[],
  mode: 'read' | 'simulate' | 'apply',
  sql = SCRIPT,
) {
  const outcomes: Record<string, BaseOutcome> = {};
  await runOnConnections(connections, sql, mode, (id, o) => (outcomes[id] = o)).done;
  return outcomes;
}

const of = (id: string) =>
  calls.filter((c) => c.startsWith(`${id}:`)).map((c) => c.slice(id.length + 1));

describe('exécution sur plusieurs bases', () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it('simulation : transaction de chaque base annulée, lignes touchées et aperçu', async () => {
    const outcomes = await run([conn('Dupont'), conn('Acme')], 'simulate');
    for (const id of ['Dupont', 'Acme']) {
      expect(of(id)).toEqual(['open', 'auto=false', 'UPDATE', 'SELECT', 'rollback', 'close']);
      expect(outcomes[id]).toMatchObject({
        status: 'done',
        affected: 1,
        rows: 1,
        preview: 'smtp.new.com',
      });
    }
  });

  it('application : validée seulement si tout a réussi ; l’erreur annule sa base', async () => {
    const outcomes = await run([conn('Dupont'), conn('Mueller')], 'apply');
    expect(of('Dupont')).toEqual(['open', 'auto=false', 'UPDATE', 'SELECT', 'commit', 'close']);
    expect(of('Mueller')).toEqual(['open', 'auto=false', 'UPDATE', 'rollback', 'close']);
    expect(outcomes.Mueller).toMatchObject({ status: 'failed', statement: 1 });
    expect(String(outcomes.Mueller.error)).toContain('invalid column');
  });

  it('bases laissées de côté sans connexion ; lecture sans transaction', async () => {
    const outcomes = await run(
      [conn('RO', { readOnly: true }), conn('NoPw', { hasPassword: false }), conn('Dupont')],
      'apply',
    );
    expect(outcomes.RO).toEqual({ status: 'skipped', skip: 'read-only' });
    expect(outcomes.NoPw).toEqual({ status: 'skipped', skip: 'password' });
    expect(of('RO')).toEqual([]);
    calls.length = 0;
    const read = await run(
      [conn('RO', { readOnly: true })],
      'read',
      'SELECT Value FROM GlobalSetting',
    );
    expect(of('RO')).toEqual(['open', 'SELECT', 'close']);
    expect(read.RO.status).toBe('done');
  });

  it('instructions préparées (scripts appelés déroulés) : les mêmes sur chaque base', async () => {
    const outcomes: Record<string, BaseOutcome> = {};
    const prepared = { 'sql-server': ['UPDATE a SET x = 1', 'SELECT x FROM a'] };
    await runOnConnections(
      [conn('Dupont'), conn('Acme')],
      '@licence.sql',
      'apply',
      (id, o) => (outcomes[id] = o),
      prepared,
    ).done;
    for (const id of ['Dupont', 'Acme'])
      expect(of(id)).toEqual(['open', 'auto=false', 'UPDATE', 'SELECT', 'commit', 'close']);
  });

  it('simulation impossible d’un DDL validé d’office (Oracle) : base laissée de côté', async () => {
    const outcomes = await run(
      [conn('Ora', { provider: 'oracle' })],
      'simulate',
      'ALTER TABLE GlobalSetting ADD Note VARCHAR2(100)',
    );
    expect(outcomes.Ora).toEqual({ status: 'skipped', skip: 'auto-commit' });
    expect(of('Ora')).toEqual([]);
  });
});
