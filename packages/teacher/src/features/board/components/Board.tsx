import React, { useRef, memo } from 'react';
import { useWorkspace } from '@shared/hooks/useWorkspace';
import { useZoomWithScroll } from '../hooks/useZoomWithScroll';
import Background from './Background';
import { scenes } from '../scenes';
import { useWorkspaceUiStore } from '../../../store/workspaceUiStore';
import { PLAIN_BOARD_CLASS, useDrawingBoard } from '../../drawing/drawingStore';

interface BoardProps {
  children: React.ReactNode;
  onBoardClick: (e: React.MouseEvent<HTMLDivElement>) => void;
  stickerMode: boolean;
}

// Clear focus when clicking anywhere on the board outside a widget
export const clearFocusOutsideWidget = (e: React.MouseEvent) => {
  if (!(e.target as HTMLElement).closest('.widget-wrapper')) {
    useWorkspaceUiStore.getState().setFocusedWidget(null);
  }
};

const Board: React.FC<BoardProps> = ({ children, onBoardClick, stickerMode }) => {
  const { scale, background } = useWorkspace();
  const isScene = scenes.some(scene => scene.type === background);
  const { plain, hideWidgets } = useDrawingBoard();

  const boardContainerRef = useRef<HTMLDivElement>(null);

  useZoomWithScroll(boardContainerRef, {
    scaleSensitivity: 1
  });

  return (
    <div 
      className={plain ? `board-scroll-container ${PLAIN_BOARD_CLASS}` : 'board-scroll-container'}
      ref={boardContainerRef}
      onClick={clearFocusOutsideWidget}
    >
      
      {/* Keep the whole landscape in view when the canvas pans or zooms. */}
      {isScene && !plain && <div className="fixed inset-0 pointer-events-none"><Background type={background} /></div>}

      {/* Size wrapper to ensure correct scroll area */}
      <div style={{
        width: `${3000 * scale}px`,
        height: `${2000 * scale}px`,
        position: 'relative'
      }}>
        <div 
          className="board-scale-wrapper" 
          style={{ 
            transform: `scale(${scale})`,
            transformOrigin: '0 0',
            width: '3000px',
            height: '2000px',
            position: 'absolute',
            top: 0,
            left: 0
          }}
        >
        <div 
          className="board" 
          id="widget-board"
          onClick={onBoardClick}
          style={{ 
            cursor: stickerMode ? 'crosshair' : 'default',
            position: 'relative',
            width: '3000px',
            height: '2000px',
            opacity: hideWidgets ? 0 : undefined
          }}
        >
          {!isScene && !plain && <Background type={background} />}

          {children}
        </div>
      </div>
      </div>
    </div>
  );
};

export default memo(Board);
