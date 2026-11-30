import { describe, expect, it } from 'vitest';
import {
  buildConnectionString,
  parseConnectionString,
  stringFormats,
  type StringSource,
} from './connectionString';

/** Chaîne écrite puis relue : mêmes champs, même mot de passe. */
function roundTrip(source: StringSource, password?: string) {
  for (const format of stringFormats(source.provider)) {
    const text = buildConnectionString(source, format, password);
    const parsed = parseConnectionString(text, source.provider);
    expect(parsed, `${format} : ${text}`).not.toBeNull();
    expect(parsed!.provider, text).toBe(source.provider);
    const f = parsed!.fields;
    if (source.file) expect(f.file, text).toBe(source.file);
    else {
      expect(f.host, text).toBe(source.host);
      expect(f.port ?? null, text).toBe(source.port ?? null);
      expect(f.database, text).toBe(source.database);
      if (!source.integrated) expect(f.username, text).toBe(source.username);
      if (source.ssl && source.ssl !== 'prefer' && source.provider !== 'oracle')
        expect(f.ssl, text).toBe(source.ssl);
    }
    expect(parsed!.password, `${format} : ${text}`).toBe(password);
  }
}

describe('chaîne de connexion construite depuis les champs', () => {
  it('SQL Server : ADO.NET et JDBC, instance, chiffrement, Windows, Entra ID', () => {
    const base: StringSource = {
      provider: 'sql-server',
      host: 'srv-sql01',
      port: 1433,
      database: 'Ventes',
      username: 'app',
      ssl: 'require',
    };
    expect(buildConnectionString(base, 'ado', 'p;w"d')).toBe(
      'Server=srv-sql01,1433;Database=Ventes;User Id=app;Password="p;w""d";Encrypt=True;TrustServerCertificate=True',
    );
    expect(buildConnectionString(base, 'jdbc')).toBe(
      'jdbc:sqlserver://srv-sql01:1433;databaseName=Ventes;user=app;encrypt=true;trustServerCertificate=true',
    );
    roundTrip(base, 'p;w"d');
    roundTrip({ ...base, ssl: 'verify-full' }, 'secret');
    roundTrip({ ...base, ssl: 'disable', port: null }, undefined);
    const windows = { ...base, host: 'srv\\SQLEXPRESS', port: null, integrated: true };
    expect(buildConnectionString(windows, 'ado', 'ignoré')).toBe(
      'Server=srv\\SQLEXPRESS;Database=Ventes;Integrated Security=True;Encrypt=True;TrustServerCertificate=True',
    );
    expect(buildConnectionString(windows, 'jdbc')).toContain(
      'jdbc:sqlserver://srv;instanceName=SQLEXPRESS;databaseName=Ventes;integratedSecurity=true',
    );
    const entra = parseConnectionString(
      buildConnectionString({ ...base, entra: 'azure-cli' }, 'ado'),
      'sql-server',
    );
    expect(entra?.fields.entra).toBe('azure-cli');
  });

  it('PostgreSQL : URL, libpq, Npgsql, JDBC ; valeurs échappées', () => {
    const base: StringSource = {
      provider: 'postgres',
      host: 'db.local',
      port: 5433,
      database: 'boutique',
      username: 'léa',
      ssl: 'verify-full',
    };
    expect(buildConnectionString(base, 'url', 'a b@c')).toBe(
      'postgresql://l%C3%A9a:a%20b%40c@db.local:5433/boutique?sslmode=verify-full',
    );
    expect(buildConnectionString(base, 'libpq', "it's")).toBe(
      "host=db.local port=5433 dbname=boutique user=léa password='it\\'s' sslmode=verify-full",
    );
    roundTrip(base, 'a b@c');
    roundTrip({ ...base, ssl: 'prefer', port: null }, undefined);
  });

  it('MySQL et MariaDB : URL, Connector/NET, JDBC', () => {
    const base: StringSource = {
      provider: 'mysql',
      host: 'mysql.local',
      port: 3306,
      database: 'stock',
      username: 'root',
      ssl: 'require',
    };
    expect(buildConnectionString(base, 'ado', 'x')).toBe(
      'Server=mysql.local;Port=3306;Database=stock;Uid=root;Pwd=x;SslMode=Required',
    );
    roundTrip(base, 'x');
    roundTrip({ ...base, provider: 'mariadb', ssl: 'disable' }, 'y');
  });

  it('Oracle : EZConnect, SID, alias gardé, ODP.NET, JDBC, rôle', () => {
    const base: StringSource = {
      provider: 'oracle',
      host: 'ora19',
      port: 1521,
      database: 'ORCLPDB1',
      username: 'HR',
      privilege: 'sysdba',
    };
    expect(buildConnectionString(base, 'oracle', 'pw')).toBe(
      'HR/pw@//ora19:1521/ORCLPDB1 as sysdba',
    );
    expect(buildConnectionString(base, 'ado', 'pw')).toBe(
      'Data Source=//ora19:1521/ORCLPDB1;User Id=HR;Password=pw;DBA Privilege=SYSDBA',
    );
    expect(buildConnectionString(base, 'jdbc', 'pw')).toBe(
      'jdbc:oracle:thin:HR/pw@//ora19:1521/ORCLPDB1',
    );
    roundTrip({ ...base, privilege: null }, 'pw');
    expect(
      parseConnectionString(buildConnectionString(base, 'ado'), 'oracle')?.fields.privilege,
    ).toBe('sysdba');
    const sid = { ...base, database: 'ORCL', sid: true, privilege: null };
    expect(buildConnectionString(sid, 'jdbc')).toBe('jdbc:oracle:thin:HR@ora19:1521:ORCL');
    expect(
      parseConnectionString(buildConnectionString(sid, 'oracle'), 'oracle')?.fields,
    ).toMatchObject({ host: 'ora19', database: 'ORCL', sid: true });
    const alias = { ...base, privilege: null, connectionString: 'PROD_HR' };
    expect(buildConnectionString(alias, 'oracle', 'pw')).toBe('HR/pw@PROD_HR');
  });

  it('fichiers et bases sans chaîne', () => {
    const file: StringSource = { provider: 'sqlite', file: 'C:\\data\\base.db' };
    expect(buildConnectionString(file, 'ado')).toBe('Data Source=C:\\data\\base.db');
    roundTrip(file);
    roundTrip({ provider: 'duckdb', file: '/srv/ventes.duckdb' });
    expect(stringFormats('salesforce')).toEqual([]);
  });
});
