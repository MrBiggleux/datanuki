import { describe, expect, it } from 'vitest';
import type { DbObject, RoutineParameter } from '../types';
import { dropForeignKey, dropTables } from './drop';
import { callStatements, literal, type Argument } from './routine';
import {
  alterTable,
  createStatements,
  createTable,
  draftDesign,
  invalidColumns,
  invalidConstraints,
  onUpdateFor,
  suggestedName,
  unwrapExpression,
  withAutoNames,
  type ColumnDraft,
  type TableDraft,
} from './table';
import { viewQuery, viewStatements } from './view';
import { commentStatement, sqlString } from './comment';
import { joinStatements, splitStatements } from '../sql/split';

const column = (name: string, type: string, extra: Partial<ColumnDraft> = {}): ColumnDraft => ({
  key: name,
  name,
  type,
  nullable: true,
  defaultValue: '',
  primaryKey: false,
  ...extra,
});

const existing = (columns: ColumnDraft[]): ColumnDraft[] =>
  columns.map((c) => ({ ...c, original: c.name }));

describe('createTable', () => {
  it('colonnes, valeurs par défaut, NOT NULL et clé primaire', () => {
    const draft: TableDraft = {
      schema: 'public',
      name: 'Clients',
      columns: [
        column('id', 'serial', { nullable: false, primaryKey: true }),
        column('nom', 'text', { nullable: false }),
        column('créé le', 'timestamptz', { defaultValue: 'now()' }),
      ],
    };
    expect(createTable('postgres', draft)).toBe(
      'CREATE TABLE public."Clients" (\n    id serial NOT NULL,\n    nom text NOT NULL,\n' +
        '    "créé le" timestamptz DEFAULT now(),\n    PRIMARY KEY (id)\n)',
    );
    expect(createTable('sql-server', { ...draft, schema: 'dbo' })).toContain(
      'CREATE TABLE dbo.Clients (',
    );
    expect(createTable('mysql', { ...draft, schema: 'boutique' })).toContain(
      '`créé le` timestamptz',
    );
  });

  it('colonnes incomplètes ou en double', () => {
    const draft: TableDraft = {
      schema: 's',
      name: 't',
      columns: [column('a', 'int'), { ...column('A', 'int'), key: 'A2' }, column('b', '')],
    };
    expect([...invalidColumns(draft)].sort()).toEqual(['A2', 'a', 'b']);
  });
});

describe('index, clés étrangères et CHECK', () => {
  const draft: TableDraft = {
    schema: 'public',
    name: 'lignes',
    columns: [
      column('id', 'integer', { nullable: false, primaryKey: true }),
      column('commande_id', 'integer'),
      column('qte', 'integer'),
      column('Code', 'text'),
    ],
    indexes: [
      { key: 'i1', name: 'ix_lignes_qte', columns: ['qte DESC', 'Code'], unique: false },
      { key: 'i2', name: 'ix_lignes_code', columns: ['lower(code)'], unique: true },
    ],
    foreignKeys: [
      {
        key: 'f1',
        name: 'fk_lignes_commandes',
        columns: ['commande_id'],
        refSchema: 'public',
        refTable: 'commandes',
        refColumns: ['id'],
        onDelete: 'cascade',
        onUpdate: 'no-action',
      },
    ],
    checks: [{ key: 'c1', name: 'ck_lignes_qte', expression: 'qte > 0' }],
  };

  it('CREATE TABLE avec ses contraintes, puis les index', () => {
    expect(createStatements('postgres', draft)).toEqual([
      'CREATE TABLE public.lignes (\n    id integer NOT NULL,\n    commande_id integer,\n' +
        '    qte integer,\n    "Code" text,\n    PRIMARY KEY (id),\n' +
        '    CONSTRAINT fk_lignes_commandes FOREIGN KEY (commande_id) REFERENCES public.commandes (id) ON DELETE CASCADE,\n' +
        '    CONSTRAINT ck_lignes_qte CHECK (qte > 0)\n)',
      'CREATE INDEX ix_lignes_qte ON public.lignes (qte DESC, "Code")',
      'CREATE UNIQUE INDEX ix_lignes_code ON public.lignes (lower(code))',
    ]);
    // MySQL : expression d'index entre parenthèses ; SQLite : index nommé, table seule.
    expect(createStatements('mysql', { ...draft, schema: 'b' })[2]).toBe(
      'CREATE UNIQUE INDEX ix_lignes_code ON b.lignes ((lower(code)))',
    );
    expect(createStatements('sqlite', { ...draft, schema: 'main' })[1]).toBe(
      'CREATE INDEX ix_lignes_qte ON lignes (qte DESC, Code)',
    );
    expect(createStatements('oracle', { ...draft, schema: 'HR' })[1]).toBe(
      'CREATE INDEX HR."ix_lignes_qte" ON HR."lignes" ("qte" DESC, "Code")',
    );
  });

  it('noms proposés, conditions et éléments incomplets', () => {
    expect(suggestedName('index', 'Lignes', ['qte DESC', 'Code'])).toBe('ix_lignes_qte_code');
    expect(suggestedName('foreign-key', 'lignes', 'commandes')).toBe('fk_lignes_commandes');
    expect(unwrapExpression('(([prix]>(0)))')).toBe('[prix]>(0)');
    expect(unwrapExpression('(a > 0) AND (b > 0)')).toBe('(a > 0) AND (b > 0)');
    const broken: TableDraft = {
      ...draft,
      indexes: [{ key: 'i1', name: 'ck_lignes_qte', columns: [], unique: false }],
      foreignKeys: [{ ...draft.foreignKeys![0], refColumns: [] }],
    };
    expect([...invalidConstraints(broken)].sort()).toEqual(['c1', 'f1', 'i1']);
  });

  const loaded: TableDraft = {
    ...draft,
    columns: existing(draft.columns),
    ...draftDesign({
      indexes: [
        { name: 'ix_lignes_qte', columns: ['qte DESC', 'Code'], unique: false, constraint: false },
        { name: 'uq_code', columns: ['Code'], unique: true, constraint: true },
      ],
      foreignKeys: [
        {
          ...draft.foreignKeys![0],
          name: 'fk_lignes_commandes',
        },
      ],
      checks: [{ name: 'ck_lignes_qte', expression: '(qte > 0)' }],
    }),
  };

  it('sans changement : aucune instruction, même après un renommage de colonne', () => {
    expect(alterTable('postgres', loaded, loaded).statements).toEqual([]);
    const renamed: TableDraft = {
      ...loaded,
      columns: loaded.columns.map((c) => (c.name === 'qte' ? { ...c, name: 'quantite' } : c)),
      indexes: loaded.indexes!.map((i) => ({
        ...i,
        columns: i.columns.map((c) => c.replace('qte', 'quantite')),
      })),
    };
    expect(alterTable('postgres', loaded, renamed).statements).toEqual([
      'ALTER TABLE public.lignes RENAME COLUMN qte TO quantite',
    ]);
  });

  it('PostgreSQL : suppressions d’abord, créations à la fin', () => {
    const after: TableDraft = {
      ...loaded,
      columns: loaded.columns.filter((c) => c.name !== 'Code'),
      indexes: [{ ...loaded.indexes![0], columns: ['qte'] }],
      foreignKeys: [{ ...loaded.foreignKeys![0], onDelete: 'set-null' }],
      checks: [
        { ...loaded.checks![0], expression: 'qte >= 1' },
        { key: 'n', name: 'ck_lignes_id', expression: 'id > 0' },
      ],
    };
    expect(alterTable('postgres', loaded, after).statements).toEqual([
      'ALTER TABLE public.lignes DROP CONSTRAINT fk_lignes_commandes',
      'ALTER TABLE public.lignes DROP CONSTRAINT ck_lignes_qte',
      'DROP INDEX public.ix_lignes_qte',
      'ALTER TABLE public.lignes DROP CONSTRAINT uq_code',
      'ALTER TABLE public.lignes DROP COLUMN "Code"',
      'CREATE INDEX ix_lignes_qte ON public.lignes (qte)',
      'ALTER TABLE public.lignes ADD CONSTRAINT ck_lignes_qte CHECK (qte >= 1)',
      'ALTER TABLE public.lignes ADD CONSTRAINT ck_lignes_id CHECK (id > 0)',
      'ALTER TABLE public.lignes ADD CONSTRAINT fk_lignes_commandes FOREIGN KEY (commande_id) ' +
        'REFERENCES public.commandes (id) ON DELETE SET NULL',
    ]);
  });

  it('MySQL, SQL Server, SQLite', () => {
    const after: TableDraft = { ...loaded, indexes: [], foreignKeys: [], checks: [] };
    const mysql = (provider: 'mysql' | 'mariadb') =>
      alterTable(provider, { ...loaded, schema: 'b' }, { ...after, schema: 'b' }).statements;
    expect(mysql('mysql')).toEqual([
      'ALTER TABLE b.lignes DROP FOREIGN KEY fk_lignes_commandes',
      'ALTER TABLE b.lignes DROP CHECK ck_lignes_qte',
      'DROP INDEX ix_lignes_qte ON b.lignes',
      'DROP INDEX uq_code ON b.lignes',
    ]);
    expect(mysql('mariadb')[1]).toBe('ALTER TABLE b.lignes DROP CONSTRAINT ck_lignes_qte');
    const sqlServer = alterTable(
      'sql-server',
      { ...loaded, schema: 'dbo' },
      { ...after, schema: 'dbo' },
    );
    expect(sqlServer.statements[2]).toBe('DROP INDEX ix_lignes_qte ON dbo.lignes');
    const sqlite = alterTable(
      'sqlite',
      { ...loaded, schema: 'main' },
      { ...after, schema: 'main' },
    );
    expect(sqlite.statements).toEqual(['DROP INDEX ix_lignes_qte']);
    expect(sqlite.warnings).toEqual(['table-constraints']);
  });
});

describe('alterTable', () => {
  const before: TableDraft = {
    schema: 'public',
    name: 'orders',
    columns: existing([
      column('id', 'integer', { nullable: false, primaryKey: true }),
      column('total', 'numeric(10,2)'),
      column('note', 'text'),
    ]),
  };
  const after: TableDraft = {
    ...before,
    name: 'commandes',
    columns: [
      before.columns[0],
      {
        ...before.columns[1],
        name: 'montant',
        type: 'numeric(12,2)',
        nullable: false,
        defaultValue: '0',
      },
      column('payee', 'boolean', { defaultValue: 'false' }),
    ],
  };

  it('PostgreSQL : renommages, suppression, modification, ajout', () => {
    expect(alterTable('postgres', before, after)).toEqual({
      statements: [
        'ALTER TABLE public.orders RENAME TO commandes',
        'ALTER TABLE public.commandes DROP COLUMN note',
        'ALTER TABLE public.commandes RENAME COLUMN total TO montant',
        'ALTER TABLE public.commandes ALTER COLUMN montant TYPE numeric(12,2)',
        'ALTER TABLE public.commandes ALTER COLUMN montant SET NOT NULL',
        'ALTER TABLE public.commandes ALTER COLUMN montant SET DEFAULT 0',
        'ALTER TABLE public.commandes ADD COLUMN payee boolean DEFAULT false',
      ],
      warnings: [],
    });
  });

  it('SQL Server : sp_rename et contrainte de valeur par défaut', () => {
    const { statements } = alterTable(
      'sql-server',
      { ...before, schema: 'dbo' },
      { ...after, schema: 'dbo' },
    );
    expect(statements[0]).toBe("EXEC sp_rename 'dbo.orders', 'commandes'");
    expect(statements[2]).toBe("EXEC sp_rename 'dbo.commandes.total', 'montant', 'COLUMN'");
    // Une colonne qui a une valeur par défaut ne change pas de type : retirée avant.
    expect(statements[3]).toContain('sys.default_constraints');
    expect(statements[4]).toBe(
      'ALTER TABLE dbo.commandes ALTER COLUMN montant numeric(12,2) NOT NULL',
    );
    expect(statements[5]).toBe('ALTER TABLE dbo.commandes ADD DEFAULT 0 FOR montant');
    expect(statements[6]).toBe('ALTER TABLE dbo.commandes ADD payee boolean DEFAULT false');
  });

  it('Oracle, MySQL et SQLite', () => {
    const oracle = alterTable('oracle', { ...before, schema: 'HR' }, { ...after, schema: 'HR' });
    // Noms en minuscules : entre guillemets pour Oracle (sinon mis en majuscules).
    expect(oracle.statements).toContain(
      'ALTER TABLE HR."commandes" MODIFY ("montant" numeric(12,2) DEFAULT 0 NOT NULL)',
    );
    expect(oracle.statements.at(-1)).toBe(
      'ALTER TABLE HR."commandes" ADD ("payee" boolean DEFAULT false)',
    );
    const mysql = alterTable('mysql', { ...before, schema: 'b' }, { ...after, schema: 'b' });
    expect(mysql.statements[0]).toBe('RENAME TABLE b.orders TO b.commandes');
    expect(mysql.statements).toContain(
      'ALTER TABLE b.commandes MODIFY COLUMN montant numeric(12,2) DEFAULT 0 NOT NULL',
    );
    const sqlite = alterTable(
      'sqlite',
      { ...before, schema: 'main' },
      { ...after, schema: 'main' },
    );
    expect(sqlite.warnings).toEqual(['sqlite-alter-column']);
    expect(sqlite.statements).toContain('ALTER TABLE commandes RENAME COLUMN total TO montant');
  });

  it('clé primaire : ajoutée, remplacée (MySQL) ou signalée', () => {
    const noKey: TableDraft = {
      ...before,
      columns: existing([column('id', 'int', { nullable: false })]),
    };
    const withKey = { ...noKey, columns: [{ ...noKey.columns[0], primaryKey: true }] };
    expect(alterTable('postgres', noKey, withKey).statements).toEqual([
      'ALTER TABLE public.orders ADD PRIMARY KEY (id)',
    ]);
    expect(alterTable('mysql', withKey, noKey).statements).toEqual([
      'ALTER TABLE public.orders DROP PRIMARY KEY',
    ]);
    expect(alterTable('postgres', withKey, noKey).warnings).toEqual(['primary-key']);
  });

  it('colonne de la clé primaire renommée : la clé reste la même', () => {
    const [id] = existing([column('id', 'int', { nullable: false, primaryKey: true })]);
    const table: TableDraft = {
      ...before,
      columns: [id],
      foreignKeys: [],
      indexes: [],
      checks: [],
    };
    const renamed = { ...table, columns: [{ ...id, name: 'order_id' }] };
    expect(alterTable('postgres', table, renamed)).toEqual({
      statements: ['ALTER TABLE public.orders RENAME COLUMN id TO order_id'],
      warnings: [],
    });
    expect(alterTable('mysql', table, renamed).statements.join()).not.toContain('PRIMARY KEY');
  });
});

describe('vues', () => {
  it('requête retrouvée dans la définition', () => {
    expect(viewQuery('CREATE VIEW public.v AS\n SELECT a FROM t;')).toBe('SELECT a FROM t');
    expect(
      viewQuery(
        'CREATE ALGORITHM=UNDEFINED DEFINER=`root`@`%` SQL SECURITY DEFINER VIEW `v` AS select 1 AS `a`',
      ),
    ).toBe('select 1 AS `a`');
    expect(
      viewQuery(
        'CREATE VIEW dbo.v WITH SCHEMABINDING AS WITH x AS (SELECT 1 AS n) SELECT n FROM x\nGO\n',
      ),
    ).toBe('WITH x AS (SELECT 1 AS n) SELECT n FROM x');
  });

  it('création ou remplacement selon la base', () => {
    const draft = { schema: 'dbo', name: 'v2', query: 'SELECT 1;' };
    expect(viewStatements('sql-server', draft, { schema: 'dbo', name: 'v' })).toEqual([
      'CREATE OR ALTER VIEW dbo.v2 AS\nSELECT 1',
      'DROP VIEW dbo.v',
    ]);
    expect(viewStatements('sqlite', { ...draft, schema: 'main' })).toEqual([
      'DROP VIEW IF EXISTS v2',
      'CREATE VIEW v2 AS\nSELECT 1',
    ]);
    expect(viewStatements('postgres', { ...draft, schema: 'public' })[0]).toBe(
      'CREATE OR REPLACE VIEW public.v2 AS\nSELECT 1',
    );
  });
});

describe('appel des routines', () => {
  const param = (name: string, dataType: string, mode: RoutineParameter['mode'] = 'in') => ({
    name,
    dataType,
    mode,
  });
  const arg = (
    parameter: RoutineParameter,
    value: string,
    extra: Partial<Argument> = {},
  ): Argument => ({
    parameter,
    value,
    isNull: false,
    raw: false,
    ...extra,
  });
  const routine = (
    schema: string,
    name: string,
    kind: DbObject['kind'],
    detail?: string,
  ): DbObject => ({
    schema,
    name,
    kind,
    detail,
  });

  it('littéraux', () => {
    expect(literal({ value: '42', isNull: false, raw: false })).toBe('42');
    expect(literal({ value: "l'été", isNull: false, raw: false })).toBe("'l''été'");
    expect(literal({ value: 'now()', isNull: false, raw: true })).toBe('now()');
    expect(literal({ value: 'x', isNull: true, raw: false })).toBe('NULL');
  });

  it('PostgreSQL, MySQL, SQL Server, Oracle', () => {
    expect(
      callStatements('postgres', routine('public', 'order_total', 'function'), [
        arg(param('p_order', 'integer'), '12'),
        arg(param('', 'numeric', 'return'), ''),
      ]),
    ).toEqual(['SELECT * FROM public.order_total(p_order => 12)']);
    // PostgreSQL : sans OUT pour une fonction, NULL pour une procédure ; sans nom, dans l'ordre.
    expect(
      callStatements('postgres', routine('public', 'stats', 'function'), [
        arg(param('p_min', 'integer'), '5'),
        arg(param('p_total', 'bigint', 'out'), ''),
      ]),
    ).toEqual(['SELECT * FROM public.stats(p_min => 5)']);
    expect(
      callStatements('postgres', routine('public', 'archive', 'procedure'), [
        arg(param('p_before', 'date'), '2026-01-01'),
        arg(param('p_count', 'integer', 'out'), ''),
      ]),
    ).toEqual(["CALL public.archive(p_before => '2026-01-01', p_count => NULL)"]);
    expect(
      callStatements('postgres', routine('public', 'f', 'function'), [
        arg(param('', 'integer'), '1'),
        arg(param('b', 'integer'), '2'),
      ]),
    ).toEqual(['SELECT * FROM public.f(1, 2)']);
    expect(
      callStatements('mysql', routine('b', 'stats', 'procedure'), [
        arg(param('p_min', 'int'), '5'),
        arg(param('p_total', 'int', 'out'), ''),
      ]),
    ).toEqual(['CALL b.stats(5, @p_total)', 'SELECT @p_total AS p_total']);
    expect(
      callStatements('sql-server', routine('dbo', 'usp_Report', 'procedure'), [
        arg(param('@Month', 'char(7)'), '2026-10'),
        arg(param('@Count', 'int', 'in-out'), '', { isNull: true }),
      ]),
    ).toEqual([
      "DECLARE @Count int = NULL;\nEXEC dbo.usp_Report @Month = '2026-10', @Count = @Count OUTPUT;\nSELECT @Count AS Count;",
    ]);
    expect(
      callStatements('sql-server', routine('dbo', 'fn_Lines', 'function', 'table'), [
        arg(param('@Id', 'int'), '3'),
      ]),
    ).toEqual(['SELECT * FROM dbo.fn_Lines(3)']);
    expect(
      callStatements('oracle', routine('HR', 'GET_SENIORITY', 'function'), [
        arg(param('', 'NUMBER', 'return'), ''),
        arg(param('P_HIRE_DATE', 'DATE'), "DATE '2020-01-01'", { raw: true }),
      ]),
    ).toEqual(["SELECT HR.GET_SENIORITY(P_HIRE_DATE => DATE '2020-01-01') AS result FROM dual"]);
    expect(
      callStatements('oracle', routine('HR', 'RAISE_SALARY', 'procedure'), [
        arg(param('P_EMP', 'NUMBER'), '100'),
        arg(param('P_NEW', 'NUMBER', 'out'), ''),
      ]),
    ).toEqual([
      "DECLARE\n  v_P_NEW NUMBER;\nBEGIN\n  HR.RAISE_SALARY(P_EMP => 100, P_NEW => v_P_NEW);\n  DBMS_OUTPUT.PUT_LINE('P_NEW = ' || v_P_NEW);\nEND;",
    ]);
  });

  it('Oracle : curseurs lus par PRINT (résultats en grille)', () => {
    // Procédure d'un package : SYS_REFCURSOR ou type REF CURSOR, rendus « REF CURSOR ».
    const statements = callStatements(
      'oracle',
      { schema: 'APP', name: 'LOAD_KEYWORDS', kind: 'procedure', detail: 'CASES' },
      [
        arg(param('P_USER', 'NUMBER'), '1'),
        arg(param('P_COUNT', 'NUMBER', 'out'), ''),
        arg(param('P_RESULTSET', 'REF CURSOR', 'out'), ''),
      ],
    );
    expect(statements[0]).toBe('VARIABLE P_RESULTSET REFCURSOR');
    expect(statements[1]).toContain('P_RESULTSET => :P_RESULTSET');
    expect(statements[1]).toContain('P_COUNT => v_P_COUNT');
    expect(statements[1]).not.toMatch(/REF CURSOR;|v_P_RESULTSET/);
    expect(statements[2]).toBe('PRINT P_RESULTSET');
    // Fonction qui renvoie un curseur : affectée à une variable de liaison.
    expect(
      callStatements('oracle', routine('APP', 'OPEN_ORDERS', 'function'), [
        arg(param('', 'REF CURSOR', 'return'), ''),
        arg(param('P_ID', 'NUMBER'), '7'),
      ]),
    ).toEqual([
      'VARIABLE result REFCURSOR',
      'BEGIN\n  :result := APP.OPEN_ORDERS(P_ID => 7);\nEND;',
      'PRINT result',
    ]);
  });
});

describe('noms proposés des clés étrangères', () => {
  it('uniques face aux clés existantes', () => {
    const fk = {
      columns: ['a'],
      refSchema: 's',
      refTable: 'clients',
      refColumns: ['id'],
      onDelete: 'no-action' as const,
      onUpdate: 'no-action' as const,
    };
    const draft = withAutoNames({
      schema: 's',
      name: 'commandes',
      columns: [],
      foreignKeys: [
        { ...fk, key: 'k1', name: 'fk_commandes_clients' },
        { ...fk, key: 'k2', name: '', auto: true },
      ],
    });
    expect(draft.foreignKeys!.map((k) => k.name)).toEqual([
      'fk_commandes_clients',
      'fk_commandes_clients_2',
    ]);
  });
});

describe('suppressions depuis un diagramme', () => {
  const rel = (table: string, refTable: string, name = `fk_${table}_${refTable}`) => ({
    name,
    schema: 'public',
    table,
    columns: ['client_id'],
    refSchema: 'public',
    refTable,
    refColumns: ['id'],
  });
  it('clé étrangère', () => {
    expect(dropForeignKey('postgres', rel('commandes', 'clients'))).toBe(
      'ALTER TABLE public.commandes DROP CONSTRAINT fk_commandes_clients',
    );
    expect(dropForeignKey('mysql', rel('commandes', 'clients'))).toBe(
      'ALTER TABLE public.commandes DROP FOREIGN KEY fk_commandes_clients',
    );
    expect(dropForeignKey('sql-server', rel('Order Lines', 'clients', 'FK OL'))).toBe(
      'ALTER TABLE [public].[Order Lines] DROP CONSTRAINT [FK OL]',
    );
    expect(dropForeignKey('sqlite', rel('commandes', 'clients'))).toBeNull();
  });
  it('table : clés qui la référencent supprimées d’abord', () => {
    const relations = [
      rel('commandes', 'clients'),
      rel('clients', 'pays'),
      rel('clients', 'clients', 'fk_parrain'),
    ];
    expect(dropTables('postgres', [{ schema: 'public', name: 'clients' }], relations)).toEqual([
      'ALTER TABLE public.commandes DROP CONSTRAINT fk_commandes_clients',
      'DROP TABLE public.clients',
    ]);
    expect(dropTables('sqlite', [{ schema: 'main', name: 'clients' }], relations)).toEqual([
      'DROP TABLE clients',
    ]);
    // Supprimées ensemble : la clé entre elles d'abord, puis les tables dans n'importe quel ordre.
    expect(
      dropTables(
        'sql-server',
        [
          { schema: 'public', name: 'clients' },
          { schema: 'public', name: 'commandes' },
        ],
        relations,
      ),
    ).toEqual([
      // PUBLIC est un mot réservé de SQL Server : entre crochets.
      'ALTER TABLE [public].commandes DROP CONSTRAINT fk_commandes_clients',
      'DROP TABLE [public].clients',
      'DROP TABLE [public].commandes',
    ]);
  });
});

describe('auto-incrément d’une colonne existante', () => {
  const base = (auto: boolean, extra: Partial<ColumnDraft> = {}): TableDraft => ({
    schema: 's',
    name: 't',
    columns: [
      column('id', 'integer', {
        original: 'id',
        primaryKey: true,
        nullable: false,
        autoIncrement: auto,
        ...extra,
      }),
    ],
  });
  const alter = (provider: Parameters<typeof alterTable>[0], from: TableDraft, to: TableDraft) =>
    alterTable(provider, from, to);

  it('ajouté ou retiré, selon la base', () => {
    expect(alter('postgres', base(false), base(true)).statements).toEqual([
      'ALTER TABLE s.t ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY',
    ]);
    expect(alter('postgres', base(true), base(false)).statements).toEqual([
      'ALTER TABLE s.t ALTER COLUMN id DROP IDENTITY IF EXISTS',
    ]);
    // serial : la valeur par défaut tirée de la séquence est retirée.
    const serial = { defaultValue: "nextval('t_id_seq'::regclass)" };
    expect(alter('postgres', base(true, serial), base(false, serial)).statements).toEqual([
      'ALTER TABLE s.t ALTER COLUMN id DROP DEFAULT',
    ]);
    // MySQL : MODIFY redonne la définition complète.
    expect(alter('mysql', base(false), base(true)).statements).toEqual([
      'ALTER TABLE s.t MODIFY COLUMN id integer NOT NULL AUTO_INCREMENT',
    ]);
    expect(alter('oracle', base(true), base(false)).statements).toEqual([
      'ALTER TABLE "s"."t" MODIFY ("id" DROP IDENTITY)',
    ]);
    // SQL Server, ajout sous Oracle : impossible sur une colonne existante, signalé.
    for (const provider of ['sql-server', 'oracle'] as const) {
      const result = alter(provider, base(false), base(true));
      expect(result.statements).toEqual([]);
      expect(result.warnings).toEqual(['identity-change']);
    }
  });

  it('nouvelle table : dans la définition de la colonne', () => {
    expect(
      createTable('sql-server', {
        ...base(true),
        columns: [column('id', 'int', { autoIncrement: true, nullable: false, primaryKey: true })],
      }),
    ).toContain('id int IDENTITY(1,1) NOT NULL');
  });
});

describe('commentaires', () => {
  const table = { schema: 'HR', name: 'EMPLOYEES', kind: 'table' as const };

  it('une instruction par base ; vide : commentaire retiré', () => {
    expect(commentStatement('oracle', table, undefined, "Salariés de l'entreprise", false)).toBe(
      "COMMENT ON TABLE HR.EMPLOYEES IS 'Salariés de l''entreprise'",
    );
    expect(commentStatement('oracle', table, 'SALARY', '', true)).toBe(
      "COMMENT ON COLUMN HR.EMPLOYEES.SALARY IS ''",
    );
    const pg = { schema: 'public', name: 'ventes', kind: 'view' as const };
    expect(commentStatement('postgres', pg, undefined, 'Par mois', false)).toBe(
      "COMMENT ON VIEW public.ventes IS 'Par mois'",
    );
    expect(commentStatement('duckdb', { ...pg, schema: 'main' }, 'total', '', true)).toBe(
      'COMMENT ON COLUMN ventes.total IS NULL',
    );
    expect(
      commentStatement('postgres', { ...pg, kind: 'materialized-view' }, undefined, 'x', false),
    ).toBe("COMMENT ON MATERIALIZED VIEW public.ventes IS 'x'");
  });

  it('SQL Server : propriété étendue ajoutée, modifiée ou supprimée', () => {
    const dbo = { schema: 'dbo', name: 'Orders', kind: 'table' as const };
    expect(commentStatement('sql-server', dbo, 'Total', 'Montant TTC', false)).toBe(
      "EXEC sys.sp_addextendedproperty @name = N'MS_Description', @value = N'Montant TTC', " +
        "@level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', " +
        "@level1name = N'Orders', @level2type = N'COLUMN', @level2name = N'Total'",
    );
    expect(commentStatement('sql-server', dbo, undefined, 'Commandes', true)).toMatch(
      /^EXEC sys\.sp_updateextendedproperty @name = N'MS_Description', @value = N'Commandes'/,
    );
    expect(commentStatement('sql-server', dbo, undefined, '', true)).toBe(
      "EXEC sys.sp_dropextendedproperty @name = N'MS_Description', @level0type = N'SCHEMA', " +
        "@level0name = N'dbo', @level1type = N'TABLE', @level1name = N'Orders'",
    );
    expect(commentStatement('sql-server', dbo, undefined, '', false)).toBeNull();
  });

  it('MySQL : ALTER TABLE … COMMENT ; colonnes dans leur définition ; SQLite : rien', () => {
    const shop = { schema: 'shop', name: 'orders', kind: 'table' as const };
    expect(commentStatement('mysql', shop, undefined, 'C:\\data', false)).toBe(
      "ALTER TABLE shop.orders COMMENT = 'C:\\\\data'",
    );
    expect(commentStatement('mysql', shop, 'total', 'x', false)).toBeNull();
    expect(
      commentStatement('sqlite', { ...shop, schema: 'main' }, undefined, 'x', false),
    ).toBeNull();
    expect(sqlString('sql-server', "l'été")).toBe("N'l''été'");
  });

  const draft: TableDraft = {
    schema: 'public',
    name: 'orders',
    comment: 'Commandes',
    columns: [
      column('id', 'integer', { nullable: false, primaryKey: true }),
      column('total', 'numeric(12,2)', { comment: 'Montant TTC' }),
    ],
  };

  it('nouvelle table : commentaires après la création (MySQL : dans la définition)', () => {
    expect(createStatements('postgres', draft).slice(-2)).toEqual([
      "COMMENT ON TABLE public.orders IS 'Commandes'",
      "COMMENT ON COLUMN public.orders.total IS 'Montant TTC'",
    ]);
    const mysql = createStatements('mysql', { ...draft, schema: 'shop' });
    expect(mysql).toHaveLength(1);
    expect(mysql[0]).toContain("total numeric(12,2) COMMENT 'Montant TTC'");
    expect(mysql[0]).toMatch(/\n\) COMMENT = 'Commandes'$/);
  });

  it('table existante : commentaire changé, retiré ; MySQL redit la colonne', () => {
    const before: TableDraft = { ...draft, columns: existing(draft.columns) };
    const after: TableDraft = {
      ...before,
      comment: '',
      columns: before.columns.map((c) =>
        c.name === 'total' ? { ...c, comment: 'Montant hors taxes' } : c,
      ),
    };
    expect(alterTable('postgres', before, after).statements).toEqual([
      'COMMENT ON TABLE public.orders IS NULL',
      "COMMENT ON COLUMN public.orders.total IS 'Montant hors taxes'",
    ]);
    expect(
      alterTable('sql-server', { ...before, schema: 'dbo' }, { ...after, schema: 'dbo' })
        .statements,
    ).toEqual([
      "EXEC sys.sp_dropextendedproperty @name = N'MS_Description', @level0type = N'SCHEMA', " +
        "@level0name = N'dbo', @level1type = N'TABLE', @level1name = N'orders'",
      "EXEC sys.sp_updateextendedproperty @name = N'MS_Description', @value = N'Montant hors taxes', " +
        "@level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', " +
        "@level1name = N'orders', @level2type = N'COLUMN', @level2name = N'total'",
    ]);
    expect(
      alterTable('mysql', { ...before, schema: 'shop' }, { ...after, schema: 'shop' }).statements,
    ).toEqual([
      "ALTER TABLE shop.orders MODIFY COLUMN total numeric(12,2) COMMENT 'Montant hors taxes'",
      "ALTER TABLE shop.orders COMMENT = ''",
    ]);
    // Une autre modification MySQL garde le commentaire de la colonne.
    const typed = {
      ...before,
      columns: before.columns.map((c) =>
        c.name === 'total' ? { ...c, type: 'decimal(14,2)' } : c,
      ),
    };
    expect(
      alterTable('mysql', { ...before, schema: 'shop' }, { ...typed, schema: 'shop' }).statements,
    ).toEqual(["ALTER TABLE shop.orders MODIFY COLUMN total decimal(14,2) COMMENT 'Montant TTC'"]);
    // Sans changement : rien.
    expect(alterTable('oracle', before, before).statements).toEqual([]);
    // Colonne ajoutée avec un commentaire ; table renommée : commentée sous son nom.
    const added = {
      ...before,
      name: 'commandes',
      columns: [...before.columns, column('note', 'text', { comment: 'Remarque' })],
    };
    expect(alterTable('postgres', before, added).statements).toEqual([
      'ALTER TABLE public.orders RENAME TO commandes',
      'ALTER TABLE public.commandes ADD COLUMN note text',
      "COMMENT ON COLUMN public.commandes.note IS 'Remarque'",
    ]);
  });

  it('vues : commentaire posé, changé, redit après un remplacement (Oracle, DuckDB)', () => {
    const view = { schema: 'public', name: 'ventes', query: 'SELECT 1', comment: 'Par mois' };
    expect(viewStatements('postgres', view).at(-1)).toBe(
      "COMMENT ON VIEW public.ventes IS 'Par mois'",
    );
    // Inchangé : PostgreSQL le garde ; Oracle le redit.
    const previous = { schema: 'public', name: 'ventes', comment: 'Par mois' };
    expect(viewStatements('postgres', view, previous)).toHaveLength(1);
    expect(
      viewStatements(
        'oracle',
        { ...view, schema: 'HR', name: 'VENTES' },
        { ...previous, schema: 'HR', name: 'VENTES' },
      ).at(-1),
    ).toBe("COMMENT ON TABLE HR.VENTES IS 'Par mois'");
    // Vue renommée sous SQL Server : nouvelle propriété sur la nouvelle vue.
    expect(
      viewStatements(
        'sql-server',
        { ...view, schema: 'dbo', name: 'ventes_mois' },
        { ...previous, schema: 'dbo' },
      ).at(-1),
    ).toMatch(
      /^EXEC sys\.sp_addextendedproperty .*@level1type = N'VIEW', @level1name = N'ventes_mois'$/,
    );
    // MySQL : pas de commentaire de vue.
    expect(viewStatements('mysql', { ...view, schema: 'shop' })).toHaveLength(1);
  });
});

describe('ON UPDATE (MySQL, MariaDB)', () => {
  const before: TableDraft = {
    schema: 'shop',
    name: 'orders',
    columns: existing([
      column('id', 'int', { nullable: false, primaryKey: true }),
      column('maj', 'timestamp', {
        defaultValue: 'CURRENT_TIMESTAMP',
        onUpdate: 'CURRENT_TIMESTAMP',
      }),
      column('note', 'varchar(20)'),
    ]),
  };

  it('proposé pour une colonne date de MySQL ou MariaDB, à la précision du type', () => {
    expect(onUpdateFor('mysql', 'timestamp')).toBe('CURRENT_TIMESTAMP');
    expect(onUpdateFor('mariadb', 'DATETIME(3)')).toBe('CURRENT_TIMESTAMP(3)');
    expect(onUpdateFor('mysql', 'datetime(0)')).toBe('CURRENT_TIMESTAMP');
    expect(onUpdateFor('mysql', 'date')).toBe('');
    expect(onUpdateFor('mysql', 'varchar(20)')).toBe('');
    expect(onUpdateFor('postgres', 'timestamp')).toBe('');
  });

  it('écrit dans CREATE TABLE et gardé par MODIFY COLUMN', () => {
    expect(createStatements('mysql', { ...before, schema: 'shop' })[0]).toContain(
      'maj timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
    );
    // Type changé : MODIFY redonne ON UPDATE, sinon MySQL le retirerait.
    const typed = {
      ...before,
      columns: before.columns.map((c) => (c.name === 'maj' ? { ...c, type: 'datetime' } : c)),
    };
    expect(alterTable('mysql', before, typed).statements).toEqual([
      'ALTER TABLE shop.orders MODIFY COLUMN maj datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
    ]);
  });

  it('retiré ou ajouté seul : une modification de la colonne', () => {
    const removed = {
      ...before,
      columns: before.columns.map((c) => (c.name === 'maj' ? { ...c, onUpdate: '' } : c)),
    };
    expect(alterTable('mariadb', before, removed).statements).toEqual([
      'ALTER TABLE shop.orders MODIFY COLUMN maj timestamp DEFAULT CURRENT_TIMESTAMP',
    ]);
    expect(alterTable('mysql', removed, before).statements).toEqual([
      'ALTER TABLE shop.orders MODIFY COLUMN maj timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
    ]);
    expect(alterTable('mysql', before, before).statements).toEqual([]);
  });

  it('SQL Server : valeur par défaut retirée avant sa colonne ou son type, puis remise', () => {
    const [id, total] = existing([
      column('id', 'int'),
      column('total', 'int', { nullable: false, defaultValue: '0' }),
    ]);
    const table: TableDraft = {
      ...before,
      schema: 'dbo',
      columns: [id, total],
      foreignKeys: [],
      indexes: [],
      checks: [],
    };
    const typed = { ...table, columns: [id, { ...total, type: 'bigint' }] };
    const change = alterTable('sql-server', table, typed).statements;
    expect(change).toHaveLength(3);
    // EXEC(… + QUOTENAME(…)) est une erreur de syntaxe : le texte passe par une variable.
    expect(change[0]).toContain("N'ALTER TABLE dbo.orders DROP CONSTRAINT ' + QUOTENAME(@df)");
    expect(change[0]).toContain('EXEC(@drop)');
    expect(change.slice(1)).toEqual([
      'ALTER TABLE dbo.orders ALTER COLUMN total bigint NOT NULL',
      'ALTER TABLE dbo.orders ADD DEFAULT 0 FOR total',
    ]);
    const without = alterTable('sql-server', table, { ...table, columns: [id] }).statements;
    expect(without[0]).toContain('sys.default_constraints');
    expect(without[1]).toBe('ALTER TABLE dbo.orders DROP COLUMN total');
    // Rouvert dans une feuille, le lot reste entier (variables).
    expect(
      splitStatements(joinStatements(change, 'tsql'), 'tsql').map((s) =>
        s.text.trim().replace(/;$/, ''),
      ),
    ).toEqual(change);
  });

  it('CHECK qui lit une colonne changée : retirée puis remise, avec le nouveau nom', () => {
    const [id, total] = existing([column('id', 'int'), column('total', 'int')]);
    const check = {
      key: 'c',
      name: 'ck_total',
      original: 'ck_total',
      expression: "[total]>(0) OR [subtotal]='total'",
    };
    const table: TableDraft = {
      ...before,
      schema: 'dbo',
      columns: [id, total],
      foreignKeys: [],
      indexes: [],
      checks: [check],
    };
    const renamed = { ...table, columns: [id, { ...total, name: 'amount' }] };
    expect(alterTable('sql-server', table, renamed).statements).toEqual([
      'ALTER TABLE dbo.orders DROP CONSTRAINT ck_total',
      "EXEC sp_rename 'dbo.orders.total', 'amount', 'COLUMN'",
      "ALTER TABLE dbo.orders ADD CONSTRAINT ck_total CHECK (amount>(0) OR [subtotal]='total')",
    ]);
    // MySQL ne le demande que pour un nouveau nom ; PostgreSQL suit la colonne lui-même.
    const typed = { ...table, columns: [id, { ...total, type: 'bigint' }] };
    expect(alterTable('sql-server', table, typed).statements).toHaveLength(3);
    expect(alterTable('mysql', table, typed).statements).toHaveLength(1);
    expect(alterTable('mysql', table, renamed).statements).toHaveLength(3);
    expect(alterTable('postgres', table, renamed).statements).toHaveLength(1);
  });
});
