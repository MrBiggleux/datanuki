import { describe, expect, it } from 'vitest';
import {
  decodeHeader,
  emailDate,
  emailHtmlDocument,
  headerParams,
  looksLikeEml,
  parseEml,
} from './email';

const bytes = (text: string) => new TextEncoder().encode(text);

const MESSAGE = [
  'From: =?utf-8?B?U3TDqXZlbiBLaW5n?= <steven.king@exemple.test>',
  'To: Neena Kochhar <neena@exemple.test>',
  'Subject: =?iso-8859-1?Q?R=E9union_de?=',
  ' =?iso-8859-1?Q?_lundi?=',
  'Date: Mon, 4 Mar 2024 09:30:00 +0000',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="ext"',
  '',
  '--ext',
  'Content-Type: multipart/alternative; boundary="alt"',
  '',
  '--alt',
  'Content-Type: text/plain; charset=utf-8',
  'Content-Transfer-Encoding: quoted-printable',
  '',
  'Bonjour,=0A=C3=80 lundi.',
  '--alt',
  'Content-Type: text/html; charset=utf-8',
  '',
  '<p>Bonjour <img src="cid:logo@x"></p>',
  '--alt--',
  '--ext',
  'Content-Type: image/png',
  'Content-ID: <logo@x>',
  'Content-Transfer-Encoding: base64',
  '',
  'iVBORw0KGgo=',
  '--ext',
  'Content-Type: application/pdf; name="ordre.pdf"',
  "Content-Disposition: attachment; filename*=utf-8''ordre%20du%20jour.pdf",
  'Content-Transfer-Encoding: base64',
  '',
  'JVBERi0xLjQ=',
  '--ext--',
  '',
].join('\r\n');

describe('messages .eml', () => {
  it('en-têtes encodés', () => {
    expect(decodeHeader('=?utf-8?B?w4l0w6k=?=')).toBe('Été');
    expect(decodeHeader('=?iso-8859-1?Q?caf=E9?= =?iso-8859-1?Q?_cr=E8me?=')).toBe('café crème');
    expect(decodeHeader('Texte simple')).toBe('Texte simple');
    expect(headerParams('text/plain; charset="UTF-8"; format=flowed')).toEqual({
      value: 'text/plain',
      params: { charset: 'UTF-8', format: 'flowed' },
    });
  });

  it('corps, pièces jointes et images intégrées', () => {
    const email = parseEml(bytes(MESSAGE));
    expect(email.from).toBe('Stéven King <steven.king@exemple.test>');
    expect(email.to).toBe('Neena Kochhar <neena@exemple.test>');
    expect(email.subject).toBe('Réunion de lundi');
    expect(email.text).toBe('Bonjour,\nÀ lundi.');
    expect(email.html).toContain('cid:logo@x');
    expect(email.attachments.map((a) => [a.name, a.mime, a.contentId])).toEqual([
      ['piece-jointe', 'image/png', 'logo@x'],
      ['ordre du jour.pdf', 'application/pdf', undefined],
    ]);
    expect(new TextDecoder().decode(email.attachments[1].bytes)).toBe('%PDF-1.4');
  });

  it('cadre isolé : politique de sécurité, images intégrées en data:', () => {
    const doc = emailHtmlDocument(parseEml(bytes(MESSAGE)));
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain('src="data:image/png;base64,iVBORw0KGgo="');
    expect(doc).not.toContain('cid:');
  });

  it('message sans parties', () => {
    const email = parseEml(bytes('Subject: Court\nFrom: a@b.c\n\nUne ligne.'));
    expect(email.subject).toBe('Court');
    expect(email.text).toBe('Une ligne.');
    expect(email.attachments).toEqual([]);
  });

  it('reconnu à ses en-têtes', () => {
    expect(looksLikeEml(MESSAGE)).toBe(true);
    expect(looksLikeEml('Subject: seul\n\ncorps')).toBe(false);
    expect(looksLikeEml('Bonjour\nFrom: a\nTo: b')).toBe(false);
  });

  it('date lisible, texte d’origine sinon', () => {
    expect(emailDate('pas une date', 'fr-FR')).toBe('pas une date');
    expect(emailDate('Mon, 4 Mar 2024 09:30:00 +0000', 'fr-FR')).toMatch(/2024/);
  });
});
