import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Binary,
  Copy,
  Download,
  Expand,
  ExternalLink,
  FileImage,
  FileText,
  RotateCcw,
  RotateCw,
  ScrollText,
  TriangleAlert,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { currentLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  blobFamily,
  blobInfo,
  DOCUMENT_KINDS,
  byteSize,
  decodeText,
  HEX_WIDTH,
  hexLine,
  hexText,
  prettyText,
  toBase64,
  type BlobInfo,
  type TextEncoding,
} from '../../lib/blob';
import { textLanguage, type TextLanguage } from '../../lib/longText';
import { saveBlob } from '../../lib/blobActions';
import { errorText, notify } from '../../store/toasts';
import { openMenuBelow } from '../Menu';
import { BlobIcon } from '../blobIcons';
import { Select } from '../Select';
import { Empty, Modal, Segmented, Spinner } from '../ui';

type View = 'document' | 'preview' | 'text' | 'hex';

/**
 * Extensions que le moteur accepte d'ouvrir avec l'application du système (`OPENABLE`) :
 * jamais SVG, HTML ou XML, que le navigateur ouvrirait avec leurs scripts.
 */
const OPENABLE = new Set([
  'pdf',
  'docx',
  'xlsx',
  'pptx',
  'doc',
  'xls',
  'ppt',
  'odt',
  'ods',
  'odp',
  'epub',
  'rtf',
  'txt',
  'md',
  'eml',
  'msg',
  'json',
  'png',
  'jpg',
  'gif',
  'webp',
  'bmp',
  'mp3',
  'wav',
  'mp4',
  'zip',
]);

// PDF (pdf.js), Office, OpenDocument : chargés à la première vue « Document ».
const DocumentPreview = lazy(() => import('./DocumentPreview'));

// Éditeur coloré (CodeMirror, JSON, XML) chargé à la première vue en texte.
const CodeView = lazy(() => import('./TextViewer').then((m) => ({ default: m.CodeView })));

/** Langage de la coloration d'après la nature reconnue du contenu. */
const languageOf = (kind: BlobInfo['kind'], text: string): TextLanguage =>
  kind === 'json'
    ? 'json'
    : kind === 'xml' || kind === 'svg'
      ? 'xml'
      : kind === 'html'
        ? 'html'
        : kind === 'markdown'
          ? 'markdown'
          : textLanguage(text);

/** Texte montré au plus (au-delà : enregistrer le contenu pour le lire en entier). */
const TEXT_LIMIT = 2 * 1024 * 1024;
const ENCODINGS: TextEncoding[] = ['utf-8', 'utf-16le', 'utf-16be', 'windows-1252'];

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'done'; bytes: Uint8Array; info: BlobInfo };

/**
 * Visionneuse d'une valeur binaire (BLOB, RAW, bytea, varbinary…) : contenu complet lu dans
 * le résultat gardé par le moteur, montré en image (PNG, JPEG, GIF, WebP, SVG…), en texte
 * (encodage au choix, JSON indenté) ou en hexadécimal ; enregistré dans un fichier ou copié.
 */
export function BlobViewer({
  resultId,
  row,
  column,
  columnName,
  typeName,
  fileName,
  onClose,
}: {
  resultId: string;
  row: number;
  column: number;
  columnName: string;
  typeName: string;
  /** Nom de fichier lu dans une colonne voisine (`file_name`…), proposé à l'enregistrement. */
  fileName?: string;
  onClose: () => void;
}) {
  const t = useT();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [view, setView] = useState<View | null>(null);
  const [encoding, setEncoding] = useState<TextEncoding | null>(null);

  useEffect(() => {
    let alive = true;
    backend
      .cellBytes(resultId, row, column)
      .then((bytes) => alive && setLoaded({ status: 'done', bytes, info: blobInfo(bytes) }))
      .catch((error: unknown) => alive && setLoaded({ status: 'error', error }));
    return () => {
      alive = false;
    };
  }, [resultId, row, column]);

  const info = loaded.status === 'done' ? loaded.info : null;
  const bytes = loaded.status === 'done' ? loaded.bytes : null;
  const documentView = !!info && DOCUMENT_KINDS.includes(info.kind);
  // Vue par défaut : le document, l'image ou le texte s'ils se lisent, sinon l'hexadécimal.
  const shown: View =
    view ?? (documentView ? 'document' : info?.image ? 'preview' : info?.text ? 'text' : 'hex');
  const usedEncoding = encoding ?? info?.encoding ?? 'utf-8';
  const units: [string, string, string, string] = [
    t('workspace.blob.units.b'),
    t('workspace.blob.units.kb'),
    t('workspace.blob.units.mb'),
    t('workspace.blob.units.gb'),
  ];

  const save = async () => {
    if (!bytes || !info) return;
    // Nom d'une colonne voisine (sans extension : celle du contenu), sinon colonne_ligne.
    const base = fileName?.trim();
    const name = base
      ? /\.[a-z0-9]{1,5}$/i.test(base)
        ? base
        : `${base}.${info.extension}`
      : `${columnName.toLowerCase()}_${row + 1}.${info.extension}`;
    await saveBlob(bytes, info, name);
  };
  const openWith = () => {
    if (!info) return;
    backend
      .openCellFile(resultId, row, column, info.extension)
      .catch((error: unknown) => notify.error(t('workspace.blob.openFailed'), error));
  };
  const copy = (anchor: HTMLElement) =>
    bytes &&
    openMenuBelow(anchor, [
      {
        label: t('workspace.blob.copyHex'),
        onClick: () =>
          void navigator.clipboard
            .writeText(hexText(bytes))
            .then(() => notify.flash(t('workspace.blob.copied'))),
      },
      {
        label: t('workspace.blob.copyBase64'),
        onClick: () =>
          void navigator.clipboard
            .writeText(toBase64(bytes))
            .then(() => notify.flash(t('workspace.blob.copied'))),
      },
      info?.text && {
        label: t('workspace.blob.copyText'),
        onClick: () =>
          void navigator.clipboard
            .writeText(decodeText(bytes, usedEncoding))
            .then(() => notify.flash(t('workspace.blob.copied'))),
      },
    ]);

  return (
    <Modal
      open
      onClose={onClose}
      title={t('workspace.blob.title', { column: columnName, row: row + 1 })}
      icon={info ? <BlobIcon family={blobFamily(info.kind)} size={18} /> : <Binary size={18} />}
      width={880}
      className="blob-viewer"
      footer={
        <>
          <span className="faint blob-meta">
            {typeName}
            {bytes && info && (
              <>
                {' · '}
                {byteSize(bytes.length, currentLocale(), units)}
                {' · '}
                {t(`workspace.blob.kinds.${info.kind}`)}
              </>
            )}
          </span>
          <span className="grow" />
          {info && OPENABLE.has(info.extension) && !!bytes?.length && (
            <button type="button" className="btn" onClick={openWith}>
              <ExternalLink size={14} /> {t('workspace.blob.openWith')}
            </button>
          )}
          <button
            type="button"
            className="btn"
            disabled={!bytes?.length}
            onClick={(e) => copy(e.currentTarget)}
          >
            <Copy size={14} /> {t('workspace.blob.copy')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!bytes?.length}
            onClick={() => void save()}
          >
            <Download size={14} /> {t('workspace.blob.save')}
          </button>
        </>
      }
    >
      {loaded.status === 'loading' ? (
        <div className="blob-state faint">
          <Spinner size={16} /> {t('workspace.blob.loading')}
        </div>
      ) : loaded.status === 'error' ? (
        <div className="blob-state error">
          <TriangleAlert size={16} />
          {/* Contenu trop lourd : seul l'aperçu a été gardé par le moteur. */}
          {t('workspace.blob.unavailable')} {errorText(loaded.error)}
        </div>
      ) : loaded.bytes.length === 0 ? (
        <Empty icon={<Binary size={26} />} title={t('workspace.blob.empty')} />
      ) : (
        <>
          <div className="blob-toolbar">
            <Segmented<View>
              value={shown}
              onChange={setView}
              options={[
                ...(documentView
                  ? [
                      {
                        value: 'document' as const,
                        label: (
                          <>
                            <ScrollText size={13} /> {t('workspace.blob.views.document')}
                          </>
                        ),
                      },
                    ]
                  : []),
                ...(loaded.info.image
                  ? [
                      {
                        value: 'preview' as const,
                        label: (
                          <>
                            <FileImage size={13} /> {t('workspace.blob.views.preview')}
                          </>
                        ),
                      },
                    ]
                  : []),
                {
                  value: 'text',
                  label: (
                    <>
                      <FileText size={13} /> {t('workspace.blob.views.text')}
                    </>
                  ),
                },
                {
                  value: 'hex',
                  label: (
                    <>
                      <Binary size={13} /> {t('workspace.blob.views.hex')}
                    </>
                  ),
                },
              ]}
            />
            {shown === 'text' && (
              <Select<TextEncoding>
                className="blob-encoding"
                value={usedEncoding}
                aria-label={t('workspace.blob.encoding')}
                options={ENCODINGS.map((value) => ({ value, label: value.toUpperCase() }))}
                onChange={setEncoding}
              />
            )}
          </div>
          <div className="blob-body">
            {shown === 'document' ? (
              <Suspense fallback={null}>
                <DocumentPreview bytes={loaded.bytes} kind={loaded.info.kind} />
              </Suspense>
            ) : shown === 'preview' ? (
              <ImagePreview bytes={loaded.bytes} info={loaded.info} />
            ) : shown === 'text' ? (
              <TextPreview bytes={loaded.bytes} info={loaded.info} encoding={usedEncoding} />
            ) : (
              <HexPreview bytes={loaded.bytes} />
            )}
          </div>
        </>
      )}
    </Modal>
  );
}

/** Zoom au plus et au moins de la visionneuse d'images (facteur). */
const ZOOM_MIN = 0.1;
const ZOOM_MAX = 8;

/**
 * Image affichée avec zoom (curseur, Ctrl + molette, « Ajuster », 100 %) et rotation
 * (curseur en degrés, quarts de tour). La boîte réservée suit l'image tournée : les barres de
 * défilement apparaissent dès qu'elle dépasse.
 */
function ImagePreview({ bytes, info }: { bytes: Uint8Array; info: BlobInfo }) {
  const t = useT();
  // Image en `data:` (la politique de sécurité de la fenêtre n'autorise que celles-là) ; un
  // SVG affiché dans <img> n'exécute aucun script.
  const src = useMemo(() => `data:${info.mime};base64,${toBase64(bytes)}`, [bytes, info.mime]);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  // `null` : ajustée à la place disponible (sans agrandir une petite image).
  const [zoom, setZoom] = useState<number | null>(null);
  const [rotation, setRotation] = useState(0);
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  const scroll = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setArea({ w: el.clientWidth - 32, h: el.clientHeight - 32 }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Boîte de l'image tournée (avant zoom).
  const radians = (rotation * Math.PI) / 180;
  const box = size && {
    w: size.w * Math.abs(Math.cos(radians)) + size.h * Math.abs(Math.sin(radians)),
    h: size.w * Math.abs(Math.sin(radians)) + size.h * Math.abs(Math.cos(radians)),
  };
  const fit = box && area ? Math.min(1, area.w / box.w, area.h / box.h) : 1;
  const scale = zoom ?? fit;
  const clamp = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
  const zoomBy = (factor: number) => setZoom(clamp(scale * factor));

  if (failed) return <div className="blob-state faint">{t('workspace.blob.badImage')}</div>;
  return (
    <>
      <div className="image-tools">
        <button
          type="button"
          className="icon-btn small"
          title={t('workspace.blob.zoomOut')}
          onClick={() => zoomBy(1 / 1.25)}
        >
          <ZoomOut size={14} />
        </button>
        <input
          type="range"
          className="image-slider"
          aria-label={t('workspace.blob.zoom')}
          min={Math.log(ZOOM_MIN)}
          max={Math.log(ZOOM_MAX)}
          step={0.01}
          value={Math.log(scale)}
          onChange={(e) => setZoom(clamp(Math.exp(Number(e.target.value))))}
        />
        <button
          type="button"
          className="icon-btn small"
          title={t('workspace.blob.zoomIn')}
          onClick={() => zoomBy(1.25)}
        >
          <ZoomIn size={14} />
        </button>
        <span className="image-value">{Math.round(scale * 100)} %</span>
        <button
          type="button"
          className={`btn small ghost${zoom === null ? ' active' : ''}`}
          onClick={() => setZoom(null)}
        >
          <Expand size={13} /> {t('workspace.blob.fit')}
        </button>
        <button type="button" className="btn small ghost" onClick={() => setZoom(1)}>
          100 %
        </button>
        <span className="image-separator" />
        <button
          type="button"
          className="icon-btn small"
          title={t('workspace.blob.rotateLeft')}
          onClick={() => setRotation((r) => (r + 270) % 360)}
        >
          <RotateCcw size={14} />
        </button>
        <input
          type="range"
          className="image-slider"
          aria-label={t('workspace.blob.rotation')}
          min={0}
          max={359}
          step={1}
          value={rotation}
          onChange={(e) => setRotation(Number(e.target.value))}
        />
        <button
          type="button"
          className="icon-btn small"
          title={t('workspace.blob.rotateRight')}
          onClick={() => setRotation((r) => (r + 90) % 360)}
        >
          <RotateCw size={14} />
        </button>
        <span className="image-value">{rotation}°</span>
      </div>
      <div
        className="blob-image"
        ref={scroll}
        onWheel={(e) => {
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
        }}
      >
        <div
          className="blob-image-frame"
          style={box ? { width: box.w * scale, height: box.h * scale } : undefined}
        >
          <img
            src={src}
            alt=""
            draggable={false}
            style={
              size
                ? {
                    width: size.w * scale,
                    height: size.h * scale,
                    transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                  }
                : undefined
            }
            onLoad={(e) =>
              setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
            }
            onError={() => setFailed(true)}
          />
        </div>
        {size && (
          <span className="blob-image-size faint">
            {size.w} × {size.h} px
          </span>
        )}
      </div>
    </>
  );
}

function TextPreview({
  bytes,
  info,
  encoding,
}: {
  bytes: Uint8Array;
  info: BlobInfo;
  encoding: TextEncoding;
}) {
  const t = useT();
  const cut = bytes.length > TEXT_LIMIT;
  const text = useMemo(
    () => prettyText(decodeText(cut ? bytes.subarray(0, TEXT_LIMIT) : bytes, encoding), info.kind),
    [bytes, cut, encoding, info.kind],
  );
  return (
    <>
      <Suspense fallback={<pre className="blob-text mono">{text}</pre>}>
        {/* Clé : un autre encodage recrée l'éditeur avec le nouveau texte. */}
        <CodeView key={encoding} text={text} language={languageOf(info.kind, text)} />
      </Suspense>
      {cut && <p className="faint blob-note">{t('workspace.blob.textCut')}</p>}
    </>
  );
}

/** Vidage hexadécimal virtualisé : seules les lignes visibles sont dessinées. */
function HexPreview({ bytes }: { bytes: Uint8Array }) {
  const scroll = useRef<HTMLDivElement>(null);
  const count = Math.ceil(bytes.length / HEX_WIDTH);
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtual = useVirtualizer({
    count,
    getScrollElement: () => scroll.current,
    estimateSize: () => 20,
    overscan: 20,
  });
  return (
    <div className="blob-hex mono" ref={scroll}>
      <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
        {virtual.getVirtualItems().map((item) => {
          const line = hexLine(bytes, item.index);
          return (
            <div
              key={item.index}
              className="blob-hex-line"
              style={{ transform: `translateY(${item.start}px)` }}
            >
              <span className="blob-hex-offset">{line.offset}</span>
              <span className="blob-hex-bytes">{line.hex}</span>
              <span className="blob-hex-ascii">{line.ascii}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
