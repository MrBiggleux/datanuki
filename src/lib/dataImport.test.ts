import { describe, expect, it } from 'vitest';
import { autoMapping, importKind } from './dataImport';
import type { ColumnInfo } from './types';

const col = (name: string, dataType = 'text'): ColumnInfo => ({
  name,
  dataType,
  nullable: true,
  primaryKey: false,
});

describe('import de données', () => {
  it('nature des colonnes d’après leur type', () => {
    expect(importKind('NUMBER(10,2)')).toBe('number');
    expect(importKind('integer')).toBe('number');
    expect(importKind('int4')).toBe('number');
    expect(importKind('decimal(12,2)')).toBe('number');
    expect(importKind('VARCHAR2(40)')).toBe('text');
    expect(importKind('timestamp with time zone')).toBe('date');
    expect(importKind('DATE')).toBe('date');
    expect(importKind('interval')).toBe('text');
    expect(importKind('bit')).toBe('bool');
    expect(importKind('boolean')).toBe('bool');
  });

  it('colonnes rapprochées par leur nom, ou par leur rang sans en-têtes', () => {
    const table = [col('ID'), col('NOM_CLIENT'), col('DATE_CREATION'), col('VILLE')];
    expect(autoMapping(table, ['Nom client', 'id', 'Date de création', 'Pays'], true)).toEqual([
      1, 0, 2, -1,
    ]);
    expect(autoMapping(table, ['#1', '#2'], false)).toEqual([0, 1, -1, -1]);
  });
});
