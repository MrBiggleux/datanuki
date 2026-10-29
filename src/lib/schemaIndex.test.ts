import { describe, expect, it } from 'vitest';
import { withRelated } from './aiContext';
import { snapshotParts } from './schemaIndex';
import type { SchemaSnapshot } from './types';

const column = (name: string, primaryKey = false) => ({
  name,
  dataType: 'integer',
  nullable: !primaryKey,
  primaryKey,
});

describe('index du schéma pour l’IA', () => {
  const snapshot: SchemaSnapshot = {
    provider: 'postgres',
    schema: 'ventes',
    elapsed: 12,
    objects: [],
    tables: [
      { name: 'clients', kind: 'table', comment: 'Clients actifs', columns: [column('id', true)] },
      {
        name: 'commandes',
        kind: 'table',
        columns: [column('id', true), column('client_id')],
        design: {
          indexes: [
            { name: 'ix_client', columns: ['client_id'], unique: false, constraint: false },
          ],
          foreignKeys: [
            {
              name: 'fk_client',
              columns: ['client_id'],
              refSchema: 'ventes',
              refTable: 'clients',
              refColumns: ['id'],
              onDelete: 'no-action',
              onUpdate: 'no-action',
            },
          ],
          checks: [],
        },
      },
      { name: 'v_ca', kind: 'view', columns: [column('total')] },
    ],
  };

  it('instantané → tables, natures, clés étrangères et index', () => {
    const parts = snapshotParts(snapshot);
    expect(parts.tables.map((t) => [t.table, t.comment])).toEqual([
      ['clients', 'Clients actifs'],
      ['commandes', null],
      ['v_ca', null],
    ]);
    expect(parts.kinds).toEqual({ clients: 'table', commandes: 'table', v_ca: 'view' });
    expect(parts.relations).toEqual([
      {
        name: 'fk_client',
        schema: 'ventes',
        table: 'commandes',
        columns: ['client_id'],
        refSchema: 'ventes',
        refTable: 'clients',
        refColumns: ['id'],
      },
    ]);
    expect(Object.keys(parts.designs ?? {})).toEqual(['commandes']);
  });

  it('tables utiles complétées par les tables liées', () => {
    const { relations } = snapshotParts(snapshot);
    expect(withRelated(['clients'], relations)).toEqual(['clients', 'commandes']);
    expect(withRelated(['commandes'], relations)).toEqual(['commandes', 'clients']);
    expect(withRelated(['v_ca'], relations)).toEqual(['v_ca']);
  });
});
