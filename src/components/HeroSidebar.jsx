import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FolderOpen, Settings, PanelLeftClose, PanelLeftOpen, Plus, User,
  CircleHelp, MessageSquare, MessageSquareOff, MessageSquarePlus, Plug, Menu, X, Github, ShieldCheck, ScrollText,
  History, Compass, Sun, Moon, DoorOpen, Power,
  Sparkles, LayoutTemplate, FolderUp, Store, Rocket, Megaphone, BookOpen, ArrowDownUp, Download, FolderDown, Mail,
} from 'lucide-react';
import { DOCS_URL, GITHUB_URL, DISCORD_URL } from '../lib/constants';
import { PRIVACY_URL, TERMS_URL } from '../lib/legal';
import { SHORTCUT_HINTS } from '../lib/shortcuts';
import { isDesktop, isAndroidPublisherEnabled, desktopBridge } from '../lib/desktop';
import { loadHeroRailCollapsed, saveHeroRailCollapsed } from '../lib/config';
import { displayBuildPrompt } from '../lib/buildMessages';
import {
  getAndroidClerkUser,
  subscribeAndroidClerk,
  restoreAndroidClerkUserIfSignedIn,
} from '../lib/androidClerk';
import DiscordIcon from './DiscordIcon';
import FeedbackModal from './FeedbackModal';
import RailMenu, { railMenuItemClass } from './RailMenu';
import { BetaBadge } from './PublishControls';

const STUDIO_SUBTITLES = {
  auto: 'Auto Studio',
  app: 'App Studio',
  website: 'Website Studio',
  game: 'Game Studio',
  agent: 'Live Agent',
  android: 'App Publisher (Beta)',
};

// Saved projects shown in the mobile menu; All projects opens the Saved
// projects window with the rest.
const MAX_RECENTS = 5;

// The project's versions for the History menu: newest first, grouped by chat
// session (newest session first). Each session is labelled Build N, or Chat N
// when every prompt in it was sent in Ask mode.
const historyGroups = (versions, chatSessions) => {
  const sessions = chatSessions.length > 0
    ? chatSessions
    : (versions.length > 0 ? [{ id: 'all', start: 0, end: versions.length - 1 }] : []);
  return sessions.map((session, position) => {
    const items = versions.slice(session.start, session.end + 1);
    const isAsk = items.length > 0 && items.every((ver) => ver.chatMode === 'ask');
    return {
      id: session.id ?? `session-${session.start}`,
      label: `${isAsk ? 'Chat' : 'Build'} ${position + 1}`,
      rows: items.map((ver, i) => ({ ver, idx: session.start + i })).reverse(),
    };
  }).reverse();
};

// Side rail of the studio shell (HeroLanding), shown from the home page
// through the whole build. On desktop it starts expanded (icon + label) and
// can be collapsed to a compact icon strip; the choice persists in localStorage.
// Keys with a list (Import & Export, History, Help) open a small menu beside
// the key; Projects opens the Saved projects window. Below `lg` it folds into
// a compact top bar with a slide-out menu.
//
// `caption` is the short word shown under the icon when collapsed (and as the
// fallback label); `expandedLabel` is the full row label when expanded; `label`
// names the key for screen readers; `tip` is a hover hint shown when collapsed
// or when it adds context beyond the label.
function RailItem({
  ref,
  icon: Icon,
  iconNode = null,
  caption,
  expandedLabel = caption,
  label = caption,
  tip,
  badge = null,
  collapsed = false,
  onClick,
  onMouseEnter,
  onMouseLeave,
  primary = false,
  active = false,
  tour,
  tipKey,
  ariaPressed,
  ariaExpanded,
  ariaCurrent,
  ariaHaspopup,
}) {
  const className = `hero-rail-item${primary ? ' hero-rail-item-primary' : ''}${active ? ' hero-rail-item-active' : ''}${collapsed ? ' is-collapsed' : ''}`;
  const showTip = collapsed ? (tip || expandedLabel || caption) : (tip && tip !== expandedLabel && tip !== caption ? tip : null);
  const tipProps = showTip
    ? { 'data-tip': showTip, 'data-tip-side': 'right', 'data-tip-key': tipKey }
    : {};
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={className}
      aria-label={label}
      aria-haspopup={ariaHaspopup}
      aria-pressed={ariaPressed}
      aria-expanded={ariaExpanded}
      aria-current={ariaCurrent}
      data-tour={tour}
      {...tipProps}
    >
      {iconNode || <Icon size={collapsed ? 19 : 17} aria-hidden="true" className="shrink-0" />}
      <span className="hero-rail-label" aria-hidden="true">{expandedLabel}</span>
      <span className="hero-rail-caption" aria-hidden="true">{caption}</span>
      {badge}
    </button>
  );
}

export default function HeroSidebar({
  studioMode = null,
  headerStudio = null,
  onNewProject,
  onAndroidCheck,
  onOpenTemplates,
  onImportSite,
  onExport = null,
  onExportReactProject = null,
  onOpenStore,
  whatsNewOpen = false,
  onToggleWhatsNew,
  contactOpen = false,
  onToggleContact,
  onOpenApps,
  savedAppsCount = 0,
  recents = [],
  currentProjectId = null,
  onLoadProject,
  onOpenSettings,
  onOpenAccount,
  onOpenExtensions,
  workspaceActive = false,
  buildPaneCollapsed = false,
  onToggleBuildPane = null,
  versions = [],
  chatSessions = [],
  currentVersionIndex = -1,
  onSwitchVersion,
  onStartTour,
  resolvedTheme = 'dark',
  onToggleTheme,
  onExit,
  mobileView,
  onMobileViewChange,
  onNewChat,
  canNewChat = false,
}) {
  const recentProjects = recents.slice(0, MAX_RECENTS);

  const [clerkUser, setClerkUser] = useState(() => (isAndroidPublisherEnabled ? getAndroidClerkUser() : null));
  useEffect(() => {
    if (!isAndroidPublisherEnabled) return undefined;
    let active = true;
    const unsubscribe = subscribeAndroidClerk((nextUser) => {
      if (active) setClerkUser(nextUser);
    });
    if (!getAndroidClerkUser()) {
      restoreAndroidClerkUserIfSignedIn().then((restored) => {
        if (active && restored) setClerkUser(restored);
      }).catch(() => {});
    }
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Desktop rail starts expanded and persists the user's collapse choice.
  const [collapsed, setCollapsed] = useState(() => loadHeroRailCollapsed());
  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      saveHeroRailCollapsed(next);
      return next;
    });
  };

  const isAndroidWorkspace = workspaceActive && studioMode === 'android';
  const showHistory = workspaceActive && studioMode !== 'agent';
  const groups = showHistory ? historyGroups(versions, chatSessions) : [];
  const showGroupLabels = groups.length > 1;
  const versionLabel = (idx) => (idx === currentVersionIndex ? `Version ${idx + 1}, current` : `Restore version ${idx + 1}`);
  const brandTitle = isAndroidWorkspace ? <>AppBlips / App Publisher<BetaBadge /></> : 'AppBlips';
  const brandSubtitle = isAndroidWorkspace
    ? 'Personal Workspace'
    : (STUDIO_SUBTITLES[studioMode] || 'Auto Studio');

  // On the home page the studio you are in is the current one.
  const currentStudio = workspaceActive || whatsNewOpen || contactOpen ? null : studioMode;
  const showPublish = isAndroidPublisherEnabled && Boolean(onNewProject);
  const handlePublish = () => {
    if (currentStudio !== 'android') onNewProject?.('android');
    else onAndroidCheck?.();
  };

  // Help: the docs, the tour, What's New, Contact and Feedback share one key and menu.
  // Hovering Help opens the menu automatically; a short close delay lets the pointer
  // cross the gap from the rail button into the portaled RailMenu.
  const helpRef = useRef(null);
  const helpCloseTimerRef = useRef(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpHoverOpen, setHelpHoverOpen] = useState(false);
  const clearHelpCloseTimer = () => {
    if (helpCloseTimerRef.current) {
      clearTimeout(helpCloseTimerRef.current);
      helpCloseTimerRef.current = null;
    }
  };
  useEffect(() => () => clearHelpCloseTimer(), []);
  const openHelpByHover = () => {
    clearHelpCloseTimer();
    setHelpHoverOpen(true);
    setHelpOpen(true);
  };
  const scheduleCloseHelp = () => {
    clearHelpCloseTimer();
    helpCloseTimerRef.current = setTimeout(() => {
      helpCloseTimerRef.current = null;
      setHelpOpen(false);
    }, 140);
  };
  const closeHelp = (refocus = true) => {
    clearHelpCloseTimer();
    setHelpOpen(false);
    if (refocus) helpRef.current?.focus({ preventScroll: true });
  };
  const fromHelp = (fn) => () => { closeHelp(false); fn?.(); };

  // History and Import & Export: a click opens a menu beside the key; picking
  // an item, Escape or a click elsewhere closes it.
  const historyRef = useRef(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const closeHistory = (refocus = true) => {
    setHistoryOpen(false);
    if (refocus) historyRef.current?.focus({ preventScroll: true });
  };
  const transferRef = useRef(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const closeTransfer = (refocus = true) => {
    setTransferOpen(false);
    if (refocus) transferRef.current?.focus({ preventScroll: true });
  };
  const fromTransfer = (fn) => () => { closeTransfer(false); fn?.(); };
  const hasTransfer = Boolean(onImportSite || onExport || workspaceActive);
  const exportHint = 'Open a project to export it';

  // Slide-out menu below lg.
  const [menuOpen, setMenuOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);
  // Closes first so a modal (Settings, Saved projects) doesn't open over the panel.
  const fromMenu = (fn) => () => { setMenuOpen(false); fn?.(); };
  const themeTip = resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  const ThemeIcon = resolvedTheme === 'dark' ? Sun : Moon;

  return (
    <>
    <aside
      className={`hero-rail shrink-0 flex flex-row lg:flex-col items-center lg:items-stretch gap-1 px-2 py-2 lg:px-2.5 lg:py-0${collapsed ? ' is-collapsed' : ' is-expanded'}`}
      data-collapsed={collapsed ? 'true' : 'false'}
      aria-label="Studio navigation"
    >
      <div className="hero-rail-brand flex items-center gap-2 px-1 min-w-0">
        {/* Brand emblem + title/subtitle when expanded on desktop. */}
        {(() => {
          const brandContent = (
            <>
              <span className="hero-rail-brand-badge" aria-hidden="true">
                <img src="/favicon.svg" alt="" width={512} height={512} className="hero-rail-logo-mark" draggable={false} />
              </span>
              <span className="hero-rail-brand-text hidden lg:flex flex-col min-w-0">
                <span className="hero-rail-brand-title truncate">{brandTitle}</span>
                <span className="hero-rail-brand-sub truncate">{brandSubtitle}</span>
              </span>
            </>
          );
          return onNewProject ? (
            <button
              type="button"
              onClick={() => onNewProject('auto')}
              className="hero-rail-brand-mark flex items-center min-w-0 shrink-0 lg:flex-1"
              aria-label="AppBlips — New project"
            >
              {brandContent}
            </button>
          ) : (
            <span className="hero-rail-brand-mark flex items-center min-w-0 shrink-0 lg:flex-1" role="img" aria-label="AppBlips">
              {brandContent}
            </span>
          );
        })()}
        {headerStudio && (
          <p className="hero-crumbs hero-crumbs-header">
            <span className="hero-crumbs-current">{headerStudio}</span>
          </p>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          className="hero-rail-collapse-btn hidden lg:inline-flex"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          data-tip={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          data-tip-side="right"
        >
          {collapsed ? <PanelLeftOpen size={16} aria-hidden="true" /> : <PanelLeftClose size={16} aria-hidden="true" />}
        </button>
      </div>

      {/* Below lg the workspace shows one pane at a time; the Chat/Preview
          switch and the new-chat key ride in this top bar. */}
      {workspaceActive && onMobileViewChange && (
        <div
          className="header-view-switch nav-segmented-group nav-segmented-compact lg:hidden min-w-0 flex-1 max-w-56 ml-auto"
          role="group"
          aria-label="Workspace view"
        >
          <button
            type="button"
            onClick={() => onMobileViewChange('chat')}
            aria-pressed={mobileView === 'chat'}
            className={`nav-segmented-btn flex-1 text-xs uppercase tracking-wider font-bold ${mobileView === 'chat' ? 'nav-segmented-btn-active' : ''}`}
          >
            Chat
          </button>
          <button
            type="button"
            onClick={() => onMobileViewChange('preview')}
            aria-pressed={mobileView === 'preview'}
            className={`nav-segmented-btn flex-1 text-xs uppercase tracking-wider font-bold ${mobileView === 'preview' ? 'nav-segmented-btn-active' : ''}`}
          >
            Preview
          </button>
        </div>
      )}

      <div className="ml-auto flex items-center gap-1 lg:hidden">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          className="hero-menu-btn"
          data-tour="menu"
          aria-label="Open menu"
          aria-expanded={menuOpen}
          aria-controls="hero-mobile-menu"
        >
          <Menu size={18} aria-hidden="true" />
        </button>
      </div>

      <nav className="hero-rail-nav hidden lg:flex flex-col items-stretch lg:flex-1 min-h-0" aria-label="Studio actions">
        {/* Create: the ways to begin, one block so the home tour can point
            at it, then the App Store to find something to start from. */}
        <div className="flex flex-col items-stretch gap-1" data-tour="start">
          <RailItem
            icon={isAndroidWorkspace ? Plus : Sparkles}
            caption="New"
            expandedLabel={isAndroidWorkspace ? 'New Build' : 'New project'}
            label="New project"
            tip="Start a new project (auto-picks App, Website or Game)"
            collapsed={collapsed}
            primary
            onClick={() => onNewProject?.('auto')}
            active={currentStudio === 'auto'}
            ariaCurrent={currentStudio === 'auto' ? 'page' : undefined}
          />
          {onOpenTemplates && (
            <RailItem
              icon={LayoutTemplate}
              caption="Templates"
              expandedLabel="Templates"
              tip="Start from a ready-made website template"
              collapsed={collapsed}
              onClick={onOpenTemplates}
              ariaHaspopup="dialog"
            />
          )}
          {hasTransfer && (
            <>
              <RailItem
                ref={transferRef}
                icon={ArrowDownUp}
                caption="Import & Export"
                expandedLabel="Import & Export"
                tip="Import a site or export this project"
                collapsed={collapsed}
                onClick={() => setTransferOpen((open) => !open)}
                ariaHaspopup="menu"
                ariaExpanded={transferOpen}
              />
              <RailMenu open={transferOpen} onClose={closeTransfer} anchorRef={transferRef} label="Import & Export" align="top" width={240}>
                {onImportSite && (
                  <button type="button" role="menuitem" className={railMenuItemClass} onClick={fromTransfer(onImportSite)} title="Import a project exported from AppBlips">
                    <FolderUp size={15} aria-hidden="true" />
                    Import a site
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className={`${railMenuItemClass} disabled:cursor-not-allowed disabled:opacity-50`}
                  onClick={fromTransfer(onExport)}
                  disabled={!onExport}
                  title={onExport ? 'Download this project' : exportHint}
                >
                  <Download size={15} aria-hidden="true" />
                  Export project
                </button>
                {onExportReactProject && (
                  <button type="button" role="menuitem" className={railMenuItemClass} onClick={fromTransfer(onExportReactProject)} title="A Vite project for developers. Needs Node.js and npm install to run.">
                    <FolderDown size={15} aria-hidden="true" />
                    Export as React project
                  </button>
                )}
              </RailMenu>
            </>
          )}
        </div>
        {onOpenStore && (
          <RailItem
            icon={Store}
            caption="App Store"
            expandedLabel={isAndroidWorkspace ? 'App Store Connect' : 'App Store'}
            tip="Find and install apps built with AppBlips"
            collapsed={collapsed}
            tour="explore"
            onClick={onOpenStore}
          />
        )}
        {showPublish && (
          <RailItem
            icon={Rocket}
            caption={<>App Publisher <span className="block text-[9px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">Beta</span></>}
            expandedLabel={<>App Publisher<BetaBadge /></>}
            label="App Publisher (Beta) (APK & Play Store AAB)"
            tip="App Publisher (Beta) (APK & Play Store AAB)"
            collapsed={collapsed}
            tour="publisher"
            onClick={handlePublish}
            active={currentStudio === 'android'}
            ariaCurrent={currentStudio === 'android' ? 'page' : undefined}
          />
        )}

        {/* Library: saved projects, and this project's versions. */}
        <span className="hero-rail-sep" role="separator" />
        <RailItem
          icon={FolderOpen}
          caption="Projects"
          expandedLabel="Projects"
          label={savedAppsCount > 0 ? `Saved projects (${savedAppsCount})` : 'Saved projects'}
          tip="My saved projects"
          tipKey={SHORTCUT_HINTS.apps}
          collapsed={collapsed}
          badge={savedAppsCount > 0 ? <span className="hero-rail-count" aria-hidden="true">{savedAppsCount}</span> : null}
          tour="apps"
          onClick={onOpenApps}
          ariaHaspopup="dialog"
        />
        {showHistory && (
          <div className="flex flex-col items-stretch" data-tour="history">
            <RailItem
              ref={historyRef}
              icon={History}
              caption="History"
              expandedLabel={isAndroidWorkspace ? 'Build History' : 'History'}
              label={versions.length > 0 ? `History (${versions.length} versions)` : 'History'}
              tip="Versions of this project"
              collapsed={collapsed}
              badge={versions.length > 0 ? <span className="hero-rail-count" aria-hidden="true">{versions.length}</span> : null}
              onClick={() => setHistoryOpen((open) => !open)}
              ariaHaspopup="menu"
              ariaExpanded={historyOpen}
            />
            <RailMenu open={historyOpen} onClose={closeHistory} anchorRef={historyRef} label="Version history" align="top" width={300}>
              {versions.length === 0 && (
                <p className="px-2.5 py-2 text-sm text-slate-500 dark:text-white/55">No versions yet. Each build you make is saved here.</p>
              )}
              {groups.map((group) => (
                <div key={group.id} role="group" aria-label={showGroupLabels ? group.label : undefined}>
                  {showGroupLabels && <p className="rail-menu-group" aria-hidden="true">{group.label}</p>}
                  {group.rows.map(({ ver, idx }) => {
                    const current = idx === currentVersionIndex;
                    const text = displayBuildPrompt(ver) || 'Untitled change';
                    return (
                      <button
                        key={ver.id ?? idx}
                        type="button"
                        role="menuitem"
                        className={`${railMenuItemClass} rail-menu-version${current ? ' is-current' : ''}`}
                        aria-current={current ? 'true' : undefined}
                        aria-label={`${versionLabel(idx)}: ${text}`}
                        title={ver.timestamp ? `${text} · ${ver.timestamp}` : text}
                        onClick={() => { closeHistory(false); onSwitchVersion?.(idx); }}
                      >
                        <span className="rail-menu-version-num">v{idx + 1}</span>
                        <span className="truncate">{text}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </RailMenu>
          </div>
        )}
        <span className="hidden lg:block lg:flex-1" aria-hidden="true" />

        {/* Settings */}
        {clerkUser && onOpenAccount && (
          <RailItem icon={User} caption="Account" expandedLabel="Account" tip="Manage your account" collapsed={collapsed} onClick={onOpenAccount} />
        )}
        <RailItem icon={Plug} caption="Extensions" expandedLabel="Extensions" tip="Connect services like forms, payments and analytics" collapsed={collapsed} tour="extensions" onClick={onOpenExtensions} />
        <RailItem icon={Settings} caption="Settings" expandedLabel="Settings" collapsed={collapsed} tour="settings" onClick={onOpenSettings} />
        <RailItem
          icon={ThemeIcon}
          caption={resolvedTheme === 'dark' ? 'Light' : 'Dark'}
          expandedLabel={resolvedTheme === 'dark' ? 'Light Mode' : 'Dark Mode'}
          label={themeTip}
          tip={themeTip}
          collapsed={collapsed}
          onClick={onToggleTheme}
        />

        {/* Help: one key, one menu. Lit while What's New is open, since
            that panel is opened from here. */}
        <RailItem
          ref={helpRef}
          icon={CircleHelp}
          caption="Help"
          expandedLabel="Help & Docs"
          label="Help"
          tip={helpOpen ? undefined : 'Docs, tour, updates and feedback'}
          collapsed={collapsed}
          tour="help"
          onClick={() => {
            clearHelpCloseTimer();
            // Clicking Help only ever opens the menu; it never closes it. It still
            // closes when the pointer leaves, on Escape, outside click, or item pick.
            setHelpHoverOpen(false);
            setHelpOpen(true);
          }}
          onMouseEnter={openHelpByHover}
          onMouseLeave={scheduleCloseHelp}
          active={whatsNewOpen || contactOpen}
          ariaHaspopup="menu"
          ariaExpanded={helpOpen}
        />
        <RailMenu
          open={helpOpen}
          onClose={closeHelp}
          anchorRef={helpRef}
          label="Help"
          focusOnOpen={!helpHoverOpen}
          onMouseEnter={clearHelpCloseTimer}
          onMouseLeave={scheduleCloseHelp}
        >
          <a href={DOCS_URL} target="_blank" rel="noopener noreferrer" role="menuitem" className={railMenuItemClass} onClick={() => closeHelp(false)}>
            <BookOpen size={15} aria-hidden="true" />
            Documentation
          </a>
          {onStartTour && (
            <button type="button" role="menuitem" className={railMenuItemClass} onClick={fromHelp(onStartTour)}>
              <Compass size={15} aria-hidden="true" />
              Take the tour
            </button>
          )}
          {onToggleWhatsNew && (
            <button type="button" role="menuitemcheckbox" aria-checked={whatsNewOpen} className={railMenuItemClass} onClick={fromHelp(onToggleWhatsNew)}>
              <Megaphone size={15} aria-hidden="true" />
              What’s New
            </button>
          )}
          {onToggleContact && (
            <button type="button" role="menuitemcheckbox" aria-checked={contactOpen} className={railMenuItemClass} onClick={fromHelp(onToggleContact)}>
              <Mail size={15} aria-hidden="true" />
              Contact
            </button>
          )}
          <button type="button" role="menuitem" className={railMenuItemClass} onClick={fromHelp(() => setFeedbackOpen(true))}>
            <MessageSquare size={15} aria-hidden="true" />
            Send feedback
          </button>
        </RailMenu>
        {workspaceActive && onToggleBuildPane && (
          <RailItem
            icon={buildPaneCollapsed ? MessageSquare : MessageSquareOff}
            caption={buildPaneCollapsed ? 'Show chat' : 'Hide chat'}
            expandedLabel={buildPaneCollapsed ? 'Show chat' : 'Hide chat'}
            tip={buildPaneCollapsed ? 'Show the build/chat pane' : 'Hide the build/chat pane'}
            collapsed={collapsed}
            onClick={onToggleBuildPane}
            ariaPressed={buildPaneCollapsed}
            active={buildPaneCollapsed}
          />
        )}
        {workspaceActive && (
          <>
            <span className="hero-rail-sep" role="separator" />
            <RailItem
              icon={DoorOpen}
              caption="Exit"
              expandedLabel="Exit Workspace"
              label="Exit"
              tip="Close this project and go to the home page"
              collapsed={collapsed}
              onClick={onExit}
            />
            {isDesktop && (
              <RailItem icon={Power} caption="Quit" expandedLabel="Quit App" label="Quit" tip="Quit AppBlips" collapsed={collapsed} onClick={() => desktopBridge.app.quit()} />
            )}
          </>
        )}

      </nav>
    </aside>

    {/* Mobile slide-out menu (below lg). Always mounted so it can animate;
        `inert` keeps the closed panel out of tab order. Its panel styles live
        in studio-choice.css. */}
    <div className="hero-menu lg:hidden" data-open={menuOpen}>
      <div className="studio-menu-backdrop" onClick={() => setMenuOpen(false)} aria-hidden="true" />
      <aside id="hero-mobile-menu" className="studio-menu-panel" aria-label="Menu" inert={!menuOpen}>
        <div className="studio-menu-head">
          <span className="text-sm font-semibold">Menu</span>
          <button type="button" onClick={() => setMenuOpen(false)} aria-label="Close menu" className="hero-menu-btn">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="studio-menu-list">
          <p className="studio-menu-heading">Create</p>
          <button
            type="button"
            className="studio-menu-item"
            aria-current={currentStudio === 'auto' ? 'page' : undefined}
            onClick={fromMenu(() => onNewProject?.('auto'))}
          >
            <Sparkles size={18} aria-hidden="true" /> New project
          </button>
          {onOpenTemplates && (
            <button type="button" className="studio-menu-item" onClick={fromMenu(onOpenTemplates)}>
              <LayoutTemplate size={18} aria-hidden="true" /> Templates
            </button>
          )}
          {onOpenStore && (
            <button type="button" className="studio-menu-item" onClick={fromMenu(onOpenStore)}>
              <Store size={18} aria-hidden="true" /> App Store
            </button>
          )}
          {showPublish && (
            <button
              type="button"
              className="studio-menu-item"
              aria-current={currentStudio === 'android' ? 'page' : undefined}
              onClick={fromMenu(handlePublish)}
            >
              <Rocket size={18} aria-hidden="true" /> <span>App Publisher<BetaBadge /></span>
            </button>
          )}
          {hasTransfer && (
            <>
              <div className="studio-menu-sep" role="separator" />
              <p className="studio-menu-heading">Import &amp; Export</p>
              {onImportSite && (
                <button type="button" className="studio-menu-item" onClick={fromMenu(onImportSite)}>
                  <FolderUp size={18} aria-hidden="true" /> Import a site
                </button>
              )}
              <button type="button" className="studio-menu-item" disabled={!onExport} title={onExport ? undefined : exportHint} onClick={fromMenu(onExport)}>
                <Download size={18} aria-hidden="true" /> Export project
              </button>
              {onExportReactProject && (
                <button type="button" className="studio-menu-item" onClick={fromMenu(onExportReactProject)}>
                  <FolderDown size={18} aria-hidden="true" /> Export as React project
                </button>
              )}
            </>
          )}
          {workspaceActive && ((canNewChat && onNewChat) || (showHistory && versions.length > 0)) && (
            <>
              <div className="studio-menu-sep" role="separator" />
              <p className="studio-menu-heading">This project</p>
              {canNewChat && onNewChat && (
                <button type="button" className="studio-menu-item" onClick={fromMenu(onNewChat)}>
                  <MessageSquarePlus size={18} aria-hidden="true" /> New chat
                </button>
              )}
              {showHistory && versions.length > 0 && (
                <>
                  <span className="studio-menu-subheading" id="hero-menu-history">History</span>
                  <ul className="flex flex-col" aria-labelledby="hero-menu-history">
                    {groups.map((group) => group.rows.map(({ ver, idx }, i) => {
                      const current = idx === currentVersionIndex;
                      const text = displayBuildPrompt(ver) || 'Untitled change';
                      return (
                        <li key={ver.id ?? idx}>
                          {showGroupLabels && i === 0 && <span className="studio-menu-subheading">{group.label}</span>}
                          <button
                            type="button"
                            className="studio-menu-item studio-menu-version"
                            aria-current={current ? 'true' : undefined}
                            aria-label={`${versionLabel(idx)}: ${text}`}
                            onClick={fromMenu(() => onSwitchVersion?.(idx))}
                          >
                            <span className="studio-menu-version-num">v{idx + 1}</span>
                            <span className="truncate">{text}</span>
                          </button>
                        </li>
                      );
                    }))}
                  </ul>
                </>
              )}
            </>
          )}
          <div className="studio-menu-sep" role="separator" />
          <p className="studio-menu-heading">Projects</p>
          {recentProjects.map((project) => (
            <button
              key={project.id}
              type="button"
              className="studio-menu-item"
              aria-current={project.id === currentProjectId ? 'true' : undefined}
              onClick={fromMenu(() => onLoadProject?.(project))}
            >
              <span className="truncate">{project.name}</span>
            </button>
          ))}
          <button type="button" className="studio-menu-item" onClick={fromMenu(onOpenApps)}>
            <FolderOpen size={18} aria-hidden="true" /> All projects{savedAppsCount > 0 ? ` (${savedAppsCount})` : ''}
          </button>
          <div className="studio-menu-sep" role="separator" />
          <p className="studio-menu-heading">Settings</p>
          {clerkUser && onOpenAccount && (
            <button type="button" className="studio-menu-item" onClick={fromMenu(onOpenAccount)}>
              <User size={18} aria-hidden="true" /> Account
            </button>
          )}
          <button type="button" className="studio-menu-item" onClick={fromMenu(onOpenExtensions)}>
            <Plug size={18} aria-hidden="true" /> Extensions
          </button>
          <button type="button" className="studio-menu-item" onClick={fromMenu(onOpenSettings)}>
            <Settings size={18} aria-hidden="true" /> Settings
          </button>
          <button type="button" className="studio-menu-item" onClick={fromMenu(onToggleTheme)}>
            <ThemeIcon size={18} aria-hidden="true" /> {resolvedTheme === 'dark' ? 'Light theme' : 'Dark theme'}
          </button>
          <div className="studio-menu-sep" role="separator" />
          <p className="studio-menu-heading">Help</p>
          <a href={DOCS_URL} target="_blank" rel="noopener noreferrer" className="studio-menu-item" onClick={fromMenu()}>
            <BookOpen size={18} aria-hidden="true" /> Documentation
          </a>
          {onStartTour && (
            <button type="button" className="studio-menu-item" onClick={fromMenu(onStartTour)}>
              <Compass size={18} aria-hidden="true" /> Take the tour
            </button>
          )}
          {onToggleWhatsNew && (
            <button type="button" className="studio-menu-item" onClick={fromMenu(onToggleWhatsNew)}>
              <Megaphone size={18} aria-hidden="true" /> What’s New
            </button>
          )}
          {onToggleContact && (
            <button type="button" className="studio-menu-item" onClick={fromMenu(onToggleContact)}>
              <Mail size={18} aria-hidden="true" /> Contact
            </button>
          )}
          <button type="button" className="studio-menu-item" onClick={fromMenu(() => setFeedbackOpen(true))}>
            <MessageSquare size={18} aria-hidden="true" /> Send feedback
          </button>
          <div className="studio-menu-sep" role="separator" />
          <p className="studio-menu-heading">Community &amp; legal</p>
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="studio-menu-item" onClick={fromMenu()}>
            <Github size={18} aria-hidden="true" /> GitHub
          </a>
          <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer" className="studio-menu-item" onClick={fromMenu()}>
            <DiscordIcon size={18} /> Discord
          </a>
          <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className="studio-menu-item" onClick={fromMenu()}>
            <ShieldCheck size={18} aria-hidden="true" /> Privacy Policy
          </a>
          <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" className="studio-menu-item" onClick={fromMenu()}>
            <ScrollText size={18} aria-hidden="true" /> Terms of Service
          </a>
          {workspaceActive && (
            <>
              <div className="studio-menu-sep" role="separator" />
              <button type="button" className="studio-menu-item" aria-label="Exit to the home page" onClick={fromMenu(onExit)}>
                <DoorOpen size={18} aria-hidden="true" /> Exit
              </button>
              {isDesktop && (
                <button type="button" className="studio-menu-item" aria-label="Quit AppBlips" onClick={() => desktopBridge.app.quit()}>
                  <Power size={18} aria-hidden="true" /> Quit App
                </button>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
    {feedbackOpen && createPortal(
      <FeedbackModal onClose={() => setFeedbackOpen(false)} />,
      document.body,
    )}
    </>
  );
}
