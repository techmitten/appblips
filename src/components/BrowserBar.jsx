import { ArrowLeft, ArrowRight, RotateCw, Globe } from 'lucide-react';

// The project's name where a web address would be. Pages are switched with
// the page picker in the preview toolbar, so there is nothing to type here.
function BrowserTitle({ title }) {
  return (
    <div className="browser-address browser-title" title={title}>
      <Globe size={14} aria-hidden="true" />
      <span>{title}</span>
    </div>
  );
}

export default function BrowserBar({ title, hasCode, navState, onBack, onForward,
  onReload }) {
  return (
    <div className="embedded-browser-bar" aria-label="Browser navigation">
      <div className="browser-navigation">
        <button type="button" className="nav-btn nav-ghost nav-btn-icon" aria-label="Browser back" disabled={!navState?.canGoBack} onClick={onBack}><ArrowLeft size={16} /></button>
        <button type="button" className="nav-btn nav-ghost nav-btn-icon" aria-label="Browser forward" disabled={!navState?.canGoForward} onClick={onForward}><ArrowRight size={16} /></button>
        <button type="button" className="nav-btn nav-ghost nav-btn-icon" aria-label="Reload browser" disabled={!hasCode} onClick={onReload}><RotateCw size={15} /></button>
      </div>
      <BrowserTitle title={title} />
    </div>
  );
}
