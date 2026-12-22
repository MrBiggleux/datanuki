import { describe, expect, it } from 'vitest';
import { occasionFor, skyState } from './seasons';

describe('saisons', () => {
  it('occasion de la date, ou celle choisie', () => {
    const christmasEve = new Date(2026, 11, 24, 12);
    expect(occasionFor('auto', christmasEve, {})).toBe('christmas');
    expect(occasionFor('autumn', christmasEve, {})).toBe('autumn');
    expect(occasionFor('auto', new Date(2027, 0, 1, 9), {})).toBe('newYear');
    // Hémisphère sud : l'été de juillet est un hiver.
    expect(occasionFor('auto', new Date(2026, 6, 14, 12), { hemisphere: 'south' })).toBe('winter');
    // Pâques orthodoxe 2026 : le 12 avril (l’occidentale tombe le 5).
    expect(occasionFor('auto', new Date(2026, 3, 12, 12), { calendar: 'orthodox' })).toBe('easter');
    expect(occasionFor('auto', new Date(2026, 3, 12, 12), {})).toBe('spring');
  });

  it('le ciel ne s’anime qu’avec un thème « Saisons » et les animations', () => {
    const on = {
      setting: true,
      palette: 'seasonal-dark-winter',
      animations: true,
      lite: false,
      reducedMotion: false,
    };
    expect(skyState(on)).toBe('on');
    expect(skyState({ ...on, setting: false })).toBe('off');
    expect(skyState({ ...on, palette: 'datanuki-dark' })).toBe('theme');
    expect(skyState({ ...on, animations: false })).toBe('animations');
    expect(skyState({ ...on, lite: true })).toBe('lite');
    expect(skyState({ ...on, reducedMotion: true })).toBe('system');
    // Le réglage coupé l'emporte : la description n'ajoute rien.
    expect(skyState({ ...on, setting: false, palette: 'nord', animations: false })).toBe('off');
  });
});
