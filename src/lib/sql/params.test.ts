import { describe, expect, it } from 'vitest';
import {
  applyParams,
  findParams,
  matchLogValues,
  paramLiteral,
  paramNames,
  parseLogValues,
} from './params';
import { PROVIDER_DIALECTS } from './dialect';
import { callStatements, type Argument } from '../ddl/routine';
import type { DbObject, Provider } from '../types';

const names = (sql: string, dialect: Parameters<typeof findParams>[1], exclude?: Set<string>) =>
  findParams(sql, dialect, exclude).map((p) => p.name);

describe('requêtes paramétrées', () => {
  it('marques des paramètres selon la base, hors chaînes et commentaires', () => {
    expect(names("SELECT * FROM t WHERE id = :id AND nom = ':faux' -- :non", 'plsql')).toEqual([
      ':id',
    ]);
    expect(names('SELECT * FROM t WHERE a = :1 AND b = :2 AND c = :1', 'plsql')).toEqual([
      ':1',
      ':2',
      ':1',
    ]);
    expect(names('SELECT x::int, $1, $2 FROM t WHERE y = $$a $1$$', 'postgres')).toEqual([
      '$1',
      '$2',
    ]);
    expect(names("SELECT * FROM t WHERE data ? 'clé' AND id = ?", 'postgres')).toEqual(['?1']);
    expect(names('SELECT * FROM t WHERE a = ? AND b = ?', 'mysql')).toEqual(['?1', '?2']);
    expect(names('SELECT @@ROWCOUNT, @p0, [@nom] FROM t', 'tsql')).toEqual(['@p0']);
    expect(names('DECLARE @x int = 1; SELECT @x, @p1', 'tsql')).toEqual(['@p1']);
    expect(names('SET @x = 1; SELECT @x', 'mysql')).toEqual([]);
  });

  it('SQL Server : les arguments nommés d’un EXEC ne sont pas des paramètres', () => {
    expect(
      names(
        "EXEC dbo.CheckClientData @GUID = '71B616B8-8EF7-49C9-8581-AE1FF0594D77', @ApplicationName = 'Clarivate', @IsOffline = 0;",
        'tsql',
      ),
    ).toEqual([]);
    // Valeur d'un argument : un vrai paramètre (ou une variable non déclarée).
    expect(names('EXECUTE dbo.proc @id = @p0, @nom=@p1', 'tsql')).toEqual(['@p0', '@p1']);
    // Journal d'Entity Framework : marques dans la chaîne, arguments nommés ensuite.
    expect(
      names("exec sp_executesql N'SELECT * FROM t WHERE id = @p0',N'@p0 int',@p0=5", 'tsql'),
    ).toEqual([]);
    // Hors EXEC, `@p = …` reste un paramètre (comparaison).
    expect(names('SELECT * FROM t WHERE @p0 = id', 'tsql')).toEqual(['@p0']);
    expect(names("SELECT 'exec'; SELECT * FROM t WHERE @p0 = id", 'tsql')).toEqual(['@p0']);
    // Commentaires avant l'EXEC : sautés ; commentaire non terminé : pas un EXEC.
    expect(names('-- appel\n/* a */ /* b */ EXEC p @id = 1', 'tsql')).toEqual([]);
    expect(names('/* jamais fermé EXEC p @id = 1', 'tsql')).toEqual([]);
    const started = performance.now();
    names(`${'/*'.repeat(3000)} @x = 1`, 'tsql');
    expect(performance.now() - started).toBeLessThan(200);
  });

  it('notations proches des marques, selon la base : rien de détecté', () => {
    expect(names('SELECT f(a := 1, b => 2), x::int, arr[:3], arr[1:2] FROM t', 'postgres')).toEqual(
      [],
    );
    // DuckDB (dialecte PostgreSQL) : clés d'un struct, collées ou non.
    expect(names("SELECT {'a':1, 'b': 2} AS s, MAP {'k':'v'}", 'postgres')).toEqual([]);
    expect(names("SET @a := 1; CALL p(@out); SELECT JSON_EXTRACT(j, '$.a')", 'mysql')).toEqual([]);
    expect(names('BEGIN p(p_id => 1); END;', 'plsql')).toEqual([]);
    expect(names('SELECT Id FROM Account WHERE CreatedDate = LAST_N_DAYS:30', 'soql')).toEqual([]);
    expect(names('SELECT @@VERSION; GRANT SELECT ON SCHEMA::dbo TO u', 'tsql')).toEqual([]);
    // Une vraie marque reste trouvée à côté.
    expect(names('SELECT arr[:3] FROM t WHERE id = :id', 'postgres')).toEqual([':id']);
  });

  it('exclus : variables déclarées, :NEW / :OLD, CREATE, affectation PL/SQL', () => {
    expect(names('BEGIN :total := :id * 2; END;', 'plsql', new Set(['TOTAL']))).toEqual([':id']);
    expect(names('UPDATE t SET a = :new.a WHERE id = :id', 'plsql')).toEqual([':id']);
    expect(names('CREATE TRIGGER x BEFORE INSERT ON t BEGIN :a := 1; END;', 'plsql')).toEqual([]);
  });

  it('valeurs écrites selon leur nature et la base', () => {
    expect(paramLiteral('postgres', { type: 'text', value: "l'été" })).toBe("'l''été'");
    expect(paramLiteral('sql-server', { type: 'text', value: 'é' })).toBe("N'é'");
    expect(paramLiteral('salesforce', { type: 'text', value: "l'été \\ x" })).toBe(
      "'l\\'été \\\\ x'",
    );
    expect(paramLiteral('salesforce', { type: 'date', value: '2026-10-28' })).toBe('2026-10-28');
    expect(paramLiteral('salesforce', { type: 'date', value: '2026-10-28 14:05:00' })).toBe(
      '2026-10-28T14:05:00Z',
    );
    expect(paramLiteral('postgres', { type: 'number', value: ' 42 ' })).toBe('42');
    expect(paramLiteral('postgres', { type: 'null', value: 'x' })).toBe('NULL');
    expect(paramLiteral('postgres', { type: 'raw', value: 'now()' })).toBe('now()');
    expect(paramLiteral('oracle', { type: 'date', value: '2026-10-28' })).toBe("DATE '2026-10-28'");
    expect(paramLiteral('oracle', { type: 'date', value: '2026-10-28T14:05:00' })).toBe(
      "TIMESTAMP '2026-10-28 14:05:00'",
    );
  });

  it('instruction avec ses valeurs', () => {
    const sql = 'SELECT * FROM t WHERE id = :id AND nom = :nom OR id = :id';
    const found = findParams(sql, 'plsql');
    expect(paramNames(found)).toEqual([':id', ':nom']);
    expect(
      applyParams(
        sql,
        found,
        { ':id': { type: 'number', value: '5' }, ':nom': { type: 'text', value: 'Ana' } },
        'oracle',
      ),
    ).toBe("SELECT * FROM t WHERE id = 5 AND nom = 'Ana' OR id = 5");
  });

  it('valeurs relevées dans les journaux', () => {
    expect(
      parseLogValues(
        "Executed DbCommand (3ms) [Parameters=[@p0='5', @p1='l''été' (Size = 4000), @p2=NULL, @__d_0='2026-10-28T00:00:00.0000000' (DbType = DateTime)], CommandType='Text']",
      ),
    ).toEqual({
      '@p0': { type: 'number', value: '5' },
      '@p1': { type: 'text', value: "l'été" },
      '@p2': { type: 'null', value: 'NULL' },
      '@__d_0': { type: 'date', value: '2026-10-28T00:00:00.0000000' },
    });
    expect(parseLogValues("-- @p0: '12' (Type = Int32, IsNullable = false)")).toEqual({
      '@p0': { type: 'number', value: '12' },
    });
    expect(
      parseLogValues(
        'binding parameter [1] as [VARCHAR] - [Dupont]\nbinding parameter [2] as [BIGINT] - [7]',
      ),
    ).toEqual({ '?1': { type: 'text', value: 'Dupont' }, '?2': { type: 'number', value: '7' } });
    expect(parseLogValues("DETAIL:  parameters: $1 = '5', $2 = NULL")).toEqual({
      $1: { type: 'number', value: '5' },
      $2: { type: 'null', value: 'NULL' },
    });
    expect(parseLogValues('id = 0042\nnom: Ana')).toEqual({
      id: { type: 'text', value: '0042' },
      nom: { type: 'text', value: 'Ana' },
    });
  });

  it('valeurs rapprochées : même nom, sans la marque, ou même rang', () => {
    const parsed = parseLogValues(
      "[Parameters=[@id='9']]\nbinding parameter [1] as [BIGINT] - [3]",
    );
    expect(matchLogValues([':x', ':id'], { ...parsed })).toEqual({
      ':x': { type: 'number', value: '3' },
      ':id': { type: 'number', value: '9' },
    });
  });
});

describe('appels de « Exécuter… » : aucun paramètre détecté, quelle que soit la base', () => {
  const arg = (name: string, dataType: string, mode: Argument['parameter']['mode'], value = '') =>
    ({ parameter: { name, dataType, mode }, value, isNull: false, raw: false }) satisfies Argument;
  const procedure = { schema: 'app', name: 'check_client', kind: 'procedure' } as DbObject;
  const fn = { schema: 'app', name: 'client_total', kind: 'function' } as DbObject;
  // Valeurs piégeuses : deux-points, arobase, dollar et point d'interrogation dans du texte.
  const inputs = (prefix: string) => [
    arg(`${prefix}guid`, 'varchar', 'in', '71B616B8-8EF7-49C9-8581-AE1FF0594D77'),
    arg(`${prefix}name`, 'varchar', 'in', 'a:b @c $1 ?'),
    arg(`${prefix}offline`, 'bit', 'in', '0'),
  ];
  // Variables VARIABLE déclarées par le script (Oracle) : liées par la session.
  const declared = (statements: string[]) =>
    new Set(statements.flatMap((s) => /^VARIABLE\s+(\w+)/i.exec(s)?.[1].toUpperCase() ?? []));
  const detected = (provider: Provider, statements: string[]) =>
    statements.flatMap((s) =>
      findParams(s, PROVIDER_DIALECTS[provider], declared(statements)).map((p) => p.name),
    );

  it.each([
    ['sql-server', '@'],
    ['oracle', 'p_'],
    ['postgres', 'p_'],
    ['mysql', 'p_'],
    ['mariadb', 'p_'],
    ['duckdb', ''],
    ['sqlite', ''],
  ] as [Provider, string][])('%s', (provider, prefix) => {
    const out = arg(`${prefix}status`, provider === 'oracle' ? 'SYS_REFCURSOR' : 'int', 'out');
    const scalar = arg(`${prefix}count`, 'int', 'in-out', '3');
    for (const statements of [
      callStatements(provider, procedure, inputs(prefix)),
      callStatements(provider, procedure, [...inputs(prefix), out, scalar]),
      callStatements(provider, fn, [...inputs(prefix), arg('', 'int', 'return')]),
    ])
      expect(detected(provider, statements)).toEqual([]);
  });
});
