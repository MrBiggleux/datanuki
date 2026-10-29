import { describe, expect, it } from 'vitest';
import {
  brokenBy,
  dependencyLayout,
  dependencyObject,
  dropScript,
  edgePath,
  mentions,
  textDependencies,
} from './dependencies';
import type { DbObject, Dependencies, ObjectKind, Relation } from './types';

describe('mentions', () => {
  it('reconnaît un identifiant, pas un morceau de mot', () => {
    expect(mentions('SELECT * FROM clients c', 'clients')).toBe(true);
    expect(mentions('select * from "Clients"', 'clients')).toBe(true);
    expect(mentions('FROM [dbo].[Clients]', 'Clients')).toBe(true);
    expect(mentions('from `ventes`.`clients`', 'clients')).toBe(true);
    expect(mentions('FROM clients_archive', 'clients')).toBe(false);
    expect(mentions('SELECT nb_clients FROM t', 'clients')).toBe(false);
    expect(mentions('FROM données', 'données')).toBe(true);
    expect(mentions('FROM donnéesx', 'données')).toBe(false);
  });

  it('ignore commentaires et chaînes', () => {
    expect(mentions("SELECT 'clients' FROM t -- clients\n", 'clients')).toBe(false);
    expect(mentions('SELECT 1 /* clients */ FROM t', 'clients')).toBe(false);
    expect(mentions("SELECT 'l''état' FROM clients", 'clients')).toBe(true);
  });
});

const obj = (name: string, kind: ObjectKind, parent?: string): DbObject => ({
  schema: 'app',
  name,
  kind,
  ...(parent ? { parent } : {}),
});

describe('textDependencies', () => {
  const objects: DbObject[] = [
    obj('clients', 'table'),
    obj('commandes', 'table'),
    obj('journal', 'table'),
    obj('v_clients', 'view'),
    obj('v_autres', 'view'),
    obj('trg_clients', 'trigger', 'clients'),
    obj('total', 'function'),
  ];
  const sources: Record<string, string> = {
    v_clients: 'CREATE VIEW v_clients AS SELECT nom FROM clients',
    v_autres: 'CREATE VIEW v_autres AS SELECT * FROM commandes -- clients',
    trg_clients:
      "CREATE TRIGGER trg_clients AFTER INSERT ON clients BEGIN INSERT INTO journal VALUES ('x'); END",
    total: 'CREATE FUNCTION total() RETURNS int AS SELECT count(*) FROM v_clients',
  };
  const relations: Relation[] = [
    {
      name: 'fk_commandes_clients',
      schema: 'app',
      table: 'commandes',
      columns: ['client'],
      refSchema: 'app',
      refTable: 'clients',
      refColumns: ['id'],
    },
  ];
  const io = {
    relations: async () => relations,
    objects: async (_schema: string, kind: ObjectKind) => objects.filter((o) => o.kind === kind),
    source: async (o: DbObject) => sources[o.name] ?? '',
  };
  const names = (list: Dependencies['uses']) => list.map((d) => `${d.kind}:${d.name}:${d.via}`);

  it('table : clés, vues et déclencheurs qui la nomment', async () => {
    const deps = await textDependencies(obj('clients', 'table'), io);
    expect(deps.uses).toEqual([]);
    expect(names(deps.usedBy)).toEqual([
      'table:commandes:foreign-key',
      'view:v_clients:code',
      'trigger:trg_clients:trigger',
    ]);
    expect(deps.usedBy[0].detail).toBe('fk_commandes_clients');
  });

  it('vue : ce que son code emploie, et ce qui l’emploie', async () => {
    const deps = await textDependencies(obj('v_clients', 'view'), io);
    expect(names(deps.uses)).toEqual(['table:clients:code']);
    expect(names(deps.usedBy)).toEqual(['function:total:code']);
  });

  it('déclencheur : sa table, puis les tables de son code', async () => {
    const deps = await textDependencies(obj('trg_clients', 'trigger', 'clients'), io);
    expect(names(deps.uses)).toEqual(['table:clients:trigger', 'table:journal:code']);
  });
});

describe('dependencyObject', () => {
  it('garde la signature d’une routine, pas le nom d’une clé', () => {
    expect(
      dependencyObject({
        schema: 's',
        name: 'f',
        kind: 'function',
        via: 'code',
        detail: '(integer)',
      }),
    ).toEqual({ schema: 's', name: 'f', kind: 'function', detail: '(integer)' });
    expect(
      dependencyObject({ schema: 's', name: 't', kind: 'table', via: 'foreign-key', detail: 'fk' }),
    ).toEqual({ schema: 's', name: 't', kind: 'table' });
  });
});

const deps: Dependencies = {
  uses: [{ schema: 'app', name: 'numeros', kind: 'sequence', via: 'default' }],
  usedBy: [
    { schema: 'app', name: 'commandes', kind: 'table', via: 'foreign-key', detail: 'fk_c' },
    { schema: 'app', name: 'v_clients', kind: 'view', via: 'code' },
    { schema: 'app', name: 'trg', kind: 'trigger', via: 'trigger', parent: 'clients' },
  ],
};

describe('dependencyLayout', () => {
  it('trois colonnes, objet centré, côtés centrés verticalement', () => {
    const layout = dependencyLayout(deps);
    const [center, ...rest] = layout.nodes;
    expect(center.side).toBe('center');
    const left = rest.filter((n) => n.side === 'uses');
    const right = rest.filter((n) => n.side === 'used-by');
    expect(left).toHaveLength(1);
    expect(right).toHaveLength(3);
    expect(left[0].x).toBeLessThan(center.x);
    expect(right[0].x).toBeGreaterThan(center.x);
    expect(left[0].y).toBe(center.y);
    expect(right[1].y).toBe(center.y);
    expect(layout.hidden).toEqual({ uses: 0, usedBy: 0 });
  });

  it('au plus `max` objets par côté', () => {
    const many: Dependencies = {
      uses: [],
      usedBy: Array.from({ length: 12 }, (_, i) => ({
        schema: 's',
        name: `v${i}`,
        kind: 'view' as const,
        via: 'code' as const,
      })),
    };
    const layout = dependencyLayout(many, 5);
    expect(layout.nodes).toHaveLength(6);
    expect(layout.hidden.usedBy).toBe(7);
  });

  it('courbes du dépendant vers ce dont il dépend', () => {
    const layout = dependencyLayout(deps);
    const center = layout.nodes[0];
    const left = layout.nodes.find((n) => n.side === 'uses')!;
    expect(edgePath(layout, left)).toMatch(new RegExp(`^M ${center.x} `));
  });
});

describe('dropScript', () => {
  const table = obj('clients', 'table');

  it('table : clés des autres tables d’abord', () => {
    expect(dropScript('sql-server', table, deps)).toEqual([
      'ALTER TABLE app.commandes DROP CONSTRAINT fk_c',
      'DROP TABLE app.clients',
    ]);
    expect(dropScript('mysql', table, deps)[0]).toBe(
      'ALTER TABLE app.commandes DROP FOREIGN KEY fk_c',
    );
  });

  it('CASCADE de PostgreSQL : rien avant', () => {
    expect(dropScript('postgres', table, deps, true)).toEqual(['DROP TABLE app.clients CASCADE']);
  });

  it('autres objets', () => {
    expect(dropScript('postgres', obj('trg', 'trigger', 'clients'), deps)).toEqual([
      'DROP TRIGGER trg ON app.clients',
    ]);
    expect(
      dropScript('postgres', { ...obj('total', 'function'), detail: '(integer)' }, deps),
    ).toEqual(['DROP FUNCTION app.total(integer)']);
    expect(dropScript('oracle', obj('PKG', 'package'), deps)).toEqual(['DROP PACKAGE "app".PKG']);
  });

  it('objets cassés par la suppression : ni clés ni déclencheurs', () => {
    expect(brokenBy(deps).map((d) => d.name)).toEqual(['v_clients']);
  });
});
