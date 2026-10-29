import { describe, expect, it } from 'vitest';
import { readCfb, writeCfb } from './cfb';
import {
  cleanWordText,
  oleKind,
  pptSlides,
  readOle,
  rkNumber,
  wordBlocks,
  wordText,
  xlsSheets,
} from './oleDocs';
import { sampleDoc, sampleMsg, samplePpt, sampleXls } from './oleSamples';

const fill = (size: number) => Uint8Array.from({ length: size }, (_, i) => (i * 7) % 251);

describe('conteneur OLE', () => {
  it('relit les flux écrits : mini-flux, grands flux, dossiers', () => {
    const small = fill(100);
    const large = fill(70_000);
    const cfb = readCfb(
      writeCfb([
        { path: 'Petit', data: small },
        { path: 'Grand', data: large },
        { path: 'Dossier/Dedans', data: fill(5000) },
        { path: 'Dossier/Vide', data: new Uint8Array() },
      ]),
    );
    expect(cfb).not.toBeNull();
    expect(cfb!.read('Petit')).toEqual(small);
    expect(cfb!.read('grand')).toEqual(large);
    expect(cfb!.read('Dossier/Dedans')).toEqual(fill(5000));
    expect(cfb!.read('Dossier/Vide')).toEqual(new Uint8Array());
    expect(cfb!.read('Absent')).toBeNull();
    expect(cfb!.entries.find((e) => e.path === 'Dossier')?.type).toBe('storage');
  });

  it('refuse ce qui n’en est pas un', () => {
    expect(readCfb(new Uint8Array(1024))).toBeNull();
    const truncated = writeCfb([{ path: 'Flux', data: fill(10_000) }]).subarray(0, 600);
    expect(readCfb(truncated)?.read('Flux') ?? null).toBeNull();
  });

  it('nature d’après les flux', () => {
    const kind = (bytes: Uint8Array) => oleKind(readCfb(bytes)!);
    expect(kind(sampleDoc('Bonjour'))).toBe('doc');
    expect(kind(sampleXls([{ name: 'F', rows: [['a']] }]))).toBe('xls');
    expect(kind(samplePpt([['Titre']]))).toBe('ppt');
    expect(
      kind(
        sampleMsg({
          subject: 's',
          fromName: 'a',
          fromAddress: 'a@b.c',
          to: 'd',
          date: '2024-01-01T00:00:00Z',
          body: 'b',
        }),
      ),
    ).toBe('msg');
    expect(kind(writeCfb([{ path: 'Autre', data: fill(10) }]))).toBe('ole');
  });
});

describe('Word 97-2003', () => {
  it('texte des morceaux compressés et UTF-16', () => {
    const text = 'Rapport annuel\rÉté 2024 : résultats\r';
    expect(wordText(readCfb(sampleDoc(text))!)).toBe(text);
    // Caractère hors Windows-1252 dans la seconde moitié (UTF-16).
    const wide = 'Titre long du document\rСрпски\r';
    expect(wordText(readCfb(sampleDoc(wide))!)).toBe(wide);
  });

  it('marques retirées : champs, cellules, sauts', () => {
    expect(cleanWordText('Page \x13 PAGE \x141\x15 fin')).toBe('Page 1 fin');
    expect(cleanWordText('a\x0bb\x0cc\x1ed')).toBe('a\nb\rc-d');
    expect(cleanWordText('Nom\x07Poste\x07\x07Steven\x07PDG\x07\x07')).toBe(
      'Nom\tPoste\t\rSteven\tPDG\t\r',
    );
  });

  it('paragraphes et tableaux', () => {
    const blocks = wordBlocks('Titre\rNom\tPoste\t\rSteven\tPDG\t\r\rFin');
    expect(blocks).toEqual([
      { kind: 'paragraph', style: 'p', runs: [{ text: 'Titre' }] },
      {
        kind: 'table',
        rows: [
          ['Nom', 'Poste'],
          ['Steven', 'PDG'],
        ],
      },
      { kind: 'paragraph', style: 'p', runs: [] },
      { kind: 'paragraph', style: 'p', runs: [{ text: 'Fin' }] },
    ]);
  });

  it('document lu de bout en bout', () => {
    const read = readOle(sampleDoc('Bonjour\rA\x07B\x07\x07'));
    expect(read?.kind).toBe('doc');
    expect(read?.document).toEqual({
      kind: 'text',
      blocks: [
        { kind: 'paragraph', style: 'p', runs: [{ text: 'Bonjour' }] },
        { kind: 'table', rows: [['A', 'B']] },
        { kind: 'paragraph', style: 'p', runs: [] },
      ],
    });
  });
});

describe('Excel 97-2003', () => {
  it('nombres RK', () => {
    expect(rkNumber((42 << 2) | 0x02)).toBe(42);
    expect(rkNumber((1234 << 2) | 0x03)).toBe(12.34);
    // 1.5 en double : 0x3FF80000 dans les 32 bits de poids fort.
    expect(rkNumber(0x3ff80000)).toBe(1.5);
  });

  it('feuilles, textes partagés, nombres, booléens', () => {
    const sheets = xlsSheets(
      readCfb(
        sampleXls([
          {
            name: 'Employés',
            rows: [
              ['Nom', 'Salaire', 'Actif'],
              ['Steven', 24000, true],
              ['Neena', 17000.5, false],
            ],
          },
          { name: 'Српски', rows: [['Текст']] },
        ]),
      )!,
    );
    expect(sheets).toEqual([
      {
        name: 'Employés',
        rows: [
          ['Nom', 'Salaire', 'Actif'],
          ['Steven', '24000', 'TRUE'],
          ['Neena', '17000.5', 'FALSE'],
        ],
        truncated: false,
      },
      { name: 'Српски', rows: [['Текст']], truncated: false },
    ]);
  });
});

describe('PowerPoint 97-2003', () => {
  it('texte des diapositives', () => {
    const slides = [
      ['Bilan 2024 — Срби', "Chiffre d'affaires en hausse", 'Équipe renforcée'],
      ['Perspectives'],
    ];
    expect(pptSlides(readCfb(samplePpt(slides))!)).toEqual(slides);
  });
});

describe('Outlook (.msg)', () => {
  it('en-têtes, corps, date, pièces jointes', () => {
    const read = readOle(
      sampleMsg({
        subject: 'Réunion de lundi',
        fromName: 'Steven King',
        fromAddress: 'steven.king@exemple.test',
        to: 'Neena Kochhar',
        cc: 'Lex De Haan',
        date: '2024-03-04T09:30:00Z',
        body: 'Bonjour,\nÀ lundi.',
        html: '<p>Bonjour,</p>',
        attachments: [{ name: 'ordre.txt', mime: 'text/plain', data: fill(20) }],
      }),
    );
    expect(read?.kind).toBe('msg');
    const email = read!.email!;
    expect(email.subject).toBe('Réunion de lundi');
    expect(email.from).toBe('Steven King <steven.king@exemple.test>');
    expect(email.to).toBe('Neena Kochhar');
    expect(email.cc).toBe('Lex De Haan');
    expect(new Date(email.date).toISOString()).toBe('2024-03-04T09:30:00.000Z');
    expect(email.text).toBe('Bonjour,\nÀ lundi.');
    expect(email.html).toBe('<p>Bonjour,</p>');
    expect(email.attachments).toEqual([
      { name: 'ordre.txt', mime: 'text/plain', bytes: fill(20), contentId: undefined },
    ]);
  });
});
