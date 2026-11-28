import { describe, expect, it } from 'vitest';
import { filterOutline, outline, outlinePath, type OutlineNode } from './outline';

/** Arbre réduit à « type libellé » et enfants, pour comparer. */
const shape = (nodes: OutlineNode[]): unknown[] =>
  nodes.map((n) =>
    n.children.length ? [`${n.kind} ${n.label}`, shape(n.children)] : `${n.kind} ${n.label}`,
  );

describe('structure d’un script', () => {
  it('découpe une requête en clauses (comme l’Outline de DBeaver)', () => {
    const sql = `with operations as (
  select agent_id, (item).kind_id kind, (item).price * amount total_price
  from "public".transactions
)
select sup."name" supplier, sum(ops.total_price) total
from operations ops
join supplier sup on ops.sup_id = sup.id
left join (select first_name, store_id from customer) cust on cust.store_id = ops.sup_id
where sup.pay_by_quarter[1] <> sup.pay_by_quarter[2] and cust.last_update = '2024-03-21'
group by supplier, ops.kind
having sum(ops.total_price) > 50
order by sup."name"
limit 100;`;
    const [statement] = outline(sql, 'postgres');
    expect(statement.label).toBe('WITH operations');
    expect(shape(statement.children)).toEqual([
      [
        'cte WITH',
        [
          [
            'cte operations',
            [
              [
                'select SELECT (agent_id, kind, total_price)',
                ['column agent_id', 'column kind', 'column total_price'],
              ],
              ['from FROM', ['table "public".transactions']],
            ],
          ],
        ],
      ],
      ['select SELECT (supplier, total)', ['column supplier', 'column total']],
      [
        'from FROM',
        [
          'table operations ops',
          [
            'join JOIN supplier sup',
            ['table supplier sup', ['on ON', ['condition ops.sup_id = sup.id']]],
          ],
          [
            'join LEFT JOIN (…) cust',
            [
              [
                'table (…) cust',
                [
                  [
                    'select SELECT (first_name, store_id)',
                    ['column first_name', 'column store_id'],
                  ],
                  ['from FROM', ['table customer']],
                ],
              ],
              ['on ON', ['condition cust.store_id = ops.sup_id']],
            ],
          ],
        ],
      ],
      [
        'where WHERE',
        [
          'condition sup.pay_by_quarter[1] <> sup.pay_by_quarter[2]',
          "condition cust.last_update = '2024-03-21'",
        ],
      ],
      'group GROUP BY',
      ['having HAVING', ['condition sum(ops.total_price) > 50']],
      'order ORDER BY',
      'limit limit 100',
    ]);
    // Détail : l'expression d'une colonne nommée.
    const kind = statement.children[0].children[0].children[0].children[1];
    expect(kind).toMatchObject({ label: 'kind', detail: '(item).kind_id' });
  });

  it('montre la structure d’un corps de package', () => {
    const sql = `CREATE OR REPLACE PACKAGE BODY emp_pkg AS
  g_count NUMBER := 0;
  e_limit EXCEPTION;
  PROCEDURE raise_salary(p_employee_id IN employees.employee_id%TYPE, p_pct IN NUMBER) IS
    v_old NUMBER;
    CURSOR c_emp IS SELECT * FROM employees;
  BEGIN
    IF p_pct > 30 THEN
      RAISE e_limit;
    ELSIF p_pct < 0 THEN
      NULL;
    ELSE
      FOR r IN c_emp LOOP
        UPDATE employees SET salary = salary * (1 + p_pct / 100) WHERE employee_id = r.employee_id;
      END LOOP;
    END IF;
    v_old := CASE WHEN p_pct > 1 THEN 1 ELSE 0 END;
  EXCEPTION
    WHEN e_limit THEN
      DBMS_OUTPUT.PUT_LINE('trop');
    WHEN OTHERS THEN
      RAISE;
  END raise_salary;

  FUNCTION annual_salary(p_employee_id IN NUMBER) RETURN NUMBER IS
    v_salary employees.salary%TYPE;
  BEGIN
    SELECT salary * 12 INTO v_salary FROM employees WHERE employee_id = p_employee_id;
    CASE v_salary
      WHEN 0 THEN RETURN NULL;
      ELSE RETURN v_salary;
    END CASE;
  END annual_salary;
END emp_pkg;
/`;
    const [unit] = outline(sql, 'plsql');
    expect(shape([unit])).toEqual([
      [
        'package-body PACKAGE BODY emp_pkg',
        [
          'variable g_count',
          'exception e_limit',
          [
            'procedure raise_salary',
            [
              'parameter p_employee_id',
              'parameter p_pct',
              'variable v_old',
              'cursor c_emp',
              [
                'if IF p_pct > 30',
                [
                  'elsif ELSIF p_pct < 0',
                  ['else ELSE', [['loop FOR r IN c_emp LOOP', ['sql UPDATE employees']]]],
                ],
              ],
              ['exceptions EXCEPTION', ['handler WHEN e_limit', 'handler WHEN OTHERS']],
            ],
          ],
          [
            'function annual_salary',
            [
              'parameter p_employee_id',
              'variable v_salary',
              'sql SELECT employees',
              ['case CASE v_salary', ['when WHEN 0', 'when ELSE']],
            ],
          ],
        ],
      ],
    ]);
    const proc = unit.children[2];
    expect(proc.children[0].detail).toBe('IN employees.employee_id%TYPE');
    expect(unit.children[3].detail).toBe('RETURN NUMBER');
    expect(proc.children[2].detail).toBe('NUMBER');
  });

  it('gère procédures, blocs anonymes, déclencheurs et code incomplet', () => {
    const proc = outline(
      `CREATE OR REPLACE PROCEDURE secure_dml IS
BEGIN
  WHILE n < 10 LOOP
    n := n + 1;
  END LOOP;
END secure_dml;
/
DECLARE
  v NUMBER;
BEGIN
  BEGIN
    NULL;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
END;
/`,
      'plsql',
    );
    expect(shape(proc)).toEqual([
      ['procedure secure_dml', ['loop WHILE n < 10 LOOP']],
      [
        'block DECLARE',
        ['variable v', ['block BEGIN', [['exceptions EXCEPTION', ['handler WHEN OTHERS']]]]],
      ],
    ]);
    // En cours de frappe : pas d'erreur, une structure partielle.
    expect(() => outline('CREATE PROCEDURE p IS BEGIN IF x THEN', 'plsql')).not.toThrow();
    expect(() => outline('select a, from', 'postgres')).not.toThrow();
  });

  it('trouve l’élément sous le curseur et filtre', () => {
    const sql = 'SELECT a, b FROM t WHERE x = 1';
    const tree = outline(sql, 'sql');
    const path = outlinePath(tree, sql.indexOf('x = 1'));
    expect(path.map((n) => n.kind)).toEqual(['statement', 'where', 'condition']);
    expect(shape(filterOutline(tree, 'b'))).toEqual([
      ['statement SELECT t', [['select SELECT (a, b)', ['column b']]]],
    ]);
  });
});
