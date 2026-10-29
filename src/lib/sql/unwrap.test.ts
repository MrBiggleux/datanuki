import { describe, expect, it } from 'vitest';
import { isWrapped, unwrapPlsql } from './unwrap';

// Exemples de la documentation d'Oracle Database 19c (PL/SQL Language Reference, « PL/SQL
// Source Text Wrapping ») : sortie de l'utilitaire wrap et de DBMS_DDL.WRAP.
const abcd = 'abcd\n'.repeat(15);
const WRAPTEST = `CREATE OR REPLACE PROCEDURE wraptest wrapped 
a000000
1
${abcd}7
129 138
qf4HggDBeNMPlWAsPn6pGf+2LGwwg+nwJK5qZ3SVWE4+GayDZaL1bF7RwYm2/zr1qjZY3FrN
48M1bKc/MG5aY9YB+DrtT4SJN370Rpq7ck5D0sc1D5sKAwTyX13HYvRmjwkdXa0vEZ4q/mCU
EQusX23UZbZjxha7CtlCDCx8guGw/M/oHZXc8wDHXL8V8OsqQMv/Hj7z68gINl7OstalRScr
uSZ/l/W1YaaA9Lj8Fbx5/nJw96ZNy1SCY8VsB/G6O5f/65+EDxdThpnfU4e1vrrE9iB3/IpI
+7fE1Tv29fwc+aZq3S7O

/
`;
const FIBONACCI = `CREATE OR REPLACE FUNCTION fibonacci wrapped 
a000000
1
${abcd}8
150 ff
BFDvTL9OR04SJbx+qOy5H/h8IcwwgxDcAJnWZ3TNz51mjAmegdQcpNJfq8hUuQtv1Y5xg7Wd
KqMH/HBANhnZ+E1mBWekavYjPxlqV9zIFqZAgB4SBqkqe42sai9Vb0cLEU02/ZCEyxDSfWf3
H1Lp6U9ztRXNy+oDZSNykWCUVLaZro0UmeFrNUBqzE6j9mI3AyRhPw1QbZX5oRMLgLOG3OtS
SGJsz7M+bnhnp+xP4ww+SIlxx5LhDtnyPw==

/
`;

describe('code PL/SQL wrappé', () => {
  it('reconnu, et seulement lui', () => {
    expect(isWrapped(WRAPTEST)).toBe(true);
    expect(isWrapped('CREATE PROCEDURE p IS BEGIN NULL; END;')).toBe(false);
  });

  it('déchiffré, avec ce qui l’entoure', async () => {
    // Après `isWrapped` (même expression) : le texte est relu depuis le début.
    expect(isWrapped(WRAPTEST)).toBe(true);
    const { text, count } = await unwrapPlsql(`-- script\n${WRAPTEST}\n${FIBONACCI}`);
    expect(count).toBe(2);
    expect(text).toContain(
      '-- script\nCREATE OR REPLACE PROCEDURE wraptest AUTHID CURRENT_USER  IS\n',
    );
    expect(text).toContain("DBMS_OUTPUT.PUT_LINE('Emp Id: ' || ALL_EMPS(I).EMPLOYEE_ID);");
    expect(text).toContain('END;\n\n/\n');
    expect(text).toContain('CREATE OR REPLACE FUNCTION fibonacci');
    expect(text).not.toContain('a000000');
    expect(text).not.toContain('\0');
  });

  it('texte abîmé : refusé', async () => {
    await expect(unwrapPlsql(WRAPTEST.replace('EQusX23U', 'EQusX24U'))).rejects.toThrow();
  });
});
