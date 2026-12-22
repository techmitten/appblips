import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, AppWindow, Bell, Check, CheckCircle2, ChevronDown, ChevronRight,
  Circle, Clock, Copy, Download, ExternalLink, Gamepad2, KeyRound,
  Loader2, Lock, LogOut, MonitorSmartphone, Package, Play, RefreshCw, Search,
  Settings, ShieldCheck, Smartphone, SquarePen, Store, Upload, Wrench, X, XCircle, Zap,
} from 'lucide-react';
import { suggestPackageId, packageIdError } from '../../build-server/lib/packageId.js';
import { APP_NAME_MAX } from '../../build-server/lib/meta.js';
import { DOCS_URL, isImportedProject, isRetiredProject, normalizeStudioMode } from '../lib/constants.js';
import {
  loadAndroidClerk, getAndroidClerkUser, subscribeAndroidClerk,
  openAndroidSignIn, signOutAndroid, clearPendingAndroidAuth,
} from '../lib/androidClerk.js';
import {
  fetchAndroidConfig, listAndroidApps, submitAndroidBuild,
  pollAndroidJob, cancelAndroidJob, fetchAndroidKeystore,
} from '../lib/androidBuildClient.js';
import { packageProjectForAndroid } from '../lib/androidProjectZip.js';
import { BetaBadge } from './PublishControls';

const STEPS = [
  { id: 'build', label: 'Build', icon: Wrench, phase: 2 },
  { id: 'preview', label: 'Preview', icon: Play, phase: 3 },
  { id: 'listing', label: 'Listing', icon: Store, phase: 4 },
  { id: 'publish', label: 'Publish', icon: Upload, phase: 2 },
];

const STAGES = [
  { id: 'queued', label: 'Queued' },
  { id: 'web', label: 'Web & offline libraries' },
  { id: 'android', label: 'Android build' },
  { id: 'signing', label: 'Signing' },
  { id: 'uploading', label: 'Uploading' },
  { id: 'done', label: 'Ready' },
];

const ACTIVE_STATUSES = new Set(['queued', 'web', 'android', 'signing', 'uploading']);

const formatBytes = (bytes) => {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
};

const formatRelativeTime = (value) => {
  if (!value) return 'Recently';
  const ts = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ts)) return 'Recently';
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
};

const studioDisplayLabel = (studioMode) => {
  const mode = normalizeStudioMode(studioMode);
  if (mode === 'website') return 'Website';
  if (mode === 'game') return 'Game';
  return 'App';
};

const studioSelectedTag = (studioMode) => {
  const mode = normalizeStudioMode(studioMode);
  if (mode === 'website') return 'Web App';
  if (mode === 'game') return 'Game';
  return 'App';
};

function ProjectStudioIcon({ studioMode, size = 17 }) {
  const mode = normalizeStudioMode(studioMode);
  if (mode === 'game') return <Gamepad2 size={size} aria-hidden="true" />;
  if (mode === 'website') return <AppWindow size={size} aria-hidden="true" />;
  return <Smartphone size={size} aria-hidden="true" />;
}

function userInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  return parts.slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

function readImageDimensions(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that image. Use a PNG, JPEG, or WebP file.'));
    };
    img.src = url;
  });
}

function downloadBase64File(base64, fileName, mime = 'application/x-pkcs12') {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function CopyRow({ label, value, secret = false }) {
  const [copied, setCopied] = useState(false);
  const [revealed, setRevealed] = useState(!secret);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
  };
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 px-3 py-2 text-xs">
      <div className="min-w-0 flex-1">
        <span className="block text-[11px] font-medium text-slate-500">{label}</span>
        <code className="block truncate font-mono text-slate-900">
          {revealed ? value : '••••••••••••••••'}
        </code>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {secret && (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200/70 dark:hover:bg-white/10"
          >
            {revealed ? 'Hide' : 'Show'}
          </button>
        )}
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200/70 dark:hover:bg-white/10"
        >
          {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

export default function AndroidWorkspace({
  initialProject = null,
  initialProjectId = null,
  initialStep = 'build',
  projects = [],
  onOpenSettings = null,
  onClose,
}) {
  const [activeStep, setActiveStep] = useState(initialStep === 'publish' ? 'build' : initialStep);
  const [searchQuery, setSearchQuery] = useState('');
  const [config, setConfig] = useState(null);
  const [configError, setConfigError] = useState('');
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authLoadAttempt, setAuthLoadAttempt] = useState(0);
  const [signInError, setSignInError] = useState('');

  // Imported projects can't be built yet, so one passed in (Export menu, home tiles) is not preselected.
  const [selectedProject, setSelectedProject] = useState(() => (isImportedProject(initialProject) ? null : initialProject));
  const [apps, setApps] = useState([]);
  const [selectedAppId, setSelectedAppId] = useState('');

  // Build form fields
  const [appName, setAppName] = useState(() => (initialProject?.name || '').slice(0, APP_NAME_MAX));
  const [packageId, setPackageId] = useState(() => suggestPackageId({ appName: initialProject?.name || 'My App' }));
  const [packageIdTouched, setPackageIdTouched] = useState(false);
  const [versionName, setVersionName] = useState('1.0');
  const [bundleCdn, setBundleCdn] = useState(true);
  const [adaptiveBgEnabled, setAdaptiveBgEnabled] = useState(false);
  const [iconBackground, setIconBackground] = useState('#ffffff');
  const [iconFile, setIconFile] = useState(null);
  const [iconPreviewUrl, setIconPreviewUrl] = useState('');
  const [iconError, setIconError] = useState('');
  const [formError, setFormError] = useState('');

  // Active build job
  const [submitting, setSubmitting] = useState(false);
  const [job, setJob] = useState(null);
  const [showFirstKeystorePrompt, setShowFirstKeystorePrompt] = useState(false);
  const [showLogs, setShowLogs] = useState(false);

  // Keystore viewer modal
  const [keystoreModal, setKeystoreModal] = useState(null);
  const [keystoreLoading, setKeystoreLoading] = useState(false);
  const [keystoreError, setKeystoreError] = useState('');

  const iconInputRef = useRef(null);
  const appNameInputRef = useRef(null);
  const pollTimerRef = useRef(0);
  const restoredProjectRef = useRef(Boolean(initialProject));

  const buildableProjects = useMemo(
    () => (projects || []).filter((p) => normalizeStudioMode(p.studioMode) !== 'agent' && !isImportedProject(p) && !isRetiredProject(p)),
    [projects],
  );

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return buildableProjects;
    return buildableProjects.filter((p) => (
      String(p.name || '').toLowerCase().includes(q)
      || studioDisplayLabel(p.studioMode).toLowerCase().includes(q)
    ));
  }, [buildableProjects, searchQuery]);

  const selectedApp = useMemo(
    () => apps.find((a) => a.id === selectedAppId) || null,
    [apps, selectedAppId],
  );

  const recentBuilds = useMemo(() => {
    const items = [];
    if (job?.jobId) {
      const outputType = (job.artifacts?.[0]?.type || job.outputs?.[0] || 'apk').toUpperCase();
      items.push({
        id: `job-${job.jobId}`,
        number: job.versionCode || selectedApp?.nextVersionCode || 1,
        type: outputType,
        status: job.status === 'done' ? 'Success' : job.status === 'failed' ? 'Failed' : job.status === 'cancelled' ? 'Cancelled' : 'Running',
        ok: job.status === 'done',
        failed: job.status === 'failed' || job.status === 'cancelled',
        time: 'Just now',
      });
    }
    const sourceApps = selectedApp ? [selectedApp] : apps;
    for (const app of sourceApps) {
      for (const b of app.builds || []) {
        if (job?.jobId && (b.jobId || b.id) === job.jobId) continue;
        const type = (b.artifacts?.[0]?.type || b.outputs?.[0] || 'apk').toUpperCase();
        const statusRaw = String(b.status || 'done').toLowerCase();
        const ok = statusRaw === 'done' || statusRaw === 'success';
        const failed = statusRaw === 'failed' || statusRaw === 'cancelled';
        items.push({
          id: b.jobId || b.id || `${app.id}-${b.versionCode}`,
          number: b.versionCode || b.buildNumber || 1,
          type,
          status: ok ? 'Success' : failed ? 'Failed' : 'Running',
          ok,
          failed,
          time: formatRelativeTime(b.finishedAt || b.createdAt || b.updatedAt),
        });
      }
    }
    return items.slice(0, 4);
  }, [apps, selectedApp, job]);

  const isWebsiteProject = Boolean(
    selectedProject
    && normalizeStudioMode(selectedProject.studioMode) === 'website',
  );

  const packageIdValidation = useMemo(() => packageIdError(packageId.trim()), [packageId]);
  const isPackageLocked = Boolean(selectedApp?.locked);
  const isAppDetailsReady = Boolean(appName.trim());
  const isPackageIdReady = Boolean(packageId.trim() && !packageIdValidation);
  const isProjectReady = Boolean(selectedProject);

  // Load config + lazy-load Clerk.
  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    (async () => {
      try {
        const cfg = await fetchAndroidConfig();
        if (!active) return;
        setConfig(cfg);
        if (cfg.clerkPublishableKey) {
          await loadAndroidClerk(cfg.clerkPublishableKey);
          if (!active) return;
          setUser(getAndroidClerkUser());
          unsubscribe = subscribeAndroidClerk((nextUser) => {
            if (active) setUser(nextUser);
          });
        }
      } catch (err) {
        if (active) setConfigError(err?.message || 'Could not reach the Android build service.');
      } finally {
        if (active) setAuthLoading(false);
      }
    })();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [authLoadAttempt]);

  const retryAuthLoad = () => {
    setConfigError('');
    setAuthLoading(true);
    setAuthLoadAttempt((attempt) => attempt + 1);
  };

  const handleSignIn = async () => {
    setSignInError('');
    try {
      await openAndroidSignIn(config?.clerkPublishableKey, {
        step: activeStep,
        projectId: selectedProject?.id || initialProjectId || null,
      });
    } catch (err) {
      setSignInError(err?.message || 'Could not open sign-in. Please try again.');
    }
  };

  // Clear the pending OAuth return state once sign-in has completed, and clear
  // account-scoped build data when signed out or after account deletion.
  useEffect(() => {
    if (user) {
      clearPendingAndroidAuth();
      return;
    }
    clearTimeout(pollTimerRef.current);
    setApps([]);
    setSelectedAppId('');
    setJob(null);
  }, [user]);

  // Restore the project that was selected before OAuth redirected away, once
  // the saved projects list finishes loading.
  useEffect(() => {
    if (restoredProjectRef.current || !initialProjectId || !projects?.length) return;
    const match = projects.find((p) => p.id === initialProjectId && !isImportedProject(p));
    if (!match) return;
    restoredProjectRef.current = true;
    setSelectedProject(match);
    const nextName = (match.name || 'My App').slice(0, APP_NAME_MAX);
    setAppName(nextName);
    setPackageId(suggestPackageId({ appName: nextName, ownerName: user?.name }));
    setPackageIdTouched(false);
  }, [initialProjectId, projects, user?.name]);

  const refreshApps = useCallback(async () => {
    if (!user) return;
    try {
      const data = await listAndroidApps();
      const list = data?.apps || [];
      setApps(list);
      if (selectedProject?.id && !selectedAppId) {
        const match = list.find((a) => a.localProjectId === selectedProject.id);
        if (match) {
          setSelectedAppId(match.id);
          setAppName(match.name);
          setPackageId(match.packageId);
          setPackageIdTouched(true);
        }
      }
    } catch { /* ignore transient list errors */ }
  }, [user, selectedProject?.id, selectedAppId]);

  useEffect(() => {
    refreshApps();
  }, [refreshApps]);

  // Clean up icon preview blob URL.
  useEffect(() => () => {
    if (iconPreviewUrl) URL.revokeObjectURL(iconPreviewUrl);
  }, [iconPreviewUrl]);

  // Poll active job every 2.5s until terminal.
  useEffect(() => {
    clearTimeout(pollTimerRef.current);
    if (!job?.jobId || !ACTIVE_STATUSES.has(job.status)) return undefined;
    let cancelled = false;
    const tick = async () => {
      try {
        const updated = await pollAndroidJob(job.jobId);
        if (cancelled) return;
        setJob((prev) => ({ ...prev, ...updated }));
        if (updated.status === 'done') {
          refreshApps();
        } else if (ACTIVE_STATUSES.has(updated.status)) {
          pollTimerRef.current = window.setTimeout(tick, 2500);
        }
      } catch {
        if (!cancelled) pollTimerRef.current = window.setTimeout(tick, 4000);
      }
    };
    pollTimerRef.current = window.setTimeout(tick, 2000);
    return () => {
      cancelled = true;
      clearTimeout(pollTimerRef.current);
    };
  }, [job?.jobId, job?.status, refreshApps]);

  const handlePickProject = (proj) => {
    restoredProjectRef.current = true;
    setSelectedProject(proj);
    setFormError('');
    const nextName = (proj?.name || 'My App').slice(0, APP_NAME_MAX);
    const match = proj?.id ? apps.find((a) => a.localProjectId === proj.id) : null;
    if (match) {
      setSelectedAppId(match.id);
      setAppName(match.name);
      setPackageId(match.packageId);
      setPackageIdTouched(true);
    } else {
      setSelectedAppId('');
      setAppName(nextName);
      setPackageId(suggestPackageId({ appName: nextName, ownerName: user?.name }));
      setPackageIdTouched(false);
    }
  };

  const handleIconPick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setIconError('');
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      setIconError('Use a PNG, JPEG, or WebP image for the app icon.');
      return;
    }
    try {
      const { width, height } = await readImageDimensions(file);
      if (width < 512 || height < 512) {
        setIconError(`Icon is ${width}×${height} px. Use an image at least 512×512 px.`);
        return;
      }
      if (iconPreviewUrl) URL.revokeObjectURL(iconPreviewUrl);
      setIconFile(file);
      setIconPreviewUrl(URL.createObjectURL(file));
    } catch (err) {
      setIconError(err.message);
    }
  };

  const startBuild = async ({ outputs = ['apk'], reuseVersionCode = 0 } = {}) => {
    setFormError('');
    if (!selectedProject) {
      setFormError('Pick a project first.');
      return;
    }
    if (!appName.trim()) {
      setFormError('Enter an app name.');
      return;
    }
    if (packageIdValidation) {
      setFormError(packageIdValidation);
      return;
    }
    if (!iconFile) {
      setFormError('Upload an app icon (PNG, JPEG, or WebP, at least 512×512 px).');
      return;
    }

    setSubmitting(true);
    setShowLogs(false);
    try {
      const packed = await packageProjectForAndroid(selectedProject);
      const res = await submitAndroidBuild({
        meta: {
          kind: packed.kind,
          appName: appName.trim(),
          packageId: packageId.trim(),
          versionName: versionName.trim() || '1.0',
          outputs,
          bundleCdn,
          iconBackground: adaptiveBgEnabled && iconBackground ? iconBackground : null,
        },
        projectZip: packed.zip,
        projectFileName: packed.fileName,
        iconFile,
        appId: selectedAppId,
        localProjectId: selectedProject.id || '',
        reuseVersionCode,
      });
      setSelectedAppId(res.appId);
      setJob({
        ...res,
        upload: { sentBytes: 0, totalBytes: 0 },
        artifacts: [],
        warnings: [],
        error: null,
        logTail: [],
      });
      if (res.firstBuild) setShowFirstKeystorePrompt(true);
      refreshApps();
    } catch (err) {
      setFormError(err?.message || 'Could not start the build.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelBuild = async () => {
    if (!job?.jobId) return;
    try {
      await cancelAndroidJob(job.jobId);
      setJob((prev) => (prev ? { ...prev, status: 'cancelled' } : prev));
    } catch (err) {
      setFormError(err?.message || 'Could not cancel the build.');
    }
  };

  const openKeystoreModal = async (appId) => {
    if (!appId) return;
    setKeystoreLoading(true);
    setKeystoreError('');
    try {
      const data = await fetchAndroidKeystore(appId);
      setKeystoreModal(data);
    } catch (err) {
      setKeystoreError(err?.message || 'Could not load the signing key.');
    } finally {
      setKeystoreLoading(false);
    }
  };

  const uploadPercent = job?.upload?.totalBytes > 0
    ? Math.min(100, Math.round((job.upload.sentBytes / job.upload.totalBytes) * 100))
    : 0;

  const currentStageIndex = STAGES.findIndex((s) => s.id === job?.status);

  const previewAppName = appName.trim() || selectedProject?.name || 'My App';

  return (
    <div className="android-studio-workspace flex flex-1 min-h-0 min-w-0 flex-col bg-[#f5f7fb] dark:bg-slate-50 text-slate-900">
      {/* Top header + step bar */}
      <header className="android-studio-header flex flex-wrap items-center justify-between gap-2 sm:gap-3 border-b border-slate-200/85 dark:border-white/10 bg-surface px-4 sm:px-5 py-2.5">
        {/* Left: Android Studio identity + Production Environment pill */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600">
            <Store size={20} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-bold leading-tight text-slate-900 dark:text-white truncate">App Publisher<BetaBadge /></h1>
            <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400">Signed APK &amp; Play Store AAB</p>
          </div>
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 dark:border-emerald-500/25 bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
            Production Environment
          </span>
        </div>

        {/* Center: Step segmented navigation */}
        <nav className="order-3 lg:order-none flex w-full lg:w-auto max-w-full overflow-x-auto overscroll-x-contain [touch-action:pan-x_pan-y] items-center gap-1 rounded-xl bg-slate-100/90 dark:bg-white/5 p-1" aria-label="App Publisher (Beta) steps">
          {STEPS.map(({ id, label, icon: Icon, phase }) => {
            const active = activeStep === id;
            const locked = phase > 2;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveStep(id === 'publish' ? 'build' : id)}
                className={`inline-flex shrink-0 min-h-11 lg:min-h-0 flex-1 lg:flex-initial items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  active
                    ? 'bg-indigo-600 dark:bg-indigo-400 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon size={13} aria-hidden="true" />
                {label}
                {locked && (
                  <span className={`hidden sm:inline rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200/80 dark:bg-white/10 text-slate-500 dark:text-slate-400'
                  }`}>
                    Soon
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Right: Notifications, Search, User chip, Settings, Sign out / Exit */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => refreshApps()}
            title="Refresh build status"
            aria-label="Refresh build status"
            className="hidden sm:inline-flex h-11 w-11 lg:h-8 lg:w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white transition-colors"
          >
            <Bell size={15} aria-hidden="true" />
          </button>

          <label className="hidden md:flex items-center gap-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/5 px-2.5 py-1.5 text-xs text-slate-500 focus-within:border-indigo-400 focus-within:bg-surface dark:focus-within:bg-white/10 transition-colors">
            <Search size={13} className="shrink-0 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search projects"
              className="w-32 lg:w-36 bg-transparent text-base lg:text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </label>

          {user && (
            <div className="flex items-center gap-2 rounded-full border border-slate-200/90 dark:border-white/10 bg-surface dark:bg-white/5 py-1 px-1.5 sm:pl-1.5 sm:pr-3 text-xs">
              {user.imageUrl ? (
                <img
                  src={user.imageUrl}
                  alt=""
                  className="h-6 w-6 rounded-full object-cover shrink-0"
                />
              ) : (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 dark:bg-indigo-400 text-[10px] font-bold text-white">
                  {userInitials(user.name)}
                </span>
              )}
              <span className="hidden sm:inline max-w-32.5 truncate font-medium text-slate-800">{user.name}</span>
            </div>
          )}

          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              title="Settings"
              aria-label="Settings"
              className="hidden sm:inline-flex h-11 w-11 lg:h-8 lg:w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white transition-colors"
            >
              <Settings size={15} aria-hidden="true" />
            </button>
          )}

          {user ? (
            <button
              type="button"
              onClick={() => signOutAndroid()}
              title="Sign out"
              aria-label="Sign out"
              className="inline-flex h-11 w-11 lg:h-8 lg:w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white transition-colors"
            >
              <LogOut size={15} aria-hidden="true" />
            </button>
          ) : onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-11 w-11 lg:h-8 lg:w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white transition-colors"
              aria-label="Close App Publisher (Beta)"
            >
              <X size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </header>

      {/* Main two-column workspace */}
      <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
        {/* Left/Center scrollable build studio */}
        <div className="android-studio-scroll flex-1 min-w-0 overflow-y-auto overscroll-contain chat-scrollbar p-4 sm:p-6 lg:p-7">
          <div className="mx-auto max-w-3xl space-y-5">
            {activeStep !== 'build' ? (
              <div className="rounded-2xl border border-slate-200/85 dark:border-white/10 bg-surface p-5 sm:p-8 text-center shadow-2xs">
                <p className="text-base font-bold capitalize">{activeStep} is coming next</p>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                  {activeStep === 'preview' && 'Live Android emulator streaming in the browser is planned for Phase 3.'}
                  {activeStep === 'listing' && 'AI screenshots, Play Store copy, and feature graphics are planned for Phase 4.'}
                  {activeStep === 'publish' && 'Direct Google Play Publishing API uploads are planned for Phase 5.'}
                </p>
                <button
                  type="button"
                  onClick={() => setActiveStep('build')}
                  className="mt-4 inline-flex min-h-11 lg:min-h-0 items-center gap-1.5 rounded-xl bg-emerald-600 dark:bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 dark:hover:bg-[#047857]"
                >
                  Back to Build
                </button>
              </div>
            ) : authLoading ? (
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
                <Loader2 size={16} className="animate-spin" />
                Loading App Publisher (Beta)…
              </div>
            ) : configError ? (
              <div className="rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-5 text-sm text-rose-900">
                <p className="font-semibold">App Publisher<BetaBadge /> is unavailable right now</p>
                <p className="mt-1 text-xs opacity-90">{configError}</p>
                <button
                  type="button"
                  onClick={retryAuthLoad}
                  className="mt-3 inline-flex min-h-11 lg:min-h-0 items-center gap-1.5 rounded-lg border border-current px-3 py-1.5 text-xs font-semibold"
                >
                  <RefreshCw size={13} /> Try again
                </button>
              </div>
            ) : !user ? (
              <div className="rounded-2xl border border-slate-200/85 dark:border-white/10 bg-surface p-5 sm:p-8 text-center shadow-2xs">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600">
                  <ShieldCheck size={24} />
                </div>
                <h2 className="mt-4 text-lg font-bold">Sign in to build Android apps</h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-slate-600 dark:text-slate-400">
                  Only App Publisher (Beta) needs an account. We store your app&apos;s encrypted signing key so every future update is signed with the same key for Google Play.
                </p>
                <button
                  type="button"
                  disabled={!config?.clerkPublishableKey}
                  onClick={handleSignIn}
                  className="mt-5 inline-flex min-h-11 lg:min-h-0 items-center gap-2 rounded-xl bg-emerald-600 dark:bg-[#059669] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 dark:hover:bg-[#047857] disabled:opacity-50"
                >
                  Sign in with Google or GitHub
                </button>
                {signInError && (
                  <p role="alert" className="mt-3 text-xs text-rose-600">{signInError}</p>
                )}
                {!config?.enabled && (
                  <p className="mt-3 text-xs text-amber-600">
                    Note: the server is not fully configured for Android builds yet.
                  </p>
                )}
              </div>
            ) : (
              <>
                {/* 1. Project selector */}
                <section className="rounded-2xl border border-slate-200/85 dark:border-white/10 bg-surface p-3.5 sm:p-6 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">1. Project</h2>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Pick a saved AppBlips project.
                      </p>
                    </div>
                  </div>

                  {buildableProjects.length > 6 && (
                    <label className="mt-3 flex md:hidden items-center gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/5 px-3 py-1 text-slate-500 focus-within:border-indigo-400 focus-within:bg-surface dark:focus-within:bg-white/10 transition-colors">
                      <Search size={15} className="shrink-0 text-slate-400" aria-hidden="true" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search saved projects…"
                        aria-label="Search saved projects"
                        className="w-full min-w-0 bg-transparent text-base text-slate-900 placeholder:text-slate-400 focus:outline-none"
                      />
                    </label>
                  )}

                  {filteredProjects.length > 0 && (
                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {filteredProjects.slice(0, 9).map((proj) => {
                        const picked = selectedProject?.id && selectedProject.id === proj.id;
                        const studioLabel = studioDisplayLabel(proj.studioMode);
                        const selectedTag = studioSelectedTag(proj.studioMode);
                        const updatedLabel = formatRelativeTime(proj.updatedAt || proj.createdAt);
                        return (
                          <button
                            key={proj.id}
                            type="button"
                            onClick={() => handlePickProject(proj)}
                            className={`flex flex-col rounded-xl p-3.5 text-left transition-all ${
                              picked
                                ? 'border-[1.5px] border-emerald-500 bg-emerald-50/50 dark:bg-emerald-500/10 shadow-xs'
                                : 'border border-slate-200/90 dark:border-white/10 bg-surface dark:bg-white/4 hover:border-slate-300 dark:hover:border-white/20 hover:shadow-2xs'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                                  picked
                                    ? 'bg-linear-to-br from-emerald-500 to-teal-700 text-white shadow-xs'
                                    : 'bg-slate-100 dark:bg-white/10 text-slate-600'
                                }`}
                              >
                                <ProjectStudioIcon studioMode={proj.studioMode} size={17} />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-bold text-slate-900 dark:text-white">{proj.name || 'Untitled'}</p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">{studioLabel}</p>
                              </div>
                            </div>
                            <div className={`mt-3 flex items-center gap-1.5 border-t pt-2.5 text-[11px] ${
                              picked
                                ? 'border-emerald-200/70 dark:border-emerald-500/20 font-semibold text-emerald-600'
                                : 'border-slate-100 dark:border-white/5 text-slate-400'
                            }`}>
                              {picked ? (
                                <>
                                  <CheckCircle2 size={13} className="shrink-0" aria-hidden="true" />
                                  <span className="truncate">Selected · {selectedTag}</span>
                                </>
                              ) : (
                                <>
                                  <Clock size={12} className="shrink-0" aria-hidden="true" />
                                  <span className="truncate">Last modified {updatedLabel}</span>
                                </>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {searchQuery.trim() && filteredProjects.length === 0 && (
                    <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                      No saved projects match &ldquo;{searchQuery.trim()}&rdquo;.
                    </p>
                  )}

                  {buildableProjects.length === 0 && (
                    <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                      You have no projects to build yet. Make an app, website, or game in another studio first, then come back here to turn it into an Android app. Imported projects can&rsquo;t be built here yet.
                    </p>
                  )}

                  {isWebsiteProject && (
                    <div role="note" className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200/90 bg-amber-50/90 dark:border-amber-400/25 dark:bg-amber-500/10 px-4 py-3 text-xs text-amber-900">
                      <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
                      <div className="space-y-1">
                        <p className="leading-relaxed">
                          <strong className="font-semibold">Heads up for Website projects:</strong> Google Play sometimes rejects apps that look like a plain website wrapper. You can still build and test this APK freely.
                        </p>
                        <a
                          href={DOCS_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 hover:underline"
                        >
                          Learn more
                          <ExternalLink size={11} aria-hidden="true" />
                        </a>
                      </div>
                    </div>
                  )}
                </section>

                {/* 2. App details & icon */}
                <section className="rounded-2xl border border-slate-200/85 dark:border-white/10 bg-surface p-3.5 sm:p-6 shadow-2xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">2. App details &amp; icon</h2>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Set your app&apos;s display name, Android package ID, and launcher icon.
                      </p>
                    </div>
                    {selectedApp?.hasKeystore && (
                      <button
                        type="button"
                        onClick={() => openKeystoreModal(selectedApp.id)}
                        className="inline-flex shrink-0 min-h-11 lg:min-h-0 items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-white/5"
                      >
                        <KeyRound size={13} />
                        Signing key
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5" htmlFor="android-app-name">App name</label>
                      <div className="relative">
                        <input
                          ref={appNameInputRef}
                          id="android-app-name"
                          type="text"
                          maxLength={APP_NAME_MAX}
                          value={appName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAppName(val);
                            if (!packageIdTouched && !isPackageLocked) {
                              setPackageId(suggestPackageId({ appName: val, ownerName: user?.name }));
                            }
                          }}
                          placeholder="My App"
                          className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-surface dark:bg-slate-50 py-2 pl-3 pr-9 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => appNameInputRef.current?.focus()}
                          tabIndex={-1}
                          aria-label="Edit app name"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                        >
                          <SquarePen size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5" htmlFor="android-package-id">
                        Package ID
                        {isPackageLocked && (
                          <span className="inline-flex items-center gap-1 rounded bg-slate-200 dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            <Lock size={10} /> Locked
                          </span>
                        )}
                      </label>
                      <input
                        id="android-package-id"
                        type="text"
                        value={packageId}
                        disabled={isPackageLocked}
                        onChange={(e) => {
                          setPackageId(e.target.value);
                          setPackageIdTouched(true);
                        }}
                        placeholder="com.yourname.myapp"
                        className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-surface dark:bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                      />
                      {packageIdValidation ? (
                        <p className="mt-1 text-[11px] text-rose-600">{packageIdValidation}</p>
                      ) : (
                        <p className="mt-1 text-[11px] text-slate-400">
                          {isPackageLocked
                            ? 'Locked after first successful build — Google Play never allows changing a package ID.'
                            : 'Editable until your first successful build, then locked for Google Play.'}
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5" htmlFor="android-version-name">Version name</label>
                      <input
                        id="android-version-name"
                        type="text"
                        value={versionName}
                        onChange={(e) => setVersionName(e.target.value)}
                        placeholder="1.0"
                        className="w-full rounded-xl border border-slate-200 dark:border-white/15 bg-surface dark:bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-slate-400">
                        Next Play version code: <span className="font-mono font-semibold text-slate-600">{selectedApp?.nextVersionCode || 1}</span>
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">App icon (≥ 512×512 PNG/JPEG/WebP)</label>
                      <div className="flex items-center gap-2.5">
                        <input
                          ref={iconInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={handleIconPick}
                        />
                        <div
                          className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5"
                          style={adaptiveBgEnabled ? { backgroundColor: iconBackground } : undefined}
                        >
                          {iconPreviewUrl
                            ? <img src={iconPreviewUrl} alt="App icon preview" className="h-full w-full object-cover" />
                            : <Smartphone size={18} className="text-slate-400" />}
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => iconInputRef.current?.click()}
                            className="min-h-11 lg:min-h-0 rounded-xl border border-slate-200 dark:border-white/15 bg-surface dark:bg-white/5 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:hover:bg-white/10"
                          >
                            {iconFile ? 'Change icon' : 'Upload icon'}
                          </button>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>Adaptive bg</span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={adaptiveBgEnabled}
                              aria-label="Toggle adaptive icon background"
                              onClick={() => setAdaptiveBgEnabled((v) => !v)}
                              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                                adaptiveBgEnabled ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-white/15'
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                                  adaptiveBgEnabled ? 'translate-x-4.5' : 'translate-x-1'
                                }`}
                              />
                            </button>
                            {adaptiveBgEnabled && (
                              <input
                                type="color"
                                value={iconBackground || '#ffffff'}
                                onChange={(e) => setIconBackground(e.target.value)}
                                aria-label="Adaptive icon background color"
                                className="h-9 w-9 lg:h-6 lg:w-6 cursor-pointer rounded border border-slate-300 dark:border-white/15 bg-transparent"
                              />
                            )}
                          </div>
                        </div>
                      </div>
                      {iconError && <p className="mt-1 text-[11px] text-rose-600">{iconError}</p>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bundleCdn}
                        onChange={(e) => setBundleCdn(e.target.checked)}
                        className="h-4 w-4 rounded accent-emerald-600"
                      />
                      Bundle CDN libraries (Tailwind, Three.js, GSAP, Google Fonts) so the app works offline
                    </label>
                    {bundleCdn && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-slate-200/80 dark:border-white/10 bg-slate-100/80 dark:bg-white/5 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                        <Zap size={11} className="text-slate-500 dark:text-slate-400" aria-hidden="true" />
                        Offline Capable
                      </span>
                    )}
                  </div>

                  {formError && (
                    <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-800">
                      {formError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={submitting || ACTIVE_STATUSES.has(job?.status)}
                      onClick={() => startBuild({ outputs: ['apk'] })}
                      className="inline-flex w-full sm:w-auto min-h-11 lg:min-h-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 dark:bg-[#059669] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 dark:hover:bg-[#047857] disabled:opacity-50"
                    >
                      {submitting ? <Loader2 size={14} className="animate-spin" /> : <Package size={14} aria-hidden="true" />}
                      Build APK (for testing)
                    </button>
                    <button
                      type="button"
                      disabled={submitting || ACTIVE_STATUSES.has(job?.status)}
                      onClick={() => startBuild({ outputs: ['aab'] })}
                      className="inline-flex w-full sm:w-auto min-h-11 lg:min-h-0 items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-white/15 bg-surface dark:bg-white/5 px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:hover:bg-white/10 disabled:opacity-50"
                    >
                      Build AAB (for Google Play)
                    </button>
                    <span className="text-[11px] text-slate-400">
                      Builds run one at a time (~1–2 min). Files stay downloadable for 7 days.
                    </span>
                  </div>
                </section>

              {/* Active / latest build status */}
              {job && (
                <section className="rounded-2xl border border-slate-200 dark:border-white/10 bg-surface p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {ACTIVE_STATUSES.has(job.status) && <Loader2 size={16} className="animate-spin text-emerald-600" />}
                      {job.status === 'done' && <CheckCircle2 size={16} className="text-emerald-600" />}
                      {(job.status === 'failed' || job.status === 'cancelled') && <XCircle size={16} className="text-rose-600" />}
                      <h2 className="text-sm font-bold">
                        Build {job.versionName} (code {job.versionCode}) — <span className="capitalize">{job.status}</span>
                      </h2>
                    </div>
                    {ACTIVE_STATUSES.has(job.status) && (
                      <button
                        type="button"
                        onClick={handleCancelBuild}
                        className="min-h-11 lg:min-h-0 rounded-lg border border-slate-200 dark:border-white/15 px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:hover:bg-white/5"
                      >
                        Cancel
                      </button>
                    )}
                  </div>

                  {/* Stage stepper */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                    {STAGES.map((stage, idx) => {
                      const done = job.status === 'done' || (currentStageIndex > idx && job.status !== 'failed' && job.status !== 'cancelled');
                      const active = job.status === stage.id;
                      return (
                        <div
                          key={stage.id}
                          className={`rounded-xl border px-2.5 py-2 text-[11px] font-medium ${
                            active
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800'
                              : done
                                ? 'border-emerald-200 dark:border-emerald-500/25 bg-emerald-50/40 dark:bg-emerald-500/5 text-emerald-700'
                                : 'border-slate-200 dark:border-white/10 text-slate-400'
                          }`}
                        >
                          {stage.label}
                          {active && stage.id === 'queued' && job.position > 0 && ` (#${job.position})`}
                          {active && stage.id === 'uploading' && ` (${uploadPercent}%)`}
                        </div>
                      );
                    })}
                  </div>

                  {job.status === 'uploading' && job.upload?.totalBytes > 0 && (
                    <div className="space-y-1">
                      <div className="flex flex-wrap justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Uploading finished build to download server…</span>
                        <span>{formatBytes(job.upload.sentBytes)} / {formatBytes(job.upload.totalBytes)} ({uploadPercent}%)</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                        <div className="h-full bg-emerald-500 transition-all" style={{ width: `${uploadPercent}%` }} />
                      </div>
                    </div>
                  )}

                  {job.error && (
                    <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-3 text-xs text-rose-800">
                      {job.error}
                    </div>
                  )}

                  {job.warnings?.length > 0 && (
                    <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-3 text-xs text-amber-900">
                      <p className="font-semibold">Offline bundling notes</p>
                      <ul className="mt-1 list-disc pl-4 space-y-0.5">
                        {job.warnings.map((w, i) => <li key={i}>{w}</li>)}
                      </ul>
                    </div>
                  )}

                  {job.status === 'done' && job.artifacts?.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        {job.artifacts.map((art) => (
                          <a
                            key={art.type}
                            href={art.downloadUrl || '#'}
                            download={art.fileName}
                            className="inline-flex min-h-11 lg:min-h-0 items-center gap-2 rounded-xl bg-emerald-600 dark:bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 dark:hover:bg-[#047857]"
                          >
                            <Download size={14} />
                            Download {art.type.toUpperCase()} ({formatBytes(art.size)})
                          </a>
                        ))}
                        {!job.artifacts.some((a) => a.type === 'aab') && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => startBuild({ outputs: ['aab'], reuseVersionCode: job.versionCode })}
                            className="inline-flex min-h-11 lg:min-h-0 items-center gap-1.5 rounded-xl border border-slate-300 dark:border-white/15 px-3.5 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-white/5"
                          >
                            Build Play Store AAB for v{job.versionName}
                          </button>
                        )}
                      </div>

                      {showFirstKeystorePrompt && (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 dark:border-indigo-400/30 bg-indigo-50/80 dark:bg-indigo-500/10 p-3.5 text-xs">
                          <div className="flex items-start gap-2.5">
                            <KeyRound size={16} className="mt-0.5 shrink-0 text-indigo-600" />
                            <div>
                              <p className="font-bold text-indigo-950">Back up your signing key</p>
                              <p className="mt-0.5 text-indigo-900/80">
                                We created a unique upload keystore for this app. Download a copy now and turn on <strong>Play App Signing</strong> in Google Play Console so Google can reset your upload key if needed.
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => openKeystoreModal(job.appId)}
                            className="shrink-0 min-h-11 lg:min-h-0 rounded-xl bg-indigo-600 dark:bg-indigo-400 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 dark:hover:bg-indigo-300"
                          >
                            Download keystore
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {job.logTail?.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowLogs((v) => !v)}
                        className="inline-flex min-h-11 lg:min-h-0 items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                      >
                        {showLogs ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        Build log ({job.logTail.length} lines)
                      </button>
                      {showLogs && (
                        <pre className="palette-stock mt-2 max-h-56 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-200">
                          {job.logTail.join('\n')}
                        </pre>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* Previous Android apps & build history */}
              {apps.length > 0 && (
                <section className="rounded-2xl border border-slate-200 dark:border-white/10 bg-surface p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold">Your Android apps</h2>
                      <button
                        type="button"
                        onClick={refreshApps}
                        className="inline-flex min-h-11 lg:min-h-0 items-center gap-1 text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                      >
                        <RefreshCw size={12} /> Refresh
                      </button>
                    </div>
                    <div className="divide-y divide-slate-200 dark:divide-white/10">
                      {apps.map((app) => (
                        <div key={app.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                          <div className="min-w-0 flex-1 max-w-full">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-xs font-bold">{app.name}</span>
                              {app.locked && <Lock size={11} className="text-slate-400" title="Package ID locked" />}
                            </div>
                            <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">{app.packageId}</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {app.builds?.[0]?.artifacts?.map((art) => (
                              <a
                                key={`${app.id}-${art.type}`}
                                href={art.downloadUrl || '#'}
                                download={art.fileName}
                                className="inline-flex min-h-11 lg:min-h-0 items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-800"
                              >
                                <Download size={11} />
                                {art.type.toUpperCase()} v{app.builds[0].versionName}
                              </a>
                            ))}
                            {app.hasKeystore && (
                              <button
                                type="button"
                                onClick={() => openKeystoreModal(app.id)}
                                className="inline-flex min-h-11 lg:min-h-0 items-center gap-1 rounded-lg border border-slate-200 dark:border-white/15 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-white/5"
                              >
                                <KeyRound size={11} /> Keystore
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Collapsible App Preview & Build Summary for phones and tablets (desktop keeps the right aside). */}
                <details className="lg:hidden rounded-2xl border border-slate-200/85 dark:border-white/10 bg-surface shadow-2xs overflow-hidden">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-bold text-slate-900 dark:text-white [&::-webkit-details-marker]:hidden">
                    <span className="inline-flex items-center gap-2">
                      <MonitorSmartphone size={15} className="text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      App Preview &amp; Build Summary
                    </span>
                    <ChevronDown size={16} className="text-slate-400" aria-hidden="true" />
                  </summary>
                  <div className="border-t border-slate-100 dark:border-white/10 p-4 space-y-5">
                    <div className="rounded-2xl border border-slate-200/85 dark:border-white/10 bg-slate-50/70 dark:bg-white/3 p-4">
                      <div className="relative mx-auto flex h-64 w-36 flex-col items-center justify-center overflow-hidden rounded-[26px] border-4 border-slate-900 dark:border-white/20 bg-white dark:bg-[#0b0d12] px-4 shadow-md">
                        <div className="absolute top-2.5 left-1/2 h-3 w-12 -translate-x-1/2 rounded-full bg-slate-900 dark:bg-black" aria-hidden="true" />
                        <div className="flex flex-col items-center text-center">
                          <div
                            className={`flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl shadow-sm ${
                              iconPreviewUrl
                                ? 'border border-slate-200/80 dark:border-white/15'
                                : 'bg-linear-to-br from-emerald-500 via-teal-600 to-cyan-700 text-white'
                            }`}
                            style={iconPreviewUrl && adaptiveBgEnabled ? { backgroundColor: iconBackground } : undefined}
                          >
                            {iconPreviewUrl ? (
                              <img src={iconPreviewUrl} alt="" className="h-full w-full object-cover" />
                            ) : (
                              <ProjectStudioIcon studioMode={selectedProject?.studioMode} size={26} />
                            )}
                          </div>
                          <p className="mt-3 line-clamp-2 text-xs font-bold leading-snug text-slate-900 dark:text-white">
                            {previewAppName}
                          </p>
                        </div>
                        <div className="absolute bottom-2 left-1/2 h-1 w-12 -translate-x-1/2 rounded-full bg-slate-900/80 dark:bg-white/30" aria-hidden="true" />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white">Build Target Summary</h3>
                        <dl className="mt-2 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-slate-500 dark:text-slate-400">Package</dt>
                            <dd className="truncate font-mono text-[11px] font-semibold text-slate-800">{packageId.trim() || '—'}</dd>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-slate-500 dark:text-slate-400">Version</dt>
                            <dd className="font-semibold text-slate-800">{versionName.trim() || '1.0'} (Code {selectedApp?.nextVersionCode || 1})</dd>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-slate-500 dark:text-slate-400">Target</dt>
                            <dd className="font-semibold text-slate-800">Android 13+ (API 33)</dd>
                          </div>
                        </dl>
                      </div>
                      <div>
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white">Environment Checklist</h3>
                        <ul className="mt-2 space-y-1.5 text-xs">
                          {[
                            { label: 'App Details', ready: isAppDetailsReady },
                            { label: 'Package ID', ready: isPackageIdReady },
                            { label: 'Project Ready', ready: isProjectReady },
                          ].map((item) => (
                            <li key={item.label} className="flex items-center gap-2">
                              {item.ready ? (
                                <CheckCircle2 size={15} className="shrink-0 text-emerald-500" aria-hidden="true" />
                              ) : (
                                <Circle size={15} className="shrink-0 text-slate-300" aria-hidden="true" />
                              )}
                              <span className={item.ready ? 'font-medium text-slate-800' : 'text-slate-400'}>
                                {item.label}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {recentBuilds.length > 0 && (
                      <div className="border-t border-slate-100 dark:border-white/10 pt-3">
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white">Recent Builds</h3>
                        <ul className="mt-2 space-y-2">
                          {recentBuilds.map((item) => (
                            <li key={item.id} className="flex items-center justify-between gap-2 text-xs">
                              <span className="flex min-w-0 items-center gap-2">
                                <span
                                  className={`h-2 w-2 shrink-0 rounded-full ${
                                    item.ok ? 'bg-emerald-500' : item.failed ? 'bg-rose-500' : 'bg-amber-500'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="truncate text-slate-700">
                                  <strong className="font-semibold text-slate-900 dark:text-white">Build #{item.number}</strong>
                                  {' · '}{item.type}{' · '}
                                  <span className={item.ok ? 'font-semibold text-emerald-600' : item.failed ? 'font-semibold text-rose-600' : 'font-semibold text-amber-600'}>
                                    {item.status}
                                  </span>
                                </span>
                              </span>
                              <span className="shrink-0 text-[11px] text-slate-400">{item.time}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </details>
            </>
          )}
          </div>
        </div>

        {/* Right panel: App Preview & Build Summary */}
        <aside
          aria-label="App Preview & Build Summary"
          className="hidden xl:flex w-80 shrink-0 flex-col border-l border-slate-200/85 dark:border-white/10 bg-surface overflow-y-auto chat-scrollbar p-5"
        >
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">App Preview &amp; Build Summary</h2>

          {/* Live App Preview card */}
          <div className="mt-4 rounded-2xl border border-slate-200/85 dark:border-white/10 bg-slate-50/70 dark:bg-white/3 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <MonitorSmartphone size={14} className="text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span>Live App Preview</span>
            </div>

            {/* Phone bezel */}
            <div className="relative mx-auto mt-3.5 flex h-72 w-39 flex-col items-center justify-center overflow-hidden rounded-[28px] border-4 border-slate-900 dark:border-white/20 bg-white dark:bg-[#0b0d12] px-4 shadow-md">
              {/* Dynamic Island pill */}
              <div className="absolute top-2.5 left-1/2 h-3.5 w-14 -translate-x-1/2 rounded-full bg-slate-900 dark:bg-black" aria-hidden="true" />

              {/* Centered splash launcher preview */}
              <div className="flex flex-col items-center text-center">
                <div
                  className={`flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl shadow-sm ${
                    iconPreviewUrl
                      ? 'border border-slate-200/80 dark:border-white/15'
                      : 'bg-linear-to-br from-emerald-500 via-teal-600 to-cyan-700 text-white'
                  }`}
                  style={iconPreviewUrl && adaptiveBgEnabled ? { backgroundColor: iconBackground } : undefined}
                >
                  {iconPreviewUrl ? (
                    <img src={iconPreviewUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <ProjectStudioIcon studioMode={selectedProject?.studioMode} size={26} />
                  )}
                </div>
                <p className="mt-3 line-clamp-2 text-xs font-bold leading-snug text-slate-900 dark:text-white">
                  {previewAppName}
                </p>
              </div>

              {/* Bottom home indicator */}
              <div className="absolute bottom-2 left-1/2 h-1 w-14 -translate-x-1/2 rounded-full bg-slate-900/80 dark:bg-white/30" aria-hidden="true" />
            </div>
          </div>

          {/* Build Target Summary */}
          <div className="mt-5 border-t border-slate-100 dark:border-white/10 pt-4">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">Build Target Summary</h3>
            <dl className="mt-2.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">Package</dt>
                <dd className="truncate font-mono text-[11px] font-semibold text-slate-800" title={packageId || ''}>
                  {packageId.trim() || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">Version</dt>
                <dd className="font-semibold text-slate-800">
                  {versionName.trim() || '1.0'} (Code {selectedApp?.nextVersionCode || 1})
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500 dark:text-slate-400">Target</dt>
                <dd className="font-semibold text-slate-800">Android 13+ (API 33)</dd>
              </div>
            </dl>
          </div>

          {/* Recent Builds */}
          <div className="mt-5 border-t border-slate-100 dark:border-white/10 pt-4">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">Recent Builds</h3>
            {recentBuilds.length > 0 ? (
              <ul className="mt-2.5 space-y-2.5">
                {recentBuilds.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          item.ok ? 'bg-emerald-500' : item.failed ? 'bg-rose-500' : 'bg-amber-500'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate text-slate-700">
                        <strong className="font-semibold text-slate-900 dark:text-white">Build #{item.number}</strong>
                        {' · '}
                        {item.type}
                        {' · '}
                        <span className={item.ok ? 'font-semibold text-emerald-600' : item.failed ? 'font-semibold text-rose-600' : 'font-semibold text-amber-600'}>
                          {item.status}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] text-slate-400">{item.time}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-slate-400">
                No builds yet. Start an APK or AAB build to see history here.
              </p>
            )}
          </div>

          {/* Environment Checklist */}
          <div className="mt-5 border-t border-slate-100 dark:border-white/10 pt-4">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">Environment Checklist</h3>
            <ul className="mt-2.5 space-y-2 text-xs">
              {[
                { label: 'App Details', ready: isAppDetailsReady },
                { label: 'Package ID', ready: isPackageIdReady },
                { label: 'Project Ready', ready: isProjectReady },
              ].map((item) => (
                <li key={item.label} className="flex items-center gap-2">
                  {item.ready ? (
                    <CheckCircle2 size={15} className="shrink-0 text-emerald-500" aria-hidden="true" />
                  ) : (
                    <Circle size={15} className="shrink-0 text-slate-300" aria-hidden="true" />
                  )}
                  <span className={item.ready ? 'font-medium text-slate-800' : 'text-slate-400'}>
                    {item.label}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {/* Keystore download & backup modal */}
      {(keystoreModal || keystoreLoading || keystoreError) && (
        <div className="modal-scrim fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4" role="dialog" aria-modal="true" aria-label="Signing keystore">
          <div className="modal-card android-keystore-modal w-full max-w-lg rounded-2xl border border-slate-200 dark:border-white/15 bg-surface p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold">Android upload keystore</h3>
              <button
                type="button"
                onClick={() => { setKeystoreModal(null); setKeystoreError(''); }}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            {keystoreLoading ? (
              <div className="flex items-center gap-2 py-6 text-xs text-slate-500">
                <Loader2 size={15} className="animate-spin" /> Loading encrypted keystore…
              </div>
            ) : keystoreError ? (
              <p className="text-xs text-rose-600">{keystoreError}</p>
            ) : keystoreModal && (
              <>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Save this file and password in your password manager. We recommend enrolling in <strong>Google Play App Signing</strong> so Google holds your real release key and this file acts as a replaceable upload key.
                </p>
                <div className="space-y-2">
                  <CopyRow label="Package ID" value={keystoreModal.packageId} />
                  <CopyRow label="Key alias" value={keystoreModal.keyAlias} />
                  <CopyRow label="Store & key password" value={keystoreModal.storePassword} secret />
                  {keystoreModal.sha1 && <CopyRow label="SHA-1 fingerprint" value={keystoreModal.sha1} />}
                  {keystoreModal.sha256 && <CopyRow label="SHA-256 fingerprint" value={keystoreModal.sha256} />}
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => downloadBase64File(keystoreModal.keystoreBase64, keystoreModal.fileName)}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-xl bg-emerald-600 dark:bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 dark:hover:bg-[#047857]"
                  >
                    <Download size={14} className="shrink-0" />
                    <span className="truncate">Download {keystoreModal.fileName}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
