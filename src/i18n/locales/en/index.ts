import type { Messages } from '../../index';
import { common } from './common';
import { compile } from './compile';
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
import { assist } from './assist';
import { compare } from './compare';
import { imports } from './import';
import { schemaFilter } from './schemaFilter';
import { search } from './search';
import { check } from './check';
import { multiRun } from './multiRun';
import { params } from './params';
import { dataImport } from './dataImport';
import { activity } from './activity';
import { admin } from './admin';
import { dependencies } from './dependencies';
import { resultCompare } from './resultCompare';
import { chart } from './chart';
import { snippets } from './snippets';
import { constants } from './constants';
import { gridFormat } from './gridFormat';
import { collection } from './collection';
import { share } from './share';
import { invalid } from './invalid';
import { objectState } from './objectState';
import { treeCommands } from './treeCommands';
import { licenses } from './licenses';
import { listen } from './listen';
import { watches } from './watches';
import { journal } from './journal';
import { profile } from './profile';
import { structure } from './structure';
import { dataView } from './dataView';
import { gridFilter, gridLayout, gridRecord } from './gridTools';
import { masking } from './masking';
import { runbooks } from './runbooks';
import { debugger_ } from './debugger';
import { timeTravel } from './timeTravel';
import { unitTests } from './unitTests';
import { utplsqlSetup } from './utplsqlSetup';
import { azure } from './azure';
import { prerequisites } from './prerequisites';
import { safeguards } from './safeguards';
import { ssh } from './ssh';
import { palette } from './palette';
import { exports } from './exports';
import { entra } from './entra';
import { checkup } from './checkup';
import { diagnosis } from './diagnosis';
import { terminal } from './terminal';
import { updates } from './updates';
import { attach } from './attach';
import { copy } from './copy';
import { subset } from './subset';
import { dataFiles } from './dataFiles';
import { newDatabase } from './newDatabase';
import { modeler } from './modeler';
import { seasons } from './seasons';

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
  assist,
  compare,
  import: imports,
  schemaFilter,
  search,
  check,
  multiRun,
  params,
  dataImport,
  activity,
  admin,
  dependencies,
  resultCompare,
  chart,
  snippets,
  constants,
  gridFormat,
  collection,
  share,
  compile,
  invalid,
  objectState,
  treeCommands,
  licenses,
  listen,
  watches,
  journal,
  profile,
  structure,
  dataView,
  gridFilter,
  gridLayout,
  gridRecord,
  masking,
  runbooks,
  debugger: debugger_,
  timeTravel,
  unitTests,
  utplsqlSetup,
  azure,
  prerequisites,
  safeguards,
  ssh,
  palette,
  exports,
  entra,
  checkup,
  diagnosis,
  terminal,
  updates,
  attach,
  copy,
  subset,
  dataFiles,
  newDatabase,
  modeler,
  seasons,
};
