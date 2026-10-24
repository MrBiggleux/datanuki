// Export d'un diagramme : image SVG autonome (formes et texte, sans HTML), aux couleurs du
// thème résolues au moment de l'export. Le PNG en est la version tramée.

import { bounds, HEADER_HEIGHT, NODE_WIDTH, ROW_HEIGHT } from './layout';

export interface ExportRow {
  name: string;
  type: string;
  primaryKey: boolean;
  foreignKey: boolean;
  notNull: boolean;
}

export interface ExportNode {
  name: string;
  /** Schéma affiché dans l'en-tête (diagramme sur plusieurs schémas). */
  schema?: string;
  kind: 'table' | 'view';
  x: number;
  y: number;
  height: number;
  rows: ExportRow[];
  /** Ligne finale « + n colonnes ». */
  more?: string;
}

/** Couleurs CSS déjà résolues (rgb, #hex) et polices. */
export interface ExportPalette {
  background: string;
  surface: string;
  header: string;
  border: string;
  borderStrong: string;
  rowAlt: string;
  text: string;
  faint: string;
  table: string;
  view: string;
  key: string;
  foreignKey: string;
  fontUi: string;
  fontCode: string;
}

/** Contenu SVG (24 × 24, trait) des icônes : table, vue, clé primaire, clé étrangère. */
export type ExportIcons = Record<'table' | 'view' | 'key' | 'link', string>;

/** Largeur d'un texte dans une police CSS (`600 12.5px Inter`). */
export type Measure = (text: string, font: string) => number;

const MARGIN = 32;

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const attrs = (values: Record<string, string | number | undefined>) =>
  Object.entries(values)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}="${escape(String(v))}"`)
    .join(' ');

/** Texte raccourci par « … » pour tenir dans `max` px. */
export function ellipsize(text: string, font: string, max: number, measure: Measure): string {
  if (measure(text, font) <= max) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measure(`${text.slice(0, mid)}…`, font) <= max) low = mid;
    else high = mid - 1;
  }
  return `${text.slice(0, low)}…`;
}

const icon = (markup: string, x: number, y: number, size: number, color: string) =>
  `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" ` +
  `stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${markup}</g>`;

/**
 * Image SVG du diagramme : tables (en-tête, colonnes, clés), relations et leurs marques
 * (pattes d'oie côté « plusieurs », double barre côté « un »), sur le fond du thème.
 */
export function diagramSvg(
  nodes: ExportNode[],
  edges: string[],
  palette: ExportPalette,
  icons: ExportIcons,
  measure: Measure,
): { svg: string; width: number; height: number } {
  const box = bounds(nodes);
  // Les boucles d'une table vers elle-même dépassent à droite.
  const width = Math.ceil(box.width + MARGIN * 2 + (edges.length ? 50 : 0));
  const height = Math.ceil(box.height + MARGIN * 2);
  const dx = MARGIN - box.x;
  const dy = MARGIN - box.y;
  const ui = (weight: number, size: number) => `${weight} ${size}px ${palette.fontUi}`;
  const code = (size: number) => `400 ${size}px ${palette.fontCode}`;
  const text = (
    value: string,
    x: number,
    y: number,
    font: { family: string; size: number; weight?: number },
    fill: string,
    anchor?: 'end',
  ) =>
    `<text ${attrs({
      x,
      y,
      fill,
      'font-family': font.family,
      'font-size': font.size,
      'font-weight': font.weight,
      'text-anchor': anchor,
      'dominant-baseline': 'central',
    })}>${escape(value)}</text>`;

  const parts: string[] = [];
  nodes.forEach((node, n) => {
    const { x, y } = node;
    const clip = `node-${n}`;
    const accent = node.kind === 'view' ? palette.view : palette.table;
    parts.push(
      `<clipPath id="${clip}"><rect ${attrs({ x, y, width: NODE_WIDTH, height: node.height, rx: 8 })}/></clipPath>`,
      `<g clip-path="url(#${clip})">`,
      `<rect ${attrs({ x, y, width: NODE_WIDTH, height: node.height, fill: palette.surface })}/>`,
      `<rect ${attrs({ x, y, width: NODE_WIDTH, height: HEADER_HEIGHT, fill: palette.header })}/>`,
      `<line ${attrs({ x1: x, y1: y + HEADER_HEIGHT - 0.5, x2: x + NODE_WIDTH, y2: y + HEADER_HEIGHT - 0.5, stroke: palette.border })}/>`,
    );
    // En-tête : icône, nom, schéma.
    const headerY = y + HEADER_HEIGHT / 2 + 1;
    parts.push(
      icon(node.kind === 'view' ? icons.view : icons.table, x + 10, headerY - 7, 14, accent),
    );
    const schemaWidth = node.schema ? measure(node.schema, ui(500, 11)) + 8 : 0;
    const titleFont = ui(650, 12.5);
    parts.push(
      text(
        ellipsize(node.name, titleFont, NODE_WIDTH - 41 - schemaWidth, measure),
        x + 31,
        headerY,
        { family: palette.fontUi, size: 12.5, weight: 650 },
        palette.text,
      ),
    );
    if (node.schema)
      parts.push(
        text(
          node.schema,
          x + NODE_WIDTH - 10,
          headerY,
          { family: palette.fontUi, size: 11, weight: 500 },
          palette.faint,
          'end',
        ),
      );
    // Colonnes : clé, nom, type (« ● » : NOT NULL).
    node.rows.forEach((row, i) => {
      const top = y + HEADER_HEIGHT + i * ROW_HEIGHT;
      const middle = top + ROW_HEIGHT / 2;
      if (i % 2 === 1)
        parts.push(
          `<rect ${attrs({ x, y: top, width: NODE_WIDTH, height: ROW_HEIGHT, fill: palette.rowAlt })}/>`,
        );
      if (row.primaryKey) parts.push(icon(icons.key, x + 8, middle - 5.5, 11, palette.key));
      else if (row.foreignKey)
        parts.push(icon(icons.link, x + 8, middle - 5.5, 11, palette.foreignKey));
      const type = `${row.type.toLowerCase()}${row.notNull ? ' ●' : ''}`;
      const typeText = ellipsize(type, code(11), 96, measure);
      const typeWidth = measure(typeText, code(11));
      const nameFont = ui(row.primaryKey ? 600 : 400, 12);
      parts.push(
        text(
          ellipsize(row.name, nameFont, NODE_WIDTH - 36 - typeWidth - 8, measure),
          x + 26,
          middle,
          { family: palette.fontUi, size: 12, weight: row.primaryKey ? 600 : undefined },
          row.foreignKey ? palette.foreignKey : palette.text,
        ),
        text(
          typeText,
          x + NODE_WIDTH - 10,
          middle,
          { family: palette.fontCode, size: 11 },
          row.foreignKey ? palette.foreignKey : palette.faint,
          'end',
        ),
      );
    });
    if (node.more) {
      const middle = y + HEADER_HEIGHT + node.rows.length * ROW_HEIGHT + ROW_HEIGHT / 2;
      parts.push(
        text(node.more, x + 26, middle, { family: palette.fontUi, size: 12 }, palette.faint),
      );
    }
    parts.push('</g>');
    // Bordure, et filet du haut à la couleur du type d'objet.
    parts.push(
      `<rect ${attrs({ x: x + 0.5, y: y + 0.5, width: NODE_WIDTH - 1, height: node.height - 1, rx: 8, fill: 'none', stroke: palette.borderStrong })}/>`,
      `<path d="M ${x} ${y + 8} A 8 8 0 0 1 ${x + 8} ${y} L ${x + NODE_WIDTH - 8} ${y} A 8 8 0 0 1 ${x + NODE_WIDTH} ${y + 8}" fill="none" stroke="${accent}" stroke-width="3" clip-path="url(#${clip})"/>`,
    );
  });

  const marker = (id: string, d: string, orient: string) =>
    `<marker id="${id}" viewBox="-12 -7 13 14" refX="0" refY="0" markerWidth="13" markerHeight="14" ` +
    `markerUnits="userSpaceOnUse" orient="${orient}"><path d="${d}" fill="none" stroke="${palette.faint}" stroke-width="1.5"/></marker>`;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    '<defs>',
    marker('many', 'M -11 0 L 0 -6 M -11 0 L 0 0 M -11 0 L 0 6', 'auto-start-reverse'),
    marker('one', 'M -5 -6 L -5 6 M -9 -6 L -9 6', 'auto'),
    '</defs>',
    `<rect width="100%" height="100%" fill="${palette.background}"/>`,
    `<g transform="translate(${dx} ${dy})">`,
    ...edges.map(
      (d) =>
        `<path d="${d}" fill="none" stroke="${palette.faint}" stroke-opacity="0.8" stroke-width="1.5" marker-start="url(#many)" marker-end="url(#one)"/>`,
    ),
    ...parts,
    '</g>',
    '</svg>',
  ].join('\n');
  return { svg, width, height };
}
