import { describe, expect, it } from 'vitest';
import {
  nearestColor,
  oracleDescriptor,
  parseJdbcUrl,
  parseJsonc,
  resolveTns,
  sqlServerAddress,
  tnsEntries,
} from './common';
import { detectTool, duplicates, readConnections, type ImportFile } from './index';
import * as samples from './samples';

const file = (
  name: string,
  text: string,
  companions: ImportFile['companions'] = [],
): ImportFile => ({
  path: `/x/${name}`,
  name,
  text,
  companions,
});

const summary = (c: {
  config: {
    name: string;
    provider: string;
    host: string;
    port: number | null;
    database: string;
    username: string;
    file: string;
    integrated: boolean;
    ssl: string;
    color: string | null;
    folder: string | null;
    sid?: boolean;
  };
  notes: string[];
  unsupported?: string;
  password?: string;
}) =>
  c.unsupported
    ? { name: c.config.name, unsupported: c.unsupported }
    : {
        name: c.config.name,
        // Oracle par SID : « hôte:port:SID », comme l'écrit JDBC.
        target: `${c.config.provider} ${c.config.host}:${c.config.port ?? ''}${c.config.sid ? ':' : '/'}${c.config.database}${c.config.file}`,
        user: c.config.integrated ? '(windows)' : c.config.username,
        folder: c.config.folder,
        color: c.config.color,
        ssl: c.config.ssl,
        notes: c.notes,
        ...(c.password ? { password: c.password } : {}),
      };

describe('URL JDBC et adresses', () => {
  it('Oracle : service, SID, descripteur, alias TNS', () => {
    expect(parseJdbcUrl('jdbc:oracle:thin:@//db:1521/ORCLPDB')).toMatchObject({
      provider: 'oracle',
      host: 'db',
      port: 1521,
      database: 'ORCLPDB',
      notes: [],
    });
    expect(parseJdbcUrl('jdbc:oracle:thin:@db:1521:ORCL')).toMatchObject({
      database: 'ORCL',
      sid: true,
      notes: [],
    });
    expect(parseJdbcUrl('jdbc:oracle:thin:@//db:1521/ORCLPDB')?.sid).toBe(false);
    expect(
      parseJdbcUrl(
        'jdbc:oracle:thin:@(DESCRIPTION=(ADDRESS=(HOST=h)(PORT=1521))(CONNECT_DATA=(SID=COMPTA)))',
      ),
    ).toMatchObject({ host: 'h', database: 'COMPTA', sid: true, notes: [] });
    expect(
      parseJdbcUrl(
        'jdbc:oracle:thin:@(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=h)(PORT=1525))(CONNECT_DATA=(SERVICE_NAME=S)))',
      ),
    ).toMatchObject({ host: 'h', port: 1525, database: 'S' });
    expect(parseJdbcUrl('jdbc:oracle:thin:@DWH')).toMatchObject({
      host: '',
      database: 'DWH',
      notes: ['tns'],
    });
  });

  it('SQL Server, jTDS, PostgreSQL, MySQL, SQLite', () => {
    expect(
      parseJdbcUrl(
        'jdbc:sqlserver://srv\\INST:1450;databaseName=App;encrypt=true;trustServerCertificate=true',
      ),
    ).toMatchObject({
      provider: 'sql-server',
      host: 'srv\\INST',
      port: 1450,
      database: 'App',
      ssl: 'require',
    });
    expect(
      parseJdbcUrl('jdbc:sqlserver://srv;instanceName=X;integratedSecurity=true'),
    ).toMatchObject({
      host: 'srv\\X',
      integrated: true,
    });
    expect(parseJdbcUrl('jdbc:jtds:sqlserver://srv:1433/Base')).toMatchObject({
      host: 'srv',
      database: 'Base',
    });
    expect(parseJdbcUrl('jdbc:postgresql://pg:5433/app?sslmode=verify-full&user=u')).toMatchObject({
      provider: 'postgres',
      port: 5433,
      database: 'app',
      ssl: 'verify-full',
      username: 'u',
    });
    expect(parseJdbcUrl('jdbc:mysql://my/db')).toMatchObject({
      provider: 'mysql',
      host: 'my',
      port: null,
    });
    expect(parseJdbcUrl('jdbc:sqlite:C:/data/a.db')).toMatchObject({
      provider: 'sqlite',
      file: 'C:/data/a.db',
    });
    expect(parseJdbcUrl('jdbc:db2://h:50000/x')).toMatchObject({ provider: null });
    expect(parseJdbcUrl('pas une url')).toBeNull();
    expect(sqlServerAddress('tcp:srv,1444')).toEqual({ host: 'srv', port: 1444 });
    expect(sqlServerAddress('(local)\\SQLEXPRESS')).toEqual({
      host: 'localhost\\SQLEXPRESS',
      port: null,
    });
  });

  it('JSON avec commentaires, couleurs', () => {
    expect(parseJsonc('{ // c\n "a": "//x", /* b */ "b": [1,], }')).toEqual({ a: '//x', b: [1] });
    expect(nearestColor(204, 0, 0)).toBe('red');
    expect(nearestColor(40, 160, 60)).toBe('green');
    expect(nearestColor(0, 0, 0)).toBeNull();
  });
});

describe('connexions des autres outils', () => {
  it('reconnaît les formats', () => {
    expect(detectTool('connections.json', samples.SQL_DEVELOPER_JSON)).toBe('sql-developer');
    expect(detectTool('connections.xml', samples.SQL_DEVELOPER_XML)).toBe('sql-developer');
    expect(detectTool('data-sources.json', samples.DBEAVER_JSON)).toBe('dbeaver');
    expect(detectTool('dataSources.xml', samples.DATAGRIP_XML)).toBe('datagrip');
    expect(detectTool('RegSrvr.xml', samples.SSMS_XML)).toBe('ssms');
    expect(detectTool('settings.json', samples.AZURE_DATA_STUDIO_JSON)).toBe('azure-data-studio');
    expect(detectTool('servers.json', samples.PGADMIN_JSON)).toBe('pgadmin');
    expect(detectTool('connections.xml', samples.MYSQL_WORKBENCH_XML)).toBe('mysql-workbench');
    expect(detectTool('Connections.xml', samples.TOAD_XML)).toBe('toad');
    expect(
      detectTool(
        'connexions.backup',
        '{"connections":[{"name":"RH","type":"jdbc","info":{"hostname":"ora","user":"rh"}}]}',
      ),
    ).toBe('sql-developer');
    expect(detectTool('notes.txt', 'bonjour')).toBeNull();
  });

  it('SQL Developer', async () => {
    const { connections } = await readConnections(
      file('connections.json', samples.SQL_DEVELOPER_JSON),
    );
    expect(connections.map(summary)).toEqual([
      {
        name: 'RH — production',
        target: 'oracle ora-prod.exemple.local:1521/RHPROD',
        user: 'RH_APP',
        folder: null,
        color: 'red',
        ssl: 'prefer',
        notes: [],
      },
      {
        name: 'Compta (SID)',
        target: 'oracle ora-compta:1522:COMPTA',
        user: 'COMPTA',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: [],
      },
      {
        name: 'Entrepôt (TNS)',
        target: 'oracle :/DWH',
        user: 'DWH_READ',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: ['tns'],
      },
      {
        name: 'Boutique MySQL',
        target: 'mysql mysql.exemple.local:3307/boutique',
        user: 'app',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: [],
      },
    ]);
    const old = await readConnections(file('connections.xml', samples.SQL_DEVELOPER_XML));
    expect(old.connections.map(summary)).toEqual([
      {
        name: 'HR local',
        target: 'oracle localhost:1521/XEPDB1',
        user: 'hr',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: [],
      },
    ]);
  });

  it('DataGrip : SQL Server sans URL, URL locale, serverName, IPv6', async () => {
    const xml = `<project><component name="DataSourceManagerImpl">
      <data-source name="Ventes@SQLPROD01" uuid="s1"><driver-ref>sqlserver.ms</driver-ref></data-source>
      <data-source name="Recette" uuid="s2"><driver-ref>sqlserver.jb</driver-ref></data-source>
      <data-source name="Local" uuid="s3"><driver-ref>sqlserver.ms</driver-ref></data-source>
      <data-source name="Propriétés" uuid="s4"><driver-ref>sqlserver.ms</driver-ref>
        <jdbc-url>jdbc:sqlserver://;serverName=sql-recette;portNumber=1450;databaseName=Ventes</jdbc-url></data-source>
      <data-source name="IPv6" uuid="s5"><driver-ref>sqlserver.ms</driver-ref>
        <jdbc-url>jdbc:sqlserver://[::1]:1433;database=app</jdbc-url></data-source>
    </component></project>`;
    const local = `<project><component name="dataSourceStorageLocal">
      <data-source name="Local" uuid="s3"><user-name>sa</user-name>
        <jdbc-url>jdbc:sqlserver://localhost\\SQLEXPRESS;databaseName=Stock</jdbc-url></data-source>
    </component></project>`;
    const { connections } = await readConnections(
      file('dataSources.xml', xml, [{ name: 'dataSources.local.xml', text: local }]),
    );
    expect(connections.map(summary)).toMatchObject([
      { name: 'Ventes@SQLPROD01', target: 'sql-server SQLPROD01:/Ventes', notes: ['guessed'] },
      { name: 'Recette', target: 'sql-server :/', notes: ['no-host'] },
      { name: 'Local', target: 'sql-server localhost\\SQLEXPRESS:/Stock', user: 'sa', notes: [] },
      { name: 'Propriétés', target: 'sql-server sql-recette:1450/Ventes', notes: [] },
      { name: 'IPv6', target: 'sql-server [::1]:1433/app', notes: [] },
    ]);
    expect(connections.some((c) => c.unsupported)).toBe(false);
  });

  it('SQL Server : chaîne de connexion gardée telle quelle (sans mot de passe)', async () => {
    const xml = `<project><component name="DataSourceManagerImpl">
      <data-source name="JDBC" uuid="c1"><driver-ref>sqlserver.ms</driver-ref>
        <jdbc-url>jdbc:sqlserver://sql01\\VENTES;databaseName=Ventes;encrypt=true;trustServerCertificate=true;password=s3cret</jdbc-url></data-source>
      <data-source name="Coupée" uuid="c2"><driver-ref>sqlserver.ms</driver-ref>
        <jdbc-url>jdbc:sqlserver://sql02:1433
          ;databaseName=Stock</jdbc-url></data-source>
      <data-source name="ADO" uuid="c3"><driver-ref>sqlserver.ms</driver-ref>
        <jdbc-url>Server=tcp:sql03,1435;Database=Paie;User Id=paie;Encrypt=True</jdbc-url></data-source>
      <data-source name="Inconnue" uuid="c4"><driver-ref>sqlserver.ms</driver-ref>
        <jdbc-url>sql04 Ventes</jdbc-url></data-source>
    </component></project>`;
    const { connections } = await readConnections(file('dataSources.xml', xml));
    expect(connections.map(summary)).toMatchObject([
      { name: 'JDBC', target: 'sql-server sql01\\VENTES:/Ventes', notes: [] },
      { name: 'Coupée', target: 'sql-server sql02:1433/Stock', notes: [] },
      { name: 'ADO', target: 'sql-server sql03:1435/Paie', user: 'paie', notes: [] },
      { name: 'Inconnue', target: 'sql-server :/', notes: ['string'] },
    ]);
    expect(connections.map((c) => c.config.connectionString)).toEqual([
      'jdbc:sqlserver://sql01\\VENTES;databaseName=Ventes;encrypt=true;trustServerCertificate=true',
      'jdbc:sqlserver://sql02:1433;databaseName=Stock',
      'Server=tcp:sql03,1435;Database=Paie;User Id=paie;Encrypt=True',
      'sql04 Ventes',
    ]);
    expect(connections[0].password).toBe('s3cret');
  });

  it('SQL Developer : SQL Server (jTDS) sans URL, adresse des champs', async () => {
    const json = JSON.stringify({
      connections: [
        {
          name: 'Ventes',
          type: 'jdbc',
          info: {
            RaptorConnectionType: 'SQLServer',
            hostname: 'sql01',
            port: '1433',
            database: 'Ventes',
            user: 'app',
          },
        },
      ],
    });
    const { connections } = await readConnections(file('connections.json', json));
    expect(connections.map(summary)).toMatchObject([
      { name: 'Ventes', target: 'sql-server sql01:1433/Ventes', user: 'app', notes: [] },
    ]);
  });

  it('Oracle : rôle SYSDBA et authentification du système', async () => {
    const grip = await readConnections(
      file(
        'dataSources.xml',
        `<project><component name="DataSourceManagerImpl">
      <data-source name="ORCL" uuid="o1"><driver-ref>oracle</driver-ref>
        <jdbc-url>jdbc:oracle:thin:@//ora:1521/ORCL</jdbc-url></data-source>
    </component></project>`,
        [
          {
            name: 'dataSources.local.xml',
            text: `<project><component><data-source uuid="o1"><user-name>sys as sysdba</user-name></data-source></component></project>`,
          },
        ],
      ),
    );
    expect(grip.connections[0].config).toMatchObject({
      username: 'sys',
      privilege: 'sysdba',
      integrated: false,
    });
    const sqldev = await readConnections(
      file(
        'connections.json',
        JSON.stringify({
          connections: [
            {
              name: 'Admin',
              type: 'jdbc',
              info: {
                hostname: 'ora',
                port: '1521',
                serviceName: 'ORCL',
                user: 'sys',
                role: 'SYSOPER',
              },
            },
            {
              name: 'Système',
              type: 'jdbc',
              info: {
                hostname: 'ora',
                port: '1521',
                serviceName: 'ORCL',
                role: 'SYSDBA',
                OS_AUTHENTICATION: 'true',
              },
            },
          ],
        }),
      ),
    );
    expect(sqldev.connections.map((c) => c.config)).toMatchObject([
      { username: 'sys', privilege: 'sysoper', integrated: false },
      { username: '', privilege: 'sysdba', integrated: true },
    ]);
    expect(sqldev.connections[1].notes).toEqual([]);
    const dbeaver = await readConnections(
      file(
        'data-sources.json',
        JSON.stringify({
          connections: {
            'oracle-1': {
              provider: 'oracle',
              driver: 'oracle_thin',
              name: 'DBA',
              configuration: {
                host: 'ora',
                port: '1521',
                database: 'ORCL',
                user: 'sys',
                url: 'jdbc:oracle:thin:@//ora:1521/ORCL',
                'provider-properties': { '@dbeaver-internal-logon@': 'SYSDBA' },
              },
            },
          },
        }),
      ),
    );
    expect(dbeaver.connections[0].config).toMatchObject({ username: 'sys', privilege: 'sysdba' });
  });

  it('archive chiffrée de SQLcl (.backup) : clé demandée, puis connexions', async () => {
    // Texte rendu par le moteur (src-tauri/src/sqlcl_archive.rs) : verrouillée, puis ouverte.
    const locked = await readConnections(
      file('connections.backup', '{"archive":"sqlcl","connections":[]}', [
        { name: 'sqldeveloper-passwords.json', text: '{}' },
        { name: 'sqldeveloper-locked', text: '1' },
        { name: 'sqlcl-archive', text: '1' },
      ]),
    );
    expect(locked).toMatchObject({
      tool: 'sql-developer',
      connections: [],
      locked: 1,
      archive: true,
    });
    const text = JSON.stringify({
      archive: 'sqlcl',
      connections: [
        {
          name: 'Admin SYSDBA',
          type: 'jdbc',
          info: {
            ConnName: 'Admin SYSDBA',
            RaptorConnectionType: 'Oracle',
            user: 'sys',
            role: 'SYSDBA',
            folder: 'Production',
            OracleConnectionType: 'BASIC',
            hostname: 'ora-admin.exemple.local',
            port: '1522',
            serviceName: 'ORCL',
          },
        },
        {
          name: 'Entrepôt TNS',
          type: 'jdbc',
          info: {
            ConnName: 'Entrepôt TNS',
            RaptorConnectionType: 'Oracle',
            user: 'dwh_lecture',
            OracleConnectionType: 'TNS',
            TnsEntry: 'DWH',
          },
        },
        {
          name: 'EZ',
          type: 'jdbc',
          info: {
            ConnName: 'EZ',
            RaptorConnectionType: 'Oracle',
            user: 'ez',
            OracleConnectionType: 'ADVANCED',
            customUrl: 'jdbc:oracle:thin:@//ora-ez.exemple.local:1525/SRV',
          },
        },
      ],
    });
    const open = await readConnections(
      file('connections.backup', text, [
        { name: 'sqldeveloper-passwords.json', text: '{"Admin SYSDBA":"Adm1n!"}' },
        { name: 'sqldeveloper-locked', text: '0' },
        { name: 'sqlcl-archive', text: '1' },
        { name: 'tnsnames.ora', text: samples.TNSNAMES_ORA },
      ]),
    );
    expect(open.locked).toBe(0);
    expect(open.connections.map((c) => ({ ...summary(c), password: c.password }))).toMatchObject([
      {
        name: 'Admin SYSDBA',
        target: 'oracle ora-admin.exemple.local:1522/ORCL',
        user: 'sys',
        folder: 'Production',
        password: 'Adm1n!',
      },
      { name: 'Entrepôt TNS', user: 'dwh_lecture', password: undefined },
      { name: 'EZ', target: 'oracle ora-ez.exemple.local:1525/SRV', user: 'ez' },
    ]);
    expect(open.connections[0].config.privilege).toBe('sysdba');
    // Alias résolu par le tnsnames.ora du poste.
    expect(open.connections[1].config.host).not.toBe('');
  });

  it('tnsnames.ora : alias, domaine, plusieurs adresses', () => {
    const entries = tnsEntries(samples.TNSNAMES_ORA);
    expect(Array.from(entries.keys())).toEqual(['DWH.EXEMPLE.LOCAL', 'PAIE', 'PAIE_RAC']);
    expect(oracleDescriptor(resolveTns(entries, 'dwh')!)).toEqual({
      host: 'dwh-db.exemple.local',
      port: 1530,
      database: 'dwh.exemple.local',
      sid: false,
      notes: [],
    });
    expect(oracleDescriptor(resolveTns(entries, 'PAIE_RAC.world')!)).toEqual({
      host: 'paie-1',
      port: 1521,
      database: 'PAIE',
      sid: false,
      notes: ['failover'],
    });
    expect(resolveTns(entries, 'INCONNU')).toBeUndefined();
  });

  it('SQL Developer : alias TNS résolus, mots de passe et clé d’export', async () => {
    const read = await readConnections(
      file('connections.json', samples.SQL_DEVELOPER_JSON, [
        { name: 'tnsnames.ora', text: samples.TNSNAMES_ORA },
        {
          name: 'sqldeveloper-passwords.json',
          text: JSON.stringify({ 'RH — production': 's3cret' }),
        },
        { name: 'sqldeveloper-locked', text: '1' },
      ]),
    );
    expect(read.locked).toBe(1);
    expect(read.connections.map(summary).slice(0, 3)).toMatchObject([
      { name: 'RH — production', password: 's3cret' },
      { name: 'Compta (SID)', target: 'oracle ora-compta:1522:COMPTA', notes: [] },
      {
        name: 'Entrepôt (TNS)',
        target: 'oracle dwh-db.exemple.local:1530/dwh.exemple.local',
        notes: [],
      },
    ]);
    expect(read.connections[1].password).toBeUndefined();
  });

  it('DBeaver, identifiants déchiffrés comme DBeaver les chiffre', async () => {
    const key = await crypto.subtle.importKey(
      'raw',
      new Uint8Array('babb4a9f774ab853c96c2d653dfe544a'.match(/../g)!.map((h) => parseInt(h, 16))),
      'AES-CBC',
      false,
      ['encrypt'],
    );
    const iv = crypto.getRandomValues(new Uint8Array(16));
    const cipher = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-CBC', iv },
        key,
        new TextEncoder().encode(JSON.stringify(samples.DBEAVER_CREDENTIALS)),
      ),
    );
    const bytes = [...iv, ...cipher];
    const { connections } = await readConnections(
      file('data-sources.json', samples.DBEAVER_JSON, [{ name: 'credentials-config.json', bytes }]),
    );
    expect(connections.map(summary)).toEqual([
      {
        name: 'Boutique — prod',
        target: 'postgres pg-prod.exemple.local:5432/boutique',
        user: 'lecture',
        folder: 'Production',
        color: 'red',
        ssl: 'prefer',
        notes: [],
        password: 'motdepasse',
      },
      {
        name: 'Ventes — recette',
        target: 'sql-server sql-recette:1433/Ventes',
        user: '(windows)',
        folder: 'Recette',
        color: 'orange',
        ssl: 'prefer',
        notes: ['ssh'],
      },
      {
        name: 'Notes locales',
        target: 'sqlite ://home/moi/notes.db',
        user: '',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: [],
      },
      { name: 'Journaux (MongoDB)', unsupported: 'mongodb mongo' },
    ]);
    // Identifiants illisibles : connexions reprises sans eux.
    const unreadable = await readConnections(
      file('data-sources.json', samples.DBEAVER_JSON, [
        { name: 'credentials-config.json', bytes: [...iv, 1, 2, 3] },
      ]),
    );
    expect(unreadable.connections[0].password).toBeUndefined();
  });

  it('DataGrip, SSMS, Azure Data Studio, pgAdmin, MySQL Workbench', async () => {
    const grip = await readConnections(
      file('dataSources.xml', samples.DATAGRIP_XML, [
        { name: 'dataSources.local.xml', text: samples.DATAGRIP_LOCAL_XML },
      ]),
    );
    expect(grip.connections.map(summary)).toEqual([
      {
        name: 'stock@mariadb',
        target: 'mariadb mariadb.exemple.local:3306/stock',
        user: 'stock',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: [],
      },
      {
        name: 'analyses',
        target: 'duckdb :/C:/data/ventes.duckdb',
        user: '',
        folder: 'Fichiers',
        color: null,
        ssl: 'prefer',
        notes: [],
      },
    ]);
    const ssms = await readConnections(file('RegSrvr.xml', samples.SSMS_XML));
    expect(ssms.connections.map(summary)).toEqual([
      {
        name: 'Ventes — production',
        target: 'sql-server SQLPROD01\\VENTES:/Ventes',
        user: '(windows)',
        folder: 'Production',
        color: null,
        ssl: 'require',
        notes: ['instance'],
      },
      {
        name: 'Développement',
        target: 'sql-server sql-dev:1435/',
        user: 'dev_app',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: [],
      },
    ]);
    const ads = await readConnections(file('settings.json', samples.AZURE_DATA_STUDIO_JSON));
    expect(ads.connections.map(summary)).toEqual([
      {
        name: 'CRM',
        target: 'sql-server crm-sql:1450/CRM',
        user: 'crm_app',
        folder: 'Clients',
        color: null,
        ssl: 'require',
        notes: [],
      },
      {
        name: 'Azure',
        target: 'sql-server monserveur.database.windows.net:/app',
        user: 'moi@exemple.fr',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: ['azure-auth'],
      },
    ]);
    const pg = await readConnections(file('servers.json', samples.PGADMIN_JSON));
    expect(pg.connections.map(summary)).toEqual([
      {
        name: 'Boutique — recette',
        target: 'postgres pg-recette.exemple.local:5433/boutique',
        user: 'datanuki',
        folder: 'Recette',
        color: null,
        ssl: 'require',
        notes: [],
      },
      {
        name: 'Local',
        target: 'postgres localhost:5432/postgres',
        user: 'postgres',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: [],
      },
    ]);
    // Mot de passe chiffré par DPAPI : repris quand le moteur l'a déchiffré (Windows).
    const unlocked = await readConnections(
      file('RegSrvr.xml', samples.SSMS_XML, [
        {
          name: 'ssms-passwords.json',
          text: JSON.stringify({ AQAAANCMnd8BFdERjHoAwE: 'Dev#2026' }),
        },
      ]),
    );
    expect(unlocked.connections.map((c) => c.password)).toEqual([undefined, 'Dev#2026']);
    const workbench = await readConnections(file('connections.xml', samples.MYSQL_WORKBENCH_XML));
    expect(workbench.connections.map(summary)).toEqual([
      {
        name: 'Boutique en ligne',
        target: 'mysql mysql.exemple.local:3306/boutique',
        user: 'app',
        folder: 'Production',
        color: null,
        ssl: 'prefer',
        notes: [],
      },
      {
        name: 'Via SSH',
        target: 'mysql 127.0.0.1:3306/',
        user: 'root',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: ['ssh'],
      },
    ]);
    // Coffre de Workbench déchiffré (Windows) : « Mysql@hôte:port », compte ; tunnel SSH :
    // l'hôte SSH suit.
    const vault = await readConnections(
      file('connections.xml', samples.MYSQL_WORKBENCH_XML, [
        {
          name: 'workbench-passwords.json',
          text: JSON.stringify({
            'Mysql@mysql.exemple.local:3306\u0002app': 'B0utique',
            'Mysql@127.0.0.1:3306@bastion.exemple.local:22\u0002root': 'R00t',
          }),
        },
      ]),
    );
    expect(vault.connections.map((c) => c.password)).toEqual(['B0utique', 'R00t']);
    // .pgpass du poste : mots de passe PostgreSQL manquants.
    const withPgpass = await readConnections(
      file('servers.json', samples.PGADMIN_JSON, [
        { name: 'pgpass', text: '*:*:*:postgres:Pgp4ss\n' },
      ]),
    );
    expect(withPgpass.connections.some((c) => c.password === 'Pgp4ss')).toBe(true);
  });

  it('repère les connexions déjà présentes', async () => {
    const { connections } = await readConnections(file('servers.json', samples.PGADMIN_JSON));
    const existing = { ...connections[1].config, id: 'x', name: 'Autre nom', host: 'LOCALHOST' };
    expect([...duplicates(connections, [existing])]).toEqual([connections[1].key]);
  });
});

describe('Toad for Oracle', () => {
  it('lit les connexions directes et par alias TNS, rôle et couleur compris', async () => {
    const read = await readConnections(
      file('Connections.xml', samples.TOAD_XML, [
        { name: 'tnsnames.ora', text: samples.TNSNAMES_ORA },
      ]),
    );
    expect(read.tool).toBe('toad');
    expect(read.connections.map(summary)).toEqual([
      {
        name: 'DWH_READ@DWH.EXEMPLE.LOCAL',
        target: 'oracle dwh-db.exemple.local:1530/dwh.exemple.local',
        user: 'DWH_READ',
        folder: null,
        color: 'red',
        ssl: 'prefer',
        notes: [],
      },
      {
        name: 'sys@oracledb1:1522/ventes',
        target: 'oracle oracledb1:1522/ventes',
        user: 'sys',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: [],
      },
      {
        name: 'scott@db2:1521:orcl1',
        target: 'oracle db2:1521:orcl1',
        user: 'scott',
        folder: null,
        color: 'green',
        ssl: 'prefer',
        notes: [],
      },
      {
        name: 'COMPTA@compta-db:1530/compta.exemple.local',
        target: 'oracle compta-db:1530/compta.exemple.local',
        user: 'COMPTA',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: [],
      },
      {
        name: '/@INCONNU',
        target: 'oracle :/INCONNU',
        user: '(windows)',
        folder: null,
        color: null,
        ssl: 'prefer',
        notes: ['tns'],
      },
    ]);
    // Rôle : SYSDBA repris ; alias résolu, gardé pour le choix « Garder les alias TNS ».
    expect(read.connections[1].config.privilege).toBe('sysdba');
    expect(read.connections[0].tns?.alias).toBe('DWH.EXEMPLE.LOCAL');
    // Mots de passe chiffrés par Toad pour le profil Windows : jamais repris.
    expect(read.connections.every((c) => !c.password)).toBe(true);
  });
});
