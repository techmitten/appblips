import { useMemo, useState } from 'react';
import {
  AppWindow, ArrowRight, Clock, Gamepad2, Package, Play, Plus,
  Rocket, Search, ShieldCheck, Smartphone, Store, Upload, Wrench,
} from 'lucide-react';
import { isImportedProject, isRetiredProject, normalizeStudioMode } from '../lib/constants';

const INITIAL_VISIBLE = 6;

const WORKFLOW_STEPS = [
  { id: 'build', label: 'Build APK / AAB', Icon: Wrench, soon: false },
  { id: 'publish', label: 'Play Store Publish', Icon: Upload, soon: false },
  { id: 'preview', label: 'Device Preview', Icon: Play, soon: true },
  { id: 'listing', label: 'Store Listing', Icon: Store, soon: true },
];

function formatRelativeTime(value) {
  if (!value) return '';
  const ts = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  const diffWk = Math.floor(diffDay / 7);
  if (diffWk < 5) return `${diffWk}w ago`;
  return `${Math.floor(diffDay / 30)}mo ago`;
}

function getStudioMeta(studioMode) {
  const mode = normalizeStudioMode(studioMode);
  if (mode === 'game') return { label: 'Game', Icon: Gamepad2, tone: 'game' };
  if (mode === 'website') return { label: 'Website', Icon: AppWindow, tone: 'website' };
  return { label: 'App', Icon: Smartphone, tone: 'app' };
}

export default function AndroidPublisherLanding({
  projects = [],
  onOpenAndroidStudio,
  onNewProject,
}) {
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);

  const buildableProjects = useMemo(
    () => (projects || []).filter(
      (p) => normalizeStudioMode(p.studioMode) !== 'agent' && !isImportedProject(p) && !isRetiredProject(p),
    ),
    [projects],
  );

  const filteredProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return buildableProjects;
    return buildableProjects.filter((p) => {
      const name = String(p.name || 'Untitled').toLowerCase();
      const { label } = getStudioMeta(p.studioMode);
      return name.includes(q) || label.toLowerCase().includes(q);
    });
  }, [buildableProjects, query]);

  const visibleProjects = showAll || query.trim()
    ? filteredProjects
    : filteredProjects.slice(0, INITIAL_VISIBLE);
  const hiddenCount = Math.max(0, filteredProjects.length - visibleProjects.length);
  const singleProject = visibleProjects.length === 1;

  if (!onOpenAndroidStudio) return null;

  return (
    <div className="android-hub w-full space-y-4">
      <section className="android-hub-card animate-stagger-2" aria-label="Select a project to publish">
        {/* Top bar */}
        <div className="android-hub-header">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="android-hub-section-title">Select a project</h2>
            {buildableProjects.length > 0 && (
              <span className="android-hub-count">
                {buildableProjects.length} ready
              </span>
            )}
          </div>

          {buildableProjects.length > 4 && (
            <label className="android-hub-search">
              <Search size={13} className="shrink-0 opacity-60" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter projects…"
                aria-label="Filter projects"
                className="w-32 sm:w-40 bg-transparent text-xs outline-none"
              />
            </label>
          )}
        </div>

        {/* Project list or empty state */}
        <div className="android-hub-body">
          {buildableProjects.length === 0 ? (
            <div className="android-hub-empty">
              <div className="android-hub-empty-icon" aria-hidden="true">
                <Smartphone size={22} strokeWidth={1.75} />
              </div>
              <p className="android-hub-empty-title">No saved projects yet</p>
              <p className="android-hub-empty-desc">
                Build an app, website, or game in a studio first, then come back here to package it as a signed Android APK or Play Store AAB.
              </p>
              {onNewProject && (
                <button
                  type="button"
                  onClick={() => onNewProject('app')}
                  className="android-hub-secondary-btn mt-4"
                >
                  <Plus size={14} aria-hidden="true" />
                  Create an app
                </button>
              )}
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="android-hub-empty py-6">
              <p className="android-hub-empty-desc">
                No projects match &ldquo;{query.trim()}&rdquo;.
              </p>
            </div>
          ) : (
            <>
              <div className={`grid gap-2.5 ${singleProject ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
                {visibleProjects.map((proj) => {
                  const { label, Icon, tone } = getStudioMeta(proj.studioMode);
                  const updatedLabel = formatRelativeTime(proj.updatedAt || proj.createdAt);
                  return (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => onOpenAndroidStudio({ project: proj, step: 'build' })}
                      className="android-hub-project group"
                    >
                      <span className={`android-hub-project-icon is-${tone}`} aria-hidden="true">
                        <Icon size={17} strokeWidth={1.85} />
                      </span>
                      <span className="min-w-0 flex-1 text-left">
                        <span className="android-hub-project-name block truncate">
                          {proj.name || 'Untitled'}
                        </span>
                        <span className="android-hub-project-meta mt-0.5 flex items-center gap-1.5 text-[11px]">
                          <span>{label}</span>
                          {updatedLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 truncate">
                                <Clock size={10} className="shrink-0 opacity-75" aria-hidden="true" />
                                {updatedLabel}
                              </span>
                            </>
                          )}
                        </span>
                      </span>
                      <ArrowRight
                        size={15}
                        aria-hidden="true"
                        className="android-hub-project-arrow shrink-0"
                      />
                    </button>
                  );
                })}
              </div>

              {hiddenCount > 0 && (
                <div className="mt-3 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowAll(true)}
                    className="android-hub-more-btn"
                  >
                    Show {hiddenCount} more {hiddenCount === 1 ? 'project' : 'projects'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer: capabilities + primary workspace CTA */}
        <div className="android-hub-footer">
          <div className="android-hub-trust">
            <span className="android-hub-trust-item">
              <Package size={13} className="text-emerald-500 shrink-0" aria-hidden="true" />
              APK &amp; Play Store AAB
            </span>
            <span className="android-hub-trust-item">
              <ShieldCheck size={13} className="text-emerald-500 shrink-0" aria-hidden="true" />
              Encrypted signing key
            </span>
          </div>

          <button
            type="button"
            onClick={() => onOpenAndroidStudio({ project: null, step: 'build' })}
            className="android-hub-cta"
          >
            <Rocket size={14} aria-hidden="true" />
            <span>Open App Publisher</span>
            <ArrowRight size={14} className="android-hub-cta-arrow" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Workflow pipeline strip */}
      <nav
        className="android-hub-steps animate-stagger-3"
        aria-label="App Publisher (Beta) steps"
      >
        {WORKFLOW_STEPS.map(({ id, label, Icon, soon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onOpenAndroidStudio({ project: null, step: id === 'publish' ? 'build' : id })}
            className={`android-hub-step${soon ? ' is-soon' : ''}`}
          >
            <Icon size={13} className={soon ? 'opacity-65' : 'text-emerald-500'} aria-hidden="true" />
            <span>{label}</span>
            {soon && <span className="android-hub-soon-tag">Soon</span>}
          </button>
        ))}
      </nav>
    </div>
  );
}
