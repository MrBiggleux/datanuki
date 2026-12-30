import { describe, expect, it } from 'vitest';
import {
  CHECK_EVERY_MS,
  checkDue,
  isBusy,
  progressRatio,
  releaseDate,
  releaseUrl,
  updateNotice,
} from './updates';
import type { UpdateInfo } from './types';

const info: UpdateInfo = {
  version: '0.9.0',
  currentVersion: '0.8.1',
  date: '2026-12-20T10:00:00Z',
  notes: null,
  download: null,
};

describe('mises à jour', () => {
  it('vérifie au premier passage puis toutes les six heures', () => {
    const now = 1_000_000_000;
    expect(checkDue(null, now)).toBe(true);
    expect(checkDue(now - 1000, now)).toBe(false);
    expect(checkDue(now - CHECK_EVERY_MS, now)).toBe(true);
  });

  it('calcule l’avancement, indéterminé sans taille', () => {
    expect(progressRatio(null)).toBeNull();
    expect(progressRatio({ received: 10, total: null })).toBeNull();
    expect(progressRatio({ received: 10, total: 0 })).toBeNull();
    expect(progressRatio({ received: 25, total: 100 })).toBe(0.25);
    expect(progressRatio({ received: 120, total: 100 })).toBe(1);
  });

  it('montre la pastille selon l’étape, sauf version ignorée', () => {
    expect(updateNotice('available', null, null)).toBe('none');
    expect(updateNotice('available', info, null)).toBe('available');
    expect(updateNotice('available', info, '0.9.0')).toBe('none');
    expect(updateNotice('available', info, '0.8.5')).toBe('available');
    expect(updateNotice('downloading', info, '0.9.0')).toBe('downloading');
    expect(updateNotice('ready', info, null)).toBe('ready');
    expect(updateNotice('installing', info, null)).toBe('ready');
    expect(updateNotice('failed', info, null)).toBe('none');
    expect(updateNotice('upToDate', info, null)).toBe('none');
  });

  it('bloque les actions pendant une recherche, un téléchargement ou une installation', () => {
    expect(isBusy('checking')).toBe(true);
    expect(isBusy('downloading')).toBe(true);
    expect(isBusy('installing')).toBe(true);
    expect(isBusy('available')).toBe(false);
    expect(isBusy('ready')).toBe(false);
    expect(isBusy('failed')).toBe(false);
  });

  it('donne la page d’une version et sa date', () => {
    expect(releaseUrl('0.9.0')).toBe('https://github.com/MrBiggleux/datanuki/releases/tag/v0.9.0');
    expect(releaseDate('fr-FR', null)).toBe('');
    expect(releaseDate('fr-FR', 'pas une date')).toBe('');
    expect(releaseDate('fr-FR', '2026-12-20T10:00:00Z')).toBe('20 décembre 2026');
  });
});
