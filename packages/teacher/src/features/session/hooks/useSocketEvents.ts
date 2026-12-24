import { useEffect, useCallback, useRef } from 'react';
import { useSession } from '../../../contexts/SessionContext';
import type {
  ServerEventName,
  ServerEventData,
  ClientEventName,
  ClientEventData
} from '@shared/types/socket.types';

/** A handler per server event, each receiving that event's payload type. */
export type SocketEventHandlers = {
  [K in ServerEventName]?: (data: ServerEventData<K>) => void;
};

interface UseSocketEventsProps {
  events: SocketEventHandlers;
  isActive?: boolean; // Optional flag to enable/disable event listeners
}

interface UseSocketEventsReturn {
  emit: <T extends ClientEventName>(event: T, data: ClientEventData<T>) => void;
}

// Object.keys widens to string[]; the keys of a handler map are event names.
const handledEventNames = (events: SocketEventHandlers): ServerEventName[] =>
  (Object.keys(events) as ServerEventName[]).filter((name) => events[name]);

// Calls the latest handler for one event. Generic so the payload type follows
// the event name.
const dispatch = <K extends ServerEventName>(
  events: SocketEventHandlers,
  eventName: K,
  data: ServerEventData<K>
) => {
  const handler: SocketEventHandlers[K] = events[eventName];
  handler?.(data);
};

/**
 * Hook to manage socket event listeners using the session
 * Automatically cleans up listeners on unmount or when events change
 *
 * IMPORTANT: This hook stores handler references and only removes OUR specific
 * handlers on cleanup. This allows multiple widgets of the same type to coexist
 * without interfering with each other's event listeners.
 */
export function useSocketEvents({
  events,
  isActive = true
}: UseSocketEventsProps): UseSocketEventsReturn {
  const { socket, sessionCode, canEditSession } = useSession();
  const eventsRef = useRef(events);

  // Update events ref to avoid stale closures
  eventsRef.current = events;

  // Re-subscribe only when the SET of event names changes, not when the
  // events object identity changes — callers typically pass inline objects,
  // which would otherwise tear down and re-register every listener on every
  // render (and could drop events emitted in between)
  const eventNamesKey = handledEventNames(events)
    .sort()
    .join(',');

  // Register/unregister event listeners
  useEffect(() => {
    if (!socket || !isActive) return;

    // Register a stable wrapper per event that reads the latest handler at
    // call time; cleanup removes only OUR wrappers, not all listeners for
    // the event, so multiple widgets of the same type can coexist
    const wrappers = new Map<ServerEventName, (data: unknown) => void>();
    // The latest events object holds exactly the names in eventNamesKey.
    handledEventNames(eventsRef.current).forEach((eventName) => {
      const wrapper = (data: unknown) => {
        dispatch(eventsRef.current, eventName, data as ServerEventData<typeof eventName>);
      };
      wrappers.set(eventName, wrapper);
      socket.on(eventName, wrapper);
    });

    return () => {
      wrappers.forEach((wrapper, eventName) => {
        socket.off(eventName, wrapper);
      });
    };
  }, [socket, eventNamesKey, isActive]);
  
  // Emit function with type safety
  const emit = useCallback(<T extends ClientEventName>(event: T, data: ClientEventData<T>) => {
    if (!socket?.connected || !sessionCode || !canEditSession()) {
      console.warn(`[SocketEvents] Cannot emit ${event} - session not ready`);
      return;
    }

    socket.emit(event, data);
  }, [socket, sessionCode, canEditSession]);
  
  return { emit };
}
