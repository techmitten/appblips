import { EFFORT_SCALE } from '../../electron/server/reasoning.js';

let localPrefsStorage = null;

/** Registers a custom Storage backend (used on Android for Directory.Data). */
export const setLocalPrefsStorage = (storage) => {
  localPrefsStorage = storage || null;
};

// There is no way to hide a key from the machine that types it in a
// backend-less SPA. What the sandboxed preview frame buys us is the part that
// matters: generated code can no longer read it. This toggle is the remaining
// bit of hygiene -- session-only storage for shared or untrusted machines.
export const safeStorage = (kind) => {
  if (kind !== 'session' && localPrefsStorage) return localPrefsStorage;
  try {
    const win = typeof window !== 'undefined' ? window : globalThis;
    const store = kind === 'session' ? win.sessionStorage : win.localStorage;
    void store.length;
    return store;
  } catch {
    return null;
  }
};

export const THEME_KEY = 'orion-theme';
// Mirrored by the pre-paint script in index.html -- keep both in sync.
// Light matches the canvas token (--color-slate-50 in index.css).
// The desktop layout (build and preview side by side). Touch-only devices
// never get it, whatever their width. Mirrors the `lg` variant in index.css.
export const WIDE_LAYOUT_QUERY = '(min-width: 1024px) and (not ((hover: none) and (pointer: coarse)))';
// Exact complement of WIDE_LAYOUT_QUERY: phones and touch-only tablets.
export const COMPACT_LAYOUT_QUERY = '(max-width: 1023px), ((hover: none) and (pointer: coarse))';
// Smartphones, either way up (and windows too small for two columns): these
// get the phone drawings in the slide tour, everything else the computer ones.
// Never matches together with WIDE_LAYOUT_QUERY.
export const PHONE_QUERY = '(max-width: 639px), ((max-height: 500px) and ((max-width: 1023px) or ((hover: none) and (pointer: coarse))))';
export const isWideLayout = () => window.matchMedia(WIDE_LAYOUT_QUERY).matches;
export const isCoarsePointer = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

export const THEME_META_COLOR = { light: '#f1f3f5', dark: '#080808' };

// 'light' | 'dark' | 'system'. Anything unrecognised (or unreadable storage)
// falls back to dark, the default theme.
export const loadThemePreference = () => {
  try {
    const stored = safeStorage('local')?.getItem(THEME_KEY);
    return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'dark';
  } catch {
    return 'dark';
  }
};

export const CHAT_FONT_KEY = 'orion-chat-font';
export const CHAT_FONT_OPTIONS = ['small', 'default', 'large', 'xlarge'];

// One of CHAT_FONT_OPTIONS; anything else falls back to 'small'. The value
// only selects a CSS variable set (see the chat-font block in App.css), so the
// components themselves stay agnostic about concrete pixel sizes.
export const loadChatFont = () => {
  try {
    const stored = safeStorage('local')?.getItem(CHAT_FONT_KEY);
    return CHAT_FONT_OPTIONS.includes(stored) ? stored : 'small';
  } catch {
    return 'small';
  }
};

export const SHOW_CODE_VIEW_KEY = 'orion-show-code-view';

// Boolean: whether the Code tab is offered in the preview toolbar. On by
// default; an explicitly saved user choice is preserved.
export const loadShowCodeView = () => {
  try {
    const stored = safeStorage('local')?.getItem(SHOW_CODE_VIEW_KEY);
    return stored === null || stored === undefined ? true : stored === 'true';
  } catch {
    return true;
  }
};

export const ASK_CLARIFYING_QUESTIONS_KEY = 'orion-ask-clarifying-questions';

// Boolean: whether the AI should ask clarifying questions before building. On by
// default; an explicitly saved user choice is preserved.
export const loadAskClarifyingQuestions = () => {
  try {
    const stored = safeStorage('local')?.getItem(ASK_CLARIFYING_QUESTIONS_KEY);
    return stored === null || stored === undefined ? true : stored === 'true';
  } catch {
    return true;
  }
};

export const PROMPT_SUGGESTIONS_KEY = 'orion-prompt-suggestions';

// Boolean: whether each finished build also asks the AI for a few next
// prompts, shown as a row above the chat box. It costs a short extra AI
// request per build, so it is off by default; only an explicit 'true' turns
// it on.
export const loadPromptSuggestions = () => {
  try {
    return safeStorage('local')?.getItem(PROMPT_SUGGESTIONS_KEY) === 'true';
  } catch {
    return false;
  }
};

// Boolean: whether the suggested-prompts list above the chat box is folded
// away to its header. Open by default.
export const PROMPT_SUGGESTIONS_COLLAPSED_KEY = 'orion-prompt-suggestions-collapsed';
export const loadPromptSuggestionsCollapsed = () => {
  try {
    return safeStorage('local')?.getItem(PROMPT_SUGGESTIONS_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
};
export const savePromptSuggestionsCollapsed = (collapsed) => {
  try {
    safeStorage('local')?.setItem(PROMPT_SUGGESTIONS_COLLAPSED_KEY, collapsed ? 'true' : 'false');
  } catch {
    // Storage unavailable: the choice lasts only for this session.
  }
};

// Boolean: whether the desktop side rail is collapsed to an icon strip.
// Expanded by default; an explicit 'true' collapses it.
export const HERO_RAIL_COLLAPSED_KEY = 'appblips-hero-rail-collapsed';
export const loadHeroRailCollapsed = () => {
  try {
    return safeStorage('local')?.getItem(HERO_RAIL_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
};
export const saveHeroRailCollapsed = (collapsed) => {
  try {
    safeStorage('local')?.setItem(HERO_RAIL_COLLAPSED_KEY, collapsed ? 'true' : 'false');
  } catch {
    // Storage unavailable: the choice lasts only for this session.
  }
};

// Boolean: whether the AI may search the web through the AI provider's own
// search (lib/providerWeb.js), switched with the globe under the chat box.
// On by default: the AI searches only when a request needs real facts, and
// each search costs about a cent or less on the provider's key. Only an
// explicit 'false' turns it off. (A new key: the first version started off
// and saved 'false' for everyone who opened the app.)
export const WEB_SEARCH_KEY = 'orion-web-search-on';
export const loadWebSearch = () => {
  try {
    return safeStorage('local')?.getItem(WEB_SEARCH_KEY) !== 'false';
  } catch {
    return true;
  }
};

// Keep the existing storage key so the App studio preference carries over.
export const MULTI_FILE_PROJECTS_KEY = 'orion-multi-file-apps';
export const loadMultiFileProjects = () => {
  try {
    return safeStorage('local')?.getItem(MULTI_FILE_PROJECTS_KEY) !== 'false';
  } catch {
    return true;
  }
};

export const GAME_ENGINE_ROUTER_KEY = 'orion-game-engine-router';

// Boolean: whether new games get an engine (Phaser, Three.js or none) picked
// from their genre. On by default; only an explicit 'false' turns it off.
export const loadGameEngineRouter = () => {
  try {
    return safeStorage('local')?.getItem(GAME_ENGINE_ROUTER_KEY) !== 'false';
  } catch {
    return true;
  }
};

export const WEBSITE_ADDON_ROUTER_KEY = 'orion-website-addon-router';

// Boolean: whether new websites get add-on libraries (Swiper, GSAP, ...)
// picked for them. On by default; only an explicit 'false' turns it off.
export const loadWebsiteAddonRouter = () => {
  try {
    return safeStorage('local')?.getItem(WEBSITE_ADDON_ROUTER_KEY) !== 'false';
  } catch {
    return true;
  }
};

export const ENHANCED_WEBSITES_KEY = 'orion-enhanced-websites';
export const ENHANCED_STYLE_KEY = 'orion-enhanced-website-style';
export const RECENT_ENHANCED_STYLES_KEY = 'orion-recent-enhanced-styles';
export const RECENT_ENHANCED_LAYOUTS_KEY = 'orion-recent-enhanced-layouts';
const MAX_RECENT_ENHANCED = 4;

// Boolean: whether the Website Studio builds Enhanced websites (lib/enhancedWebsites.js),
// designed after contemporary web design directions. Off by default; only an
// explicit 'true' turns it on.
export const loadEnhancedWebsites = () => {
  try {
    return safeStorage('local')?.getItem(ENHANCED_WEBSITES_KEY) === 'true';
  } catch {
    return false;
  }
};

export const saveEnhancedWebsites = (on) => {
  try {
    safeStorage('local')?.setItem(ENHANCED_WEBSITES_KEY, String(Boolean(on)));
  } catch {
    // Storage unavailable: the choice lasts for this session only.
  }
};

// The Enhanced website style the user picked: 'auto' (the AI picks one that
// fits each request) or a style id from lib/enhancedWebsites.js. Unknown ids
// fall back to 'auto' where they are used.
export const loadEnhancedStyle = () => {
  try {
    return safeStorage('local')?.getItem(ENHANCED_STYLE_KEY) || 'auto';
  } catch {
    return 'auto';
  }
};

export const saveEnhancedStyle = (style) => {
  try {
    safeStorage('local')?.setItem(ENHANCED_STYLE_KEY, String(style || 'auto'));
  } catch {
    // Storage unavailable: the choice lasts for this session only.
  }
};

const loadRecentIds = (key) => {
  try {
    const raw = safeStorage('local')?.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string' && id.trim()).slice(0, MAX_RECENT_ENHANCED) : [];
  } catch {
    return [];
  }
};

const recordRecentId = (key, id) => {
  const clean = String(id || '').trim();
  if (!clean) return;
  try {
    const next = [clean, ...loadRecentIds(key).filter((item) => item !== clean)].slice(0, MAX_RECENT_ENHANCED);
    safeStorage('local')?.setItem(key, JSON.stringify(next));
  } catch {
    // Storage unavailable: skip recording.
  }
};

// Recently used Auto styles and layout architectures so consecutive Enhanced
// builds explore varied styles and page structures instead of repeating one.
export const loadRecentEnhancedStyles = () => loadRecentIds(RECENT_ENHANCED_STYLES_KEY);
export const recordRecentEnhancedStyle = (id) => recordRecentId(RECENT_ENHANCED_STYLES_KEY, id);
export const loadRecentEnhancedLayouts = () => loadRecentIds(RECENT_ENHANCED_LAYOUTS_KEY);
export const recordRecentEnhancedLayout = (id) => recordRecentId(RECENT_ENHANCED_LAYOUTS_KEY, id);

export const CHECK_UPDATES_KEY = 'orion-check-updates';
export const DISMISSED_UPDATE_KEY = 'orion-update-dismissed';

// Boolean: whether the app asks GitHub for new releases
// (lib/updates.js, desktop updater). On by default; off is stored explicitly.
export const loadCheckUpdates = () => {
  try {
    return safeStorage('local')?.getItem(CHECK_UPDATES_KEY) !== 'false';
  } catch {
    return true;
  }
};

export const saveCheckUpdates = (enabled) => {
  try {
    safeStorage('local')?.setItem(CHECK_UPDATES_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore unavailable storage
  }
};

// Whether a drag-to-move drop in click-to-edit asks before moving the
// element. On unless the user turned it off (Settings → Workspace, or
// "Don't ask again" in the dialog itself).
export const CONFIRM_DRAG_MOVES_KEY = 'orion-confirm-drag-moves';

export const loadConfirmDragMoves = () => {
  try {
    return safeStorage('local')?.getItem(CONFIRM_DRAG_MOVES_KEY) !== 'false';
  } catch {
    return true;
  }
};

export const saveConfirmDragMoves = (enabled) => {
  try {
    safeStorage('local')?.setItem(CONFIRM_DRAG_MOVES_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore unavailable storage
  }
};

// Named for the launch splash it replaced, so turning that off still counts.
export const TITLE_SCREEN_KEY = 'orion-splash-screen';

// Boolean: whether the title screen appears on cold start.
// On by default; an explicitly saved user choice is preserved.
export const loadTitleScreen = () => {
  try {
    return safeStorage('local')?.getItem(TITLE_SCREEN_KEY) !== 'false';
  } catch {
    return true;
  }
};

export const saveTitleScreen = (enabled) => {
  try {
    safeStorage('local')?.setItem(TITLE_SCREEN_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore unavailable storage
  }
};

// The release version whose update notice the user closed, so it doesn't
// come back until an even newer one is out.
export const loadDismissedUpdate = () => {
  try {
    return safeStorage('local')?.getItem(DISMISSED_UPDATE_KEY) || '';
  } catch {
    return '';
  }
};

export const saveDismissedUpdate = (version) => {
  try {
    safeStorage('local')?.setItem(DISMISSED_UPDATE_KEY, String(version));
  } catch {
    // ignore unavailable storage
  }
};

export const AUTO_FOLLOW_CODE_KEY = 'orion-auto-follow-code';

// Boolean: whether the Code tab auto-scrolls to follow the latest streamed
// line during generation. On by default; an explicitly saved user choice is
// preserved.
export const loadAutoFollowCode = () => {
  try {
    const stored = safeStorage('local')?.getItem(AUTO_FOLLOW_CODE_KEY);
    return stored === null || stored === undefined ? true : stored === 'true';
  } catch {
    return true;
  }
};

export const CODE_AUTOCOMPLETE_KEY = 'orion-code-autocomplete';

// Boolean: whether the code view's hand editor suggests words as you type
// (lib/codeComplete.js, local only). On by default; an explicitly saved user
// choice is preserved.
export const loadCodeAutocomplete = () => {
  try {
    const stored = safeStorage('local')?.getItem(CODE_AUTOCOMPLETE_KEY);
    return stored === null || stored === undefined ? true : stored === 'true';
  } catch {
    return true;
  }
};

export const LIVE_CODE_PREVIEW_KEY = 'orion-live-code-preview';

// Boolean: whether the build overlay in the preview pane shows the streaming
// code peek while generating. On by default; an explicitly saved user choice is
// preserved.
export const loadLiveCodePreview = () => {
  try {
    const stored = safeStorage('local')?.getItem(LIVE_CODE_PREVIEW_KEY);
    return stored === null || stored === undefined ? true : stored === 'true';
  } catch {
    return true;
  }
};

export const BUILD_PANE_SIDE_KEY = 'orion-build-pane-side';

// Which side of the workspace the build pane sits on: 'left' (default) or 'right'.
export const loadBuildPaneSide = () => {
  try {
    return safeStorage('local')?.getItem(BUILD_PANE_SIDE_KEY) === 'right' ? 'right' : 'left';
  } catch {
    return 'left';
  }
};

export const START_FRESH_KEY = 'orion-start-fresh';

// Session storage survives renderer reloads but ends when the app window
// closes. Read this before mounting React so StrictMode cannot consume the
// first-launch flag twice.
export const beginAppSession = () => {
  const key = 'orion-app-session-started';
  try {
    const storage = safeStorage('session');
    const coldStart = storage?.getItem(key) !== 'true';
    storage?.setItem(key, 'true');
    if (coldStart) markStartFresh();
    return coldStart;
  } catch {
    markStartFresh();
    return true;
  }
};

// Start-fresh marker: a cold launch, leaving the current app (a new project
// or "Exit" in the side rail), or a workspace reset means page loads must land
// on the home page instead of auto-resuming the previously-open project.
// Cleared when a project is adopted (rememberProjectId), so it survives any
// number of reloads while the new-app flow is still in progress.
export const markStartFresh = () => {
  try {
    safeStorage('local')?.setItem(START_FRESH_KEY, 'true');
  } catch {
    // ignore unavailable storage
  }
};

export const clearStartFresh = () => {
  try {
    safeStorage('local')?.removeItem(START_FRESH_KEY);
  } catch {
    // ignore unavailable storage
  }
};

export const isStartFresh = () => {
  try {
    return safeStorage('local')?.getItem(START_FRESH_KEY) === 'true';
  } catch {
    return false;
  }
};

// Legacy single setting, read only to seed the build key below.
export const REASONING_EFFORT_KEY = 'orion-reasoning-effort';
// Reasoning for every code-writing call (builds, edits, error repair). Sent to /api/chat as `reasoning_effort`: one of the levels
// in EFFORT_SCALE (electron/server/reasoning.js), where Off is 'none'.
// Settings only offers the levels the active provider and model accept, and
// builds use the nearest of those, so the saved choice survives switching
// providers. The default is the model's lowest level above Off. Chat-only calls (clarifying questions,
// replies, Ask mode) always run with reasoning off.
export const BUILD_REASONING_EFFORT_KEY = 'orion-reasoning-effort-build';
export const REASONING_EFFORT_OPTIONS = EFFORT_SCALE;

// Output limits are optional device settings. No saved value means the
// provider chooses its limit, independently for building and Ask mode.
export const BUILD_MAX_TOKENS_KEY = 'orion-max-tokens-build';
export const ASK_MAX_TOKENS_KEY = 'orion-max-tokens-ask';
const outputTokensKey = (askMode) => askMode ? ASK_MAX_TOKENS_KEY : BUILD_MAX_TOKENS_KEY;

export const loadOutputTokenLimit = (askMode = false) => {
  try {
    const stored = safeStorage('local')?.getItem(outputTokensKey(askMode));
    const value = Number(stored);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
};

export const saveOutputTokenLimit = (value, askMode = false) => {
  if (value != null && (!Number.isSafeInteger(value) || value <= 0)) return;
  try {
    const storage = safeStorage('local');
    if (value == null) storage?.removeItem(outputTokensKey(askMode));
    else storage?.setItem(outputTokensKey(askMode), String(value));
  } catch { /* storage unavailable */ }
};
// The most AI steps one build may take (Settings → AI). A step is one AI
// request in the build loop: reading code, writing a file or making an edit.
// No saved value means no limit: the loop runs until the AI is done.
export const BUILD_STEP_LIMIT_KEY = 'orion-build-step-limit';

export const loadBuildStepLimit = () => {
  try {
    const value = Number(safeStorage('local')?.getItem(BUILD_STEP_LIMIT_KEY));
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
};

export const saveBuildStepLimit = (value) => {
  if (value != null && (!Number.isSafeInteger(value) || value <= 0)) return;
  try {
    const storage = safeStorage('local');
    if (value == null) storage?.removeItem(BUILD_STEP_LIMIT_KEY);
    else storage?.setItem(BUILD_STEP_LIMIT_KEY, String(value));
  } catch { /* storage unavailable */ }
};

// The longest one Agent command may run, in minutes (Settings → AI). No saved
// value means no limit of the user's: a command runs for as long as the Agent
// asks (30 minutes when it doesn't say).
export const AGENT_COMMAND_MINUTES_KEY = 'orion-agent-command-minutes';

export const loadAgentCommandMinutes = () => {
  try {
    const value = Number(safeStorage('local')?.getItem(AGENT_COMMAND_MINUTES_KEY));
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
};

export const saveAgentCommandMinutes = (value) => {
  if (value != null && (!Number.isSafeInteger(value) || value <= 0)) return;
  try {
    const storage = safeStorage('local');
    if (value == null) storage?.removeItem(AGENT_COMMAND_MINUTES_KEY);
    else storage?.setItem(AGENT_COMMAND_MINUTES_KEY, String(value));
  } catch { /* storage unavailable */ }
};

// The model Document studio's AI uses instead of the one in Settings → AI:
// { id, model }, or null for the same model. `id` is the provider the model
// belongs to, so it isn't used with another provider
// (document/aiSettings.js).
export const DOCUMENT_MODEL_KEY = 'orion-document-model';

export const loadDocumentModel = () => {
  try {
    const saved = JSON.parse(safeStorage('local')?.getItem(DOCUMENT_MODEL_KEY) || 'null');
    return typeof saved?.id === 'string' && saved.id && typeof saved.model === 'string' && saved.model
      ? { id: saved.id, model: saved.model } : null;
  } catch {
    return null;
  }
};

export const saveDocumentModel = (value) => {
  try {
    const storage = safeStorage('local');
    if (!value) storage?.removeItem(DOCUMENT_MODEL_KEY);
    else storage?.setItem(DOCUMENT_MODEL_KEY, JSON.stringify({ id: value.id, model: value.model }));
  } catch { /* storage unavailable */ }
};

// Document studio's reasoning: a level, SAME_REASONING_AS_MAIN to follow the
// Reasoning setting, or null (the default) to send no level, which every
// provider gets as reasoning off, or as little as the model allows.
export const SAME_REASONING_AS_MAIN = 'main';
export const DOCUMENT_REASONING_KEY = 'orion-document-reasoning';

export const loadDocumentReasoning = () => {
  try {
    const stored = safeStorage('local')?.getItem(DOCUMENT_REASONING_KEY);
    return stored === SAME_REASONING_AS_MAIN || (stored !== 'none' && EFFORT_SCALE.includes(stored)) ? stored : null;
  } catch {
    return null;
  }
};

export const saveDocumentReasoning = (value) => {
  try {
    const storage = safeStorage('local');
    if (!value) storage?.removeItem(DOCUMENT_REASONING_KEY);
    else storage?.setItem(DOCUMENT_REASONING_KEY, value);
  } catch { /* storage unavailable */ }
};

// 'build' | 'ask'; anything unrecognised falls back to 'build'.
export const CHAT_MODE_KEY = 'orion-chat-mode';

// 'build' | 'ask'.
export const loadChatMode = () => {
  try {
    return safeStorage('local')?.getItem(CHAT_MODE_KEY) === 'ask' ? 'ask' : 'build';
  } catch {
    return 'build';
  }
};

export const saveChatMode = (mode) => {
  try {
    safeStorage('local')?.setItem(CHAT_MODE_KEY, mode === 'ask' ? 'ask' : 'build');
  } catch {
    // ignore unavailable storage
  }
};

// The user's explicitly saved reasoning setting, or null when they haven't
// picked one yet (App.jsx then falls back to the model's lowest level above
// Off: Minimal or Low).
export const loadSavedReasoningEffort = () => {
  try {
    const storage = safeStorage('local');
    const stored = storage?.getItem(BUILD_REASONING_EFFORT_KEY) ?? storage?.getItem(REASONING_EFFORT_KEY);
    return EFFORT_SCALE.includes(stored) ? stored : null;
  } catch {
    return null;
  }
};

// The reasoning setting. Falls back to the legacy single setting, so users who
// had already picked an effort keep it; missing or unrecognised values
// default to Low (or the caller's fallback).
export const loadReasoningEffort = (fallback = 'low') => loadSavedReasoningEffort() ?? fallback;

export const BUILD_PANE_COLLAPSED_KEY = 'orion-build-pane-collapsed';

// Boolean: whether the desktop build/chat pane is collapsed so the preview fills
// the workspace. Expanded by default.
export const loadBuildPaneCollapsed = () => {
  try {
    return safeStorage('local')?.getItem(BUILD_PANE_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
};

export const saveBuildPaneCollapsed = (collapsed) => {
  try {
    safeStorage('local')?.setItem(BUILD_PANE_COLLAPSED_KEY, String(collapsed));
  } catch {
    // Storage unavailable: the preference just doesn't persist.
  }
};
