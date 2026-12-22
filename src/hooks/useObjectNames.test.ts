import { describe, expect, it } from 'vitest';
import type { NamePart } from '../lib/sql/definition';
import type { DbObject, ObjectKind, TableColumns } from '../lib/types';
import type { Loaded } from '../store/tree';
import { lookupNames } from './useObjectNames';

const part = (text: string, quoted = false): NamePart => ({ text, quoted, from: 0, to: 0 });
const list = (kind: ObjectKind, ...names: string[]): Loaded<DbObject> => ({
  status: 'done',
  items: names.map((name) => ({ schema: 'HR', name, kind })),
});
const schema = (name: string) => ({ name, isDefault: false, isSystem: false });
const TABLES: TableColumns[] = [
  { table: 'ORDERS', kind: 'table', columns: ['STATUS'] },
  { table: 'V$SESSION', kind: 'view', columns: ['EVENT'], system: true },
];

describe('lookupNames', () => {
  const objects = {
    'HR|table': list('table', 'ORDERS', 'MV_SALES', 'Orders'),
    'HR|materialized-view': list('materialized-view', 'MV_SALES'),
    'HR|index': list('index', 'ORDERS', 'IX_1'),
    'SALES|table': { status: 'error', items: [] } as Loaded<DbObject>,
  };
  const names = lookupNames('oracle', 'HR', objects, ['HR', 'SALES'].map(schema), TABLES);

  it('donne la nature des objets chargés par l’arborescence', () => {
    expect(names.object(null, part('orders'))).toBe('table');
    expect(names.object('HR', part('ix_1'))).toBe('index');
    // Une vue matérialisée d'Oracle a aussi une table du même nom.
    expect(names.object(null, part('mv_sales'))).toBe('materialized-view');
    expect(names.object(null, part('nothing'))).toBeNull();
  });

  it('distingue un schéma illisible d’un schéma pas encore lu', () => {
    expect(names.object('SALES', part('x'))).toBeNull();
    expect(names.object('OPS', part('x'))).toBeUndefined();
  });

  it('suit la casse des noms entre délimiteurs, selon la base', () => {
    expect(names.object(null, part('Orders', true))).toBe('table');
    expect(names.object(null, part('oRDERS', true))).toBeNull();
    const server = lookupNames('sql-server', 'HR', objects, [], []);
    expect(server.object(null, part('oRDERS', true))).toBe('table');
  });

  it('retrouve un schéma, et celui d’une base rattachée en deux parties', () => {
    expect(names.schema([part('hr')])).toBe('HR');
    expect(names.schema([part('hr', true)])).toBeNull();
    const duck = lookupNames('duckdb', 'main', {}, [schema('ventes.main')], []);
    expect(duck.schema([part('ventes'), part('main')])).toBe('ventes.main');
  });

  it('connaît les colonnes du schéma, sans les vues du dictionnaire', () => {
    expect(names.column(part('status'))).toBe(true);
    expect(names.column(part('event'))).toBe(false);
  });
});
