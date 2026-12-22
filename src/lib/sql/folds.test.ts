import { describe, expect, it } from 'vitest';
import type { Dialect } from './dialect';
import { foldRanges } from './folds';

/** Texte affiché quand la section qui commence à cette ligne (à partir de 1) est repliée. */
function folded(text: string, line: number, dialect: Dialect = 'plsql') {
  const range = foldRanges(text, dialect).find(
    (r) => text.slice(0, r.from).split('\n').length === line,
  );
  return range
    ? `${text.slice(text.lastIndexOf('\n', range.from - 1) + 1, range.from)} …${text.slice(range.to).split('\n')[0]}`
    : null;
}

const PACKAGE = `CREATE OR REPLACE PACKAGE BODY pay AS
  g NUMBER;
  -- Prime d'un employé,
  -- nulle si inconnue.
  FUNCTION bonus(p IN NUMBER) RETURN NUMBER IS
    v NUMBER;
  BEGIN
    IF p > 0 THEN
      SELECT r
        INTO v
        FROM rates
       WHERE id = p;
    ELSE
      v := 0;
      v := v + 1;
    END IF;
    FOR x IN (SELECT 1 FROM dual) LOOP
      NULL;
    END LOOP;
    RETURN v;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN CASE
        WHEN p IS NULL THEN 0
        ELSE 1
      END;
  END bonus;
END pay;
/`;

describe('foldRanges', () => {
  it('replie unités, blocs, conditions, boucles et requêtes du PL/SQL', () => {
    expect(folded(PACKAGE, 1)).toBe('CREATE OR REPLACE PACKAGE BODY pay AS …END pay;');
    expect(folded(PACKAGE, 2)).toBeNull();
    expect(folded(PACKAGE, 3)).toBe("  -- Prime d'un employé, …");
    expect(folded(PACKAGE, 5)).toBe('  FUNCTION bonus(p IN NUMBER) RETURN NUMBER IS …END bonus;');
    expect(folded(PACKAGE, 7)).toBe('  BEGIN …END bonus;');
    expect(folded(PACKAGE, 8)).toBe('    IF p > 0 THEN …END IF;');
    expect(folded(PACKAGE, 9)).toMatch(/^ {6}SELECT r …/);
    expect(folded(PACKAGE, 13)).toMatch(/^ {4}ELSE …/);
    expect(folded(PACKAGE, 17)).toBe('    FOR x IN (SELECT 1 FROM dual) LOOP …END LOOP;');
    expect(folded(PACKAGE, 22)).toMatch(/^ {4}WHEN OTHERS THEN …/);
    expect(folded(PACKAGE, 23)).toBe('      RETURN CASE …END;');
  });

  it('replie requêtes, sous-requêtes, listes de colonnes et commentaires', () => {
    const sql = `/* Ventes
   du mois */
SELECT a,
       b
  FROM (
    SELECT 1 AS a
      FROM t
  ) x
 WHERE a = '('
   AND b = 2;

CREATE TABLE t (
  id INT
);`;
    expect(folded(sql, 1, 'postgres')).toBe('/* Ventes …');
    expect(folded(sql, 3, 'postgres')).toMatch(/^SELECT a, …/);
    expect(folded(sql, 5, 'postgres')).toMatch(/^ {2}FROM \( …/);
    expect(folded(sql, 6, 'postgres')).toMatch(/^ {4}SELECT 1 AS a …/);
    expect(folded(sql, 9, 'postgres')).toMatch(/^ WHERE a = '\(' …/);
    expect(folded(sql, 12, 'postgres')).toBe('CREATE TABLE t ( …);');
  });

  it('replie les blocs des autres bases', () => {
    const tsql = `CREATE OR ALTER PROCEDURE p AS
BEGIN
  BEGIN TRANSACTION;
  IF @a > 1
  BEGIN
    SET @a = 1;
  END
  COMMIT;
END`;
    expect(folded(tsql, 2, 'tsql')).toBe('BEGIN …END');
    expect(folded(tsql, 3, 'tsql')).toBeNull();
    expect(folded(tsql, 5, 'tsql')).toBe('  BEGIN …END');
    const pg = `CREATE FUNCTION f() RETURNS int AS $$
BEGIN
  IF true THEN
    RETURN 1;
  END IF;
  RETURN 2;
END;
$$ LANGUAGE plpgsql;`;
    expect(folded(pg, 1, 'postgres')).toMatch(/^CREATE FUNCTION f\(\)/);
    expect(folded(pg, 2, 'postgres')).toBe('BEGIN …END;');
    expect(folded(pg, 3, 'postgres')).toBe('  IF true THEN …END IF;');
    const my = `CREATE PROCEDURE p()
BEGIN
  WHILE x > 0 DO
    SET x = x - 1;
  END WHILE;
END`;
    expect(folded(my, 3, 'mysql')).toBe('  WHILE x > 0 DO …END WHILE;');
  });

  it('ne replie rien sur une ligne et tolère le code incomplet', () => {
    expect(foldRanges('SELECT 1;\nSELECT 2;', 'sql')).toEqual([]);
    expect(foldRanges('BEGIN\n  IF x THEN\n', 'plsql').length).toBeLessThanOrEqual(2);
    expect(foldRanges('(\n(\n(', 'sql').length).toBeLessThanOrEqual(1);
  });
});
