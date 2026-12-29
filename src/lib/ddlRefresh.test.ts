import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessions } from '../store/sessions';
import { useTabs, type SessionTab } from '../store/tabs';
import { treeOf, useTree, type Loaded } from '../store/tree';
import { backend } from './backend';
import { afterDdl, afterTransaction, changesOf } from './ddlRefresh';
import { ddlTargets } from './sql/ddlTargets';
import type { DbObject, ObjectKind, ServerInfo } from './types';

const done = (...names: string[]): Loaded<DbObject> => ({
  status: 'done',
  items: names.map((name) => ({ schema: 'HR', name, kind: 'table' as ObjectKind })),
});
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('changesOf', () => {
  const known = {
    schemas: ['HR', 'Paie'],
    names: (_schema: string, kind: ObjectKind) => (kind === 'table' ? ['EMP', 'Mixed'] : []),
  };

  it('retrouve les noms du catalogue et regroupe par schéma', () => {
    const targets = [
      'ALTER TABLE emp ADD x NUMBER',
      'ALTER TABLE hr.mixed ADD x NUMBER',
      'CREATE INDEX ix ON "Paie"."t" (a)',
    ].flatMap((sql) => ddlTargets(sql, 'oracle'));
    const changes = changesOf(targets, 'oracle', ['HR'], known);
    expect(changes.map((c) => [c.schema, c.tables])).toEqual([
      ['HR', ['EMP', 'Mixed']],
      ['Paie', ['t']],
    ]);
    // Une table modifiée peut invalider vues et packages.
    expect(changes[0].kinds).toContain('package');
    expect(changes[1].kinds).toEqual(['index']);
  });

  it('cherche un nom sans schéma dans celui de l’onglet et celui du compte', () => {
    const targets = ddlTargets('ALTER TRIGGER trg DISABLE', 'oracle');
    expect(changesOf(targets, 'oracle', ['APP', 'HR', 'APP'], known)).toMatchObject([
      { schema: 'APP', names: ['TRG'] },
      { schema: 'HR', names: ['TRG'] },
    ]);
  });
});

describe('afterDdl', () => {
  const objects = vi.spyOn(backend, 'objects');
  const tableObjects = vi.spyOn(backend, 'tableObjects');
  const columns = vi.spyOn(backend, 'columns');

  beforeEach(() => {
    for (const spy of [objects, tableObjects, columns]) spy.mockReset().mockResolvedValue([]);
    useTabs.setState({ tabs: [{ id: 't', schema: 'HR', sheets: [] } as unknown as SessionTab] });
    session(true);
    useTree.setState({
      byTab: {
        t: {
          ...treeOf('t'),
          expanded: { 's|HR': true, 'x|HR|table|EMP': true, 'f|HR|EMP|index': true },
          objects: {
            'HR|table': done('EMP', 'DEPT'),
            'HR|trigger': done('TRG'),
            'HR|EMP|index': done('EMP_IX'),
            'HR|DEPT|trigger': done('TRG'),
          },
          columns: { 'HR|EMP': { status: 'done', items: [] } },
        },
      },
    });
  });
  afterEach(() => useSessions.setState({ byTab: {} }));

  function session(autoCommit: boolean) {
    const server = { defaultSchema: 'HR' } as ServerInfo;
    useSessions.setState({
      byTab: {
        t: {
          status: 'connected',
          completion: {},
          autoCommit,
          info: { sessionId: 's', provider: 'oracle', server } as never,
        },
      },
    });
  }

  it('relit la catégorie et le sous-dossier où l’objet est rangé, rien d’autre', () => {
    afterDdl('t', 'oracle', ['ALTER TRIGGER trg DISABLE']);
    expect(objects.mock.calls.map((c) => c[2])).toEqual(['trigger']);
    expect(tableObjects.mock.calls.map((c) => c.slice(1))).toEqual([['HR', 'DEPT', 'trigger']]);
  });

  it('ne lit rien après une requête, ni ce qui n’est pas encore chargé', () => {
    afterDdl('t', 'oracle', ['SELECT 1 FROM dual', 'CREATE SEQUENCE s', 'DROP TABLE paie.x']);
    expect(objects).not.toHaveBeenCalled();
  });

  it('oublie le contenu d’une table supprimée, dépliée ou non', async () => {
    afterDdl('t', 'oracle', ['DROP TABLE emp']);
    await settle();
    const tree = treeOf('t');
    expect(Object.keys(tree.expanded)).toEqual(['s|HR']);
    expect(tree.objects['HR|EMP|index']).toBeUndefined();
    expect(tree.objects['HR|DEPT|trigger']).toBeDefined();
    expect(columns).not.toHaveBeenCalled();
  });

  it('PostgreSQL : relit à la fin de la transaction, une annulation l’ayant défait', () => {
    session(false);
    afterDdl('t', 'postgres', ['CREATE TABLE "HR".n (a int)']);
    expect(objects).toHaveBeenCalledTimes(1);
    afterTransaction('t');
    expect(objects).toHaveBeenCalledTimes(2);
    afterTransaction('t');
    expect(objects).toHaveBeenCalledTimes(2);
  });

  it('PostgreSQL : rien n’est lu dans une transaction en échec', () => {
    session(false);
    afterDdl('t', 'postgres', ['CREATE TABLE "HR".n (a int)', 'SELECT oups'], { failed: true });
    expect(objects).not.toHaveBeenCalled();
    afterTransaction('t');
    expect(objects).toHaveBeenCalledTimes(1);
  });
});
