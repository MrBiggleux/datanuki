import { describe, expect, it } from 'vitest';
import {
  autoCommits,
  countStatuses,
  reportText,
  resultPreview,
  scriptNature,
  scriptStatements,
  skipReason,
  targetConnections,
  type BaseOutcome,
} from './multiRun';
import type { ColumnMeta, SavedConnection } from './types';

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

const all = [
  conn('Dupont', { folder: 'Clients/France', tags: ['prod', 'v4'] }),
  conn('Acme', { folder: 'Clients', tags: ['Prod'] }),
  conn('Mueller', { folder: 'Clients/Deutschland', tags: ['recette'] }),
  conn('Interne', { folder: 'Outils', tags: ['prod'] }),
  conn('ClientsArchive', { folder: 'ClientsArchive' }),
];

describe('bases visées', () => {
  it('un dossier et ses sous-dossiers, triés par dossier puis par nom', () => {
    expect(targetConnections(all, { kind: 'folder', folder: 'Clients' }).map((c) => c.id)).toEqual([
      'Acme',
      'Mueller',
      'Dupont',
    ]);
    // « ClientsArchive » n'est pas un sous-dossier de « Clients ».
    expect(targetConnections(all, { kind: 'folder', folder: 'Clients/' }).length).toBe(3);
  });

  it('choix manuel : les connexions nommées qui existent encore, dans l’ordre du rapport', () => {
    expect(
      targetConnections(all, { kind: 'manual', ids: ['Interne', 'Dupont', 'Supprimée'] }).map(
        (c) => c.id,
      ),
    ).toEqual(['Dupont', 'Interne']);
    expect(targetConnections(all, { kind: 'manual', ids: [] })).toEqual([]);
  });

  it('une étiquette, casse et « # » ignorés', () => {
    expect(targetConnections(all, { kind: 'tag', tag: '#PROD' }).map((c) => c.id)).toEqual([
      'Acme',
      'Dupont',
      'Interne',
    ]);
  });
});

describe('bases laissées de côté', () => {
  it('lecture seule, Salesforce et mot de passe manquant, pour un script qui modifie', () => {
    expect(skipReason(conn('a', { readOnly: true }), true)).toBe('read-only');
    expect(skipReason(conn('a', { readOnly: true }), false)).toBeNull();
    expect(skipReason(conn('a', { provider: 'salesforce', username: '' }), true)).toBe(
      'salesforce',
    );
    expect(skipReason(conn('a', { hasPassword: false }), false)).toBe('password');
    // Authentification Windows ou fichier : pas de mot de passe à avoir.
    expect(skipReason(conn('a', { hasPassword: false, integrated: true }), true)).toBeNull();
    expect(skipReason(conn('a', { provider: 'sqlite', hasPassword: false }), true)).toBeNull();
  });
});

describe('instructions du script', () => {
  it('découpe selon la base, EXEC de SQL*Plus en bloc, autres commandes ignorées', () => {
    const sql = `PROMPT Mise à jour
UPDATE GlobalSetting SET Value = 'smtp.new.com' WHERE SectionName = 'Mail';
EXEC refresh_cache;
SELECT Value FROM GlobalSetting WHERE SectionName = 'Mail';`;
    const oracle = scriptStatements('oracle', `${sql}\n@"C:\\Livraison\\licence.sql"`);
    expect(oracle.ignored).toBe(1);
    // Script appelé : compté à part, lu au lancement (`prepareScript`).
    expect(oracle.calls).toBe(1);
    expect(oracle.statements).toHaveLength(3);
    expect(oracle.statements[1]).toMatch(/BEGIN\s+refresh_cache;\s+END;/i);
    expect(scriptStatements('postgres', 'SELECT 1;\n\nSELECT 2').statements).toEqual([
      'SELECT 1',
      'SELECT 2',
    ]);
  });

  it('nature : lecture seule, ou modification et risques', () => {
    expect(scriptNature(['SELECT 1', 'SELECT 2'])).toEqual({ writes: false, risks: [] });
    expect(
      scriptNature([
        "UPDATE GlobalSetting SET Value = 'x' WHERE SettingName = 'Smtp'",
        'DELETE FROM Logs',
      ]),
    ).toEqual({ writes: true, risks: ['delete-all'] });
  });

  it('DDL validé d’office par Oracle, MySQL et MariaDB seulement', () => {
    expect(autoCommits('oracle', '-- index\nCREATE INDEX i ON t (c)')).toBe(true);
    expect(autoCommits('mysql', 'alter table t add c int')).toBe(true);
    expect(autoCommits('mariadb', 'TRUNCATE TABLE t')).toBe(true);
    expect(autoCommits('oracle', "UPDATE t SET c = 'CREATE'")).toBe(false);
    expect(autoCommits('postgres', 'CREATE INDEX i ON t (c)')).toBe(false);
    expect(autoCommits('sql-server', 'DROP TABLE t')).toBe(false);
  });
});

describe('aperçu d’un résultat court', () => {
  const columns = (...names: string[]) =>
    names.map((name) => ({ name }) as ColumnMeta) satisfies ColumnMeta[];

  it('valeur seule, ou colonnes nommées ; rien pour un grand résultat', () => {
    expect(
      resultPreview({ columns: columns('Value'), firstRows: [['smtp.old.com']], rowCount: 1 }),
    ).toBe('smtp.old.com');
    expect(
      resultPreview({
        columns: columns('SettingName', 'Value'),
        firstRows: [
          ['Smtp', 'smtp.old.com'],
          ['Port', 25],
        ],
        rowCount: 2,
      }),
    ).toBe('SettingName = Smtp, Value = smtp.old.com\nSettingName = Port, Value = 25');
    expect(resultPreview({ columns: columns('v'), firstRows: [[null]], rowCount: 1 })).toBe('NULL');
    expect(resultPreview({ columns: columns('v'), firstRows: [], rowCount: 40 })).toBeNull();
    expect(resultPreview({ columns: [], firstRows: [], rowCount: 0 })).toBeNull();
  });
});

describe('rapport', () => {
  it('compte les états et écrit une ligne par base', () => {
    const outcomes: Record<string, BaseOutcome> = {
      Dupont: { status: 'done', affected: 1, preview: 'smtp.new.com' },
      Acme: { status: 'failed', error: 'x', statement: 1 },
      Mueller: { status: 'skipped', skip: 'read-only' },
    };
    const ids = ['Dupont', 'Acme', 'Mueller', 'Interne'];
    expect(countStatuses(outcomes, ids)).toMatchObject({
      done: 1,
      failed: 1,
      skipped: 1,
      waiting: 1,
    });
    const text = reportText(all.slice(0, 3), outcomes, (o) => o.status);
    expect(text.split('\n')).toEqual([
      'Clients/France/Dupont\tdone',
      '    smtp.new.com',
      'Clients/Acme\tfailed',
      'Clients/Deutschland/Mueller\tskipped',
    ]);
  });
});
