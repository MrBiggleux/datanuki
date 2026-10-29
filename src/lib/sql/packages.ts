// Packages PL/SQL (Oracle) : membres et constantes lus dans la spécification, et
// remplacement des constantes dans une requête SQL avant son exécution
// (`CPAMemotechConstants.CASETYPE_PATENT` → `1`) : le SQL ne sait pas lire une constante de
// package (ORA-06553), le PL/SQL si. Module sans état, testé (`packages.test.ts`).

/** Constante d'un package : nom et valeur, expression SQL prête à être insérée. */
export interface PackageConstant {
  name: string;
  /** Type déclaré (`INTEGER`, `VARCHAR2(10)`…). */
  type: string;
  value: string;
}

/** Package de constantes lu : ses constantes publiques (spécification). */
export interface ConstantPackage {
  schema: string;
  name: string;
  constants: PackageConstant[];
}

/** Membre d'un package : fonction ou procédure, noms de ses paramètres. */
export interface PackageMember {
  name: string;
  kind: 'function' | 'procedure';
  arguments: string[];
}

interface Token {
  kind: 'word' | 'quoted' | 'string' | 'number' | 'punct' | 'comment';
  text: string;
  start: number;
  end: number;
}

/** Délimiteurs fermants des chaînes q'[…]' d'Oracle. */
const CLOSERS: Record<string, string> = { '[': ']', '(': ')', '{': '}', '<': '>' };

/** Lexèmes d'un texte SQL ou PL/SQL : commentaires et chaînes (q'…' compris) à part. */
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const push = (kind: Token['kind'], end: number) => {
    tokens.push({ kind, text: text.slice(i, end), start: i, end });
    i = end;
  };
  while (i < text.length) {
    const c = text[i];
    const rest = text.slice(i, i + 3);
    if (/\s/.test(c)) {
      i++;
    } else if (rest.startsWith('--')) {
      const end = text.indexOf('\n', i);
      push('comment', end < 0 ? text.length : end);
    } else if (rest.startsWith('/*')) {
      const end = text.indexOf('*/', i + 2);
      push('comment', end < 0 ? text.length : end + 2);
    } else if (/^[nN]?[qQ]'/.test(rest)) {
      const open = text.indexOf("'", i) + 1;
      const delimiter = text[open] ?? '';
      const close = (CLOSERS[delimiter] ?? delimiter) + "'";
      const end = text.indexOf(close, open + 1);
      push('string', end < 0 ? text.length : end + 2);
    } else if (c === "'" || (/[nN]/.test(c) && text[i + 1] === "'")) {
      let j = text.indexOf("'", i) + 1;
      for (;;) {
        const k = text.indexOf("'", j);
        if (k < 0) {
          j = text.length;
          break;
        }
        if (text[k + 1] === "'") j = k + 2;
        else {
          j = k + 1;
          break;
        }
      }
      push('string', j);
    } else if (c === '"') {
      const end = text.indexOf('"', i + 1);
      push('quoted', end < 0 ? text.length : end + 1);
    } else if (/[\p{L}_]/u.test(c)) {
      push('word', i + /^[\p{L}\p{N}_$#]*/u.exec(text.slice(i))![0].length);
    } else if (/\d/.test(c) || (c === '.' && /\d/.test(text[i + 1] ?? ''))) {
      push('number', i + /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(text.slice(i))![0].length);
    } else if (rest.startsWith(':=') || rest.startsWith('||') || rest.startsWith('=>')) {
      push('punct', i + 2);
    } else {
      push('punct', i + 1);
    }
  }
  return tokens;
}

const isWord = (token: Token | undefined, word: string) =>
  token?.kind === 'word' && token.text.toUpperCase() === word;

/** Nom d'un identifiant : sans guillemets tel quel, sinon en majuscules (comme Oracle). */
const identName = (token: Token) =>
  token.kind === 'quoted' ? token.text.slice(1, -1) : token.text.toUpperCase();

/** Lexèmes de la spécification d'un package (avant `PACKAGE BODY`), sans commentaires. */
function specTokens(source: string): Token[] {
  const tokens = tokenize(source).filter((t) => t.kind !== 'comment');
  const body = tokens.findIndex((t, i) => isWord(t, 'PACKAGE') && isWord(tokens[i + 1], 'BODY'));
  return body < 0 ? tokens : tokens.slice(0, body);
}

/** Texte de lexèmes, avec une espace là où le source en avait une (ou un commentaire). */
function joined(tokens: Token[]): string {
  return tokens.map((t, i) => (i > 0 && t.start > tokens[i - 1].end ? ' ' : '') + t.text).join('');
}

/** Littéral seul (nombre, chaîne, NULL) : inséré tel quel, sans parenthèses. */
const SIMPLE = /^(-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?|[nN]?'(?:[^']|'')*'|NULL|TRUE|FALSE)$/i;

/**
 * Constantes publiques d'un package, d'après son source (spécification, ou spécification et
 * corps ; un source wrappé doit être déchiffré avant). Une constante qui en cite une autre du
 * même package (`C2 CONSTANT NUMBER := C1 * 2`) reçoit sa valeur ; une expression est mise
 * entre parenthèses.
 */
export function packageConstants(source: string, packageName?: string): PackageConstant[] {
  const tokens = specTokens(source);
  const found: PackageConstant[] = [];
  const known = new Map<string, string>();
  const pkg = packageName?.toUpperCase();
  for (let i = 1; i < tokens.length; i++) {
    if (!isWord(tokens[i], 'CONSTANT')) continue;
    const nameToken = tokens[i - 1];
    if (nameToken.kind !== 'word' && nameToken.kind !== 'quoted') continue;
    // Type, puis `:=` ou DEFAULT au premier niveau, puis l'expression jusqu'au `;`.
    let j = i + 1;
    let depth = 0;
    const typeStart = j;
    while (j < tokens.length) {
      const t = tokens[j];
      if (t.text === '(') depth++;
      else if (t.text === ')') depth--;
      else if (depth === 0 && (t.text === ':=' || isWord(t, 'DEFAULT') || t.text === ';')) break;
      j++;
    }
    if (j >= tokens.length || tokens[j].text === ';') continue;
    const typeTokens = tokens.slice(typeStart, j);
    while (isWord(typeTokens.at(-1), 'NULL') && isWord(typeTokens.at(-2), 'NOT'))
      typeTokens.splice(-2, 2);
    const valueStart = j + 1;
    depth = 0;
    j = valueStart;
    while (j < tokens.length && !(depth === 0 && tokens[j].text === ';')) {
      if (tokens[j].text === '(') depth++;
      else if (tokens[j].text === ')') depth--;
      j++;
    }
    const expression = tokens.slice(valueStart, j);
    if (!expression.length) continue;
    // Constantes déjà lues du même package : remplacées par leur valeur.
    const parts: Token[] = [];
    for (let k = 0; k < expression.length; k++) {
      const t = expression[k];
      const qualified =
        pkg &&
        (t.kind === 'word' || t.kind === 'quoted') &&
        identName(t) === pkg &&
        expression[k + 1]?.text === '.' &&
        expression[k + 2];
      const ref = qualified ? expression[k + 2] : t;
      const value =
        (ref.kind === 'word' || ref.kind === 'quoted') && expression[k - 1]?.text !== '.'
          ? known.get(identName(ref))
          : undefined;
      if (value !== undefined) {
        parts.push({ ...t, text: value, end: ref.end });
        if (qualified) k += 2;
      } else parts.push(t);
    }
    const text = joined(parts);
    const value = SIMPLE.test(text) ? text : `(${text})`;
    const name = identName(nameToken);
    known.set(name, value);
    found.push({ name, type: joined(typeTokens), value });
  }
  return found;
}

/** Fonctions et procédures publiques d'un package, d'après sa spécification. */
export function packageMembers(source: string): PackageMember[] {
  const tokens = specTokens(source);
  const members: PackageMember[] = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    const kind = isWord(tokens[i], 'FUNCTION')
      ? 'function'
      : isWord(tokens[i], 'PROCEDURE')
        ? 'procedure'
        : null;
    const nameToken = tokens[i + 1];
    if (!kind || (nameToken.kind !== 'word' && nameToken.kind !== 'quoted')) continue;
    const args: string[] = [];
    if (tokens[i + 2]?.text === '(') {
      let depth = 0;
      let expectName = true;
      for (let j = i + 2; j < tokens.length; j++) {
        const t = tokens[j];
        if (t.text === '(') {
          depth++;
          continue;
        }
        if (t.text === ')' && --depth === 0) break;
        if (depth === 1 && t.text === ',') expectName = true;
        else if (depth === 1 && expectName && (t.kind === 'word' || t.kind === 'quoted')) {
          args.push(identName(t));
          expectName = false;
        }
      }
    }
    members.push({ name: identName(nameToken), kind, arguments: args });
  }
  return members;
}

/** Instruction où les constantes sont remplacées : SQL (SELECT, DML), pas un bloc PL/SQL ni du DDL. */
export function substitutable(sql: string): boolean {
  const first = tokenize(sql).find((t) => t.kind !== 'comment' && t.text !== '(');
  return /^(select|with|insert|update|delete|merge)$/i.test(first?.text ?? '');
}

/**
 * Remplace les constantes des packages connus (`PKG.CONSTANTE`, `SCHÉMA.PKG.CONSTANTE`, casse
 * indifférente hors guillemets) par leur valeur, hors chaînes et commentaires. `schema` :
 * schéma courant, préféré quand deux packages portent le même nom.
 */
export function substituteConstants(
  sql: string,
  packages: ConstantPackage[],
  schema?: string | null,
): { sql: string; used: { name: string; value: string }[] } {
  const used: { name: string; value: string }[] = [];
  if (!packages.length) return { sql, used };
  const current = schema?.toUpperCase();
  const lookup = (schemaName: string | null, pkg: string, constant: string) => {
    const candidates = packages.filter(
      (p) => p.name.toUpperCase() === pkg && (!schemaName || p.schema.toUpperCase() === schemaName),
    );
    const chosen = candidates.find((p) => p.schema.toUpperCase() === current) ?? candidates[0];
    return chosen?.constants.find((c) => c.name.toUpperCase() === constant);
  };
  const tokens = tokenize(sql);
  const ident = (t: Token | undefined) => t && (t.kind === 'word' || t.kind === 'quoted');
  let out = '';
  let last = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (!ident(tokens[i]) || tokens[i - 1]?.text === '.') continue;
    // Chaîne d'identifiants séparés par des points : 2 ou 3 éléments.
    const chain = [tokens[i]];
    let j = i + 1;
    while (tokens[j]?.text === '.' && ident(tokens[j + 1])) {
      chain.push(tokens[j + 1]);
      j += 2;
    }
    if (chain.length < 2 || chain.length > 3 || tokens[j]?.text === '(') {
      i = j - 1;
      continue;
    }
    const names = chain.map(identName);
    const constant =
      chain.length === 3 ? lookup(names[0], names[1], names[2]) : lookup(null, names[0], names[1]);
    if (constant) {
      out += sql.slice(last, chain[0].start) + constant.value;
      last = chain.at(-1)!.end;
      used.push({ name: chain.map((t) => t.text).join('.'), value: constant.value });
    }
    i = j - 1;
  }
  return { sql: out + sql.slice(last), used };
}
