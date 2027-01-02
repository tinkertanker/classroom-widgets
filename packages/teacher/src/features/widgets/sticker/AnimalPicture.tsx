import React from 'react';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { animalLabels, type AnimalType } from './CustomStickerIcons';
// Small pictures of the 3D animals in one strip, in this order, for the palette.
import light from './animals-light.webp';
import dark from './animals-dark.webp';

export const animalTypes = Object.keys(animalLabels) as AnimalType[];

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
