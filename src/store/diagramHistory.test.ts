import { beforeEach, describe, expect, it } from 'vitest';
import type { Diagram, DiagramNode } from '../lib/types';
import { useDiagramHistory } from './diagramHistory';
import { useDiagrams } from './diagrams';

const node = (name: string, x = 0): DiagramNode => ({ schema: 's', name, kind: 'table', x, y: 0 });
const diagram: Diagram = {
  id: 'd',
  connectionId: 'c',
  name: 'D',
  nodes: [node('a')],
  edmx: null,
  createdAt: 0,
  updatedAt: 0,
};
const nodes = () => useDiagrams.getState().list[0].nodes.map((n) => `${n.name}@${n.x}`);
const change = (next: DiagramNode[]) => {
  useDiagramHistory.getState().record('d', useDiagrams.getState().list[0].nodes);
  useDiagrams.setState({ list: [{ ...useDiagrams.getState().list[0], nodes: next }] });
};

describe('historique des diagrammes', () => {
  beforeEach(() => {
    useDiagrams.setState({ list: [diagram] });
    useDiagramHistory.setState({ byId: {} });
  });

  it('annule et rétablit, une nouvelle modification efface ce qui était à rétablir', () => {
    const history = useDiagramHistory.getState();
    change([node('a', 10)]);
    change([node('a', 10), node('b')]);
    history.undo('d');
    expect(nodes()).toEqual(['a@10']);
    history.undo('d');
    expect(nodes()).toEqual(['a@0']);
    history.undo('d');
    expect(nodes()).toEqual(['a@0']);
    history.redo('d');
    expect(nodes()).toEqual(['a@10']);
    change([node('a', 20)]);
    history.redo('d');
    expect(nodes()).toEqual(['a@20']);
    expect(useDiagramHistory.getState().byId.d.future).toEqual([]);
  });

  it('table supprimée de la base : retirée de toutes les étapes', () => {
    change([node('a'), node('b')]);
    change([node('a'), node('b', 5)]);
    useDiagramHistory.getState().drop('d', (n) => n.name === 'b');
    useDiagramHistory.getState().undo('d');
    expect(nodes()).toEqual(['a@0']);
  });
});
