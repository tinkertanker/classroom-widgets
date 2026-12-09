// Kept free of runtime imports so entry-point code (such as first-visit
// redirect) can check storage keys without pulling workspace or URL-shortener
// code into the initial bundle.
export const STORAGE_KEY = 'classroom-widgets-storage-v2';
export const LEGACY_STORAGE_KEY = 'workspace-storage';
