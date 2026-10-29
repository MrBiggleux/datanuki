import { describe, expect, it } from 'vitest';
import {
  formatJson,
  formatXml,
  isLongTextType,
  looksLikeMarkdown,
  textLanguage,
  textStats,
  viewableText,
} from './longText';
import type { ColumnMeta } from './types';

const column = (typeName: string, kind: ColumnMeta['kind'] = 'text'): ColumnMeta => ({
  name: 'C',
  typeName,
  kind,
});

describe('cellules ouvertes dans la visionneuse de texte', () => {
  it('types des textes longs, par base', () => {
    for (const type of ['CLOB', 'NCLOB', 'LONG', 'LONGTEXT', 'MEDIUMTEXT', 'ntext', 'xml', 'jsonb'])
      expect(isLongTextType(type), type).toBe(true);
    expect(isLongTextType('nvarchar(max)')).toBe(true);
    expect(isLongTextType('VARCHAR2')).toBe(false);
    expect(isLongTextType('varchar(50)')).toBe(false);
    expect(isLongTextType('text')).toBe(false);
  });

  it('toute valeur d’un CLOB, les autres textes s’ils sont longs ou sur plusieurs lignes', () => {
    expect(viewableText('court', column('CLOB'))).toBe(true);
    expect(viewableText('court', column('VARCHAR2'))).toBe(false);
    expect(viewableText('a\nb', column('VARCHAR2'))).toBe(true);
    expect(viewableText('x'.repeat(200), column('varchar'))).toBe(true);
    expect(viewableText(null, column('CLOB'))).toBe(false);
    expect(viewableText('12', column('NUMBER', 'number'))).toBe(false);
  });
});

describe('langage d’un texte', () => {
  it('d’après le type, sinon d’après le début', () => {
    expect(textLanguage('{"a": 1}')).toBe('json');
    expect(textLanguage('{pas du json')).toBe('text');
    expect(textLanguage('<a/>', 'XMLTYPE')).toBe('xml');
    expect(textLanguage('[1, 2]', 'jsonb')).toBe('json');
    expect(textLanguage('<?xml version="1.0"?><root/>')).toBe('xml');
    expect(textLanguage('<!DOCTYPE html><html></html>')).toBe('html');
    expect(textLanguage('-- Vue\nCREATE VIEW v AS SELECT 1')).toBe('sql');
    expect(textLanguage('begin\n  null;\nend;')).toBe('sql');
    expect(textLanguage('Entretien annuel : objectifs atteints')).toBe('text');
    expect(textLanguage('# Bilan\n\n- objectifs atteints\n- **prime** accordée')).toBe('markdown');
  });

  it('Markdown : au moins deux sortes de marques', () => {
    expect(looksLikeMarkdown('## Titre\n\n```sql\nselect 1\n```')).toBe(true);
    expect(looksLikeMarkdown('Voir [la doc](https://exemple.test) et **ceci**.')).toBe(true);
    expect(looksLikeMarkdown('# Une seule marque')).toBe(false);
    expect(looksLikeMarkdown('Texte libre, rien de plus.')).toBe(false);
  });
});

describe('mise en forme', () => {
  it('XML indenté, texte court sur la ligne de sa balise', () => {
    expect(
      formatXml(
        '<?xml version="1.0"?><employe id="1"><nom>King</nom><br/><notes><n>a</n></notes></employe>',
      ),
    ).toBe(
      [
        '<?xml version="1.0"?>',
        '<employe id="1">',
        '  <nom>King</nom>',
        '  <br/>',
        '  <notes>',
        '    <n>a</n>',
        '  </notes>',
        '</employe>',
      ].join('\n'),
    );
    expect(formatXml('<a><!-- note --><![CDATA[x < y]]></a>')).toBe(
      '<a>\n  <!-- note -->\n  <![CDATA[x < y]]>\n</a>',
    );
    expect(formatXml('</a>')).toBeNull();
    expect(formatXml('<a><b></a>')).toBeNull();
  });

  it('JSON, statistiques', () => {
    expect(formatJson('{"a":[1,2]}')).toBe('{\n  "a": [\n    1,\n    2\n  ]\n}');
    expect(formatJson('{a')).toBeNull();
    expect(textStats('a\nbc\n')).toEqual({ chars: 5, lines: 3 });
  });
});
