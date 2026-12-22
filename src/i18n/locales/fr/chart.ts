export const chart = {
  title: 'Graphique du résultat',
  nothing: 'Rien à tracer : il faut au moins une colonne de nombres.',
  other: 'Autres',
  x: 'Axe X',
  y: 'Valeurs',
  slices: 'Parts',
  types: { line: 'Courbe', bar: 'Barres', pie: 'Secteurs', scatter: 'Nuage de points' },
  views: {
    grid: 'Grille',
    record: 'Fiche (une ligne à la fois)',
    chart: 'Graphique',
    map: 'Carte',
  },
  folded: {
    one: '{count} catégorie regroupée dans « Autres ».',
    other: '{count} catégories regroupées dans « Autres ».',
  },
  skipped: {
    one: '{count} ligne sans valeur lisible ignorée.',
    other: '{count} lignes sans valeur lisible ignorées.',
  },
  map: {
    nothing:
      'Aucune géodonnée : colonnes latitude / longitude, ou géométries en WKT, GeoJSON ou WKB.',
    zoomIn: 'Zoomer',
    zoomOut: 'Dézoomer',
    fit: 'Ajuster aux données',
    credit: 'Fond : Natural Earth',
    creditOsm: '© les contributeurs d’OpenStreetMap',
    tilesOn:
      'Fond OpenStreetMap (en ligne) : la zone affichée est demandée à tile.openstreetmap.org, aucune donnée de la base n’est envoyée',
    tilesOff: 'Revenir au fond embarqué, sans réseau',
    placed: { one: '{count} ligne placée', other: '{count} lignes placées' },
    unplaced: { one: '{count} sans position', other: '{count} sans position' },
  },
};
