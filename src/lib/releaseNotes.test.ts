import { describe, expect, it } from 'vitest';
import changelog from '../../CHANGELOG.md?raw';
import { RELEASES, TRANSLATED_RELEASES } from '../help';
import {
  cleanItem,
  compareVersions,
  parseChangelog,
  releasesIn,
  releasesSince,
  startupNotice,
} from './releaseNotes';

const sample = `# Changelog

## [0.3.0](https://github.com/MrBiggleux/makeneko/compare/v0.2.0...v0.3.0) (2026-11-02)


### ✨ Nouveautés

* pipeline Azure ([#33](https://github.com/MrBiggleux/makeneko/issues/33)) ([abc1234](https://github.com/MrBiggleux/makeneko/commit/abc1234))
* **moteur:** étapes de nettoyage ([def5678](https://github.com/MrBiggleux/makeneko/commit/def5678))

### 🐛 Corrections

* expansion des macros ([0123abc](https://github.com/MrBiggleux/makeneko/commit/0123abc))

## 0.1.0 (2026-09-01)

### ✨ Nouveautés

* première version
`;

describe('notes de version', () => {
  it('découpe le changelog par version et par section, sans les liens', () => {
    const releases = parseChangelog(sample, ' : ');
    expect(releases.map((r) => [r.version, r.date])).toEqual([
      ['0.3.0', '2026-11-02'],
      ['0.1.0', '2026-09-01'],
    ]);
    expect(releases[0].sections).toEqual([
      { title: '✨ Nouveautés', items: ['pipeline Azure', 'moteur : étapes de nettoyage'] },
      { title: '🐛 Corrections', items: ['expansion des macros'] },
    ]);
    expect(cleanItem('voir [la doc](https://x) ([#1](https://y))')).toBe('voir la doc');
    expect(cleanItem('**engine:** cleanup steps')).toBe('engine: cleanup steps');
  });

  it('lit le CHANGELOG.md du dépôt', () => {
    const releases = parseChangelog(changelog);
    expect(releases.length).toBeGreaterThan(0);
    expect(releases[0].sections[0].items[0]).not.toMatch(/\]\(|https?:/);
  });

  it('traductions fidèles au changelog : mêmes sections, autant d’éléments', () => {
    const emoji = (title: string) => [...title][0];
    const latest = RELEASES[0]?.version ?? '0.0.0';
    const shape = (r: (typeof RELEASES)[number]) =>
      r.sections.map((s) => [emoji(s.title), s.items.length]);
    for (const [language, list = []] of Object.entries(TRANSLATED_RELEASES)) {
      expect(list.length, language).toBeGreaterThan(0);
      for (const release of list) {
        const original = RELEASES.find((r) => r.version === release.version);
        if (!original) {
          // Traduite d'avance : seulement une version à venir.
          expect(
            compareVersions(release.version, latest),
            `${language} ${release.version}`,
          ).toBeGreaterThan(0);
          continue;
        }
        expect(shape(release), `${language} ${release.version}`).toEqual(shape(original));
      }
    }
  });

  it('montre la traduction, sinon l’original', () => {
    const original = parseChangelog(sample);
    const fr = parseChangelog(
      '## 0.3.0\n\n### ✨ Nouveautés\n\n* aide\n* **onglets:** groupes',
      ' : ',
    );
    const shown = releasesIn('fr', original, { fr });
    expect(shown[0]).toMatchObject({ version: '0.3.0', date: '2026-11-02' });
    expect(shown[0].sections[0].items).toEqual(['aide', 'onglets : groupes']);
    expect(shown[1]).toMatchObject({ version: '0.1.0', untranslated: true });
    expect(releasesIn('en', original, { fr })).toBe(original);
  });

  it('compare les versions et choisit quoi montrer au démarrage', () => {
    expect(compareVersions('0.10.0', '0.9.1')).toBeGreaterThan(0);
    expect(compareVersions('1.2.3', '1.2.3-beta.1')).toBe(0);
    const releases = parseChangelog(sample);
    expect(releasesSince(releases, '0.1.0', '0.3.0').map((r) => r.version)).toEqual(['0.3.0']);
    expect(releasesSince(releases, null, '0.3.0')).toHaveLength(2);
    expect(startupNotice(null, '0.3.0', false)).toBe('tour');
    expect(startupNotice(null, '0.3.0', true)).toBe('releases');
    expect(startupNotice('0.2.0', '0.3.0', true)).toBe('releases');
    expect(startupNotice('0.3.0', '0.3.0', true)).toBeNull();
    // Retour à une version plus ancienne : rien.
    expect(startupNotice('0.4.0', '0.3.0', true)).toBeNull();
  });
});
