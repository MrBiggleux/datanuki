import { describe, expect, it } from 'vitest';
import { batches, missingComments, parseComments } from './aiComments';
import { documentationScript, type DocumentedObject } from './ddl/documentation';
import type { ColumnInfo } from './types';

const col = (name: string, dataType: string, extra: Partial<ColumnInfo> = {}): ColumnInfo => ({
  name,
  dataType,
  nullable: true,
  primaryKey: false,
  ...extra,
});

const orders: DocumentedObject = {
  schema: 'shop',
  name: 'orders',
  kind: 'table',
  comment: null,
  columns: [
    col('id', 'int', { nullable: false, primaryKey: true }),
    col('total', 'decimal(12,2)', { comment: 'Montant TTC' }),
    col('status', 'varchar(20)'),
  ],
};
const totals: DocumentedObject = {
  schema: 'shop',
  name: 'order_totals',
  kind: 'view',
  comment: 'Totaux',
  columns: [col('month', 'char(7)')],
};

describe('commentaires proposés par l’IA', () => {
  it('rapportés aux tables et colonnes ; inconnus, doublons et inchangés écartés', () => {
    const read = parseComments(
      `Voici :
{"comments": [
  {"table": "shop.orders", "comment": "Commandes  des clients"},
  {"table": "ORDERS", "column": "STATUS", "comment": "État de la commande", "confidence": "low"},
  {"table": "orders", "column": "status", "comment": "doublon"},
  {"table": "shop.orders", "column": "total", "comment": "Montant TTC"},
  {"table": "shop.orders", "column": "ghost", "comment": "x"},
  {"table": "shop.invoices", "comment": "x"},
  {"table": "order_totals", "column": null, "comment": "Totaux par mois"}
], "note": "Deux tables."}`,
      [orders, totals],
    );
    expect(read?.unknown).toBe(2);
    expect(read?.note).toBe('Deux tables.');
    expect(
      read?.proposals.map((p) => [p.object.name, p.column, p.comment, p.current, p.low]),
    ).toEqual([
      ['orders', undefined, 'Commandes des clients', '', false],
      ['orders', 'status', 'État de la commande', '', true],
      ['order_totals', undefined, 'Totaux par mois', 'Totaux', false],
    ]);
    expect(parseComments('Rien à proposer.', [orders])).toBeNull();
  });

  it('lots et commentaires manquants', () => {
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(missingComments(orders)).toBe(3);
    expect(missingComments(totals)).toBe(1);
  });

  it('script : tables par alterTable (MySQL : MODIFY COLUMN), vues par COMMENT ON', () => {
    const changes = [
      { object: orders, comment: 'Commandes' },
      { object: orders, column: 'status', comment: 'État' },
      { object: totals, comment: 'Totaux par mois' },
      { object: totals, column: 'month', comment: 'Mois (AAAA-MM)' },
    ];
    expect(documentationScript('postgres', changes)).toEqual([
      "COMMENT ON TABLE shop.orders IS 'Commandes'",
      "COMMENT ON COLUMN shop.orders.status IS 'État'",
      "COMMENT ON VIEW shop.order_totals IS 'Totaux par mois'",
      "COMMENT ON COLUMN shop.order_totals.month IS 'Mois (AAAA-MM)'",
    ]);
    // MySQL : colonne redéfinie, table commentée ; pas de commentaire de vue.
    expect(documentationScript('mysql', changes)).toEqual([
      "ALTER TABLE shop.orders MODIFY COLUMN status varchar(20) COMMENT 'État'",
      "ALTER TABLE shop.orders COMMENT = 'Commandes'",
    ]);
    // SQL Server : commentaire existant de la vue modifié, pas ajouté.
    expect(documentationScript('sql-server', changes.slice(2))[0]).toMatch(
      /^EXEC sys\.sp_updateextendedproperty .*@level1type = N'VIEW'/,
    );
    expect(documentationScript('sqlite', changes)).toEqual([]);
  });
});
