// A resizable board to draw on, white or black. Its ink is saved with the
// widget, so it survives reloads and desktop restarts; tools and undo history
// belong to this board only and are not saved.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import DrawingCanvas, { type DrawingCanvasHandle } from '../../drawing/DrawingCanvas';
import DrawingPalette, { BASE_SHORTCUTS, drawingKeyAction, stepSize } from '../../drawing/DrawingPalette';
import { DRAWING_COLORS, DRAWING_SIZES, useDrawingStore, type DrawingShape, type DrawingTool } from '../../drawing/drawingStore';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { isTypingTarget } from '../shared/utils/keyboard';
import { useWidgetState } from '@shared/hooks/useWidgetState';

export type BoardColour = 'white' | 'black';

export interface WhiteboardState {
  shapes?: DrawingShape[];
  /** Unset until the teacher picks one; the board then follows the theme. */
  board?: BoardColour;
}

interface WhiteboardProps {
  savedState?: WhiteboardState;
  onStateChange?: (state: WhiteboardState) => void;
  isActive?: boolean;
  /** The dashboard's theme, given to desktop panels. */
  renderTheme?: 'light' | 'dark';
  /** Desktop panels move by their native title bar, so they need no grip. */
  isCompactPanel?: boolean;
}

const BOARD_BACKGROUNDS: Record<BoardColour, string> = {
  white: '#ffffff',
  // Chalkboard green-black.
  black: '#1f2a24'
};

const SHORTCUTS: [string, string][] = [
  ...BASE_SHORTCUTS,
  ['B', 'Whiteboard or blackboard']
];

const EMPTY: DrawingShape[] = [];

// Ink is saved in the one localStorage record every widget shares, so a board
// stops taking new strokes at 30,000 points (about 0.5 MB of freehand ink)
// rather than letting the record outgrow the browser's quota, which would
// stop all saving.
const INK_POINT_BUDGET = 30_000;
const pointCount = (shapes: DrawingShape[]) => shapes.reduce((total, shape) => total + shape.points.length, 0);
const INITIAL_STATE: WhiteboardState = {};

const Whiteboard: React.FC<WhiteboardProps> = ({ savedState, onStateChange, isActive = false, renderTheme, isCompactPanel = false }) => {
  const workspaceTheme = useWorkspaceStore((state) => state.theme);
  const themeBoard: BoardColour = (renderTheme ?? workspaceTheme) === 'dark' ? 'black' : 'white';
  // A local copy, so ink shows at once even where the host echoes state back
  // late (desktop panels), and a second stroke never builds on a stale list.
  const { state, updateState } = useWidgetState<WhiteboardState>({ initialState: INITIAL_STATE, savedState, onStateChange });
  const shapes = state.shapes ?? EMPTY;
  const board = state.board ?? themeBoard;
  const blackboard = board === 'black';
  const [tool, setTool] = useState<DrawingTool>('pen');
  const [color, setColorValue] = useState<string>(DRAWING_COLORS[0].value);
  const [size, setSize] = useState<number>(DRAWING_SIZES[1].value);
  const [showHelp, setShowHelp] = useState(false);
  // The ink a stroke was refused on for lack of room; any change to the ink,
  // such as an erase or undo, may make room again and hides the message.
  const [refusedOn, setRefusedOn] = useState<DrawingShape[] | null>(null);
  const full = refusedOn === shapes;
  const [past, setPast] = useState<DrawingShape[][]>([]);
  const [future, setFuture] = useState<DrawingShape[][]>([]);
  const canvasRef = useRef<DrawingCanvasHandle>(null);
  // Undo, redo and clear wait until the stroke or erase in progress ends.
  const gestureActive = () => canvasRef.current?.isDrawing() ?? false;

  // The latest values, for the key handler and for history steps made from it.
  const latest = useRef({ shapes, board, size, past, future, showHelp });
  latest.current = { shapes, board, size, past, future, showHelp };

  const commit = useCallback((next: DrawingShape[]) => {
    const current = latest.current.shapes;
    if (next === current) return;
    const nextPoints = pointCount(next);
    if (nextPoints > INK_POINT_BUDGET && nextPoints > pointCount(current)) {
      setRefusedOn(current);
      return;
    }
    setPast((steps) => [...steps, current]);
    setFuture([]);
    updateState({ shapes: next });
  }, [updateState]);

  const undo = useCallback(() => {
    const { past: steps, shapes: current } = latest.current;
    const previous = steps[steps.length - 1];
    if (!previous || gestureActive()) return;
    setPast(steps.slice(0, -1));
    setFuture((later) => [current, ...later]);
    updateState({ shapes: previous });
  }, [updateState]);

  const redo = useCallback(() => {
    const { future: later, shapes: current } = latest.current;
    const [next, ...rest] = later;
    if (!next || gestureActive()) return;
    setFuture(rest);
    setPast((steps) => [...steps, current]);
    updateState({ shapes: next });
  }, [updateState]);

  const clear = useCallback(() => {
    if (!gestureActive() && latest.current.shapes.length > 0) commit([]);
  }, [commit]);

  const toggleBoard = useCallback(() => {
    updateState({ board: latest.current.board === 'black' ? 'white' : 'black' });
  }, [updateState]);

  // Picking a colour while erasing means the teacher wants to draw again.
  const setColor = useCallback((value: string) => {
    setColorValue(value);
    setTool((current) => current === 'eraser' ? 'pen' : current);
  }, []);

  // Shortcuts work only while this board is the focused widget, so its keys
  // never reach other widgets (such as Sound Effects' number keys).
  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || isTypingTarget(e.target)) return;
      // Dialogs and the full-screen drawing layer handle their own keys.
      if (document.querySelector('[role="dialog"]') || useDrawingStore.getState().isOpen) return;

      if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (gestureActive()) canvasRef.current?.cancel();
        else if (latest.current.showHelp) setShowHelp(false);
        else return;
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'b') {
        toggleBoard();
      } else {
        const action = drawingKeyAction(e);
        if (!action) return;
        if (action.type === 'help') setShowHelp((open) => !open);
        else if (action.type === 'tool') setTool(action.tool);
        else if (action.type === 'color') setColor(action.color);
        else if (action.type === 'size') setSize(stepSize(latest.current.size, action.direction));
        else if (action.type === 'undo') undo();
        else if (action.type === 'redo') redo();
        else clear();
      }
      e.preventDefault();
      // Undo and redo chords still reach the app, which watches every
      // Cmd/Ctrl chord so two quick undos never count as a double-Cmd press
      // (which starts voice control). Nothing else acts on them.
      if (!(e.metaKey || e.ctrlKey)) e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isActive, toggleBoard, setColor, undo, redo, clear]);

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden rounded-lg shadow-md"
      // A size container, so the shortcut list fits the board's height.
      style={{ backgroundColor: BOARD_BACKGROUNDS[board], containerType: 'size' }}
      data-board={board}
    >
      {/* The canvas fills the widget, so on the board the grip moves it. */}
      {!isCompactPanel && (
        <div className="flex h-4 shrink-0 cursor-grab items-center justify-center" title="Drag to move" data-testid="whiteboard-grip">
          <span className="block h-1 w-10 rounded-full bg-warm-gray-400/60" aria-hidden="true" />
        </div>
      )}
      <div className={clsx('relative z-10 flex shrink-0 justify-center px-2', isCompactPanel && 'pt-2')}>
        <DrawingPalette
          compact
          tool={tool}
          color={color}
          size={size}
          dark={blackboard}
          onTool={setTool}
          onColor={setColor}
          onSize={setSize}
          canUndo={past.length > 0}
          canRedo={future.length > 0}
          canClear={shapes.length > 0}
          onUndo={undo}
          onRedo={redo}
          onClear={clear}
          showHelp={showHelp}
          onToggleHelp={() => setShowHelp((open) => !open)}
          shortcuts={SHORTCUTS}
          helpPlacement="below"
          className="cursor-default"
        >
          <button
            type="button"
            className="flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-warm-gray-700 hover:bg-warm-gray-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sage-500 dark:text-warm-gray-200 dark:hover:bg-warm-gray-700"
            title="Whiteboard or blackboard (B)"
            aria-label={`Board: ${blackboard ? 'Blackboard' : 'Whiteboard'}`}
            onClick={toggleBoard}
          >
            <span
              // The board a click switches to.
              className="block h-4 w-4 rounded border border-warm-gray-400"
              style={{ backgroundColor: BOARD_BACKGROUNDS[blackboard ? 'white' : 'black'] }}
            />
          </button>
        </DrawingPalette>
      </div>
      <DrawingCanvas
        ref={canvasRef}
        className="no-drag min-h-0 w-full flex-1"
        shapes={shapes}
        onCommit={commit}
        tool={tool}
        color={color}
        size={size}
        editing
        dark={blackboard}
        onGestureStart={() => setShowHelp(false)}
        // Points under a pixel apart add nothing visible but would be saved.
        minPointGap={1}
      />
      {full && (
        <p
          role="status"
          className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit max-w-[90%] rounded-md bg-warm-gray-800/90 px-3 py-1.5 text-center text-xs text-white"
        >
          This board is full. Erase or clear some ink, or open another whiteboard.
        </p>
      )}
    </div>
  );
};

export default Whiteboard;
