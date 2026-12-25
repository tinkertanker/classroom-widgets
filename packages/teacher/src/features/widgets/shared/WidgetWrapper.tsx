import React, { useCallback, useRef, useEffect, useLayoutEffect, memo } from 'react';
import { Rnd, type RndDragCallback, type RndResizeCallback } from 'react-rnd';
import { clsx } from 'clsx';
import { FaXmark } from 'react-icons/fa6';
import { useWidget, useWidgetDrag } from '@shared/hooks/useWidget';
import { useWidgetScale } from '@shared/hooks/useWorkspace';
import { widgetRegistry } from '../../../services/WidgetRegistry';
import { Position, Size } from '@shared/types';
import { debug } from '@shared/utils/debug';
import { isDesktopDashboardMode } from '@shared/utils/dashboardMode';
import { useWorkspaceUiStore } from '../../../store/workspaceUiStore';
import { useHoverDelay } from './useHoverDelay';
import { classifyDrop, useWidgetInteractionState } from './useWidgetInteractionState';
import { WidgetActions } from './WidgetActions';

interface WidgetWrapperProps {
  widgetId: string;
  children: React.ReactNode;
}

const WidgetWrapper: React.FC<WidgetWrapperProps> = ({ widgetId, children }) => {
  const { widget, move, resize, focus, remove } = useWidget(widgetId);
  const { isBeingDragged, startDrag, stopDrag } = useWidgetDrag(widgetId);
  const scale = useWidgetScale();
  const isDashboardMode = isDesktopDashboardMode();
  const rndRef = useRef<Rnd>(null);
  // Give the pointer a generous 2s to reach the trash button, which sits outside
  // the widget's own bounds on the canvas
  const { visible: showTrash, onMouseEnter, onMouseLeave } = useHoverDelay(2000);
  // One machine for the whole pointer gesture: drag, resize, and whether the
  // click that follows a drag is a real click. `isBeingDragged` above stays the
  // store's answer and is what the render path below keeps reading.
  const {
    isResizing,
    dispatch: dispatchInteraction,
    isClickSuppressed
  } = useWidgetInteractionState();
  // Only subscribe to setFocusedWidget action, not the focusedWidgetId value
  // This prevents re-renders when other widgets get focused
  const setFocusedWidget = useWorkspaceUiStore((state) => state.setFocusedWidget);
  const config = widget ? widgetRegistry.get(widget.type) : undefined;
  
  const handleDragStart = useCallback(() => {
    dispatchInteraction({ type: 'dragStart' });
    startDrag();
    focus();
  }, [dispatchInteraction, startDrag, focus]);

  const handleDrag = useCallback(() => {
    dispatchInteraction({ type: 'dragMove' });
  }, [dispatchInteraction]);

  const handleDragStop = useCallback<RndDragCallback>((_e, d) => {
    // Read dropTarget directly from store to avoid subscribing to it
    // This prevents re-renders when dropTarget changes during drag
    const currentDropTarget = useWorkspaceUiStore.getState().dragState.dropTarget;
    if (classifyDrop(currentDropTarget) === 'trash') {
      debug('[WidgetWrapper] Widget dropped on trash, removing widget:', widgetId);
      window.playTrashSound?.();
      remove();
    } else {
      const newPosition: Position = { x: d.x, y: d.y };
      move(newPosition);
    }
    stopDrag();
    // Entering `postDrag` is what suppresses the click the browser fires next;
    // the machine reopens clicks on its own a tick later.
    dispatchInteraction({ type: 'dragStop' });
  }, [move, stopDrag, remove, widgetId, dispatchInteraction]);

  const handleResizeStart = useCallback(() => {
    dispatchInteraction({ type: 'resizeStart' });
    focus();
  }, [dispatchInteraction, focus]);

  const handleResizeStop = useCallback<RndResizeCallback>((_e, _direction, ref, _delta, position) => {
    dispatchInteraction({ type: 'resizeStop' });
    const newSize: Size = {
      width: ref.offsetWidth,
      height: ref.offsetHeight
    };
    resize(newSize);
    move(position);
  }, [dispatchInteraction, resize, move]);

  // Layout effect: the press that releases a zoom gesture's frozen scale can
  // also start a drag, and react-draggable must see the repositioned state
  // before the first pointer move, not a still-pending passive update
  useLayoutEffect(() => {
    if (widget && rndRef.current && rndRef.current.updatePosition) {
      // Force position update when scale changes
      rndRef.current.updatePosition({ x: widget.position.x, y: widget.position.y });
    }
  }, [scale, widget?.position]);

  // Global mouseUp safety listener to clear stuck drag/resize states
  // Only attach listener when actually dragging/resizing (not for every widget)
  useEffect(() => {
    if (!isResizing && !isBeingDragged) return;

    const handleGlobalMouseUp = () => {
      dispatchInteraction({ type: 'globalMouseUp' });
      if (isBeingDragged) stopDrag();
    };

    window.addEventListener('mouseup', handleGlobalMouseUp);
    return () => window.removeEventListener('mouseup', handleGlobalMouseUp);
  }, [isResizing, isBeingDragged, stopDrag, dispatchInteraction]);

  const isTransparent = config?.features?.isTransparent || false;
  
  const wrapperClasses = clsx(
    'widget-wrapper',
    {
      // Only apply transitions when NOT dragging - transitions cause input lag during drag.
      // Every property but z-index: an animated z-index lets a widget whose
      // stacking dropped paint over the one just raised until it finishes
      '[transition:all_200ms_cubic-bezier(0.4,0,0.2,1),z-index_0s]': !isBeingDragged && !isResizing,
      'ring-2 ring-sage-500': isBeingDragged && !isTransparent,
      // No hover scale in the macOS overlay: the scaled rect wouldn't match the
      // interactive/glass regions published to native, leaving the blur edge and
      // click-through ring misaligned for the whole hover.
      'hover:scale-[1.01]': !isBeingDragged && !isTransparent && !isDashboardMode
    }
  );

  const handleDeleteClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    debug('[WidgetWrapper] Delete button clicked, removing widget:', widgetId);
    window.playTrashSound?.();
    remove();
  }, [remove, widgetId]);

  const handleWidgetClick = useCallback(() => {
    if (isClickSuppressed()) return;
    setFocusedWidget(widgetId);
    focus();
  }, [widgetId, setFocusedWidget, focus, isClickSuppressed]);

  if (!widget) return null;
  if (!config) return null;
  return (
    <div 
      className="relative group"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <Rnd
        ref={rndRef}
        position={widget.position}
        size={widget.size}
        onDragStart={handleDragStart}
        onDrag={handleDrag}
        onDragStop={handleDragStop}
        onResizeStart={handleResizeStart}
        onResizeStop={handleResizeStop}
        disableDragging={isResizing}
        bounds=".board"
        enableUserSelectHack={false}
        scale={scale}
        minWidth={config.minSize?.width}
        minHeight={config.minSize?.height}
        maxWidth={config.maxSize?.width}
        maxHeight={config.maxSize?.height}
        lockAspectRatio={config.maintainAspectRatio}
        style={{
          zIndex: widget.zIndex + 100,
          cursor: isResizing ? 'nwse-resize' : isBeingDragged ? 'grabbing' : 'grab'
        }}
        className={wrapperClasses}
        // IMPORTANT: The 'cancel' prop prevents react-rnd from starting a drag operation
        // when clicking on interactive elements. Without this, the first click on these
        // elements gets consumed by the drag handler instead of triggering the element's
        // click handler. Add interactive elements here or apply the 'no-drag' class.
        cancel=".no-drag, button, input, textarea, select, a, .delete-button"
        enableResizing={{
          top: true,
          right: true,
          bottom: true,
          left: true,
          topRight: true,
          bottomRight: true,
          bottomLeft: true,
          topLeft: true
        }}
      >
        <div
          // select-none stops the drag selecting text. It replaces react-draggable's
          // user-select hack (disabled on the Rnd above), which toggles a class on
          // <body> at every drag start and stop and so restyles the whole document
          // twice per click. It sits here, not on the Rnd, because re-resizable
          // sets an inline user-select on its own element
          className={clsx('widget-surface w-full h-full relative', isBeingDragged && 'select-none')}
          data-web-chrome-visible={!isDashboardMode ? showTrash && !isBeingDragged : undefined}
          onClick={handleWidgetClick}
        >
          {children}
          {isDashboardMode ? (
            <div
              className={`dashboard-widget-chrome no-drag absolute top-2 right-2 flex items-center gap-1 transition-all duration-200 ${
                showTrash && !isBeingDragged ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
              data-dashboard-interactive="true"
              style={{ zIndex: 9999 }}
            >
              <button
                type="button"
                onClick={handleDeleteClick}
                className="delete-button no-drag w-7 h-7 rounded-full bg-white/90 dark:bg-warm-gray-800/90 text-warm-gray-600 dark:text-warm-gray-200 border border-warm-gray-200/80 dark:border-warm-gray-600/80 shadow-lg flex items-center justify-center hover:bg-dusty-rose-500 hover:text-white transition-colors"
                title="Close widget"
                aria-label="Close widget"
              >
                <FaXmark className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <WidgetActions
              onDelete={handleDeleteClick}
            />
          )}
        </div>
      </Rnd>
    </div>
  );
};

export default memo(WidgetWrapper);
