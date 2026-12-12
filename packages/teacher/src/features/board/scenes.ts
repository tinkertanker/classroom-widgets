import { BackgroundType } from '@shared/types';
import type { BottomBarConfig } from '../../store/workspaceTypes';
import coast from './assets/backgrounds/coast.webp';
import coastThumb from './assets/backgrounds/coast-thumb.webp';
import coastNight from './assets/backgrounds/coast-night.webp';
import coastNightThumb from './assets/backgrounds/coast-night-thumb.webp';
import forest from './assets/backgrounds/forest.webp';
import forestThumb from './assets/backgrounds/forest-thumb.webp';
import forestNight from './assets/backgrounds/forest-night.webp';
import forestNightThumb from './assets/backgrounds/forest-night-thumb.webp';
import space from './assets/backgrounds/space.webp';
import spaceThumb from './assets/backgrounds/space-thumb.webp';
import spaceNight from './assets/backgrounds/space-night.webp';
import spaceNightThumb from './assets/backgrounds/space-night-thumb.webp';

export const scenes = [
  {
    type: BackgroundType.COAST, name: 'Coast',
    light: { image: coast, thumbnail: coastThumb },
    dark: { image: coastNight, thumbnail: coastNightThumb },
  },
  {
    type: BackgroundType.FOREST, name: 'Forest',
    light: { image: forest, thumbnail: forestThumb },
    dark: { image: forestNight, thumbnail: forestNightThumb },
  },
  {
    type: BackgroundType.SPACE, name: 'Space',
    light: { image: space, thumbnail: spaceThumb },
    dark: { image: spaceNight, thumbnail: spaceNightThumb },
  },
];

export function backgroundMotion(type: BackgroundType, settings: BottomBarConfig) {
  return scenes.some(scene => scene.type === type)
    ? { key: 'sceneMotion', enabled: settings.sceneMotion ?? true }
    : { key: 'patternMotion', enabled: settings.patternMotion ?? false };
}
