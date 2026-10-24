import initSqlJs, { type Database } from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { callStatements, type Argument } from '../ddl/routine';
import { DEMO_DATABASES, type DemoDatabase, type DemoObject } from './demoData';
import {
  argumentValues,
  procedureCall,
  registerFunctions,
  splitArguments,
  substitute,
  withFunctionCalls,
} from './demoRoutines';

const database = (id: string) => DEMO_DATABASES.find((d) => d.connection.id === id)!;
const routine = (demo: DemoDatabase, name: string) => demo.extra.find((o) => o.name === name)!;

/** Appel généré par la fenêtre d'exécution, avec ces valeurs (texte, nombre). */
const calls = (demo: DemoDatabase, object: DemoObject, values: string[]) => {
  let index = 0;
  const args: Argument[] = (object.params ?? []).map((parameter) => ({
    parameter,
    value: parameter.mode === 'return' ? '' : (values[index++] ?? ''),
    isNull: false,
    raw: false,
  }));
  return callStatements(demo.connection.provider, object, args);
};

let SQL: Awaited<ReturnType<typeof initSqlJs>>;
beforeAll(async () => {
  SQL = await initSqlJs();
});

/** Base sql.js de la démonstration, fonctions déclarées. */
function open(demo: DemoDatabase): Database {
  const db = new SQL.Database();
  const { schema, rows } = demo.script();
  db.exec(schema);
  for (const [sql, values] of rows) {
    const stmt = db.prepare(sql);
    for (const row of values) stmt.run(row as never);
    stmt.free();
  }
  registerFunctions(db, demo.extra);
  return db;
}

/** Instruction exécutée comme la démonstration : procédure émulée, sinon requête. */
function run(db: Database, demo: DemoDatabase, sql: string) {
  const call = procedureCall(sql, demo.extra);
  if (!call) return db.exec(withFunctionCalls(sql, demo.extra));
  return call.routine.run!.sql.flatMap((s) => db.exec(substitute(call.routine, s, call.values)));
}

describe('appels des routines de démonstration', () => {
  it('découpe les arguments aux virgules de premier niveau', () => {
    expect(splitArguments("1, 'a, b', f(2, 3)")).toEqual(['1', "'a, b'", 'f(2, 3)']);
    expect(splitArguments('')).toEqual([]);
  });

  it('range les arguments nommés dans l’ordre des paramètres', () => {
    const hr = database('demo-oracle');
    const history = routine(hr, 'ADD_JOB_HISTORY');
    expect(argumentValues(history, ["P_JOB_ID => 'IT'", 'P_EMP_ID => 100'])).toEqual([
      '100',
      'NULL',
      'NULL',
      "'IT'",
      'NULL',
    ]);
    const report = routine(database('demo-sqlserver'), 'usp_MonthlyReport');
    expect(argumentValues(report, ["@Month = '2026-03'"])).toEqual(["'2026-03'"]);
    expect(argumentValues(report, ['@m OUTPUT'])).toEqual(['NULL']);
  });

  it('reconnaît les appels de procédure de chaque base', () => {
    const pg = database('demo-postgres');
    expect(procedureCall("CALL public.archive_orders(before => '2026-01-01')", pg.extra)).toEqual({
      routine: routine(pg, 'archive_orders'),
      values: ["'2026-01-01'"],
    });
    const ms = database('demo-sqlserver');
    expect(
      procedureCall("EXEC dbo.usp_MonthlyReport @Month = '2026-03';", ms.extra)?.values,
    ).toEqual(["'2026-03'"]);
    const hr = database('demo-oracle');
    expect(procedureCall('BEGIN\n  HR.SECURE_DML;\nEND;', hr.extra)?.routine.name).toBe(
      'SECURE_DML',
    );
    expect(procedureCall('SELECT 1', pg.extra)).toBeNull();
  });

  it('ramène les fonctions à SQLite, dans un FROM ou non', () => {
    const pg = database('demo-postgres');
    expect(withFunctionCalls('SELECT * FROM public.order_total(p_order => 12)', pg.extra)).toBe(
      'SELECT * FROM (SELECT order_total(12) AS order_total)',
    );
    expect(withFunctionCalls('SELECT id, order_total(id) FROM orders', pg.extra)).toBe(
      'SELECT id, order_total(id) FROM orders',
    );
    expect(withFunctionCalls('SELECT * FROM "public"."customer_orders"(3)', pg.extra)).toBe(
      'SELECT * FROM (SELECT id, ordered_at, status, total FROM orders WHERE customer_id = (3))',
    );
  });
});

describe('exécution des routines de démonstration (sql.js)', () => {
  it('PostgreSQL : fonctions et procédure', () => {
    const pg = database('demo-postgres');
    const db = open(pg);
    const [total] = calls(pg, routine(pg, 'order_total'), ['1']);
    const expected = db.exec(
      'SELECT sum(quantity * unit_price) FROM order_items WHERE order_id = 1',
    )[0].values[0][0];
    const result = run(db, pg, total);
    expect(result[0].columns).toEqual(['order_total']);
    expect(result[0].values[0][0]).toBe(expected);
    // Sur chaque ligne d'une requête.
    expect(run(db, pg, 'SELECT order_total(id) FROM orders LIMIT 3')[0].values).toHaveLength(3);

    const [orders] = calls(pg, routine(pg, 'customer_orders'), ['1']);
    const count = db.exec('SELECT count(*) FROM orders WHERE customer_id = 1')[0].values[0][0];
    expect(run(db, pg, orders)[0]?.values.length ?? 0).toBe(count);

    const [trigger] = calls(pg, routine(pg, 'touch_updated_at'), []);
    expect(() => run(db, pg, trigger)).toThrow(/trigger functions/);

    const [archive] = calls(pg, routine(pg, 'archive_orders'), ['2100-01-01']);
    run(db, pg, archive);
    expect(db.exec('SELECT count(*) FROM orders')[0].values[0][0]).toBe(0);
  });

  // Un test par base : chacune construit sa base de démonstration complète (sql.js).
  it('Oracle : fonction et procédure', () => {
    const hr = database('demo-oracle');
    const hrDb = open(hr);
    const [seniority] = calls(hr, routine(hr, 'GET_SENIORITY'), ['2000-01-01']);
    expect(Number(run(hrDb, hr, seniority)[0].values[0][0])).toBeGreaterThanOrEqual(26);
    const [history] = calls(hr, routine(hr, 'ADD_JOB_HISTORY'), [
      '100',
      '2001-01-01',
      '2002-01-01',
      'IT_PROG',
      '60',
    ]);
    run(hrDb, hr, history);
    expect(
      hrDb.exec("SELECT count(*) FROM job_history WHERE start_date = '2001-01-01'")[0].values[0][0],
    ).toBe(1);
  });

  it('SQL Server : fonction, procédures, plusieurs jeux de résultats', () => {
    const ms = database('demo-sqlserver');
    const msDb = open(ms);
    const [level] = calls(ms, routine(ms, 'fn_CustomerLevel'), ['500']);
    expect(run(msDb, ms, level)[0].values[0][0]).toBe('silver');
    const month = String(
      msDb.exec("SELECT strftime('%Y-%m', min(ordered_at)) FROM orders")[0].values[0][0],
    );
    const [report] = calls(ms, routine(ms, 'usp_MonthlyReport'), [month]);
    expect(run(msDb, ms, report)[0].columns).toEqual(['city', 'orders', 'revenue']);

    // Deux jeux de résultats : le client, puis ses commandes.
    const [summary] = calls(ms, routine(ms, 'usp_CustomerSummary'), ['1']);
    expect(run(msDb, ms, summary).map((set) => set.columns)).toEqual([
      ['id', 'first_name', 'last_name', 'city'],
      ['id', 'ordered_at', 'status', 'total'],
    ]);
  });

  it('MySQL : fonction et procédure', () => {
    const my = database('demo-mysql');
    const myDb = open(my);
    const [vat] = calls(my, routine(my, 'price_with_vat'), ['10']);
    expect(run(myDb, my, vat)[0].values[0][0]).toBe(12);
    const [restock] = calls(my, routine(my, 'restock'), ['1000000']);
    const products = myDb.exec('SELECT count(*) FROM products')[0].values[0][0];
    expect(run(myDb, my, restock).at(-1)!.values[0][0]).toBe(products);
  });

  it('DuckDB : macro', () => {
    const duck = database('demo-duckdb');
    const duckDb = open(duck);
    const [marge] = calls(duck, routine(duck, 'marge'), ['10', '4']);
    expect(run(duckDb, duck, marge)[0].values[0][0]).toBe(0.6);
  });
});
