import { describe, expect, it } from 'vitest';
import { detectDialect } from './dialect';

describe('detectDialect', () => {
  it('extension PL/SQL', () => {
    expect(detectDialect('paie.pkb', 'select 1 from t;')).toBe('plsql');
    expect(detectDialect('PAIE.PKS', '')).toBe('plsql');
  });

  it('indices dans le texte', () => {
    expect(
      detectDialect(
        'paie.sql',
        "CREATE OR REPLACE PACKAGE paie AS\n  PROCEDURE calcul;\nEND;\n/\nBEGIN dbms_output.put_line('x'); END;\n/",
      ),
    ).toBe('plsql');
    expect(detectDialect('a.sql', 'SELECT TOP 10 * FROM [dbo].[Ventes]\nGO\n')).toBe('tsql');
    expect(
      detectDialect('a.sql', 'CREATE FUNCTION f() RETURNS int AS $$ SELECT 1 $$ LANGUAGE sql;'),
    ).toBe('postgres');
    expect(detectDialect('a.sql', 'CREATE TABLE `t` (id INT AUTO_INCREMENT) ENGINE=InnoDB;')).toBe(
      'mysql',
    );
    expect(detectDialect('a.sql', 'PRAGMA foreign_keys = ON;')).toBe('sqlite');
    expect(detectDialect('a.soql', 'SELECT FIELDS(ALL) FROM Account LIMIT 200')).toBe('soql');
    expect(
      detectDialect(
        'a.sql',
        'SELECT Name, Region__c FROM Account WHERE CreatedDate = LAST_N_DAYS:30',
      ),
    ).toBe('soql');
  });

  it('SQL standard à défaut ; les commentaires ne comptent pas', () => {
    expect(detectDialect('a.sql', 'SELECT * FROM clients WHERE id = 1;')).toBe('sql');
    expect(detectDialect('a.sql', '-- à lancer puis GO\n/* @@version */ SELECT 1;')).toBe('sql');
  });
});
