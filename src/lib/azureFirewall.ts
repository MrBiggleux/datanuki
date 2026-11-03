// Pare-feu des serveurs Azure SQL : connexion refusée parce que l'adresse IP du poste n'est pas
// autorisée (erreur 40615 d'Azure SQL), règle proposée comme dans SSMS (nom daté, adresse du
// poste ou sa plage /24). Module testé (`azureFirewall.test.ts`) ; la règle est créée par le
// moteur avec la session d'Azure CLI (`src-tauri/src/azure.rs`).

import { isEngineError } from '../i18n/errors';

/** Refus du pare-feu Azure : serveur et adresse IP vue par Azure. */
export interface FirewallBlock {
  server: string;
  ip: string;
}

const BLOCKED =
  /Cannot open server '([^']+)' requested by the login\.\s*Client with IP address '(\d{1,3}(?:\.\d{1,3}){3})' is not allowed to access the server/i;

/** Erreur de connexion due au pare-feu d'Azure SQL (message de l'erreur 40615), sinon `null`. */
export function firewallBlock(error: unknown): FirewallBlock | null {
  const text = isEngineError(error)
    ? `${error.detail ?? ''}`
    : error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';
  const m = BLOCKED.exec(text);
  return m ? { server: m[1], ip: m[2] } : null;
}

/** Adresse IPv4 valide (quatre nombres de 0 à 255). */
export function isIpv4(text: string): boolean {
  const parts = text.trim().split('.');
  return (
    parts.length === 4 &&
    parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255 && String(Number(p)) === p)
  );
}

const ipValue = (ip: string) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);

/** Plage croissante (début avant la fin). */
export const validRange = (start: string, end: string) =>
  isIpv4(start) && isIpv4(end) && ipValue(start.trim()) <= ipValue(end.trim());

/** Plage du sous-réseau /24 d'une adresse (`198.51.100.0` à `198.51.100.255`). */
export function subnetRange(ip: string): [string, string] {
  const prefix = ip.trim().split('.').slice(0, 3).join('.');
  return [`${prefix}.0`, `${prefix}.255`];
}

/** Nom de règle par défaut, comme SSMS : `ClientIPAddress_AAAAMMJJhhmmss` (heure locale). */
export function defaultRuleName(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `ClientIPAddress_${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** Nom de règle accepté par Azure : 1 à 128 caractères, sans `<>*%&:\/?`. */
export const validRuleName = (name: string) =>
  name.trim().length > 0 && name.trim().length <= 128 && !/[<>*%&:\\/?]/.test(name);

/** Délai de prise en compte annoncé par Azure (jusqu'à cinq minutes), et pas entre deux essais. */
export const RETRY_FOR_MS = 5 * 60_000;
export const RETRY_EVERY_MS = 15_000;
