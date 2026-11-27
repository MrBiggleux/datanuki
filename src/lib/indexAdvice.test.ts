import { describe, expect, it } from 'vitest';
import {
  filterColumns,
  indexName,
  indexScript,
  planIndexSuggestions,
  planTable,
  singleTableWhere,
} from './indexAdvice';
import type { Plan } from './types';

describe('index suggérés', () => {
  it('lit les colonnes comparées à une valeur', () => {
    expect(filterColumns("((status)::text = 'shipped'::text) AND (total > 100)")).toEqual({
      equality: ['status'],
      range: ['total'],
    });
    expect(
      filterColumns(`"STATUS"='X' AND "HIRE_DATE">=TO_DATE(' 2020-01-01', 'yyyy-mm-dd')`),
    ).toEqual({
      equality: ['STATUS'],
      range: ['HIRE_DATE'],
    });
    expect(filterColumns('[Shop].[dbo].[Orders].[Total]>(10)')).toEqual({
      equality: [],
      range: ['Total'],
    });
    // Comparaison entre colonnes (jointure) et LIKE '%…' : pas d'index utile.
    expect(filterColumns("(o.customer_id = c.id) AND (name LIKE '%x')")).toEqual({
      equality: [],
      range: [],
    });
    expect(filterColumns('(customer_id = $1) AND (kind IN (1, 2))').equality).toEqual([
      'customer_id',
      'kind',
    ]);
  });

  it('nomme et écrit l’index selon la base', () => {
    expect(indexName('oracle', 'EMPLOYEES', ['DEPARTMENT_ID', 'HIRE_DATE', 'STATUS'])).toBe(
      'IX_EMPLOYEES_DEPARTMENT_ID_HIR',
    );
    expect(
      indexScript('sql-server', {
        schema: 'dbo',
        table: 'Orders',
        columns: ['Status', 'Total'],
        include: ['CustomerId'],
      }),
    ).toBe(
      'CREATE NONCLUSTERED INDEX ix_orders_status_total ON dbo.Orders (Status, Total) INCLUDE (CustomerId);',
    );
    expect(
      indexScript('postgres', {
        schema: 'public',
        table: 'orders',
        columns: ['status'],
        include: [],
      }),
    ).toBe('CREATE INDEX ix_orders_status ON public.orders (status);');
    expect(planTable('dbo.Orders · PK_Orders', 'x')).toEqual({ schema: 'dbo', table: 'Orders' });
    expect(planTable('orders', 'public')).toEqual({ schema: 'public', table: 'orders' });
  });

  it('lit le WHERE d’une requête sur une seule table', () => {
    expect(
      singleTableWhere("SELECT * FROM main.orders o WHERE o.status = 'x' ORDER BY id"),
    ).toEqual({
      table: 'orders',
      where: "o.status = 'x' ",
    });
    expect(singleTableWhere('SELECT * FROM a JOIN b ON a.id = b.id WHERE a.x = 1')).toBeNull();
    expect(singleTableWhere('SELECT * FROM a, b WHERE a.x = 1')).toBeNull();
    const plan: Plan = {
      raw: '',
      format: 'text',
      analyzed: false,
      root: { id: 0, operation: 'SCAN', object: 'orders', warnings: [{ kind: 'full-scan' }] },
    };
    expect(
      planIndexSuggestions(
        plan,
        'sqlite',
        'main',
        "SELECT * FROM orders WHERE status = 'x' AND total > 3",
      )[0]?.script,
    ).toBe('CREATE INDEX ix_orders_status_total ON orders (status, total);');
  });

  it('propose les index de la base puis ceux des parcours complets filtrés', () => {
    const plan: Plan = {
      raw: '',
      format: 'json',
      analyzed: false,
      missingIndexes: [
        {
          schema: 'dbo',
          table: 'Orders',
          equality: ['Status'],
          inequality: [],
          include: [],
          impact: 80,
        },
      ],
      root: {
        id: 0,
        operation: 'SELECT',
        children: [
          {
            id: 1,
            operation: 'Clustered Index Scan',
            object: 'dbo.Orders · PK_Orders',
            details: ["Predicate: [Status]=N'new'"],
            warnings: [{ kind: 'full-scan' }],
          },
          {
            id: 2,
            operation: 'Table Scan',
            object: 'dbo.Lines',
            details: ['Predicate: [Qty]>(3)'],
            warnings: [{ kind: 'full-scan' }],
          },
        ],
      },
    };
    const suggestions = planIndexSuggestions(plan, 'sql-server', 'dbo');
    expect(suggestions.map((s) => [s.table, s.columns, s.source])).toEqual([
      ['Orders', ['Status'], 'database'],
      ['Lines', ['Qty'], 'filter'],
    ]);
  });
});
