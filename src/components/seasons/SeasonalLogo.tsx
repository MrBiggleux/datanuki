import { SeasonalAccessory } from '@bestiaire/seasons';
import { useLogoAccessory, useOccasion } from '../../hooks/useSeason';
import { useT } from '../../i18n';
import { accessoryStyle } from '../../lib/seasonIcon';
import { useSeasons } from '../../store/seasons';
import { notify } from '../../store/toasts';

/**
 * Logo de Datanuki (accueil, onglet d'accueil) coiffé de l'accessoire de l'occasion (kit
 * `@bestiaire/seasons` : bonnet de Noël, chapeau de fête, oreilles de lapin, bonnet de laine,
 * couronne de fleurs, chapeau de paille, béret) quand le réglage « Logo de saison » est actif.
 * Cinq clics rapprochés le lui mettent ou le lui ôtent, le temps de la session (une surprise :
 * le réglage reste le moyen de choisir).
 */
export function SeasonalLogo({ className }: { className: string }) {
  const t = useT();
  const occasion = useOccasion();
  const shown = useLogoAccessory();
  const onClick = () => {
    if (useSeasons.getState().clickLogo(performance.now(), shown))
      notify.flash(t(`seasons.logo.${occasion}`));
  };
  return (
    // Astuce React : le clic remonte aussi au bouton parent (onglet d'accueil), qui garde son rôle.
    <span className={`seasonal-logo ${className}-wrap`} style={accessoryStyle} onClick={onClick}>
      <img src="/datanuki.svg" alt="" className={className} draggable={false} />
      {/* Astuce React : `key` recrée l'accessoire quand l'occasion change : il retombe sur le logo. */}
      {shown && <SeasonalAccessory key={occasion} occasion={occasion} />}
    </span>
  );
}
