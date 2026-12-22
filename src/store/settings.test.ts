import { describe, expect, it } from 'vitest';
import { autoCommitFor, mergeSettings, migrateSettings, useSettings } from './settings';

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

describe('saisons', () => {
  it('réglages des thèmes des fêtes repris par les saisons (version 3)', () => {
    const migrated = migrateSettings(
      {
        darkTheme: 'festive-dark',
        lightTheme: 'festive-light',
        snowfall: false,
        seasonalHat: false,
      },
      2,
    );
    expect(migrated).toMatchObject({
      darkTheme: 'seasonal-dark',
      lightTheme: 'seasonal-light',
      seasonalSky: false,
      seasonalLogo: false,
    });
    expect(migrated).not.toHaveProperty('snowfall');
    expect(migrated).not.toHaveProperty('seasonalHat');
    // Autres thèmes inchangés ; réglages absents : ceux par défaut, au chargement.
    expect(migrateSettings({ darkTheme: 'nord' }, 2)).toEqual({ darkTheme: 'nord' });
  });

  it('valeurs inconnues des saisons remplacées par celles par défaut', () => {
    const defaults = useSettings.getState();
    const merged = mergeSettings(
      { seasonShown: 'halloween', seasonHemisphere: 'east', seasonCalendar: 'orthodox' },
      defaults,
    );
    expect(merged.seasonShown).toBe('auto');
    expect(merged.seasonHemisphere).toBe('north');
    expect(merged.seasonCalendar).toBe('orthodox');
    expect(mergeSettings({ seasonShown: 'easter' }, defaults).seasonShown).toBe('easter');
  });
});
