import { describe, expect, it } from 'vitest';
import { diagramSvg, ellipsize, type ExportPalette } from './svg';

const palette: ExportPalette = {
  background: 'rgb(1, 2, 3)',
  surface: '#111',
  header: '#222',
  border: '#333',
  borderStrong: '#444',
  rowAlt: 'rgba(255, 255, 255, 0.030)',
  text: '#eee',
  faint: '#888',
  table: 'blue',
  view: 'cyan',
  key: 'gold',
  foreignKey: 'purple',
  fontUi: "Inter, 'Segoe UI', sans-serif",
  fontCode: 'monospace',
};
const icons = { table: '<path d="M0 0"/>', view: '', key: '', link: '' };
// Police fictive : 7 px par caractère.
const measure = (text: string) => text.length * 7;

describe('export SVG des diagrammes', () => {
  it('raccourcit un texte trop long', () => {
    expect(ellipsize('commandes_clients', '', 70, measure)).toBe('commandes…');
    expect(ellipsize('court', '', 70, measure)).toBe('court');
  });

  it('dessine tables, colonnes et relations, textes échappés', () => {
    const { svg, width, height } = diagramSvg(
      [
        {
          name: 'Ventes & <Clients>',
          kind: 'table',
          x: 100,
          y: 50,
          height: 84,
          rows: [
            { name: 'id', type: 'INTEGER', primaryKey: true, foreignKey: false, notNull: true },
            { name: 'pays_id', type: 'int', primaryKey: false, foreignKey: true, notNull: false },
          ],
        },
      ],
      ['M 0 0 C 1 1, 2 2, 3 3'],
      palette,
      icons,
      measure,
    );
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    // Marges de 32 px, place pour les boucles des relations à droite.
    expect([width, height]).toEqual([230 + 64 + 50, 84 + 64]);
    expect(svg).toContain('<g transform="translate(-68 -18)">');
    expect(svg).toContain('Ventes &amp; &lt;Clients&gt;');
    expect(svg).toContain('integer ●');
    expect(svg).toContain('fill="purple"');
    expect(svg).toContain('marker-start="url(#many)"');
    expect(svg).toContain('font-family="Inter, \'Segoe UI\', sans-serif"');
    expect(svg).not.toContain('var(--');
  });
});
