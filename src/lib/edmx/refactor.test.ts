import { describe, expect, it } from 'vitest';
import type { ColumnInfo, Relation } from '../types';
import {
  designerDiagrams,
  edmxSummary,
  generateEdmx,
  updateEdmx,
  type EdmRoutine,
  type EdmTable,
  type EdmxOptions,
} from './edmx';
import { applyModelChanges, checkModelChange, parseModelChanges } from './refactor';

const col = (name: string, dataType: string, extra: Partial<ColumnInfo> = {}): ColumnInfo => ({
  name,
  dataType,
  nullable: true,
  primaryKey: false,
  default: null,
  ...extra,
});

const customers: EdmTable = {
  schema: 'dbo',
  name: 'customers',
  kind: 'table',
  columns: [
    col('id', 'int', { nullable: false, primaryKey: true }),
    col('full_name', 'nvarchar(100)', { nullable: false }),
  ],
};
const orders: EdmTable = {
  schema: 'dbo',
  name: 'orders',
  kind: 'table',
  columns: [
    col('id', 'int', { nullable: false, primaryKey: true }),
    col('billing_id', 'int', { nullable: false }),
    col('shipping_id', 'int'),
    col('version', 'timestamp', { nullable: false }),
  ],
};
const fk = (name: string, column: string): Relation => ({
  name,
  schema: 'dbo',
  table: 'orders',
  columns: [column],
  refSchema: 'dbo',
  refTable: 'customers',
  refColumns: ['id'],
});
const relations = [fk('fk_billing', 'billing_id'), fk('fk_shipping', 'shipping_id')];
const report: EdmRoutine = {
  schema: 'dbo',
  name: 'customer_orders',
  kind: 'function',
  parameters: [{ name: '@id', dataType: 'int', mode: 'in' }],
  columns: [col('id', 'int', { nullable: false })],
};
const options: EdmxOptions = {
  namespace: 'ShopModel',
  container: 'ShopEntities',
  provider: 'sql-server',
  providerName: 'System.Data.SqlClient',
  providerManifestToken: '2012',
  pluralize: true,
};
const base = generateEdmx([customers, orders], relations, options, new Map(), [report]).xml;
const summary = (xml: string) => edmxSummary(xml).split('\n');

describe('modifications du modèle conceptuel', () => {
  it('le modèle de départ : noms de la base, navigations numérotées', () => {
    const lines = summary(base);
    expect(lines).toContain('Entity customer (set customers) maps dbo.customers');
    expect(lines).toContain('  navigation customer → customer (1)');
    expect(lines).toContain('  navigation customer1 → customer (0..1)');
  });

  it('renommages : entité, ensemble, propriétés, navigations, import ; concurrence', () => {
    const { xml, results } = applyModelChanges(base, [
      { kind: 'rename-entity', target: 'customer', name: 'Customer' },
      { kind: 'rename-entity', target: 'order', name: 'Order' },
      { kind: 'rename-set', target: 'customers', name: 'Customers' },
      // Entité désignée par son nouveau nom : retrouvée par l'ancien.
      { kind: 'rename-property', entity: 'Customer', target: 'id', name: 'Id' },
      { kind: 'rename-property', entity: 'order', target: 'billing_id', name: 'BillingId' },
      { kind: 'rename-navigation', entity: 'order', target: 'customer', name: 'Billing' },
      { kind: 'rename-navigation', entity: 'order', target: 'customer1', name: 'Shipping' },
      { kind: 'rename-function', target: 'customer_orders', name: 'CustomerOrders' },
      { kind: 'concurrency', entity: 'order', target: 'version' },
    ]);
    expect(results.filter((r) => r.error)).toEqual([]);
    const lines = summary(xml);
    expect(lines).toContain('Entity Customer (set Customers) maps dbo.customers');
    expect(lines).toContain('  Id Int32 not null, column id');
    expect(lines).toContain('  key: Id');
    expect(lines).toContain('  BillingId Int32 not null, column billing_id');
    expect(lines).toContain('  navigation Billing → Customer (1)');
    expect(lines).toContain('  navigation Shipping → Customer (0..1)');
    expect(lines).toContain('  version Binary(8) not null, concurrency');
    expect(lines.find((l) => l.startsWith('Association fk_billing'))).toBe(
      'Association fk_billing: Customer (1) — Order (*), Order.BillingId → Customer.Id',
    );
    expect(lines.find((l) => l.startsWith('Function import'))).toMatch(
      /^Function import CustomerOrders\(/,
    );
    // Références qualifiées et correspondances suivies.
    expect(xml).toContain('<EntitySet Name="Customers" EntityType="Self.Customer" />');
    expect(xml).toContain('<End Role="customer" EntitySet="Customers" />');
    expect(xml).toContain('<EntitySetMapping Name="Customers">');
    expect(xml).toContain('<EntityTypeMapping TypeName="ShopModel.Customer">');
    expect(xml).toContain('<ScalarProperty Name="Id" ColumnName="id" />');
    expect(xml).toContain('<FunctionImportMapping FunctionImportName="CustomerOrders"');
    // Diagramme du concepteur : formes des entités renommées.
    expect([...designerDiagrams(xml)[0].shapes.keys()].sort()).toEqual(['Customer', 'Order']);
    // Tables, colonnes et modèle de stockage inchangés.
    const store = (x: string) =>
      x.slice(x.indexOf('<edmx:StorageModels>'), x.indexOf('</edmx:StorageModels>'));
    expect(store(xml)).toBe(store(base));
  });

  it('une mise à jour depuis la base garde les noms choisis', () => {
    const renamed = applyModelChanges(base, [
      { kind: 'rename-entity', target: 'order', name: 'Order' },
      { kind: 'rename-property', entity: 'order', target: 'billing_id', name: 'BillingId' },
      { kind: 'rename-navigation', entity: 'order', target: 'customer1', name: 'Shipping' },
      { kind: 'concurrency', entity: 'order', target: 'version' },
    ]).xml;
    const updated = updateEdmx(renamed, [customers, orders], relations, options, new Map(), [
      report,
    ]);
    expect(updated.changes).toEqual([]);
    expect(updated.xml).toBe(renamed);
  });

  it('refus : nom invalide, mot réservé, déjà pris, nom du type, introuvable, inchangé', () => {
    const check = (change: Parameters<typeof checkModelChange>[1]) =>
      checkModelChange(base, change);
    expect(check({ kind: 'rename-entity', target: 'customer', name: 'Mon client' })).toBe(
      'invalid-name',
    );
    expect(check({ kind: 'rename-entity', target: 'customer', name: 'class' })).toBe('keyword');
    expect(check({ kind: 'rename-entity', target: 'customer', name: 'Order' })).toBe('taken');
    expect(check({ kind: 'rename-set', target: 'customers', name: 'Orders' })).toBe('taken');
    expect(check({ kind: 'rename-set', target: 'customers', name: 'fk_billing' })).toBe('taken');
    expect(
      check({ kind: 'rename-property', entity: 'order', target: 'billing_id', name: 'Customer' }),
    ).toBe('taken');
    expect(
      check({ kind: 'rename-property', entity: 'order', target: 'billing_id', name: 'order' }),
    ).toBe('same-as-type');
    expect(check({ kind: 'rename-entity', target: 'order', name: 'Version' })).toBe('same-as-type');
    expect(check({ kind: 'rename-property', entity: 'order', target: 'nope', name: 'X' })).toBe(
      'not-found',
    );
    expect(check({ kind: 'rename-navigation', entity: 'ghost', target: 'x', name: 'X' })).toBe(
      'not-found',
    );
    expect(
      check({ kind: 'rename-function', target: 'customer_orders', name: 'customer_orders' }),
    ).toBe('unchanged');
    // Casse seule : permis (le nom n'entre en conflit qu'avec lui-même).
    expect(check({ kind: 'rename-entity', target: 'customer', name: 'Customer' })).toBeUndefined();
  });

  it('les modifications refusées sont ignorées, les autres appliquées', () => {
    const { xml, results } = applyModelChanges(base, [
      { kind: 'rename-entity', target: 'customer', name: 'class' },
      { kind: 'rename-set', target: 'orders', name: 'Orders' },
    ]);
    expect(results.map((r) => r.error)).toEqual(['keyword', undefined]);
    expect(xml).toContain('<EntityType Name="customer">');
    expect(xml).toContain('<EntitySetMapping Name="Orders">');
  });

  it('diagrammes rangés dans le fichier .edmx.diagram : réécrit avec les entités renommées', () => {
    const start = base.indexOf('<Diagrams>');
    const end = base.indexOf('</Diagrams>') + '</Diagrams>'.length;
    const edmx = `${base.slice(0, start)}<Diagrams></Diagrams>${base.slice(end)}`;
    const diagramXml = `<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx Version="3.0" xmlns:edmx="http://schemas.microsoft.com/ado/2009/11/edmx">
  <edmx:Designer xmlns="http://schemas.microsoft.com/ado/2009/11/edmx">
    ${base.slice(start, end)}
  </edmx:Designer>
</edmx:Edmx>
`;
    const out = applyModelChanges(
      edmx,
      [{ kind: 'rename-entity', target: 'customer', name: 'Customer' }],
      diagramXml,
    );
    expect(out.diagramXml).toContain('EntityType="ShopModel.Customer"');
    expect(out.diagramXml).not.toContain('EntityType="ShopModel.customer"');
    // Sans entité renommée, le fichier des diagrammes reste tel quel.
    expect(
      applyModelChanges(
        edmx,
        [{ kind: 'rename-set', target: 'orders', name: 'Orders' }],
        diagramXml,
      ).diagramXml,
    ).toBeUndefined();
  });
});

describe('modifications proposées par l’IA', () => {
  it('JSON lu, entrées incomplètes écartées', () => {
    const read = parseModelChanges(`Voici :
\`\`\`json
{"changes": [
  {"kind": "rename-entity", "target": "customer", "name": "Customer", "reason": "PascalCase"},
  {"kind": "rename-property", "target": "id", "name": "Id"},
  {"kind": "concurrency", "entity": "order", "target": "version", "name": "ignoré"},
  {"kind": "drop-table", "target": "orders"},
  {"kind": "rename-set", "target": "customers"}
], "note": "Noms C#."}
\`\`\``);
    expect(read).toEqual({
      changes: [
        { kind: 'rename-entity', target: 'customer', name: 'Customer', reason: 'PascalCase' },
        { kind: 'concurrency', entity: 'order', target: 'version', reason: undefined },
      ],
      note: 'Noms C#.',
    });
    expect(parseModelChanges('Aucune.')).toBeNull();
    expect(parseModelChanges('{"note": "rien"}')).toBeNull();
  });
});
