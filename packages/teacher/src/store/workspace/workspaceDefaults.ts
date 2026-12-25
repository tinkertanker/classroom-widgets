import { createDefaultGlobalSettings } from '@shared/types/storage';
import type { BottomBarConfig } from '../workspaceTypes';

// The same toolbar defaults a fresh V2 store gets, for rehydrate and persist fallbacks
export const defaultBottomBar: BottomBarConfig = createDefaultGlobalSettings().bottomBar;
