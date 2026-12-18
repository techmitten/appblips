import { useEffect, useState } from 'react';
import { loadEnhancedWebsites, saveEnhancedWebsites, loadEnhancedStyle, saveEnhancedStyle } from '../lib/config';
import { findEnhancedStyle } from '../lib/enhancedWebsites';

// Every control that shows the Enhanced websites setting listens for this, so
// the composer key (EnhancedWebsiteControl) and the Settings switch
// (EnhancedWebsitesSetting) stay in step.
const CHANGE_EVENT = 'appblips:enhanced-websites-change';

const notify = () => window.dispatchEvent(new Event(CHANGE_EVENT));

export const setEnhancedWebsites = (on) => { saveEnhancedWebsites(on); notify(); };
export const setEnhancedStyle = (style) => { saveEnhancedStyle(style); notify(); };

const read = () => ({ on: loadEnhancedWebsites(), style: findEnhancedStyle(loadEnhancedStyle())?.id || 'auto' });

// The current setting ({ on, style }), re-read whenever any control changes it.
export default function useEnhancedWebsites() {
  const [state, setState] = useState(read);
  useEffect(() => {
    const update = () => setState(read());
    window.addEventListener(CHANGE_EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(CHANGE_EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return state;
}
