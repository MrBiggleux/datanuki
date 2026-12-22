import { describe, expect, it } from 'vitest';
import { pairs, parseConnectionString, sidDescriptor } from './connectionString';
import { needsPassword, splitOracleAccount } from './types';

const parse = parseConnectionString;

describe('chaînes de connexion', () => {
  it('lit les paires clé=valeur, guillemets et accolades compris', () => {
    expect(
      pairs('Server=a;Password="p;w""x";Pwd={b}}c};App=Mon app', ';').map((p) => [p.key, p.value]),
    ).toEqual([
      ['server', 'a'],
      ['password', 'p;w"x'],
      ['pwd', 'b}c'],
      ['app', 'Mon app'],
    ]);
    expect(
      pairs("host=pg1 password='a b\\'c' dbname = paie", ' ').map((p) => [p.key, p.value]),
    ).toEqual([
      ['host', 'pg1'],
      ['password', "a b'c"],
      ['dbname', 'paie'],
    ]);
  });

  it('URL PostgreSQL et MySQL : champs, mot de passe retiré, gardée telle quelle', () => {
    expect(
      parse(
        'postgresql://app:s%40cret@pg1:5433,pg2:5433/shop?sslmode=require&target_session_attrs=read-write',
        'sqlite',
      ),
    ).toEqual({
      provider: 'postgres',
      format: 'url',
      fields: { host: 'pg1', port: 5433, database: 'shop', username: 'app', ssl: 'require' },
      password: 's@cret',
      raw: 'postgresql://app@pg1:5433,pg2:5433/shop?sslmode=require&target_session_attrs=read-write',
    });
    expect(parse('mariadb://stock@mariadb.local/stock?password=x', 'postgres')).toMatchObject({
      provider: 'mariadb',
      fields: { host: 'mariadb.local', port: null, database: 'stock', username: 'stock' },
      password: 'x',
      raw: 'mariadb://stock@mariadb.local/stock',
    });
    // sqlserver:// : champs seulement.
    expect(parse('sqlserver://sa@sql1:1433/Ventes', 'postgres')).toMatchObject({
      provider: 'sql-server',
      raw: null,
    });
  });

  it('ADO.NET SQL Server : instance, port, Windows, chiffrement', () => {
    expect(
      parse(
        'Server=tcp:SQLPROD01\\VENTES,1450;Initial Catalog=Ventes;User ID=app;Password="a;b";Encrypt=True;TrustServerCertificate=True;Application Name=Rapports',
        'postgres',
      ),
    ).toEqual({
      provider: 'sql-server',
      format: 'ado',
      fields: {
        host: 'SQLPROD01\\VENTES',
        port: 1450,
        database: 'Ventes',
        username: 'app',
        integrated: false,
        ssl: 'require',
      },
      password: 'a;b',
      raw: 'Server=tcp:SQLPROD01\\VENTES,1450;Initial Catalog=Ventes;User ID=app;Encrypt=True;TrustServerCertificate=True;Application Name=Rapports',
    });
    expect(parse('Data Source=.;Integrated Security=SSPI;Database=Stock', 'mysql')).toMatchObject({
      provider: 'sql-server',
      fields: { host: 'localhost', integrated: true, username: '' },
    });
  });

  it('SQL Server : Microsoft Entra ID nommé par Authentication=', () => {
    const cli = parseConnectionString(
      'Server=tcp:srv.database.windows.net,1433;Database=app;Authentication=Active Directory Default',
      'sql-server',
    );
    expect(cli?.fields.entra).toBe('azure-cli');
    expect(cli?.raw).toContain('Authentication=Active Directory Default');
    const sp = parseConnectionString(
      'Server=srv;Authentication=ActiveDirectoryServicePrincipal;User Id=11111111-app;Password=s',
      'sql-server',
    );
    expect(sp?.fields.entra).toBe('service-principal');
    expect(sp?.fields.username).toBe('11111111-app');
    expect(sp?.password).toBe('s');
    const jdbc = parseConnectionString(
      'jdbc:sqlserver://srv.database.windows.net:1433;databaseName=app;authentication=ActiveDirectoryDefault',
      'sql-server',
    );
    expect(jdbc?.fields.entra).toBe('azure-cli');
    expect(
      parseConnectionString('Server=srv;User Id=a', 'sql-server')?.fields.entra,
    ).toBeUndefined();
    // La session d'Azure CLI ne demande pas de mot de passe ; le principal de service, si.
    const base = { provider: 'sql-server' as const, integrated: false };
    expect(needsPassword({ ...base, entra: { method: 'azure-cli' } })).toBe(false);
    // Fichier : seulement s'il est chiffré (le choix n'a de sens que pour SQLite).
    expect(needsPassword({ ...base, provider: 'sqlite' })).toBe(false);
    expect(needsPassword({ ...base, provider: 'sqlite', encrypted: true })).toBe(true);
    expect(needsPassword({ ...base, provider: 'duckdb', encrypted: true })).toBe(false);
    expect(needsPassword({ ...base, entra: { method: 'service-principal', tenant: 't' } })).toBe(
      true,
    );
    expect(
      needsPassword({
        ...base,
        connectionString: 'Server=s;Authentication=Active Directory Default',
      }),
    ).toBe(false);
  });

  it('JDBC : SQL Server gardé tel quel, les autres en champs', () => {
    expect(
      parse(
        'jdbc:sqlserver://sql1:1433;databaseName=Ventes;user=app;password=x;encrypt=true',
        'postgres',
      ),
    ).toMatchObject({
      provider: 'sql-server',
      fields: { host: 'sql1', port: 1433, database: 'Ventes', username: 'app' },
      password: 'x',
      raw: 'jdbc:sqlserver://sql1:1433;databaseName=Ventes;user=app;encrypt=true',
    });
    expect(parse('jdbc:postgresql://pg:5432/shop?user=app&password=x', 'sqlite')).toMatchObject({
      provider: 'postgres',
      fields: { host: 'pg', database: 'shop', username: 'app' },
      password: 'x',
      raw: null,
    });
    expect(parse('jdbc:oracle:thin:rh/secret@//ora:1521/RHPROD', 'sqlite')).toMatchObject({
      provider: 'oracle',
      fields: { host: 'ora', port: 1521, database: 'RHPROD', username: 'rh' },
      password: 'secret',
    });
  });

  it('Oracle : compte@cible, descripteur, alias TNS, ODP.NET', () => {
    expect(parse('RH_APP/s3cret@//ora-prod:1521/RHPROD', 'oracle')).toEqual({
      provider: 'oracle',
      format: 'oracle',
      fields: { host: 'ora-prod', port: 1521, database: 'RHPROD', username: 'RH_APP' },
      password: 's3cret',
      raw: '//ora-prod:1521/RHPROD',
    });
    const descriptor =
      '(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=ora1)(PORT=1530))(CONNECT_DATA=(SERVICE_NAME=DWH)))';
    expect(parse(descriptor, 'postgres')).toMatchObject({
      provider: 'oracle',
      fields: { host: 'ora1', port: 1530, database: 'DWH' },
      raw: descriptor,
    });
    expect(parse('DWH', 'oracle')).toMatchObject({
      fields: { host: '', database: 'DWH' },
      raw: 'DWH',
    });
    expect(parse(`Data Source=${descriptor};User Id=dwh;Password=x`, 'oracle')).toMatchObject({
      provider: 'oracle',
      fields: { host: 'ora1', username: 'dwh' },
      password: 'x',
      raw: descriptor,
    });
  });

  it('Oracle : SID (hôte:port:SID de JDBC, descripteur SID=)', () => {
    // Syntaxe JDBC, inconnue du client Oracle : gardée sous forme de descripteur.
    expect(parse('compta/x@ora-compta:1522:COMPTA', 'oracle')).toEqual({
      provider: 'oracle',
      format: 'oracle',
      fields: { host: 'ora-compta', port: 1522, database: 'COMPTA', sid: true, username: 'compta' },
      password: 'x',
      raw: '(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=ora-compta)(PORT=1522))(CONNECT_DATA=(SID=COMPTA)))',
    });
    const descriptor = '(DESCRIPTION=(ADDRESS=(HOST=h)(PORT=1521))(CONNECT_DATA=(SID=RH)))';
    expect(parse(descriptor, 'oracle')).toMatchObject({
      fields: { host: 'h', database: 'RH', sid: true },
      raw: descriptor,
    });
    expect(parse('jdbc:oracle:thin:@db:1521:ORCL', 'oracle')?.fields).toMatchObject({
      database: 'ORCL',
      sid: true,
    });
    expect(parse('//ora:1521/ORCL', 'oracle')?.fields.sid).toBeUndefined();
    expect(sidDescriptor(' h ', null, 'ORCL')).toBe(
      '(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=h)(PORT=1521))(CONNECT_DATA=(SID=ORCL)))',
    );
  });

  it('Oracle : rôle (as sysdba, DBA Privilege) et authentification du système', () => {
    expect(parse('sys/s3cret@//ora:1521/ORCL as sysdba', 'postgres')).toMatchObject({
      provider: 'oracle',
      fields: { host: 'ora', port: 1521, database: 'ORCL', username: 'sys', privilege: 'sysdba' },
      password: 's3cret',
      raw: '//ora:1521/ORCL',
    });
    expect(
      parse('Data Source=ORCL;User Id=/;DBA Privilege=SYSOPER', 'oracle')?.fields,
    ).toMatchObject({ username: '', integrated: true, privilege: 'sysoper' });
    expect(splitOracleAccount('SYS AS SYSDBA')).toEqual({ username: 'SYS', privilege: 'sysdba' });
    expect(splitOracleAccount('rh')).toEqual({ username: 'rh', privilege: null });
    expect(splitOracleAccount('x as y')).toEqual({ username: 'x as y', privilege: null });
  });

  it('libpq, Npgsql, MySQL, fichiers', () => {
    expect(parse("host=pg1 port=5433 dbname=paie user=rh password='x y'", 'mysql')).toEqual({
      provider: 'postgres',
      format: 'libpq',
      fields: { host: 'pg1', port: 5433, database: 'paie', username: 'rh' },
      password: 'x y',
      raw: 'host=pg1 port=5433 dbname=paie user=rh',
    });
    expect(
      parse('Host=pg1;Port=5432;Database=shop;Username=app;Password=x', 'sqlite'),
    ).toMatchObject({
      provider: 'postgres',
      fields: { host: 'pg1', port: 5432, database: 'shop', username: 'app' },
      raw: null,
    });
    expect(parse('Server=my1;Port=3307;Database=shop;Uid=app;Pwd=x', 'sqlite')).toMatchObject({
      provider: 'mysql',
      fields: { host: 'my1', port: 3307, username: 'app' },
      password: 'x',
    });
    expect(parse('C:\\data\\ventes.duckdb', 'postgres')).toMatchObject({
      provider: 'duckdb',
      fields: { file: 'C:\\data\\ventes.duckdb' },
    });
    expect(parse('Data Source=/home/moi/notes.db', 'postgres')).toMatchObject({
      provider: 'sqlite',
      fields: { file: '/home/moi/notes.db' },
    });
    // Microsoft.Data.Sqlite : la clé d'un fichier chiffré.
    expect(parse('Data Source=/home/moi/coffre.db;Password="a;b"', 'postgres')).toEqual({
      provider: 'sqlite',
      format: 'ado',
      fields: { file: '/home/moi/coffre.db', encrypted: true },
      password: 'a;b',
      raw: null,
    });
    expect(parse('bonjour', 'postgres')).toBeNull();
  });
});
