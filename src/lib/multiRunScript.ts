// Script d'une exécution sur plusieurs bases préparé une fois, avant le lancement, comme le
// ferait SQL*Plus sur une base Oracle : scripts appelés (`@fichier`, `@@fichier`, START) lus
// et déroulés à leur place, variables de substitution (DEFINE, UNDEFINE, ACCEPT, SET DEFINE,
// `&nom`, `&1` des arguments) remplacées et demandées une seule fois. Chaque base reçoit ensuite
// les mêmes instructions (`runOnConnections`) : un package livré en fichier s'installe partout
// à l'identique. Lecture des fichiers et questions fournies par l'appelant : module testé sans
// moteur (multiRunScript.test.ts). Même logique que `runStatements` d'une feuille (actions.ts).

import { scriptStatements } from './multiRun';
import { PROVIDER_DIALECTS } from './sql/dialect';
import { splitStatements } from './sql/split';
import { directoryOf, parseSqlPlus, resolveScript } from './sql/sqlplus';
import { newSubstitutions, substitute } from './sql/substitution';
import type { Provider } from './types';

/** Scripts appelés les uns dans les autres, au plus (comme dans une feuille). */
export const MAX_SCRIPT_DEPTH = 20;

/** Entrées et sorties de la préparation : fichiers lus, valeurs demandées à l'utilisateur. */
export interface ScriptIo {
  /** Lit un script par son chemin complet (`readSqlFile` du moteur). */
  read: (path: string) => Promise<{ path: string; text: string }>;
  /**
   * Valeur d'une variable (ACCEPT, `&nom` non définie) ; `null` si l'utilisateur renonce.
   * `prompt` : texte d'ACCEPT ; `initial` : sa valeur par défaut.
   */
  ask: (name: string, prompt?: string, initial?: string) => Promise<string | null>;
}

/** Échec de la préparation, en code (le message est écrit par l'interface). */
export type PrepareError =
  /** `@` sans chemin. */
  | { code: 'missing' }
  /** Chemin relatif sans dossier de référence (fenêtre ouverte hors d'une feuille enregistrée). */
  | { code: 'relative'; path: string }
  /** Trop de scripts appelés les uns dans les autres (boucle ?). */
  | { code: 'depth'; max: number }
  /** Fichier illisible (absent, refusé). */
  | { code: 'read'; path: string; error: unknown };

export class PrepareFailure extends Error {
  constructor(readonly failure: PrepareError) {
    super(failure.code);
  }
}

/** Script prêt à partir sur les bases d'un type. */
export interface PreparedScript {
  statements: string[];
  /** Commandes SQL*Plus sans effet sur les bases (PROMPT, SPOOL, SET LINESIZE…), laissées de côté. */
  ignored: number;
  /** Scripts lus, dans l'ordre de leur premier appel (chemins complets). */
  files: string[];
}

interface Pending {
  sql: string;
  depth: number;
  /** Script d'où vient l'instruction (référence de `@@`). */
  script?: string;
}

/**
 * Prépare `sql` pour les bases de type `provider`. Hors Oracle : découpé selon la base, sans
 * commande SQL*Plus. `baseDir` : dossier de la feuille d'où la fenêtre a été ouverte (chemins
 * relatifs d'un `@` du script lui-même). `null` si l'utilisateur renonce à une question ; une
 * erreur de fichier lève `PrepareFailure`.
 */
export async function prepareScript(
  provider: Provider,
  sql: string,
  baseDir: string | null,
  io: ScriptIo,
): Promise<PreparedScript | null> {
  if (provider !== 'oracle') {
    const { statements, ignored } = scriptStatements(provider, sql);
    return { statements, ignored, files: [] };
  }
  const dialect = PROVIDER_DIALECTS[provider];
  const variables = newSubstitutions();
  const statements: string[] = [];
  const files: string[] = [];
  // Un même fichier appelé plusieurs fois n'est lu qu'une fois.
  const cache = new Map<string, { path: string; text: string }>();
  let ignored = 0;
  const queue: Pending[] = splitStatements(sql, dialect).map((s) => ({ sql: s.text, depth: 0 }));
  while (queue.length) {
    const pending = queue.shift()!;
    let text = pending.sql.trim();
    if (!text) continue;
    // Variables remplacées d'abord (`@&1`, `DEFINE x = &y` compris), sauf dans une remarque.
    if (!/^rem(ark)?(\s|$)/i.test(text)) {
      const replaced = await substitute(text, variables, (name) => io.ask(name));
      if (replaced === null) return null;
      text = replaced;
    }
    const command = parseSqlPlus(text);
    if (!command) {
      statements.push(text);
      continue;
    }
    switch (command.kind) {
      case 'exec':
        statements.push(command.sql);
        break;
      case 'define':
        // DEFINE seul ou DEFINE nom : affichage, sans effet ici.
        if (command.name && command.value !== undefined)
          variables.values.set(command.name.toUpperCase(), command.value);
        break;
      case 'undefine':
        for (const name of command.names) variables.values.delete(name.toUpperCase());
        break;
      case 'accept': {
        const value = await io.ask(command.name, command.prompt, command.default);
        if (value === null) return null;
        variables.values.set(command.name.toUpperCase(), value);
        break;
      }
      case 'set':
        if (command.options.define !== undefined) variables.prefix = command.options.define;
        else ignored++;
        break;
      case 'run': {
        if (!command.path) throw new PrepareFailure({ code: 'missing' });
        if (pending.depth >= MAX_SCRIPT_DEPTH)
          throw new PrepareFailure({ code: 'depth', max: MAX_SCRIPT_DEPTH });
        // @@ : relatif au script appelant ; @ et START : au dossier de la feuille, sinon au
        // script appelant (comme `runStatements`).
        const caller = pending.script ? directoryOf(pending.script) : null;
        const path = resolveScript(
          command.path,
          command.nested ? (caller ?? baseDir) : (baseDir ?? caller),
        );
        if (!path) throw new PrepareFailure({ code: 'relative', path: command.path });
        let file = cache.get(path);
        if (!file) {
          try {
            file = await io.read(path);
          } catch (error) {
            throw new PrepareFailure({ code: 'read', path, error });
          }
          cache.set(path, file);
          files.push(file.path);
        }
        const script = file.path;
        queue.unshift(
          ...splitStatements(file.text, dialect).map((s) => ({
            sql: s.text,
            depth: pending.depth + 1,
            script,
          })),
        );
        // Arguments du script : &1, &2…
        command.args.forEach((arg, i) => variables.values.set(String(i + 1), arg));
        break;
      }
      case 'exit':
        // EXIT : la suite du script (et des scripts appelants) n'est pas exécutée.
        queue.length = 0;
        break;
      default:
        // PROMPT, SPOOL, COLUMN, SHOW, WHENEVER (une erreur arrête toujours la base),
        // VARIABLE, PRINT… : sans effet sur les bases.
        ignored++;
    }
  }
  return { statements, ignored, files };
}
