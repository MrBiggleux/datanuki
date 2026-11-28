import { describe, expect, it } from 'vitest';
import {
  bucketExpression,
  bucketFor,
  dataQuery,
  dateColumns,
  filterCondition,
  kindOf,
  nextOrder,
  parseDate,
  timelineQuery,
  valueLiteral,
  withPeriod,
  type DataView,
  type ValueKind,
} from './dataView';

const view: DataView = {
  object: { schema: 'HR', name: 'EMPLOYEES', kind: 'table' },
  where: "job_id LIKE 'IT%'",
  filters: [
    { id: 'a', column: 'SALARY', op: '>=', value: '5000' },
    { id: 'b', column: 'LAST_NAME', op: 'contains', value: '50%_' },
    { id: 'c', column: 'COMMISSION_PCT', op: 'null', off: true },
    {
      id: 'd',
      column: 'HIRE_DATE',
      op: 'between',
      value: '2020-01-01',
      value2: '2020-12-31 23:59:59',
    },
  ],
  order: [{ column: 'LAST_NAME', dir: 'desc' }],
};
const kinds = new Map<string, ValueKind>([
  ['salary', 'number'],
  ['last_name', 'text'],
  ['hire_date', 'date'],
]);

describe('feuille « Données »', () => {
  it('reconnaît la nature des colonnes', () => {
    expect(kindOf('NUMBER(8,2)')).toBe('number');
    expect(kindOf('timestamp with time zone')).toBe('date');
    expect(kindOf('interval day to second')).toBe('text');
    expect(kindOf('bit')).toBe('bool');
    expect(
      dateColumns([
        { name: 'A', dataType: 'DATE' },
        { name: 'B', dataType: 'VARCHAR2' },
      ]),
    ).toEqual(['A']);
  });

  it('écrit les littéraux selon la base', () => {
    expect(valueLiteral('oracle', 'number', '12.5')).toBe('12.5');
    expect(valueLiteral('oracle', 'number', 'abc')).toBe("'abc'");
    expect(valueLiteral('oracle', 'date', '2020-01-01')).toBe("DATE '2020-01-01'");
    expect(valueLiteral('oracle', 'date', '2020-01-01 10:30')).toBe(
      "TIMESTAMP '2020-01-01 10:30:00'",
    );
    expect(valueLiteral('postgres', 'date', '2020-01-01')).toBe("'2020-01-01'");
    expect(valueLiteral('sql-server', 'bool', 'true')).toBe('1');
    expect(valueLiteral('postgres', 'text', "O'Neil")).toBe("'O''Neil'");
  });

  it('écrit les conditions des filtres', () => {
    expect(
      filterCondition('postgres', { id: 'x', column: 'name', op: 'in', value: 'a, b;c' }, 'text'),
    ).toBe("name IN ('a', 'b', 'c')");
    expect(
      filterCondition('postgres', { id: 'x', column: 'n', op: 'contains', value: '' }, 'text'),
    ).toBeNull();
    expect(
      filterCondition(
        'sql-server',
        { id: 'x', column: 'Total', op: 'contains', value: '12' },
        'number',
      ),
    ).toBe("CAST(Total AS NVARCHAR(4000)) LIKE '%12%' ESCAPE '\\'");
    expect(
      filterCondition(
        'mysql',
        { id: 'x', column: 'd', op: 'between', value: '', value2: '2020-01-01' },
        'date',
      ),
    ).toBe("d <= '2020-01-01'");
  });

  it('construit la requête de la feuille', () => {
    expect(dataQuery('oracle', view, kinds, 1000)).toBe(
      "SELECT * FROM HR.EMPLOYEES WHERE (job_id LIKE 'IT%') AND SALARY >= 5000 AND LAST_NAME LIKE '%50\\%\\_%' ESCAPE '\\' AND HIRE_DATE BETWEEN DATE '2020-01-01' AND TIMESTAMP '2020-12-31 23:59:59' ORDER BY LAST_NAME DESC FETCH FIRST 1000 ROWS ONLY",
    );
    const bare = { ...view, where: '', filters: [], order: [] };
    expect(
      dataQuery(
        'sql-server',
        { ...bare, object: { schema: 'dbo', name: 'Orders', kind: 'table' } },
        kinds,
        50,
      ),
    ).toBe('SELECT TOP 50 * FROM dbo.Orders');
    expect(
      dataQuery(
        'postgres',
        { ...bare, object: { schema: 'public', name: 'orders', kind: 'table' } },
        kinds,
      ),
    ).toBe('SELECT * FROM public.orders');
  });

  it('trie par une colonne à la fois', () => {
    expect(nextOrder([], 'A')).toEqual([{ column: 'A', dir: 'asc' }]);
    expect(nextOrder([{ column: 'A', dir: 'asc' }], 'A')).toEqual([{ column: 'A', dir: 'desc' }]);
    expect(nextOrder([{ column: 'A', dir: 'desc' }], 'A')).toEqual([]);
    expect(nextOrder([{ column: 'A', dir: 'desc' }], 'B', 'desc')).toEqual([
      { column: 'B', dir: 'desc' },
    ]);
    expect(nextOrder([{ column: 'A', dir: 'desc' }], 'A', null)).toEqual([]);
  });

  it('prépare la frise temporelle', () => {
    expect(bucketFor(new Date(2020, 0, 1), new Date(2020, 0, 2))).toBe('hour');
    expect(bucketFor(new Date(2020, 0, 1), new Date(2020, 0, 1))).toBe('day');
    expect(bucketFor(new Date(2020, 0, 1), new Date(2020, 2, 1))).toBe('day');
    expect(bucketFor(new Date(2020, 0, 1), new Date(2021, 0, 1))).toBe('week');
    expect(bucketFor(new Date(2010, 0, 1), new Date(2020, 0, 1))).toBe('month');
    expect(bucketFor(new Date(1990, 0, 1), new Date(2020, 0, 1))).toBe('year');
    expect(bucketExpression('oracle', 'HIRE_DATE', 'month')).toBe("TRUNC(HIRE_DATE, 'MM')");
    expect(bucketExpression('sql-server', 'At', 'day')).toBe(
      'DATEADD(day, DATEDIFF(day, 0, At), 0)',
    );
    expect(bucketExpression('postgres', 'at', 'week')).toBe("date_trunc('week', at)");
    // La frise ne tient pas compte de son propre filtre de période.
    expect(timelineQuery('oracle', view, kinds, 'HIRE_DATE', 'year')).toBe(
      "SELECT TRUNC(HIRE_DATE, 'YYYY') AS period, COUNT(*) AS n FROM HR.EMPLOYEES WHERE (job_id LIKE 'IT%') AND SALARY >= 5000 AND LAST_NAME LIKE '%50\\%\\_%' ESCAPE '\\' AND HIRE_DATE IS NOT NULL GROUP BY TRUNC(HIRE_DATE, 'YYYY') ORDER BY 1",
    );
  });

  it('filtre la période choisie sur la frise', () => {
    const filters = withPeriod(
      view.filters,
      'HIRE_DATE',
      new Date(2021, 0, 1),
      new Date(2021, 2, 1),
      'month',
      'p',
    );
    expect(filters.filter((f) => f.column === 'HIRE_DATE')).toEqual([
      {
        id: 'p',
        column: 'HIRE_DATE',
        op: 'between',
        value: '2021-01-01',
        value2: '2021-03-31 23:59:59',
      },
    ]);
    expect(parseDate('2021-03-05 10:20:30')?.getHours()).toBe(10);
    expect(parseDate('x')).toBeNull();
  });
});
