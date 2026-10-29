import { describe, expect, it } from 'vitest';
import { inTimeZone, isZonedType, parseZoned } from './timeZones';

describe('dates avec fuseau horaire', () => {
  it('types concernés, par base', () => {
    for (const type of [
      'timestamptz',
      'TIMESTAMPTZ',
      'datetimeoffset',
      'TIMESTAMP WITH TIME ZONE',
      'TIMESTAMP(6) WITH LOCAL TIME ZONE',
    ])
      expect(isZonedType(type), type).toBe(true);
    for (const type of ['timestamp', 'DATE', 'datetime2', 'time with time zone', 'timetz'])
      expect(isZonedType(type), type).toBe(false);
  });

  it('textes du moteur : PostgreSQL, Oracle, SQL Server, DuckDB', () => {
    expect(parseZoned('2026-10-21 08:30:00.5+00:00')).toEqual({
      epoch: Date.UTC(2026, 9, 21, 8, 30),
      fraction: '.5',
    });
    expect(parseZoned('2026-10-21 10:30:00.000000 +02:00')?.epoch).toBe(
      Date.UTC(2026, 9, 21, 8, 30),
    );
    expect(parseZoned('2026-10-21 03:00:00.1234567 -05:30')?.epoch).toBe(
      Date.UTC(2026, 9, 21, 8, 30),
    );
    expect(parseZoned('2026-10-21T08:30Z')?.epoch).toBe(Date.UTC(2026, 9, 21, 8, 30));
    expect(parseZoned('2026-10-21 08:30:00')).toBeNull();
    expect(parseZoned('EUROPE/PARIS')).toBeNull();
  });

  it('montrés dans le fuseau demandé, heure d’été comprise', () => {
    expect(inTimeZone('2026-07-14 10:00:00+00:00', 'Europe/Paris')).toBe(
      '2026-07-14 12:00:00+02:00',
    );
    expect(inTimeZone('2026-12-31 23:30:00.25+00:00', 'Europe/Paris')).toBe(
      '2027-01-01 00:30:00.25+01:00',
    );
    expect(inTimeZone('2026-10-21 10:30:00.123456 +02:00', 'America/New_York')).toBe(
      '2026-10-21 04:30:00.123456-04:00',
    );
    expect(inTimeZone('2026-10-21 08:30:00+00:00', 'Asia/Kolkata')).toBe(
      '2026-10-21 14:00:00+05:30',
    );
    expect(inTimeZone('pas une date', 'Europe/Paris')).toBe('pas une date');
  });
});
