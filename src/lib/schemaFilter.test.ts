import { describe, expect, it } from 'vitest';
import {
  ALL_SCHEMAS,
  connectionFilter,
  isActive,
  onlySchema,
  shownSchemas,
  withoutSchema,
} from './schemaFilter';
import type { SchemaInfo } from './types';

const schema = (name: string, isDefault = false, isSystem = false): SchemaInfo => ({
  name,
  isDefault,
  isSystem,
});
const SCHEMAS = [
  schema('RH_APP', true),
  schema('RH_COMMUN'),
  schema('COMPTA'),
  schema('SYS', false, true),
];
const names = (list: SchemaInfo[]) => list.map((s) => s.name);

describe('schémas affichés', () => {
  it('affiche tout sans filtre ou avec un filtre vide', () => {
    expect(shownSchemas(SCHEMAS, null)).toBe(SCHEMAS);
    expect(shownSchemas(SCHEMAS, { current: false, names: [] })).toBe(SCHEMAS);
    expect(isActive({ current: false, names: [] })).toBe(false);
  });

  it('garde le schéma du compte et les noms choisis, casse ignorée', () => {
    expect(names(shownSchemas(SCHEMAS, { current: true, names: [] }))).toEqual(['RH_APP']);
    expect(names(shownSchemas(SCHEMAS, { current: true, names: ['rh_commun'] }))).toEqual([
      'RH_APP',
      'RH_COMMUN',
    ]);
  });

  it('garde le schéma courant d’un sélecteur même filtré', () => {
    expect(names(shownSchemas(SCHEMAS, { current: true, names: [] }, 'COMPTA'))).toEqual([
      'RH_APP',
      'COMPTA',
    ]);
  });

  it('ne garde qu’un schéma, ou tous sauf un', () => {
    expect(onlySchema(SCHEMAS[0])).toEqual({ current: true, names: [] });
    expect(onlySchema(SCHEMAS[2])).toEqual({ current: false, names: ['COMPTA'] });
    expect(withoutSchema(SCHEMAS, null, SCHEMAS[2])).toEqual({
      current: true,
      names: ['RH_COMMUN', 'SYS'],
    });
    expect(withoutSchema(SCHEMAS, { current: true, names: ['COMPTA'] }, SCHEMAS[0])).toEqual({
      current: false,
      names: ['COMPTA'],
    });
  });
});

describe('connectionFilter', () => {
  it('Oracle, ou schéma fixé : le schéma courant seul par défaut', () => {
    expect(connectionFilter({ provider: 'oracle' })).toEqual({ current: true, names: [] });
    expect(connectionFilter({ provider: 'postgres', schema: 'ventes' })).toEqual({
      current: true,
      names: [],
    });
    expect(connectionFilter({ provider: 'postgres' })).toBeNull();
  });

  it('choix enregistré : gardé, « Tout afficher » compris', () => {
    expect(connectionFilter({ provider: 'oracle', schemaFilter: ALL_SCHEMAS })).toBe(ALL_SCHEMAS);
    expect(isActive(ALL_SCHEMAS)).toBe(false);
    const names = { current: false, names: ['HR'] };
    expect(connectionFilter({ provider: 'oracle', schemaFilter: names })).toBe(names);
  });
});
