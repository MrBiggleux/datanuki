import { describe, expect, it } from 'vitest';
import {
  packageConstants,
  packageMembers,
  substitutable,
  substituteConstants,
  type ConstantPackage,
} from './packages';
import { unwrapPlsql } from './unwrap';

const SPEC = `CREATE OR REPLACE PACKAGE CPAMemotechConstants AS
  -- Types de dossiers
  CASETYPE_PATENT    CONSTANT INTEGER := 1;
  CASETYPE_TRADEMARK CONSTANT INTEGER NOT NULL DEFAULT 2;  /* marques */
  STATUS_OPEN        CONSTANT VARCHAR2(10) := 'O''PEN';
  RATE               CONSTANT NUMBER(5, 2) := -0.25;
  DOUBLE_PATENT      CONSTANT INTEGER := CASETYPE_PATENT * 2;
  QUALIFIED          CONSTANT INTEGER := CPAMemotechConstants.CASETYPE_TRADEMARK + 1;
  START_DATE         CONSTANT DATE := DATE '2020-01-01';
  g_counter          INTEGER := 0;
  FUNCTION label(p_type IN INTEGER, p_lang VARCHAR2 DEFAULT 'FR') RETURN VARCHAR2;
  PROCEDURE reset;
END CPAMemotechConstants;
/

CREATE OR REPLACE PACKAGE BODY CPAMemotechConstants AS
  PRIVATE_VALUE CONSTANT INTEGER := 42;
  PROCEDURE reset IS BEGIN NULL; END;
END;
/
`;

// Spécification fictive passée au format de l'utilitaire wrap (comme dans la démo).
const WRAPPED = `CREATE OR REPLACE PACKAGE hr_constants wrapped 
a000000
1
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
abcd
9
1c7 111
a2fUg7WRBRxDLzOSIHo2jXTLPPgwbhCzs/JqfARAONASlJox6FOzlIk4CI8gHycyLgzxnhwC
ZRWOMv/oh3c08Bl1FF/CspNK5jAZXQfDiSLM1KWD/D2x1J/X6APKiKa3vSVz9C3Oir9VE94t
eYPik/7aC1VvLNRRKpokc2SE6E5bBcmBGdjwkDndC1h98olYDlFw4WejwCbj1Xq3WixaooaT
MPSYEl/AQ0MWGRfxp1knr8Vu1xSthgpECon/lEAqw63qVgsVRMTuZ3OZF31o62bB3PEwrWM0
0dMb1E72oj+nE3zSRFKH6wlJbGRj4gkyo1f93BdK8tROCXZotSgABI+ezHZ8vFeSZFdTzh0c
lRKB
/
`;

describe('packages PL/SQL', () => {
  it('lit les constantes publiques de la spécification', () => {
    expect(packageConstants(SPEC, 'CPAMemotechConstants')).toEqual([
      { name: 'CASETYPE_PATENT', type: 'INTEGER', value: '1' },
      { name: 'CASETYPE_TRADEMARK', type: 'INTEGER', value: '2' },
      { name: 'STATUS_OPEN', type: 'VARCHAR2(10)', value: "'O''PEN'" },
      { name: 'RATE', type: 'NUMBER(5, 2)', value: '-0.25' },
      { name: 'DOUBLE_PATENT', type: 'INTEGER', value: '(1 * 2)' },
      { name: 'QUALIFIED', type: 'INTEGER', value: '(2 + 1)' },
      { name: 'START_DATE', type: 'DATE', value: "(DATE '2020-01-01')" },
    ]);
  });

  it('lit les membres de la spécification', () => {
    expect(packageMembers(SPEC)).toEqual([
      { name: 'LABEL', kind: 'function', arguments: ['P_TYPE', 'P_LANG'] },
      { name: 'RESET', kind: 'procedure', arguments: [] },
    ]);
  });

  it('lit les constantes d’un package wrappé, une fois déchiffré', async () => {
    const { text, count } = await unwrapPlsql(WRAPPED);
    expect(count).toBe(1);
    const constants = packageConstants(text, 'HR_CONSTANTS');
    expect(constants.map((c) => `${c.name}=${c.value}`)).toEqual([
      "JOB_PROGRAMMER='IT_PROG'",
      "JOB_SALES_REP='SA_REP'",
      'DEPT_IT=60',
      'DEPT_SALES=80',
      'MIN_SALARY=5000',
      'ANNUAL_BONUS_PCT=0.1',
      'SENIOR_SALARY=(5000 * 2)',
    ]);
  });

  const packages: ConstantPackage[] = [
    {
      schema: 'APP',
      name: 'CPAMEMOTECHCONSTANTS',
      constants: packageConstants(SPEC, 'CPAMemotechConstants'),
    },
    {
      schema: 'OTHER',
      name: 'CPAMEMOTECHCONSTANTS',
      constants: [{ name: 'CASETYPE_PATENT', type: 'INTEGER', value: '9' }],
    },
  ];

  it('remplace les constantes dans une requête', () => {
    const { sql, used } = substituteConstants(
      "SELECT * FROM Cases WHERE CaseTypeKey = CPAMemotechConstants.CASETYPE_PATENT -- CPAMemotechConstants.RATE\n  AND note <> 'CPAMemotechConstants.RATE' AND app.cpamemotechconstants.status_open = s",
      packages,
      'APP',
    );
    expect(sql).toBe(
      "SELECT * FROM Cases WHERE CaseTypeKey = 1 -- CPAMemotechConstants.RATE\n  AND note <> 'CPAMemotechConstants.RATE' AND 'O''PEN' = s",
    );
    expect(used.map((u) => u.value)).toEqual(['1', "'O''PEN'"]);
  });

  it('laisse le reste : inconnu, appel de fonction, chemin plus long, autre schéma', () => {
    const sql =
      'SELECT CPAMemotechConstants.UNKNOWN, CPAMemotechConstants.label(1), a.b.c.d, t.CASETYPE_PATENT FROM t';
    expect(substituteConstants(sql, packages, 'APP').sql).toBe(sql);
    // Même nom de package dans deux schémas : celui du schéma courant, ou celui nommé.
    expect(
      substituteConstants(
        'SELECT CPAMemotechConstants.CASETYPE_PATENT FROM dual',
        packages,
        'OTHER',
      ).sql,
    ).toBe('SELECT 9 FROM dual');
    expect(
      substituteConstants(
        'SELECT "OTHER"."CPAMEMOTECHCONSTANTS".CASETYPE_PATENT FROM dual',
        packages,
        'APP',
      ).sql,
    ).toBe('SELECT 9 FROM dual');
    // Entre guillemets : la casse compte.
    expect(
      substituteConstants('SELECT "CpaMemotechConstants".RATE FROM dual', packages).used,
    ).toEqual([]);
  });

  it('ne touche que les requêtes et le DML', () => {
    expect(substitutable('  -- x\n(SELECT 1 FROM dual)')).toBe(true);
    expect(substitutable('with a as (select 1 from dual) select * from a')).toBe(true);
    expect(substitutable('UPDATE t SET a = 1')).toBe(true);
    expect(substitutable('BEGIN NULL; END;')).toBe(false);
    expect(substitutable('CREATE OR REPLACE VIEW v AS SELECT 1 FROM dual')).toBe(false);
  });
});
