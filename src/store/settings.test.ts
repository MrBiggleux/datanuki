import { describe, expect, it } from 'vitest';
import { autoCommitFor, migrateSettings, useSettings } from './settings';

describe('validation automatique', () => {
  it('manuelle par défaut, remplacée par type de base', () => {
    useSettings.setState({ autoCommit: false, autoCommitByProvider: {} });
    expect(autoCommitFor('oracle')).toBe(false);
    useSettings.setState({ autoCommitByProvider: { sqlite: true, oracle: false } });
    expect(autoCommitFor('sqlite')).toBe(true);
    expect(autoCommitFor('postgres')).toBe(false);
    useSettings.setState({ autoCommit: true });
    expect(autoCommitFor('postgres')).toBe(true);
    expect(autoCommitFor('oracle')).toBe(false);
    expect(autoCommitFor(undefined)).toBe(true);
  });

  it('réglages d’une version précédente : passés en validation manuelle une fois', () => {
    expect(migrateSettings({ autoCommit: true, maxRows: 500 }, 1)).toMatchObject({
      autoCommit: false,
      maxRows: 500,
    });
    expect(migrateSettings({ autoCommit: true }, 2).autoCommit).toBe(true);
  });
});
