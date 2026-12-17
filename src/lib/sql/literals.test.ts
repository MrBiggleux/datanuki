import { describe, expect, it } from 'vitest';
import { stripLiterals } from './literals';

describe('littéraux retirés avant l’IA', () => {
  it('chaînes, nombres et dates remplacés ; identifiants et mots-clés gardés', () => {
    expect(
      stripLiterals(
        "SELECT t1.id, col_2 FROM orders t1 WHERE t1.note LIKE '%remboursé%' AND t1.total > 120.50 AND t1.at >= DATE '2026-01-01' AND t1.qty = -3 AND t1.r < 1e-5",
        'sql',
      ),
    ).toBe(
      'SELECT t1.id, col_2 FROM orders t1 WHERE t1.note LIKE ? AND t1.total > ? AND t1.at >= DATE ? AND t1.qty = -? AND t1.r < ?',
    );
  });

  it('apostrophe doublée, préfixes, hexadécimal (SQL Server)', () => {
    expect(
      stripLiterals(
        "SELECT [Name], N'O''Brien', 0x5A1C FROM [dbo].[T 1] WHERE id IN (1, 2) AND x = @p0 AND y = @@ROWCOUNT",
        'tsql',
      ),
    ).toBe(
      'SELECT [Name], ?, ? FROM [dbo].[T 1] WHERE id IN (?, ?) AND x = @p0 AND y = @@ROWCOUNT',
    );
  });

  it('PostgreSQL : paramètres $1, conversions, chaînes $$ et E', () => {
    expect(
      stripLiterals(
        "SELECT \"Id\"::text, $1, E'a\\'b', $$x$$, $f$y$f$ FROM t WHERE n = 10 LIMIT $2",
        'postgres',
      ),
    ).toBe('SELECT "Id"::text, $1, ?, ?, ? FROM t WHERE n = ? LIMIT $2');
  });

  it('Oracle : variables de liaison, q-quote ; MySQL : chaînes entre guillemets', () => {
    expect(
      stripLiterals(
        "SELECT * FROM emp WHERE ename = :name AND id = :1 AND note = q'[it's]' AND d = 'x'",
        'plsql',
      ),
    ).toBe('SELECT * FROM emp WHERE ename = :name AND id = :1 AND note = ? AND d = ?');
    expect(stripLiterals('SELECT `a` FROM t WHERE b = "c\\"d" AND e = 1', 'mysql')).toBe(
      'SELECT `a` FROM t WHERE b = ? AND e = ?',
    );
  });

  it('commentaires retirés, chaîne non fermée avalée', () => {
    expect(stripLiterals("/* client 42 */ SELECT 1 -- 'note'\nFROM t", 'sql')).toBe(
      'SELECT ?\nFROM t',
    );
    expect(stripLiterals("SELECT 'secret non fermé", 'sql')).toBe('SELECT ?');
  });
});
