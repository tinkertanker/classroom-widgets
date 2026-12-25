// In-memory state for the web drawing layer. Drawings survive closing and
// reopening the layer, but not a page reload.
import { create } from 'zustand';

export type DrawingTool = 'pen' | 'highlighter' | 'line' | 'arrow' | 'rectangle' | 'ellipse' | 'eraser';
export type ShapeTool = Exclude<DrawingTool, 'eraser'>;
export type DrawingBackground = 'white' | 'clear' | 'black';

// [x, y, pressure]
export type DrawingPoint = [number, number, number];

export interface DrawingShape {
  id: number;
  tool: ShapeTool;
  color: string;
  size: number;
  points: DrawingPoint[];
}

export const DRAWING_COLORS = [
  { name: 'Black', value: '#1e1e1e' },
  { name: 'Red', value: '#e03131' },
  { name: 'Orange', value: '#f08c00' },
  { name: 'Yellow', value: '#fcc419' },
  { name: 'Green', value: '#2f9e44' },
  { name: 'Blue', value: '#1971c2' },
  { name: 'Purple', value: '#9c36b5' },
  { name: 'White', value: '#ffffff' }
] as const;

export const DRAWING_SIZES = [
  { name: 'Thin', value: 3 },
  { name: 'Medium', value: 6 },
  { name: 'Thick', value: 12 },
  { name: 'Extra thick', value: 24 }
] as const;

export const DRAWING_BACKGROUNDS: DrawingBackground[] = ['white', 'clear', 'black'];

interface DrawingStore {
  isOpen: boolean;
  tool: DrawingTool;
  color: string;
  size: number;
  background: DrawingBackground;
  shapes: DrawingShape[];
  past: DrawingShape[][];
  future: DrawingShape[][];
  setOpen: (open: boolean) => void;
  setTool: (tool: DrawingTool) => void;
  setColor: (color: string) => void;
  setSize: (size: number) => void;
  setBackground: (background: DrawingBackground) => void;
  /** Replaces the drawing as one undoable step. */
  commit: (shapes: DrawingShape[]) => void;
  undo: () => void;
  redo: () => void;
}

export const useDrawingStore = create<DrawingStore>()((set) => ({
  isOpen: false,
  tool: 'pen',
  color: DRAWING_COLORS[1].value,
  size: DRAWING_SIZES[1].value,
  background: 'white',
  shapes: [],
  past: [],
  future: [],
  setOpen: (isOpen) => set({ isOpen }),
  setTool: (tool) => set({ tool }),
  setColor: (color) => set((state) => ({
    color,
    // Picking a colour while erasing means the teacher wants to draw again.
    tool: state.tool === 'eraser' ? 'pen' : state.tool
  })),
  setSize: (size) => set({ size }),
  setBackground: (background) => set({ background }),
  commit: (shapes) => set((state) => (
    shapes === state.shapes
      ? state
      : { shapes, past: [...state.past, state.shapes], future: [] }
  )),
  undo: () => set((state) => {
    const previous = state.past[state.past.length - 1];
    if (!previous) return state;
    return { shapes: previous, past: state.past.slice(0, -1), future: [state.shapes, ...state.future] };
  }),
  redo: () => set((state) => {
    const [next, ...future] = state.future;
    if (!next) return state;
    return { shapes: next, past: [...state.past, state.shapes], future };
  })
}));
