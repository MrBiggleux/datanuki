import { describe, expect, it } from 'vitest';
import type { Dialect } from './dialect';
import { joinStatements, splitStatements, sqlplusCommand, statementAt } from './split';

const texts = (sql: string, provider: Parameters<typeof splitStatements>[1] = 'postgres') =>
  splitStatements(sql, provider).map((s) => s.text);

describe('splitStatements', () => {
  it('sépare sur ; en ignorant chaînes, identifiants et commentaires', () => {
    expect(
      texts(`select 'a;b', "c;d" from t; -- fin; non
/* bloc ; */ update t set x = 'it''s;'
;  ;
delete from t`),
    ).toEqual([`select 'a;b', "c;d" from t`, `update t set x = 'it''s;'`, 'delete from t']);
  });

  it('SOQL : apostrophe échappée par une barre oblique inverse', () => {
    expect(
      texts("select Id from Account where Name = 'l\\'a;b'; select Id from Contact", 'soql'),
    ).toEqual(["select Id from Account where Name = 'l\\'a;b'", 'select Id from Contact']);
  });

  it('ignore les instructions vides ou faites de commentaires', () => {
    expect(texts('  ;\n-- rien\n;/* non */')).toEqual([]);
  });

  it('PostgreSQL : chaînes $tag$ (fonctions, DO)', () => {
    const sql = `create function f() returns int as $body$
begin
  return 1;
end;
$body$ language plpgsql;
do $$ begin raise notice 'x;'; end $$;
select 1`;
    const parts = texts(sql);
    expect(parts).toHaveLength(3);
    expect(parts[0]).toMatch(/^create function[\s\S]*language plpgsql$/);
    expect(parts[1]).toBe(`do $$ begin raise notice 'x;'; end $$`);
  });

  it('SQL Server : lots séparés par GO, procédures entières, crochets', () => {
    const sql = `select [a;b] from t;
select 2
GO
create procedure p as
begin
  select 1;
  select 2;
end
go
begin transaction;
update t set a = 1;
commit;`;
    const parts = texts(sql, 'tsql');
    expect(parts).toEqual([
      'select [a;b] from t',
      'select 2',
      'create procedure p as\nbegin\n  select 1;\n  select 2;\nend',
      'begin transaction',
      'update t set a = 1',
      'commit',
    ]);
  });

  it('SQL Server : un lot qui commence par DECLARE va jusqu’au GO', () => {
    const sql = `select 1;
declare @n int = 3;
select top (@n) * from t;
select @n;
go
select 2;`;
    expect(texts(sql, 'tsql')).toEqual([
      'select 1',
      'declare @n int = 3;\nselect top (@n) * from t;\nselect @n;',
      'select 2',
    ]);
    // Sans GO : jusqu'à la fin du script.
    expect(texts('declare @n int = 1;\nselect @n;', 'tsql')).toEqual([
      'declare @n int = 1;\nselect @n;',
    ]);
  });

  it("Oracle : chaînes q'…' à délimiteur quelconque (apostrophes à l’intérieur)", () => {
    // Installation d'utPLSQL : délimiteur `/` et apostrophe échappée dans l'expression.
    const body = `create or replace package body p as
  function f(a varchar2) return varchar2 is
  begin
    return regexp_replace(a, q'/(\\'|\\|)/' || chr(10), '|');
  end;
end p;
/
select q'[it's]', nq'{a}'' }', Q'<x>' from dual;`;
    const parts = texts(body, 'plsql');
    expect(parts).toHaveLength(2);
    expect(parts[0].endsWith('end p;')).toBe(true);
    expect(parts[1]).toBe("select q'[it's]', nq'{a}'' }', Q'<x>' from dual");
  });

  it('Oracle : commandes SQL*Plus sur leur ligne, avant un CREATE PROCEDURE', () => {
    const create = `CREATE OR REPLACE PROCEDURE IHUB_RemoveOnboardingQueue (
  pnOnboardingStepKey IN INTEGER)
IS
  RELEASE_AA_BB_CCCC CONSTANT BOOLEAN := FALSE;
BEGIN
  UPDATE IH_Queue SET Failures = 0 WHERE OnboardingStepKey = pnOnboardingStepKey;
END;`;
    const sql = `PROMPT CPAmemotech-IHub-Procedure-IHUB_RemoveOnboardingQueue.sql
PROMPT Release AA.BB.CCCC

PROMPT PROCEDURE IHUB_RemoveOnboardingQueue
${create}
/
SET DEFINE OFF
  exec hr.p(1);
SHOW ERRORS
SET TRANSACTION READ ONLY;
select 'prompt' from dual;`;
    expect(texts(sql, 'plsql')).toEqual([
      'PROMPT CPAmemotech-IHub-Procedure-IHUB_RemoveOnboardingQueue.sql',
      'PROMPT Release AA.BB.CCCC',
      'PROMPT PROCEDURE IHUB_RemoveOnboardingQueue',
      create,
      'SET DEFINE OFF',
      'exec hr.p(1);',
      'SHOW ERRORS',
      'SET TRANSACTION READ ONLY',
      "select 'prompt' from dual",
    ]);
    // Ailleurs qu'en tête d'instruction, PROMPT n'est qu'un mot.
    expect(texts('SELECT a\nprompt\nFROM t;', 'plsql')).toEqual(['SELECT a\nprompt\nFROM t']);
    expect(sqlplusCommand('@install.sql')).toBe('@');
    // HOST abrégé (scripts d'installation d'utPLSQL : fichier temporaire effacé).
    expect(sqlplusCommand('$ del params.sql.tmp')).toBe('host');
    expect(sqlplusCommand('! rm params.sql.tmp')).toBe('host');
    expect(sqlplusCommand('SELECT 1')).toBeNull();
  });

  it('Oracle : blocs PL/SQL jusqu’à la ligne /', () => {
    const sql = `select * from dual;
create or replace package body pkg as
  procedure p is begin null; end;
end pkg;
/
begin
  dbms_output.put_line('a;b');
end;
/
select 1 from dual`;
    expect(texts(sql, 'plsql')).toEqual([
      'select * from dual',
      'create or replace package body pkg as\n  procedure p is begin null; end;\nend pkg;',
      "begin\n  dbms_output.put_line('a;b');\nend;",
      'select 1 from dual',
    ]);
  });

  it('SQLite : déclencheur jusqu’au END;', () => {
    const sql = `create trigger trg after insert on t begin
  update u set n = n + 1;
  delete from v;
end;
select 1;`;
    expect(texts(sql, 'sqlite')).toEqual([
      'create trigger trg after insert on t begin\n  update u set n = n + 1;\n  delete from v;\nend',
      'select 1',
    ]);
  });

  it('MySQL : DELIMITER, blocs BEGIN … END, commentaires # et échappements', () => {
    const withDelimiter = `DELIMITER //
CREATE PROCEDURE p()
BEGIN
  SELECT 1; SELECT 2;
END //
DELIMITER ;
CALL p();`;
    expect(texts(withDelimiter, 'mysql')).toEqual([
      'CREATE PROCEDURE p()\nBEGIN\n  SELECT 1; SELECT 2;\nEND',
      'CALL p()',
    ]);
    const routine = `# commentaire ; ignoré
CREATE DEFINER=\`root\`@\`%\` FUNCTION f(x INT) RETURNS INT
BEGIN
  IF x > 0 THEN RETURN CASE WHEN x > 9 THEN 2 ELSE 1 END; END IF;
  CASE x WHEN 0 THEN RETURN 0; ELSE RETURN -1; END CASE;
END;
SELECT 'l\\'a;b', f(3);
CREATE TABLE event (id INT);`;
    expect(texts(routine, 'mysql')).toEqual([
      routine.slice(routine.indexOf('CREATE'), routine.indexOf('END;\nSELECT') + 3),
      "SELECT 'l\\'a;b', f(3)",
      'CREATE TABLE event (id INT)',
    ]);
  });

  it('sans « ; » : ligne vide ou nouvelle instruction en tête de ligne', () => {
    // Cas réel : deux SELECT séparés d'une ligne vide, sans point-virgule.
    const sql = `SELECT * FROM TableUserIdentity

SELECT u.USERIDENTITYKEY,
                u.LOGINIG
FROM TableUserIdentity u
WHERE u.LOGINID = 'administrator'`;
    for (const dialect of ['tsql', 'plsql', 'postgres', 'mysql', 'sql'] as const)
      expect(texts(sql, dialect)).toEqual([
        'SELECT * FROM TableUserIdentity',
        sql.slice(sql.indexOf('SELECT u.')),
      ]);
    // Sans ligne vide : une ligne qui commence par SELECT.
    expect(texts('SELECT 1 FROM a\nSELECT 2 FROM b\nUPDATE t SET x = 1', 'tsql')).toEqual([
      'SELECT 1 FROM a',
      'SELECT 2 FROM b',
      'UPDATE t SET x = 1',
    ]);
  });

  it('sans « ; » : jamais au milieu d’une instruction', () => {
    const whole = (sql: string, dialect: Dialect = 'tsql') =>
      expect(texts(sql, dialect)).toEqual([sql]);
    // Ligne vide après une virgule, un mot qui appelle une suite, ou avant FROM, WHERE, UNION…
    whole('SELECT a,\n\n  b\nFROM t');
    whole('SELECT a\n\nFROM t\n\nWHERE x = 1\n\nORDER BY a');
    whole('SELECT a FROM t WHERE x = 1 AND\n\ny = 2');
    whole('SELECT a FROM t\n\nUNION ALL\n\nSELECT b FROM u');
    whole('SELECT a FROM t\nUNION\nSELECT b FROM u');
    // Requête dans l'instruction : INSERT … SELECT, CREATE … AS SELECT, CTE, sous-requête.
    whole('INSERT INTO t (a)\nSELECT a FROM u');
    whole('INSERT INTO t\nSELECT a FROM u');
    whole('CREATE VIEW v AS\nSELECT a FROM t');
    whole('CREATE TABLE x AS\n\nSELECT a FROM t', 'plsql');
    whole('WITH c AS (\n  SELECT 1 AS a\n)\nSELECT a FROM c');
    whole('SELECT a FROM t WHERE a IN (\n\nSELECT b FROM u\n\n)');
    // Flux de contrôle et droits : la ligne suivante leur appartient.
    whole('IF @x = 1\nSELECT 1');
    whole('GRANT\nSELECT ON t TO u');
    // Blocs : leurs propres règles (GO, /, END).
    whole('CREATE PROCEDURE p AS\nSELECT 1\n\nSELECT 2');
    expect(texts('BEGIN\n  NULL;\n\n  NULL;\nEND;\n/\nSELECT 1 FROM dual', 'plsql')).toEqual([
      'BEGIN\n  NULL;\n\n  NULL;\nEND;',
      'SELECT 1 FROM dual',
    ]);
  });

  it('ligne vide sans effet si le réglage le demande (habitude de Toad)', () => {
    const off = (sql: string, dialect: Dialect = 'plsql') =>
      splitStatements(sql, dialect, { blankLines: false }).map((s) => s.text);
    // Une ligne vide au milieu d'une requête : elle ne coupe plus.
    const commented = 'SELECT a, b\nFROM t\n\n-- filtre\nWHERE x = 1';
    expect(off(commented)).toEqual([commented]);
    expect(off('UPDATE t SET a = 1\n\n\nWHERE id = 2;\nSELECT 1 FROM dual')).toEqual([
      'UPDATE t SET a = 1\n\n\nWHERE id = 2',
      'SELECT 1 FROM dual',
    ]);
    // Une nouvelle instruction en tête de ligne termine toujours la précédente.
    expect(off('SELECT 1 FROM a\n\nSELECT 2 FROM b', 'tsql')).toEqual([
      'SELECT 1 FROM a',
      'SELECT 2 FROM b',
    ]);
    // Avec la règle (par défaut) : la ligne vide coupe.
    expect(texts(commented, 'plsql')).toEqual(['SELECT a, b\nFROM t', 'WHERE x = 1']);
  });

  it('positions des instructions', () => {
    const sql = 'select 1;\n\n  select 2 ;';
    const [a, b] = splitStatements(sql, 'postgres');
    expect(sql.slice(a.from, a.to)).toBe('select 1');
    expect(sql.slice(b.from, b.to)).toBe('select 2');
    expect(b.from).toBe(13);
  });
});

describe('statementAt', () => {
  const sql = 'select 1;\nselect 2;\n\n\nselect 3';
  const statements = splitStatements(sql, 'postgres');

  it('instruction sous le curseur, ou juste avant sur la même ligne', () => {
    expect(statementAt(statements, sql, 3)?.text).toBe('select 1');
    // Curseur après le ; de la première ligne.
    expect(statementAt(statements, sql, 9)?.text).toBe('select 1');
    expect(statementAt(statements, sql, 12)?.text).toBe('select 2');
  });

  it('ligne vide : instruction collée au-dessus, sinon la suivante', () => {
    expect(statementAt(statements, sql, 20)?.text).toBe('select 2');
    expect(statementAt(statements, sql, 21)?.text).toBe('select 3');
  });
});

describe('joinStatements', () => {
  it('termine chaque instruction une seule fois, bloc PL/SQL suivi de /', () => {
    const block = 'BEGIN\n  hr.p(1);\nEND;';
    const script = joinStatements(['SELECT 1 FROM dual', block], 'plsql');
    expect(script).toBe(`SELECT 1 FROM dual;\n\n${block}\n/`);
    expect(splitStatements(script, 'plsql').map((s) => s.text)).toEqual([
      'SELECT 1 FROM dual',
      block,
    ]);
  });

  it('SQL Server : lot qui déclare des variables suivi de GO, ré-exécuté d’un seul tenant', () => {
    const batch = 'DECLARE @x int;\nEXEC p @x = @x OUTPUT;\nSELECT @x AS x;';
    const script = joinStatements([batch, 'SELECT 1'], 'tsql');
    expect(script).toBe(`${batch}\nGO\n\nSELECT 1;`);
    expect(texts(script, 'tsql')).toEqual([batch, 'SELECT 1']);
  });
});
