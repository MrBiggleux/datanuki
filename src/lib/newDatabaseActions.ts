// Création d'une base (`NewDatabaseDialog`) : fichier écrit par le moteur, ou CREATE DATABASE
// sur le serveur d'une connexion enregistrée, dans une session à part ; puis la connexion à la
// nouvelle base, enregistrée comme les autres. Le mot de passe du serveur reste au trousseau :
// le moteur le recopie d'une connexion à l'autre sans le montrer à l'interface.

import { useConnections } from '../store/connections';
import { useHistory } from '../store/history';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { backend } from './backend';
import { createDatabase } from './newDatabase';
import type { ConnectionConfig, SavedConnection } from './types';

const fileConfig = (
  provider: 'sqlite' | 'duckdb',
  file: string,
  name: string,
  folder: string | null,
  encrypted: boolean,
): ConnectionConfig => ({
  id: '',
  name,
  provider,
  host: '',
  port: null,
  database: '',
  username: '',
  file,
  encrypted,
  ssl: 'prefer',
  integrated: false,
  color: null,
  folder,
});

export interface NewFileDatabase {
  provider: 'sqlite' | 'duckdb';
  /** Fichier choisi ; `null` : rangé dans le dossier de Datanuki (tablette). */
  path: string | null;
  name: string;
  folder: string | null;
  /** SQLite chiffré : sa clé, gardée au trousseau comme un mot de passe. */
  password?: string;
}

/** Crée le fichier puis sa connexion. */
export async function createFileDatabase(request: NewFileDatabase): Promise<SavedConnection> {
  const { provider, name, folder } = request;
  const password = provider === 'sqlite' ? request.password || undefined : undefined;
  const file = await backend.createDatabaseFile(provider, request.path, name, password);
  return useConnections
    .getState()
    .save(fileConfig(provider, file, name.trim(), folder, !!password), password);
}

export interface NewServerDatabase {
  /** Connexion enregistrée dont le serveur reçoit la base. */
  sourceId: string;
  database: string;
  name: string;
  folder: string | null;
}

/** Bases déjà créées dont la connexion a échoué : un nouvel essai ne les recrée pas. */
const created = new Set<string>();

/** Crée la base sur le serveur puis la connexion qui l'ouvre, avec le même compte. */
export async function createServerDatabase(request: NewServerDatabase): Promise<SavedConnection> {
  const { sourceId, name, folder } = request;
  const database = request.database.trim();
  const key = `${sourceId}\n${database}`;
  if (!created.has(key)) {
    const info = await backend.openSession(sourceId);
    try {
      const sql = createDatabase(info.provider, database);
      if (!sql) throw { code: 'unsupported' };
      // Refusé dans une transaction par PostgreSQL et SQL Server.
      await backend.setAutoCommit(info.sessionId, true);
      const started = Date.now();
      const log = (ok: boolean) =>
        useHistory.getState().add(sourceId, { sql, ms: Date.now() - started, ok });
      try {
        await backend.execute(info.sessionId, sql, 1);
        log(true);
      } catch (error) {
        log(false);
        throw error;
      }
      created.add(key);
    } finally {
      void backend.closeSession(info.sessionId).catch(() => undefined);
    }
  }
  const saved = await backend.deriveConnection(sourceId, database, name.trim(), folder);
  created.delete(key);
  await useConnections.getState().load();
  return saved;
}

/** Ouvre la fenêtre « Nouvelle base ». */
export const openNewDatabase = (folder?: string) =>
  useUi.getState().open({ kind: 'new-database', folder });

/** Ouvre l'onglet de la nouvelle base. */
export const openCreated = (connection: SavedConnection) => useTabs.getState().open(connection.id);
