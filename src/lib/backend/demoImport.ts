// Import des connexions en démonstration : fichiers d'exemple (fictifs) « trouvés » aux
// emplacements habituels de quelques outils, sous Windows.

import type { ImportFile, ImportSource } from '../connectionImport';
import { tnsEntries, type ImportTool } from '../connectionImport/common';
import { compactDescriptor } from '../connectionString';
import { IMPORT_SECRET, type TnsFile } from '../types';
import * as samples from '../connectionImport/samples';

const ROAMING = 'C:\\Users\\demo\\AppData\\Roaming';
const TNS_PATH = 'C:\\app\\oracle\\product\\19.0.0\\client_1\\network\\admin\\tnsnames.ora';

const FILES: { tool: ImportTool; path: string; text: string; age: number }[] = [
  {
    tool: 'sql-developer',
    path: `${ROAMING}\\SQL Developer\\system24.3.1.347.1826\\o.jdeveloper.db.connection.24.2.0.284.2209\\connections.json`,
    text: samples.SQL_DEVELOPER_JSON,
    age: 2,
  },
  {
    tool: 'dbeaver',
    path: `${ROAMING}\\DBeaverData\\workspace6\\General\\.dbeaver\\data-sources.json`,
    text: samples.DBEAVER_JSON,
    age: 5,
  },
  {
    tool: 'ssms',
    path: `${ROAMING}\\Microsoft\\SQL Server Management Studio\\RegSrvr.xml`,
    text: samples.SSMS_XML,
    age: 40,
  },
  {
    tool: 'toad',
    path: `${ROAMING}\\Quest Software\\Toad for Oracle\\16.1\\User Files\\Connections.xml`,
    text: samples.TOAD_XML,
    age: 8,
  },
  {
    tool: 'tnsnames',
    path: TNS_PATH,
    text: samples.TNSNAMES_ORA,
    age: 12,
  },
  {
    tool: 'pgadmin',
    path: `${ROAMING}\\pgAdmin\\pgadmin4.db`,
    text: samples.PGADMIN_JSON,
    age: 90,
  },
];

/** `tnsnames.ora` fictif du poste de démonstration et ses alias. */
export function demoTnsFile(): TnsFile {
  return {
    path: TNS_PATH,
    aliases: Array.from(tnsEntries(samples.TNSNAMES_ORA), ([name, descriptor]) => ({
      name,
      descriptor: compactDescriptor(descriptor),
    })),
  };
}

export function demoImportSources(): ImportSource[] {
  return FILES.map(({ tool, path, age }) => ({
    tool,
    path,
    modified: Date.now() - age * 86_400_000,
  }));
}

/** Clé d'export de démonstration qui « déchiffre » le mot de passe resté chiffré. */
const DEMO_EXPORT_KEY = 'datanuki';

/**
 * Mots de passe trouvés par l'import, gardés ici comme le moteur les garde
 * (`import_vault.rs`) : l'interface n'en reçoit que des jetons.
 */
const vault = new Map<string, string>();

function keepSecret(password: string): string {
  const token = `${IMPORT_SECRET}${crypto.randomUUID()}`;
  vault.set(token, password);
  return token;
}

/**
 * Mot de passe d'un jeton de l'import ; `undefined` pour un jeton oublié. Tout autre texte
 * (mot de passe saisi) est rendu tel quel.
 */
export function demoResolveSecret(secret: string): string | undefined {
  return secret.startsWith(IMPORT_SECRET) ? vault.get(secret) : secret;
}

/** Fenêtre d'import fermée : mots de passe oubliés. */
export function demoForgetSecrets() {
  vault.clear();
}

export function demoImportFile(path: string, key?: string): ImportFile | null {
  const file = FILES.find((f) => f.path === path);
  if (!file) return null;
  const name = file.tool === 'pgadmin' ? 'servers.json' : (path.split('\\').pop() ?? path);
  // Toad : tnsnames.ora du poste joint, comme le moteur, pour ses connexions par alias.
  if (file.tool === 'toad')
    return {
      path,
      name,
      text: file.text,
      companions: [{ name: 'tnsnames.ora', text: samples.TNSNAMES_ORA }],
    };
  if (file.tool !== 'sql-developer') return { path, name, text: file.text, companions: [] };
  // Comme le moteur : mots de passe déchiffrés par la clé du poste, sauf un (clé d'export),
  // gardés ici ; l'interface n'en reçoit que les jetons.
  const unlocked = key === DEMO_EXPORT_KEY;
  const passwords: Record<string, string> = { 'RH — production': keepSecret('demo') };
  if (unlocked) passwords['Compta (SID)'] = keepSecret('demo');
  return {
    path,
    name,
    text: file.text,
    companions: [
      { name: 'tnsnames.ora', text: samples.TNSNAMES_ORA },
      { name: 'sqldeveloper-passwords.json', text: JSON.stringify(passwords) },
      { name: 'sqldeveloper-locked', text: unlocked ? '0' : '1' },
    ],
  };
}
