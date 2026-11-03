// Import des connexions d'autres outils : format reconnu d'après le nom et le contenu du
// fichier, connexions lues, doublons avec celles de Datanuki repérés.

import type { ConnectionConfig } from '../types';
import type { ImportedConnection, ImportTool } from './common';
import { withPgpass } from './passwords';
import {
  azureDataStudio,
  datagrip,
  dbeaver,
  dbeaverCredentials,
  mysqlWorkbench,
  pgadmin,
  sqlDeveloper,
  ssms,
  tnsnames,
  toad,
} from './tools';

export type { ImportedConnection, ImportNote, ImportTool } from './common';
export { withTnsChoice } from './tools';
export { missingAccounts, passwordFor, type MissingAccount } from './passwords';

/** Fichier de connexions lu par le moteur, avec ses fichiers voisins utiles. */
export interface ImportFile {
  path: string;
  name: string;
  text: string;
  /**
   * `credentials-config.json` de DBeaver (octets), `dataSources.local.xml` de DataGrip ;
   * SQL Developer et Toad : `tnsnames.ora` ; SQL Developer : `sqldeveloper-passwords.json` (déchiffrés par le moteur),
   * `sqldeveloper-locked` (nombre de mots de passe restés chiffrés) ; SSMS :
   * `ssms-passwords.json`, MySQL Workbench : `workbench-passwords.json` (déchiffrés par le
   * moteur sous Windows) ; pour tous : `pgpass` (fichier `.pgpass` du poste).
   */
  companions: { name: string; text?: string; bytes?: number[] }[];
}

/** Fichier trouvé sur ce poste à l'emplacement habituel d'un outil. */
export interface ImportSource {
  tool: ImportTool;
  path: string;
  /** Dernière modification (ms). */
  modified: number;
}

/** Outil d'après le nom et le contenu d'un fichier ; `null` si le format est inconnu. */
export function detectTool(name: string, content: string): ImportTool | null {
  const file = name.toLowerCase();
  const head = content.slice(0, 20000);
  if (file.endsWith('.regsrvr') || /RegisteredServers/.test(head)) return 'ssms';
  if (/db\.mgmt\.Connection/.test(head)) return 'mysql-workbench';
  // Toad for Oracle : <Connection type="Oracle"> … <ConnectionType>Direct|Client</…>.
  if (/<Connection\b[^>]*\btype\s*=\s*"Oracle"/i.test(head) || /<ConnectionType\b/.test(head))
    return 'toad';
  if (/<data-source\b/.test(head) || file.startsWith('datasources')) return 'datagrip';
  if (/StringRefAddr|RaptorConnectionType|OracleConnectionType/.test(head)) return 'sql-developer';
  // Archive chiffrée de SQLcl / SQL Developer (.backup), rendue par le moteur au format JSON.
  if (/"archive"\s*:\s*"sqlcl"/.test(head)) return 'sql-developer';
  // Export ou sauvegarde de SQL Developer (.json, .backup) : {"connections":[{"type":"jdbc","info":…}]}
  if (
    /"connections"\s*:\s*\[/.test(head) &&
    /"type"\s*:\s*"jdbc"/.test(head) &&
    /"info"/.test(head)
  )
    return 'sql-developer';
  if (/"datasource\.connections"/.test(head)) return 'azure-data-studio';
  if (/"mssql\.connections"/.test(head)) return 'vscode';
  if (/"Servers"\s*:/.test(head) && /"MaintenanceDB"|"Host"/.test(head)) return 'pgadmin';
  if (/"connections"\s*:\s*\{/.test(head) && /"configuration"|"driver"/.test(head))
    return 'dbeaver';
  // tnsnames.ora (ou fichier inclus) : « ALIAS = (DESCRIPTION = … ».
  if (
    file.endsWith('.ora') ||
    /^\s*[\w.$#-]+(\s*,\s*[\w.$#-]+)*\s*=\s*\(\s*DESCRIPTION\b/im.test(head)
  )
    return 'tnsnames';
  return null;
}

/**
 * Connexions d'un fichier (outil reconnu s'il n'est pas donné) ; mots de passe PostgreSQL
 * manquants pris dans le `.pgpass` du poste (voisin `pgpass` joint par le moteur).
 */
export async function readConnections(
  file: ImportFile,
  tool = detectTool(file.name, file.text),
): ReturnType<typeof readToolConnections> {
  const read = await readToolConnections(file, tool);
  const pgpass = file.companions.find((c) => c.name === 'pgpass')?.text;
  return { ...read, connections: withPgpass(read.connections, pgpass) };
}

/** Table nom → valeur d'un voisin JSON (vide s'il manque ou se lit mal). */
function json(text: string | undefined): Record<string, string> {
  try {
    return text ? (JSON.parse(text) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

async function readToolConnections(
  file: ImportFile,
  tool = detectTool(file.name, file.text),
): Promise<{
  tool: ImportTool | null;
  connections: ImportedConnection[];
  /** Mots de passe restés chiffrés (export de SQL Developer protégé par une clé). */
  locked?: number;
  /** Archive chiffrée de SQLcl (`CONNMGR EXPORT`) : rien n'est lisible sans sa clé. */
  archive?: boolean;
}> {
  const companion = (name: string) =>
    file.companions.find((c) => c.name.toLowerCase() === name.toLowerCase());
  switch (tool) {
    case 'sql-developer': {
      const passwords = companion('sqldeveloper-passwords.json')?.text;
      return {
        tool,
        connections: sqlDeveloper(file.text, {
          tnsnames: companion('tnsnames.ora')?.text,
          passwords: passwords ? (JSON.parse(passwords) as Record<string, string>) : undefined,
        }),
        locked: Number(companion('sqldeveloper-locked')?.text) || 0,
        archive: !!companion('sqlcl-archive'),
      };
    }
    case 'dbeaver': {
      const bytes = companion('credentials-config.json')?.bytes;
      // Identifiants illisibles (fichier d'une autre version, protégé par mot de passe
      // principal) : les connexions sont reprises sans eux.
      const credentials = bytes
        ? await dbeaverCredentials(new Uint8Array(bytes)).catch(() => ({}))
        : {};
      return { tool, connections: dbeaver(file.text, credentials) };
    }
    case 'datagrip':
      return { tool, connections: datagrip(file.text, companion('dataSources.local.xml')?.text) };
    case 'ssms':
      return { tool, connections: ssms(file.text, json(companion('ssms-passwords.json')?.text)) };
    case 'azure-data-studio':
    case 'vscode':
      return { tool, connections: azureDataStudio(file.text) };
    case 'pgadmin':
      return { tool, connections: pgadmin(file.text) };
    case 'mysql-workbench':
      return {
        tool,
        connections: mysqlWorkbench(file.text, json(companion('workbench-passwords.json')?.text)),
      };
    case 'toad':
      return { tool, connections: toad(file.text, { tnsnames: companion('tnsnames.ora')?.text }) };
    case 'tnsnames':
      return { tool, connections: tnsnames(file.text) };
    default:
      return { tool: null, connections: [] };
  }
}

/** Ce qui identifie une connexion : base, serveur, port, base ou fichier, compte. */
export function connectionIdentity(c: ConnectionConfig): string {
  const lower = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
  return [
    c.provider,
    lower(c.host),
    c.port ?? '',
    lower(c.database),
    lower(c.file),
    c.integrated ? '(windows)' : lower(c.username),
  ].join('|');
}

/** Connexions importées déjà présentes dans Datanuki (même identité), par clé. */
export function duplicates(imported: ImportedConnection[], existing: ConnectionConfig[]) {
  const known = new Set(existing.map(connectionIdentity));
  return new Set(imported.filter((c) => known.has(connectionIdentity(c.config))).map((c) => c.key));
}
