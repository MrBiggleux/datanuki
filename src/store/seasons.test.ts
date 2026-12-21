import { beforeEach, describe, expect, it } from 'vitest';
import { useSeasons } from './seasons';

describe('surprises des saisons', () => {
  beforeEach(() => useSeasons.setState({ accessory: null, clicks: [] }));

  it('met l’accessoire au cinquième clic rapproché, puis l’ôte au cinquième suivant', () => {
    const { clickLogo } = useSeasons.getState();
    expect([1, 2, 3, 4].map((i) => clickLogo(i * 100, false))).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(clickLogo(500, false)).toBe(true);
    expect(useSeasons.getState().accessory).toBe(true);
    for (let i = 0; i < 4; i++) clickLogo(1000 + i * 100, true);
    // Ôté : ce n'est pas un accessoire qu'on vient de mettre.
    expect(clickLogo(1400, true)).toBe(false);
    expect(useSeasons.getState().accessory).toBe(false);
  });

  it('des clics trop espacés ne comptent pas', () => {
    const { clickLogo } = useSeasons.getState();
    for (let i = 0; i < 5; i++) expect(clickLogo(i * 1000, false)).toBe(false);
    expect(useSeasons.getState().accessory).toBeNull();
  });
});
