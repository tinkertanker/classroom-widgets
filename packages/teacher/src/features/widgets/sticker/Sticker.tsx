import React, { lazy, Suspense, useState } from 'react';
import { useWidgetState } from '@shared/hooks/useWidgetState';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { animalLabels, CustomStar, CustomStickerIcons, type AnimalType } from './CustomStickerIcons';

const AnimalSticker = lazy(() => import('./AnimalSticker'));
const isAnimal = (type?: string): type is AnimalType => type !== undefined && Object.hasOwn(animalLabels, type);

interface StickerState {
  colorIndex: number;
  stickerType: string;
  rotation: number;
}

interface StickerProps {
  // A sticker is created with only its type recorded, so every field is optional.
  savedState?: Partial<StickerState>;
  onStateChange?: (state: StickerState) => void;
}

const colorSchemes = [
  'text-pink-500',
  'text-orange-500',
  'text-emerald-500',
  'text-blue-500',
  'text-purple-500',
  'text-yellow-500'
];

const getRandomColorIndex = () => Math.floor(Math.random() * colorSchemes.length);

const FlatSticker: React.FC<StickerProps> = ({ savedState, onStateChange }) => {
  // Pick the fallback colour once, so a sticker with no saved colour keeps the
  // same one across re-renders until a click persists it.
  const [fallbackColorIndex] = useState(getRandomColorIndex);

  const normalisedSavedState: StickerState | undefined = savedState
    ? {
        colorIndex: savedState.colorIndex ?? fallbackColorIndex,
        stickerType: savedState.stickerType ?? 'star',
        rotation: savedState.rotation ?? 0
      }
    : undefined;

  const { state, setState } = useWidgetState<StickerState>({
    initialState: { colorIndex: fallbackColorIndex, stickerType: 'star', rotation: 0 },
    savedState: normalisedSavedState,
    onStateChange
  });

  const { colorIndex, stickerType, rotation } = state;

  const theme = useWorkspaceStore((store) => store.theme);

  // Generate random rotation between -40 and 40 in steps of 5
  const getRandomRotation = () => {
    const steps = [];
    for (let i = -40; i <= 40; i += 5) {
      steps.push(i);
    }
    return steps[Math.floor(Math.random() * steps.length)];
  };

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent widget selection
    setState({
      colorIndex: (colorIndex + 1) % colorSchemes.length,
      stickerType,  // Preserve the sticker type
      rotation: getRandomRotation()
    });
  };

  const getStickerIcon = () => {
    const iconClass = `w-full h-full ${colorSchemes[colorIndex]} transition-colors duration-200`;
    
    const borderColor = theme === 'dark' ? '#3d3835' : 'white';
    
    const dropShadowStyle = {
      filter: `
        drop-shadow(2px 0 0 ${borderColor})
        drop-shadow(-2px 0 0 ${borderColor})
        drop-shadow(0 2px 0 ${borderColor})
        drop-shadow(0 -2px 0 ${borderColor})
        drop-shadow(1.5px 1.5px 0 ${borderColor})
        drop-shadow(-1.5px -1.5px 0 ${borderColor})
        drop-shadow(1.5px -1.5px 0 ${borderColor})
        drop-shadow(-1.5px 1.5px 0 ${borderColor})
        drop-shadow(6px 6px 8px rgba(0, 0, 0, 0.3))
      `
    };
    
    // Unknown types from older saved state fall back to the star
    const Icon = Object.prototype.hasOwnProperty.call(CustomStickerIcons, stickerType)
      ? CustomStickerIcons[stickerType as keyof typeof CustomStickerIcons]
      : CustomStar;
    const renderIconWithBorder = () => <Icon className={iconClass} style={dropShadowStyle} />;

    return (
      <div className="relative w-full h-full">
        {/* Special scaling for rainbow icon */}
        {stickerType === 'fire' ? (
          <div className="scale-150">
            {renderIconWithBorder()}
          </div>
        ) : (
          renderIconWithBorder()
        )}
      </div>
    );
  };

  return (
    <div
      className="cursor-pointer p-4 w-full h-full overflow-hidden flex flex-col"
      onClick={handleClick}
      title="Click to change color and rotation"
      style={{
        transform: `rotate(${rotation}deg)`,
        transition: 'transform 0.3s ease'
      }}
    >
      {getStickerIcon()}
    </div>
  );
};

const Sticker: React.FC<StickerProps> = (props) => {
  const type = props.savedState?.stickerType;
  if (!isAnimal(type)) return <FlatSticker {...props} />;
  return (
    <Suspense fallback={null}>
      <AnimalSticker type={type} />
    </Suspense>
  );
};

export default Sticker;
