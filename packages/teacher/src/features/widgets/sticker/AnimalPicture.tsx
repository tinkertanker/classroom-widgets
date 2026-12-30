import React from 'react';
import { useWorkspaceStore } from '../../../store/workspaceStore';
// Pictures of the 3D animals, drawn by `packages/teacher/scripts/animalPictures.mjs`:
// a strip of small ones, in this order, for the palette, and a larger one of
// each for the board.
import light from './animals-light.webp';
import dark from './animals-dark.webp';

const stills = import.meta.glob<string>('./animals/*.webp', { eager: true, query: '?url&no-inline', import: 'default' });
export const STILL_SIZE = 320;

export const animalLabels = {
  cat: 'Cat',
  dog: 'Dog',
  bunny: 'Bunny',
  panda: 'Panda',
  penguin: 'Penguin',
  elephant: 'Elephant',
  frog: 'Frog',
  chick: 'Chick'
};
export type AnimalType = keyof typeof animalLabels;
export const animalTypes = Object.keys(animalLabels) as AnimalType[];
export const isAnimal = (type?: string): type is AnimalType => animalTypes.includes(type as AnimalType);

/** An animal at rest, as it stands in a sticker's box. */
export const AnimalStill: React.FC<{ type: AnimalType }> = ({ type }) => {
  const theme = useWorkspaceStore((state) => state.theme);
  return <img src={stills[`./animals/${type}-${theme === 'dark' ? 'dark' : 'light'}.webp`]} alt="" draggable={false} className="w-full h-full" />;
};

export const AnimalPicture: React.FC<{ type: AnimalType; className?: string }> = ({ type, className }) => {
  const theme = useWorkspaceStore((state) => state.theme);
  return (
    <div
      className={className}
      aria-hidden="true"
      style={{
        backgroundImage: `url(${theme === 'dark' ? dark : light})`,
        backgroundSize: `${animalTypes.length * 100}% 100%`,
        backgroundPosition: `${(animalTypes.indexOf(type) / (animalTypes.length - 1)) * 100}% 0`
      }}
    />
  );
};
