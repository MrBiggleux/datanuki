import { describe, expect, it } from 'vitest';
import {
  cleanFolder,
  groupWorksheets,
  hiddenBy,
  sqlFileName,
  worksheetFolders,
} from './worksheetGroups';
import type { SavedWorksheet } from './types';

const sheet = (
  name: string,
  extra: Partial<SavedWorksheet> = {},
  connectionId = 'pg',
): SavedWorksheet => ({
  id: name,
  connectionId,
  name,
  sql: `SELECT '${name}'`,
  schema: null,
  createdAt: 0,
  updatedAt: 0,
  ...extra,
});

const list = [
  sheet('Ventes du mois', { folder: 'Rapports/Mensuels' }),
  sheet('Clients actifs', { folder: 'Rapports' }),
  sheet('Bilan', { folder: ' Rapports / Mensuels/ ' }),
  sheet('Purge', { pinned: true, folder: 'Maintenance' }),
  sheet('Brouillon'),
  sheet('Autre base', {}, 'ora'),
];

describe('cleanFolder', () => {
  it('range les espaces et les barres', () => {
    expect(cleanFolder(' a / b/ ')).toBe('a/b');
    expect(cleanFolder('  ')).toBeNull();
    expect(cleanFolder(null)).toBeNull();
  });
});

describe('groupWorksheets', () => {
  it('épinglées, puis dossiers (parents d’abord), puis racine', () => {
    const groups = groupWorksheets(list, 'pg');
    expect(groups.pinned.map((w) => w.name)).toEqual(['Purge']);
    expect(groups.folders.map((f) => [f.path, f.depth, f.total])).toEqual([
      ['Rapports', 0, 3],
      ['Rapports/Mensuels', 1, 2],
    ]);
    expect(groups.folders[1].items.map((w) => w.name)).toEqual(['Bilan', 'Ventes du mois']);
    expect(groups.root.map((w) => w.name)).toEqual(['Brouillon']);
  });

  it('filtre sur le nom, le SQL et le dossier', () => {
    expect(groupWorksheets(list, 'pg', 'mensuels').folders.map((f) => f.path)).toEqual([
      'Rapports',
      'Rapports/Mensuels',
    ]);
    const groups = groupWorksheets(list, 'pg', 'brouillon');
    expect(groups.folders).toEqual([]);
    expect(groups.root).toHaveLength(1);
  });
});

describe('dossiers', () => {
  it('liste des dossiers de la connexion', () => {
    expect(worksheetFolders(list, 'pg')).toEqual(['Maintenance', 'Rapports', 'Rapports/Mensuels']);
  });

  it('masqué par un parent replié', () => {
    expect(hiddenBy('a/b/c', new Set(['a']))).toBe(true);
    expect(hiddenBy('a', new Set(['a']))).toBe(false);
    expect(hiddenBy('a/b', new Set(['b']))).toBe(false);
  });

  it('nom de fichier', () => {
    expect(sqlFileName('Ventes: 2026/10')).toBe('Ventes_ 2026_10.sql');
    expect(sqlFileName('  ')).toBe('feuille.sql');
  });
});
