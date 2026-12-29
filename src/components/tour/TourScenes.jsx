import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDownUp, Box, ChartNoAxesColumn, Check, CircleHelp, CreditCard, Download, ExternalLink, FolderOpen, Gamepad2, Globe,
  Hammer, History, LayoutTemplate, Layers, LoaderCircle, Mail, MessageCircle, MessageCircleQuestion, Mic, Monitor,
  MousePointer2, Paperclip, Play, Plug, Redo2, RotateCw, Send, Settings, Smartphone, Sparkles, Tablet, Undo2,
} from 'lucide-react';
import useMediaQuery from '../../hooks/useMediaQuery';

// The slide tour's pictures: small drawings of the app (not the app itself)
// that act out each step. Everything sits in a mock window of a fixed size,
// scaled to fit the stage. Update these when the real screens change.
//
// A scene is a list of beats. useBeats walks through them, holds the last one,
// then starts over; the scene decides what each beat looks like and CSS
// transitions do the moving. With reduced motion it stays on the last beat,
// so the last beat must read as the finished picture.
const WIDTH = 960;
const HEIGHT = 600;

const useReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)');

function useBeats(durations) {
  const reduced = useReducedMotion();
  const last = durations.length - 1;
  const [{ beat, loop }, setState] = useState({ beat: 0, loop: 0 });
  const wait = durations[beat];
  useEffect(() => {
    if (reduced) return undefined;
    const timer = setTimeout(() => {
      setState((now) => (now.beat < last ? { ...now, beat: now.beat + 1 } : { beat: 0, loop: now.loop + 1 }));
    }, wait);
    return () => clearTimeout(timer);
  }, [reduced, beat, loop, last, wait]);
  return reduced ? { beat: last, loop: 0 } : { beat, loop };
}

const on = (condition, name = 'is-on') => (condition ? ` ${name}` : '');

function Typed({ text, speed = 32 }) {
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
// data-spot), `zoom` the one the camera moves in on.
function Mock({ point, click = false, zoom = null, scale = 1.35, children }) {
  const fitRef = useRef(null);
  const layerRef = useRef(null);
  const [fit, setFit] = useState(0);
  const [spots, setSpots] = useState({ pointer: null, camera: null });
  const reduced = useReducedMotion();

  useLayoutEffect(() => {
    const el = fitRef.current;
    const measure = () => setFit(Math.min(el.clientWidth / WIDTH, el.clientHeight / HEIGHT));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const layer = layerRef.current;
    // In the layer's own pixels, whatever it is scaled to right now.
    const centre = (name) => {
      const spot = name && layer.querySelector(`[data-spot="${name}"]`);
      if (!spot) return null;
      const outer = layer.getBoundingClientRect();
      const box = spot.getBoundingClientRect();
      const ratio = outer.width / WIDTH;
      if (!ratio) return null;
      return { x: (box.left + box.width / 2 - outer.left) / ratio, y: (box.top + box.height / 2 - outer.top) / ratio };
    };
    const pointer = centre(point);
    const target = centre(zoom);
    const clamp = (value, size) => Math.min(0, Math.max(size - size * scale, value));
    const camera = target && {
      x: clamp(WIDTH / 2 - target.x * scale, WIDTH),
      y: clamp(HEIGHT / 2 - target.y * scale, HEIGHT),
    };
    setSpots({ pointer, camera });
  }, [point, zoom, scale, fit]);

  const { pointer, camera } = spots;
  return (
    <div ref={fitRef} className="mk-fit">
      <div className="mk-box" style={{ width: WIDTH * fit, height: HEIGHT * fit }}>
        <div className="mk-window" style={{ width: WIDTH, height: HEIGHT, transform: `scale(${fit})` }}>
          <div
            ref={layerRef}
            className="mk-layer"
            style={{ transform: camera ? `translate(${camera.x}px, ${camera.y}px) scale(${scale})` : 'none' }}
          >
            {children}
            {!reduced && (
              <span
                className={`mk-pointer${on(pointer)}${on(click, 'is-click')}`}
                style={{ transform: `translate(${pointer?.x ?? WIDTH * 0.7}px, ${pointer?.y ?? HEIGHT * 0.85}px)` }}
              >
                <MousePointer2 size={22} />
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const RAIL_TOP = [
  ['new', Sparkles, 'New project'], ['templates', LayoutTemplate, 'Templates'], ['transfer', ArrowDownUp, 'Import & Export'],
  null, ['projects', FolderOpen, 'Projects'], ['history', History, 'History'],
];
const RAIL_BOTTOM = [['extensions', Plug, 'Extensions'], ['settings', Settings, 'Settings'], ['help', CircleHelp, 'Help & Docs']];

function Rail({ mini = false, active = 'new', history = false }) {
  const item = (entry) => {
    if (!entry) return <hr key="line" />;
    const [id, Icon, label] = entry;
    if (id === 'history' && !history) return null;
    return (
      <span key={id} className={`mk-rail-item${on(active === id)}`} data-spot={`rail-${id}`}>
        <Icon size={16} />{!mini && <b>{label}</b>}
      </span>
    );
  };
  return (
    <div className={`mk-rail${on(mini, 'is-mini')}`}>
      <span className="mk-brand"><img src="/favicon.svg" alt="" width={30} height={30} />{!mini && <b>AppBlips</b>}</span>
      {RAIL_TOP.map(item)}
      <span className="mk-grow" />
      {RAIL_BOTTOM.map(item)}
    </div>
  );
}

const STUDIOS = [
  ['app', Box, 'App', 'an app'], ['website', Monitor, 'Website', 'a website'],
  ['game', Gamepad2, 'Game', 'a game'], ['agent', Layers, 'Agent', 'Agent'],
];

function Home({ studio = 'app', sending = false, ready = false, children }) {
  const noun = STUDIOS.find(([id]) => id === studio)?.[3] || 'the future';
  return (
    <>
      <Rail />
      <div className="mk-main mk-home">
        <h2>{studio === 'agent' ? 'Live ' : 'Let’s build '}<em key={noun}>{noun}</em></h2>
        <p>Describe it. Build it. Publish it.</p>
        <div className="mk-composer is-home" data-spot="composer">
          <div className="mk-studios">
            {STUDIOS.map(([id, Icon, label]) => (
              <span key={id} className={`mk-studio${on(studio === id)}`} data-spot={`studio-${id}`}><Icon size={15} />{label}</span>
            ))}
          </div>
          <div className="mk-prompt">
            <div className="mk-prompt-text">{children || <span className="mk-hint">Describe your idea…</span>}</div>
            <div className="mk-tools">
              <Paperclip size={16} /><Globe size={16} />
              <span className="mk-switch"><b className="is-on">Build</b><b>Ask</b></span>
              <span className="mk-grow" />
              <Mic size={16} />
              <span className={`mk-send${on(ready || sending)}`} data-spot="send">{sending ? <LoaderCircle size={16} className="mk-spin" /> : <Send size={16} />}</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

const DEVICES = [['phone', Smartphone], ['tablet', Tablet], ['desktop', Monitor]];

function Workspace({ chat, composer = null, ask = false, device = 'phone', version = 1, versions = version, rail, children, overlay }) {
  return (
    <>
      <Rail mini active={rail} history />
      <div className="mk-main mk-work">
        <div className="mk-chat">
          <div className="mk-bar"><b>Tip Splitter</b></div>
          <div className="mk-messages">{chat}</div>
          <div className="mk-composer" data-spot="chat-composer">
            <div className="mk-prompt-text">{composer || <span className="mk-hint">Describe a change to your app…</span>}</div>
            <div className="mk-tools">
              <Paperclip size={15} />
              <span className="mk-mode" data-spot="mode">{ask ? <MessageCircleQuestion size={14} /> : <Hammer size={14} />}{ask ? 'Ask' : 'Build'}</span>
              <span className="mk-grow" />
              <Mic size={15} />
              <span className={`mk-send${on(composer)}`} data-spot="chat-send"><Send size={15} /></span>
            </div>
          </div>
        </div>
        <div className="mk-preview">
          <div className="mk-bar">
            <span className="mk-key is-on"><Play size={13} />Preview</span>
            <span className="mk-group">
              <span className={`mk-key${on(version === 1, 'is-off')}`} data-spot="undo"><Undo2 size={14} /></span>
              <span className="mk-count">v{version}/{versions}</span>
              <span className={`mk-key${on(version === versions, 'is-off')}`} data-spot="redo"><Redo2 size={14} /></span>
            </span>
            <span className="mk-group">
              {DEVICES.map(([id, Icon]) => <span key={id} className={`mk-key${on(device === id)}`} data-spot={`device-${id}`}><Icon size={14} /></span>)}
            </span>
            <span className="mk-grow" />
            <span className="mk-key"><RotateCw size={14} /></span>
            <span className="mk-key" data-spot="download"><Download size={14} /></span>
            <span className="mk-key is-publish" data-spot="publish"><Globe size={14} /></span>
          </div>
          <div className="mk-canvas"><div className={`mk-device is-${device}`}>{children}</div></div>
          {overlay}
        </div>
      </div>
    </>
  );
}

const TIPS = { 15: ['$12.68', '$97.18', '$32.39'], 18: ['$15.21', '$99.71', '$33.24'], 20: ['$16.90', '$101.40', '$33.80'] };

// The app being built. `parts` is how many of its blocks have appeared.
function TipApp({ parts = 4, tip = 18, look = 'plain' }) {
  const [tipAmount, total, each] = TIPS[tip];
  const part = (n) => `mk-part${on(parts >= n)}`;
  return (
    <div className={`mk-app is-${look}`}>
      <div className={part(1)}><strong>Tip Splitter</strong><small>Split the bill fairly.</small></div>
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

const Mine = ({ children }) => <p className="mk-mine">{children}</p>;
const Reply = ({ version, children }) => (
  <div className="mk-reply"><p>{children}</p><span><img src="/favicon.svg" alt="" width={16} height={16} />v{version}</span></div>
);
const Working = ({ children }) => <p className="mk-working"><LoaderCircle size={14} className="mk-spin" />{children}</p>;

const IDEA = 'A tip calculator. I enter the bill, pick a tip and it shows what each person pays.';
const CHANGE = 'Make the total card dark and the amount bigger.';

// The introduction: idea to finished app in one go, no pointer or zoom.
function WelcomeScene() {
  const { beat, loop } = useBeats([900, 3200, 900, 1100, 450, 450, 450, 4200]);
  return (
    <Mock key={loop}>
      {beat < 3 ? (
        <Home ready={beat >= 1} sending={beat >= 2}>{beat >= 1 && <Typed text={IDEA} />}</Home>
      ) : (
        <Workspace
          chat={(
            <>
              <Mine>{IDEA}</Mine>
              {beat < 7 ? <Working>Building your app…</Working> : <Reply version={1}>Your <b>Tip Splitter</b> is ready.</Reply>}
            </>
          )}
        >
          <TipApp parts={beat - 3} />
        </Workspace>
      )}
    </Mock>
  );
}

function DescribeScene() {
  const { beat, loop } = useBeats([900, 700, 3400, 900, 500, 2400]);
  return (
    <Mock key={loop} point={beat < 1 ? null : beat < 3 ? 'composer' : 'send'} click={beat === 1 || beat === 4} zoom={beat >= 1 ? 'composer' : null}>
      <Home ready={beat >= 3} sending={beat >= 5}>{beat >= 2 && <Typed text={IDEA} />}</Home>
    </Mock>
  );
}

function StudiosScene() {
  const { beat, loop } = useBeats([1000, 1700, 1700, 1700, 1700, 1200, 2200]);
  const studio = ['none', 'app', 'website', 'game', 'agent', 'agent', 'app'][beat];
  const next = ['app', 'app', 'website', 'game', 'agent', 'app', 'app'][beat];
  return (
    <Mock key={loop} point={`studio-${next}`} click={beat !== 0 && beat !== 5} zoom={beat >= 1 ? 'composer' : null} scale={1.25}>
      <Home studio={studio}>A tip calculator for splitting the bill with friends.</Home>
    </Mock>
  );
}

function BuildScene() {
  const { beat, loop } = useBeats([700, 1300, 550, 550, 550, 1300, 1000, 1000, 2600]);
  return (
    <Mock key={loop} point={beat >= 6 ? 'tip-20' : null} click={beat === 7}>
      <Workspace
        chat={(
          <>
            <Mine>{IDEA}</Mine>
            {beat >= 1 && beat < 5 && <Working>Building your app…</Working>}
            {beat >= 5 && <Reply version={1}>Your <b>Tip Splitter</b> is ready. Pick a tip and each person’s share updates as you go.</Reply>}
          </>
        )}
      >
        <TipApp parts={beat < 2 ? 0 : beat - 1} tip={beat >= 7 ? 20 : 18} />
      </Workspace>
    </Mock>
  );
}

function RefineScene() {
  const { beat, loop } = useBeats([900, 2000, 700, 1600, 2200, 900, 2600]);
  return (
    <Mock
      key={loop}
      point={beat < 2 ? 'chat-composer' : beat < 5 ? 'chat-send' : 'mode'}
      click={beat === 2 || beat === 6}
      zoom={beat >= 1 && beat <= 2 ? 'chat-composer' : null}
      scale={1.3}
    >
      <Workspace
        version={beat >= 4 ? 2 : 1}
        ask={beat >= 6}
        composer={(beat === 1 || beat === 2) && <Typed text={CHANGE} />}
        chat={(
          <>
            <Reply version={1}>Your <b>Tip Splitter</b> is ready.</Reply>
            {beat >= 3 && <Mine>{CHANGE}</Mine>}
            {beat === 3 && <Working>Updating your app…</Working>}
            {beat >= 4 && <Reply version={2}>Done. The totals now sit on a dark card with a larger share.</Reply>}
          </>
        )}
      >
        <TipApp look={beat >= 4 ? 'dark' : 'plain'} />
      </Workspace>
    </Mock>
  );
}

const AFTER_CHANGE = (
  <>
    <Mine>{CHANGE}</Mine>
    <Reply version={2}>Done. The totals now sit on a dark card with a larger share.</Reply>
  </>
);

function DevicesScene() {
  const { beat, loop } = useBeats([1200, 700, 1900, 700, 2200, 700, 2200]);
  const device = beat < 2 || beat >= 6 ? 'phone' : beat < 4 ? 'tablet' : 'desktop';
  const next = beat < 3 ? 'tablet' : beat < 5 ? 'desktop' : 'phone';
  return (
    <Mock key={loop} point={beat < 1 ? null : `device-${next}`} click={beat === 2 || beat === 4 || beat === 6}>
      <Workspace version={2} device={device} chat={AFTER_CHANGE}><TipApp look="dark" /></Workspace>
    </Mock>
  );
}

const LOOKS = { 1: 'plain', 2: 'dark', 3: 'warm' };

function VersionsScene() {
  const { beat, loop } = useBeats([1200, 700, 1800, 700, 1700, 900, 3200]);
  const version = beat >= 2 && beat < 4 ? 2 : 3;
  return (
    <Mock key={loop} point={beat < 1 ? null : beat < 3 ? 'undo' : beat < 5 ? 'redo' : 'rail-history'} click={beat === 2 || beat === 4 || beat === 6}>
      <Workspace
        version={version}
        versions={3}
        rail={beat >= 6 ? 'history' : 'new'}
        chat={<><Mine>Try a warmer look.</Mine><Reply version={3}>Done. It now uses a warm sunset palette.</Reply></>}
      >
        <TipApp look={LOOKS[version]} />
      </Workspace>
      <div className={`mk-menu${on(beat >= 6)}`}>
        <b>History</b>
        {[[3, 'Try a warmer look'], [2, 'Make the total card dark'], [1, 'A tip calculator']].map(([n, label]) => (
          <span key={n} className={n === version ? 'is-on' : ''}><i>v{n}</i>{label}{n === version && <Check size={14} />}</span>
        ))}
      </div>
    </Mock>
  );
}

function ShareScene() {
  const { beat, loop } = useBeats([1100, 700, 1700, 2600, 900, 2400]);
  return (
    <Mock key={loop} point={beat < 1 ? null : beat < 4 ? 'publish' : 'download'} click={beat === 2 || beat === 5}>
      <Workspace
        version={2}
        chat={AFTER_CHANGE}
        overlay={(
          <div className={`mk-publish${on(beat >= 2)}`}>
            <span className={`mk-badge${on(beat >= 3)}`}>{beat >= 3 ? <Check size={18} /> : <LoaderCircle size={18} className="mk-spin" />}</span>
            <b>{beat >= 3 ? 'Your app is online' : 'Publishing…'}</b>
            <span className={`mk-address${on(beat >= 3)}`}><Globe size={14} />tip-splitter.surge.sh<ExternalLink size={14} /></span>
            <span className={`mk-saved${on(beat >= 5)}`}><Download size={13} />Downloaded to your device</span>
          </div>
        )}
      >
        <TipApp look="dark" />
      </Workspace>
    </Mock>
  );
}

const EXTENSIONS = [
  ['Contact forms', 'Get messages by email', Mail], ['Payments', 'Take card payments', CreditCard],
  ['Analytics', 'See who visits', ChartNoAxesColumn], ['Live chat', 'Talk to visitors', MessageCircle],
];

function YoursScene() {
  const { beat, loop } = useBeats([1200, 900, 900, 900, 1300, 1300, 1300, 2000]);
  const rail = beat < 5 ? 'extensions' : ['settings', 'projects', 'help'][beat - 5];
  return (
    <Mock key={loop} point={beat < 1 ? 'rail-extensions' : beat < 4 ? `toggle-${beat - 1}` : beat === 4 ? 'toggle-2' : `rail-${rail}`} click={beat >= 1 && beat <= 3}>
      <Rail active={rail} />
      <div className="mk-main mk-extensions">
        <h2>Extensions</h2>
        <p>Connect services to the things you build.</p>
        <div className="mk-grid">
          {EXTENSIONS.map(([name, text, Icon], i) => (
            <div key={name} className="mk-extension">
              <span className="mk-badge"><Icon size={18} /></span>
              <span><b>{name}</b><small>{text}</small></span>
              <i className={`mk-toggle${on(i < 3 && beat > i)}`} data-spot={`toggle-${i}`} />
            </div>
          ))}
        </div>
      </div>
    </Mock>
  );
}

const SCENES = {
  welcome: WelcomeScene, describe: DescribeScene, studios: StudiosScene, build: BuildScene, refine: RefineScene,
  devices: DevicesScene, versions: VersionsScene, share: ShareScene, yours: YoursScene,
};

export default function TourScene({ id }) {
  const Scene = SCENES[id];
  return Scene ? <Scene /> : null;
}
