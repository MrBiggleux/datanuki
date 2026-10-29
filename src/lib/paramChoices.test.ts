import { describe, expect, it } from 'vitest';
import {
  choicesStatement,
  columnTables,
  foreignKeySource,
  keyType,
  labelColumn,
  paramColumn,
  primaryKeySource,
} from './paramChoices';
import { findParams } from './sql/params';
import type { ColumnInfo, Relation } from './types';

const at = (sql: string, name: string) => {
  const p = findParams(sql, 'plsql').find((x) => x.name === name);
  if (!p) throw new Error(name);
  return paramColumn(sql, p);
};

const col = (name: string, dataType: string, primaryKey = false): ColumnInfo => ({
  name,
  dataType,
  nullable: true,
  primaryKey,
});

describe('colonne comparée au paramètre', () => {
  it('avant ou après le paramètre, qualifiée ou non', () => {
    expect(
      at('SELECT * FROM SqlScriptContent WHERE SqlScriptKey = :sqlScriptKey', ':sqlScriptKey'),
    ).toEqual({
      path: [],
      column: 'SqlScriptKey',
    });
    expect(at('SELECT * FROM t c WHERE c."Key" <> :k', ':k')).toEqual({
      path: ['c'],
      column: 'Key',
    });
    expect(at('SELECT * FROM t WHERE app.t.id IN (1, :id)', ':id')).toEqual({
      path: ['app', 't'],
      column: 'id',
    });
    expect(at('SELECT * FROM t WHERE :id = t.id', ':id')).toEqual({ path: ['t'], column: 'id' });
  });

  it('pas de colonne : expression, mot-clé, autre opérateur', () => {
    expect(at('SELECT * FROM t WHERE a > :v', ':v')).toBeNull();
    expect(at('SELECT :v FROM dual', ':v')).toBeNull();
    expect(at('SELECT * FROM t WHERE x = 1 AND :v IS NULL', ':v')).toBeNull();
    expect(at('SELECT * FROM t WHERE a = f(:v)', ':v')).toBeNull();
  });
});

describe('table de la colonne', () => {
  const sql =
    'SELECT * FROM SqlScriptContent c JOIN app.SqlScript s ON s.SqlScriptKey = c.SqlScriptKey';
  it('par alias, par nom, ou toutes', () => {
    expect(columnTables(sql, { path: ['s'], column: 'x' }, 'APP')).toEqual([
      { schema: 'app', table: 'SqlScript' },
    ]);
    expect(columnTables(sql, { path: ['SqlScriptContent'], column: 'x' }, 'APP')).toEqual([
      { schema: 'APP', table: 'SqlScriptContent' },
    ]);
    expect(columnTables(sql, { path: [], column: 'x' }, 'APP')).toHaveLength(2);
    expect(columnTables(sql, { path: ['hr', 'emp'], column: 'x' }, 'APP')).toEqual([
      { schema: 'hr', table: 'emp' },
    ]);
  });
});

describe('origine des choix', () => {
  const relations: Relation[] = [
    {
      name: 'fk_content_script',
      schema: 'APP',
      table: 'SQLSCRIPTCONTENT',
      columns: ['SQLSCRIPTKEY'],
      refSchema: 'APP',
      refTable: 'SQLSCRIPT',
      refColumns: ['SQLSCRIPTKEY'],
    },
    {
      name: 'fk_composite',
      schema: 'APP',
      table: 'LINES',
      columns: ['A', 'B'],
      refSchema: 'APP',
      refTable: 'HEADS',
      refColumns: ['A', 'B'],
    },
  ];

  it('clé étrangère d’une colonne, casse ignorée ; composée : non', () => {
    expect(
      foreignKeySource([{ schema: 'app', table: 'SqlScriptContent' }], 'SqlScriptKey', relations),
    ).toEqual({ schema: 'APP', table: 'SQLSCRIPT', key: 'SQLSCRIPTKEY', via: 'fk' });
    expect(foreignKeySource([{ schema: 'APP', table: 'LINES' }], 'A', relations)).toBeNull();
  });

  it('clé primaire de la table elle-même', () => {
    const table = { schema: 'APP', table: 'SQLSCRIPT' };
    const columns = [col('SQLSCRIPTKEY', 'NUMBER', true), col('SCRIPTNAME', 'VARCHAR2')];
    expect(primaryKeySource(table, 'sqlscriptkey', columns)).toEqual({
      ...table,
      key: 'SQLSCRIPTKEY',
      via: 'pk',
    });
    expect(primaryKeySource(table, 'SCRIPTNAME', columns)).toBeNull();
  });
});

describe('colonne lisible et nature de la clé', () => {
  it('nom parlant, sinon premier texte', () => {
    expect(
      labelColumn(
        [
          col('SqlScriptKey', 'int', true),
          col('CreatedBy', 'nvarchar'),
          col('ScriptName', 'nvarchar'),
        ],
        'SqlScriptKey',
      ),
    ).toBe('ScriptName');
    expect(labelColumn([col('ID', 'NUMBER'), col('STATUS_CODE', 'VARCHAR2')], 'ID')).toBe(
      'STATUS_CODE',
    );
    expect(
      labelColumn([col('id', 'integer'), col('body', 'clob'), col('ref', 'varchar')], 'id'),
    ).toBe('ref');
    expect(labelColumn([col('id', 'integer'), col('n', 'integer')], 'id')).toBeNull();
    expect(keyType([col('ID', 'NUMBER(10)')], 'id')).toBe('number');
    expect(keyType([col('code', 'varchar(3)')], 'code')).toBe('text');
  });
});

describe('requête de la liste', () => {
  const source = { schema: 'APP', table: 'SQLSCRIPT', key: 'SQLSCRIPTKEY', via: 'fk' as const };
  it('par base, recherche dans le libellé et la clé', () => {
    expect(choicesStatement('oracle', source, 'SCRIPTNAME', '', 200)).toBe(
      'SELECT SQLSCRIPTKEY, SCRIPTNAME\nFROM APP.SQLSCRIPT\nORDER BY SCRIPTNAME\nFETCH FIRST 200 ROWS ONLY',
    );
    expect(choicesStatement('sql-server', source, 'ScriptName', "l'1", 50)).toBe(
      "SELECT TOP 50 SQLSCRIPTKEY, ScriptName\nFROM APP.SQLSCRIPT\nWHERE UPPER(ScriptName) LIKE '%L''1%' OR UPPER(CAST(SQLSCRIPTKEY AS NVARCHAR(100))) LIKE '%L''1%'\nORDER BY ScriptName",
    );
    expect(
      choicesStatement(
        'postgres',
        { ...source, schema: 'public', table: 'orders', key: 'id' },
        null,
        '',
        10,
      ),
    ).toBe('SELECT id\nFROM public.orders\nORDER BY id\nLIMIT 10');
  });
});
