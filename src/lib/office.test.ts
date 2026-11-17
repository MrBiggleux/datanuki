import { describe, expect, it } from 'vitest';
import { columnIndex, docxBlocks, odfDocument, readOffice, slideLines, xlsxSheet } from './office';
import { parseXml } from './xml';
import { readEntry, storedZip, zipEntries, zipKind } from './zip';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

describe('archives ZIP', () => {
  it('fichiers, nature du document, contenu rangé tel quel', async () => {
    const docx = storedZip([
      ['[Content_Types].xml', '<Types/>'],
      ['word/document.xml', '<w:document/>'],
    ]);
    expect(zipEntries(docx)?.map((e) => e.name)).toEqual([
      '[Content_Types].xml',
      'word/document.xml',
    ]);
    expect(zipKind(docx)).toBe('docx');
    expect(zipKind(storedZip([['xl/workbook.xml', '']]))).toBe('xlsx');
    expect(
      zipKind(storedZip([['mimetype', 'application/vnd.oasis.opendocument.spreadsheet']])),
    ).toBe('ods');
    expect(zipKind(storedZip([['notes.txt', 'bonjour']]))).toBe('zip');
    expect(zipKind(new TextEncoder().encode('%PDF-1.4'))).toBeNull();
    const entry = zipEntries(docx)![1];
    expect(new TextDecoder().decode((await readEntry(docx, entry))!)).toBe('<w:document/>');
  });

  it('fichier compressé (deflate)', async () => {
    const text = 'Datanuki '.repeat(50);
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
    const name = new TextEncoder().encode('a.txt');
    const bytes = new Uint8Array(30 + name.length + compressed.length);
    new DataView(bytes.buffer).setUint16(26, name.length, true);
    bytes.set(name, 30);
    bytes.set(compressed, 30 + name.length);
    const entry = {
      name: 'a.txt',
      method: 8,
      offset: 0,
      compressedSize: compressed.length,
      size: 450,
    };
    expect(new TextDecoder().decode((await readEntry(bytes, entry))!)).toBe(text);
    // « Bombe » : au-delà de la limite, la lecture s'arrête et ne rend rien.
    expect(await readEntry(bytes, entry, 100)).toBeNull();
  });
});

describe('XML', () => {
  it('éléments, attributs, entités, CDATA', () => {
    const root = parseXml(
      '<?xml version="1.0"?><a x="1 &amp; 2"><b>é&#233;&lt;</b><c/><![CDATA[<x>]]></a>',
    );
    const a = root.children[0] as ReturnType<typeof parseXml>;
    expect(a.attrs.x).toBe('1 & 2');
    expect(a.children).toHaveLength(3);
    expect((a.children[0] as ReturnType<typeof parseXml>).children).toEqual(['éé<']);
    expect(a.children[2]).toBe('<x>');
  });
});

describe('Word', () => {
  it('titres, listes, gras et italique, tableaux', () => {
    const xml = `<w:document ${W}><w:body>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Contrat</w:t></w:r></w:p>
      <w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Article 1 : </w:t></w:r><w:r><w:t>objet</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>.</w:t></w:r></w:p>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:hyperlink><w:r><w:t>lien</w:t></w:r></w:hyperlink></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Nom</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>King</w:t></w:r></w:p><w:p><w:r><w:t>Steven</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    </w:body></w:document>`;
    expect(docxBlocks(xml)).toEqual([
      {
        kind: 'paragraph',
        style: 'h1',
        runs: [{ text: 'Contrat', bold: false, italic: false, underline: false }],
      },
      {
        kind: 'paragraph',
        style: 'p',
        runs: [
          { text: 'Article 1 : ', bold: true, italic: false, underline: false },
          { text: 'objet', bold: false, italic: false, underline: false },
          { text: '.', bold: false, italic: true, underline: false },
        ],
      },
      {
        kind: 'paragraph',
        style: 'li',
        runs: [{ text: 'lien', bold: false, italic: false, underline: false }],
      },
      { kind: 'table', rows: [['Nom', 'King\nSteven']] },
    ]);
  });

  it('document complet lu dans l’archive', async () => {
    const docx = storedZip([
      [
        'word/document.xml',
        `<w:document ${W}><w:body><w:p><w:r><w:t>Bonjour</w:t></w:r></w:p></w:body></w:document>`,
      ],
    ]);
    const doc = await readOffice(docx, 'docx');
    expect(doc?.kind === 'text' && doc.blocks[0]).toMatchObject({ runs: [{ text: 'Bonjour' }] });
  });
});

describe('Excel, PowerPoint, OpenDocument', () => {
  it('cellules d’une feuille : textes partagés, colonnes sautées, booléens', () => {
    expect(columnIndex('A1')).toBe(0);
    expect(columnIndex('AB12')).toBe(27);
    const sheet = xlsxSheet(
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>42.5</v></c></row>' +
        '<row r="3"><c r="B3" t="b"><v>1</v></c><c r="C3" t="inlineStr"><is><t>ok</t></is></c></row></sheetData></worksheet>',
      ['Salaire'],
    );
    expect(sheet).toEqual({
      rows: [['Salaire', '', '42.5'], [], ['', 'TRUE', 'ok']],
      truncated: false,
    });
  });

  it('classeur complet : noms des feuilles et relations', async () => {
    const xlsx = storedZip([
      [
        'xl/workbook.xml',
        '<workbook><sheets><sheet name="Effectifs" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ],
      [
        'xl/_rels/workbook.xml.rels',
        '<Relationships><Relationship Id="rId1" Target="worksheets/feuille.xml"/></Relationships>',
      ],
      [
        'xl/worksheets/feuille.xml',
        '<worksheet><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData></worksheet>',
      ],
    ]);
    expect(await readOffice(xlsx, 'xlsx')).toEqual({
      kind: 'sheets',
      sheets: [{ name: 'Effectifs', rows: [['7']], truncated: false }],
    });
  });

  it('diapositives, Writer, Calc', () => {
    expect(
      slideLines(
        '<p:sld><a:p><a:r><a:t>Bilan </a:t></a:r><a:r><a:t>2026</a:t></a:r></a:p><a:p/></p:sld>',
      ),
    ).toEqual(['Bilan 2026']);
    expect(
      odfDocument(
        '<office:document-content><office:body><office:text><text:h text:outline-level="2">Titre</text:h>' +
          '<text:p>a<text:s text:c="2"/>b<text:tab/>c</text:p><text:list><text:list-item><text:p>un</text:p></text:list-item></text:list>' +
          '</office:text></office:body></office:document-content>',
        'odt',
      ),
    ).toEqual({
      kind: 'text',
      blocks: [
        { kind: 'paragraph', style: 'h2', runs: [{ text: 'Titre' }] },
        { kind: 'paragraph', style: 'p', runs: [{ text: 'a  b\tc' }] },
        { kind: 'paragraph', style: 'li', runs: [{ text: 'un' }] },
      ],
    });
    expect(
      odfDocument(
        '<office:spreadsheet><table:table table:name="F1"><table:table-row>' +
          '<table:table-cell><text:p>x</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2"/>' +
          '<table:table-cell><text:p>y</text:p></table:table-cell><table:table-cell table:number-columns-repeated="16000"/>' +
          '</table:table-row><table:table-row table:number-rows-repeated="1048575"><table:table-cell table:number-columns-repeated="16384"/></table:table-row>' +
          '</table:table></office:spreadsheet>',
        'ods',
      ),
    ).toEqual({
      kind: 'sheets',
      sheets: [{ name: 'F1', rows: [['x', '', '', 'y']], truncated: false }],
    });
  });
});
