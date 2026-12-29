import { describe, expect, it } from 'vitest';
import { DEFAULT_DOCKING, setCollapsed, zoneVisible } from './docking';
import {
  DRAWER_BELOW,
  drawersActive,
  drawerWidth,
  openDrawer,
  showInDrawer,
  toggleInDrawer,
  type Drawers,
} from './drawers';

const closed: Drawers = { docking: DEFAULT_DOCKING, drawer: null };

describe('tiroirs des zones latérales', () => {
  it('au doigt et en largeur réduite seulement', () => {
    expect(drawersActive(true, 820)).toBe(true);
    expect(drawersActive(true, DRAWER_BELOW)).toBe(false);
    expect(drawersActive(false, 600)).toBe(false);
  });

  it('assez large pour lire, sans couvrir tout l’éditeur', () => {
    expect(drawerWidth(290, 820)).toBe(320);
    expect(drawerWidth(700, 500)).toBe(440);
    expect(drawerWidth(290, 320)).toBe(282);
  });

  it('un tiroir à la fois : en ouvrir un referme l’autre', () => {
    const left = showInDrawer(closed, 'objects');
    expect(left.drawer).toBe('left');
    const right = showInDrawer(left, 'assistant');
    expect(right.drawer).toBe('right');
    expect(right.docking.hidden).not.toContain('assistant');
  });

  it('un panneau du bas ne touche pas au tiroir', () => {
    const left = showInDrawer(closed, 'objects');
    expect(showInDrawer(left, 'console').drawer).toBe('left');
    expect(showInDrawer(closed, 'console').drawer).toBeNull();
  });

  it('le raccourci ouvre, change d’onglet, puis referme', () => {
    const objects = toggleInDrawer(closed, 'objects');
    expect(objects.drawer).toBe('left');
    const snippets = toggleInDrawer(objects, 'snippets');
    expect(snippets.drawer).toBe('left');
    expect(snippets.docking.zones.left[0].active).toBe('snippets');
    expect(toggleInDrawer(snippets, 'snippets').drawer).toBeNull();
  });

  it('une zone repliée en paysage le reste', () => {
    const docking = setCollapsed(DEFAULT_DOCKING, 'left', true);
    const next = showInDrawer({ docking, drawer: null }, 'objects');
    expect(next.drawer).toBe('left');
    expect(zoneVisible(next.docking, 'left')).toBe(false);
  });

  it('pas de tiroir vide', () => {
    expect(openDrawer(DEFAULT_DOCKING, 'right')).toBeNull();
    expect(openDrawer(DEFAULT_DOCKING, 'left')).toBe('left');
    expect(openDrawer(DEFAULT_DOCKING, 'left', () => false)).toBeNull();
    expect(openDrawer(DEFAULT_DOCKING, null)).toBeNull();
  });
});
