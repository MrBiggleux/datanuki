import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ClipboardCopy, Copy, Rows3, Columns3, Code } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { hasMod, shortcutText } from '../../lib/shortcuts';
import { cellText, sqlLiteral, toTsv } from '../../lib/format';
import type { CellValue, ColumnMeta, Row } from '../../lib/types';
import { ROW_HEIGHTS, useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { openMenu } from '../Menu';

type Sort = { column: number; dir: 'asc' | 'desc' } | null;

const NUMBER_WIDTH = 52;
const MIN_WIDTH = 64;
const MAX_WIDTH = 440;

/** Largeur de départ d'une colonne : en-tête et premières valeurs. */
function initialWidths(columns: ColumnMeta[], rows: Row[], charWidth: number) {
  return columns.map((column, i) => {
    // En-tête : nom (police de l'interface, un peu plus large) et type en petit.
    let longest = Math.ceil(column.name.length * 1.1 + column.typeName.length * 0.85) + 3;
    for (const row of rows.slice(0, 120)) {
      const value = row[i];
      const length = value === null ? 4 : String(value).length;
      if (length > longest) longest = length;
    }
    return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, longest * charWidth + 22)));
  });
}

function compare(a: CellValue, b: CellValue): number {
  if (a === b) return 0;
  // NULL toujours à la fin.
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const na = Number(a);
  const nb = Number(b);
  if (
    typeof a === 'string' &&
    typeof b === 'string' &&
    a.trim() !== '' &&
    !Number.isNaN(na) &&
    !Number.isNaN(nb)
  )
    return na - nb;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

/**
 * Grille de résultats : lignes virtualisées (seules les lignes visibles sont dessinées),
 * colonnes redimensionnables, tri, sélection d'une cellule au clavier et copie.
 */
export const ResultGrid = memo(function ResultGrid({
  columns,
  rows,
  tableName,
}: {
  columns: ColumnMeta[];
  rows: Row[];
  /** Nom de table pour « Copier en INSERT ». */
  tableName: string;
}) {
  const t = useT();
  const density = useSettings((s) => s.density);
  const codeSize = useSettings((s) => s.codeSize);
  const rowHeight = ROW_HEIGHTS[density];
  const scrollRef = useRef<HTMLDivElement>(null);
  const [sort, setSort] = useState<Sort>(null);
  const [selected, setSelected] = useState<{ row: number; col: number } | null>(null);
  const [widths, setWidths] = useState(() => initialWidths(columns, rows, codeSize * 0.62));

  // Nouveau résultat (autres colonnes) : largeurs recalculées, tri et sélection remis à zéro.
  const signature = columns.map((c) => c.name).join('\u0001');
  const [lastSignature, setLastSignature] = useState(signature);
  if (signature !== lastSignature) {
    // Astuce React : mettre l'état à jour pendant le rendu évite un rendu de plus qu'avec un effet.
    setLastSignature(signature);
    setWidths(initialWidths(columns, rows, codeSize * 0.62));
    setSort(null);
    setSelected(null);
  }

  const order = useMemo(() => {
    const indexes = rows.map((_, i) => i);
    if (!sort) return indexes;
    const sign = sort.dir === 'asc' ? 1 : -1;
    return indexes.sort((a, b) => sign * compare(rows[a][sort.column], rows[b][sort.column]));
  }, [rows, sort]);

  const virtualizer = useVirtualizer({
    count: order.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 20,
  });
  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, virtualizer]);

  const totalWidth = NUMBER_WIDTH + widths.reduce((a, b) => a + b, 0);
  const rowAt = (visual: number) => rows[order[visual]];

  const copy = (text: string, what: string) => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('common.copied', { what }));
  };
  const copyRow = (visual: number) =>
    copy(toTsv(null, [rowAt(visual)]), t('workspace.results.copyRow'));
  const copyColumn = (col: number) =>
    copy(order.map((i) => cellText(rows[i][col])).join('\n'), columns[col].name);
  const copyAll = () =>
    copy(
      toTsv(
        columns.map((c) => c.name),
        order.map((i) => rows[i]),
      ),
      t('common.rows', { count: rows.length }),
    );
  const copyInsert = (visual: number) => {
    const names = columns.map((c) => c.name).join(', ');
    const values = rowAt(visual).map(sqlLiteral).join(', ');
    copy(`INSERT INTO ${tableName} (${names}) VALUES (${values});`, 'INSERT');
  };

  const cellMenu = (e: React.MouseEvent, visual: number, col: number) => {
    setSelected({ row: visual, col });
    openMenu(e, [
      {
        label: t('workspace.results.copyCell'),
        icon: <Copy size={15} />,
        shortcut: shortcutText('copy', t),
        onClick: () => copy(cellText(rowAt(visual)[col]), t('workspace.results.value')),
      },
      {
        label: t('workspace.results.copyRow'),
        icon: <Rows3 size={15} />,
        onClick: () => copyRow(visual),
      },
      {
        label: t('workspace.results.copyColumn'),
        icon: <Columns3 size={15} />,
        onClick: () => copyColumn(col),
      },
      {
        label: t('workspace.results.copyInsert'),
        icon: <Code size={15} />,
        onClick: () => copyInsert(visual),
      },
      '-',
      {
        label: t('workspace.results.copyAll'),
        icon: <ClipboardCopy size={15} />,
        onClick: copyAll,
      },
    ]);
  };

  const toggleSort = (col: number) =>
    setSort((s) =>
      s?.column !== col
        ? { column: col, dir: 'asc' }
        : s.dir === 'asc'
          ? { column: col, dir: 'desc' }
          : null,
    );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!selected) return;
    const move = (row: number, col: number) => {
      const next = {
        row: Math.max(0, Math.min(order.length - 1, row)),
        col: Math.max(0, Math.min(columns.length - 1, col)),
      };
      setSelected(next);
      virtualizer.scrollToIndex(next.row, { align: 'auto' });
      e.preventDefault();
    };
    const page = Math.max(1, Math.floor((scrollRef.current?.clientHeight ?? 300) / rowHeight) - 1);
    switch (e.key) {
      case 'ArrowDown':
        return move(selected.row + 1, selected.col);
      case 'ArrowUp':
        return move(selected.row - 1, selected.col);
      case 'ArrowRight':
      case 'Tab':
        return move(selected.row, selected.col + 1);
      case 'ArrowLeft':
        return move(selected.row, selected.col - 1);
      case 'PageDown':
        return move(selected.row + page, selected.col);
      case 'PageUp':
        return move(selected.row - page, selected.col);
      case 'Home':
        return move(hasMod(e) ? 0 : selected.row, 0);
      case 'End':
        return move(hasMod(e) ? order.length - 1 : selected.row, columns.length - 1);
    }
    if (hasMod(e) && e.key === 'c') {
      e.preventDefault();
      copy(cellText(rowAt(selected.row)[selected.col]), t('workspace.results.value'));
    }
    if (hasMod(e) && e.key === 'a') {
      e.preventDefault();
      copyAll();
    }
  };

  const resize = (col: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const start = e.clientX;
    const initial = widths[col];
    const onMove = (m: PointerEvent) =>
      setWidths((w) =>
        w.map((x, i) => (i === col ? Math.max(40, initial + m.clientX - start) : x)),
      );
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.classList.remove('resizing-x');
    };
    document.body.classList.add('resizing-x');
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="result-grid" ref={scrollRef} tabIndex={0} onKeyDown={onKeyDown}>
      <div className="grid-header" style={{ width: totalWidth, height: rowHeight + 4 }}>
        <div className="grid-cell grid-number" style={{ width: NUMBER_WIDTH }}>
          {t('workspace.results.rowNumber')}
        </div>
        {columns.map((column, col) => (
          <div
            key={col}
            className={`grid-cell grid-head kind-${column.kind}`}
            style={{ width: widths[col] }}
            title={`${column.name} · ${column.typeName}`}
            onClick={() => toggleSort(col)}
            onContextMenu={(e) =>
              openMenu(e, [
                {
                  label: t('workspace.results.sortAsc'),
                  icon: <ArrowUp size={15} />,
                  onClick: () => setSort({ column: col, dir: 'asc' }),
                },
                {
                  label: t('workspace.results.sortDesc'),
                  icon: <ArrowDown size={15} />,
                  onClick: () => setSort({ column: col, dir: 'desc' }),
                },
                sort && { label: t('workspace.results.sortNone'), onClick: () => setSort(null) },
                '-',
                {
                  label: t('workspace.results.copyColumn'),
                  icon: <Columns3 size={15} />,
                  onClick: () => copyColumn(col),
                },
              ])
            }
          >
            <span className="ellipsis">{column.name}</span>
            <span className="grid-type">{column.typeName.toLowerCase()}</span>
            {sort?.column === col &&
              (sort.dir === 'asc' ? (
                <ArrowUp size={12} className="grid-sort" />
              ) : (
                <ArrowDown size={12} className="grid-sort" />
              ))}
            <span
              className="grid-resizer"
              onPointerDown={(e) => resize(col, e)}
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        ))}
      </div>
      <div style={{ height: virtualizer.getTotalSize(), width: totalWidth, position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rowAt(item.index);
          return (
            <div
              key={item.key}
              className={`grid-row${item.index % 2 ? ' odd' : ''}`}
              style={{
                transform: `translateY(${item.start}px)`,
                height: rowHeight,
                width: totalWidth,
              }}
            >
              <div className="grid-cell grid-number" style={{ width: NUMBER_WIDTH }}>
                {order[item.index] + 1}
              </div>
              {row.map((value, col) => (
                <Cell
                  key={col}
                  value={value}
                  kind={columns[col]?.kind ?? 'other'}
                  width={widths[col]}
                  selected={selected?.row === item.index && selected.col === col}
                  onSelect={() => setSelected({ row: item.index, col })}
                  onMenu={(e) => cellMenu(e, item.index, col)}
                />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
});

function Cell({
  value,
  kind,
  width,
  selected,
  onSelect,
  onMenu,
}: {
  value: CellValue;
  kind: ColumnMeta['kind'];
  width: number;
  selected: boolean;
  onSelect: () => void;
  onMenu: (e: React.MouseEvent) => void;
}) {
  const text =
    value === null
      ? 'NULL'
      : typeof value === 'boolean'
        ? value
          ? 'true'
          : 'false'
        : String(value);
  const long = text.length * 7 > width;
  return (
    <div
      className={`grid-cell kind-${kind}${value === null ? ' null' : ''}${selected ? ' selected' : ''}${typeof value === 'boolean' ? ` bool-${value}` : ''}`}
      style={{ width }}
      title={long ? text.slice(0, 2000) : undefined}
      onMouseDown={onSelect}
      onContextMenu={onMenu}
    >
      {text.length > 500 ? `${text.slice(0, 500)}…` : text}
    </div>
  );
}
