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

// Attribut : son nom suit toujours une espace (une seule tentative par suite de caractères,
// jamais une par position : linéaire même sur une balise géante sans `=`).
const ATTR = /(?:^|\s)([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

/**
 * Arbre d'un document XML (racine fictive `#document`). Lecture en un seul passage, par
 * recherche des `<` et `>` (pas d'expression régulière sur le document entier : un contenu
 * malveillant, `<a<a<a…` ou un commentaire jamais fermé, ne la fait plus tourner pendant des
 * minutes).
 */
export function parseXml(text: string): XmlNode {
  const root: XmlNode = { name: '#document', attrs: {}, children: [] };
  const stack = [root];
  const parent = () => stack[stack.length - 1];
  let i = 0;
  // Prochain `>` connu : une suite de `<` ne relance pas la recherche à chaque caractère.
  let gt = -1;
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt === -1) {
      parent().children.push(decodeEntities(text.slice(i)));
      break;
    }
    if (lt > i) parent().children.push(decodeEntities(text.slice(i, lt)));
    // Commentaire, CDATA : jusqu'à leur fin (jamais fermés : la suite est ignorée).
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      if (end === -1) break;
      i = end + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9);
      if (end === -1) break;
      parent().children.push(text.slice(lt + 9, end));
      i = end + 3;
      continue;
    }
    if (gt <= lt) gt = text.indexOf('>', lt + 1);
    if (gt === -1) break;
    // `<` dans une balise : document mal formé ; on reprend au `<` suivant.
    const inner = text.indexOf('<', lt + 1);
    if (inner !== -1 && inner < gt) {
      i = inner;
      continue;
    }
    const tag = text.slice(lt + 1, gt);
    i = gt + 1;
    // Déclaration, instruction de traitement, DOCTYPE : ignorés.
    if (tag[0] === '?' || tag[0] === '!') continue;
    if (tag[0] === '/') {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const selfClosing = tag.endsWith('/');
    const body = selfClosing ? tag.slice(0, -1) : tag;
    const nameEnd = body.search(/[\s/]|$/);
    const name = body.slice(0, nameEnd);
    if (!name) continue;
    const attrs: Record<string, string> = {};
    for (const a of body.slice(nameEnd).matchAll(ATTR)) attrs[a[1]] = decodeEntities(a[3] ?? a[4]);
    const node: XmlNode = { name, attrs, children: [] };
    parent().children.push(node);
    if (!selfClosing) stack.push(node);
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
