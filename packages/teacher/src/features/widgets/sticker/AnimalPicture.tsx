import React from 'react';
import { useWorkspaceStore } from '../../../store/workspaceStore';
// Small stills of the 3D animals, side by side in this order. The palette shows
// them, and so does a placed animal until its 3D code has arrived.
// `node packages/teacher/scripts/animalPictures.mjs` redraws them.
import light from './animals-light.webp';
import dark from './animals-dark.webp';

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
