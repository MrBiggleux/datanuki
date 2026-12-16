import type { Messages } from '../../index';

export const treeCommands: Messages['treeCommands'] = {
  confirm: {
    one: 'Ova naredba će se izvršiti u sesiji kartice:',
    few: 'Ove {count} naredbe će se izvršiti u sesiji kartice:',
    other: 'Ovih {count} naredbi će se izvršiti u sesiji kartice:',
  },
  run: 'Izvrši',
  nothing: 'Ovde nema šta da se uradi.',
  done: {
    one: '{count} naredba izvršena',
    few: '{count} naredbe izvršene',
    other: '{count} naredbi izvršeno',
  },
  failed: '{title}: neuspeh kod naredbe {index}',
  enableTrigger: 'Uključi okidač',
  disableTrigger: 'Isključi okidač',
  enableAllTriggers: 'Uključi sve okidače',
  disableAllTriggers: 'Isključi sve okidače',
  enableConstraint: 'Uključi ograničenje',
  disableConstraint: 'Isključi ograničenje',
  enableAllConstraints: 'Uključi sva ograničenja',
  disableAllConstraints: 'Isključi sva ograničenja',
  rebuildIndex: 'Ponovo izgradi indeks',
  rebuildIndexes: 'Ponovo izgradi indekse',
  refreshView: 'Osveži podatke',
  refreshAllViews: 'Osveži sve materijalizovane poglede',
  gatherStats: 'Ponovo izračunaj statistike',
  recompileInvalid: 'Ponovo kompajliraj neispravne objekte',
  recompileInvalidHint:
    'Ponovo kompajlira sve neispravne objekte ovog foldera, u više prolaza, na posebnoj konekciji',
};
