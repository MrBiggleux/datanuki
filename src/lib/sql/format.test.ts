import { describe, expect, it } from 'vitest';
import { formatScript, formatStatement } from './format';

describe('mise en forme du SQL', () => {
  it('une instruction, mots-clés en majuscules ou tels quels', async () => {
    expect(
      await formatStatement('select a, b from t where x = 1', 'postgres', { uppercase: true }),
    ).toBe('SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1');
    expect(await formatStatement('select a from t', 'postgres', { uppercase: false })).toBe(
      'select\n  a\nfrom\n  t',
    );
  });

  it('script : séparateurs gardés, commandes SQL*Plus et variables de substitution', async () => {
    const script = 'PROMPT liste\nselect * from emp where deptno = &dept;\n\nselect 1 from dual;';
    const { text, skipped } = await formatScript(script, 'plsql', { uppercase: true });
    expect(skipped).toBe(1);
    expect(text).toBe(
      'PROMPT liste\nSELECT\n  *\nFROM\n  emp\nWHERE\n  deptno = &dept;\n\nSELECT\n  1\nFROM\n  dual;',
    );
  });

  it('SQL Server : crochets et TOP', async () => {
    expect(
      await formatStatement('select top 5 [Nom] from [dbo].[Clients]', 'tsql', {
        uppercase: true,
      }),
    ).toBe('SELECT\n  TOP 5 [Nom]\nFROM\n  [dbo].[Clients]');
  });
});
