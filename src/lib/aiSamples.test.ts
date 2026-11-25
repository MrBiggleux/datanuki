import { describe, expect, it } from 'vitest';
import { sampleStatement, sampleText, samplesWanted, sensitiveColumn } from './aiSamples';
import type { ColumnMeta } from './types';

const col = (name: string, kind: ColumnMeta['kind'] = 'text'): ColumnMeta => ({
  name,
  typeName: '',
  kind,
});

describe('requête d’échantillon', () => {
  it('premières lignes selon la base', () => {
    expect(sampleStatement('sql-server', 'dbo', 'Devices', 5)).toBe(
      'SELECT TOP 5 * FROM dbo.Devices',
    );
    expect(sampleStatement('oracle', 'HR', 'EMPLOYEES', 3)).toBe(
      'SELECT * FROM HR.EMPLOYEES WHERE ROWNUM <= 3',
    );
    expect(sampleStatement('postgres', 'public', 'order', 10)).toMatch(
      /^SELECT \* FROM public\."order" LIMIT 10$/,
    );
    expect(sampleStatement('salesforce', '', 'Account', 5)).toBe(
      'SELECT FIELDS(ALL) FROM Account LIMIT 5',
    );
    // Nombre de lignes borné.
    expect(sampleStatement('sqlite', '', 't', 5000)).toBe('SELECT * FROM t LIMIT 100');
  });
});

describe('colonnes sensibles', () => {
  it('reconnues par leur nom, quelle que soit l’écriture', () => {
    for (const name of [
      'Password',
      'PASSWORD_HASH',
      'user_pwd',
      'ApiKey',
      'api_key',
      'RefreshToken',
      'Salt',
      'IBAN',
      'CreditCardNumber',
      'card_number',
      'SSN',
      'client_secret',
    ])
      expect(sensitiveColumn(name), name).toBe(true);
    for (const name of ['Brand', 'Email', 'LastName', 'PassengerCount', 'Shipping', 'Compass'])
      expect(sensitiveColumn(name), name).toBe(false);
  });
});

describe('texte de l’échantillon', () => {
  it('colonnes, lignes, valeurs raccourcies, binaires et secrets masqués', () => {
    const text = sampleText(
      'Users',
      [col('Id', 'number'), col('Name'), col('Password'), col('Photo', 'binary'), col('Bio')],
      [
        [1, 'Élodie', 'hunter2', 'ffd8ffe0', `Très longue\nbiographie ${'x'.repeat(80)}`],
        [2, 'A|B', null, null, null],
      ],
    );
    const lines = text.split('\n');
    expect(lines[0]).toBe('Users (2 rows)');
    expect(lines[1]).toBe('Id | Name | Password | Photo | Bio');
    expect(lines[2]).toMatch(/^1 \| Élodie \| \*\*\* \| \(binary\) \| Très longue biographie x+…$/);
    expect(lines[2]).not.toContain('hunter2');
    expect(lines[2].split(' | ')[4]).toHaveLength(60);
    expect(lines[3]).toBe('2 | A¦B | NULL | NULL | NULL');
  });

  it('colonnes au-delà de la limite annoncées ; rien sans colonnes', () => {
    const columns = Array.from({ length: 35 }, (_, i) => col(`c${i}`));
    expect(sampleText('Wide', columns, [[]]).split('\n')[0]).toBe(
      'Wide (1 row, first 30 of 35 columns)',
    );
    expect(sampleText('Empty', [], [])).toBe('');
  });
});

describe('échantillon voulu', () => {
  it('jamais, au choix (non par défaut), ou d’office (sauf refus)', () => {
    expect(samplesWanted('never', true)).toBe(false);
    expect(samplesWanted('ask', undefined)).toBe(false);
    expect(samplesWanted('ask', true)).toBe(true);
    expect(samplesWanted('always', undefined)).toBe(true);
    expect(samplesWanted('always', false)).toBe(false);
    // Interdit par le poste (`DATANUKI_AI=nodata`) : jamais, même coché.
    expect(samplesWanted('always', true, true)).toBe(false);
  });
});
