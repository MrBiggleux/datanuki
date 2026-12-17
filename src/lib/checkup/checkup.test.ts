import { describe, expect, it } from 'vitest';
import { translate, type Translate } from '../../i18n';
import type {
  ColumnInfo,
  IndexInfo,
  ForeignKeyInfo,
  Provider,
  SchemaSnapshot,
  SnapshotTable,
} from '../types';
import { findingKey, runStructureChecks, summarize, type Finding } from './model';
import {
  checkScript,
  checkupMarkdown,
  findingKeyText,
  findingMarkdown,
  summaryText,
  textParts,
} from './report';
import {
  fkWithoutIndex,
  indexColumn,
  noPrimaryKey,
  redundantIndex,
  STRUCTURE_CHECKS,
} from './structure';

const fr: Translate = (key, params) => translate('fr', key, params);

const col = (name: string, extra: Partial<ColumnInfo> = {}): ColumnInfo => ({
  name,
  dataType: 'integer',
  nullable: true,
  primaryKey: false,
  ...extra,
});
const pk = (name: string) => col(name, { primaryKey: true, nullable: false });
const index = (name: string, columns: string[], extra: Partial<IndexInfo> = {}): IndexInfo => ({
  name,
  columns,
  unique: false,
  constraint: false,
  ...extra,
});
const fk = (name: string, columns: string[], refTable: string): ForeignKeyInfo => ({
  name,
  columns,
  refSchema: 'app',
  refTable,
  refColumns: ['id'],
  onDelete: 'no-action',
  onUpdate: 'no-action',
});
const table = (
  name: string,
  columns: ColumnInfo[],
  design: { indexes?: IndexInfo[]; foreignKeys?: ForeignKeyInfo[] } = {},
): SnapshotTable => ({
  name,
  kind: 'table',
  columns,
  design: { indexes: design.indexes ?? [], foreignKeys: design.foreignKeys ?? [], checks: [] },
});
const snapshot = (tables: SnapshotTable[], provider: Provider = 'postgres'): SchemaSnapshot => ({
  provider,
  schema: 'app',
  tables,
  objects: [],
  elapsed: 0,
});

describe('bilan de santé : clés étrangères sans index', () => {
  it('signale une clé sans index et propose CREATE INDEX', () => {
    const s = snapshot([
      table('orders', [pk('id'), col('customer_id')], {
        foreignKeys: [fk('fk_orders_customer', ['customer_id'], 'customers')],
      }),
    ]);
    const [f, ...rest] = fkWithoutIndex.run(s);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      check: 'fkWithoutIndex',
      severity: 'warning',
      table: 'orders',
      object: 'fk_orders_customer',
      params: { columns: 'customer_id', parent: 'customers' },
    });
    expect(f.script).toBe('CREATE INDEX ix_orders_customer_id ON app.orders (customer_id);');
  });

  it('accepte un index qui commence par ses colonnes, dans un ordre quelconque', () => {
    const s = snapshot([
      table('lines', [col('order_id'), col('line'), col('product_id')], {
        indexes: [
          index('ix_lines', ['"LINE"', 'ORDER_ID DESC']),
          index('ix_product', ['product_id', 'order_id']),
        ],
        foreignKeys: [
          fk('fk_order', ['order_id', 'line'], 'orders'),
          fk('fk_product', ['product_id'], 'products'),
        ],
      }),
    ]);
    expect(fkWithoutIndex.run(s)).toEqual([]);
  });

  it('accepte la clé primaire qui commence par ses colonnes, pas un index qui les contient plus loin', () => {
    const s = snapshot([
      table('lines', [pk('order_id'), pk('line'), col('product_id')], {
        indexes: [index('ix_x', ['line', 'product_id'])],
        foreignKeys: [
          fk('fk_order', ['order_id'], 'orders'),
          fk('fk_product', ['product_id'], 'products'),
        ],
      }),
    ]);
    expect(fkWithoutIndex.run(s).map((f) => f.object)).toEqual(['fk_product']);
  });

  it('ignore les vues et les tables dont la structure n’a pas été lue', () => {
    const view: SnapshotTable = { ...table('v', [col('a')]), kind: 'view' };
    const unread: SnapshotTable = { name: 't', kind: 'table', columns: [col('a')] };
    expect(
      runStructureChecks(STRUCTURE_CHECKS, snapshot([view, unread])).every(
        (r) => r.status === 'passed',
      ),
    ).toBe(true);
  });

  it('script dans la syntaxe de la base', () => {
    const s = snapshot(
      [
        table('ORDERS', [pk('ID'), col('CUSTOMER_ID')], {
          foreignKeys: [fk('FK_C', ['CUSTOMER_ID'], 'CUSTOMERS')],
        }),
      ],
      'sql-server',
    );
    expect(fkWithoutIndex.run(s)[0].script).toBe(
      'CREATE NONCLUSTERED INDEX ix_orders_customer_id ON app.ORDERS (CUSTOMER_ID);',
    );
  });
});

describe('bilan de santé : index redondants', () => {
  it('doublon : garde l’index unique ou de contrainte', () => {
    const s = snapshot([
      table('users', [pk('id'), col('email')], {
        indexes: [
          index('a_email', ['email']),
          index('uq_email', ['email'], { unique: true, constraint: true }),
        ],
      }),
    ]);
    const found = redundantIndex.run(s);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      variant: 'duplicate',
      severity: 'warning',
      object: 'a_email',
      params: { other: 'uq_email' },
      script: 'DROP INDEX app.a_email;',
    });
  });

  it('doublon de deux index ordinaires : un seul signalé, le second par son nom', () => {
    const s = snapshot([
      table('t', [col('a'), col('b')], {
        indexes: [index('ix_b', ['a', 'b']), index('ix_a', ['A', 'B'])],
      }),
    ]);
    expect(redundantIndex.run(s).map((f) => [f.object, f.params.other])).toEqual([
      ['ix_b', 'ix_a'],
    ]);
  });

  it('préfixe d’un index plus long, jamais un index unique', () => {
    const s = snapshot([
      table('t', [col('a'), col('b'), col('c')], {
        indexes: [
          index('ix_a', ['a']),
          index('ix_abc', ['a', 'b', 'c']),
          index('uq_ab', ['a', 'b'], { unique: true }),
          index('ix_b', ['b']),
        ],
      }),
    ]);
    const found = redundantIndex.run(s);
    expect(found.map((f) => [f.object, f.variant, f.severity])).toEqual([
      ['ix_a', 'prefix', 'info'],
    ]);
  });

  it('seule colonne de la clé primaire', () => {
    const s = snapshot(
      [table('t', [pk('id'), col('x')], { indexes: [index('ix_id', ['id'])] })],
      'mysql',
    );
    const [f] = redundantIndex.run(s);
    expect(f).toMatchObject({ variant: 'primaryKey', object: 'ix_id', params: { other: 'id' } });
    expect(f.script).toBe('DROP INDEX ix_id ON app.t;');
  });

  it('ne compare pas un index de colonnes dans un autre ordre', () => {
    const s = snapshot([
      table('t', [col('a'), col('b')], {
        indexes: [index('ix_ab', ['a', 'b']), index('ix_ba', ['b', 'a'])],
      }),
    ]);
    expect(redundantIndex.run(s)).toEqual([]);
  });
});

describe('bilan de santé : tables sans clé primaire', () => {
  it('avertissement sans index unique, information avec un index unique sur des colonnes obligatoires', () => {
    const s = snapshot([
      table('logs', [col('at'), col('message')]),
      table('codes', [col('code', { nullable: false }), col('label')], {
        indexes: [index('uq_code', ['code'], { unique: true })],
      }),
      table('loose', [col('code')], { indexes: [index('uq_loose', ['code'], { unique: true })] }),
      table('ok', [pk('id')]),
    ]);
    expect(noPrimaryKey.run(s).map((f) => [f.table, f.variant, f.severity, f.script])).toEqual([
      ['logs', 'finding', 'warning', undefined],
      ['codes', 'withUnique', 'info', undefined],
      ['loose', 'finding', 'warning', undefined],
    ]);
  });
});

describe('bilan de santé : modèle et rapport', () => {
  it('colonnes d’index comparables', () => {
    expect(indexColumn(' "Name" DESC')).toBe('name');
    expect(indexColumn('[Total] asc')).toBe('total');
    expect(indexColumn('lower(email)')).toBe('lower(email)');
  });

  it('un contrôle en erreur n’arrête pas les autres', () => {
    const broken = {
      id: 'noPrimaryKey' as const,
      category: 'structure' as const,
      run: () => {
        throw new Error('boom');
      },
    };
    const results = runStructureChecks([broken, fkWithoutIndex], snapshot([]));
    expect(results.map((r) => r.status)).toEqual(['failed', 'passed']);
    expect(results[0].error).toBe('boom');
    expect(summarize(results)).toMatchObject({ passed: 1, failed: 1, total: 2 });
  });

  it('résumé sans les constats ignorés', () => {
    const s = snapshot([table('logs', [col('a')]), table('codes', [col('b')])]);
    const results = runStructureChecks(STRUCTURE_CHECKS, s);
    const ignored = (f: Finding) => f.table === 'logs';
    expect(summarize(results).counts.warning).toBe(2);
    expect(summarize(results, ignored)).toMatchObject({ counts: { warning: 1 }, passed: 2 });
    expect(summaryText(fr, summarize(results))).toBe('2 avertissements');
    expect(summaryText(fr, summarize([]))).toBe('Aucun constat');
  });

  it('chaque variante de constat a son texte dans les trois langues', () => {
    const s = snapshot([
      table('t', [pk('id'), col('a'), col('b')], {
        indexes: [
          index('ix_id', ['id']),
          index('ix_a', ['a']),
          index('ix_a2', ['a']),
          index('ix_ab', ['a', 'b']),
        ],
        foreignKeys: [fk('fk_b', ['b'], 'p')],
      }),
      table('u', [col('x', { nullable: false })], {
        indexes: [index('uq_x', ['x'], { unique: true })],
      }),
      table('v', [col('y')]),
    ]);
    const findings = runStructureChecks(STRUCTURE_CHECKS, s).flatMap((r) => r.findings);
    const variants = new Set(findings.map((f) => `${f.check}.${f.variant}`));
    expect(variants).toEqual(
      new Set([
        'fkWithoutIndex.finding',
        'redundantIndex.primaryKey',
        'redundantIndex.duplicate',
        'redundantIndex.prefix',
        'noPrimaryKey.withUnique',
        'noPrimaryKey.finding',
      ]),
    );
    for (const language of ['fr', 'en', 'sr'])
      for (const f of findings) {
        const text = translate(language, findingKeyText(f));
        expect(text).not.toBe(findingKeyText(f));
        // Chaque paramètre du texte est fourni par le constat.
        for (const [, name] of text.matchAll(/\{(\w+)\}/g)) expect(f.params).toHaveProperty(name);
      }
  });

  it('texte d’un constat : noms à part', () => {
    expect(textParts('Index {index} de {table} ({x})', { index: 'ix', table: 't' })).toEqual([
      { text: 'Index ' },
      { value: 'ix' },
      { text: ' de ' },
      { value: 't' },
      { text: ' ({x})' },
    ]);
    const [f] = noPrimaryKey.run(snapshot([table('logs', [col('a')])]));
    expect(findingMarkdown(fr, f)).toBe('La table `logs` n’a pas de clé primaire.');
  });

  it('script de toutes les corrections d’un contrôle', () => {
    const s = snapshot([
      table('t', [col('a'), col('b')], {
        foreignKeys: [fk('fk_a', ['a'], 'p'), fk('fk_b', ['b'], 'q')],
      }),
    ]);
    const script = checkScript(fr, fkWithoutIndex.run(s));
    expect(script.split('\n')).toEqual([
      '-- Corrections proposées par le bilan de santé : à relire avant de les exécuter.',
      '-- La clé fk_a de t (a) vers p n’a pas d’index qui commence par ses colonnes.',
      'CREATE INDEX ix_t_a ON app.t (a);',
      '-- La clé fk_b de t (b) vers q n’a pas d’index qui commence par ses colonnes.',
      'CREATE INDEX ix_t_b ON app.t (b);',
      '',
    ]);
  });

  it('rapport Markdown', () => {
    const s = snapshot([
      table('logs', [col('a')]),
      table('codes', [col('b')]),
      table('t', [pk('id'), col('a')], { foreignKeys: [fk('fk_a', ['a'], 'p')] }),
    ]);
    const results = runStructureChecks(STRUCTURE_CHECKS, s);
    const ignoredKey = findingKey({ check: 'noPrimaryKey', schema: 'app', table: 'codes' });
    const md = checkupMarkdown(fr, {
      connection: 'Démo',
      schema: 'app',
      date: '17/12/2026 10:00',
      results,
      ignoredReason: (f) => (findingKey(f) === ignoredKey ? 'table de passage' : undefined),
    });
    expect(md).toBe(
      [
        '# Bilan de santé de app',
        '',
        'Démo · 17/12/2026 10:00',
        '',
        '**2 avertissements** — Contrôles sans constat : 1 sur 3',
        '',
        '## Structure',
        '',
        '### Clés étrangères sans index (1)',
        '',
        fr('checkup.checks.fkWithoutIndex.why'),
        '',
        '- 🟠 La clé `fk_a` de `t` (`a`) vers `p` n’a pas d’index qui commence par ses colonnes.',
        '',
        '```sql',
        'CREATE INDEX ix_t_a ON app.t (a);',
        '```',
        '',
        '### ✅ Index redondants',
        '',
        'Aucun constat.',
        '',
        '### Tables sans clé primaire (1)',
        '',
        fr('checkup.checks.noPrimaryKey.why'),
        '',
        '- 🟠 La table `logs` n’a pas de clé primaire.',
        '',
        '## Constats ignorés',
        '',
        '- La table `codes` n’a pas de clé primaire. — table de passage',
        '',
      ].join('\n'),
    );
  });
});
