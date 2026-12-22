// Masquage des données de la démonstration : miroir de `masking.rs` (le moteur masque les
// résultats avant qu'ils ne quittent `Sessions`), pour voir l'interface fonctionner sans lui.
// Mêmes règles : noms (`*` joker), détection par le nom et par la forme des valeurs.

import type { ColumnMeta, MaskMethod, MaskingConfig, Row } from '../types';

const DOTS = '••••••';

export function ruleMatches(pattern: string, column: string): boolean {
  const p = (pattern.trim().split('.').pop() ?? '').toLowerCase();
  const c = column.toLowerCase();
  if (!p.includes('*')) return p === c;
  const re = new RegExp(
    `^${p
      .split('*')
      .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
  );
  return re.test(c);
}

export function sensitiveName(name: string): MaskMethod | null {
  const n = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const has = (words: string[]) => words.some((w) => n.includes(w));
  if (has(['password', 'passwd', 'pwd', 'secret', 'token', 'apikey', 'salt', 'hash', 'otp']))
    return 'hide';
  if (has(['email', 'mail', 'courriel'])) return 'hash';
  if (
    has(['phone', 'telephone', 'mobile', 'portable', 'fax', 'gsm']) ||
    name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .some((w) => /^tel\d{0,2}$/.test(w))
  )
    return 'partial';
  if (has(['iban', 'bic', 'rib', 'swift', 'creditcard', 'cardnumber', 'cardno', 'cvv', 'cvc']))
    return 'partial';
  if (
    has([
      'ssn',
      'socialsecurity',
      'securitesociale',
      'nir',
      'passport',
      'passeport',
      'nationalid',
      'taxid',
      'siren',
      'siret',
    ])
  )
    return 'partial';
  if (has(['birth', 'naissance', 'dob'])) return 'hide';
  if (has(['address', 'adresse', 'street', 'rue', 'zipcode', 'postalcode', 'codepostal']))
    return 'hide';
  if (
    [
      'lastname',
      'firstname',
      'surname',
      'nom',
      'prenom',
      'fullname',
      'nomcomplet',
      'contactname',
      'customername',
      'username',
    ].includes(n) ||
    n.endsWith('lastname') ||
    n.endsWith('firstname')
  )
    return 'hash';
  return null;
}

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
export const isPhone = (v: string) => {
  const t = v.trim();
  const digits = t.replace(/\D/g, '').length;
  return (
    /^[\d +\-.()/]+$/.test(t) &&
    digits >= 8 &&
    digits <= 15 &&
    (t.startsWith('+') || /[ .\-(]/.test(t))
  );
};

function sensitiveValues(rows: Row[], col: number): MaskMethod | null {
  const values = rows
    .slice(0, 200)
    .map((r) => r[col])
    .filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  if (values.length < 3) return null;
  const share = (test: (v: string) => boolean) =>
    values.filter(test).length * 5 >= values.length * 4;
  if (share(isEmail)) return 'hash';
  if (share(isPhone)) return 'partial';
  return null;
}

/** Jeton stable le temps de la page (FNV-1a salé au chargement). */
const salt = Math.floor(Math.random() * 0xffffffff);
function token(text: string) {
  let h = 0x811c9dc5 ^ salt;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `#${(h >>> 0).toString(16).padStart(8, '0')}`;
}

function partial(text: string) {
  const at = text.indexOf('@');
  if (at > 0) {
    const domain = text.slice(at + 1);
    return `${text[0]}•••@${domain[0] ?? ''}•••.${domain.split('.').pop()}`;
  }
  const chars = [...text];
  return chars.length <= 6 ? '••' : `${DOTS}${chars.slice(-4).join('')}`;
}

/** Masque un résultat selon le réglage de la connexion (comme le moteur). */
export function maskResult(
  config: MaskingConfig | null | undefined,
  columns: ColumnMeta[],
  rows: Row[],
) {
  if (!config?.enabled) return;
  const plan = columns.map((c, i) => {
    const rule = config.rules?.find((r) => ruleMatches(r.column, c.name));
    if (rule) return rule.method;
    if (!config.auto) return null;
    return sensitiveName(c.name) ?? sensitiveValues(rows, i);
  });
  plan.forEach((m, i) => {
    if (m) columns[i] = { ...columns[i], masked: true };
  });
  for (const row of rows)
    plan.forEach((m, i) => {
      const v = row[i];
      if (!m || v === null) return;
      const text = String(v);
      row[i] = m === 'hide' ? DOTS : m === 'hash' ? token(text) : partial(text);
    });
}
