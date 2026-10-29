import { describe, expect, it } from 'vitest';
import { linkValues, lookupStatement, resultLinks } from './foreignKeys';
import type { ColumnMeta, Relation } from './types';

const col = (name: string, kind: ColumnMeta['kind'] = 'number'): ColumnMeta => ({
  name,
  typeName: kind === 'number' ? 'int' : 'varchar',
  kind,
});

const relation = (table: string, columns: string[], refTable: string, refColumns: string[]) =>
  ({
    name: `fk_${table}_${refTable}`,
    schema: 'dbo',
    table,
    columns,
    refSchema: 'dbo',
    refTable,
    refColumns,
  }) as Relation;

const toShop = relation('Bien', ['BoutiqueID'], 'Boutique', ['ID']);
const toBrand = relation('Bien', ['MarqueID'], 'Marque', ['ID']);
const composite = relation('Ligne', ['CommandeID', 'Version'], 'Commande', ['ID', 'Version']);

describe('enregistrements liés', () => {
  it('repère les colonnes clés étrangères des tables de la requête', () => {
    const columns = [col('ID'), col('Nom', 'text'), col('boutiqueid'), col('Prix')];
    const links = resultLinks(columns, [{ schema: null, table: 'BIEN' }], [toShop, toBrand], 'dbo');
    expect(Object.keys(links)).toEqual(['2']);
    expect(links[2].relation.refTable).toBe('Boutique');
    // Autre schéma, autre table : rien.
    expect(resultLinks(columns, [{ schema: 'ventes', table: 'Bien' }], [toShop], 'dbo')).toEqual(
      {},
    );
  });

  it('clé sur plusieurs colonnes : toutes présentes ; nom en double ignoré', () => {
    const columns = [col('CommandeID'), col('Version'), col('Qte')];
    const links = resultLinks(columns, [{ schema: 'dbo', table: 'Ligne' }], [composite], 'dbo');
    expect(links[0].columns).toEqual([0, 1]);
    expect(links[1]).toBe(links[0]);
    expect(
      resultLinks(
        [col('CommandeID'), col('Qte')],
        [{ schema: 'dbo', table: 'Ligne' }],
        [composite],
        'dbo',
      ),
    ).toEqual({});
    expect(
      resultLinks(
        [col('BoutiqueID'), col('BoutiqueID')],
        [{ schema: null, table: 'Bien' }],
        [toShop],
        'dbo',
      ),
    ).toEqual({});
  });

  it('valeurs de la clé ; une valeur vide : pas de lien', () => {
    const link = { relation: composite, columns: [0, 1] };
    expect(linkValues(link, [12, 3, 5])).toEqual([12, 3]);
    expect(linkValues(link, [12, null, 5])).toBeNull();
  });

  it('requête de l’enregistrement lié, selon la base', () => {
    expect(lookupStatement('sql-server', toShop, [7], [col('BoutiqueID')])).toBe(
      'SELECT * FROM dbo.Boutique WHERE ID = 7',
    );
    expect(
      lookupStatement(
        'postgres',
        relation('t', ['code'], 'pays', ['code']),
        ["l'X"],
        [col('code', 'text')],
      ),
    ).toBe("SELECT * FROM dbo.pays WHERE code = 'l''X'");
    expect(lookupStatement('sql-server', composite, [1, 2], [col('a'), col('b')])).toBe(
      'SELECT * FROM dbo.Commande WHERE ID = 1 AND Version = 2',
    );
    expect(
      lookupStatement(
        'salesforce',
        relation('Contact', ['AccountId'], 'Account', ['Id']),
        ['001A'],
        [col('AccountId', 'text')],
      ),
    ).toBe("SELECT FIELDS(ALL) FROM Account WHERE Id = '001A' LIMIT 1");
  });
});
