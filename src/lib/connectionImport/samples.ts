// Fichiers de connexions d'exemple (fictifs), au format de chaque outil : tests de l'import
// et sources « trouvées » par le moteur de démonstration.

/** SQL Developer (connections.json) : service, SID, TNS, MySQL par URL JDBC. */
export const SQL_DEVELOPER_JSON = JSON.stringify({
  connections: [
    {
      name: 'RH — production',
      type: 'jdbc',
      info: {
        role: '',
        SavePassword: 'true',
        OracleConnectionType: 'BASIC',
        RaptorConnectionType: 'Oracle',
        serviceName: 'RHPROD',
        'Connection-Color-For-Editors': '-3407872',
        hostname: 'ora-prod.exemple.local',
        driver: 'oracle.jdbc.OracleDriver',
        port: '1521',
        subtype: 'oraJDBC',
        OS_AUTHENTICATION: 'false',
        ConnName: 'RH — production',
        KERBEROS_AUTHENTICATION: 'false',
        user: 'RH_APP',
        sid: '',
        customUrl: 'jdbc:oracle:thin:@//ora-prod.exemple.local:1521/RHPROD',
      },
    },
    {
      name: 'Compta (SID)',
      type: 'jdbc',
      info: {
        OracleConnectionType: 'BASIC',
        RaptorConnectionType: 'Oracle',
        hostname: 'ora-compta',
        port: '1522',
        sid: 'COMPTA',
        serviceName: '',
        user: 'COMPTA',
        ConnName: 'Compta (SID)',
      },
    },
    {
      name: 'Entrepôt (TNS)',
      type: 'jdbc',
      info: {
        OracleConnectionType: 'TNS',
        RaptorConnectionType: 'Oracle',
        TnsEntry: 'DWH',
        user: 'DWH_READ',
        ConnName: 'Entrepôt (TNS)',
      },
    },
    {
      name: 'Boutique MySQL',
      type: 'jdbc',
      info: {
        RaptorConnectionType: 'MySQL',
        customUrl: 'jdbc:mysql://mysql.exemple.local:3307/boutique',
        user: 'app',
        ConnName: 'Boutique MySQL',
      },
    },
  ],
});

/** tnsnames.ora du poste : l'alias de l'entrepôt (avec domaine), une base en RAC. */
export const TNSNAMES_ORA = `# tnsnames.ora (exemple)
IFILE = C:\\oracle\\network\\admin\\commun.ora

DWH.EXEMPLE.LOCAL =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = dwh-db.exemple.local)(PORT = 1530))
    (CONNECT_DATA = (SERVER = DEDICATED) (SERVICE_NAME = dwh.exemple.local))
  )

PAIE, PAIE_RAC =
  (DESCRIPTION =
    (ADDRESS_LIST =
      (ADDRESS = (PROTOCOL = TCP)(HOST = paie-1)(PORT = 1521))
      (ADDRESS = (PROTOCOL = TCP)(HOST = paie-2)(PORT = 1521)))
    (CONNECT_DATA = (SERVICE_NAME = PAIE)))
`;

/** SQL Developer, ancien format (connections.xml). */
export const SQL_DEVELOPER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<References xmlns="http://xmlns.oracle.com/adf/jndi">
  <Reference name="HR local" className="oracle.jdeveloper.db.adapter.DatabaseProvider" xmlns="">
    <Factory className="oracle.jdeveloper.db.adapter.DatabaseProviderFactory"/>
    <RefAddresses>
      <StringRefAddr addrType="user"><Contents>hr</Contents></StringRefAddr>
      <StringRefAddr addrType="hostname"><Contents>localhost</Contents></StringRefAddr>
      <StringRefAddr addrType="port"><Contents>1521</Contents></StringRefAddr>
      <StringRefAddr addrType="serviceName"><Contents>XEPDB1</Contents></StringRefAddr>
      <StringRefAddr addrType="OracleConnectionType"><Contents>BASIC</Contents></StringRefAddr>
      <StringRefAddr addrType="RaptorConnectionType"><Contents>Oracle</Contents></StringRefAddr>
    </RefAddresses>
  </Reference>
</References>`;

/** DBeaver (data-sources.json) : dossiers, types de connexion, tunnel SSH. */
export const DBEAVER_JSON = JSON.stringify({
  folders: { Production: {}, Recette: {} },
  connections: {
    'postgres-jdbc-1': {
      provider: 'postgresql',
      driver: 'postgres-jdbc',
      name: 'Boutique — prod',
      'save-password': true,
      folder: 'Production',
      configuration: {
        host: 'pg-prod.exemple.local',
        port: '5432',
        database: 'boutique',
        url: 'jdbc:postgresql://pg-prod.exemple.local:5432/boutique',
        type: 'prod',
        'auth-model': 'native',
      },
    },
    'mssql-1': {
      provider: 'sqlserver',
      driver: 'microsoft',
      name: 'Ventes — recette',
      folder: 'Recette',
      configuration: {
        host: 'sql-recette',
        port: '1433',
        database: 'Ventes',
        url: 'jdbc:sqlserver://sql-recette:1433;databaseName=Ventes;integratedSecurity=true',
        type: 'test',
        handlers: { ssh_tunnel: { enabled: true } },
      },
    },
    'sqlite-1': {
      provider: 'generic',
      driver: 'sqlite_jdbc',
      name: 'Notes locales',
      configuration: { database: '/home/moi/notes.db', url: 'jdbc:sqlite:/home/moi/notes.db' },
    },
    'mongo-1': {
      provider: 'mongodb',
      driver: 'mongo',
      name: 'Journaux (MongoDB)',
      configuration: { host: 'mongo', port: '27017', url: '' },
    },
  },
});

/**
 * Identifiants DBeaver tels que le moteur les rend (`dbeaver-credentials.json`) : compte, et
 * jeton du mot de passe déchiffré, gardé par le moteur.
 */
export const DBEAVER_CREDENTIALS = {
  'postgres-jdbc-1': { user: 'lecture', secret: 'import-secret:dbeaver-1' },
};

/** DataGrip (dataSources.xml et dataSources.local.xml). */
export const DATAGRIP_XML = `<?xml version="1.0" encoding="UTF-8"?>
<project version="4">
  <component name="DataSourceManagerImpl" format="xml" multifile-model="true">
    <data-source source="LOCAL" name="stock@mariadb" uuid="a1">
      <driver-ref>mariadb</driver-ref>
      <jdbc-driver>org.mariadb.jdbc.Driver</jdbc-driver>
      <jdbc-url>jdbc:mariadb://mariadb.exemple.local:3306/stock</jdbc-url>
    </data-source>
    <data-source source="LOCAL" name="analyses" uuid="a2" group="Fichiers">
      <driver-ref>duckdb</driver-ref>
      <jdbc-url>jdbc:duckdb:C:/data/ventes.duckdb</jdbc-url>
    </data-source>
  </component>
</project>`;

export const DATAGRIP_LOCAL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<project version="4">
  <component name="dataSourceStorageLocal">
    <data-source name="stock@mariadb" uuid="a1"><user-name>stock</user-name></data-source>
  </component>
</project>`;

/** SSMS (RegSrvr.xml) : un serveur en authentification Windows dans un groupe, un compte SQL. */
export const SSMS_XML = `<?xml version="1.0"?>
<model xmlns="http://schemas.serviceml.org/smlif/2007/02">
  <definitions>
    <document>
      <docinfo>
        <aliases>
          <alias>/system/schema/RegisteredServers/RegisteredServersStore/ServerGroup/DatabaseEngineServerGroup/ServerGroup/Production/RegisteredServer/SQLPROD01</alias>
        </aliases>
      </docinfo>
      <data>
        <RegisteredServers:RegisteredServer xmlns:RegisteredServers="http://schemas.microsoft.com/sqlserver/RegisteredServers/2007/08">
          <RegisteredServers:Name type="string">Ventes — production</RegisteredServers:Name>
          <RegisteredServers:ServerName type="string">SQLPROD01\\VENTES</RegisteredServers:ServerName>
          <RegisteredServers:ConnectionStringWithEncryptedPassword type="string">server=SQLPROD01\\VENTES;initial catalog=Ventes;integrated security=true;encrypt=True;trustservercertificate=True</RegisteredServers:ConnectionStringWithEncryptedPassword>
          <RegisteredServers:ServerType type="ServerType">DatabaseEngine</RegisteredServers:ServerType>
        </RegisteredServers:RegisteredServer>
      </data>
    </document>
    <document>
      <docinfo>
        <aliases>
          <alias>/system/schema/RegisteredServers/RegisteredServersStore/ServerGroup/DatabaseEngineServerGroup/RegisteredServer/dev</alias>
        </aliases>
      </docinfo>
      <data>
        <RegisteredServers:RegisteredServer xmlns:RegisteredServers="http://schemas.microsoft.com/sqlserver/RegisteredServers/2007/08">
          <RegisteredServers:Name type="string">Développement</RegisteredServers:Name>
          <RegisteredServers:ServerName type="string">tcp:sql-dev,1435</RegisteredServers:ServerName>
          <RegisteredServers:ConnectionStringWithEncryptedPassword type="string">server=tcp:sql-dev,1435;user id=dev_app;password="AQAAANCMnd8BFdERjHoAwE";pooling=false</RegisteredServers:ConnectionStringWithEncryptedPassword>
          <RegisteredServers:ServerType type="ServerType">DatabaseEngine</RegisteredServers:ServerType>
        </RegisteredServers:RegisteredServer>
      </data>
    </document>
  </definitions>
</model>`;

/** Azure Data Studio (settings.json, avec commentaires) : groupes, MSSQL et PostgreSQL. */
export const AZURE_DATA_STUDIO_JSON = `{
  // Réglages d'Azure Data Studio
  "workbench.colorTheme": "Default Dark Azure Data Studio",
  "datasource.connectionGroups": [
    { "name": "ROOT", "id": "root" },
    { "name": "Clients", "id": "g1", "parentId": "root" },
  ],
  "datasource.connections": [
    {
      "options": {
        "connectionName": "CRM",
        "server": "crm-sql,1450",
        "database": "CRM",
        "authenticationType": "SqlLogin",
        "user": "crm_app",
        "encrypt": "Mandatory",
        "trustServerCertificate": true
      },
      "groupId": "g1",
      "providerName": "MSSQL",
      "savePassword": true,
      "id": "c1"
    },
    {
      "options": {
        "connectionName": "Azure",
        "server": "monserveur.database.windows.net",
        "database": "app",
        "authenticationType": "AzureMFA",
        "user": "moi@exemple.fr"
      },
      "groupId": "root",
      "providerName": "MSSQL",
      "id": "c2"
    }
  ]
}`;

/** pgAdmin 4 (servers.json). */
export const PGADMIN_JSON = JSON.stringify({
  Servers: {
    '1': {
      Name: 'Boutique — recette',
      Group: 'Recette',
      Host: 'pg-recette.exemple.local',
      Port: 5433,
      MaintenanceDB: 'boutique',
      Username: 'datanuki',
      SSLMode: 'require',
    },
    '2': {
      Name: 'Local',
      Group: 'Servers',
      Host: 'localhost',
      Port: 5432,
      MaintenanceDB: 'postgres',
      Username: 'postgres',
    },
  },
});

/** MySQL Workbench (connections.xml) : « Groupe/Nom », tunnel SSH. */
export const MYSQL_WORKBENCH_XML = `<?xml version="1.0"?>
<data grt_format="2.0">
  <value _ptr_="0x1" type="list" content-type="object" content-struct-name="db.mgmt.Connection">
    <value type="object" struct-name="db.mgmt.Connection" id="w1">
      <link type="object" struct-name="db.mgmt.Driver" key="driver">com.mysql.rdbms.mysql.driver.native</link>
      <value _ptr_="0x2" type="dict" key="parameterValues">
        <value type="string" key="hostName">mysql.exemple.local</value>
        <value type="int" key="port">3306</value>
        <value type="string" key="schema">boutique</value>
        <value type="string" key="userName">app</value>
        <value type="int" key="useSSL">1</value>
      </value>
      <value type="string" key="name">Production/Boutique en ligne</value>
    </value>
    <value type="object" struct-name="db.mgmt.Connection" id="w2">
      <link type="object" struct-name="db.mgmt.Driver" key="driver">com.mysql.rdbms.mysql.driver.native_sshtunnel</link>
      <value _ptr_="0x3" type="dict" key="parameterValues">
        <value type="string" key="hostName">127.0.0.1</value>
        <value type="int" key="port">3306</value>
        <value type="string" key="userName">root</value>
      </value>
      <value type="string" key="name">Via SSH</value>
    </value>
  </value>
</data>`;

/**
 * Toad for Oracle (12 et suivants), `User Files\Connections.xml` : fichier fictif, écrit
 * d'après les extraits publiés sur les forums de Quest (aucun vrai fichier dans le dépôt).
 */
export const TOAD_XML = `<?xml version="1.0" encoding="utf-8"?>
<Connections>
  <Connection type="Oracle">
    <User><![CDATA[DWH_READ]]></User>
    <Server>DWH.EXEMPLE.LOCAL</Server>
    <AutoConnect>False</AutoConnect>
    <SavePassword>True</SavePassword>
    <Password>QUJDREVGR0hJSktMTU5PUA==</Password>
    <ConnectAs>Normal</ConnectAs>
    <ConnectionType>Client</ConnectionType>
    <Color>255</Color>
  </Connection>
  <Connection type="Oracle">
    <User><![CDATA[sys]]></User>
    <Server>oracledb1:1522/ventes</Server>
    <Host>oracledb1</Host>
    <Sid>ventes</Sid>
    <Port>1522</Port>
    <ConnectAs>SYSDBA</ConnectAs>
    <ConnectionType ServiceName="True">Direct</ConnectionType>
    <Color>16777215</Color>
  </Connection>
  <Connection type="Oracle">
    <User><![CDATA[scott]]></User>
    <Server>db2:1521:orcl1</Server>
    <Host>db2</Host>
    <Sid>orcl1</Sid>
    <Port>1521</Port>
    <ConnectionType ServiceName="False">Direct</ConnectionType>
    <Color>32768</Color>
  </Connection>
  <Connection type="Oracle">
    <User><![CDATA[COMPTA]]></User>
    <Server>compta-db:1530/compta.exemple.local</Server>
    <ConnectionType ServiceName="True">Direct</ConnectionType>
  </Connection>
  <Connection type="Oracle">
    <User><![CDATA[/]]></User>
    <Server>INCONNU</Server>
    <ConnectionType>Client</ConnectionType>
  </Connection>
</Connections>`;
