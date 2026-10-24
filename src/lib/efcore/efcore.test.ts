import { describe, expect, it } from 'vitest';
import type { EdmTable } from '../edmx/model';
import type { ColumnInfo, Relation } from '../types';
import { clrType, csIdentifier, pascal } from './csharp';
import { scaffoldEfCore, type EfCoreOptions } from './scaffold';

const col = (name: string, dataType: string, extra: Partial<ColumnInfo> = {}): ColumnInfo => ({
  name,
  dataType,
  nullable: true,
  primaryKey: false,
  default: null,
  ...extra,
});
const options: EfCoreOptions = {
  namespace: 'Ventes.Data',
  context: 'VentesContext',
  provider: 'postgres',
  pluralize: true,
  databaseNames: false,
  nullableReferences: true,
};
const customers: EdmTable = {
  schema: 'public',
  name: 'customers',
  kind: 'table',
  columns: [
    col('id', 'integer', { nullable: false, primaryKey: true }),
    col('full_name', 'character varying(80)', { nullable: false }),
  ],
};
const orders: EdmTable = {
  schema: 'public',
  name: 'orders',
  kind: 'table',
  columns: [
    col('id', 'integer', { nullable: false, primaryKey: true }),
    col('customer_id', 'integer', { nullable: false }),
    col('ordered_at', 'timestamp without time zone'),
  ],
};
const fk: Relation = {
  name: 'orders_customer_id_fkey',
  schema: 'public',
  table: 'orders',
  columns: ['customer_id'],
  refSchema: 'public',
  refTable: 'customers',
  refColumns: ['id'],
};
const file = (files: { name: string; text: string }[], name: string) =>
  files.find((f) => f.name === name)!.text;

describe('noms et types C#', () => {
  it('PascalCase comme dotnet ef, identifiants valides', () => {
    expect(pascal('order_items')).toBe('OrderItems');
    expect(pascal('CUSTOMER_ID')).toBe('CustomerId');
    expect(pascal('CustomerID')).toBe('CustomerID');
    expect(pascal('2fa code')).toBe('_2faCode');
    expect(csIdentifier('class')).toBe('@class');
  });

  it('types CLR selon le fournisseur', () => {
    expect(clrType('postgres', 'text[]').name).toBe('string[]');
    expect(clrType('postgres', 'timestamp with time zone').name).toBe('DateTime');
    expect(clrType('sql-server', 'date').name).toBe('DateOnly');
    expect(clrType('oracle', 'DATE').name).toBe('DateTime');
    expect(clrType('sql-server', 'timestamp').name).toBe('byte[]');
    expect(clrType('mysql', 'tinyint(1)').name).toBe('bool');
  });
});

describe('code EF Core', () => {
  it('entités, navigations et contexte en Fluent API', () => {
    const { files, notes } = scaffoldEfCore([customers, orders], [fk], [], options);
    expect(files.map((f) => f.name)).toEqual(['Customer.cs', 'Order.cs', 'VentesContext.cs']);
    const customer = file(files, 'Customer.cs');
    expect(customer).toContain('namespace Ventes.Data;');
    expect(customer).toContain('public string FullName { get; set; } = null!;');
    expect(customer).toContain(
      'public virtual ICollection<Order> Orders { get; set; } = new List<Order>();',
    );
    expect(file(files, 'Order.cs')).toContain(
      'public virtual Customer Customer { get; set; } = null!;',
    );
    const context = file(files, 'VentesContext.cs');
    expect(context).toContain('public virtual DbSet<Customer> Customers { get; set; } = null!;');
    expect(context).toContain('entity.ToTable("orders", "public");');
    expect(context).toContain('.HasColumnType("timestamp without time zone")');
    expect(context).toContain(
      'entity.HasOne(d => d.Customer).WithMany(p => p.Orders)\n                .HasForeignKey(d => d.CustomerId)',
    );
    expect(notes).toContainEqual({ kind: 'relation', name: 'orders_customer_id_fkey' });
  });

  it('noms de la base, sans types référence nullables', () => {
    const { files } = scaffoldEfCore([customers], [], [], {
      ...options,
      databaseNames: true,
      nullableReferences: false,
    });
    expect(files[0].name).toBe('customers.cs');
    expect(files[0].text).toContain('public string full_name { get; set; }\n');
    expect(file(files, 'VentesContext.cs')).toContain('.IsRequired()');
  });

  it('fonctions et procédures : requêtes interpolées, sorties ignorées', () => {
    const { files, notes } = scaffoldEfCore(
      [],
      [],
      [
        {
          schema: 'public',
          name: 'labels',
          kind: 'function',
          parameters: [{ name: 'p', dataType: 'text', mode: 'in' }],
          columns: [col('id', 'integer'), col('label', 'text')],
        },
        {
          schema: 'public',
          name: 'count_rows',
          kind: 'procedure',
          parameters: [{ name: 'n', dataType: 'integer', mode: 'out' }],
          columns: [],
        },
      ],
      options,
    );
    const functions = file(files, 'VentesContext.Functions.cs');
    expect(functions).toContain('public IQueryable<LabelsResult> Labels(string? p)');
    expect(functions).toContain('$"SELECT * FROM public.labels({p})"');
    expect(file(files, 'LabelsResult.cs')).toContain('[Column("label")]');
    expect(notes).toContainEqual({ kind: 'routine-skipped', name: 'count_rows', detail: 'out' });
  });
});
