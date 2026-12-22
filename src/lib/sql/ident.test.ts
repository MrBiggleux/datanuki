import { describe, expect, it } from 'vitest';
import { catalogName, qualifiedName, quoteIdent, schemaIdent, selectTop } from './ident';

describe('quoteIdent', () => {
  it('guillemets seulement si nécessaire', () => {
    expect(quoteIdent('postgres', 'orders')).toBe('orders');
    expect(quoteIdent('postgres', 'Orders')).toBe('"Orders"');
    expect(quoteIdent('oracle', 'EMPLOYEES')).toBe('EMPLOYEES');
    expect(quoteIdent('oracle', 'Employees')).toBe('"Employees"');
    expect(quoteIdent('sql-server', 'Order Details')).toBe('[Order Details]');
    expect(quoteIdent('sqlite', 'a"b')).toBe('"a""b"');
    expect(quoteIdent('mysql', 'order details')).toBe('`order details`');
    expect(quoteIdent('mariadb', 'a`b')).toBe('`a``b`');
    expect(quoteIdent('mysql', 'Orders')).toBe('Orders');
  });

  it('mots réservés toujours entre délimiteurs', () => {
    expect(quoteIdent('sql-server', 'Exists')).toBe('[Exists]');
    expect(quoteIdent('sql-server', 'Key')).toBe('[Key]');
    expect(quoteIdent('oracle', 'LEVEL')).toBe('"LEVEL"');
    expect(quoteIdent('postgres', 'user')).toBe('"user"');
    expect(quoteIdent('mysql', 'range')).toBe('`range`');
    expect(quoteIdent('sql-server', 'Existing')).toBe('Existing');
  });

  it('noms qualifiés et SELECT limités', () => {
    expect(qualifiedName('sqlite', { schema: 'main', name: 'orders' })).toBe('orders');
    expect(qualifiedName('duckdb', { schema: 'main', name: 'ventes' })).toBe('ventes');
    expect(qualifiedName('mysql', { schema: 'boutique', name: 'orders' })).toBe('boutique.orders');
    expect(selectTop('mysql', 'boutique.orders', 10)).toBe(
      'SELECT *\nFROM boutique.orders\nLIMIT 10',
    );
    expect(qualifiedName('sql-server', { schema: 'dbo', name: 'Orders' })).toBe('dbo.Orders');
    // Script sans schéma : celui de la session qui l'exécute.
    expect(qualifiedName('sql-server', { schema: '', name: 'Orders' })).toBe('Orders');
    expect(selectTop('sql-server', 'dbo.Orders', 100)).toBe('SELECT TOP 100 *\nFROM dbo.Orders');
    expect(selectTop('oracle', 'HR.EMPLOYEES', 5)).toContain('FETCH FIRST 5 ROWS ONLY');
    // Salesforce : objets sans schéma ni délimiteurs, FIELDS(ALL) au plus 200 lignes.
    expect(qualifiedName('salesforce', { schema: 'Salesforce', name: 'Account' })).toBe('Account');
    expect(quoteIdent('salesforce', 'Group')).toBe('Group');
    expect(selectTop('salesforce', 'Account', 1000)).toBe(
      'SELECT FIELDS(ALL)\nFROM Account\nLIMIT 200',
    );
  });
});

describe('catalogName', () => {
  it('nom écrit dans une requête → nom du catalogue', () => {
    const known = ['CUSTOMERS', 'Order Lines'];
    expect(catalogName('customers', 'oracle', known)).toBe('CUSTOMERS');
    expect(catalogName('Customers', 'postgres', ['customers'])).toBe('customers');
    // Inconnue de l'auto-complétion : casse de la base.
    expect(catalogName('employees', 'oracle')).toBe('EMPLOYEES');
    expect(catalogName('EMPLOYEES', 'postgres')).toBe('employees');
    expect(catalogName('Employees', 'sql-server')).toBe('Employees');
    // Délimité : tel quel.
    expect(catalogName('"Clients"', 'oracle', known)).toBe('Clients');
    expect(catalogName('[Order Lines]', 'sql-server')).toBe('Order Lines');
    expect(catalogName('`order lines`', 'mysql')).toBe('order lines');
  });
});

describe('bases attachées à DuckDB (`base.schéma`)', () => {
  it('écrit la base et le schéma en deux noms', () => {
    expect(schemaIdent('duckdb', 'ventes.public')).toBe('ventes.public');
    expect(schemaIdent('duckdb', 'ma base.public')).toBe('"ma base".public');
    expect(qualifiedName('duckdb', { schema: 'ventes.public', name: 'clients' })).toBe(
      'ventes.public.clients',
    );
    expect(qualifiedName('duckdb', { schema: 'stock.main', name: 'lignes de vente' })).toBe(
      'stock.main."lignes de vente"',
    );
    // Schéma de la base courante : comme avant.
    expect(qualifiedName('duckdb', { schema: 'main', name: 'clients' })).toBe('clients');
    // Les autres bases ne découpent pas un nom qui contient un point.
    expect(schemaIdent('postgres', 'a.b')).toBe('"a.b"');
  });
});
