import type { Messages } from '../../index';

export const schemaFilter: Messages['schemaFilter'] = {
  title: 'Prikazane šeme',
  menu: 'Prikazane šeme…',
  intro:
    'Izaberite šeme koje stablo i liste šema prikazuju za „{name}”. Ostale se i dalje mogu koristiti u upitima.',
  current: 'Šema naloga',
  currentHint: 'danas {name}, prati nalog veze',
  search: 'Potraži šemu…',
  shown: {
    one: 'prikazano {shown} od {count} šeme',
    few: 'prikazano {shown} od {count} šeme',
    other: 'prikazano {shown} od {count} šema',
  },
  noneChosen: 'Nijedna šema nije izabrana: biće prikazane sve.',
  account: 'nalog',
  system: 'sistemska',
  all: 'Sve',
  nothing: 'Nijednu',
  noMatch: 'Nijedna šema ne odgovara.',
  only: 'Prikaži samo ovu šemu',
  hide: 'Sakrij ovu šemu',
  showAll: 'Prikaži sve šeme',
  active: 'Prikazane šeme (filter je uključen)',
  hidden: {
    one: '{count} skrivena šema',
    few: '{count} skrivene šeme',
    other: '{count} skrivenih šema',
  },
};
