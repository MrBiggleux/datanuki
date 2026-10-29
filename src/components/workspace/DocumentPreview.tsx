import { Download, FileArchive, Paperclip, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { currentLocale, useT } from '../../i18n';
import { blobInfo, byteSize, decodeText, textEncoding, type BlobKind } from '../../lib/blob';
import { saveBlob } from '../../lib/blobActions';
import { emailDate, emailHtmlDocument, parseEml, type Email } from '../../lib/email';
import { readOffice, type DocBlock, type OfficeDocument, type Run } from '../../lib/office';
import { readOle } from '../../lib/oleDocs';
import { zipEntries, type ZipKind } from '../../lib/zip';
import { MarkdownView } from '../MarkdownView';
import { Segmented, Spinner } from '../ui';
// Astuce React (Vite) : `?url` donne l'adresse du fichier du worker, servi à part, sans
// l'inclure dans ce module.
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/** Pages d'un PDF dessinées au plus (au-delà : enregistrer le fichier pour le lire). */
const MAX_PAGES = 50;

type Load<T> =
  { status: 'loading' } | { status: 'error'; error?: unknown } | { status: 'done'; value: T };

function Message({ children, error }: { children: ReactNode; error?: boolean }) {
  return (
    <div className={`blob-state${error ? ' error' : ' faint'}`}>
      {error ? <TriangleAlert size={16} /> : <Spinner size={16} />} {children}
    </div>
  );
}

/**
 * PDF dessiné page par page par pdf.js (chargé à la première ouverture), dans des canevas :
 * aucun script du document n'est exécuté, aucun lien suivi.
 */
function PdfPreview({ bytes }: { bytes: Uint8Array }) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<Load<number>>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | undefined;
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;
        // Copie : pdf.js transfère le tampon au worker (il deviendrait inutilisable ici).
        const task = pdfjs.getDocument({ data: bytes.slice(), useWasm: false });
        destroy = () => void task.destroy();
        const doc = await task.promise;
        if (cancelled) return;
        setState({ status: 'done', value: doc.numPages });
        const width = (host.current?.clientWidth ?? 800) - 32;
        const ratio = window.devicePixelRatio || 1;
        for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES) && !cancelled; n++) {
          const page = await doc.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: (width / base.width) * ratio });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.style.width = `${viewport.width / ratio}px`;
          canvas.className = 'pdf-page';
          host.current?.appendChild(canvas);
          await page.render({ canvas, viewport }).promise;
        }
      } catch (error) {
        if (!cancelled) setState({ status: 'error', error });
      }
    })();
    const node = host.current;
    return () => {
      cancelled = true;
      destroy?.();
      node?.replaceChildren();
    };
  }, [bytes]);

  return (
    <div className="doc-preview pdf-preview">
      {state.status === 'loading' && <Message>{t('workspace.blob.loading')}</Message>}
      {state.status === 'error' && <Message error>{t('workspace.blob.badDocument')}</Message>}
      {state.status === 'done' && state.value > MAX_PAGES && (
        <p className="faint blob-note">
          {t('workspace.blob.pagesCut', { shown: MAX_PAGES, count: state.value })}
        </p>
      )}
      <div className="pdf-pages" ref={host} />
    </div>
  );
}

function Runs({ runs }: { runs: Run[] }) {
  return runs.map((run, i) => {
    let node: ReactNode = run.text;
    if (run.bold) node = <strong>{node}</strong>;
    if (run.italic) node = <em>{node}</em>;
    if (run.underline) node = <u>{node}</u>;
    return <span key={i}>{node}</span>;
  });
}

function Block({ block }: { block: DocBlock }) {
  if (block.kind === 'table')
    return (
      <table className="doc-table">
        <tbody>
          {block.rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  const content = <Runs runs={block.runs} />;
  switch (block.style) {
    case 'title':
    case 'h1':
      return <h2 className={`doc-${block.style}`}>{content}</h2>;
    case 'h2':
      return <h3>{content}</h3>;
    case 'h3':
      return <h4>{content}</h4>;
    case 'li':
      return <p className="doc-li">{content}</p>;
    default:
      // Paragraphe vide : une ligne blanche, comme dans le traitement de texte.
      return <p>{block.runs.length ? content : ' '}</p>;
  }
}

function Sheets({ doc }: { doc: Extract<OfficeDocument, { kind: 'sheets' }> }) {
  const t = useT();
  const [active, setActive] = useState(0);
  const sheet = doc.sheets[active];
  if (!sheet) return <Message error>{t('workspace.blob.emptyDocument')}</Message>;
  const width = Math.max(1, ...sheet.rows.map((r) => r.length));
  const letter = (i: number): string =>
    (i >= 26 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
  return (
    <div className="doc-sheets">
      <div className="doc-sheet-scroll">
        <table className="doc-table doc-grid">
          <thead>
            <tr>
              <th />
              {Array.from({ length: width }, (_, i) => (
                <th key={i}>{letter(i)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, r) => (
              <tr key={r}>
                <th>{r + 1}</th>
                {Array.from({ length: width }, (_, c) => (
                  <td key={c}>{row[c] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {sheet.truncated && <p className="faint blob-note">{t('workspace.blob.sheetCut')}</p>}
      </div>
      {doc.sheets.length > 1 && (
        <div className="doc-sheet-tabs" role="tablist">
          {doc.sheets.map((s, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === active}
              className={i === active ? 'active' : ''}
              onClick={() => setActive(i)}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Contenu d'un document lu : paragraphes, feuilles de calcul ou diapositives. */
function DocumentContent({ doc }: { doc: OfficeDocument }) {
  const t = useT();
  if (doc.kind === 'sheets') return <Sheets doc={doc} />;
  if (doc.kind === 'slides')
    return (
      <div className="doc-preview doc-slides">
        {doc.slides.map((lines, i) => (
          <section key={i} className="doc-slide">
            <span className="doc-slide-number">{i + 1}</span>
            {lines.map((line, j) => (j === 0 ? <h3 key={j}>{line}</h3> : <p key={j}>{line}</p>))}
          </section>
        ))}
      </div>
    );
  return (
    <div className="doc-preview">
      <article className="doc-page">
        {doc.blocks.map((block, i) => (
          <Block key={i} block={block} />
        ))}
      </article>
      <p className="faint blob-note">{t('workspace.blob.documentNote')}</p>
    </div>
  );
}

/** Document Office ou OpenDocument lu dans l'application (`lib/office.ts`). */
function OfficePreview({ bytes, kind }: { bytes: Uint8Array; kind: ZipKind }) {
  const t = useT();
  const [state, setState] = useState<Load<OfficeDocument | null>>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    readOffice(bytes, kind)
      .then((value) => alive && setState({ status: 'done', value }))
      .catch((error: unknown) => alive && setState({ status: 'error', error }));
    return () => {
      alive = false;
    };
  }, [bytes, kind]);
  if (state.status === 'loading') return <Message>{t('workspace.blob.loading')}</Message>;
  if (state.status === 'error' || !state.value)
    return <Message error>{t('workspace.blob.badDocument')}</Message>;
  return <DocumentContent doc={state.value} />;
}

/** Word, Excel, PowerPoint 97-2003 ou message Outlook, lus dans le conteneur OLE. */
function OlePreview({ bytes }: { bytes: Uint8Array }) {
  const t = useT();
  // Lecture synchrone (pas de décompression) : une fois par contenu.
  const read = useMemo(() => {
    try {
      return readOle(bytes);
    } catch {
      return null;
    }
  }, [bytes]);
  if (read?.email) return <EmailView email={read.email} />;
  if (!read?.document) return <Message error>{t('workspace.blob.badDocument')}</Message>;
  return <DocumentContent doc={read.document} />;
}

/**
 * Message électronique (.eml, .msg) : en-têtes, corps HTML dans un cadre isolé (`sandbox`
 * vide : ni script, ni formulaire, ni navigation ; politique de sécurité sans ressource
 * extérieure) ou texte brut, pièces jointes à enregistrer.
 */
function EmailView({ email }: { email: Email }) {
  const t = useT();
  const [mode, setMode] = useState<'html' | 'text'>(email.html ? 'html' : 'text');
  const html = useMemo(() => (email.html ? emailHtmlDocument(email) : ''), [email]);
  const units: [string, string, string, string] = [
    t('workspace.blob.units.b'),
    t('workspace.blob.units.kb'),
    t('workspace.blob.units.mb'),
    t('workspace.blob.units.gb'),
  ];
  // Images intégrées au HTML : déjà montrées dans le message, pas dans la liste.
  const attachments = email.attachments.filter(
    (a) => !(mode === 'html' && a.contentId && email.html?.includes(`cid:${a.contentId}`)),
  );
  const fields: [string, string][] = [
    [t('workspace.blob.email.from'), email.from],
    [t('workspace.blob.email.to'), email.to],
    [t('workspace.blob.email.cc'), email.cc],
    [t('workspace.blob.email.date'), email.date && emailDate(email.date, currentLocale())],
  ];
  return (
    <div className="email-view">
      <header className="email-head">
        <h3>{email.subject || t('workspace.blob.email.noSubject')}</h3>
        <dl>
          {fields
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>
        {email.html && email.text !== undefined && (
          <Segmented<'html' | 'text'>
            value={mode}
            onChange={setMode}
            options={[
              { value: 'html', label: t('workspace.blob.email.html') },
              { value: 'text', label: t('workspace.blob.email.text') },
            ]}
          />
        )}
      </header>
      {mode === 'html' && email.html ? (
        <>
          <iframe
            className="email-frame"
            title={email.subject || t('workspace.blob.email.noSubject')}
            sandbox=""
            srcDoc={html}
          />
          <p className="faint email-safety">
            <ShieldCheck size={12} /> {t('workspace.blob.email.safety')}
          </p>
        </>
      ) : email.text?.trim() ? (
        <pre className="email-text">{email.text}</pre>
      ) : (
        <p className="faint email-text">{t('workspace.blob.email.empty')}</p>
      )}
      {attachments.length > 0 && (
        <footer className="email-attachments">
          <span className="faint">
            <Paperclip size={12} />{' '}
            {t('workspace.blob.email.attachments', { count: attachments.length })}
          </span>
          {attachments.map((a, i) => (
            <button
              key={i}
              type="button"
              className="btn small"
              title={t('workspace.blob.email.saveAttachment')}
              onClick={() => void saveBlob(a.bytes, blobInfo(a.bytes), a.name)}
            >
              <Download size={12} /> {a.name}{' '}
              <span className="faint">{byteSize(a.bytes.length, currentLocale(), units)}</span>
            </button>
          ))}
        </footer>
      )}
    </div>
  );
}

/** Message .eml : lu une fois par contenu. */
function EmlPreview({ bytes }: { bytes: Uint8Array }) {
  const email = useMemo(() => parseEml(bytes), [bytes]);
  return <EmailView email={email} />;
}

/** Markdown mis en forme (`MarkdownView` : éléments React, aucun HTML injecté). */
function MarkdownPreview({ bytes }: { bytes: Uint8Array }) {
  const text = useMemo(() => decodeText(bytes, textEncoding(bytes)), [bytes]);
  return (
    <div className="doc-preview">
      <MarkdownView text={text} />
    </div>
  );
}

/** Fichiers d'une archive ZIP (nom, taille). */
function ZipListing({ bytes }: { bytes: Uint8Array }) {
  const t = useT();
  const entries = zipEntries(bytes) ?? [];
  const units: [string, string, string, string] = [
    t('workspace.blob.units.b'),
    t('workspace.blob.units.kb'),
    t('workspace.blob.units.mb'),
    t('workspace.blob.units.gb'),
  ];
  return (
    <div className="doc-preview">
      <table className="doc-table doc-zip">
        <tbody>
          {entries.map((e, i) => (
            <tr key={i}>
              <td>
                <FileArchive size={12} /> {e.name}
              </td>
              <td className="num">{byteSize(e.size, currentLocale(), units)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Vue « Document » de la visionneuse : PDF, Office (récent ou 97-2003), OpenDocument, contenu
 * d'une archive, message électronique, Markdown.
 */
export default function DocumentPreview({ bytes, kind }: { bytes: Uint8Array; kind: BlobKind }) {
  if (kind === 'pdf') return <PdfPreview bytes={bytes} />;
  if (kind === 'zip' || kind === 'epub') return <ZipListing bytes={bytes} />;
  if (kind === 'doc' || kind === 'xls' || kind === 'ppt' || kind === 'msg')
    return <OlePreview bytes={bytes} />;
  if (kind === 'eml') return <EmlPreview bytes={bytes} />;
  if (kind === 'markdown') return <MarkdownPreview bytes={bytes} />;
  return <OfficePreview bytes={bytes} kind={kind as ZipKind} />;
}
