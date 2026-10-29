import { describe, expect, it } from 'vitest';
import { changesText, parsePick, qualifiedParts, routinesText } from './aiModel';

const candidates = [
  { key: 'table:dbo.Customers', schema: 'dbo', name: 'Customers' },
  { key: 'table:dbo.Orders', schema: 'dbo', name: 'Orders' },
  { key: 'table:sales.Orders', schema: 'sales', name: 'Orders' },
  { key: 'function:dbo.OrderTotal', schema: 'dbo', name: 'OrderTotal' },
];

describe('sélection d’objets par l’IA', () => {
  it('noms qualifiés, entre crochets, ou seuls s’ils sont uniques', () => {
    const pick = parsePick(
      '{"objects": ["dbo.Customers", "[sales].[Orders]", "ordertotal", "Orders", "dbo.Invoices"], "namespace": "SalesModel", "note": " Les commandes. "}',
      candidates,
    );
    expect(pick).toEqual({
      keys: ['table:dbo.Customers', 'table:sales.Orders', 'function:dbo.OrderTotal'],
      // « Orders » seul : deux tables de ce nom, aucune n'est devinée.
      unknown: ['Orders', 'dbo.Invoices'],
      namespace: 'SalesModel',
      note: 'Les commandes.',
    });
  });

  it('JSON entouré de texte ou d’un bloc ; réponse illisible', () => {
    const pick = parsePick('Voici :\n```json\n{"objects": ["dbo.Orders"]}\n```', candidates);
    expect(pick?.keys).toEqual(['table:dbo.Orders']);
    expect(pick?.namespace).toBeUndefined();
    expect(parsePick('{"objects": ["x"], "namespace": "Mon modèle"}', candidates)?.namespace).toBe(
      undefined,
    );
    expect(parsePick('Je ne peux pas.', candidates)).toBeNull();
    expect(parsePick('{"tables": []}', candidates)).toBeNull();
  });
});

describe('textes envoyés', () => {
  it('fonctions et changements, un par ligne', () => {
    expect(
      routinesText([{ schema: 'dbo', name: 'OrderTotal', kind: 'function', detail: '(id int)' }]),
    ).toBe('dbo.OrderTotal (function) — (id int)');
    expect(
      changesText([
        { kind: 'property-removed', name: 'Customer', detail: 'Fax' },
        { kind: 'entity-added', name: 'Invoice' },
      ]),
    ).toBe('- property-removed Customer (Fax)\n- entity-added Invoice');
  });

  it('structures réunies, tables qualifiées par leur schéma', () => {
    const col = { name: 'id', dataType: 'int', nullable: false, primaryKey: true, default: null };
    const parts = qualifiedParts(
      [
        {
          schema: 'dbo',
          parts: {
            tables: [
              { table: 'Orders', columns: [col] },
              { table: 'Logs', columns: [col] },
            ],
            kinds: { Orders: 'table' },
            relations: [
              {
                name: 'fk',
                schema: 'dbo',
                table: 'Orders',
                columns: ['id'],
                refSchema: 'sales',
                refTable: 'Customers',
                refColumns: ['id'],
              },
            ],
          },
        },
      ],
      (_schema, table) => table !== 'Logs',
    );
    expect(parts.tables.map((t) => t.table)).toEqual(['dbo.Orders']);
    expect(parts.kinds).toEqual({ 'dbo.Orders': 'table' });
    expect(parts.relations[0]).toMatchObject({ table: 'dbo.Orders', refTable: 'sales.Customers' });
  });
});
