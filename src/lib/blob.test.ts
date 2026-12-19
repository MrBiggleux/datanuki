import { describe, expect, it } from 'vitest';
import { storedZip } from './zip';
import { sampleDoc, sampleMsg, sampleXls } from './oleSamples';
import type { ColumnMeta } from './types';
import {
  blobFamily,
  blobFileName,
  blobInfo,
  blobKind,
  byteSize,
  decodeText,
  hexLine,
  hexText,
  prettyText,
  previewInfo,
  textEncoding,
  toBase64,
} from './blob';

const bytes = (...values: number[]) => new Uint8Array(values);
const utf8 = (text: string) => new TextEncoder().encode(text);

describe('nature d’un contenu binaire', () => {
  it('signatures des images et des documents', () => {
    expect(blobKind(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe('png');
    expect(blobKind(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg');
    expect(blobKind(utf8('GIF89a…'))).toBe('gif');
    expect(blobKind(utf8('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp');
    expect(blobKind(utf8('%PDF-1.4\n'))).toBe('pdf');
    expect(blobKind(bytes(0x50, 0x4b, 0x03, 0x04, 0))).toBe('zip');
    expect(blobKind(bytes(0x1f, 0x8b, 8))).toBe('gzip');
  });

  it('textes : SVG, JSON, XML, HTML, texte ; binaire sinon', () => {
    expect(blobKind(utf8('<?xml version="1.0"?>\n<svg xmlns="…"></svg>'))).toBe('svg');
    expect(blobKind(utf8('<!-- a --> <!----><svg>'))).toBe('svg');
    expect(blobKind(utf8('<!-- jamais fermé <svg>'))).toBe('text');
    // Commentaires répétés sans fin : réponse immédiate (plus de retour arrière exponentiel).
    const started = performance.now();
    blobKind(utf8(`<!--${'-->'.repeat(200)}`));
    expect(performance.now() - started).toBeLessThan(100);
    expect(blobKind(utf8(' {"a": [1, 2]}'))).toBe('json');
    expect(blobKind(utf8('{pas du json'))).toBe('text');
    expect(blobKind(utf8('<?xml version="1.0"?><root/>'))).toBe('xml');
    expect(blobKind(utf8('<!DOCTYPE html><html></html>'))).toBe('html');
    expect(blobKind(utf8('Contrat de travail\nArticle 1'))).toBe('text');
    expect(blobKind(bytes(0, 1, 2, 3, 250, 251, 252, 7, 8, 9))).toBe('binary');
    expect(blobInfo(utf8('<svg></svg>'))).toMatchObject({
      image: true,
      text: true,
      extension: 'svg',
    });
  });

  it('encodages : marques UTF-16, octets nuls alternés', () => {
    expect(textEncoding(bytes(0xff, 0xfe, 0x41, 0))).toBe('utf-16le');
    expect(textEncoding(bytes(0x41, 0, 0x42, 0, 0x43, 0))).toBe('utf-16le');
    expect(textEncoding(bytes(0, 0x41, 0, 0x42, 0, 0x43))).toBe('utf-16be');
    expect(decodeText(bytes(0xff, 0xfe, 0xe9, 0), 'utf-16le')).toBe('é');
    expect(
      blobKind(bytes(0xff, 0xfe, ...[...'Bonjour'].flatMap((c) => [c.charCodeAt(0), 0]))),
    ).toBe('text');
  });
});

describe('affichage', () => {
  it('vidage hexadécimal par 16 octets', () => {
    const data = utf8('ABCDEFGHIJKLMNOPQR\n');
    expect(hexLine(data, 0)).toEqual({
      offset: '00000000',
      hex: '41 42 43 44 45 46 47 48  49 4A 4B 4C 4D 4E 4F 50',
      ascii: 'ABCDEFGHIJKLMNOP',
    });
    expect(hexLine(data, 1)).toEqual({ offset: '00000010', hex: '51 52 0A', ascii: 'QR·' });
    expect(hexText(bytes(0xde, 0xad, 1))).toBe('0xDEAD01');
  });

  it('base64, tailles, JSON indenté', () => {
    expect(toBase64(utf8('Datanuki'))).toBe('RGF0YW51a2k=');
    expect(toBase64(new Uint8Array(200_000)).length).toBe(266_668);
    const units: [string, string, string, string] = ['o', 'Ko', 'Mo', 'Go'];
    expect(byteSize(900, 'fr', units)).toBe('900 o');
    expect(byteSize(12_595, 'fr', units)).toBe('12,3 Ko');
    expect(byteSize(5 * 1024 ** 2, 'en', units)).toBe('5 Mo');
    expect(prettyText('{"a":1}', 'json')).toBe('{\n  "a": 1\n}');
    expect(prettyText('{"a":1}', 'text')).toBe('{"a":1}');
  });
});

describe('documents et aperçu de la grille', () => {
  it('Office, OpenDocument, anciens formats, sons et vidéos', () => {
    expect(blobKind(storedZip([['word/document.xml', '<w:document/>']]))).toBe('docx');
    expect(blobKind(storedZip([['xl/workbook.xml', '']]))).toBe('xlsx');
    expect(blobKind(bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0))).toBe('ole');
    expect(blobKind(utf8('{\\rtf1\\ansi Bonjour}'))).toBe('rtf');
    expect(blobKind(utf8('ID3\u0004\u0000'))).toBe('mp3');
    expect(blobKind(utf8('\u0000\u0000\u0000\u0018ftypmp42'))).toBe('mp4');
    expect(blobFamily('docx')).toBe('document');
    expect(blobFamily('ods')).toBe('sheet');
    expect(blobFamily('png')).toBe('image');
    expect(blobFamily('json')).toBe('text');
    expect(blobFamily('msg')).toBe('email');
  });

  it('conteneurs OLE : Word, Excel, Outlook d’après leurs flux', () => {
    expect(blobKind(sampleDoc('Bonjour\r'))).toBe('doc');
    expect(blobKind(sampleXls([{ name: 'F', rows: [['a']] }]))).toBe('xls');
    const msg = sampleMsg({
      subject: 's',
      fromName: 'a',
      fromAddress: 'a@b.c',
      to: 'd',
      date: '2024-01-01T00:00:00Z',
      body: 'b',
    });
    expect(blobKind(msg)).toBe('msg');
    // Premiers octets seuls (aperçu de la grille) : la nature reste inconnue.
    expect(blobKind(msg, true)).toBe('ole');
    expect(blobInfo(msg).extension).toBe('msg');
  });

  it('courriel et Markdown reconnus à leur texte', () => {
    expect(blobKind(utf8('From: a@b.c\r\nTo: d@e.f\r\nSubject: Bonjour\r\n\r\nCorps'))).toBe('eml');
    expect(blobKind(utf8('# Notes\n\n- un\n- deux\n\n**Fin**'))).toBe('markdown');
    expect(blobInfo(utf8('# Notes\n\n- un\n- deux')).text).toBe(true);
  });

  it('nature et taille lues dans l’aperçu du moteur', () => {
    expect(previewInfo(`0x89504E470D0A1A0A${'00'.repeat(56)}… (27845 octets)`)).toEqual({
      kind: 'png',
      size: 27845,
    });
    expect(previewInfo(`0x504B0304${'00'.repeat(60)}… (18342 octets, docx)`)).toEqual({
      kind: 'docx',
      size: 18342,
    });
    expect(previewInfo('0xDEAD01')).toEqual({ kind: 'binary', size: 3 });
    // JSON coupé par l'aperçu : toujours du JSON.
    const json = [
      ...new TextEncoder().encode(
        '{"employe": 103, "competences": ["SQL", "PL/SQL", "Java", "Rust", "Go"]}',
      ),
    ]
      .slice(0, 64)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    expect(previewInfo(`0x${json}… (90 octets)`)?.kind).toBe('json');
    expect(previewInfo('King')).toBeNull();
    // Nature d'un conteneur OLE indiquée par le moteur.
    expect(previewInfo(`0xD0CF11E0A1B11AE1${'00'.repeat(56)}… (9728 octets, msg)`)?.kind).toBe(
      'msg',
    );
  });
});

describe('nom du fichier enregistré', () => {
  const columns = (...names: string[]): ColumnMeta[] =>
    names.map((name) => ({ name, typeName: 'VARCHAR2', kind: 'text' }));

  it('nom d’une colonne voisine, extension ajoutée s’il n’en a pas', () => {
    const cols = columns('ID', 'FILE_NAME', 'CONTENT');
    expect(blobFileName(cols, [1, 'contrat.pdf', null], 2, 'pdf', 1)).toBe('contrat.pdf');
    expect(blobFileName(cols, [1, 'contrat', null], 2, 'pdf', 1)).toBe('contrat.pdf');
    expect(blobFileName(cols, [1, 'a/b:c', null], 2, 'txt', 1)).toBe('a_b_c.txt');
  });

  it('sinon colonne et numéro de ligne', () => {
    expect(blobFileName(columns('ID', 'CONTENT'), [1, null], 1, 'docx', 4)).toBe('content_4.docx');
    expect(blobFileName(columns('NOM', 'CONTENT'), [null, null], 1, 'bin', 2)).toBe(
      'content_2.bin',
    );
  });
});
