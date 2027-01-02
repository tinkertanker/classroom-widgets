import React, { useState } from 'react';
import { FaBan } from 'react-icons/fa6';
import { cn } from '@shared/utils/styles';
import { has3D } from '../../../scene3d/stage';
import { AnimalPicture } from '../../sticker/AnimalPicture';
import { ANIMAL_CREATURES, CREATURE_ORDER, FLAT_CREATURES, isAnimal, type CreatureId, type RunnerChoice } from './creatures';

const Picture: React.FC<{ creature: CreatureId }> = ({ creature }) => {
  if (isAnimal(creature)) return <AnimalPicture type={ANIMAL_CREATURES[creature].animal} className="aspect-square h-full" />;
  const { Calm } = FLAT_CREATURES[creature];
  return (
    <svg className="aspect-square h-full" viewBox="-9 -10 18 18" aria-hidden="true">
      <Calm />
    </svg>
  );
};

/** Every runner at once, and none. */
const RunnerPicker: React.FC<{ value: RunnerChoice; onChange: (runner: RunnerChoice) => void }> = ({ value, onChange }) => {
  // Without a graphics card a flat runner would take each 3D animal's place.
  const [runners] = useState(() => (has3D() ? CREATURE_ORDER : CREATURE_ORDER.filter((creature) => !isAnimal(creature))));
  return (
    <div className="grid grid-cols-8 gap-0.5" role="group" aria-label="Timer runner">
      {[...runners, 'none' as const].map((creature) => {
        const name = creature === 'none' ? 'No runner' : (isAnimal(creature) ? ANIMAL_CREATURES[creature] : FLAT_CREATURES[creature]).name;
        return (
          <button
            key={creature}
            type="button"
            onClick={() => onChange(creature)}
            className={cn(
              'flex aspect-square max-h-10 w-full items-center justify-center rounded-md p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-500',
              value === creature ? 'bg-sage-200 ring-1 ring-sage-500 dark:bg-sage-800' : 'hover:bg-warm-gray-100 dark:hover:bg-warm-gray-700'
            )}
            title={name}
            aria-label={name}
            aria-pressed={value === creature}
          >
            {creature === 'none' ? <FaBan className="text-warm-gray-500 dark:text-warm-gray-400" aria-hidden="true" /> : <Picture creature={creature} />}
          </button>
        );
      })}
    </div>
  );
};

export default RunnerPicker;
