import {
  ArrowDownUp, ChartNoAxesColumn, Check, CircleHelp, CreditCard, Download, FolderOpen, Globe, Hammer, History, LayoutTemplate, LoaderCircle,
  Mail, MessageCircle, MessageCircleQuestion, Mic, Monitor, MousePointerClick, Paperclip, Play, Plug, Redo2, RotateCw, Send, Settings,
  Smartphone, Sparkles, Tablet, Undo2,
} from 'lucide-react';
import useMediaQuery from '../../hooks/useMediaQuery';
import { PHONE_QUERY } from '../../lib/config';
import { CHANGE, IDEA, LOOKS, NEW_TITLE, NO_PICK, on, STUDIOS, useBeats } from './beats';
import { Finale, Mine, Mock, PublishWindow, Reply, TipApp, Typed, Working } from './Mock';
import PHONE_SCENES from './PhoneScenes';

// The slide tour's pictures: small drawings of the app (not the app itself)
// that act out each step. Update these when the real screens change. These are
// for computers and tablets; smartphones get PhoneScenes.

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

function Home({ studio = 'app', sending = false, ready = false, children }) {
  const noun = STUDIOS.find(([id]) => id === studio)?.[3] || 'the future';
  return (
    <>
      <Rail />
      <div className="mk-main mk-home" data-spot="main">
        <h2>{studio === 'agent' ? 'Live ' : studio === 'document' ? 'Edit ' : 'Let’s build '}<em key={noun}>{noun}</em></h2>
        <p>Describe it. Build it. Publish it.</p>
        <div className="mk-composer is-home" data-spot="composer">
          <div className={`mk-studios${on(studio === NO_PICK, 'is-waiting')}`}>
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
        <p className={`mk-home-hint${on(studio === NO_PICK)}`}>Choose App, Website, Game, Agent or Document above to start.</p>
      </div>
    </>
  );
}

const DEVICES = [['phone', Smartphone], ['tablet', Tablet], ['desktop', Monitor]];

// `editing` is Edit Mode's state; without it the toolbar has no Edit Mode key.
function Workspace({ editing = null, chat, composer = null, ask = false, device = 'phone', version = 1, versions = version, rail, children, overlay }) {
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
        <div className="mk-preview" data-spot="preview">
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
            {editing !== null && (
              <span className={`mk-key mk-edit${on(editing)}`} data-spot="edit"><MousePointerClick size={14} />{editing ? 'Editing' : 'Edit Mode'}</span>
            )}
            <span className="mk-key"><RotateCw size={14} /></span>
            <span className="mk-key" data-spot="download"><Download size={14} /></span>
            <span className="mk-key is-publish" data-spot="publish"><Globe size={14} /></span>
          </div>
          <div className="mk-canvas"><div className={`mk-device is-${device}`} data-spot="device">{children}</div></div>
          {overlay}
        </div>
      </div>
    </>
  );
}

// Nothing is picked or typed yet. Each studio gets a turn, then it settles on
// App, where DescribeScene picks up.
function StudiosScene() {
  const { beat, loop } = useBeats([1000, 1900, 1500, 1500, 1500, 1500, 1500, 1000, 2600]);
  const studio = [NO_PICK, NO_PICK, 'app', 'website', 'game', 'agent', 'document', 'document', 'app'][beat];
  const next = ['app', 'app', 'app', 'website', 'game', 'agent', 'document', 'app', 'app'][beat];
  return (
    <Mock key={loop} point={beat < 1 ? null : `studio-${next}`} click={beat >= 2 && beat !== 7} zoom={beat >= 1 ? 'composer' : null} scale={1.25}>
      <Home studio={studio} />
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

// In the order the words say it: a message changes the app, Ask doesn't, the
// size buttons widen the preview, then Edit Mode rewrites the title on the page.
// Touch-only devices have no size buttons, so there beats 7 and 8 are left out.
function RefineScene({ isForcedMobile }) {
  const now = useBeats([700, 1900, 600, 1200, 1700, 800, 1400, ...(isForcedMobile ? [] : [900, 1800]), 900, 1000, 900, 1700, 2800]);
  const { loop } = now;
  const beat = isForcedMobile && now.beat >= 7 ? now.beat + 2 : now.beat;
  const spot = ['chat-composer', 'chat-composer', 'chat-send', 'chat-send', 'chat-send', 'mode', 'mode', 'device-desktop', 'device-desktop', 'edit', 'edit', 'title', 'title', null][beat];
  const zoom = beat === 1 || beat === 2 ? 'chat-composer' : beat === 11 || beat === 12 ? 'title' : null;
  return (
    <Mock key={loop} point={spot} click={[2, 6, 8, 10, 12].includes(beat)} zoom={zoom} scale={1.3}>
      <Workspace
        version={beat >= 13 ? 3 : beat >= 4 ? 2 : 1}
        ask={beat >= 6}
        device={beat >= 8 && !isForcedMobile ? 'desktop' : 'phone'}
        editing={beat >= 10}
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
        <TipApp
          look={beat >= 4 ? 'dark' : 'plain'}
          title={beat < 12 ? undefined : beat === 12 ? <Typed text={NEW_TITLE} speed={60} /> : NEW_TITLE}
          outline={beat === 11 ? 'hover' : beat === 12 ? 'typing' : null}
        />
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
      <div className={`mk-menu${on(beat >= 6)}`} data-spot="menu">
        <b>History</b>
        {[[3, 'Try a warmer look'], [2, 'Make the total card dark'], [1, 'A tip calculator']].map(([n, label]) => (
          <span key={n} className={n === version ? 'is-on' : ''}><i>v{n}</i>{label}{n === version && <Check size={14} />}</span>
        ))}
      </div>
    </Mock>
  );
}

// Publishing once signed in to Surge: the globe opens a window, Publish in it
// puts the site online. Then the window closes and Download saves a copy.
function ShareScene() {
  const { beat, loop } = useBeats([900, 800, 2300, 900, 1900, 1500, 900, 1500, 900, 700, 900, 2600], 7);
  const spot = [null, 'publish', 'publish', 'confirm', 'confirm', 'confirm', 'copy', 'copy', 'close', 'close', 'download', 'download'][beat];
  return (
    <Mock key={loop} point={spot} click={[2, 4, 7, 9, 11].includes(beat)}>
      <Workspace version={2} chat={AFTER_CHANGE} overlay={<span className={`mk-saved${on(beat >= 11)}`}><Download size={13} />tip-splitter.html</span>}>
        <TipApp look="dark" />
      </Workspace>
      <PublishWindow open={beat >= 2 && beat < 9} stage={beat < 4 ? 'ready' : beat === 4 ? 'publishing' : 'live'} copied={beat === 7} />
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
        <div className="mk-grid" data-spot="extensions">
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

// One creation after another lands in the row, then the prompt box asks for yours.
function ReadyScene() {
  const { beat, loop } = useBeats([500, 550, 550, 550, 900, 2000, 6000]);
  return <Mock key={loop}><Finale shown={beat} ask={beat >= 5} help={beat >= 6} /></Mock>;
}

const SCENES = {
  studios: StudiosScene, describe: DescribeScene, build: BuildScene, refine: RefineScene,
  devices: DevicesScene, versions: VersionsScene, share: ShareScene, yours: YoursScene,
  ready: ReadyScene,
};

export default function TourScene({ id, isForcedMobile = false }) {
  const isPhone = useMediaQuery(PHONE_QUERY);
  const Scene = (isPhone ? PHONE_SCENES : SCENES)[id];
  return Scene ? <Scene isForcedMobile={isForcedMobile} /> : null;
}
