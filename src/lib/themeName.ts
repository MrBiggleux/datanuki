import { t, type MessageKey } from '../i18n';
import type { ThemeInfo } from './themes';

/**
 * Nom affiché d'un thème, dans la langue de l'interface. À part de themes.ts : celui-ci est
 * importé par les réglages, que l'i18n importe à son tour (import circulaire).
 */
export const themeName = (theme: ThemeInfo) =>
  theme.name ?? t(`common.themes.${theme.id}` as MessageKey);
