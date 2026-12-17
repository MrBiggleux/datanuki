import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOCKING,
  SQL_PANELS,
  balanced,
  frontPanel,
  groupShare,
  hideGroup,
  hidePanel,
  horizontal,
  locate,
  movePanel,
  normalizeDocking,
  openPanels,
  panelShown,
  resizeGroups,
  showPanel,
  togglePanel,
  visibleGroups,
  zoneOf,
  zoneVisible,
  type Docking,
  type Zone,
} from './docking';

const panelsOf = (d: Docking, zone: Zone) => d.zones[zone].map((g) => g.panels);

describe('ancrage des panneaux', () => {
  it('déplace un panneau dans une autre zone, au premier plan', () => {
    const d = movePanel(DEFAULT_DOCKING, 'history', { zone: 'right' });
    expect(panelsOf(d, 'right')).toEqual([
      ['structure', 'assistant', 'parameters', 'listener', 'watches', 'history'],
    ]);
    expect(panelsOf(d, 'bottom')).toEqual([['results', 'console', 'plan', 'tests', 'terminal']]);
    expect(frontPanel(d, 'history')).toBe('history');
    expect(zoneOf(d, 'history')).toBe('right');
    expect(zoneVisible(d, 'right')).toBe(true);
    // Le groupe quitté garde un onglet affiché.
    expect(frontPanel(d, 'results')).toBe('results');
  });

  it('réordonne les onglets d’un groupe', () => {
    const d = movePanel(DEFAULT_DOCKING, 'results', { group: 'bottom', index: 3 });
    expect(panelsOf(d, 'bottom')).toEqual([
      ['console', 'plan', 'results', 'history', 'tests', 'terminal'],
    ]);
    const first = movePanel(DEFAULT_DOCKING, 'history', { group: 'bottom', index: 0 });
    expect(first.zones.bottom[0].panels[0]).toBe('history');
  });

  it('vide une zone, qui disparaît, puis la recrée', () => {
    let d = DEFAULT_DOCKING;
    for (const panel of ['objects', 'worksheets', 'snippets', 'diagrams'] as const)
      d = movePanel(d, panel, { zone: 'right' });
    expect(zoneVisible(d, 'left')).toBe(false);
    expect(d.zones.left).toEqual([]);
    d = movePanel(d, 'console', { zone: 'left' });
    expect(zoneVisible(d, 'left')).toBe(true);
    expect(frontPanel(d, 'console')).toBe('console');
  });

  it('superpose deux groupes sur un côté (snippets en haut, paramètres en bas)', () => {
    let d = showPanel(DEFAULT_DOCKING, 'parameters');
    d = movePanel(d, 'snippets', { group: 'right', split: 'before' });
    expect(panelsOf(d, 'right')).toEqual([
      ['snippets'],
      ['structure', 'assistant', 'parameters', 'listener', 'watches'],
    ]);
    // Parts égales (moyenne de 1).
    expect(d.zones.right.map((g) => g.weight)).toEqual([1, 1]);
    // Les deux sont à l'écran en même temps.
    expect(panelShown(d, 'snippets') && panelShown(d, 'parameters')).toBe(true);
    // L'assistant fermé : le groupe du bas n'a plus que les paramètres.
    expect(visibleGroups(d, 'right')).toHaveLength(2);
    expect(openPanels(d, 'right')).toEqual(['snippets', 'parameters']);
  });

  it('côte à côte en bas ; un groupe vidé disparaît', () => {
    let d = movePanel(DEFAULT_DOCKING, 'console', { group: 'bottom', split: 'after' });
    expect(panelsOf(d, 'bottom')).toEqual([
      ['results', 'plan', 'history', 'tests', 'terminal'],
      ['console'],
    ]);
    expect(panelShown(d, 'results') && panelShown(d, 'console')).toBe(true);
    d = movePanel(d, 'console', { group: 'bottom', index: 0 });
    expect(panelsOf(d, 'bottom')).toEqual([
      ['console', 'results', 'plan', 'history', 'tests', 'terminal'],
    ]);
    // Seul panneau de son groupe, à côté de lui-même : rien ne change.
    d = movePanel(d, 'plan', { group: 'left', split: 'after' });
    const same = movePanel(d, 'plan', { group: locate(d, 'plan').group.id, split: 'before' });
    expect(panelsOf(same, 'left')).toEqual(panelsOf(d, 'left'));
  });

  it('un groupe retiré rend sa place aux autres (somme des parts gardée)', () => {
    let d = movePanel(DEFAULT_DOCKING, 'console', { group: 'bottom', split: 'after' });
    d = movePanel(d, 'plan', { group: locate(d, 'console').group.id, split: 'after' });
    // Le groupe coupé en deux partage sa part ; la moyenne reste 1.
    expect(d.zones.bottom.map((g) => g.weight)).toEqual([1.5, 0.75, 0.75]);
    // Console et plan partis ailleurs : le groupe des résultats reprend toute la zone.
    d = movePanel(d, 'console', { zone: 'right' });
    d = movePanel(d, 'plan', { zone: 'left' });
    expect(d.zones.bottom).toHaveLength(1);
    expect(d.zones.bottom[0].weight).toBe(1);
    expect(groupShare(d.zones.bottom, d.zones.bottom[0])).toBe(1);
    // Parts affichées normalisées, même enregistrées trop petites (version précédente).
    const small = [
      { ...d.zones.bottom[0], weight: 0.25 },
      { ...d.zones.bottom[0], id: 'x', weight: 0.25 },
    ];
    expect(small.map((g) => groupShare(small, g))).toEqual([0.5, 0.5]);
    expect(balanced(small).map((g) => g.weight)).toEqual([1, 1]);
  });

  it('tout en bas, sur toute la largeur, distinct de la zone sous l’éditeur', () => {
    let d = movePanel(DEFAULT_DOCKING, 'history', { zone: 'footer' });
    expect(panelsOf(d, 'footer')).toEqual([['history']]);
    expect(panelsOf(d, 'bottom')).toEqual([['results', 'console', 'plan', 'tests', 'terminal']]);
    expect(horizontal('footer')).toBe(true);
    d = movePanel(d, 'plan', { group: d.zones.footer[0].id, split: 'after' });
    expect(panelsOf(d, 'footer')).toEqual([['history'], ['plan']]);
    // Relu : la zone est gardée.
    expect(panelsOf(normalizeDocking(JSON.parse(JSON.stringify(d))), 'footer')).toEqual([
      ['history'],
      ['plan'],
    ]);
  });

  it('redimensionne et ferme un groupe', () => {
    let d = movePanel(DEFAULT_DOCKING, 'console', { group: 'bottom', split: 'after' });
    const [a, b] = d.zones.bottom;
    d = resizeGroups(d, { [a.id]: 0.7, [b.id]: 0.3 });
    expect(d.zones.bottom.map((g) => g.weight)).toEqual([0.7, 0.3]);
    d = hideGroup(d, b.id);
    expect(visibleGroups(d, 'bottom')).toHaveLength(1);
    // Rouvert dans son groupe.
    d = showPanel(d, 'console');
    expect(locate(d, 'console').group.id).toBe(b.id);
    expect(visibleGroups(d, 'bottom')).toHaveLength(2);
  });

  it('ferme, rouvre et bascule un panneau', () => {
    let d = hidePanel(DEFAULT_DOCKING, 'results');
    expect(openPanels(d, 'bottom')).toEqual(['console', 'plan', 'history']);
    expect(frontPanel(d, 'console')).toBe('console');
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

  it('panneaux indisponibles (diagramme affiché) : le groupe qui n’a qu’eux s’efface', () => {
    const sql = (p: (typeof SQL_PANELS)[number]) => !SQL_PANELS.includes(p);
    expect(zoneVisible(DEFAULT_DOCKING, 'bottom', sql)).toBe(false);
    let d = movePanel(DEFAULT_DOCKING, 'worksheets', { zone: 'bottom' });
    expect(openPanels(d, 'bottom', sql)).toEqual(['worksheets']);
    expect(frontPanel(showPanel(d, 'results'), 'worksheets', sql)).toBe('worksheets');
    d = movePanel(DEFAULT_DOCKING, 'worksheets', { group: 'bottom', split: 'after' });
    expect(visibleGroups(d, 'bottom', sql).map((g) => g.panels)).toEqual([['worksheets']]);
  });

  it('relit une disposition de la version précédente (une liste par zone)', () => {
    const d = normalizeDocking({
      zones: { left: ['console', 'nope'], right: [], bottom: ['console', 'history', 'plan'] },
      active: { bottom: 'plan' },
      hidden: ['objects', 'x'],
    });
    expect(panelsOf(d, 'left')).toEqual([
      ['console', 'objects', 'worksheets', 'snippets', 'diagrams'],
    ]);
    // Assistant IA, paramètres, écouteur, tests et terminal, ajoutés depuis : à leur place d'origine, fermés.
    expect(panelsOf(d, 'right')).toEqual([
      ['assistant', 'parameters', 'listener', 'watches', 'structure'],
    ]);
    expect(panelsOf(d, 'bottom')).toEqual([['history', 'plan', 'results', 'tests', 'terminal']]);
    expect(d.zones.bottom[0].active).toBe('plan');
    expect(d.hidden).toEqual([
      'objects',
      'assistant',
      'parameters',
      'listener',
      'tests',
      'watches',
      'structure',
      'terminal',
    ]);
    expect(normalizeDocking(undefined)).toEqual(DEFAULT_DOCKING);
    // Déjà connu de la disposition enregistrée : son état est gardé.
    expect(normalizeDocking({ ...DEFAULT_DOCKING, hidden: [] }).hidden).toEqual([]);
  });

  it('relit des groupes enregistrés', () => {
    const split = movePanel(DEFAULT_DOCKING, 'snippets', { group: 'right', split: 'after' });
    const d = normalizeDocking(JSON.parse(JSON.stringify(split)));
    expect(d).toEqual(split);
  });
});
