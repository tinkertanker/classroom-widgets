import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { Socket } from 'socket.io-client';
import { debug } from '@shared/utils/debug';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { networkedWidgetIds } from './networkedWidgets';
import type { ActiveRoom, ConnectionPhase } from './sessionTypes';

interface OrphanedRoomCleanupOptions {
  socket: Socket | null;
  sessionCode: string | null;
  connectionPhase: ConnectionPhase;
  setActiveRooms: Dispatch<SetStateAction<Map<string, ActiveRoom>>>;
}

/**
 * Closes server rooms whose networked widget is no longer on the board, both
 * as widgets leave and once after a session is (re)established.
 */
export const useOrphanedRoomCleanup = ({
  socket,
  sessionCode,
  connectionPhase,
  setActiveRooms
}: OrphanedRoomCleanupOptions): void => {
  // A string so the selector result is stable between unrelated store updates
  const boardNetworkedWidgetIds = useWorkspaceStore((state) => networkedWidgetIds(state.widgets).join('\n'));

  // Clean up orphaned rooms - called after recovery or when widgets are deleted
  const cleanupOrphanedRooms = useCallback(() => {
    if (!socket?.connected || !sessionCode) return;

    const activeWidgetIds = networkedWidgetIds(useWorkspaceStore.getState().widgets);

    socket.emit('session:cleanupRooms', {
      sessionCode,
      activeWidgetIds
    });

    setActiveRooms(prev => {
      const next = new Map(prev);
      let hasChanges = false;
      prev.forEach((_, widgetId) => {
        if (!activeWidgetIds.includes(widgetId)) {
          debug('[UnifiedSession] Removing orphaned room from local state:', widgetId);
          next.delete(widgetId);
          hasChanges = true;
        }
      });
      return hasChanges ? next : prev;
    });

    debug('[UnifiedSession] Orphaned room cleanup complete');
  }, [socket, sessionCode, setActiveRooms]);

  // A room belongs to a widget on the board, not to a mounted component: layout
  // switches and the compact overlay unmount widgets without deleting them.
  // Close rooms when a networked widget leaves the board (deleted, or its
  // workspace switched away). Offline deletions are caught by the
  // post-recovery cleanup below.
  const previousBoardWidgetIdsRef = useRef(boardNetworkedWidgetIds);
  useEffect(() => {
    const previous = previousBoardWidgetIdsRef.current;
    previousBoardWidgetIdsRef.current = boardNetworkedWidgetIds;
    if (!previous) return;
    const current = new Set(boardNetworkedWidgetIds.split('\n'));
    if (previous.split('\n').some(id => !current.has(id))) {
      cleanupOrphanedRooms();
    }
  }, [boardNetworkedWidgetIds, cleanupOrphanedRooms]);

  // Schedule cleanup after recovery completes and widgets have had time to mount
  // This handles the case where widgets were deleted while offline
  useEffect(() => {
    // Only run once the session is established (recovered or freshly created)
    if (connectionPhase !== 'recovered') return;
    if (!socket?.connected || !sessionCode) return;

    // Wait for widgets to mount before cleaning up orphaned rooms
    // This delay ensures React has rendered all widgets before we check
    const cleanupTimer = setTimeout(cleanupOrphanedRooms, 2000);

    return () => clearTimeout(cleanupTimer);
  }, [connectionPhase, socket?.connected, sessionCode, cleanupOrphanedRooms]);
};
