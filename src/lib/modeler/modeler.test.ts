import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../../i18n';
import type { ColumnInfo, Provider, SnapshotTable } from '../types';
import { applyChanges, isDone, modelTables, type AppliedModel } from './apply';
import { bareName, parseModel, parseOperation, safeFragment, type ModelChange } from './changes';
import { describe as say } from './describe';
import { preview } from './preview';
import { modelScript } from './script';
import { modelText } from './text';

const column = (name: string, dataType: string, patch: Partial<ColumnInfo> = {}): ColumnInfo =>
  ({ name, dataType, nullable: true, primaryKey: false, default: null, ...patch }) as ColumnInfo;

/** Clients et commandes, comme le moteur les lit. */
const shop = (int = 'integer'): SnapshotTable[] => [
  {
    name: 'customers',
    kind: 'table',
    columns: [
      column('id', int, { nullable: false, primaryKey: true }),
      column('email', 'varchar(120)'),
      column('fax', 'varchar(20)'),
    ],
    design: {
      indexes: [
        { name: 'uq_customers_email', columns: ['email'], unique: true, constraint: false },
      ],
      foreignKeys: [],
      checks: [],
    },
  },
  {
    name: 'orders',
    kind: 'table',
    columns: [
      column('id', int, { nullable: false, primaryKey: true }),
      column('customer_id', int),
      column('total', 'numeric(10,2)'),
    ],
    design: {
      indexes: [],
      foreignKeys: [
        {
          name: 'fk_orders_customers',
          columns: ['customer_id'],
          refSchema: 'public',
          refTable: 'customers',
          refColumns: ['id'],
          onDelete: 'no-action',
          onUpdate: 'no-action',
        },
      ],
      checks: [{ name: 'ck_total', expression: '(total >= 0)' }],
    },
  },
];

let counter = 0;
const changes = (...operations: Record<string, unknown>[]): ModelChange[] => {
  const model = parseModel(JSON.stringify({ changes: operations }), () => `c${++counter}`)!;
  expect(model.ignored).toBe(0);
  return model.changes;
};

/** Tous retenus : une suppression arrive décochée. */
const ticked = (list: ModelChange[]) => list.map((c) => ({ ...c, on: true }));

const run = (provider: Provider, list: ModelChange[], base = shop(), schema = 'public') =>
  applyChanges(provider, schema, modelTables(base, schema), list);

/** Résultat du changement `i`, en court. */
const outcome = (model: AppliedModel, list: ModelChange[], i = 0) => {
  const { applied, problem, warnings } = model.outcomes[list[i].id];
  return { applied, problem: problem?.code, warnings: warnings.map((w) => w.code) };
};

const invoices = {
  op: 'create-table',
  table: 'invoices',
  columns: [
    { name: 'id', type: 'integer', primaryKey: true, autoIncrement: true },
    { name: 'order_id', type: 'integer', nullable: false },
    { name: 'status', type: 'varchar(20)', nullable: false, default: "'draft'" },
  ],
  foreignKeys: [
    { columns: ['order_id'], refTable: 'orders', refColumns: ['id'], onDelete: 'cascade' },
  ],
  indexes: [{ columns: ['order_id'] }],
  checks: [{ expression: "status IN ('draft', 'sent')" }],
};

describe('lecture de la réponse', () => {
  it('lit les changements autour d’un bloc de code et compte les illisibles', () => {
    const model = parseModel(
      'Voici :\n```json\n{"note":"ok","changes":[{"op":"drop-table","table":"public.\\"orders\\"","reason":"inutile"},{"op":"run-sql","table":"x","sql":"DROP DATABASE x"},{"op":"rename-table","table":"a"}]}\n```',
      () => 'x',
    )!;
    expect(model.note).toBe('ok');
    expect(model.ignored).toBe(2);
    expect(model.changes).toEqual([
      { id: 'x', operation: { op: 'drop-table', table: 'orders' }, reason: 'inutile', on: false },
    ]);
    expect(parseModel('désolé', () => 'x')).toBeNull();
    expect(parseModel('{"changes": 3}', () => 'x')).toBeNull();
  });

  it('remet à leur place clé, NOT NULL et auto-incrément écrits dans le type', () => {
    expect(
      parseOperation({
        op: 'add-column',
        table: 't',
        column: { name: '[id]', type: 'int  NOT NULL IDENTITY(1,1) PRIMARY KEY', default: null },
      }),
    ).toEqual({
      op: 'add-column',
      table: 't',
      column: {
        name: 'id',
        type: 'int',
        nullable: false,
        default: '',
        primaryKey: true,
        autoIncrement: true,
        comment: '',
      },
    });
    expect(bareName('`a.b`.`c d`')).toBe('c d');
  });

  it('refuse une table dont une partie est illisible plutôt que de la perdre', () => {
    expect(parseOperation({ ...invoices, foreignKeys: [{ columns: [] }] })).toBeNull();
    expect(parseOperation({ ...invoices, columns: [{ name: 'a' }] })).toBeNull();
  });

  it('n’accepte que des bouts de SQL qui tiennent en place', () => {
    for (const ok of ["'a;b'", "price > 0 AND label <> '--'", "nextval('s')", 'numeric(10,2)'])
      expect(safeFragment(ok), ok).toBe(true);
    for (const bad of [
      '1; DROP TABLE t',
      '1 -- x',
      '1 /* x */',
      '1) , (2',
      "'ouverte",
      "'a\\'; DROP TABLE t; --'",
      '$$a$$',
      '1 # x',
    ])
      expect(safeFragment(bad), bad).toBe(false);
  });
});

describe('application au modèle', () => {
  it('crée des tables qui se référencent, quel que soit leur ordre', () => {
    const list = changes(
      {
        op: 'create-table',
        table: 'lines',
        columns: [
          { name: 'id', type: 'integer', primaryKey: true },
          { name: 'product_id', type: 'integer' },
        ],
        foreignKeys: [{ columns: ['product_id'], refTable: 'products' }],
      },
      {
        op: 'create-table',
        table: 'products',
        columns: [{ name: 'id', type: 'integer', primaryKey: true }],
      },
    );
    for (const provider of ['postgres', 'sqlite'] as const) {
      const model = run(provider, list, [], provider === 'sqlite' ? 'main' : 'public');
      expect(outcome(model, list)).toEqual({ applied: true, problem: undefined, warnings: [] });
      const script = modelScript(model);
      const creates = script.filter((s) => s.startsWith('CREATE TABLE'));
      // SQLite écrit la clé dans la table : la référencée d'abord ; ailleurs, elle suit.
      if (provider === 'sqlite') expect(creates[0]).toContain('products');
      else
        expect(script.at(-1)).toMatch(
          /^ALTER TABLE public\.lines ADD CONSTRAINT fk_lines_products/,
        );
    }
  });

  it('écrit la table proposée dans la syntaxe de la base', () => {
    const list = changes(invoices);
    expect(modelScript(run('postgres', list))).toEqual([
      `CREATE TABLE public.invoices (
    id integer GENERATED BY DEFAULT AS IDENTITY NOT NULL,
    order_id integer NOT NULL,
    status varchar(20) DEFAULT 'draft' NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_invoices_1 CHECK (status IN ('draft', 'sent'))
)`,
      'CREATE INDEX ix_invoices_order_id ON public.invoices (order_id)',
      'ALTER TABLE public.invoices ADD CONSTRAINT fk_invoices_orders FOREIGN KEY (order_id) REFERENCES public.orders (id) ON DELETE CASCADE',
    ]);
    const duck = modelScript(run('duckdb', list, shop('INTEGER'), 'main'));
    expect(duck[0]).toBe('CREATE SEQUENCE seq_invoices_id');
    expect(duck[1]).toContain("id integer DEFAULT nextval('seq_invoices_id') NOT NULL");
    // DuckDB n'a pas de ON DELETE : dit, pas perdu en silence.
    expect(outcome(run('duckdb', list, shop(), 'main'), list).warnings).toContain('action-changed');
    expect(modelScript(run('oracle', list, [], 'APP'))[0]).toMatch(/^CREATE TABLE APP\.INVOICES/);
  });

  it('saute la clé dont la table n’est pas retenue, et le dit', () => {
    const [table, products] = changes(
      { ...invoices, foreignKeys: [{ columns: ['order_id'], refTable: 'products' }] },
      {
        op: 'create-table',
        table: 'products',
        columns: [{ name: 'id', type: 'integer', primaryKey: true }],
      },
    );
    const list = [table, { ...products, on: false }];
    const model = run('postgres', list);
    expect(outcome(model, list)).toMatchObject({ applied: true, warnings: ['key-skipped'] });
    expect(modelScript(model).join()).not.toContain('products');
  });

  it('nomme ce qui empêche un changement', () => {
    const problem = (operation: Record<string, unknown>, provider: Provider = 'postgres') => {
      const list = changes(operation);
      return outcome(run(provider, list), list).problem;
    };
    const add = (columnPatch: Record<string, unknown>) => ({
      op: 'add-column',
      table: 'orders',
      column: { name: 'x', type: 'integer', ...columnPatch },
    });
    expect(problem({ op: 'drop-table', table: 'nope' })).toBe('unknown-table');
    expect(problem({ op: 'drop-column', table: 'orders', column: 'nope' })).toBe('unknown-column');
    expect(problem({ op: 'drop-index', table: 'orders', name: 'nope' })).toBe('unknown-item');
    expect(problem({ ...invoices, table: 'Orders' })).toBe('duplicate-table');
    expect(problem(add({ name: 'TOTAL' }))).toBe('duplicate-column');
    expect(problem(add({ name: 'x'.repeat(64) }))).toBe('bad-name');
    expect(problem(add({ type: 'integer REFERENCES customers' }))).toBe('bad-type');
    expect(problem(add({ type: 'integer, y integer' }))).toBe('bad-type');
    expect(problem(add({ default: '0; DROP TABLE orders' }))).toBe('bad-expression');
    expect(
      problem({
        op: 'add-foreign-key',
        table: 'orders',
        foreignKey: { columns: ['total'], refTable: 'nope' },
      }),
    ).toBe('unknown-reference');
    expect(
      problem({
        op: 'add-foreign-key',
        table: 'orders',
        foreignKey: { columns: ['total'], refTable: 'customers', refColumns: ['fax'] },
      }),
    ).toBe('not-a-key');
    expect(problem({ op: 'add-index', table: 'orders', index: { columns: ['nope'] } })).toBe(
      'unknown-column',
    );
    expect(
      problem({
        op: 'add-check',
        table: 'customers',
        check: { name: 'ck_total', expression: 'id > 0' },
      }),
    ).toBe('duplicate-name');
  });

  it('refuse ce que la base ne sait pas modifier', () => {
    const type = changes({
      op: 'change-column',
      table: 'orders',
      column: 'total',
      changes: { type: 'numeric(12,2)' },
    });
    expect(outcome(run('sqlite', type, shop(), 'main'), type).problem).toBe('unsupported');
    expect(outcome(run('postgres', type), type)).toMatchObject({
      applied: true,
      warnings: ['converts-data'],
    });
    const check = changes({
      op: 'add-check',
      table: 'orders',
      check: { expression: 'total < 1000' },
    });
    expect(outcome(run('duckdb', check, shop(), 'main'), check).problem).toBe('unsupported');
    // Même type écrit autrement : aucune instruction.
    const alias = changes({
      op: 'change-column',
      table: 'orders',
      column: 'total',
      changes: { type: 'DECIMAL (10, 2)' },
    });
    expect(modelScript(run('sqlite', alias, shop(), 'main'))).toEqual([]);
  });

  it('SQLite : la clé étrangère d’une colonne ajoutée s’écrit avec elle', () => {
    const base = shop('INTEGER').map((t) => ({
      ...t,
      design: {
        ...t.design!,
        foreignKeys: t.design!.foreignKeys.map((k) => ({ ...k, refSchema: 'main' })),
      },
    }));
    const list = changes(
      { op: 'add-column', table: 'customers', column: { name: 'parent_id', type: 'INTEGER' } },
      {
        op: 'add-foreign-key',
        table: 'customers',
        foreignKey: { columns: ['parent_id'], refTable: 'customers', onDelete: 'set-null' },
      },
      {
        op: 'add-foreign-key',
        table: 'orders',
        foreignKey: { columns: ['id'], refTable: 'customers' },
      },
    );
    const model = run('sqlite', list, base, 'main');
    expect(outcome(model, list, 1).applied).toBe(true);
    expect(outcome(model, list, 2).problem).toBe('unsupported');
    expect(modelScript(model)).toEqual([
      'ALTER TABLE customers ADD COLUMN parent_id INTEGER CONSTRAINT fk_customers_customers REFERENCES customers (id) ON DELETE SET NULL',
    ]);
  });

  it('suit les renommages dans les clés, et met les étapes dans l’ordre', () => {
    const list = changes(
      { op: 'rename-table', table: 'customers', to: 'clients' },
      { op: 'change-column', table: 'clients', column: 'id', changes: { name: 'client_id' } },
      { op: 'add-column', table: 'clients', column: { name: 'vip', type: 'boolean' } },
      invoices,
    );
    const model = run('postgres', list);
    expect(list.map((_, i) => outcome(model, list, i).problem)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(modelScript(model).map((s) => s.split('\n')[0])).toEqual([
      'ALTER TABLE public.customers RENAME TO clients',
      'ALTER TABLE public.clients RENAME COLUMN id TO client_id',
      'ALTER TABLE public.clients ADD COLUMN vip boolean',
      'CREATE TABLE public.invoices (',
      'CREATE INDEX ix_invoices_order_id ON public.invoices (order_id)',
      'ALTER TABLE public.invoices ADD CONSTRAINT fk_invoices_orders FOREIGN KEY (order_id) REFERENCES public.orders (id) ON DELETE CASCADE',
    ]);
    // La clé de `orders`, suivie par la base, n'est pas recréée.
    expect(model.tables.find((t) => t.name === 'orders')!.foreignKeys[0]).toMatchObject({
      refTable: 'clients',
      refColumns: ['client_id'],
    });
  });

  it('supprime une table avec les clés qui la visent, décochée au départ', () => {
    const [drop] = changes({ op: 'drop-table', table: 'customers' });
    expect(drop.on).toBe(false);
    // Décochée : essayée quand même, pour dire ce qu'elle emporterait.
    expect(outcome(run('postgres', [drop]), [drop])).toEqual({
      applied: false,
      problem: undefined,
      warnings: ['drops-data', 'keys-dropped'],
    });
    expect(modelScript(run('postgres', [drop]))).toEqual([]);
    const on = [{ ...drop, on: true }];
    expect(modelScript(run('postgres', on))).toEqual([
      'ALTER TABLE public.orders DROP CONSTRAINT fk_orders_customers',
      'DROP TABLE public.customers',
    ]);
  });

  it('SQLite : une table visée ne part qu’avec celles qui la visent', () => {
    const base = shop().map((t) => ({
      ...t,
      design: {
        ...t.design!,
        foreignKeys: t.design!.foreignKeys.map((k) => ({ ...k, refSchema: 'main' })),
      },
    }));
    const drops = changes(
      { op: 'drop-table', table: 'customers' },
      { op: 'drop-table', table: 'orders' },
    ).map((c) => ({ ...c, on: true }));
    expect(modelScript(run('sqlite', drops, base, 'main'))).toEqual([
      'DROP TABLE orders',
      'DROP TABLE customers',
    ]);
    const alone = [drops[0]];
    expect(outcome(run('sqlite', alone, base, 'main'), alone).problem).toBe('unsupported');
  });

  it('retire index et clés avec leur colonne', () => {
    const list = changes({ op: 'drop-column', table: 'customers', column: 'email' }).map((c) => ({
      ...c,
      on: true,
    }));
    const model = run('postgres', list);
    expect(outcome(model, list).warnings).toEqual(['drops-data', 'keys-dropped']);
    expect(modelScript(model)).toEqual([
      'DROP INDEX public.uq_customers_email',
      'ALTER TABLE public.customers DROP COLUMN email',
    ]);
  });

  it('prévient pour les lignes déjà là', () => {
    const list = changes(
      {
        op: 'add-column',
        table: 'orders',
        column: { name: 'a', type: 'integer', nullable: false },
      },
      { op: 'change-column', table: 'orders', column: 'total', changes: { nullable: false } },
      { op: 'add-index', table: 'orders', index: { columns: ['total DESC'], unique: true } },
      {
        op: 'add-foreign-key',
        table: 'orders',
        foreignKey: { columns: ['total'], refTable: 'customers' },
      },
    );
    const model = run('postgres', list);
    expect(list.map((_, i) => outcome(model, list, i).warnings)).toEqual([
      ['needs-default'],
      ['needs-values'],
      ['checks-rows'],
      ['type-differs', 'checks-rows'],
    ]);
  });
});

describe('suite de la modélisation', () => {
  it('reconnaît ce qui est déjà dans la base', () => {
    const base = modelTables(shop(), 'public');
    const done = (operation: Record<string, unknown>) =>
      isDone('postgres', base, changes(operation)[0].operation);
    expect(done(invoices)).toBe(false);
    expect(done({ ...invoices, table: 'orders' })).toBe(true);
    expect(done({ op: 'drop-table', table: 'old' })).toBe(true);
    expect(done({ op: 'rename-table', table: 'clients', to: 'customers' })).toBe(true);
    expect(done({ op: 'drop-column', table: 'orders', column: 'total' })).toBe(false);
    expect(
      done({
        op: 'change-column',
        table: 'orders',
        column: 'total',
        changes: { type: 'decimal(10, 2)' },
      }),
    ).toBe(true);
    expect(
      done({
        op: 'add-foreign-key',
        table: 'orders',
        foreignKey: { columns: ['customer_id'], refTable: 'customers' },
      }),
    ).toBe(true);
  });

  it('décrit le modèle en cours, sans condition ni valeur par défaut', () => {
    const model = run('postgres', changes(invoices));
    const text = modelText(model.tables, 'ajoute une remise aux invoices', 10_000);
    expect(text.startsWith('invoices (table)')).toBe(true);
    expect(text).toContain('fk_orders_customers (foreign key on customer_id), ck_total (check)');
    expect(text).not.toContain('>= 0');
    expect(text).not.toContain('draft');
    expect(modelText([], '', 100)).toBe('');
  });
});

describe('CHECK et colonnes', () => {
  it('une contrainte qui lit la colonne supprimée part avec elle, et c’est dit', () => {
    const list = ticked(changes({ op: 'drop-column', table: 'orders', column: 'total' }));
    const model = run('postgres', list);
    expect(outcome(model, list).warnings).toEqual(['drops-data', 'keys-dropped']);
    expect(modelScript(model)).toEqual([
      'ALTER TABLE public.orders DROP CONSTRAINT ck_total',
      'ALTER TABLE public.orders DROP COLUMN total',
    ]);
  });

  it('DuckDB : table référencée ou type d’une colonne contrôlée, refusés d’avance', () => {
    const list = changes(
      { op: 'rename-table', table: 'customers', to: 'clients' },
      { op: 'change-column', table: 'orders', column: 'total', changes: { type: 'double' } },
      { op: 'add-column', table: 'customers', column: { name: 'vip', type: 'boolean' } },
    );
    const model = run('duckdb', list);
    expect(outcome(model, list, 0)).toMatchObject({ applied: false, problem: 'unsupported' });
    expect(outcome(model, list, 1)).toMatchObject({ applied: false, problem: 'unsupported' });
    expect(outcome(model, list, 2).applied).toBe(true);
  });

  it('DuckDB : index retirés avant de changer leur table, puis remis', () => {
    const base = shop().slice(0, 1);
    const list = changes({
      op: 'change-column',
      table: 'customers',
      column: 'fax',
      changes: { name: 'phone' },
    });
    expect(modelScript(run('duckdb', list, base, 'main'))).toEqual([
      'DROP INDEX uq_customers_email',
      'ALTER TABLE customers RENAME COLUMN fax TO phone',
      'CREATE UNIQUE INDEX uq_customers_email ON customers (email)',
    ]);
  });
});

describe('aperçu', () => {
  const list = changes(
    { op: 'change-column', table: 'customers', column: 'email', changes: { name: 'mail' } },
    { op: 'drop-column', table: 'customers', column: 'fax' },
    {
      op: 'create-table',
      table: 'notes',
      columns: [
        { name: 'id', type: 'integer', primaryKey: true },
        { name: 'customer_id', type: 'integer' },
      ],
      foreignKeys: [{ columns: ['customer_id'], refTable: 'customers', refColumns: ['id'] }],
    },
  );
  const model = run('postgres', ticked(list));

  it('état des tables, des colonnes et des relations', () => {
    const { nodes, edges } = preview(model);
    expect(nodes.map((n) => [n.name, n.status])).toEqual([
      ['customers', 'changed'],
      ['orders', 'same'],
      ['notes', 'created'],
    ]);
    expect(nodes[0].columns.map((c) => [c.name, c.status, c.was])).toEqual([
      ['id', 'same', undefined],
      ['mail', 'changed', 'email'],
      ['fax', 'dropped', undefined],
    ]);
    expect(edges.map((e) => [e.from, e.to, e.fromRow, e.toRow, e.status])).toEqual([
      ['orders', 'customers', 1, 0, 'same'],
      ['+notes', 'customers', 1, 0, 'created'],
    ]);
  });

  it('tables changées seulement : avec leurs voisines', () => {
    const only = changes({ op: 'set-table-comment', table: 'orders', comment: 'Commandes' });
    const names = (m: AppliedModel) => preview(m, true).nodes.map((n) => n.name);
    expect(names(run('postgres', only))).toEqual(['customers', 'orders']);
    expect(names(run('postgres', []))).toEqual([]);
  });

  it('table supprimée : montrée avec sa relation', () => {
    const drop = changes({ op: 'drop-table', table: 'orders' });
    const { nodes, edges } = preview(run('postgres', ticked(drop)));
    expect(nodes.find((n) => n.name === 'orders')?.status).toBe('dropped');
    expect(edges.map((e) => e.status)).toEqual(['dropped']);
  });
});

describe('texte des changements', () => {
  const t: Translate = (key, params) => translate('fr', key, params);

  it('titre et détails', () => {
    const [create, change, key] = changes(
      {
        op: 'create-table',
        table: 'notes',
        columns: [{ name: 'id', type: 'integer', primaryKey: true, autoIncrement: true }],
        foreignKeys: [{ columns: ['id'], refTable: 'orders' }],
      },
      { op: 'change-column', table: 'orders', column: 'total', changes: { name: 'amount' } },
      {
        op: 'add-foreign-key',
        table: 'notes',
        foreignKey: { columns: ['order_id'], refTable: 'orders', onDelete: 'set-null' },
      },
    ).map((c) => say(t, c.operation));
    expect(create.title).toBe('Créer la table notes');
    expect(create.detail).toBe('1 colonne · → orders');
    expect(create.columns).toEqual([
      { name: 'id', text: 'integer · clé primaire · numérotée automatiquement', comment: '' },
    ]);
    expect(change.title).toBe('Renommer la colonne orders.total en amount');
    expect(key).toEqual({
      title: 'Relier notes (order_id) à orders',
      detail: 'ON DELETE SET NULL',
    });
  });
});

describe('types proposés', () => {
  const typed = (type: string) => {
    const list = changes({ op: 'add-column', table: 'orders', column: { name: 'state', type } });
    return outcome(run('mysql', list), list);
  };

  it('valeurs d’une énumération, apostrophe doublée comprise', () => {
    expect(typed("enum('à faire','l''autre')").applied).toBe(true);
    expect(typed("enum('a'").problem).toBe('bad-type');
  });

  it('un type mal formé est refusé sans bloquer', { timeout: 1000 }, () => {
    // Guillemets et parenthèses équilibrés, puis un caractère de trop : l'expression essaierait
    // toutes les façons de lire les apostrophes si elle en avait plusieurs.
    expect(typed(`enum(${"'".repeat(60)})!`).problem).toBe('bad-type');
  });
});
