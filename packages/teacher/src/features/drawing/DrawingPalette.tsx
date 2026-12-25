// Tools, colours, sizes and history buttons shared by the drawing layer and
// the Whiteboard widget, plus the keys both understand.
import React, { forwardRef } from 'react';
import { clsx } from 'clsx';
import {
  FaPen, FaHighlighter, FaMinus, FaArrowRightLong, FaRegSquare, FaRegCircle, FaEraser,
  FaRotateLeft, FaRotateRight, FaTrashCan, FaKeyboard
} from 'react-icons/fa6';
import { dropdownContainer } from '@shared/utils/styles';
import { DRAWING_COLORS, DRAWING_SIZES, type DrawingTool } from './drawingStore';
import { DARK_SWAPS, inkColour } from './DrawingCanvas';

export const TOOLS: { tool: DrawingTool; label: string; keys: string[]; icon: React.ComponentType<{ className?: string }> }[] = [
  { tool: 'pen', label: 'Pen', keys: ['P', 'D'], icon: FaPen },
  { tool: 'highlighter', label: 'Highlighter', keys: ['H'], icon: FaHighlighter },
  { tool: 'line', label: 'Line', keys: ['L'], icon: FaMinus },
  { tool: 'arrow', label: 'Arrow', keys: ['A'], icon: FaArrowRightLong },
  { tool: 'rectangle', label: 'Rectangle', keys: ['R'], icon: FaRegSquare },
  { tool: 'ellipse', label: 'Oval', keys: ['O'], icon: FaRegCircle },
  { tool: 'eraser', label: 'Eraser', keys: ['E'], icon: FaEraser }
];

/** Shortcuts every drawing surface has; each surface adds its own. */
export const BASE_SHORTCUTS: [string, string][] = [
  ['P or D', 'Pen'],
  ['H', 'Highlighter'],
  ['L', 'Line'],
  ['A', 'Arrow'],
  ['R', 'Rectangle'],
  ['O', 'Oval'],
  ['E', 'Eraser'],
  ['1 – 8', 'Colour'],
  ['[ and ]', 'Thinner or thicker'],
  ['Shift + drag', 'Straight lines, squares, circles'],
  ['⌘/Ctrl + Z', 'Undo'],
  ['⌘/Ctrl + Shift + Z', 'Redo'],
  ['Delete', 'Clear everything'],
  ['?', 'Show or hide shortcuts']
];

export type DrawingKeyAction =
  | { type: 'undo' | 'redo' | 'clear' | 'help' }
  | { type: 'tool'; tool: DrawingTool }
  | { type: 'color'; color: string }
  | { type: 'size'; direction: 1 | -1 };

/** The drawing action a key press asks for, or null for keys drawing ignores. */
export function drawingKeyAction(e: KeyboardEvent): DrawingKeyAction | null {
  const mod = e.metaKey || e.ctrlKey;
  const key = e.key.toLowerCase();
  if (mod && key === 'z') return { type: e.shiftKey ? 'redo' : 'undo' };
  if (mod && key === 'y') return { type: 'redo' };
  if (mod || e.altKey) return null;
  if (e.key === '?') return { type: 'help' };
  if (e.key === 'Delete' || e.key === 'Backspace') return { type: 'clear' };
  if (e.key === '[' || e.key === '-') return { type: 'size', direction: -1 };
  if (e.key === ']' || e.key === '=' || e.key === '+') return { type: 'size', direction: 1 };
  if (/^[1-8]$/.test(e.key)) return { type: 'color', color: DRAWING_COLORS[Number(e.key) - 1].value };
  const match = TOOLS.find((entry) => entry.keys.some((k) => k.toLowerCase() === key));
  return match ? { type: 'tool', tool: match.tool } : null;
}

export function stepSize(size: number, direction: 1 | -1) {
  const index = DRAWING_SIZES.findIndex((option) => option.value === size);
  const next = Math.min(DRAWING_SIZES.length - 1, Math.max(0, index + direction));
  return DRAWING_SIZES[next].value;
}

interface DrawingPaletteProps {
  tool: DrawingTool;
  color: string;
  size: number;
  /** Swaps black and white swatches for a dark board. */
  dark: boolean;
  onTool: (tool: DrawingTool) => void;
  onColor: (color: string) => void;
  onSize: (size: number) => void;
  canUndo: boolean;
  canRedo: boolean;
  canClear: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  showHelp: boolean;
  onToggleHelp: () => void;
  shortcuts: [string, string][];
  /** Smaller buttons for a palette inside a widget. */
  compact?: boolean;
  /** Where the shortcut list opens. */
  helpPlacement: 'above' | 'below';
  className?: string;
  /** Surface-specific buttons, shown before the history buttons. */
  children?: React.ReactNode;
}

const DrawingPalette = forwardRef<HTMLDivElement, DrawingPaletteProps>(function DrawingPalette({
  tool, color, size, dark, onTool, onColor, onSize,
  canUndo, canRedo, canClear, onUndo, onRedo, onClear,
  showHelp, onToggleHelp, shortcuts, compact = false, helpPlacement, className, children
}, ref) {
  const button = (active: boolean) => clsx(
    'flex items-center justify-center rounded-md transition-colors',
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-sage-500',
    compact ? 'h-7 w-7' : 'h-9 w-9',
    active
      ? 'bg-sage-500 text-white'
      : 'text-warm-gray-700 hover:bg-warm-gray-200 dark:text-warm-gray-200 dark:hover:bg-warm-gray-700'
  );
  const icon = compact ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const divider = <div className={clsx('mx-1 w-px bg-warm-gray-300 dark:bg-warm-gray-600', compact ? 'h-5' : 'h-6')} aria-hidden="true" />;

  return (
    <div className={clsx('relative max-w-full', className)}>
      <div
        ref={ref}
        tabIndex={-1}
        role="toolbar"
        aria-label="Drawing tools"
        className={clsx('pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-0.5 p-1 outline-none', dropdownContainer, !compact && 'shadow-lg')}
      >
        {TOOLS.map(({ tool: option, label, keys, icon: Icon }) => (
          <button
            key={option}
            type="button"
            className={button(tool === option)}
            title={`${label} (${keys.join(' or ')})`}
            aria-label={label}
            aria-pressed={tool === option}
            onClick={() => onTool(option)}
          >
            <Icon className={icon} />
          </button>
        ))}
        {divider}
        {DRAWING_COLORS.map(({ name, value }, index) => {
          const label = (dark && DARK_SWAPS[value]?.name) || name;
          return (
            <button
              key={value}
              type="button"
              className={clsx('flex items-center justify-center rounded-md hover:bg-warm-gray-200 dark:hover:bg-warm-gray-700', compact ? 'h-7 w-6' : 'h-9 w-7')}
              title={`${label} (${index + 1})`}
              aria-label={label}
              aria-pressed={color === value}
              onClick={() => onColor(value)}
            >
              <span
                className={clsx(
                  'block rounded-full border border-warm-gray-400/70',
                  compact ? 'h-4 w-4' : 'h-5 w-5',
                  color === value && 'ring-2 ring-sage-500 ring-offset-1 ring-offset-soft-white dark:ring-offset-warm-gray-800'
                )}
                style={{ backgroundColor: inkColour(value, dark) }}
              />
            </button>
          );
        })}
        {divider}
        {DRAWING_SIZES.map(({ name, value }) => (
          <button
            key={value}
            type="button"
            className={button(size === value)}
            title={`${name} ([ and ])`}
            aria-label={`${name} stroke`}
            aria-pressed={size === value}
            onClick={() => onSize(value)}
          >
            <span className="block rounded-full bg-current" style={{ width: 3 + value * (compact ? 0.45 : 0.6), height: 3 + value * (compact ? 0.45 : 0.6) }} />
          </button>
        ))}
        {divider}
        {children}
        <button type="button" className={button(false)} title="Undo (⌘/Ctrl+Z)" aria-label="Undo" disabled={!canUndo} onClick={onUndo}>
          <FaRotateLeft className={clsx(icon, !canUndo && 'opacity-30')} />
        </button>
        <button type="button" className={button(false)} title="Redo (⌘/Ctrl+Shift+Z)" aria-label="Redo" disabled={!canRedo} onClick={onRedo}>
          <FaRotateRight className={clsx(icon, !canRedo && 'opacity-30')} />
        </button>
        <button type="button" className={button(false)} title="Clear everything (Delete)" aria-label="Clear drawing" disabled={!canClear} onClick={onClear}>
          <FaTrashCan className={clsx(icon, !canClear && 'opacity-30')} />
        </button>
        <button
          type="button"
          className={button(showHelp)}
          title="Keyboard shortcuts (?)"
          aria-label="Keyboard shortcuts"
          aria-expanded={showHelp}
          onClick={onToggleHelp}
        >
          <FaKeyboard className={icon} />
        </button>
      </div>

      {showHelp && (
        <section
          aria-label="Drawing shortcuts"
          className={clsx(
            'pointer-events-auto absolute right-0 z-10 w-80 max-w-full overflow-y-auto p-3 text-sm text-warm-gray-800 dark:text-warm-gray-100',
            helpPlacement === 'above' ? 'bottom-full mb-2 max-h-[calc(100vh-6rem)]' : 'top-full mt-2 max-h-[calc(100cqh-8rem)]',
            dropdownContainer
          )}
        >
          <h2 className="mb-2 font-semibold">Keyboard shortcuts</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            {shortcuts.map(([keys, action]) => (
              <React.Fragment key={keys}>
                <dt><kbd className="rounded bg-warm-gray-200 px-1.5 py-0.5 font-mono text-xs dark:bg-warm-gray-700">{keys}</kbd></dt>
                <dd className="text-warm-gray-600 dark:text-warm-gray-300">{action}</dd>
              </React.Fragment>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
});

export default DrawingPalette;
