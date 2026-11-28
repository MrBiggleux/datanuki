import { describe, expect, it } from 'vitest';
import {
  changeCounts,
  filterJournal,
  undoScript,
  undoSteps,
  type JournalEntry,
} from './editJournal';
import { changeStatements, editTarget, type EditTarget, type GridChanges } from './gridEdit';
import type { ColumnInfo, ColumnMeta, Row } from './types';

const col = (name: string, primaryKey = false, extra: Partial<ColumnInfo> = {}): ColumnInfo => ({
  name,
  dataType: 'integer',
  nullable: !primaryKey,
  primaryKey,
  ...extra,
});
const meta = (name: string, kind: ColumnMeta['kind'] = 'number', masked = false): ColumnMeta => ({
  name,
  typeName: kind,
  kind,
  ...(masked ? { masked } : {}),
});

const columns = [col('id', true), col('name'), col('email')];
const result = [meta('id'), meta('name', 'text'), meta('email', 'text')];
const target = editTarget('public', 'clients', columns, result) as EditTarget;
const rows: Row[] = [
  [1, 'Alice', 'a@x.fr'],
  [2, 'Bob', 'b@x.fr'],
  [3, "Chloé l'aînée", 'c@x.fr'],
];

describe('journal des modifications', () => {
  it('défait dans l’ordre inverse : ajouts supprimés, valeurs remises, suppressions réinsérées', () => {
    const changes: GridChanges = {
      edits: { 0: { 1: 'Alicia' }, 2: { 2: 'x' } },
      deleted: [2],
      inserted: [[10, 'Dan', undefined]],
    };
    const steps = undoSteps('postgres', target, result, rows, changes);
    expect(steps.map((s) => s.sql)).toEqual([
      'DELETE FROM public.clients WHERE id = 10',
      "UPDATE public.clients SET name = 'Alice' WHERE id = 1",
      "INSERT INTO public.clients (id, name, email) VALUES (3, 'Chloé l''aînée', 'c@x.fr')",
    ]);
    expect(changeCounts(changes)).toEqual({ updated: 1, inserted: 1, deleted: 1 });
  });

  it('clé modifiée : l’annulation retrouve la ligne par sa nouvelle clé', () => {
    const changes: GridChanges = {
      edits: { 1: { 0: 20, 1: 'Robert' } },
      deleted: [],
      inserted: [],
    };
    expect(undoSteps('postgres', target, result, rows, changes)[0].sql).toBe(
      "UPDATE public.clients SET id = 2, name = 'Bob' WHERE id = 20",
    );
  });

  it('clé générée par la base : signalée, avec l’instruction d’origine', () => {
    const changes: GridChanges = { edits: {}, deleted: [], inserted: [[undefined, 'Eve', null]] };
    const statements = changeStatements('postgres', target, result, rows, changes);
    const [step] = undoSteps('postgres', target, result, rows, changes, statements);
    expect(step).toEqual({ sql: null, warning: 'generated-key', original: statements[0] });
  });

  it('colonne masquée laissée de côté ; IDENTITY_INSERT pour SQL Server', () => {
    const masked = [meta('id'), meta('name', 'text'), meta('email', 'text', true)];
    const identity = editTarget(
      'dbo',
      'clients',
      [col('id', true, { autoIncrement: true }), col('name'), col('email')],
      masked,
    ) as EditTarget;
    const changes: GridChanges = { edits: {}, deleted: [0], inserted: [] };
    expect(undoSteps('sql-server', identity, masked, rows, changes)).toEqual([
      { sql: 'SET IDENTITY_INSERT dbo.clients ON' },
      { sql: "INSERT INTO dbo.clients (id, name) VALUES (1, N'Alice')", warning: 'masked' },
      { sql: 'SET IDENTITY_INSERT dbo.clients OFF' },
    ]);
  });

  it('script à relire et recherche dans le journal', () => {
    const script = undoScript(
      [
        { sql: 'DELETE FROM t WHERE id = 1' },
        { sql: null, warning: 'generated-key', original: "INSERT INTO t (name)\nVALUES ('a')" },
      ],
      { 'generated-key': 'clé générée', masked: 'masqué', binary: 'binaire' },
      ['Annulation'],
    );
    expect(script).toBe(
      "-- Annulation\nDELETE FROM t WHERE id = 1;\n-- clé générée\n-- INSERT INTO t (name) VALUES ('a')\n",
    );
    const entry = { table: 'public.clients', statements: ['UPDATE …'] } as JournalEntry;
    expect(filterJournal([entry], 'CLIENTS')).toHaveLength(1);
    expect(filterJournal([entry], 'commandes')).toHaveLength(0);
  });
});
