// Lecture minimale d'un document XML en arbre (documents Office et OpenDocument), sans
// DOMParser : utilisable dans les tests et dans un worker. Entités usuelles et numériques
// décodées ; déclarations, commentaires et instructions ignorés. Module testé (`office.test.ts`).

export interface XmlNode {
  /** Nom qualifié (`w:p`, `table:table-cell`). */
  name: string;
  attrs: Record<string, string>;
  children: (XmlNode | string)[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export const decodeEntities = (text: string) =>
  text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, entity: string) => {
    if (entity[0] === '#')
      return String.fromCodePoint(
        entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)),
      );
    return ENTITIES[entity] ?? whole;
  });

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)([^>]*?)(\/?)>|([^<]+)/g;
const ATTR = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

/** Arbre d'un document XML (racine fictive `#document`). */
export function parseXml(text: string): XmlNode {
  const root: XmlNode = { name: '#document', attrs: {}, children: [] };
  const stack = [root];
  for (const m of text.matchAll(TOKEN)) {
    const [, cdata, closing, name, attrText, selfClosing, chars] = m;
    const parent = stack[stack.length - 1];
    if (cdata !== undefined) parent.children.push(cdata);
    else if (closing) {
      if (stack.length > 1) stack.pop();
    } else if (name) {
      const attrs: Record<string, string> = {};
      for (const a of attrText.matchAll(ATTR)) attrs[a[1]] = decodeEntities(a[3] ?? a[4]);
      const node: XmlNode = { name, attrs, children: [] };
      parent.children.push(node);
      if (!selfClosing) stack.push(node);
    } else if (chars !== undefined) parent.children.push(decodeEntities(chars));
  }
  return root;
}

/** Enfants éléments d'un nœud, de ce nom s'il est donné. */
export const elements = (node: XmlNode, name?: string): XmlNode[] =>
  node.children.filter(
    (c): c is XmlNode => typeof c !== 'string' && (name === undefined || c.name === name),
  );

/** Premier descendant de ce nom (parcours en profondeur). */
export function find(node: XmlNode, name: string): XmlNode | undefined {
  for (const child of elements(node)) {
    if (child.name === name) return child;
    const found = find(child, name);
    if (found) return found;
  }
  return undefined;
}

/** Tous les descendants de ce nom, dans l'ordre du document. */
export function findAll(node: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] {
  for (const child of elements(node)) {
    if (child.name === name) out.push(child);
    else findAll(child, name, out);
  }
  return out;
}
