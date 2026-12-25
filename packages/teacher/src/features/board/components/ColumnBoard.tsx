import React, { memo } from 'react';
import { useWorkspace } from '@shared/hooks/useWorkspace';
import Background from './Background';
import { clearFocusOutsideWidget } from './Board';

interface ColumnBoardProps {
  children: React.ReactNode;
}

const ColumnBoard: React.FC<ColumnBoardProps> = ({ children }) => {
  const { background } = useWorkspace();

  return (
    <div className="column-board-container" onClick={clearFocusOutsideWidget}>
      {/* Background Pattern - fixed behind scrolling content */}
      <div className="column-board-background fixed inset-0 pointer-events-none" style={{ zIndex: 0 }}>
        <Background type={background} />
      </div>

      {/* Scrollable column content */}
      <div className="column-board-content" style={{ position: 'relative', zIndex: 1 }}>
        {children}
      </div>
    </div>
  );
};

export default memo(ColumnBoard);
