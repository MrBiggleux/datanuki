import type { Messages } from '../../index';
import { common } from './common';
import { app } from './app';
import { home } from './home';
import { connection } from './connection';
import { workspace } from './workspace';
import { plan } from './plan';
import { dialogs } from './dialogs';
import { errors } from './errors';
import { worksheets } from './worksheets';
import { files } from './files';
import { designer } from './designer';
import { diagram } from './diagram';
import { edmx } from './edmx';
import { efcore } from './efcore';
import { notifications } from './notifications';

/** Référence des traductions : son type définit les clés (voir i18n/index.ts). */
export const en: Messages = {
  common,
  app,
  home,
  connection,
  workspace,
  plan,
  dialogs,
  errors,
  worksheets,
  files,
  designer,
  diagram,
  edmx,
  efcore,
  notifications,
};
