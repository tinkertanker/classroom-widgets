import { useState } from 'react';

interface UseRoomAnimationsReturn {
  enteringRooms: Set<string>;
  leavingRooms: Set<string>;
  animateRoomEnter: (roomId: string) => void;
  animateRoomLeave: (roomId: string, onComplete: () => void) => void;
  animateAllRoomsLeave: (roomIds: string[], onComplete: () => void) => void;
}

export const useRoomAnimations = (): UseRoomAnimationsReturn => {
  const [enteringRooms, setEnteringRooms] = useState<Set<string>>(new Set());
  const [leavingRooms, setLeavingRooms] = useState<Set<string>>(new Set());

  const animateRoomEnter = (roomId: string) => {
    setEnteringRooms(prev => new Set(prev).add(roomId));
    
    setTimeout(() => {
      setEnteringRooms(prev => {
        const newSet = new Set(prev);
        newSet.delete(roomId);
        return newSet;
      });
    }, 50); // Short delay to trigger CSS animation
  };

  const animateRoomLeave = (roomId: string, onComplete: () => void) => {
    setLeavingRooms(prev => new Set(prev).add(roomId));
    
    setTimeout(() => {
      onComplete();
      setLeavingRooms(prev => {
        const newSet = new Set(prev);
        newSet.delete(roomId);
        return newSet;
      });
    }, 300); // Match CSS animation duration
  };

  const animateAllRoomsLeave = (roomIds: string[], onComplete: () => void) => {
    setLeavingRooms(prev => new Set([...prev, ...roomIds]));
    
    setTimeout(() => {
      onComplete();
      setLeavingRooms(new Set());
    }, 300); // Match CSS animation duration
  };

  return {
    enteringRooms,
    leavingRooms,
    animateRoomEnter,
    animateRoomLeave,
    animateAllRoomsLeave
  };
};