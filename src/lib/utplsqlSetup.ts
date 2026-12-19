// Préparation d'une base Oracle aux tests unitaires utPLSQL (assistant « Préparer les tests ») :
// utPLSQL installé dans son propre schéma (UT3) par le script officiel `install_headless.sql`,
// sans déclencheur DDL, puis un schéma de tests dédié à l'application (APP_TESTS) qui reçoit
// les droits sur ses objets. Les packages de tests vivent ainsi hors du schéma de l'application :
// une base sans utPLSQL ne reçoit jamais d'objets de tests invalides au déploiement.
import type { Row } from './types';

/** Schéma d'utPLSQL proposé (celui de la documentation). */
export const UT_OWNER = 'UT3';

/** Variables de substitution passées par l'assistant (jamais écrites dans la feuille). */
export const TESTS_PASSWORD = 'tests_password';

/** Nom de schéma Oracle hors guillemets : lettre, puis lettres, chiffres, `_`, `$`, `#`. */
const SCHEMA_NAME = /^[A-Z][A-Z0-9_$#]*$/;

/** Longueur maximale d'un nom : 30 avant Oracle 12.2, 128 ensuite. */
export function nameLimit(version: string | null | undefined): number {
  const [major = 0, minor = 0] = (version ?? '').split('.').map((n) => Number.parseInt(n, 10));
  if (!major) return 128;
  return major > 12 || (major === 12 && minor >= 2) ? 128 : 30;
}

/** Schéma de tests proposé pour une application : `APP_TESTS`, raccourci si besoin. */
export function testSchemaName(app: string, limit = 128): string {
  const suffix = '_TESTS';
  return `${app.toUpperCase().slice(0, Math.max(1, limit - suffix.length))}${suffix}`;
}

export type NameProblem = 'empty' | 'invalid' | 'tooLong';

/** Nom de schéma refusé, et pourquoi ; `null` : accepté (en majuscules). */
export function schemaNameProblem(name: string, limit = 128): NameProblem | null {
  const value = name.trim();
  if (!value) return 'empty';
  if (!SCHEMA_NAME.test(value)) return 'invalid';
  return value.length > limit ? 'tooLong' : null;
}

export type PasswordProblem = 'empty' | 'quote' | 'ampersand';

/**
 * Mot de passe refusé : il est écrit entre guillemets dans CREATE USER (pas de `"`), dans une
 * chaîne PL/SQL (pas d'`'`), et passé par une variable de substitution (pas d'`&`).
 */
export function passwordProblem(password: string): PasswordProblem | null {
  if (!password) return 'empty';
  if (/["']/.test(password)) return 'quote';
  return password.includes('&') ? 'ampersand' : null;
}

/**
 * Mot de passe aléatoire (compte d'utPLSQL, verrouillé après l'installation) : commence par une
 * lettre, avec majuscules, minuscules, chiffres et `_` / `#` pour les règles de complexité.
 */
export function randomPassword(
  length = 24,
  random: (n: number) => Uint8Array = randomBytes,
): string {
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const all = lower + upper + digits;
  // Tirage sans biais : octet masqué à la puissance de deux supérieure, rejeté s'il dépasse
  // l'ensemble (un modulo favoriserait les premiers caractères).
  let pool = random(length * 2);
  let next = 0;
  const byte = () => {
    if (next >= pool.length) {
      pool = random(length * 2);
      next = 0;
    }
    return pool[next++];
  };
  const pick = (set: string) => {
    const mask = 2 ** Math.ceil(Math.log2(set.length)) - 1;
    for (;;) {
      const value = byte() & mask;
      if (value < set.length) return set[value];
    }
  };
  const chars = Array.from({ length }, () => pick(all));
  chars[0] = pick(upper);
  chars[1] = pick(lower);
  chars[2] = pick(digits);
  chars[Math.floor(length / 2)] = '_';
  chars[length - 2] = '#';
  return chars.join('');
}

function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

/** Littéral SQL d'un nom de schéma (déjà validé). */
const literal = (value: string) => `'${value.replace(/'/g, "''")}'`;

/** Conteneur de la session (12c et suivantes) : refusé à la racine `CDB$ROOT`. */
export const CONTAINER_SQL = `SELECT sys_context('USERENV', 'CON_NAME') FROM dual`;

/**
 * État de la base lu avec le compte d'administration (vues DBA_ : droits d'administrateur) :
 * schéma de l'application, schéma de tests, utPLSQL déjà installé, schéma d'utPLSQL pris.
 */
export function precheckStatement(app: string, tests: string, owner: string): string {
  return `SELECT
  (SELECT COUNT(*) FROM dba_users WHERE username = ${literal(app)}) AS app,
  (SELECT MAX(default_tablespace) FROM dba_users WHERE username = ${literal(app)}) AS tablespace,
  (SELECT COUNT(*) FROM dba_users WHERE username = ${literal(tests)}) AS tests,
  (SELECT MAX(owner) FROM dba_objects WHERE object_name = 'UT_RUNNER' AND object_type = 'PACKAGE') AS installed,
  (SELECT COUNT(*) FROM dba_users WHERE username = ${literal(owner)}) AS owner
FROM dual`;
}

/** État lu par `precheckStatement`. */
export interface Precheck {
  app: boolean;
  /** Tablespace par défaut du schéma de l'application (proposé pour les tests). */
  tablespace: string | null;
  tests: boolean;
  /** Schéma où utPLSQL est déjà installé. */
  installed: string | null;
  /** Le schéma prévu pour utPLSQL existe déjà (sans utPLSQL : l'installation échouerait). */
  ownerTaken: boolean;
}

export function readPrecheck(row: Row | undefined): Precheck {
  const text = (i: number) => (row?.[i] === null || row?.[i] === undefined ? null : String(row[i]));
  const count = (i: number) => Number(text(i) ?? 0) > 0;
  return {
    app: count(0),
    tablespace: text(1),
    tests: count(2),
    installed: text(3),
    ownerTaken: count(4),
  };
}

export type SetupProblem = 'root' | 'noApp' | 'ownerTaken' | 'sameSchema';

/** Préparation impossible, et pourquoi ; `null` : tout est prêt. */
export function setupProblem(
  check: Precheck,
  container: string | null,
  app: string,
  tests: string,
  install: boolean,
): SetupProblem | null {
  // Racine d'une base conteneur : les comptes y seraient communs (C##…), pas ceux de la PDB.
  if (container?.toUpperCase() === 'CDB$ROOT') return 'root';
  if (!check.app) return 'noApp';
  if (app.toUpperCase() === tests.toUpperCase()) return 'sameSchema';
  return install && !check.installed && check.ownerTaken ? 'ownerTaken' : null;
}

/**
 * Script d'installation d'utPLSQL montré dans la feuille : le script officiel, ses arguments
 * &1 (schéma), &2 (mot de passe) et &3 (tablespace) définis par l'assistant (`installDefines`).
 */
export function installScript(dir: string, version: string | null, header: string): string {
  const separator = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  const path = `${dir.replace(/[\\/]$/, '')}${separator}install_headless.sql`;
  return `${comment(header.replace('{version}', version ?? 'v3'))}\n@"${path}"\n`;
}

/** Variables de l'installation : arguments du script officiel (le 2ᵉ est secret). */
export function installDefines(owner: string, password: string, tablespace: string) {
  return { defines: { 1: owner, 2: password, 3: tablespace }, secrets: ['2'] };
}

/** Vérification de l'installation : package principal présent, objets invalides. */
export function installCheckStatement(owner: string): string {
  return `SELECT
  (SELECT COUNT(*) FROM dba_objects WHERE owner = ${literal(owner)} AND object_name = 'UT_RUNNER' AND object_type = 'PACKAGE') AS runner,
  (SELECT COUNT(*) FROM dba_objects WHERE owner = ${literal(owner)} AND status <> 'VALID') AS invalid
FROM dual`;
}

/** Installation réussie d'après `installCheckStatement` : `null`, sinon objets invalides. */
export function installCheck(row: Row | undefined): { ok: boolean; invalid: number } {
  const runner = Number(row?.[0] ?? 0);
  const invalid = Number(row?.[1] ?? 0);
  return { ok: runner > 0 && invalid === 0, invalid };
}

/** Choix du schéma de tests. */
export interface TestSchemaPlan {
  /** Schéma de l'application, dont les objets sont partagés. */
  app: string;
  /** Schéma de tests (créé s'il n'existe pas, mot de passe redéfini sinon). */
  tests: string;
  tablespace: string;
  /** Synonymes des objets de l'application dans le schéma de tests (noms sans préfixe). */
  synonyms: boolean;
  /** Schéma d'utPLSQL verrouillé à la fin (installé par l'assistant ; inutile d'y ouvrir une session). */
  lock: string | null;
}

/** Textes du script (langue de l'interface), `{n}` remplacé par la base. */
export interface TestSchemaTexts {
  header: string;
  /** Message d'un objet non partagé (`{object}`, `{error}`). */
  failed: string;
  /** Bilan (`{grants}`, `{synonyms}`). */
  summary: string;
}

/** Droits accordés sur chaque sorte d'objet de l'application. */
export const GRANTS: Record<string, string> = {
  TABLE: 'SELECT, INSERT, UPDATE, DELETE',
  VIEW: 'SELECT',
  'MATERIALIZED VIEW': 'SELECT',
  SEQUENCE: 'SELECT',
  PACKAGE: 'EXECUTE',
  PROCEDURE: 'EXECUTE',
  FUNCTION: 'EXECUTE',
  TYPE: 'EXECUTE',
};

/** Chaîne PL/SQL d'un texte des messages : `{x}` remplacé par une expression. */
function plsqlText(text: string, values: Record<string, string>): string {
  const parts = text.split(/(\{\w+\})/);
  return parts
    .filter(Boolean)
    .map((part) => {
      const name = /^\{(\w+)\}$/.exec(part)?.[1];
      return name && values[name] ? values[name] : literal(part);
    })
    .join(' || ');
}

/**
 * Script du schéma de tests, exécuté avec le compte d'administration : création (ou nouveau mot
 * de passe), droits de développement, droits sur les objets de l'application (un échec par objet
 * est signalé sans arrêter), synonymes, verrouillage du schéma d'utPLSQL. Ré-exécutable : il
 * met aussi à jour les droits après l'ajout d'objets à l'application.
 */
export function testSchemaScript(plan: TestSchemaPlan, texts: TestSchemaTexts): string {
  const app = plan.app.toUpperCase();
  const tests = plan.tests.toUpperCase();
  const tablespace = plan.tablespace.toUpperCase();
  const types = Object.keys(GRANTS)
    .map((type) => literal(type))
    .join(', ');
  const cases = Object.entries(GRANTS)
    .map(([type, grant]) => `WHEN ${literal(type)} THEN ${literal(grant)}`)
    .join(' ');
  const object = `o.object_name`;
  const lines = [
    comment(texts.header.replace('{app}', app).replace('{tests}', tests)),
    'WHENEVER SQLERROR EXIT FAILURE',
    'DECLARE',
    '  existing PLS_INTEGER;',
    'BEGIN',
    `  SELECT COUNT(*) INTO existing FROM dba_users WHERE username = ${literal(tests)};`,
    '  IF existing = 0 THEN',
    `    EXECUTE IMMEDIATE 'CREATE USER "${tests}" IDENTIFIED BY "&${TESTS_PASSWORD}" DEFAULT TABLESPACE "${tablespace}" QUOTA UNLIMITED ON "${tablespace}"';`,
    '  ELSE',
    `    EXECUTE IMMEDIATE 'ALTER USER "${tests}" IDENTIFIED BY "&${TESTS_PASSWORD}" ACCOUNT UNLOCK';`,
    '  END IF;',
    'END;',
    '/',
    `GRANT CREATE SESSION, CREATE PROCEDURE, CREATE TABLE, CREATE VIEW, CREATE SEQUENCE, CREATE TYPE, CREATE SYNONYM TO "${tests}";`,
    'DECLARE',
    '  granted PLS_INTEGER := 0;',
    '  linked PLS_INTEGER := 0;',
    'BEGIN',
    '  FOR o IN (',
    '    SELECT object_name, object_type FROM dba_objects',
    `    WHERE owner = ${literal(app)} AND object_type IN (${types})`,
    "      AND generated = 'N' AND secondary = 'N' AND object_name NOT LIKE 'BIN$%'",
    // Vue matérialisée : sa table porte le même nom, un seul droit suffit.
    "      AND NOT (object_type = 'TABLE' AND EXISTS (SELECT 1 FROM dba_mviews m WHERE m.owner = dba_objects.owner AND m.mview_name = dba_objects.object_name))",
    '    ORDER BY object_type, object_name',
    '  ) LOOP',
    '    BEGIN',
    `      EXECUTE IMMEDIATE 'GRANT ' || CASE o.object_type ${cases} END`,
    `        || ' ON "${app}"."' || ${object} || '" TO "${tests}"';`,
    '      granted := granted + 1;',
    ...(plan.synonyms
      ? [
          `      EXECUTE IMMEDIATE 'CREATE OR REPLACE SYNONYM "${tests}"."' || ${object} || '" FOR "${app}"."' || ${object} || '"';`,
          '      linked := linked + 1;',
        ]
      : []),
    '    EXCEPTION',
    '      WHEN OTHERS THEN',
    `        DBMS_OUTPUT.PUT_LINE(${plsqlText(texts.failed, { object, error: 'SQLERRM' })});`,
    '    END;',
    '  END LOOP;',
    `  DBMS_OUTPUT.PUT_LINE(${plsqlText(texts.summary, { grants: 'granted', synonyms: 'linked' })});`,
    'END;',
    '/',
    ...(plan.lock ? [`ALTER USER "${plan.lock.toUpperCase()}" ACCOUNT LOCK;`] : []),
  ];
  return `${lines.join('\n')}\n`;
}

/** Commentaire SQL sur une ou plusieurs lignes. */
function comment(text: string): string {
  return text
    .split('\n')
    .map((line) => `-- ${line}`.trimEnd())
    .join('\n');
}
