import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, LogOut, Trash2, TriangleAlert } from 'lucide-react';
import ConfirmModal from './ConfirmModal';
import { FIELD_CLASS, SECONDARY_BUTTON, SettingRow } from './SettingControls';
import { deleteAndroidAccount, signOutAndroid } from '../lib/androidClerk';

function userInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDate(iso, { withTime = false } = {}) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(undefined, withTime
      ? { dateStyle: 'medium', timeStyle: 'short' }
      : { dateStyle: 'medium' }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

// Settings → Account: shown only when signed in with Clerk. Displays the
// signed-in account details, lets the user sign out, and lets them permanently
// delete their Clerk account.
export default function AccountSettings({ user, onAccountDeleted, onSignedOut }) {
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const copiedTimerRef = useRef(null);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => () => clearTimeout(copiedTimerRef.current), []);

  if (!user) return null;

  const createdLabel = formatDate(user.createdAt);
  const lastSignInLabel = formatDate(user.lastSignInAt, { withTime: true });
  const providers = Array.isArray(user.providers) ? user.providers : [];
  const canDelete = user.deleteSelfEnabled !== false;
  const confirmReady = confirmText.trim().toUpperCase() === 'DELETE';

  const handleCopyId = async () => {
    if (!user.id || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(user.id);
      setCopiedId(true);
      clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopiedId(false), 1800);
    } catch { /* clipboard unavailable */ }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    setSignOutError('');
    try {
      await signOutAndroid();
      onSignedOut?.();
    } catch (err) {
      setSignOutError(err?.message || 'Could not sign out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  };

  const closeDeleteModal = () => {
    if (isDeleting) return;
    setConfirmDelete(false);
    setConfirmText('');
    setDeleteError('');
  };

  const handleDeleteConfirm = async () => {
    if (!confirmReady || isDeleting) return;
    setIsDeleting(true);
    setDeleteError('');
    try {
      await deleteAndroidAccount({
        onReverifyStart: () => setConfirmDelete(false),
      });
      setConfirmDelete(false);
      setConfirmText('');
      onAccountDeleted?.();
    } catch (err) {
      setDeleteError(err?.message || 'Could not delete your account. Please try again.');
    } finally {
      setIsDeleting(false);
    }
  };

  const details = [
    user.fullName ? { label: 'Name', value: user.fullName } : null,
    user.username ? { label: 'Username', value: `@${user.username}` } : null,
    user.email ? { label: 'Email', value: user.email } : null,
    providers.length ? {
      label: providers.length === 1 ? 'Sign-in method' : 'Sign-in methods',
      value: providers.map((p) => p.label).join(', '),
    } : null,
    createdLabel ? { label: 'Member since', value: createdLabel } : null,
    lastSignInLabel ? { label: 'Last sign-in', value: lastSignInLabel } : null,
  ].filter(Boolean);

  return (
    <>
      <div className="pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {user.imageUrl ? (
              <img
                src={user.imageUrl}
                alt=""
                className="h-12 w-12 rounded-full object-cover shrink-0 border border-slate-200"
              />
            ) : (
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">
                {userInitials(user.name)}
              </span>
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 truncate">{user.name}</h3>
              {user.email && user.email !== user.name && (
                <p className="text-xs text-slate-600 truncate mt-0.5">{user.email}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut || isDeleting}
            className={`${SECONDARY_BUTTON} self-start sm:self-auto shrink-0`}
          >
            <LogOut size={14} aria-hidden="true" />
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
        {signOutError && (
          <p role="alert" className="mt-2.5 text-xs text-red-600">{signOutError}</p>
        )}
      </div>

      <div className="py-4">
        <h3 className="text-sm font-semibold text-slate-900">Account details</h3>
        <dl className="mt-3 space-y-2.5 text-sm">
          {details.map((row) => (
            <div key={row.label} className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4">
              <dt className="text-xs font-medium text-slate-500 shrink-0">{row.label}</dt>
              <dd className="text-xs sm:text-sm text-slate-800 sm:text-right wrap-break-word min-w-0">{row.value}</dd>
            </div>
          ))}
          {user.id && (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-4">
              <dt className="text-xs font-medium text-slate-500 shrink-0">Account ID</dt>
              <dd className="flex items-center gap-1.5 min-w-0 sm:justify-end">
                <code className="font-mono text-xs text-slate-700 truncate">{user.id}</code>
                <button
                  type="button"
                  onClick={handleCopyId}
                  title={copiedId ? 'Copied' : 'Copy account ID'}
                  aria-label={copiedId ? 'Copied account ID' : 'Copy account ID'}
                  className="touch-compact inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
                >
                  {copiedId ? <Check size={13} className="text-emerald-600" aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                </button>
              </dd>
            </div>
          )}
        </dl>
      </div>

      <SettingRow
        id="set-delete-account"
        title="Delete account"
        description={
          canDelete
            ? 'Permanently delete your account and sign out. You will lose access to any App Publisher (Beta) apps and signing keys tied to this account. Your local projects in AppBlips are not affected.'
            : 'Self-service account deletion is disabled for this account.'
        }
        details={
          !confirmDelete && deleteError
            ? <p role="alert" className="text-xs text-red-600 leading-relaxed">{deleteError}</p>
            : null
        }
      >
        <button
          type="button"
          onClick={() => {
            setDeleteError('');
            setConfirmText('');
            setConfirmDelete(true);
          }}
          disabled={!canDelete || isDeleting || signingOut}
          aria-labelledby="set-delete-account"
          className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 px-3 py-1.5 text-sm font-semibold text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
        >
          <Trash2 size={14} aria-hidden="true" />
          Delete account
        </button>
      </SettingRow>

      {confirmDelete && createPortal(
        <ConfirmModal
          title="Delete account?"
          subtitle="This permanently deletes your account."
          onClose={closeDeleteModal}
          onConfirm={handleDeleteConfirm}
          confirmLabel="Delete account"
          busyLabel="Deleting…"
          busy={isDeleting}
          confirmDisabled={!confirmReady}
          confirmClass="inline-flex items-center gap-1.5 rounded-lg px-5 py-2 font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors"
        >
          <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-slate-600 leading-relaxed flex items-start gap-3">
            <TriangleAlert size={18} className="text-red-500 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Your account will be permanently deleted and you will be signed out. You will lose access to any App Publisher (Beta) apps and signing keys tied to this account. Your local projects in AppBlips will not be removed.
            </span>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleDeleteConfirm();
            }}
          >
            <label htmlFor="delete-account-confirm" className="block text-xs font-medium text-slate-700 mb-1.5">
              Type <span className="font-mono font-semibold">DELETE</span> to confirm
            </label>
            <input
              id="delete-account-confirm"
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              disabled={isDeleting}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder="DELETE"
              className={FIELD_CLASS}
            />
          </form>
          {deleteError && (
            <p role="alert" className="text-xs text-red-600 leading-relaxed">
              {deleteError}
            </p>
          )}
        </ConfirmModal>,
        document.body,
      )}
    </>
  );
}
