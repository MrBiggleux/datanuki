// C# pour EF Core : noms (PascalCase comme `dotnet ef dbcontext scaffold`), littéraux et
// types CLR des colonnes selon le fournisseur.

import { conceptualType, storeType } from '../edmx/model';
import type { Provider } from '../types';

/** Mots réservés de C# : préfixés par « @ » s'ils servent de nom. */
const KEYWORDS = new Set(
  (
    'abstract as base bool break byte case catch char checked class const continue decimal ' +
    'default delegate do double else enum event explicit extern false finally fixed float for ' +
    'foreach goto if implicit in int interface internal is lock long namespace new null object ' +
    'operator out override params private protected public readonly ref return sbyte sealed ' +
    'short sizeof stackalloc static string struct switch this throw true try typeof uint ulong ' +
    'unchecked unsafe ushort using virtual void volatile while'
  ).split(' '),
);

/** Identifiant C# valide (lettres, chiffres, _), sans transformation de casse. */
export function csIdentifier(name: string): string {
  const cleaned = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\W+/g, '_');
  const id = /^\d/.test(cleaned) ? `_${cleaned}` : cleaned || '_';
  return KEYWORDS.has(id) ? `@${id}` : id;
}

/**
 * « order_items » → « OrderItems », « CUSTOMER_ID » → « CustomerId », « CustomerID » reste tel
 * quel : chaque mot commence par une majuscule, un mot tout en majuscules est mis en minuscules.
 */
export function pascal(name: string): string {
  const words = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const out = words
    .map((w) => (w.length > 1 && w === w.toUpperCase() ? w.toLowerCase() : w))
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('');
  if (!out) return '_';
  return /^\d/.test(out) ? `_${out}` : out;
}

/** Chaîne C# entre guillemets. */
export const csString = (text: string) =>
  `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"`;

export interface ClrType {
  /** Nom du type (« int », « string », « DateOnly », « byte[] »). */
  name: string;
  /** Type référence (string, byte[]…) : nullable par « ? » seulement avec les types nullables. */
  reference: boolean;
  /** Espace de noms à importer (System.Net pour IPAddress). */
  using?: string;
}

const value = (name: string): ClrType => ({ name, reference: false });
const reference = (name: string, using?: string): ClrType => ({ name, reference: true, using });

/** Type CLR d'une colonne, comme les fournisseurs d'EF Core 8 le choisissent. */
export function clrType(provider: Provider, dataType: string): ClrType {
  const store = storeType(dataType);
  const base = store.base;
  if (provider === 'postgres') {
    // Tableaux de PostgreSQL : tableaux C# du type des éléments (Npgsql).
    if (base.endsWith('[]')) {
      const element = clrType(provider, base.slice(0, -2));
      return reference(`${element.name}[]`, element.using);
    }
    if (base === 'inet') return reference('IPAddress', 'System.Net');
    if (base === 'timestamp with time zone' || base === 'timestamptz') return value('DateTime');
    if (base === 'interval') return value('TimeSpan');
  }
  if (provider === 'sql-server' && (base === 'timestamp' || base === 'rowversion'))
    return reference('byte[]');
  // DATE d'Oracle porte aussi l'heure.
  if (base === 'date' && provider !== 'oracle') return value('DateOnly');
  if (/^time( without time zone)?$/.test(base)) return value('TimeOnly');
  switch (conceptualType(provider, dataType).type) {
    case 'Boolean':
      return value('bool');
    case 'Byte':
      return value('byte');
    case 'Int16':
      return value('short');
    case 'Int32':
      return value('int');
    case 'Int64':
      return value('long');
    case 'Single':
      return value('float');
    case 'Double':
      return value('double');
    case 'Decimal':
      return value('decimal');
    case 'DateTime':
      return value('DateTime');
    case 'DateTimeOffset':
      return value('DateTimeOffset');
    case 'Time':
      return value('TimeSpan');
    case 'Guid':
      return value('Guid');
    case 'Binary':
      return reference('byte[]');
    default:
      return reference('string');
  }
}

/** Type d'une propriété : « int? », « string? » (types nullables) ou « string ». */
export function propertyType(type: ClrType, nullable: boolean, nullableReferences: boolean) {
  if (!nullable) return type.name;
  return type.reference && !nullableReferences ? type.name : `${type.name}?`;
}
