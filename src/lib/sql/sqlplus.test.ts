import { describe, expect, it } from 'vitest';
import { splitStatements } from './split';
import { compiledObject, directoryOf, parseSqlPlus, resolveScript } from './sqlplus';

describe('parseSqlPlus', () => {
  it('reconnaît les scripts appelés', () => {
    expect(parseSqlPlus('@"C:\\Appli net\\Procedures\\IH_Mark.sql"')).toEqual({
      kind: 'run',
      path: 'C:\\Appli net\\Procedures\\IH_Mark.sql',
      nested: false,
      args: [],
    });
    expect(parseSqlPlus('@@sous/script arg1 arg2')).toEqual({
      kind: 'run',
      path: 'sous/script',
      nested: true,
      args: ['arg1', 'arg2'],
    });
    expect(parseSqlPlus('START install.sql')).toEqual({
      kind: 'run',
      path: 'install.sql',
      nested: false,
      args: [],
    });
    expect(parseSqlPlus("@deploy.sql HR 'Mon schéma'")).toEqual({
      kind: 'run',
      path: 'deploy.sql',
      nested: false,
      args: ['HR', 'Mon schéma'],
    });
    expect(parseSqlPlus('@')).toEqual({ kind: 'run', path: '', nested: false, args: [] });
  });

  it('PROMPT, EXEC, EXIT et WHENEVER', () => {
    expect(parseSqlPlus('PROMPT Création de la procédure')).toEqual({
      kind: 'prompt',
      text: 'Création de la procédure',
    });
    expect(parseSqlPlus("exec hr.p(1, 'a');")).toEqual({
      kind: 'exec',
      sql: "BEGIN hr.p(1, 'a'); END;",
    });
    expect(parseSqlPlus('EXIT')).toEqual({ kind: 'exit' });
    expect(parseSqlPlus('quit')).toEqual({ kind: 'exit' });
    expect(parseSqlPlus('WHENEVER SQLERROR EXIT SQL.SQLCODE')).toEqual({
      kind: 'whenever',
      stop: true,
    });
    expect(parseSqlPlus('whenever sqlerror continue')).toEqual({ kind: 'whenever', stop: false });
    expect(parseSqlPlus('WHENEVER OSERROR EXIT')).toEqual({ kind: 'ignored', report: false });
  });

  it('variables de substitution', () => {
    expect(parseSqlPlus('DEFINE schema = HR')).toEqual({
      kind: 'define',
      name: 'schema',
      value: 'HR',
    });
    expect(parseSqlPlus("def titre='Rapport mensuel'")).toEqual({
      kind: 'define',
      name: 'titre',
      value: 'Rapport mensuel',
    });
    expect(parseSqlPlus('DEFINE schema')).toEqual({ kind: 'define', name: 'schema' });
    expect(parseSqlPlus('DEFINE')).toEqual({ kind: 'define' });
    expect(parseSqlPlus('UNDEFINE a b')).toEqual({ kind: 'undefine', names: ['a', 'b'] });
    expect(parseSqlPlus("ACCEPT n NUMBER DEFAULT 10 PROMPT 'Nombre de lignes : '")).toEqual({
      kind: 'accept',
      name: 'n',
      default: '10',
      prompt: 'Nombre de lignes : ',
    });
    const define = (value: string | null) => ({
      kind: 'set',
      options: { define: value },
      ignored: [],
    });
    expect(parseSqlPlus('SET DEFINE OFF')).toEqual(define(null));
    expect(parseSqlPlus('set def on')).toEqual(define('&'));
    expect(parseSqlPlus("SET DEFINE '^'")).toEqual(define('^'));
    expect(parseSqlPlus('SET SCAN OFF')).toEqual(define(null));
    expect(parseSqlPlus('SET VERIFY OFF')).toEqual({ kind: 'set', options: {}, ignored: [] });
  });

  it('variables de liaison', () => {
    expect(parseSqlPlus('VARIABLE total NUMBER')).toEqual({
      kind: 'variable',
      name: 'total',
      type: { kind: 'number' },
    });
    expect(parseSqlPlus('var nom VARCHAR2(30 CHAR)')).toEqual({
      kind: 'variable',
      name: 'nom',
      type: { kind: 'varchar2', size: 30 },
    });
    expect(parseSqlPlus("VARIABLE ville VARCHAR2(50) = 'Lyon'")).toEqual({
      kind: 'variable',
      name: 'ville',
      type: { kind: 'varchar2', size: 50 },
      value: 'Lyon',
    });
    expect(parseSqlPlus('VARIABLE taux BINARY_DOUBLE = 1.5')).toEqual({
      kind: 'variable',
      name: 'taux',
      type: { kind: 'binary-double' },
      value: '1.5',
    });
    expect(parseSqlPlus('VARIABLE rc REFCURSOR')).toEqual({
      kind: 'variable',
      name: 'rc',
      type: { kind: 'refcursor' },
    });
    expect(parseSqlPlus('VARIABLE d DATE')).toEqual({
      kind: 'variable',
      name: 'd',
      invalid: 'DATE',
    });
    expect(parseSqlPlus('VARIABLE total')).toEqual({ kind: 'variable', name: 'total' });
    expect(parseSqlPlus('VAR')).toEqual({ kind: 'variable' });
    expect(parseSqlPlus('PRINT :total rc')).toEqual({ kind: 'print', names: ['total', 'rc'] });
    expect(parseSqlPlus('print')).toEqual({ kind: 'print', names: [] });
  });

  it('SHOW USER, ALL et réglages', () => {
    expect(parseSqlPlus('SHOW USER')).toEqual({ kind: 'show', what: 'user' });
    expect(parseSqlPlus('show all')).toEqual({ kind: 'show', what: 'all' });
    expect(parseSqlPlus('SHOW LINESIZE')).toEqual({ kind: 'show', what: 'linesize' });
    expect(parseSqlPlus('sho lin')).toEqual({ kind: 'show', what: 'linesize' });
    expect(parseSqlPlus('SHOW AUTO')).toEqual({ kind: 'show', what: 'autocommit' });
    expect(parseSqlPlus('SHOW PAGES')).toEqual({ kind: 'show', what: 'pagesize' });
    expect(parseSqlPlus('SHOW SERVEROUTPUT')).toEqual({ kind: 'show', what: 'serveroutput' });
  });

  it('SHOW ERRORS et SPOOL', () => {
    expect(parseSqlPlus('SHOW ERRORS')).toEqual({ kind: 'showErrors' });
    expect(parseSqlPlus('sho err package body hr.emp_pkg')).toEqual({
      kind: 'showErrors',
      object: { type: 'PACKAGE BODY', owner: 'HR', name: 'EMP_PKG' },
    });
    expect(parseSqlPlus('SHOW ERRORS PROCEDURE "MaProc"')).toEqual({
      kind: 'showErrors',
      object: { type: 'PROCEDURE', name: 'MaProc' },
    });
    expect(parseSqlPlus('SPOOL out.log')).toEqual({
      kind: 'spool',
      action: 'start',
      path: 'out.log',
      append: false,
    });
    expect(parseSqlPlus('SPOOL "C:\\logs\\deploiement" APPEND')).toEqual({
      kind: 'spool',
      action: 'start',
      path: 'C:\\logs\\deploiement',
      append: true,
    });
    expect(parseSqlPlus('SPOOL OFF')).toEqual({ kind: 'spool', action: 'off' });
    expect(parseSqlPlus('spool')).toEqual({ kind: 'spool', action: 'status' });
  });

  it('objet créé (SHOW ERRORS sans objet)', () => {
    expect(
      compiledObject('CREATE OR REPLACE PROCEDURE hr.p(a NUMBER) IS BEGIN NULL; END;'),
    ).toEqual({ type: 'PROCEDURE', owner: 'HR', name: 'P' });
    expect(compiledObject('create or replace editionable package body "Pkg" as end;')).toEqual({
      type: 'PACKAGE BODY',
      name: 'Pkg',
    });
    expect(compiledObject('CREATE OR REPLACE FORCE VIEW v_emp AS SELECT 1 FROM dual')).toEqual({
      type: 'VIEW',
      name: 'V_EMP',
    });
    expect(compiledObject('CREATE TABLE t (id NUMBER)')).toBeNull();
  });

  it('COLUMN et SET (sortie texte)', () => {
    expect(
      parseSqlPlus("COLUMN last_name HEADING 'Nom|complet' FORMAT A20 NULL '-' TRUNCATED"),
    ).toEqual({
      kind: 'column',
      name: 'last_name',
      format: { heading: 'Nom|complet', format: 'A20', null: '-', truncated: true },
    });
    expect(parseSqlPlus('col salary for 999,990.00 noprint')).toEqual({
      kind: 'column',
      name: 'salary',
      format: { format: '999,990.00', noprint: true },
    });
    expect(parseSqlPlus('COLUMN today NEW_VALUE jour')).toEqual({
      kind: 'column',
      name: 'today',
      format: { newValue: 'jour' },
    });
    expect(parseSqlPlus('COLUMN today CLEAR')).toEqual({
      kind: 'column',
      name: 'today',
      format: {},
      clear: true,
    });
    expect(parseSqlPlus('COLUMN x OFF')).toEqual({
      kind: 'column',
      name: 'x',
      format: { off: true },
    });
    expect(parseSqlPlus('COLUMN x')).toEqual({ kind: 'column', name: 'x' });
    expect(parseSqlPlus('COLUMN')).toEqual({ kind: 'column' });
    expect(parseSqlPlus('CLEAR COLUMNS')).toEqual({ kind: 'clearColumns' });
    expect(parseSqlPlus('cl col')).toEqual({ kind: 'clearColumns' });
    expect(
      parseSqlPlus("SET LINESIZE 200 PAGESIZE 0 FEEDBACK OFF HEADING OFF COLSEP ';' TRIMSPOOL ON"),
    ).toEqual({
      kind: 'set',
      options: { linesize: 200, pagesize: 0, feedback: false, heading: false, colsep: ';' },
      ignored: [],
    });
    const autocommit = (value: boolean) => ({
      kind: 'set',
      options: { autocommit: value },
      ignored: [],
    });
    expect(parseSqlPlus('SET AUTOCOMMIT ON')).toEqual(autocommit(true));
    expect(parseSqlPlus('set auto off')).toEqual(autocommit(false));
    expect(parseSqlPlus('SET AUTOCOMMIT IMMEDIATE')).toEqual(autocommit(true));
    expect(parseSqlPlus('SET AUTOCOMMIT 0')).toEqual(autocommit(false));
    expect(parseSqlPlus("set lin 120 null '(null)'")).toEqual({
      kind: 'set',
      options: { linesize: 120, null: '(null)' },
      ignored: [],
    });
  });

  it('commandes ignorées, signalées ou non', () => {
    expect(parseSqlPlus('SET AUTOTRACE ON')).toEqual({
      kind: 'set',
      options: {},
      ignored: ['AUTOTRACE'],
    });
    expect(parseSqlPlus('set serveroutput on size unlimited format wrapped')).toEqual({
      kind: 'set',
      options: {},
      ignored: [],
    });
    expect(parseSqlPlus('CLEAR BREAKS')).toEqual({ kind: 'ignored', report: false });
    expect(parseSqlPlus('SHOW RELEASE')).toEqual({ kind: 'ignored', report: true });
    expect(parseSqlPlus('REM commentaire')).toEqual({ kind: 'ignored', report: false });
  });

  it('laisse le SQL', () => {
    expect(parseSqlPlus('SELECT 1 FROM dual')).toBeNull();
    expect(parseSqlPlus('SET TRANSACTION READ ONLY')).toBeNull();
    expect(parseSqlPlus('CREATE OR REPLACE PROCEDURE p IS BEGIN NULL; END;')).toBeNull();
  });

  it('script de compilation découpé comme SQL*Plus', () => {
    const script = `SET DEFINE OFF
PROMPT Procédure
CREATE OR REPLACE PROCEDURE p IS
BEGIN
  NULL;
END;
/
SHOW ERRORS
EXIT
`;
    const kinds = splitStatements(script, 'plsql').map((s) => parseSqlPlus(s.text)?.kind ?? 'sql');
    expect(kinds).toEqual(['set', 'prompt', 'sql', 'showErrors', 'exit']);
  });
});

describe('resolveScript', () => {
  it('chemins absolus, relatifs et extension', () => {
    expect(resolveScript('C:\\scripts\\a.sql', null)).toBe('C:\\scripts\\a.sql');
    expect(resolveScript('/opt/scripts/a', null)).toBe('/opt/scripts/a.sql');
    expect(resolveScript('a.sql', null)).toBeNull();
    expect(resolveScript('procs/a.pls', 'C:\\scripts')).toBe('C:\\scripts\\procs/a.pls');
    expect(resolveScript('./a', '/home/moi/sql/')).toBe('/home/moi/sql/a.sql');
    expect(resolveScript('v1.2/a', '/sql')).toBe('/sql/v1.2/a.sql');
  });

  it('dossier d’un chemin', () => {
    expect(directoryOf('C:\\scripts\\a.sql')).toBe('C:\\scripts');
    expect(directoryOf('/home/moi/a.sql')).toBe('/home/moi');
    expect(directoryOf('/a.sql')).toBe('/');
    expect(directoryOf('a.sql')).toBeNull();
  });
});
