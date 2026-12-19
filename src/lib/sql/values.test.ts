import { describe, expect, it } from 'vitest';
import type { TableColumns } from '../types';
import { fold, insideString, openString, valueTarget, valuesStatement, valueText } from './values';

const tables: TableColumns[] = [
  { table: 'Devices', kind: 'table', columns: ['Id', 'Brand', 'Model', 'OwnerId'] },
  { table: 'Owners', kind: 'table', columns: ['Id', 'Name', 'Country'] },
];
const other = (schema: string): TableColumns[] | undefined =>
  schema.toLowerCase() === 'stock'
    ? [{ table: 'Parts', kind: 'table', columns: ['Ref', 'Supplier'] }]
    : undefined;

/** Contexte au curseur `|` de `sql` (instruction entière : le texte sans le `|`). */
const at = (sql: string, schema = 'dbo') => {
  const cursor = sql.indexOf('|');
  const statement = sql.slice(0, cursor) + sql.slice(cursor + 1);
  return valueTarget(statement.slice(0, cursor), statement, tables, schema, other);
};

describe('chaîne ouverte sous le curseur', () => {
  it('suit chaînes, guillemets doublés, commentaires et identifiants', () => {
    expect(openString("WHERE a = '")).toBe(10);
    expect(openString("WHERE a = 'it''s")).toBe(10);
    expect(openString("WHERE a = 'x' AND b = ")).toBe(-1);
    expect(openString("-- l'exemple\nWHERE a = ")).toBe(-1);
    expect(openString("/* d'abord */ WHERE a = 'Ap")).toBe(24);
    expect(openString("WHERE a = 1 -- l'")).toBeNull();
    expect(openString('SELECT "it\'s')).toBeNull();
    expect(insideString("WHERE a = 'Ap")).toBe(true);
    expect(insideString('WHERE a = Ap')).toBe(false);
  });
});

describe('colonne comparée et sa table', () => {
  it("propose les valeurs de Brand dans `Brand = '|`", () => {
    expect(at("SELECT * FROM Devices WHERE Brand = '|'")).toEqual({
      schema: '',
      table: 'Devices',
      column: 'Brand',
      prefix: '',
      inString: true,
      from: 37,
    });
  });

  it('début tapé, casse du catalogue, opérateurs et listes', () => {
    expect(at("SELECT * FROM devices WHERE brand = 'Ap|")).toMatchObject({
      table: 'Devices',
      column: 'Brand',
      prefix: 'Ap',
    });
    expect(at("select * from Devices where Brand <> 'O''Ne|")?.prefix).toBe("O'Ne");
    expect(at("select * from Devices where Brand not like 'S|")?.prefix).toBe('S');
    expect(at("select * from Devices where Brand IN ('Apple', 'Sam|")?.prefix).toBe('Sam');
    expect(at("select * from Devices where Brand = N'|")?.inString).toBe(true);
  });

  it('alias, jointure et table d’un autre schéma', () => {
    const joined = "SELECT * FROM Devices d JOIN Owners o ON o.Id = d.OwnerId WHERE o.Country = '|";
    expect(at(joined)).toMatchObject({ table: 'Owners', column: 'Country' });
    // Sans qualification : la table de l'instruction qui a la colonne.
    expect(
      at("SELECT * FROM Devices d JOIN Owners o ON o.Id = d.OwnerId WHERE Name = '|"),
    ).toMatchObject({ table: 'Owners', column: 'Name' });
    expect(at("SELECT * FROM stock.Parts WHERE Supplier = '|")).toMatchObject({
      schema: 'stock',
      table: 'Parts',
      column: 'Supplier',
    });
    expect(at("UPDATE Devices SET Model = 'X' WHERE Brand = '|")?.column).toBe('Brand');
  });

  it('sans guillemet : juste après l’opérateur, valeur entière', () => {
    expect(at('SELECT * FROM Devices WHERE Brand = |')).toMatchObject({
      column: 'Brand',
      inString: false,
      prefix: '',
      from: 36,
    });
    expect(at('SELECT * FROM Devices WHERE Brand = Ap|')).toBeNull();
  });

  it('ni hors comparaison, ni colonne inconnue, ni commentaire', () => {
    expect(at("SELECT '|' FROM Devices")).toBeNull();
    expect(at("SELECT * FROM Devices WHERE Color = '|")).toBeNull();
    expect(at("SELECT * FROM Devices WHERE Brand = 'a' -- '|")).toBeNull();
    expect(at("SELECT * FROM Devices WHERE 1 = 1 AND '|")).toBeNull();
  });

  it('table pas encore lue : la seule table de l’instruction, colonne telle qu’écrite', () => {
    expect(at("SELECT * FROM Orders WHERE Status = '|")).toMatchObject({
      table: 'Orders',
      column: 'Status',
    });
  });
});

describe('requête des valeurs, par base', () => {
  const target = { schema: '', table: 'Devices', column: 'Brand', prefix: '' };

  it('distinctes, non nulles, triées et limitées', () => {
    expect(valuesStatement('postgres', target, 100)).toBe(
      'SELECT DISTINCT "Brand"\nFROM "Devices"\nWHERE "Brand" IS NOT NULL\nORDER BY "Brand"\nLIMIT 100',
    );
    expect(valuesStatement('sql-server', target, 50)).toBe(
      'SELECT DISTINCT TOP 50 Brand\nFROM Devices\nWHERE Brand IS NOT NULL\nORDER BY Brand',
    );
    expect(valuesStatement('oracle', { ...target, column: 'BRAND', table: 'DEVICES' }, 10)).toBe(
      'SELECT DISTINCT BRAND\nFROM DEVICES\nWHERE BRAND IS NOT NULL\nORDER BY BRAND\nFETCH FIRST 10 ROWS ONLY',
    );
    expect(valuesStatement('salesforce', target, 10)).toBeNull();
  });

  it('début tapé : casse et accents ignorés, jokers et guillemets échappés', () => {
    const sql = valuesStatement('mysql', { ...target, schema: 'stock', prefix: "é'1%_" }, 20);
    expect(sql).toContain('FROM stock.Devices');
    expect(sql).toContain(
      "CONVERT(Brand USING utf8mb4) COLLATE utf8mb4_general_ci LIKE 'E''1!%!_%' ESCAPE '!'",
    );
    expect(valuesStatement('sql-server', { ...target, prefix: '[č' }, 5)).toContain(
      "CAST(Brand AS NVARCHAR(4000)) COLLATE Latin1_General_CI_AI LIKE N'![C%' ESCAPE '!'",
    );
    // Oracle : nom en casse mixte entre guillemets ; `[` n'est pas un joker.
    const oracle = valuesStatement('oracle', { ...target, prefix: '[É' }, 5)!;
    expect(oracle).toMatch(/UPPER\(TRANSLATE\(TO_CHAR\("Brand"\), '[^']*É[^']*', '[A-Z]+'\)\)/);
    expect(oracle).toContain("LIKE '[E%' ESCAPE '!'");
    expect(valuesStatement('postgres', { ...target, prefix: 'Đ' }, 5)).toContain(
      `UPPER(TRANSLATE(CAST("Brand" AS TEXT), '`,
    );
    expect(valuesStatement('duckdb', { ...target, prefix: 'ž' }, 5)).toContain(
      "UPPER(strip_accents(CAST(Brand AS TEXT))) LIKE 'Z%' ESCAPE '!'",
    );
  });

  it('SQLite : lettres accentuées remplacées une à une', async () => {
    const sql = valuesStatement('sqlite', { ...target, prefix: 'éL' }, 10)!;
    expect(sql).toContain("REPLACE(CAST(Brand AS TEXT), 'À', 'A')");
    expect(sql).toContain("LIKE 'EL%' ESCAPE '!'");
    // Exécutée sur une vraie base SQLite : « Élodie » et « elena » trouvées, pas « Emma ».
    const initSqlJs = (await import('sql.js')).default;
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run(
      "CREATE TABLE Devices (Brand TEXT); INSERT INTO Devices VALUES ('Élodie'), ('elena'), ('Emma'), (NULL);",
    );
    const found = db.exec(sql)[0].values.map((row) => row[0]);
    expect(found).toEqual(['elena', 'Élodie']);
    db.close();
  });
});

describe('sans casse ni accents', () => {
  it('ramène les lettres à leur base, en majuscules', () => {
    expect(fold('Élodie')).toBe('ELODIE');
    expect(fold('Čačak Đurđevo Øre')).toBe('CACAK DURDEVO ORE');
    expect(fold('Ñandú')).toBe('NANDU');
  });
});

describe('texte inséré', () => {
  it('dans la chaîne, ou littéral entier', () => {
    expect(valueText("O'Neil", true, true)).toBe("O''Neil");
    expect(valueText('Apple', true, false)).toBe("Apple'");
    expect(valueText('Apple', false, false)).toBe("'Apple'");
    expect(valueText(42, false, false)).toBe('42');
    expect(valueText(42, true, true)).toBe('42');
  });
});
