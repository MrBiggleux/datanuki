import type { Messages } from '../../index';

export const chart: Messages['chart'] = {
  title: 'Result chart',
  nothing: 'Nothing to plot: at least one numeric column is needed.',
  other: 'Other',
  x: 'X axis',
  y: 'Values',
  slices: 'Slices',
  types: { line: 'Line', bar: 'Bars', pie: 'Pie', scatter: 'Scatter plot' },
  views: { grid: 'Grid', record: 'Record (one row at a time)', chart: 'Chart', map: 'Map' },
  folded: {
    one: '{count} category grouped into “Other”.',
    other: '{count} categories grouped into “Other”.',
  },
  skipped: {
    one: '{count} row without a readable value ignored.',
    other: '{count} rows without a readable value ignored.',
  },
  map: {
    nothing: 'No geodata: latitude / longitude columns, or WKT, GeoJSON or WKB geometries.',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    fit: 'Fit to data',
    credit: 'Basemap: Natural Earth',
    creditOsm: '© OpenStreetMap contributors',
    tilesOn:
      'OpenStreetMap basemap (online): the area shown is requested from tile.openstreetmap.org, no database data is sent',
    tilesOff: 'Back to the built-in basemap, no network',
    placed: { one: '{count} row placed', other: '{count} rows placed' },
    unplaced: { one: '{count} without a position', other: '{count} without a position' },
  },
};
