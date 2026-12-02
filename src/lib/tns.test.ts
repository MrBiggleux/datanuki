import { describe, expect, it } from 'vitest';
import { detectTool, readConnections, withTnsChoice } from './connectionImport';
import { blankConfig } from './connectionImport/common';
import { TNSNAMES_ORA } from './connectionImport/samples';
import { parseConnectionString } from './connectionString';
import { connectionTarget } from './format';
import { aliasFields, directFields, findAlias, isTnsAlias, tnsSummary } from './tns';

const SIMPLE =
  '(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=dwh-db.exemple.local)(PORT=1530))(CONNECT_DATA=(SERVICE_NAME=dwh.exemple.local)))';
const RAC =
  '(DESCRIPTION=(ADDRESS_LIST=(ADDRESS=(HOST=paie-1)(PORT=1521))(ADDRESS=(HOST=paie-2)(PORT=1521)))(CONNECT_DATA=(SERVICE_NAME=PAIE)))';

describe('alias TNS', () => {
  it('reconnaît un alias', () => {
    expect(isTnsAlias('DWH')).toBe(true);
    expect(isTnsAlias(' dwh.world ')).toBe(true);
    expect(isTnsAlias('//hôte:1521/service')).toBe(false);
    expect(isTnsAlias('hote:1521/service')).toBe(false);
    expect(isTnsAlias(SIMPLE)).toBe(false);
    expect(isTnsAlias(null)).toBe(false);
  });

  it('trouve un alias avec ou sans domaine', () => {
    const aliases = [
      { name: 'DWH.EXEMPLE.LOCAL', descriptor: SIMPLE },
      { name: 'PAIE', descriptor: RAC },
    ];
    expect(findAlias(aliases, 'paie')).toBe(RAC);
    expect(findAlias(aliases, 'dwh')).toBe(SIMPLE);
    expect(findAlias(aliases, 'inconnu')).toBeUndefined();
  });

  it('résume un descripteur', () => {
    expect(tnsSummary(SIMPLE).text).toBe('dwh-db.exemple.local:1530/dwh.exemple.local');
    expect(tnsSummary(RAC).notes).toContain('failover');
  });

  it('garde l’alias ou en fait une connexion directe', () => {
    expect(aliasFields('PAIE', RAC)).toEqual({
      host: 'paie-1',
      port: 1521,
      database: 'PAIE',
      connectionString: 'PAIE',
    });
    // Une adresse et un service : de simples champs.
    expect(directFields(SIMPLE)).toEqual({
      fields: {
        host: 'dwh-db.exemple.local',
        port: 1530,
        database: 'dwh.exemple.local',
        sid: false,
        connectionString: null,
      },
      kept: false,
    });
    // Adresses de secours : le descripteur entier, rien de perdu.
    const rac = directFields(RAC);
    expect(rac.kept).toBe(true);
    expect(rac.fields.connectionString).toBe(RAC);
    // Descripteur sur plusieurs lignes (tnsnames.ora) : mis sur une ligne, reconnu.
    const multiline = directFields(RAC.replace(/\(ADDRESS=/g, '\n    (ADDRESS = '));
    expect(multiline.fields.connectionString).toBe(RAC);
    expect(parseConnectionString(`(DESCRIPTION =\n  ${RAC.slice(13)}`, 'oracle')?.fields.host).toBe(
      'paie-1',
    );
    // Une adresse et un SID : de simples champs aussi, le SID gardé comme tel.
    const sid = directFields('(DESCRIPTION=(ADDRESS=(HOST=h)(PORT=1521))(CONNECT_DATA=(SID=RH)))');
    expect(sid).toEqual({
      fields: { host: 'h', port: 1521, database: 'RH', sid: true, connectionString: null },
      kept: false,
    });
    const saved = { ...blankConfig('oracle'), ...sid.fields, username: 'rh', hasPassword: false };
    expect(connectionTarget(saved)).toBe('rh@h:1521:RH');
    // Alias d'un import resté dans « base » (tnsnames.ora introuvable alors).
    const imported = { ...blankConfig('oracle'), database: 'COMPTA_PRD', username: 'cpt' };
    expect(connectionTarget({ ...imported, hasPassword: false })).toBe('cpt@COMPTA_PRD');
  });
});

describe('import d’un tnsnames.ora', () => {
  it('reconnaît le fichier', () => {
    expect(detectTool('tnsnames.ora', TNSNAMES_ORA)).toBe('tnsnames');
    expect(detectTool('commun.txt', 'X = (DESCRIPTION=(ADDRESS=(HOST=h)))')).toBe('tnsnames');
  });

  it('fait une connexion par alias, gardée par son alias ou directe', () => {
    const { tool, connections } = readConnections({
      path: 'C:\\oracle\\network\\admin\\tnsnames.ora',
      name: 'tnsnames.ora',
      text: TNSNAMES_ORA,
      companions: [],
    });
    expect(tool).toBe('tnsnames');
    expect(connections.map((c) => c.config.name)).toEqual([
      'DWH.EXEMPLE.LOCAL',
      'PAIE',
      'PAIE_RAC',
    ]);

    const alias = withTnsChoice(connections[1], true);
    expect(alias.config).toMatchObject({
      provider: 'oracle',
      connectionString: 'PAIE',
      host: 'paie-1',
    });
    expect(connectionTarget({ ...alias.config, username: 'paie_app', hasPassword: false })).toBe(
      'paie_app@PAIE',
    );

    const direct = withTnsChoice(connections[0], false);
    expect(direct.config).toMatchObject({
      host: 'dwh-db.exemple.local',
      port: 1530,
      database: 'dwh.exemple.local',
      connectionString: null,
    });
    // RAC : le descripteur entier, les deux adresses gardées.
    expect(withTnsChoice(connections[1], false).config.connectionString).toContain('paie-2');
  });
});
