import { describe, expect, it } from 'vitest';
import { filterObjects, matchesStatus, STATUS_CHOICES, statusesOf } from './objectState';
import type { DbObject, ObjectKind } from './types';

const object = (name: string, kind: ObjectKind, more: Partial<DbObject> = {}): DbObject => ({
  schema: 'HR',
  name,
  kind,
  ...more,
});

describe('statusesOf', () => {
  it('réunit invalide et les autres états', () => {
    expect(statusesOf({})).toEqual([]);
    expect(statusesOf({ invalid: true })).toEqual(['invalid']);
    expect(statusesOf({ invalid: true, states: ['disabled'] })).toEqual(['invalid', 'disabled']);
  });
  it('ne dit pas invalide un objet en erreur', () => {
    expect(statusesOf({ invalid: true, states: ['error', 'disabled'] })).toEqual([
      'error',
      'disabled',
    ]);
  });
});

describe('matchesStatus', () => {
  it('laisse tout passer sans choix', () => {
    expect(matchesStatus({}, [])).toBe(true);
    expect(matchesStatus({ invalid: true }, [])).toBe(true);
  });
  it('retient un objet dès qu’un de ses états est choisi', () => {
    const trigger = { invalid: true, states: ['error' as const, 'disabled' as const] };
    expect(matchesStatus(trigger, ['disabled'])).toBe(true);
    expect(matchesStatus(trigger, ['stale', 'error'])).toBe(true);
    expect(matchesStatus(trigger, ['invalid'])).toBe(false);
  });
  it('« normal » : seulement les objets sans état', () => {
    expect(matchesStatus({}, ['normal'])).toBe(true);
    expect(matchesStatus({}, ['disabled'])).toBe(false);
    expect(matchesStatus({ states: ['disabled'] }, ['normal'])).toBe(false);
  });
});

describe('filterObjects', () => {
  const tables = [object('EMPLOYEES', 'table'), object('JOBS', 'table')];
  const children = [
    object('FK_JOB', 'foreign-key', { parent: 'EMPLOYEES', states: ['disabled'] }),
    object('CK_SALARY', 'constraint', { parent: 'EMPLOYEES', states: ['not-validated'] }),
  ];
  const names = (name: string, choices: Parameters<typeof filterObjects>[2]) =>
    filterObjects(tables, name, choices, children).map((f) => [
      f.object.name,
      ...f.flagged.map((c) => c.name),
    ]);

  it('filtre par nom seul, sans les contraintes', () => {
    expect(names(' emp ', [])).toEqual([['EMPLOYEES']]);
  });
  it('retient une table pour ses contraintes', () => {
    expect(names('', ['disabled'])).toEqual([['EMPLOYEES', 'FK_JOB']]);
    expect(names('', ['disabled', 'not-validated'])).toEqual([
      ['EMPLOYEES', 'FK_JOB', 'CK_SALARY'],
    ]);
    expect(names('', ['error'])).toEqual([]);
  });
  it('cherche le nom dans la table ou dans la contrainte', () => {
    expect(names('ck_', ['disabled', 'not-validated'])).toEqual([['EMPLOYEES', 'CK_SALARY']]);
    expect(names('employees', ['disabled'])).toEqual([['EMPLOYEES', 'FK_JOB']]);
    expect(names('jobs', ['disabled'])).toEqual([]);
  });
  it('« normal » garde les tables, sans état propre', () => {
    expect(names('', ['normal'])).toEqual([['EMPLOYEES'], ['JOBS']]);
  });
  it('filtre les déclencheurs par leur propre état', () => {
    const triggers = [
      object('T1', 'trigger', { states: ['disabled'] }),
      object('T2', 'trigger', { invalid: true }),
      object('T3', 'trigger'),
    ];
    expect(filterObjects(triggers, '', ['disabled', 'invalid']).map((f) => f.object.name)).toEqual([
      'T1',
      'T2',
    ]);
  });
});

it('chaque base qui a des états propose aussi « normal »', () => {
  for (const choices of Object.values(STATUS_CHOICES))
    if (choices.length) expect(choices.at(-1)).toBe('normal');
});
