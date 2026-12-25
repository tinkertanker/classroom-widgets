import React, { useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { zIndex } from '@shared/utils/styles';
import { isTypingTarget } from '../widgets/shared/utils/keyboard';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useDrawingStore } from './drawingStore';
import DrawingCanvas, { type DrawingCanvasHandle } from './DrawingCanvas';
import DrawingPalette, { BASE_SHORTCUTS, drawingKeyAction, stepSize } from './DrawingPalette';

const SHORTCUTS: [string, string][] = [
  ...BASE_SHORTCUTS.slice(0, 10),
  ['W', 'Show or hide widgets'],
  ...BASE_SHORTCUTS.slice(10),
  ['Esc', 'Stop drawing']
];

const DrawingOverlay: React.FC = () => {
  // Closed, the layer only shows the ink, and clicks pass through to widgets.
  const { isOpen: editing, tool, color, size, shapes, past, future } = useDrawingStore();
  const { setTool, setColor, setSize, commit, undo, redo } = useDrawingStore.getState();
  const dark = useWorkspaceStore((state) => state.theme === 'dark');
  const [showHelp, setShowHelp] = useState(false);
  const canvasRef = useRef<DrawingCanvasHandle>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  // Undo, redo and clear wait until the stroke or erase in progress ends;
  // otherwise releasing it would commit the shapes from before the edit.
  const gestureActive = () => canvasRef.current?.isDrawing() ?? false;

  // The ink covers the widgets, so they leave the tab order while drawing and
  // focus moves to the palette; the top controls stay usable. Focus returns
  // to where it was when drawing closes, or to Draw on screen if that control
  // has gone.
  useEffect(() => {
    if (!editing) return;
    const board = document.querySelector('[data-board-area]');
    const coverBoard = board !== null && !board.hasAttribute('inert');
    if (coverBoard) board.setAttribute('inert', '');
    const previous = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null;
    toolbarRef.current?.focus();

    // Pasting would otherwise add a widget to the board underneath.
    const blockPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('paste', blockPaste, true);

    return () => {
      window.removeEventListener('paste', blockPaste, true);
      if (coverBoard) board.removeAttribute('inert');
      // The layer can stay mounted to show the ink, so the shortcut list
      // closes with the palette. The canvas ends its own stroke.
      setShowHelp(false);
      if (!previous) return;
      const target = previous.isConnected
        ? previous
        : document.querySelector<HTMLElement>('button[aria-label="Draw on screen"]');
      target?.focus({ preventScroll: true });
    };
  }, [editing]);

  // Every key goes to the drawing layer first, so widget shortcuts underneath
  // (sound effect numbers, Snake arrows, Cmd+K) stay quiet while it is open.
  useEffect(() => {
    if (!editing) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || isTypingTarget(e.target)) return;
      // An open top-bar menu (workspaces, volume) closes before drawing does.
      if (e.key === 'Escape' && document.querySelector('[data-dashboard-chrome] [aria-expanded="true"]')) return;
      e.stopImmediatePropagation();
      const store = useDrawingStore.getState();
      let handled = true;

      if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (gestureActive()) canvasRef.current?.cancel();
        else if (showHelp) setShowHelp(false);
        else store.setOpen(false);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'w') {
        store.toggleWidgets();
      } else {
        const action = drawingKeyAction(e);
        if (!action) handled = false;
        else if (action.type === 'help') setShowHelp((open) => !open);
        else if (action.type === 'tool') store.setTool(action.tool);
        else if (action.type === 'color') store.setColor(action.color);
        else if (action.type === 'size') store.setSize(stepSize(store.size, action.direction));
        else if (!gestureActive()) {
          if (action.type === 'undo') store.undo();
          else if (action.type === 'redo') store.redo();
          else if (store.shapes.length > 0) store.commit([]);
        }
      }

      if (handled) e.preventDefault();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [editing, showHelp]);

  return (
    <div
      className={clsx('fixed inset-0', zIndex.drawing, !editing && 'pointer-events-none')}
      data-testid="drawing-layer"
      data-editing={editing}
    >
      <DrawingCanvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full"
        shapes={shapes}
        onCommit={commit}
        tool={tool}
        color={color}
        size={size}
        editing={editing}
        dark={dark}
        onGestureStart={() => setShowHelp(false)}
      />

      {/* The palette takes the widget bar's place at the bottom, and wraps on
          narrow screens. Draw, Widgets and Ink live together in the top bar. */}
      {editing && (
        <div className="pointer-events-none absolute inset-x-2 bottom-3 flex justify-center select-none">
          <DrawingPalette
            ref={toolbarRef}
            tool={tool}
            color={color}
            size={size}
            dark={dark}
            onTool={setTool}
            onColor={setColor}
            onSize={setSize}
            canUndo={past.length > 0}
            canRedo={future.length > 0}
            canClear={shapes.length > 0}
            onUndo={() => { if (!gestureActive()) undo(); }}
            onRedo={() => { if (!gestureActive()) redo(); }}
            onClear={() => { if (!gestureActive()) commit([]); }}
            showHelp={showHelp}
            onToggleHelp={() => setShowHelp((open) => !open)}
            shortcuts={SHORTCUTS}
            helpPlacement="above"
          />
        </div>
      )}
    </div>
  );
};

export default DrawingOverlay;
