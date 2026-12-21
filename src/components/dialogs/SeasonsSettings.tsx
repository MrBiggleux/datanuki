import type { Occasion } from '@bestiaire/seasons';
import {
  CalendarClock,
  Egg,
  Flower2,
  Leaf,
  PartyPopper,
  Snowflake,
  Sun,
  TreePine,
  type LucideIcon,
} from 'lucide-react';
import { useToday } from '../../hooks/useSeason';
import { useSkyState } from '../../hooks/useTheme';
import { useT, type MessageKey } from '../../i18n';
import { occasionFor, type SeasonShown, type SkyState } from '../../lib/seasons';
import { useSettings } from '../../store/settings';
import { Select, type SelectItem } from '../Select';
import { Segmented, Setting, Switch } from '../ui';

const ICONS: Record<Occasion, LucideIcon> = {
  christmas: TreePine,
  newYear: PartyPopper,
  easter: Egg,
  winter: Snowflake,
  spring: Flower2,
  summer: Sun,
  autumn: Leaf,
};

/** Textes de l'état du ciel (`useSkyState`) ; `off` : l'interrupteur suffit à le dire. */
const SKY_STATES: Record<Exclude<SkyState, 'off'>, MessageKey> = {
  on: 'seasons.settings.skyOn',
  theme: 'seasons.settings.skyTheme',
  animations: 'seasons.settings.skyAnimations',
  lite: 'seasons.settings.skyLite',
  system: 'seasons.settings.skySystem',
};

/**
 * « Saisons et fêtes » dans Réglages › Apparence (kit `@bestiaire/seasons`) : occasion montrée,
 * hémisphère, calendrier des fêtes, ciel animé des thèmes « Saisons » et accessoire du logo.
 */
export function SeasonsSettings() {
  const t = useT();
  // Astuce React : un sélecteur étroit par champ ; la section ne se re-rend que si l'un d'eux
  // change, pas à chaque changement des réglages.
  const shown = useSettings((s) => s.seasonShown);
  const hemisphere = useSettings((s) => s.seasonHemisphere);
  const calendar = useSettings((s) => s.seasonCalendar);
  const sky = useSettings((s) => s.seasonalSky);
  const logo = useSettings((s) => s.seasonalLogo);
  const set = useSettings((s) => s.set);
  const today = useToday();
  const skyState = useSkyState();
  // Occasion de la date, nommée dans l'option « Automatique » quel que soit le choix.
  const dated = occasionFor('auto', today, { hemisphere, calendar });

  const option = (occasion: Occasion): SelectItem<SeasonShown> => {
    const OccasionIcon = ICONS[occasion];
    return {
      value: occasion,
      label: t(`seasons.occasions.${occasion}`),
      icon: <OccasionIcon size={14} />,
    };
  };
  const options: SelectItem<SeasonShown>[] = [
    {
      value: 'auto',
      label: t('seasons.settings.auto', { occasion: t(`seasons.occasions.${dated}`) }),
      icon: <CalendarClock size={14} />,
    },
    '-',
    option('christmas'),
    option('newYear'),
    option('easter'),
    '-',
    option('winter'),
    option('spring'),
    option('summer'),
    option('autumn'),
  ];
  const skyDesc = t('seasons.settings.skyDesc');

  return (
    <>
      <h3>{t('seasons.settings.title')}</h3>
      <Setting title={t('seasons.settings.shown')} desc={t('seasons.settings.shownDesc')}>
        <Select<SeasonShown>
          className="settings-select"
          // L'option automatique nomme l'occasion : « Automatique (Noël) ».
          style={{ minWidth: 220 }}
          aria-label={t('seasons.settings.shown')}
          value={shown}
          onChange={(seasonShown) => set({ seasonShown })}
          options={options}
        />
      </Setting>
      <Setting title={t('seasons.settings.hemisphere')} desc={t('seasons.settings.hemisphereDesc')}>
        <Segmented
          value={hemisphere}
          onChange={(seasonHemisphere) => set({ seasonHemisphere })}
          options={[
            { value: 'north', label: t('seasons.settings.north') },
            { value: 'south', label: t('seasons.settings.south') },
          ]}
        />
      </Setting>
      <Setting title={t('seasons.settings.calendar')} desc={t('seasons.settings.calendarDesc')}>
        <Segmented
          value={calendar}
          onChange={(seasonCalendar) => set({ seasonCalendar })}
          options={[
            { value: 'western', label: t('seasons.settings.western') },
            { value: 'orthodox', label: t('seasons.settings.orthodox') },
          ]}
        />
      </Setting>
      <Setting
        title={t('seasons.settings.sky')}
        desc={skyState === 'off' ? skyDesc : `${skyDesc}. ${t(SKY_STATES[skyState])}`}
      >
        <Switch
          label={t('seasons.settings.sky')}
          on={sky}
          onChange={(seasonalSky) => set({ seasonalSky })}
        />
      </Setting>
      <Setting title={t('seasons.settings.logo')} desc={t('seasons.settings.logoDesc')}>
        <Switch
          label={t('seasons.settings.logo')}
          on={logo}
          onChange={(seasonalLogo) => set({ seasonalLogo })}
        />
      </Setting>
    </>
  );
}
