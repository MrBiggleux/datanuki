import { describe, expect, it } from 'vitest';
import type { CompileError } from '../types';
import { createdUnit, createdUnits, kindOfType, locateErrors, mainErrors } from './compileMarks';

const error = (line: number, position: number, text: string): CompileError => ({
  line,
  position,
  text,
});

/** Texte souligné pour chaque erreur, avec sa ligne dans la feuille. */
function marks(
  text: string,
  name: string,
  objectType: string,
  errors: CompileError[],
  schema = 'HR',
) {
  const [unit] = locateErrors(text, { schema, name }, [{ objectType, valid: false, errors }]);
  return unit.errors.map((e) =>
    e.from === undefined ? null : [e.severity, e.line, text.slice(e.from, e.to)],
  );
}

describe('createdUnit', () => {
  it('lit le type, le propriétaire et le nom, commentaires et options sautés', () => {
    expect(createdUnit('create or replace package body hr.pay as')).toMatchObject({
      type: 'PACKAGE BODY',
      owner: 'HR',
      name: 'PAY',
    });
    expect(
      createdUnit('-- note\n/* x */ CREATE OR REPLACE FORCE EDITIONABLE VIEW "HR"."v_Bad" AS'),
    ).toMatchObject({ type: 'VIEW', owner: 'HR', name: 'v_Bad' });
    expect(createdUnit('CREATE TABLE t (a INT)')).toBeNull();
    expect(createdUnit("SELECT 'create package x' FROM dual")).toBeNull();
  });

  it('retrouve toutes les unités d’une feuille', () => {
    const text = 'CREATE PACKAGE p AS\n x NUMBER;\nEND;\n/\n\nCREATE PACKAGE BODY p AS\nEND;\n/\n';
    expect(createdUnits(text).map((u) => u.type)).toEqual(['PACKAGE', 'PACKAGE BODY']);
    expect(kindOfType('PACKAGE BODY')).toBe('package');
    expect(kindOfType('MATERIALIZED VIEW')).toBe('materialized-view');
  });
});

describe('locateErrors', () => {
  it('compte les lignes depuis le type, dans une feuille qui a autre chose avant', () => {
    const text = `CREATE OR REPLACE PACKAGE pk AS
  PROCEDURE p;
END pk;
/

-- corps
CREATE OR REPLACE PACKAGE BODY pk AS
  PROCEDURE p IS
  BEGIN
    UPDATE emp
       SET sal = (SELECT max(x) FROM nope);
  END;
END pk;
/`;
    expect(
      marks(text, 'PK', 'PACKAGE BODY', [
        error(5, 38, 'PL/SQL: ORA-00942: table or view does not exist'),
        error(4, 5, 'PL/SQL: SQL Statement ignored'),
      ]),
    ).toEqual([
      ['error', 11, 'nope'],
      ['ignored', 10, 'UPDATE emp\n       SET sal = (SELECT max(x) FROM nope);'],
    ]);
  });

  it('décale la première ligne de « CREATE OR REPLACE »', () => {
    expect(
      marks('create or replace type body addr as end;', 'ADDR', 'TYPE BODY', [
        error(1, 11, "PLS-00201: identifier 'ADDR' must be declared"),
        error(0, 0, 'PL/SQL: Compilation unit analysis terminated'),
      ]),
    ).toEqual([['error', 1, 'addr'], null]);
  });

  it('compte les lignes d’un déclencheur depuis son bloc', () => {
    // Relevé sur Oracle 23ai : ligne 4 de la base, ligne 8 du code.
    const declare = `CREATE OR REPLACE TRIGGER trg_a
  BEFORE INSERT ON emp
  FOR EACH ROW
  WHEN (new.id > 0)
DECLARE
  v NUMBER;
BEGIN
  nope := 1;
END;`;
    expect(marks(declare, 'TRG_A', 'TRIGGER', [error(4, 3, 'PLS-00201: …')])).toEqual([
      ['error', 8, 'nope'],
    ]);
    const inline =
      'create or replace trigger trg_d before insert on emp for each row begin nope1 := 1; end;';
    expect(marks(inline, 'TRG_D', 'TRIGGER', [error(1, 7, 'PLS-00201: …')])).toEqual([
      ['error', 1, 'nope1'],
    ]);
    const compound = `CREATE TRIGGER trg_c
  FOR INSERT ON emp
  COMPOUND TRIGGER
  BEFORE STATEMENT IS
  BEGIN
    nope := 1;
  END BEFORE STATEMENT;
END;`;
    expect(marks(compound, 'TRG_C', 'TRIGGER', [error(4, 5, 'PLS-00201: …')])).toEqual([
      ['error', 6, 'nope'],
    ]);
  });

  it('cherche le nom cité dans une vue, sans position', () => {
    const view = 'CREATE VIEW nope_v AS\nSELECT ename,\n       nope\n  FROM emp';
    expect(
      marks(view, 'NOPE_V', 'VIEW', [error(0, 0, 'ORA-00904: "NOPE": invalid identifier')]),
    ).toEqual([['error', 3, 'nope']]);
    expect(
      marks(view, 'NOPE_V', 'VIEW', [error(0, 0, 'ORA-00942: table or view does not exist')]),
    ).toEqual([null]);
  });

  it('reste dans le texte pour une position en fin de ligne ou de code', () => {
    const text = 'CREATE PROCEDURE p IS\nBEGIN\n  NULL\nEND';
    expect(
      marks(text, 'P', 'PROCEDURE', [
        error(4, 4, 'PLS-00103: Encountered the symbol "end-of-file"'),
        error(99, 1, 'PLS-00103: …'),
      ]),
    ).toEqual([
      ['error', 4, 'END'],
      ['error', 4, 'END'],
    ]);
  });

  it('reconnaît avertissements, autre schéma et unité absente de la feuille', () => {
    const text = 'CREATE FUNCTION f RETURN NUMBER IS\nBEGIN\n  RETURN 1;\nEND;';
    expect(
      marks(text, 'F', 'FUNCTION', [error(1, 1, 'PLW-05018: unit F omitted optional clause')]),
    ).toEqual([['warning', 1, 'FUNCTION']]);
    expect(
      marks('CREATE FUNCTION rh.f RETURN NUMBER IS BEGIN RETURN 1; END;', 'F', 'FUNCTION', [
        error(1, 1, 'PLS-1'),
      ]),
    ).toEqual([null]);
    const [spec, body] = locateErrors(text, { schema: 'HR', name: 'F' }, [
      { objectType: 'FUNCTION', valid: true, errors: [] },
      { objectType: 'PACKAGE BODY', valid: false, errors: [error(2, 1, 'PLS-1')] },
    ]);
    expect(spec).toMatchObject({ valid: true, errors: [] });
    expect(body.shown).toBe(false);
    expect(mainErrors(body)).toHaveLength(1);
  });

  it('prend le dernier CREATE du même objet', () => {
    const text =
      'CREATE PROCEDURE p IS BEGIN a; END;\n/\nCREATE OR REPLACE PROCEDURE p IS BEGIN bb; END;\n/';
    expect(marks(text, 'P', 'PROCEDURE', [error(1, 22, 'PLS-00201: …')])).toEqual([
      ['error', 3, 'bb'],
    ]);
  });
});
