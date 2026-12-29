import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BookOpen, Check, CircleHelp, Copy, ExternalLink, Globe, ImagePlus, LoaderCircle, Lock, MousePointer2, Send, X } from 'lucide-react';
import useMediaQuery from '../../hooks/useMediaQuery';
import { COMPACT_LAYOUT_QUERY } from '../../lib/config';
import ShareIcon from '../ShareIcons';
import { FIRST_IDEA, on, SITE_OPTIONS, STUDIOS, useReducedMotion } from './beats';

// What the computer drawings (TourScenes) and the phone ones (PhoneScenes) share.

export function Typed({ text, speed = 32 }) {
  const reduced = useReducedMotion();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (reduced) return undefined;
    const timer = setInterval(() => setCount((n) => Math.min(text.length, n + 1)), speed);
    return () => clearInterval(timer);
  }, [reduced, text, speed]);
  const shown = reduced ? text.length : count;
  return <>{text.slice(0, shown)}{shown < text.length && <i className="mk-caret" />}</>;
}

// The mock window. `point` names the element the pointer rests on (its
// data-spot), `zoom` the one the camera moves in on. It is always drawn at the
// same width and scaled to fit the stage: 960 x 600 for a computer, and on a
// phone (`phone`) 320 wide and as tall as the stage allows, within limits.
const COMPUTER = { width: 960, minHeight: 600, maxHeight: 600 };
const PHONE = { width: 320, minHeight: 440, maxHeight: 600 };

export function Mock({ phone = false, point, click = false, zoom = null, scale = 1.35, children }) {
  const { width, minHeight, maxHeight } = phone ? PHONE : COMPUTER;
  const fitRef = useRef(null);
  const layerRef = useRef(null);
  const [{ fit, height }, setStage] = useState({ fit: 1, height: minHeight });
  const [spots, setSpots] = useState({ pointer: null, shown: false, camera: null });
  const reduced = useReducedMotion();

  useLayoutEffect(() => {
    const el = fitRef.current;
    const measure = () => {
      const tall = Math.round(Math.max(minHeight, Math.min(maxHeight, el.clientHeight * width / el.clientWidth)));
      setStage({ fit: Math.min(el.clientWidth / width, el.clientHeight / tall), height: tall });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [width, minHeight, maxHeight]);

  useLayoutEffect(() => {
    const layer = layerRef.current;
    // In the layer's own pixels, whatever it is scaled to right now.
    const centreOf = (name) => {
      const spot = name && layer.querySelector(`[data-spot="${name}"]`);
      if (!spot) return null;
      const outer = layer.getBoundingClientRect();
      const box = spot.getBoundingClientRect();
      const ratio = outer.width / width;
      if (!ratio) return null;
      return { x: (box.left + box.width / 2 - outer.left) / ratio, y: (box.top + box.height / 2 - outer.top) / ratio };
    };
    // Centres the camera on its target without showing past the window's edges.
    const target = centreOf(zoom);
    const clamp = (value, size) => Math.min(0, Math.max(size - size * scale, value));
    const pointer = centreOf(point);
    // Pointing at nothing, it fades out where it was.
    setSpots((now) => ({
      pointer: pointer || now.pointer,
      shown: Boolean(pointer),
      camera: target && { x: clamp(width / 2 - target.x * scale, width), y: clamp(height / 2 - target.y * scale, height) },
    }));
  }, [point, zoom, scale, fit, width, height]);

  const { pointer, shown, camera } = spots;
  return (
    <div ref={fitRef} className="mk-fit">
      <div className="mk-box" style={{ width: width * fit, height: height * fit }}>
        <div className={`mk-window${on(phone, 'is-phone')}`} style={{ width, height, transform: `scale(${fit})` }}>
          <div
            ref={layerRef}
            className="mk-layer"
            style={{ width, height, transform: camera ? `translate(${camera.x}px, ${camera.y}px) scale(${scale})` : 'none' }}
          >
            {children}
            {!reduced && (
              <span
                className={`mk-pointer${on(shown)}${on(click, 'is-click')}`}
                style={{ transform: `translate(${pointer?.x ?? width * 0.7}px, ${pointer?.y ?? height * 0.85}px)` }}
              >
                {!phone && <MousePointer2 size={22} />}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const TIPS = { 15: ['$12.68', '$97.18', '$32.39'], 18: ['$15.21', '$99.71', '$33.24'], 20: ['$16.90', '$101.40', '$33.80'] };

// The app being built. `parts` is how many of its blocks have appeared,
// `outline` how Edit Mode marks its title: 'hover', or 'typing' while rewritten.
export function TipApp({ parts = 4, tip = 18, look = 'plain', title = 'Tip Splitter', outline = null }) {
  const [tipAmount, total, each] = TIPS[tip];
  const part = (n) => `mk-part${on(parts >= n)}`;
  return (
    <div className={`mk-app is-${look}`}>
      <div className={part(1)}><strong className={outline ? `is-${outline}` : ''} data-spot="title">{title}</strong><small>Split the bill fairly.</small></div>
      <div className="mk-app-cards">
        <div className={`${part(2)} mk-card`}><small>BILL</small><span className="mk-bill">$84.50</span></div>
        <div className={`${part(3)} mk-card`}>
          <small>TIP</small>
          <span className="mk-tips">
            {Object.keys(TIPS).map((n) => <b key={n} className={Number(n) === tip ? 'is-on' : ''} data-spot={`tip-${n}`}>{n}%</b>)}
          </span>
        </div>
        <div className={`${part(4)} mk-card mk-total`} data-spot="total">
          <span><small>Tip</small><b>{tipAmount}</b></span>
          <span><small>Total</small><b>{total}</b></span>
          <span><small>Each of 3</small><b className="mk-each">{each}</b></span>
        </div>
      </div>
    </div>
  );
}

export const Mine = ({ children }) => <p className="mk-mine">{children}</p>;
export const Reply = ({ version, children }) => (
  <div className="mk-reply"><p>{children}</p><span><img src="/favicon.svg" alt="" width={16} height={16} />v{version}</span></div>
);
export const Working = ({ children }) => <p className="mk-working"><LoaderCircle size={14} className="mk-spin" />{children}</p>;

// PublishDialog as it is once signed in to Surge. `stage`: 'ready' (a suggested
// address and the site's options), 'publishing', then 'live'.
export function PublishWindow({ open, stage, copied }) {
  const live = stage === 'live';
  const busy = stage === 'publishing';
  return (
    <div className={`mk-scrim${on(open)}`}>
      <div className="mk-dialog" data-spot="dialog">
        <div className="mk-dialog-head"><Globe size={16} /><b>Publish to the web</b><span className="mk-grow" /><X size={15} /></div>
        <div className="mk-dialog-body">
          {live
            ? <p className="mk-live"><i><Check size={12} strokeWidth={3} /></i>Your site is live</p>
            : <p className="mk-dialog-label"><b>Web address</b><u>Use a domain I own</u></p>}
          <div className="mk-browser">
            <div className="mk-tab"><span><Globe size={12} />Tip Splitter</span>{live && <em>Live</em>}</div>
            <div className="mk-address">
              <Lock size={12} />
              {live ? <b className="is-link">tip-splitter-7k2f.surge.sh</b> : <><span>https://</span><b>tip-splitter-7k2f</b><span className="mk-suffix">.surge.sh</span></>}
              {live && <span className="mk-copy" data-spot="copy">{copied ? <Check size={12} /> : <Copy size={12} />}{copied ? 'Copied' : 'Copy'}</span>}
            </div>
          </div>
          {live ? (
            <>
              <p className="mk-dialog-label"><b>Share it</b></p>
              <div className="mk-share">
                {['email', 'x', 'facebook', 'linkedin', 'reddit', 'bluesky', 'whatsapp'].map((id) => <span key={id}><ShareIcon id={id} size={14} /></span>)}
              </div>
            </>
          ) : (
            <div className="mk-options">
              <span><ImagePlus size={15} />Site icon<b className="mk-button">Add icon…</b></span>
              {SITE_OPTIONS.map(([Icon, label, checked]) => <span key={label}><Icon size={15} />{label}<i className={`mk-toggle${on(checked)}`} /></span>)}
            </div>
          )}
        </div>
        <div className="mk-dialog-foot">
          <span className="mk-button" data-spot="close">{live ? 'Close' : 'Cancel'}</span>
          <span className={`mk-button is-primary${on(busy, 'is-busy')}`} data-spot="confirm">
            {live ? <ExternalLink size={14} /> : busy ? <LoaderCircle size={14} className="mk-spin" /> : <Globe size={14} />}
            {live ? 'Open site' : busy ? 'Publishing…' : 'Publish'}
          </span>
        </div>
      </div>
    </div>
  );
}

// The last slide: something made in each studio, and a prompt box for the next
// idea. `shown` is how many creations have appeared, `big` the one held up in
// the middle (phones), `ask` whether the box is asking for an idea yet,
// `help` whether the way to the documentation shows, named as it is in the
// sidebar or, where there is none, the menu.
const CREATIONS = {
  app: <><b>Tip Splitter</b><i /><span><i /><i className="is-lit" /><i /></span><u>$33.24</u></>,
  website: <><span><b>Studio North</b><i /><i /></span><u /><i /><i /></>,
  game: <><b>02450</b><i /><i /><i /><u /></>,
  agent: <><p><i /></p><p className="is-reply"><i /><i /></p><p><i /></p></>,
};
// The finale has room for four cards.
const MADE = STUDIOS.filter(([id]) => CREATIONS[id]);
const CONFETTI = Array.from({ length: 18 }, (_, i) => i);

export function Finale({ shown = 4, big = null, ask = false, help = false }) {
  const isCompact = useMediaQuery(COMPACT_LAYOUT_QUERY);
  return (
    <div className="mk-finale">
      <div className="mk-creations">
        {MADE.map(([id, Icon, label], i) => (
          <div key={id} className={`mk-creation${on(shown > i)}${on(big === i, 'is-big')}`}>
            <div className={`mk-made is-${id}`}>{CREATIONS[id]}</div>
            <p><Icon size={15} /><b>{label}</b><span><Check size={11} strokeWidth={3} /></span></p>
          </div>
        ))}
      </div>
      <div className={`mk-first${on(ask)}`}>
        <span>{ask && <Typed text={FIRST_IDEA} speed={45} />}</span>
        <span className="mk-send is-on"><Send size={16} /></span>
      </div>
      <p className={`mk-help${on(help)}`}>Need help?<span>{isCompact ? <BookOpen size={14} /> : <CircleHelp size={14} />}{isCompact ? 'Documentation' : 'Help & Docs'}</span></p>
      {ask && <div className="mk-confetti">{CONFETTI.map((i) => <i key={i} style={{ '--x': `${Math.round(Math.cos(i * 2.4) * (55 + (i % 4) * 14))}cqw`, '--y': `${-18 - (i % 6) * 9}cqh`, '--r': `${i * 83}deg` }} />)}</div>}
    </div>
  );
}
