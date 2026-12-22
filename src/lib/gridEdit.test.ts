import { describe, expect, it } from 'vitest';
import {
  changeStatements,
  editTarget,
  literal,
  NO_CHANGES,
  shownValue,
  singleTable,
  withDeleted,
  withEdit,
  withInserted,
  type EditTarget,
  rowsCondition,
} from './gridEdit';
import type { ColumnInfo, ColumnMeta, Row } from './types';

const col = (name: string, primaryKey = false, dataType = 'integer'): ColumnInfo => ({
  name,
  dataType,
  nullable: !primaryKey,
  primaryKey,
});
const meta = (name: string, kind: ColumnMeta['kind'] = 'number'): ColumnMeta => ({
  name,
  typeName: kind,
  kind,
});

describe('modifier les données de la grille', () => {
  it('table d’une requête simple, et seulement elle', () => {
    expect(singleTable('SELECT * FROM clients WHERE id > 3 ORDER BY nom')).toEqual(['clients']);
    expect(singleTable('select c.* from ventes.clients c')).toEqual(['ventes', 'clients']);
    expect(singleTable('SELECT * FROM "Ventes"."Clients"')).toEqual(['Ventes', 'Clients']);
    expect(singleTable("SELECT * FROM t WHERE nom = 'a join b'")).toEqual(['t']);
    expect(singleTable('SELECT * FROM a JOIN b ON a.id = b.id')).toBeNull();
    expect(singleTable('SELECT * FROM a, b')).toBeNull();
    expect(singleTable('SELECT pays, COUNT(*) FROM t GROUP BY pays')).toBeNull();
    expect(singleTable('SELECT * FROM t WHERE id IN (SELECT id FROM u)')).toBeNull();
    expect(singleTable('UPDATE t SET a = 1')).toBeNull();
  });

  it('clé primaire nécessaire dans le résultat ; colonnes calculées en lecture seule', () => {
    const columns = [col('ID', true), col('NOM', false, 'VARCHAR2(40)')];
    expect(editTarget('HR', 'T', [col('A')], [meta('A')])).toBe('no-key');
    expect(editTarget('HR', 'T', columns, [meta('NOM', 'text')])).toBe('key-missing');
    const target = editTarget('HR', 'T', columns, [meta('id'), meta('NOM', 'text'), meta('X')]);
    expect(typeof target).toBe('object');
    expect((target as EditTarget).mapping.map((c) => c?.name ?? null)).toEqual(['ID', 'NOM', null]);
  });

  it('valeurs écrites selon la base', () => {
    const text = meta('n', 'text');
    const date = meta('d', 'date');
    expect(literal('postgres', "l'été", text)).toBe("'l''été'");
    expect(literal('sql-server', 'é', text)).toBe("N'é'");
    expect(literal('mysql', 'a\\b', text)).toBe("'a\\\\b'");
    expect(literal('postgres', '42', meta('n'))).toBe('42');
    expect(literal('postgres', '4 2', meta('n'))).toBe("'4 2'");
    expect(literal('postgres', true, meta('b', 'bool'))).toBe('TRUE');
    expect(literal('sql-server', 'true', meta('b', 'bool'))).toBe('1');
    expect(literal('oracle', '2026-10-28', date)).toBe("DATE '2026-10-28'");
    expect(literal('oracle', '2026-10-28 14:05:00', date)).toBe("TIMESTAMP '2026-10-28 14:05:00'");
    expect(literal('postgres', '2026-10-28 14:05:00', date)).toBe("'2026-10-28 14:05:00'");
    expect(literal('oracle', null, text)).toBe('NULL');
    // Valeur binaire courte (RAW, varbinary…) : littéral binaire, pas une chaîne « '0x…' ».
    const raw = meta('p', 'binary');
    expect(literal('oracle', '0x5F4DCC3B', raw)).toBe("HEXTORAW('5F4DCC3B')");
    expect(literal('sql-server', '0x5F4DCC3B', raw)).toBe('0x5F4DCC3B');
  });

  it('suppressions, modifications puis ajouts, désignés par la clé primaire', () => {
    const result = [meta('id'), meta('nom', 'text'), meta('total')];
    const target = editTarget(
      'ventes',
      'commandes',
      [col('id', true), col('nom', false, 'text'), col('total')],
      result,
    ) as EditTarget;
    const rows: Row[] = [
      [1, 'A', 10],
      [2, 'B', 20],
      [3, 'C', 30],
    ];
    let changes = withEdit(NO_CHANGES, rows, 0, 1, "A'1");
    changes = withEdit(changes, rows, 0, 2, null);
    changes = withEdit(changes, rows, 2, 1, 'C2');
    changes = withDeleted(changes, rows, [1], true);
    changes = withInserted(changes, target);
    changes = withEdit(changes, rows, 3, 1, 'D');
    changes = withInserted(changes, target, [rows[2]]);
    expect(changeStatements('postgres', target, result, rows, changes)).toEqual([
      'DELETE FROM ventes.commandes WHERE id = 2',
      "UPDATE ventes.commandes SET nom = 'A''1', total = NULL WHERE id = 1",
      "UPDATE ventes.commandes SET nom = 'C2' WHERE id = 3",
      "INSERT INTO ventes.commandes (nom) VALUES ('D')",
      "INSERT INTO ventes.commandes (nom, total) VALUES ('C', 30)",
    ]);
    expect(shownValue(changes, rows, 0, 1)).toBe("A'1");
    expect(shownValue(changes, rows, 1, 1)).toBe('B');
    expect(shownValue(changes, rows, 3, 1)).toBe('D');
    // Valeur remise comme elle était : plus de changement.
    expect(withEdit(withEdit(NO_CHANGES, rows, 0, 1, 'X'), rows, 0, 1, 'A').edits).toEqual({});
    // Ligne ajoutée puis supprimée : retirée.
    expect(withDeleted(changes, rows, [3], true).inserted).toHaveLength(1);
  });

  it('plusieurs lignes supprimées, rétablies ou dupliquées en une fois', () => {
    const result = [meta('ID'), meta('NOM', 'text')];
    const columns = [col('ID', true), col('NOM', false, 'varchar(20)')];
    const target = editTarget('HR', 'T', columns, result) as EditTarget;
    const rows: Row[] = [
      [1, 'A'],
      [2, 'B'],
      [3, 'C'],
    ];
    // Deux copies (lignes 3 et 4), dans l'ordre, sans leur clé.
    const copied = withInserted(NO_CHANGES, target, [rows[0], rows[2]]);
    expect(copied.inserted).toEqual([
      [undefined, 'A'],
      [undefined, 'C'],
    ]);
    // Lignes lues marquées, lignes ajoutées retirées (les deux, malgré le décalage).
    const changes = withDeleted(copied, rows, [1, 2, 3, 4], true);
    expect(changes).toEqual({ edits: {}, deleted: [1, 2], inserted: [] });
    expect(changeStatements('oracle', target, result, rows, changes)).toEqual([
      'DELETE FROM HR.T WHERE ID = 2',
      'DELETE FROM HR.T WHERE ID = 3',
    ]);
    // Déjà supprimée : une seule fois ; rétablir ne touche pas aux autres.
    expect(withDeleted(changes, rows, [0, 1], true).deleted.sort()).toEqual([0, 1, 2]);
    expect(withDeleted(changes, rows, [1], false).deleted).toEqual([2]);
  });

  it('condition qui désigne plusieurs lignes', () => {
    const result = [meta('ID'), meta('REF', 'text')];
    const one = editTarget('HR', 'T', [col('ID', true), col('REF')], result) as EditTarget;
    const two = editTarget('HR', 'T', [col('ID', true), col('REF', true)], result) as EditTarget;
    const rows: Row[] = [
      [1, "l'A"],
      [2, 'B'],
    ];
    expect(rowsCondition('oracle', one, result, rows.slice(0, 1))).toBe('ID = 1');
    expect(rowsCondition('oracle', one, result, rows)).toBe('ID IN (1, 2)');
    expect(rowsCondition('oracle', two, result, rows)).toBe(
      "(ID = 1 AND REF = 'l''A') OR (ID = 2 AND REF = 'B')",
    );
  });

  it('ligne vide ajoutée : valeurs par défaut', () => {
    const result = [meta('ID')];
    const target = editTarget('HR', 'T', [col('ID', true)], result) as EditTarget;
    const changes = withInserted(NO_CHANGES, target);
    expect(changeStatements('oracle', target, result, [], changes)).toEqual([
      'INSERT INTO HR.T (ID) VALUES (DEFAULT)',
    ]);
    expect(changeStatements('sqlite', { ...target, schema: 'main' }, result, [], changes)).toEqual([
      'INSERT INTO T DEFAULT VALUES',
    ]);
  });
});
