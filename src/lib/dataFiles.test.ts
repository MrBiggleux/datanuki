import { describe, expect, it } from 'vitest';
import {
  attachedQuery,
  attachRefusal,
  dataConnectionDraft,
  dataFileKind,
  fileName,
  fileStem,
  isDataConnection,
  isMemoryData,
  isWorkbench,
  objectName,
  starterQuery,
  withAttachment,
  withDataFiles,
  workbenchDraft,
} from './dataFiles';

describe('fichiers de données', () => {
  it('reconnaît la nature par l’extension (miroir de kind_of)', () => {
    expect(dataFileKind('/d/ventes.CSV')).toBe('csv');
    expect(dataFileKind('ventes.tsv.gz')).toBe('csv');
    expect(dataFileKind('a.ndjson')).toBe('json');
    expect(dataFileKind('a.parquet')).toBe('parquet');
    expect(dataFileKind('C:\\x\\Budget.xlsx')).toBe('workbook');
    expect(dataFileKind('a.ods')).toBe('workbook');
    expect(dataFileKind('a.xlsx.gz')).toBeNull();
    expect(dataFileKind('a.sql')).toBeNull();
    expect(dataFileKind('csv')).toBeNull();
    expect(dataFileKind('/d/dossier.csv/notes')).toBeNull();
  });

  it('tire les noms des fichiers sans collision (miroir de object_name)', () => {
    expect(fileName('C:\\x\\ventes.csv')).toBe('ventes.csv');
    expect(fileStem('/d/ventes 2024.csv.gz')).toBe('ventes 2024');
    expect(fileStem('C:\\x\\.hidden')).toBe('.hidden');
    const taken = ['VENTES_2024'];
    expect(objectName('ventes 2024', taken)).toBe('ventes_2024_2');
    expect(objectName('2024-ventes', taken)).toBe('t_2024_ventes');
    expect(objectName('Étés ☀', taken)).toBe('Étés');
    expect(objectName('***', taken)).toBe('data');
    expect(objectName('***', taken)).toBe('data_2');
  });

  it('reconnaît la connexion des fichiers de données', () => {
    const draft = dataConnectionDraft('Fichiers de données');
    expect(isDataConnection(draft)).toBe(true);
    expect(isDataConnection({ provider: 'duckdb', file: '/d/ventes.duckdb' })).toBe(false);
    expect(isDataConnection({ provider: 'sqlite', file: ':memory:' })).toBe(false);
  });

  it('ajoute les fichiers sans doublon et prépare une requête', () => {
    expect(withDataFiles(['/a.csv'], ['/b.json', '/a.csv'])).toEqual(['/a.csv', '/b.json']);
    expect(withDataFiles(undefined, ['/a.csv'])).toEqual(['/a.csv']);
    expect(starterQuery(['ventes', 'Budget_Charges'])).toBe(
      'SELECT *\nFROM ventes\nLIMIT 100;\n\nSELECT *\nFROM Budget_Charges\nLIMIT 100;',
    );
    expect(starterQuery(['ventes 2'])).toContain('FROM "ventes 2"');
  });

  it('reconnaît l’atelier « Données locales »', () => {
    const workbench = workbenchDraft('Données locales');
    expect(workbench.file).toBe(':workbench:');
    expect(isWorkbench(workbench)).toBe(true);
    expect(isDataConnection(workbench)).toBe(true);
    // L'atelier n'est pas la connexion « Fichiers de données » (en mémoire).
    expect(isMemoryData(workbench)).toBe(false);
    expect(isMemoryData(dataConnectionDraft('Fichiers'))).toBe(true);
  });

  it('dit pourquoi une connexion ne s’attache pas (miroir de attach::check)', () => {
    const base = { file: '', integrated: false, masking: null };
    expect(attachRefusal({ ...base, provider: 'postgres' })).toBeNull();
    expect(attachRefusal({ ...base, provider: 'mariadb' })).toBeNull();
    expect(attachRefusal({ ...base, provider: 'sqlite', file: '/d/a.db' })).toBeNull();
    expect(attachRefusal({ ...base, provider: 'sqlite', file: '/d/a.db', encrypted: true })).toBe(
      'encrypted',
    );
    expect(attachRefusal({ ...base, provider: 'oracle' })).toBe('provider');
    expect(attachRefusal({ ...base, provider: 'sql-server' })).toBe('provider');
    expect(
      attachRefusal({ ...base, provider: 'postgres', masking: { enabled: true, auto: true } }),
    ).toBe('masked');
    expect(attachRefusal({ ...base, provider: 'postgres' }, true)).toBe('masked');
    expect(attachRefusal({ ...base, provider: 'mysql', integrated: true })).toBe('integrated');
    expect(attachRefusal(dataConnectionDraft('Fichiers'))).toBe('memory');
    expect(attachRefusal(workbenchDraft('Atelier'))).toBe('memory');
    // Tablette : pas d'extensions DuckDB, seul un fichier DuckDB s'attache.
    expect(attachRefusal({ ...base, provider: 'postgres' }, false, true)).toBe('extension');
    expect(attachRefusal({ ...base, provider: 'sqlite', file: '/a.db' }, false, true)).toBe(
      'extension',
    );
    expect(attachRefusal({ ...base, provider: 'oracle' }, false, true)).toBe('provider');
    expect(
      attachRefusal({ ...base, provider: 'duckdb', file: '/a.duckdb' }, false, true),
    ).toBeNull();
  });

  it('garde une base attachée par connexion et liste ses tables', () => {
    const list = withAttachment([{ connectionId: 'a', alias: 'ventes' }], {
      connectionId: 'b',
      alias: 'stock',
    });
    expect(withAttachment(list, { connectionId: 'a', alias: 'ventes_2' })).toEqual([
      { connectionId: 'b', alias: 'stock' },
      { connectionId: 'a', alias: 'ventes_2' },
    ]);
    expect(attachedQuery("o'neil")).toBe(
      "SELECT table_schema, table_name, table_type\nFROM information_schema.tables\nWHERE table_catalog = 'o''neil'\nORDER BY 1, 2;",
    );
  });
});
