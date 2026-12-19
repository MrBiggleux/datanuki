import { describe, expect, it } from 'vitest';
import { splitStatements } from './sql/split';
import { parseSqlPlus } from './sql/sqlplus';
import { references } from './sql/substitution';
import {
  installCheck,
  installDefines,
  installScript,
  nameLimit,
  passwordProblem,
  precheckStatement,
  randomPassword,
  readPrecheck,
  schemaNameProblem,
  setupProblem,
  testSchemaName,
  testSchemaScript,
  type TestSchemaPlan,
} from './utplsqlSetup';

const texts = {
  header: 'Schéma de tests {tests} pour {app}',
  failed: 'Non partagé : {object} ({error})',
  summary: 'Droits : {grants}, synonymes : {synonyms}',
};

const plan: TestSchemaPlan = {
  app: 'cpamemo7',
  tests: 'CPAMEMO7_TESTS',
  tablespace: 'users',
  synonyms: true,
  lock: 'UT3',
};

describe('noms et mots de passe', () => {
  it('limite des noms selon la version', () => {
    expect(nameLimit('11.2.0.4')).toBe(30);
    expect(nameLimit('12.1.0.2')).toBe(30);
    expect(nameLimit('12.2.0.1')).toBe(128);
    expect(nameLimit('23.4.0')).toBe(128);
    expect(nameLimit(null)).toBe(128);
  });

  it('schéma de tests proposé, raccourci au besoin', () => {
    expect(testSchemaName('cpamemo7')).toBe('CPAMEMO7_TESTS');
    const long = testSchemaName('APPLICATION_COMPTABLE_GENERALE', 30);
    expect(long).toBe('APPLICATION_COMPTABLE_GE_TESTS');
    expect(long.length).toBeLessThanOrEqual(30);
  });

  it('nom de schéma refusé', () => {
    expect(schemaNameProblem('')).toBe('empty');
    expect(schemaNameProblem('1APP')).toBe('invalid');
    expect(schemaNameProblem('app_tests')).toBe('invalid');
    expect(schemaNameProblem('APP-TESTS')).toBe('invalid');
    expect(schemaNameProblem('A'.repeat(31), 30)).toBe('tooLong');
    expect(schemaNameProblem('APP_TESTS$1#')).toBeNull();
  });

  it('mot de passe refusé', () => {
    expect(passwordProblem('')).toBe('empty');
    expect(passwordProblem('a"b')).toBe('quote');
    expect(passwordProblem("a'b")).toBe('quote');
    expect(passwordProblem('a&b')).toBe('ampersand');
    expect(passwordProblem('Tests_2026#')).toBeNull();
  });

  it('mot de passe aléatoire accepté par les règles de complexité', () => {
    for (let i = 0; i < 20; i++) {
      const password = randomPassword();
      expect(password).toHaveLength(24);
      expect(password).toMatch(/^[A-Z]/);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[0-9]/);
      expect(password).toMatch(/[_#]/);
      expect(passwordProblem(password)).toBeNull();
    }
    const fixed = randomPassword(12, (n) => new Uint8Array(n));
    expect(fixed).toBe('Aa2aaa_aaa#a');
    // Tirage sans biais : 255 tombe hors des lettres (57 ou 25 caractères), il est rejeté et
    // l'octet suivant (1) est pris ; parmi les 8 chiffres, 255 & 7 donne le dernier.
    const rejected = randomPassword(6, (n) =>
      Uint8Array.from({ length: n }, (_, i) => (i % 2 ? 1 : 255)),
    );
    expect(rejected).toBe('Bb9_#b');
  });
});

describe('état de la base', () => {
  it('requête et lecture', () => {
    expect(precheckStatement('APP', "O'X", 'UT3')).toContain("username = 'O''X'");
    expect(readPrecheck(['1', 'USERS', '0', null, '0'])).toEqual({
      app: true,
      tablespace: 'USERS',
      tests: false,
      installed: null,
      ownerTaken: false,
    });
    expect(readPrecheck(undefined).app).toBe(false);
  });

  it('préparation impossible', () => {
    const ready = readPrecheck(['1', 'USERS', '0', null, '0']);
    expect(setupProblem(ready, 'FREEPDB1', 'APP', 'APP_TESTS', true)).toBeNull();
    expect(setupProblem(ready, 'CDB$ROOT', 'APP', 'APP_TESTS', true)).toBe('root');
    expect(setupProblem(ready, null, 'APP', 'app', true)).toBe('sameSchema');
    expect(setupProblem({ ...ready, app: false }, null, 'APP', 'T', true)).toBe('noApp');
    const taken = { ...ready, ownerTaken: true };
    expect(setupProblem(taken, null, 'APP', 'T', true)).toBe('ownerTaken');
    // Déjà installé, ou pas d'installation demandée : le schéma pris ne gêne pas.
    expect(setupProblem({ ...taken, installed: 'UT3' }, null, 'APP', 'T', true)).toBeNull();
    expect(setupProblem(taken, null, 'APP', 'T', false)).toBeNull();
  });
});

describe('installation', () => {
  it('script officiel appelé, arguments définis par l’assistant', () => {
    const script = installScript('/cache/utplsql/x/source/', 'v3.1.14', 'utPLSQL {version}');
    expect(script).toBe('-- utPLSQL v3.1.14\n@"/cache/utplsql/x/source/install_headless.sql"\n');
    const windows = installScript('C:\\Users\\A B\\cache\\source', null, 'utPLSQL {version}');
    expect(windows).toContain('@"C:\\Users\\A B\\cache\\source\\install_headless.sql"');
    const statements = splitStatements(windows, 'plsql');
    expect(statements).toHaveLength(1);
    const run = parseSqlPlus(statements[0].text);
    expect(run).toMatchObject({
      kind: 'run',
      path: 'C:\\Users\\A B\\cache\\source\\install_headless.sql',
      args: [],
    });
    expect(installDefines('UT3', 'secret', 'USERS')).toEqual({
      defines: { 1: 'UT3', 2: 'secret', 3: 'USERS' },
      secrets: ['2'],
    });
  });

  it('vérification', () => {
    expect(installCheck(['1', '0'])).toEqual({ ok: true, invalid: 0 });
    expect(installCheck(['1', '3'])).toEqual({ ok: false, invalid: 3 });
    expect(installCheck(['0', '0']).ok).toBe(false);
  });
});

describe('schéma de tests', () => {
  it('instructions séparées, mot de passe par variable', () => {
    const script = testSchemaScript(plan, texts);
    const statements = splitStatements(script, 'plsql').map((s) => s.text);
    expect(statements).toHaveLength(5);
    expect(script).toMatch(/^-- Schéma de tests CPAMEMO7_TESTS pour CPAMEMO7\n/);
    expect(statements[0]).toBe('WHENEVER SQLERROR EXIT FAILURE');
    expect(statements[1]).toContain(
      `'CREATE USER "CPAMEMO7_TESTS" IDENTIFIED BY "&tests_password" DEFAULT TABLESPACE "USERS" QUOTA UNLIMITED ON "USERS"'`,
    );
    expect(statements[1]).toContain('ACCOUNT UNLOCK');
    expect(statements[2]).toMatch(/^GRANT CREATE SESSION, CREATE PROCEDURE.* TO "CPAMEMO7_TESTS"$/);
    expect(statements[3]).toContain("WHERE owner = 'CPAMEMO7' AND object_type IN ('TABLE', 'VIEW'");
    expect(statements[3]).toContain("WHEN 'TABLE' THEN 'SELECT, INSERT, UPDATE, DELETE'");
    expect(statements[3]).toContain(
      `'CREATE OR REPLACE SYNONYM "CPAMEMO7_TESTS"."' || o.object_name`,
    );
    expect(statements[3]).toContain(
      "DBMS_OUTPUT.PUT_LINE('Non partagé : ' || o.object_name || ' (' || SQLERRM || ')');",
    );
    expect(statements[3]).toContain(
      "DBMS_OUTPUT.PUT_LINE('Droits : ' || granted || ', synonymes : ' || linked);",
    );
    expect(statements[4]).toBe('ALTER USER "UT3" ACCOUNT LOCK');
    // Seule variable de substitution : le mot de passe (deux fois, dans le même bloc).
    const names = statements.flatMap((s) => references(s, '&').map((r) => r.name));
    expect(names).toEqual(['tests_password', 'tests_password']);
  });

  it('sans synonymes ni verrouillage', () => {
    const script = testSchemaScript({ ...plan, synonyms: false, lock: null }, texts);
    expect(script).not.toContain('SYNONYM "CPAMEMO7_TESTS"');
    expect(script).not.toContain('ACCOUNT LOCK');
    expect(splitStatements(script, 'plsql')).toHaveLength(4);
  });
});
