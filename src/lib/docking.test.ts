import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOCKING,
  SQL_PANELS,
  activePanel,
  hidePanel,
  movePanel,
  normalizeDocking,
  openPanels,
  panelShown,
  showPanel,
  togglePanel,
  zoneOf,
  zoneVisible,
} from './docking';

describe('ancrage des panneaux', () => {
  it('déplace un panneau dans une autre zone, au premier plan', () => {
    const d = movePanel(DEFAULT_DOCKING, 'history', 'right');
    expect(d.zones.right).toEqual(['history']);
    expect(d.zones.bottom).toEqual(['results', 'console', 'plan']);
    expect(activePanel(d, 'right')).toBe('history');
    expect(zoneOf(d, 'history')).toBe('right');
    expect(zoneVisible(d, 'right')).toBe(true);
    // La zone quittée garde un onglet affiché.
    expect(activePanel(d, 'bottom')).toBe('results');
  });

  it('réordonne les onglets d’une même zone', () => {
    const d = movePanel(DEFAULT_DOCKING, 'results', 'bottom', 3);
    expect(d.zones.bottom).toEqual(['console', 'plan', 'results', 'history']);
    expect(movePanel(DEFAULT_DOCKING, 'history', 'bottom', 0).zones.bottom[0]).toBe('history');
  });

  it('vide une zone, qui disparaît, puis la recrée', () => {
    let d = DEFAULT_DOCKING;
    for (const panel of ['objects', 'worksheets', 'diagrams'] as const)
      d = movePanel(d, panel, 'right');
    expect(zoneVisible(d, 'left')).toBe(false);
    expect(d.zones.right).toEqual(['objects', 'worksheets', 'diagrams']);
    d = movePanel(d, 'console', 'left');
    expect(zoneVisible(d, 'left')).toBe(true);
    expect(activePanel(d, 'left')).toBe('console');
  });

  it('ferme, rouvre et bascule un panneau', () => {
    let d = hidePanel(DEFAULT_DOCKING, 'results');
    expect(openPanels(d, 'bottom')).toEqual(['console', 'plan', 'history']);
    expect(activePanel(d, 'bottom')).toBe('console');
    d = showPanel(d, 'results');
    expect(panelShown(d, 'results')).toBe(true);
    // Raccourci sur un panneau à l'écran : sa zone se replie, sans perdre ses onglets.
    d = togglePanel(d, 'results');
    expect(zoneVisible(d, 'bottom')).toBe(false);
    expect(openPanels(d, 'bottom')).toHaveLength(4);
    d = togglePanel(d, 'console');
    expect(panelShown(d, 'console')).toBe(true);
    // Panneau ouvert mais derrière un autre onglet : passe au premier plan.
    expect(panelShown(togglePanel(d, 'results'), 'results')).toBe(true);
  });

  it('panneaux indisponibles (diagramme affiché) : la zone qui n’a qu’eux s’efface', () => {
    const sql = (p: (typeof SQL_PANELS)[number]) => !SQL_PANELS.includes(p);
    expect(zoneVisible(DEFAULT_DOCKING, 'bottom', sql)).toBe(false);
    const d = movePanel(DEFAULT_DOCKING, 'worksheets', 'bottom');
    expect(openPanels(d, 'bottom', sql)).toEqual(['worksheets']);
    expect(activePanel(showPanel(d, 'results'), 'bottom', sql)).toBe('worksheets');
  });

  it('relit une disposition incomplète ou ancienne', () => {
    const d = normalizeDocking({
      zones: { left: ['console', 'nope' as never], right: [], bottom: ['console'] },
      hidden: ['objects', 'x' as never],
    } as never);
    expect(d.zones.left).toEqual(['console', 'objects', 'worksheets', 'diagrams']);
    expect(d.zones.right).toEqual([]);
    expect(d.zones.bottom).toEqual(['results', 'plan', 'history']);
    expect(d.hidden).toEqual(['objects']);
    expect(normalizeDocking(undefined)).toEqual(DEFAULT_DOCKING);
  });
});
