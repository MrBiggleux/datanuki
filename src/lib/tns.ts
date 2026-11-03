// Alias TNS (Oracle) : reconnaître un alias, en résumer le descripteur (hôte, port,
// service), et en faire une connexion gardée par son alias (le moteur relit `tnsnames.ora` à
// chaque connexion, `tns.rs`) ou une connexion directe, qui ne dépend plus du fichier.
// Module sans état, testé (`tns.test.ts`).

import { oracleDescriptor, type ImportNote } from './connectionImport/common';
import { compactDescriptor } from './connectionString';
import type { ConnectionConfig } from './types';

/** Texte qui n'est qu'un nom d'alias (ni descripteur, ni EZConnect) ; miroir de `tns::is_alias`. */
export const isTnsAlias = (text: string | null | undefined) =>
  /^[A-Za-z][\w.$#-]*$/.test((text ?? '').trim());

/** Descripteur d'un alias : nom exact, sinon sans domaine (`DWH` pour `DWH.WORLD`). */
export function findAlias(
  aliases: readonly { name: string; descriptor: string }[],
  alias: string,
): string | undefined {
  const name = alias.trim().toUpperCase();
  const bare = (n: string) => n.split('.')[0];
  return (
    aliases.find((a) => a.name === name)?.descriptor ??
    aliases.find((a) => bare(a.name) === bare(name))?.descriptor
  );
}

/** Résumé d'un descripteur : `hôte:port/service` (première adresse), avec ses limites. */
export function tnsSummary(descriptor: string) {
  const target = oracleDescriptor(descriptor);
  const port = target.port ? `:${target.port}` : '';
  return {
    ...target,
    text: target.host ? `${target.host}${port}/${target.database}` : '',
  };
}

/** Champs d'une connexion gardée par son alias (hôte et service affichés, doublons). */
export function aliasFields(alias: string, descriptor?: string): Partial<ConnectionConfig> {
  const target = descriptor ? oracleDescriptor(descriptor) : null;
  return {
    host: target?.host ?? '',
    port: target?.port ?? null,
    database: target?.database || alias.trim(),
    connectionString: alias.trim(),
  };
}

/**
 * Champs d'une connexion directe : hôte, port et service (ou SID) quand le descripteur n'a
 * qu'une adresse ; sinon le descripteur entier gardé comme chaîne de connexion (adresses de
 * secours, RAC, options), qui ne dépend pas non plus de `tnsnames.ora`.
 */
export function directFields(descriptor: string): {
  fields: Partial<ConnectionConfig>;
  /** Descripteur gardé en entier (`false` : champs simples). */
  kept: boolean;
} {
  const target = oracleDescriptor(descriptor);
  const simple =
    !!target.host &&
    target.notes.length === 0 &&
    !/\b(FAILOVER|LOAD_BALANCE)\s*=/i.test(descriptor);
  return simple
    ? {
        fields: {
          host: target.host,
          port: target.port,
          database: target.database,
          sid: target.sid,
          connectionString: null,
        },
        kept: false,
      }
    : {
        fields: {
          host: target.host,
          port: target.port,
          database: target.database,
          sid: target.sid,
          connectionString: compactDescriptor(descriptor),
        },
        kept: true,
      };
}

/** Notes d'import remplacées par le choix alias / direct (le descripteur dit le reste). */
export const TNS_NOTES: ImportNote[] = ['tns', 'no-host', 'failover'];
