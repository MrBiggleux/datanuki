import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { xml } from '@codemirror/lang-xml';
import {
  bracketMatching,
  foldGutter,
  LanguageSupport,
  syntaxHighlighting,
} from '@codemirror/language';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { Check, Copy, Download, Eye, FileText, WandSparkles, WrapText } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { currentLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  formatJson,
  formatXml,
  TEXT_EXTENSIONS,
  TEXT_LANGUAGES,
  textLanguage,
  textStats,
  type TextLanguage,
} from '../../lib/longText';
import { DIALECTS } from '../../lib/sql/codemirror';
import type { Dialect } from '../../lib/sql/dialect';
import { formatScript } from '../../lib/sql/format';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { MarkdownView } from '../MarkdownView';
import { Select } from '../Select';
import { Modal } from '../ui';
import { sqlHighlight, sqlTheme } from './sqlTheme';

/** Coloration d'un langage (le SQL dans la syntaxe de la base). */
function languageExtension(language: TextLanguage, dialect: Dialect): Extension {
  switch (language) {
    case 'json':
      return json();
    case 'xml':
    case 'html':
      return xml();
    case 'sql':
      return new LanguageSupport(DIALECTS[dialect].language);
    case 'markdown':
      return markdown();
    default:
      return [];
  }
}

/**
 * Texte coloré dans un éditeur CodeMirror : en lecture seule (visionneuse des valeurs
 * binaires), ou modifiable (`onChange`). L'éditeur est créé une fois ; langage et retour à la
 * ligne changent par des compartiments, sans le recréer.
 */
export function CodeView({
  text,
  language,
  dialect = 'sql',
  wrap = true,
  onChange,
  onReady,
}: {
  text: string;
  language: TextLanguage;
  dialect?: Dialect;
  wrap?: boolean;
  onChange?: (text: string) => void;
  /** L'éditeur créé : de quoi remplacer le texte (mise en forme). */
  onReady?: (view: EditorView) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // Astuce React : les compartiments vivent aussi longtemps que le composant (useState avec
  // une fonction : créés une seule fois), comme l'éditeur.
  const [compartments] = useState(() => ({ language: new Compartment(), wrap: new Compartment() }));
  const changed = useRef(onChange);
  useEffect(() => {
    changed.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!host.current) return;
    const editable = !!changed.current;
    const created = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: text,
        extensions: [
          sqlTheme,
          syntaxHighlighting(sqlHighlight),
          lineNumbers(),
          foldGutter(),
          bracketMatching(),
          highlightSelectionMatches(),
          search({ top: true }),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
          compartments.language.of(languageExtension(language, dialect)),
          compartments.wrap.of(wrap ? EditorView.lineWrapping : []),
          EditorState.readOnly.of(!editable),
          EditorView.editable.of(editable),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) changed.current?.(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = created;
    onReady?.(created);
    return () => {
      created.destroy();
      view.current = null;
    };
    // Texte de départ seulement : la suite est dans l'éditeur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.language.reconfigure(languageExtension(language, dialect)),
    });
  }, [compartments, language, dialect]);
  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.wrap.reconfigure(wrap ? EditorView.lineWrapping : []),
    });
  }, [compartments, wrap]);

  return <div className="text-viewer-editor" ref={host} />;
}

/**
 * Visionneuse et éditeur d'un texte long (CLOB, TEXT, XML, JSON…) : coloré selon son langage
 * (reconnu, ou choisi), mis en forme, copié ou enregistré dans un fichier. Cellule
 * modifiable : le texte changé devient une modification en attente de la grille, appliquée
 * avec les autres.
 */
export default function TextViewer({
  value,
  columnName,
  typeName,
  row,
  dialect,
  onApply,
  onClose,
}: {
  value: string;
  columnName: string;
  typeName: string;
  /** Numéro de la ligne affiché (à partir de 1). */
  row: number;
  dialect: Dialect;
  /** Cellule modifiable : nouveau texte de la cellule. */
  onApply?: (text: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const uppercase = useSettings((s) => s.uppercaseKeywords);
  const [text, setText] = useState(value);
  const [language, setLanguage] = useState<TextLanguage>(() => textLanguage(value, typeName));
  const [wrap, setWrap] = useState(true);
  // Markdown : aperçu mis en forme à la place de l'éditeur (lecture seule : d'office).
  const [preview, setPreview] = useState(() => !onApply);
  const [view, setView] = useState<EditorView | null>(null);
  const previewing = preview && language === 'markdown';
  const dirty = text !== value;
  const stats = textStats(text);

  const close = () => {
    if (!onApply || !dirty) return onClose();
    confirm({
      title: t('workspace.text.discardTitle'),
      message: t('workspace.text.discardMessage'),
      confirm: t('workspace.text.discard'),
      danger: true,
      onConfirm: onClose,
    });
  };

  const format = async () => {
    const formatted =
      language === 'json'
        ? formatJson(text)
        : language === 'xml' || language === 'html'
          ? formatXml(text)
          : language === 'sql'
            ? (await formatScript(text, dialect, { uppercase })).text
            : null;
    if (formatted === null) {
      notify.flash(t('workspace.text.formatFailed'));
      return;
    }
    // Par l'éditeur : la mise en forme s'annule comme une saisie (mod+Z).
    view?.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: formatted } });
  };

  const save = async () => {
    const extension = TEXT_EXTENSIONS[language];
    const name = `${columnName.toLowerCase()}_${row}.${extension}`;
    const path = await backend.pickSavePath(t('workspace.text.saveTitle'), name, extension);
    if (!path) return;
    try {
      await backend.writeBinaryFile(path, new TextEncoder().encode(text));
      notify.success(t('workspace.blob.saved'), path);
    } catch (error) {
      notify.error(t('workspace.blob.saveFailed'), error);
    }
  };

  return (
    <Modal
      open
      onClose={close}
      title={t('workspace.blob.title', { column: columnName, row })}
      icon={<FileText size={18} />}
      width={920}
      className="text-viewer"
      footer={
        <>
          <span className="faint blob-meta">
            {typeName} ·{' '}
            {t('workspace.text.stats', {
              chars: stats.chars.toLocaleString(currentLocale()),
              lines: stats.lines.toLocaleString(currentLocale()),
            })}
            {dirty && <> · {t('workspace.text.modified')}</>}
          </span>
          <span className="grow" />
          <button
            type="button"
            className="btn"
            onClick={() =>
              void navigator.clipboard
                .writeText(text)
                .then(() => notify.flash(t('workspace.blob.copied')))
            }
          >
            <Copy size={14} /> {t('workspace.blob.copy')}
          </button>
          <button type="button" className="btn" onClick={() => void save()}>
            <Download size={14} /> {t('workspace.blob.save')}
          </button>
          {onApply ? (
            <button
              type="button"
              className="btn primary"
              disabled={!dirty}
              onClick={() => {
                onApply(text);
                onClose();
              }}
            >
              <Check size={14} /> {t('workspace.text.apply')}
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={onClose}>
              {t('common.close')}
            </button>
          )}
        </>
      }
    >
      <div className="blob-toolbar">
        <Select<TextLanguage>
          className="text-viewer-language"
          value={language}
          aria-label={t('workspace.text.language')}
          options={TEXT_LANGUAGES.map((value) => ({
            value,
            label: t(`workspace.text.languages.${value}`),
          }))}
          onChange={setLanguage}
        />
        <button
          type="button"
          className="btn small ghost"
          disabled={language === 'text' || language === 'markdown'}
          onClick={() => void format()}
        >
          <WandSparkles size={13} /> {t('workspace.text.format')}
        </button>
        <button
          type="button"
          className={`btn small ghost${wrap ? ' active' : ''}`}
          aria-pressed={wrap}
          onClick={() => setWrap((w) => !w)}
        >
          <WrapText size={13} /> {t('workspace.text.wrap')}
        </button>
        {language === 'markdown' && (
          <button
            type="button"
            className={`btn small ghost${previewing ? ' active' : ''}`}
            aria-pressed={previewing}
            onClick={() => setPreview((p) => !p)}
          >
            <Eye size={13} /> {t('workspace.text.preview')}
          </button>
        )}
        {!onApply && (
          <span className="faint text-viewer-readonly">{t('workspace.text.readOnly')}</span>
        )}
      </div>
      <div className="blob-body">
        {/* Astuce React : l'éditeur reste monté (masqué) pendant l'aperçu, pour garder sa
            position, sa sélection et son historique d'annulation. */}
        <div className="text-viewer-pane" hidden={previewing}>
          <CodeView
            text={value}
            language={language}
            dialect={dialect}
            wrap={wrap}
            onChange={onApply ? setText : undefined}
            onReady={setView}
          />
        </div>
        {previewing && <MarkdownView text={text} />}
      </div>
    </Modal>
  );
}
