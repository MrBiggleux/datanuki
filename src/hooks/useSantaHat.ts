import { hatSeason } from '../lib/festive';
import { useFestive } from '../store/festive';
import { useSettings } from '../store/settings';

/**
 * Le logo porte-t-il le bonnet ? Celui choisi par les clics sur le logo, sinon celui de la
 * saison (1er décembre → 6 janvier, réglage `seasonalHat`).
 */
export function useSantaHat(): boolean {
  const seasonal = useSettings((s) => s.seasonalHat);
  const chosen = useFestive((s) => s.hat);
  return chosen ?? (seasonal && hatSeason(new Date()));
}
