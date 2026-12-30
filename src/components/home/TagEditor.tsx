import { AnimatePresence, motion } from 'motion/react';
import { Tags } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { tagCounts } from '../../lib/connectionList';
import { setConnectionTags, useConnections } from '../../store/connections';
import { closeTagEditor, useTagEditor } from '../../store/tagEditor';
import { TagInput } from './Tags';
import { useSoftKeyboard, visibleBottom, visibleTop } from '../../store/softKeyboard';

/**
 * Étiquettes d'une connexion modifiées sur place (accueil) : petite fenêtre flottante sous
 * la cellule ou la tuile, enregistrée à chaque ajout ou retrait. Clic à côté ou Échap ferme.
 */
export function TagEditor() {
  const t = useT();
  const connectionId = useTagEditor((s) => s.connectionId);
  const anchor = useTagEditor((s) => s.anchor);
  const list = useConnections((s) => s.list);
  const connection = list.find((c) => c.id === connectionId);
  const suggestions = useMemo(() => tagCounts(list).map((x) => x.tag), [list]);
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  // Clavier à l'écran ouvert sous la carte : replacée au-dessus.
  const covered = useSoftKeyboard((x) => x.covered);
  // Placée sous l'élément, ou au-dessus faute de place, gardée dans la fenêtre.
  useLayoutEffect(() => {
    if (!anchor || !panel.current) return;
    // Tailles sans l'animation d'ouverture (offset*, pas getBoundingClientRect).
    const width = panel.current.offsetWidth;
    const height = panel.current.offsetHeight;
    const below = anchor.bottom + 6;
    setPlace({
      left: Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8)),
      top:
        below + height > visibleBottom() - 8
          ? Math.max(visibleTop() + 8, anchor.top - height - 6)
          : below,
    });
  }, [anchor, connectionId, covered]);

  // Focus une fois placée (un champ encore masqué ne peut pas le prendre).
  useEffect(() => {
    if (place) panel.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [place]);

  useEffect(() => {
    if (!connectionId) return;
    const away = (e: MouseEvent) => {
      const target = e.target as Element;
      // Les suggestions s'ouvrent dans un portail : un clic dedans ne ferme pas.
      if (panel.current?.contains(target) || target.closest?.('.select-popover')) return;
      closeTagEditor();
    };
    window.addEventListener('mousedown', away, true);
    return () => window.removeEventListener('mousedown', away, true);
  }, [connectionId]);

  return createPortal(
    <AnimatePresence>
      {connection && anchor && (
        <motion.div
          ref={panel}
          className="tag-editor"
          role="dialog"
          aria-label={t('home.tags.editTitle', { name: connection.name })}
          style={{
            left: place?.left ?? anchor.left,
            top: place?.top ?? anchor.bottom + 6,
            visibility: place ? 'visible' : 'hidden',
          }}
          initial={{ opacity: 0, y: -4, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.08 } }}
          transition={{ duration: 0.12 }}
          onKeyDown={(e) => {
            // Échap : la liste de suggestions ouverte se ferme d'abord (elle l'arrête).
            if (e.key === 'Escape' && !e.defaultPrevented) closeTagEditor();
          }}
        >
          <div className="tag-editor-title">
            <Tags size={14} />
            <span className="ellipsis">{t('home.tags.editTitle', { name: connection.name })}</span>
          </div>
          <TagInput
            tags={connection.tags ?? []}
            suggestions={suggestions}
            onChange={(tags) => void setConnectionTags(connection.id, tags)}
          />
          <span className="faint tag-editor-help">{t('home.tags.help')}</span>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
