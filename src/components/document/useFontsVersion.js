import { useSyncExternalStore } from 'react';
import { fontsVersion, subscribeFonts } from '../../lib/document/fonts';

// Redraws text once its font has loaded.
export const useFontsVersion = () => useSyncExternalStore(subscribeFonts, fontsVersion);
