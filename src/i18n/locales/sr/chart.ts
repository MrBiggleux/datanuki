import type { Messages } from '../../index';

export const chart: Messages['chart'] = {
  title: 'Grafikon rezultata',
  nothing: 'Nema šta da se prikaže: potrebna je bar jedna kolona sa brojevima.',
  other: 'Ostalo',
  x: 'X osa',
  y: 'Vrednosti',
  slices: 'Delovi',
  types: { line: 'Linija', bar: 'Stubići', pie: 'Pita', scatter: 'Dijagram rasipanja' },
  views: { grid: 'Tabela', record: 'Zapis (red po red)', chart: 'Grafikon', map: 'Mapa' },
  folded: {
    one: '{count} kategorija je grupisana u „Ostalo”.',
    few: '{count} kategorije su grupisane u „Ostalo”.',
    other: '{count} kategorija je grupisano u „Ostalo”.',
  },
  skipped: {
    one: '{count} red bez čitljive vrednosti je zanemaren.',
    few: '{count} reda bez čitljive vrednosti su zanemarena.',
    other: '{count} redova bez čitljive vrednosti je zanemareno.',
  },
  map: {
    nothing:
      'Nema geopodataka: kolone geografske širine / dužine, ili geometrije u WKT, GeoJSON ili WKB formatu.',
    zoomIn: 'Uvećaj',
    zoomOut: 'Umanji',
    fit: 'Prilagodi podacima',
    credit: 'Podloga: Natural Earth',
    creditOsm: '© OpenStreetMap saradnici',
    tilesOn:
      'OpenStreetMap podloga (na mreži): prikazana oblast se traži od tile.openstreetmap.org, podaci iz baze se ne šalju',
    tilesOff: 'Nazad na ugrađenu podlogu, bez mreže',
    placed: {
      one: '{count} red postavljen',
      few: '{count} reda postavljena',
      other: '{count} redova postavljeno',
    },
    unplaced: { one: '{count} bez položaja', other: '{count} bez položaja' },
  },
};
