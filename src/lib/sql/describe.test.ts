import { describe, expect, it } from 'vitest';
import { describedObject, describeSql, describeTarget, resolveSql, targetText } from './describe';
import { parseSqlPlus } from './sqlplus';
import { splitStatements } from './split';

describe('describeTarget', () => {
  it('met les noms sans guillemets en majuscules', () => {
    expect(describeTarget('employees')).toEqual({ name: 'EMPLOYEES' });
    expect(describeTarget('hr.employees;')).toEqual({ owner: 'HR', name: 'EMPLOYEES' });
    expect(describeTarget('"Hr"."Mes employés"')).toEqual({ owner: 'Hr', name: 'Mes employés' });
    expect(describeTarget('emp@siege')).toEqual({ name: 'EMP', dbLink: 'siege' });
  });

  it("refuse une commande sans nom ou avec plus d'un point", () => {
    expect(describeTarget('')).toBeNull();
    expect(describeTarget('a.b.c')).toBeNull();
  });

  it('écrit le nom pour les messages', () => {
    expect(targetText({ owner: 'HR', name: 'EMP', dbLink: 'siege' })).toBe('HR.EMP@siege');
  });
});

describe('parseSqlPlus (DESCRIBE)', () => {
  it('reconnaît DESC, DESCRIBE et leurs abréviations', () => {
    for (const command of ['DESC emp', 'desc emp;', 'DESCR emp', 'describe emp'])
      expect(parseSqlPlus(command)).toEqual({ kind: 'describe', target: { name: 'EMP' } });
    expect(parseSqlPlus('DESC')).toEqual({ kind: 'describe' });
  });

  it('tient sur une ligne dans un script, sans point-virgule', () => {
    const statements = splitStatements('DESC employees\nSELECT 1 FROM dual;', 'plsql');
    expect(statements.map((s) => s.text.trim())).toEqual(['DESC employees', 'SELECT 1 FROM dual']);
  });
});

describe('resolveSql', () => {
  it('cherche dans le schéma courant, puis les synonymes privés et publics', () => {
    const sql = resolveSql({ name: "O'NEIL" });
    expect(sql).toContain("SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AS owner, 'O''NEIL' AS name");
    expect(sql).toContain("owner = 'PUBLIC'");
    expect(sql).toContain('WHERE ROWNUM = 1');
  });

  it('ne passe pas par les synonymes publics quand le schéma est nommé', () => {
    const sql = resolveSql({ owner: 'HR', name: 'EMP' });
    expect(sql).toContain("'HR' AS owner");
    expect(sql).not.toContain("'PUBLIC'");
  });
});

describe('describedObject', () => {
  it('lit la ligne trouvée', () => {
    expect(describedObject(['HR', 'EMP', 'TABLE'])).toEqual({
      owner: 'HR',
      name: 'EMP',
      kind: 'columns',
    });
    expect(describedObject(['HR', 'PAIE', 'PACKAGE'])?.kind).toBe('package');
    expect(describedObject(['HR', 'CALCUL', 'FUNCTION'])?.kind).toBe('routine');
    expect(describedObject(['HR', 'ADRESSE_T', 'TYPE'])?.kind).toBe('type');
    expect(describedObject(undefined)).toBeNull();
    expect(describedObject(['HR', 'SEQ', 'SEQUENCE'])).toBeNull();
  });
});

describe('describeSql', () => {
  it('décrit les colonnes comme SQL*Plus', () => {
    const sql = describeSql({ owner: 'HR', name: 'EMP', kind: 'columns' });
    expect(sql).toContain("FROM all_tab_columns WHERE owner = 'HR' AND table_name = 'EMP'");
    expect(sql).toMatch(/AS "Name",[\s\S]*AS "Null\?",[\s\S]*AS "Type"/);
    expect(sql).toContain('ORDER BY column_id');
  });

  it("décrit les arguments d'une routine ou des membres d'un package", () => {
    const routine = describeSql({ owner: 'HR', name: 'CALCUL', kind: 'routine' });
    expect(routine).toContain("object_name = 'CALCUL' AND package_name IS NULL");
    expect(routine).not.toContain('"Member"');
    const pkg = describeSql({ owner: 'HR', name: 'PAIE', kind: 'package' });
    expect(pkg).toContain("package_name = 'PAIE'");
    expect(pkg).toContain('object_name AS "Member"');
    expect(pkg).toContain('ORDER BY object_name, overload, position');
  });

  it("décrit les attributs d'un type objet", () => {
    expect(describeSql({ owner: 'HR', name: 'ADRESSE_T', kind: 'type' })).toContain(
      "FROM all_type_attrs WHERE owner = 'HR' AND type_name = 'ADRESSE_T'",
    );
  });
});
