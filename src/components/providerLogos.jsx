import claudeLogo from '../assets/logos/providers/claude-color.svg?inline';
import deepseekLogo from '../assets/logos/providers/deepseek-color.svg?inline';
import geminiLogo from '../assets/logos/providers/gemini-color.svg?inline';
import grokLogo from '../assets/logos/providers/grok.svg?inline';
import lmstudioLogo from '../assets/logos/providers/lmstudio.svg?inline';
import ollamaLogo from '../assets/logos/providers/ollama.svg?inline';
import openaiLogo from '../assets/logos/providers/openai.svg?inline';
import openrouterLogo from '../assets/logos/providers/openrouter.svg?inline';

// Provider logos from Lobe Icons (@lobehub/icons-static-svg 1.102.0, MIT; the
// marks are the providers' trademarks, used to name them), in
// src/assets/logos/providers. Shared by Settings → Tools and the onboarding
// provider list.
export const colourIcon = (src) => function ColourIcon({ size }) {
  return <img src={src} alt="" aria-hidden="true" width={size} height={size} />;
};

// Single-colour marks: `className` picks the colour (black by default, as the
// brands draw them; the dark theme turns that white). OpenRouter is green,
// LM Studio a purple gradient (a background-image, drawn over bg-current).
export const brandMonoIcon = (src, className = 'text-slate-900') => function BrandMonoIcon({ size }) {
  const mask = `url("${src}") center / contain no-repeat`; // quoted: src is an inline data URL
  return <span aria-hidden="true" className={`inline-block bg-current ${className}`} style={{ width: size, height: size, mask, WebkitMask: mask }} />;
};

// A lucide icon in a service's brand colour, for services whose own logo isn't bundled.
export const tinted = (Icon, className) => function TintedIcon({ size }) {
  return <Icon size={size} aria-hidden="true" className={className} />;
};

// Inlined as data URLs (`?inline`) so the logos draw with the page, with no
// fetch each time a settings page mounts.
const LOGO_FILES = {
  deepseek: [deepseekLogo, true],
  anthropic: [claudeLogo, true],
  gemini: [geminiLogo, true],
  openai: [openaiLogo, false],
  xai: [grokLogo, false],
  openrouter: [openrouterLogo, false, 'text-green-500'],
  // LM Studio's mark comes in one colour only; the gradient follows its purple app icon.
  lmstudio: [lmstudioLogo, false, 'bg-gradient-to-br from-indigo-500 to-violet-500'],
  ollama: [ollamaLogo, false],
};
const build = (mono) => Object.fromEntries(Object.entries(LOGO_FILES).map(([id, [src, colour, own]]) => (
  [id, colour ? colourIcon(src) : brandMonoIcon(src, own || mono)]
)));

// For Settings → Tools (light or dark theme).
export const PROVIDER_LOGOS = build();
// For the onboarding (light or dark): mono marks take the surrounding text colour.
export const ONBOARDING_PROVIDER_LOGOS = build('');
