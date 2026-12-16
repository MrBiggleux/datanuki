import { describe, expect, it } from 'vitest';
import { MAX_SCRIPT_DEPTH, PrepareFailure, prepareScript, type ScriptIo } from './multiRunScript';

// Fichiers fictifs : un package livré en deux fichiers, appelés par un script d'installation.
const FILES: Record<string, string> = {
  '/livraison/install.sql': `PROMPT Installation de la licence
SET DEFINE ON
DEFINE schema = APP
@@licence_pks.sql
@@licence_pkb.sql "&cle"
SPOOL OFF`,
  '/livraison/licence_pks.sql': `CREATE OR REPLACE PACKAGE &schema..licence AS
  FUNCTION valide RETURN BOOLEAN;
END licence;
/`,
  '/livraison/licence_pkb.sql': `CREATE OR REPLACE PACKAGE BODY &schema..licence AS
  FUNCTION valide RETURN BOOLEAN IS
  BEGIN
    RETURN '&1' = 'ABC-123';
  END;
END licence;
/
GRANT EXECUTE ON &schema..licence TO PUBLIC`,
  '/boucle.sql': '@/boucle.sql',
};

/** Fichiers lus et questions posées, réponses données d'avance (`null` : on renonce). */
function io(answers: Record<string, string | null> = {}) {
  const read: string[] = [];
  const asked: string[] = [];
  const value: ScriptIo = {
    read: async (path) => {
      read.push(path);
      const text = FILES[path];
      if (text === undefined) throw new Error(`introuvable : ${path}`);
      return { path, text };
    },
    ask: async (name, prompt) => {
      asked.push(prompt ? `${name}:${prompt}` : name);
      return name in answers ? answers[name] : `<${name}>`;
    },
  };
  return { io: value, read, asked };
}

describe('préparation d’un script (Oracle)', () => {
  it('déroule les scripts appelés et remplace les variables, demandées une fois', async () => {
    const { io: files, read, asked } = io({ cle: 'ABC-123' });
    const prepared = await prepareScript('oracle', '@"/livraison/install.sql"', null, files);
    expect(read).toEqual([
      '/livraison/install.sql',
      '/livraison/licence_pks.sql',
      '/livraison/licence_pkb.sql',
    ]);
    expect(prepared?.files).toEqual(read);
    // `&cle` demandée une seule fois ; `&schema` définie, `&1` donnée par l'appel.
    expect(asked).toEqual(['cle']);
    expect(prepared?.statements).toHaveLength(3);
    expect(prepared?.statements[0]).toMatch(/^CREATE OR REPLACE PACKAGE APP\.licence AS/);
    expect(prepared?.statements[1]).toContain("RETURN 'ABC-123' = 'ABC-123';");
    expect(prepared?.statements[1]).toMatch(/END licence;$/);
    expect(prepared?.statements[2]).toBe('GRANT EXECUTE ON APP.licence TO PUBLIC');
    // PROMPT et SPOOL : sans effet sur les bases.
    expect(prepared?.ignored).toBe(2);
  });

  it('ACCEPT demandé avec son texte ; SET DEFINE OFF garde les &', async () => {
    const { io: files, asked } = io({ version: '4.2' });
    const prepared = await prepareScript(
      'oracle',
      `ACCEPT version PROMPT 'Version ?'
INSERT INTO t VALUES ('&version');
SET DEFINE OFF
INSERT INTO t VALUES ('R&D');`,
      null,
      files,
    );
    expect(asked).toEqual(['version:Version ?']);
    expect(prepared?.statements).toEqual([
      "INSERT INTO t VALUES ('4.2')",
      "INSERT INTO t VALUES ('R&D')",
    ]);
  });

  it('chemin relatif : depuis le dossier de la feuille, sinon refusé', async () => {
    const { io: files, read } = io({ cle: 'x' });
    await prepareScript('oracle', '@install', '/livraison', files);
    expect(read[0]).toBe('/livraison/install.sql');
    await expect(prepareScript('oracle', '@install.sql', null, files)).rejects.toMatchObject({
      failure: { code: 'relative', path: 'install.sql' },
    });
  });

  it('fichier illisible, boucle, renoncement', async () => {
    const { io: files } = io({ cle: null });
    const missing = await prepareScript('oracle', '@/absent.sql', null, files).catch(
      (e: unknown) => e,
    );
    expect(missing).toBeInstanceOf(PrepareFailure);
    expect((missing as PrepareFailure).failure).toMatchObject({
      code: 'read',
      path: '/absent.sql',
    });
    await expect(prepareScript('oracle', '@/boucle.sql', null, files)).rejects.toMatchObject({
      failure: { code: 'depth', max: MAX_SCRIPT_DEPTH },
    });
    // Question à laquelle on renonce : rien n'est lancé.
    expect(await prepareScript('oracle', '@/livraison/install.sql', null, files)).toBeNull();
  });

  it('EXIT arrête la suite ; EXEC en bloc', async () => {
    const { io: files } = io();
    const prepared = await prepareScript(
      'oracle',
      'EXEC dbms_output.put_line(1)\nEXIT\nDROP TABLE t',
      null,
      files,
    );
    expect(prepared?.statements).toHaveLength(1);
    expect(prepared?.statements[0]).toMatch(/^BEGIN/);
  });

  it('hors Oracle : découpage de la base, sans lecture de fichier', async () => {
    const { io: files, read } = io();
    const prepared = await prepareScript('postgres', 'SELECT 1;\nSELECT 2;', null, files);
    expect(prepared).toEqual({ statements: ['SELECT 1', 'SELECT 2'], ignored: 0, files: [] });
    expect(read).toEqual([]);
  });
});
