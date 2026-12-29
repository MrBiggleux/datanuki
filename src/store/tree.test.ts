import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { backend } from '../lib/backend';
import type { DbObject } from '../lib/types';
import { treeOf, useTree } from './tree';

vi.mock('./sessions', () => ({ sessionOf: () => ({ info: { sessionId: 's' } }) }));

const key: DbObject = {
  schema: 'HR',
  name: 'FK',
  kind: 'foreign-key',
  parent: 'T',
  states: ['disabled'],
};

beforeEach(() => {
  useTree.setState({ byTab: {} });
  vi.spyOn(backend, 'tableObjects').mockResolvedValue([]);
  vi.spyOn(backend, 'objects').mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

const settle = () => new Promise((resolve) => setTimeout(resolve));

it('relit une seule fois les états des tables après une commande, filtre actif', async () => {
  const read = vi.spyOn(backend, 'tableStates').mockResolvedValue([key]);
  const store = useTree.getState();
  store.setStatuses('t', ['disabled']);
  await store.loadTableStates('t', 'HR');
  expect(treeOf('t').tableStates.HR.items).toEqual([key]);

  read.mockResolvedValue([]);
  for (const kind of ['index', 'foreign-key', 'constraint', 'trigger'] as const)
    void store.loadTableObjects('t', 'HR', 'T', kind, true);
  void store.loadObjects('t', 'HR', 'table', true);
  // Anciens états affichés pendant la relecture : la liste ne clignote pas.
  await Promise.resolve();
  expect(treeOf('t').tableStates.HR.items).toEqual([key]);
  await settle();
  expect(read).toHaveBeenCalledTimes(2);
  expect(treeOf('t').tableStates.HR.items).toEqual([]);
});

it('les oublie sans filtre, et ne lit rien de plus', async () => {
  const read = vi.spyOn(backend, 'tableStates').mockResolvedValue([key]);
  const store = useTree.getState();
  await store.loadTableStates('t', 'HR');
  void store.loadTableObjects('t', 'HR', 'T', 'index', true);
  await settle();
  expect(read).toHaveBeenCalledTimes(1);
  expect(treeOf('t').tableStates.HR).toBeUndefined();
});
