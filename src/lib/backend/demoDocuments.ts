// Démonstration : documents binaires de la base RH (photo PNG, avatar SVG, PDF, JSON,
// texte UTF-16, documents Word, Excel, PowerPoint (récents et 97-2003) et OpenDocument,
// courriels .eml et .msg, Markdown, octets quelconques), pour essayer la visionneuse des
// valeurs binaires.

import { sampleDoc, sampleMsg, samplePpt, sampleXls } from '../oleSamples';
import { crc32, storedZip } from '../zip';

/** Plan de développement en Markdown (texte long et fichier .md de la démonstration). */
const PLAN_MARKDOWN = [
  '# Plan de développement 2027',
  '',
  'Rédigé avec **Diana Lorentz** après l’entretien annuel.',
  '',
  '## Objectifs',
  '',
  '- [x] Migrer les rapports vers Oracle 23ai',
  '- [ ] Former deux développeurs au *PL/SQL*',
  '- [ ] Publier la documentation du schéma `HR`',
  '',
  '## Indicateurs',
  '',
  '| Indicateur | Cible | Actuel |',
  '| :--- | ---: | ---: |',
  '| Rapports migrés | 40 | 28 |',
  '| Temps moyen (s) | 2,5 | 3,1 |',
  '',
  '> Revoir le plan au prochain comité RH.',
  '',
  '```sql',
  'SELECT COUNT(*) FROM reports WHERE migrated = 1;',
  '```',
  '',
  'Détails : [procédure interne](https://exemple.test/rh/plan).',
].join('\n');

const EML = [
  'From: Neena Kochhar <neena.kochhar@exemple.test>',
  'To: Steven King <steven.king@exemple.test>',
  'Cc: =?utf-8?Q?Lex_De_Haan?= <lex.dehaan@exemple.test>',
  'Subject: =?utf-8?Q?Comit=C3=A9_RH_du_14_mars?=',
  'Date: Thu, 12 Mar 2026 16:45:00 +0100',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="rh-mixte"',
  '',
  '--rh-mixte',
  'Content-Type: multipart/alternative; boundary="rh-alt"',
  '',
  '--rh-alt',
  'Content-Type: text/plain; charset=utf-8',
  'Content-Transfer-Encoding: quoted-printable',
  '',
  'Bonjour Steven,',
  '',
  'Voici l=E2=80=99ordre du jour du comit=C3=A9 de jeudi : budget formation,',
  'recrutements du second semestre, t=C3=A9l=C3=A9travail.',
  '',
  'Neena',
  '--rh-alt',
  'Content-Type: text/html; charset=utf-8',
  '',
  '<p>Bonjour Steven,</p>',
  '<p>Voici l’ordre du jour du comité de jeudi :</p>',
  '<ul><li><b>Budget formation</b></li><li>Recrutements du second semestre</li><li>Télétravail</li></ul>',
  '<p style="color:#0b5cad">Neena</p>',
  '<img src="https://pixel.exemple.test/suivi.png" alt="">',
  '--rh-alt--',
  '--rh-mixte',
  'Content-Type: text/plain; charset=utf-8; name="ordre_du_jour.txt"',
  'Content-Disposition: attachment; filename="ordre_du_jour.txt"',
  '',
  '1. Budget formation',
  '2. Recrutements',
  '3. Télétravail',
  '--rh-mixte--',
  '',
].join('\r\n');

/** Documents anciens et messages de EMPLOYEE_DOCUMENTS (après `officeDocuments`). */
export function legacyDocuments(): unknown[][] {
  return [
    [
      14,
      100,
      'reglement_interieur.doc',
      sampleDoc(
        [
          'Règlement intérieur',
          'Horaires : 9 h - 17 h 30, du lundi au vendredi.',
          'Service\x07Responsable\x07\x07Ressources humaines\x07Neena Kochhar\x07\x07Informatique\x07Alexander Hunold\x07\x07',
          'Toute absence est signalée avant 10 h.',
          '',
        ].join('\r'),
      ),
    ],
    [
      15,
      101,
      'effectifs_2003.xls',
      sampleXls([
        {
          name: 'Effectifs',
          rows: [
            ['Service', 'Effectif', 'Masse salariale', 'Recrutement'],
            ['Direction', 3, 82000, false],
            ['Informatique', 5, 28800.5, true],
            ['Finances', 6, 51608, false],
          ],
        },
        { name: 'Notes', rows: [['Chiffres au 31 décembre']] },
      ]),
    ],
    [
      16,
      102,
      'accueil_2003.ppt',
      samplePpt([
        ['Bienvenue chez Datanuki RH', 'Un livret pour vos premiers jours'],
        ['Vos contacts', 'Neena Kochhar - ressources humaines', 'Alexander Hunold - informatique'],
      ]),
    ],
    [
      17,
      103,
      'convocation.msg',
      sampleMsg({
        subject: 'Convocation à l’entretien annuel',
        fromName: 'Steven King',
        fromAddress: 'steven.king@exemple.test',
        to: 'Alexander Hunold',
        date: '2026-02-20T08:15:00Z',
        body: 'Bonjour Alexander,\n\nVotre entretien annuel aura lieu le 3 mars à 10 h, salle Kitsune.\n\nSteven',
        attachments: [
          {
            name: 'grille_entretien.txt',
            mime: 'text/plain',
            data: new TextEncoder().encode('Objectifs, réalisations, souhaits de formation.'),
          },
        ],
      }),
    ],
    [18, 104, 'comite_rh.eml', utf8(EML)],
    [19, 106, 'plan_2027.md', utf8(PLAN_MARKDOWN)],
  ];
}

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

function chunk(type: string, data: number[]): number[] {
  const body = new Uint8Array([...[...type].map((c) => c.charCodeAt(0)), ...data]);
  return [...u32(data.length), ...body, ...u32(crc32(body))];
}

/**
 * Image PNG (RVB, non compressée : blocs « stored » de deflate) : petite, mais lue comme
 * n'importe quel PNG par la visionneuse et le système.
 */
export function png(width: number, height: number, pixel: (x: number, y: number) => number[]) {
  const raw: number[] = [];
  for (let y = 0; y < height; y++) {
    raw.push(0);
    for (let x = 0; x < width; x++) raw.push(...pixel(x, y));
  }
  const deflate: number[] = [0x78, 0x01];
  for (let i = 0; i < raw.length; i += 65535) {
    const block = raw.slice(i, i + 65535);
    const last = i + 65535 >= raw.length ? 1 : 0;
    deflate.push(
      last,
      block.length & 255,
      block.length >> 8,
      ~block.length & 255,
      (~block.length >> 8) & 255,
      ...block,
    );
  }
  let a = 1;
  let b = 0;
  for (const v of raw) {
    a = (a + v) % 65521;
    b = (b + a) % 65521;
  }
  deflate.push(...u32(((b << 16) | a) >>> 0));
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk('IHDR', [...u32(width), ...u32(height), 8, 2, 0, 0, 0]),
    ...chunk('IDAT', deflate),
    ...chunk('IEND', []),
  ]);
}

/** Portrait stylisé : fond dégradé, tête et épaules, couleurs selon `hue`. */
function portrait(hue: number) {
  const size = 96;
  const color = (h: number, l: number) => {
    const k = (n: number) => (n + h / 30) % 12;
    const a = 0.55 * Math.min(l, 1 - l);
    return [0, 8, 4].map((n) =>
      Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))),
    );
  };
  const background = (y: number) => color(hue, 0.82 - (y / size) * 0.2);
  const skin = color(28, 0.72);
  const shirt = color((hue + 180) % 360, 0.45);
  return png(size, size, (x, y) => {
    const head = (x - 48) ** 2 + (y - 38) ** 2 < 17 ** 2;
    const body = (x - 48) ** 2 / 34 ** 2 + (y - 100) ** 2 / 36 ** 2 < 1;
    return head ? skin : body ? shirt : background(y);
  });
}

const utf8 = (text: string) => new TextEncoder().encode(text);

/** Texte en UTF-16 petit-boutiste avec sa marque (comme un fichier Windows « Unicode »). */
function utf16(text: string) {
  const out = [0xff, 0xfe];
  for (const c of text) {
    const code = c.charCodeAt(0);
    out.push(code & 255, code >> 8);
  }
  return new Uint8Array(out);
}

const avatar = (initials: string, color: string) =>
  utf8(
    `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">\n  <circle cx="64" cy="64" r="60" fill="${color}"/>\n  <text x="64" y="80" font-family="sans-serif" font-size="46" font-weight="bold" fill="#fff" text-anchor="middle">${initials}</text>\n</svg>\n`,
  );

/** PDF minimal d'une page (un titre), valide pour les lecteurs PDF. */
function pdf(title: string) {
  const content = `BT /F1 24 Tf 72 720 Td (${title}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return utf8(body);
}

/** Lignes de EMPLOYEE_DOCUMENTS : (id, employé, nom du fichier, contenu). */
export function employeeDocuments(): unknown[][] {
  return [
    [1, 100, 'photo_king.png', portrait(210)],
    [2, 101, 'photo_kochhar.png', portrait(330)],
    [3, 102, 'avatar_de_haan.svg', avatar('LD', '#3987e5')],
    [4, 100, 'contrat_king.pdf', pdf('Contrat de travail - Steven King')],
    [
      5,
      103,
      'profil_hunold.json',
      utf8(
        JSON.stringify({ employe: 103, competences: ['SQL', 'PL/SQL', 'Java'], niveau: 'senior' }),
      ),
    ],
    [
      6,
      104,
      'notes_ernst.txt',
      utf16('Entretien annuel\r\nObjectifs atteints : oui\r\nFormation : Oracle 23ai\r\n'),
    ],
    [
      7,
      105,
      'signature.bin',
      new Uint8Array(Array.from({ length: 300 }, (_, i) => (i * 37 + 11) % 256)),
    ],
    [8, 106, 'vide.bin', null],
  ];
}

/**
 * Lignes de EMPLOYEE_REVIEWS : (id, employé, titre, contenu, date de relecture) ; contenus longs (CLOB) en JSON,
 * XML, SQL, HTML ou texte, pour essayer la visionneuse des textes longs et sa coloration.
 */
export function employeeReviews(): unknown[][] {
  const objectives = {
    employe: 100,
    annee: 2026,
    objectifs: [
      { titre: 'Migration Oracle 23ai', poids: 40, atteint: true },
      { titre: 'Former deux développeurs', poids: 30, atteint: true },
      { titre: 'Réduire les temps de clôture', poids: 30, atteint: false },
    ],
  };
  const evaluation = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<evaluation employe="101" annee="2026">',
    '<competence nom="SQL" niveau="expert"/>',
    '<competence nom="PL/SQL" niveau="confirmé"/>',
    '<commentaire>Excellente maîtrise des plans d’exécution.</commentaire>',
    '<!-- relue par la direction -->',
    '</evaluation>',
  ].join('');
  const query = [
    '-- Requête du rapport annuel (enregistrée avec l’évaluation)',
    'SELECT d.department_name, count(*) AS effectif, round(avg(e.salary), 2) AS salaire_moyen',
    'FROM employees e JOIN departments d ON d.department_id = e.department_id',
    "WHERE e.hire_date < DATE '2026-01-01'",
    'GROUP BY d.department_name',
    'ORDER BY effectif DESC;',
  ].join('\n');
  const letter = [
    '<html><body><h1>Félicitations</h1>',
    '<p>Votre évaluation <b>2026</b> est disponible.</p>',
    '</body></html>',
  ].join('');
  const notes = [
    'Entretien annuel du 12 mars 2026',
    '',
    'Points forts : autonomie, rigueur, transmission.',
    'Axes de progrès : déléguer davantage les revues de code.',
    'Formation demandée : administration Oracle 23ai.',
  ].join('\n');
  return [
    // Dates avec fuseau (TIMESTAMP WITH TIME ZONE) : montrées dans celui du poste.
    [1, 100, 'Objectifs 2026', JSON.stringify(objectives), '2026-01-15 08:00:00+00:00'],
    [2, 101, 'Évaluation 2026', evaluation, '2026-03-12 10:30:00.250000 +02:00'],
    [3, 102, 'Rapport annuel', query, '2026-07-14 09:15:00 -04:00'],
    [4, 103, 'Courrier', letter, '2026-10-21 06:30:00+00:00'],
    [5, 104, 'Notes d’entretien', notes, '2026-12-31 23:30:00 +05:30'],
    [6, 105, 'Sans contenu', null, null],
    [7, 106, 'Plan de développement', PLAN_MARKDOWN, '2027-01-08 14:00:00+01:00'],
  ];
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Contrat de travail au format Word (.docx) : titres, gras, liste, tableau. */
function contractDocx(name: string) {
  const p = (text: string, style?: string, bold = false) =>
    `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${escape(text)}</w:t></w:r></w:p>`;
  const li = (text: string) =>
    `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${escape(text)}</w:t></w:r></w:p>`;
  const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${escape(text)}</w:t></w:r></w:p></w:tc>`;
  const body = [
    p('Contrat de travail', 'Title'),
    p(`Entre la société Datanuki Démo et ${name}.`),
    p('Article 1 – Fonctions', 'Heading1'),
    `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Poste : </w:t></w:r><w:r><w:t>administrateur de bases de données</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve"> (temps plein)</w:t></w:r></w:p>`,
    p('Article 2 – Missions', 'Heading1'),
    li('Administrer les bases Oracle et PostgreSQL'),
    li('Optimiser les requêtes et les plans d’exécution'),
    li('Former les équipes de développement'),
    p('Article 3 – Rémunération', 'Heading1'),
    `<w:tbl><w:tr>${cell('Élément')}${cell('Montant annuel')}</w:tr><w:tr>${cell('Salaire de base')}${cell('52 000 €')}</w:tr><w:tr>${cell('Prime d’objectifs')}${cell('4 000 €')}</w:tr></w:tbl>`,
    p('Fait à Paris, le 2 janvier 2026.'),
  ].join('');
  return storedZip([
    [
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ],
    [
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ],
    [
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}</w:body></w:document>`,
    ],
  ]);
}

/** Classeur Excel (.xlsx) : deux feuilles, textes partagés. */
function salariesXlsx() {
  const shared = [
    'Employé',
    'Poste',
    'Salaire',
    'King',
    'Président',
    'Kochhar',
    'Vice-présidente',
    'De Haan',
    'Vice-président',
  ];
  const cell = (ref: string, v: string | number) =>
    typeof v === 'number'
      ? `<c r="${ref}"><v>${v}</v></c>`
      : `<c r="${ref}" t="s"><v>${shared.indexOf(v)}</v></c>`;
  const rows = [
    ['Employé', 'Poste', 'Salaire'],
    ['King', 'Président', 24000],
    ['Kochhar', 'Vice-présidente', 17000],
    ['De Haan', 'Vice-président', 17000],
  ]
    .map(
      (row, r) =>
        `<row r="${r + 1}">${row.map((v, c) => cell(`${'ABC'[c]}${r + 1}`, v)).join('')}</row>`,
    )
    .join('');
  const sheet = (data: string) =>
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${data}</sheetData></worksheet>`;
  return storedZip([
    [
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
    ],
    [
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ],
    [
      'xl/workbook.xml',
      '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Salaires" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" r:id="rId2"/></sheets></workbook>',
    ],
    [
      'xl/_rels/workbook.xml.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
    ],
    [
      'xl/sharedStrings.xml',
      `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared.map((s) => `<si><t>${escape(s)}</t></si>`).join('')}</sst>`,
    ],
    ['xl/worksheets/sheet1.xml', sheet(rows)],
    [
      'xl/worksheets/sheet2.xml',
      sheet(
        '<row r="1"><c r="A1" t="inlineStr"><is><t>Chiffres 2026, avant révision annuelle.</t></is></c></row>',
      ),
    ],
  ]);
}

/** Texte OpenDocument (.odt) : compte rendu de réunion. */
function minutesOdt() {
  return storedZip([
    ['mimetype', 'application/vnd.oasis.opendocument.text'],
    [
      'content.xml',
      '<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text>' +
        '<text:h text:outline-level="1">Compte rendu – comité RH</text:h><text:p>Présents : S. King, N. Kochhar, L. De Haan.</text:p>' +
        '<text:h text:outline-level="2">Décisions</text:h><text:list><text:list-item><text:p>Campagne d’entretiens en mars.</text:p></text:list-item><text:list-item><text:p>Budget formation reconduit.</text:p></text:list-item></text:list>' +
        '</office:text></office:body></office:document-content>',
    ],
  ]);
}

/** Présentation PowerPoint (.pptx) : deux diapositives. */
function onboardingPptx() {
  const slide = (lines: string[]) =>
    `<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>${lines.map((l) => `<p:sp><p:txBody><a:p><a:r><a:t>${escape(l)}</a:t></a:r></a:p></p:txBody></p:sp>`).join('')}</p:spTree></p:cSld></p:sld>`;
  return storedZip([
    [
      'ppt/presentation.xml',
      '<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>',
    ],
    [
      'ppt/slides/slide1.xml',
      slide(['Bienvenue chez Datanuki Démo', 'Parcours d’intégration des nouveaux arrivants']),
    ],
    [
      'ppt/slides/slide2.xml',
      slide(['Première semaine', 'Accès aux bases de recette', 'Présentation des équipes']),
    ],
  ]);
}

/** Documents bureautiques de EMPLOYEE_DOCUMENTS (après les lignes de `employeeDocuments`). */
export function officeDocuments(): unknown[][] {
  return [
    [9, 100, 'contrat_king.docx', contractDocx('Steven King')],
    [10, 101, 'salaires_2026.xlsx', salariesXlsx()],
    [11, 102, 'comite_rh.odt', minutesOdt()],
    [12, 103, 'integration.pptx', onboardingPptx()],
    [
      13,
      104,
      'archives.zip',
      storedZip([
        ['lisez-moi.txt', 'Archives du service RH.'],
        ['2025/bilan.txt', 'Bilan 2025'],
      ]),
    ],
  ];
}
