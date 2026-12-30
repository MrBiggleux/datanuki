import { describe, expect, it } from 'vitest';
import { filterComponents, type LicenseComponent } from './licenses';

const component = (
  name: string,
  license: string,
  kind: LicenseComponent['kind'],
  via?: string,
): LicenseComponent => ({ name, version: '1.2.0', license, kind, via, url: '', notices: [] });

const all = [
  component('serde', 'MIT OR Apache-2.0', 'rust'),
  component('react', 'MIT', 'npm'),
  component('RE2', 'BSD-3-Clause', 'native', 'DuckDB'),
];
const names = (query: string, kind: Parameters<typeof filterComponents>[2] = 'all') =>
  filterComponents(all, query, kind).map((c) => c.name);

describe('filterComponents', () => {
  it('garde tout sans recherche', () => {
    expect(names('  ')).toEqual(['serde', 'react', 'RE2']);
  });
  it('cherche dans le nom, la licence et le composant porteur, sans la casse', () => {
    expect(names('re2')).toEqual(['RE2']);
    expect(names('duckdb')).toEqual(['RE2']);
    expect(names('mit')).toEqual(['serde', 'react']);
  });
  it('demande chaque mot', () => {
    expect(names('mit apache')).toEqual(['serde']);
  });
  it('limite à une origine', () => {
    expect(names('', 'npm')).toEqual(['react']);
    expect(names('mit', 'native')).toEqual([]);
  });
});
