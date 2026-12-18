import { useSantaHat } from '../hooks/useSantaHat';
import { useFestiveTheme } from '../hooks/useTheme';
import { SANTA_HAT, hatSeason } from '../lib/festive';
import { useT } from '../i18n';
import { useFestive } from '../store/festive';
import { notify } from '../store/toasts';

/**
 * Logo de Datanuki (accueil, onglet d'accueil), coiffé du bonnet de saison du 1er décembre au
 * 6 janvier. Avec un thème des fêtes ou pendant la saison, cinq clics rapprochés lui mettent
 * le bonnet ou le lui ôtent.
 */
export function FestiveLogo({ className }: { className: string }) {
  const festive = useFestiveTheme();
  const hat = useSantaHat();
  const t = useT();
  const onClick = () => {
    if (!festive && !hatSeason(new Date())) return;
    if (useFestive.getState().clickLogo(performance.now(), hat)) notify.flash(t('app.festive.hat'));
  };
  return (
    // Astuce React : le clic remonte aussi au bouton parent (onglet d'accueil), qui garde son rôle.
    <span className={`festive-logo ${className}-wrap`} onClick={onClick}>
      <img src="/datanuki.svg" alt="" className={className} draggable={false} />
      {hat && <SantaHat />}
    </span>
  );
}

/** Bonnet en SVG, couleurs du thème (`--festive-red`, `--festive-fur`). */
function SantaHat() {
  return (
    <svg
      className="santa-hat"
      viewBox={`0 0 ${SANTA_HAT.width} ${SANTA_HAT.height}`}
      aria-hidden="true"
    >
      <path className="santa-hat-red" d={SANTA_HAT.cone} />
      <rect
        className="santa-hat-fur"
        x={SANTA_HAT.brim.x}
        y={SANTA_HAT.brim.y}
        width={SANTA_HAT.brim.width}
        height={SANTA_HAT.brim.height}
        rx={SANTA_HAT.brim.radius}
      />
      <circle className="santa-hat-fur" {...SANTA_HAT.pompom} />
    </svg>
  );
}
