import {
  ArrowLeft, Baseline, Bold, Camera, ChartNoAxesColumn, Check, Compass, CreditCard, Download, ExternalLink, FolderOpen, FolderUp, Globe,
  Hammer, LayoutTemplate, LoaderCircle, Mail, Menu, MessageCircleQuestion, MessageSquarePlus, Mic, Monitor, MousePointerClick, Palette,
  Paperclip, Play, Plug, Redo2, RotateCw, Send, Settings, SlidersHorizontal, Smartphone, Sparkles, Tablet, TerminalSquare, TextAlignStart,
  Undo2, X,
} from 'lucide-react';
import { CHANGE, IDEA, LOOKS, NEW_TITLE, NO_PICK, on, STUDIOS, useBeats } from './beats';
import { Finale, Mine, Mock, PublishWindow, Reply, TipApp, Typed, Working } from './Mock';

// The tour's pictures on a smartphone: the same steps as TourScenes, acted out
// on AppBlips as it looks there. One screen at a time (Chat or Preview), the
// menu as a drawer, and a finger instead of a pointer. Drawn 320 wide and 440
// to 600 tall, so nothing may need more than 440.

const Logo = () => <span className="mp-logo"><img src="/favicon.svg" alt="" width={28} height={28} /></span>;
const MenuKey = () => <span className="mp-menu-key" data-spot="menu-key"><Menu size={17} /></span>;

function Home({ studio = 'app', sending = false, ready = false, children }) {
  const [, , label, noun] = STUDIOS.find(([id]) => id === studio) || [];
  return (
    <div className="mp-screen">
      <div className="mp-top"><Logo /><b>{label ? `${label} Studio` : 'New project'}</b><span className="mk-grow" /><MenuKey /></div>
      <div className="mk-main mk-home">
        <h2>{studio === 'agent' ? 'Live ' : studio === 'document' ? 'Edit ' : 'Let’s build '}<em key={noun}>{noun || 'the future'}</em></h2>
        <p>Describe it. Build it. Publish it.</p>
        <div className="mk-composer is-home" data-spot="composer">
          <div className={`mk-studios${on(studio === NO_PICK, 'is-waiting')}`}>
            {STUDIOS.map(([id, , name]) => (
              <span key={id} className={`mk-studio${on(studio === id)}`} data-spot={`studio-${id}`}>{name}</span>
            ))}
          </div>
          <div className="mk-prompt">
            <div className="mk-prompt-text">{children || <span className="mk-hint">Describe your idea…</span>}</div>
            <div className="mk-tools">
              <Paperclip size={16} /><Globe size={16} /><Hammer size={16} />
              <span className="mk-grow" />
              <Mic size={16} />
              <span className={`mk-send${on(ready || sending)}`} data-spot="send">{sending ? <LoaderCircle size={16} className="mk-spin" /> : <Send size={16} />}</span>
            </div>
          </div>
        </div>
        <p className={`mk-home-hint${on(studio === NO_PICK)}`}>Choose App, Website, Game, Agent or Document above to start.</p>
      </div>
    </div>
  );
}

const DEVICES = [['phone', Smartphone], ['tablet', Tablet], ['desktop', Monitor]];
const TEXT_TOOLS = [[Baseline, 'Font'], [Bold, 'Style'], [TextAlignStart, 'Align'], [Palette, 'Color']];

// An open project. `view` is the screen showing, 'chat' or 'preview'; `toast`
// the "Your build is ready" card over the chat; `tools` the open Preview tools
// menu, with size buttons when `device` is set; `editing` Edit Mode, and
// `selected` its bars around the text being edited.
function Project({ view = 'chat', chat, composer = null, ask = false, toast = false, tools = false, device = null, version = 1, versions = version, editing = false, selected = false, saved = false, children }) {
  return (
    <div className="mp-screen">
      <div className="mp-top">
        <Logo />
        <span className="mp-tabs">
          <b className={view === 'chat' ? 'is-on' : ''} data-spot="tab-chat">Chat</b>
          <b className={view === 'preview' ? 'is-on' : ''} data-spot="tab-preview">Preview</b>
        </span>
        <MenuKey />
      </div>
      <div className="mk-main mp-body">
        <div className={`mp-view${on(view === 'chat')}`}>
          <div className="mk-chat">
            <div className="mk-messages">{chat}</div>
            <div className={`mp-toast${on(toast)}`}>
              <span className="mk-badge"><Play size={15} /></span>
              <span><b>Your build is ready</b><small>Tap to view it live.</small></span>
              <span className="mk-button is-primary" data-spot="toast">Preview</span>
            </div>
            <div className="mk-composer" data-spot="chat-composer">
              <div className="mk-prompt-text">{composer || <span className="mk-hint">Describe a change to your app…</span>}</div>
              <div className="mk-tools">
                <Paperclip size={15} /><Camera size={15} />
                <span className="mk-mode" data-spot="mode">{ask ? <MessageCircleQuestion size={14} /> : <Hammer size={14} />}{ask ? 'Ask' : 'Build'}</span>
                <span className="mk-grow" />
                <Mic size={15} />
                <span className={`mk-send${on(composer)}`} data-spot="chat-send"><Send size={15} /></span>
              </div>
            </div>
          </div>
        </div>
        <div className={`mp-view${on(view === 'preview')}`}>
          <div className="mk-bar">
            <span className="mk-key is-on"><Play size={14} /></span>
            <span className="mk-key"><TerminalSquare size={14} /></span>
            <span className="mk-grow" />
            <span className="mk-key"><RotateCw size={14} /></span>
            <span className={`mk-key${on(tools)}`} data-spot="tools"><SlidersHorizontal size={14} /></span>
            <span className={`mk-key mk-edit${on(editing)}`} data-spot="edit"><MousePointerClick size={14} /></span>
            <span className="mk-key"><ExternalLink size={14} /></span>
            <span className="mk-key" data-spot="download"><Download size={14} /></span>
            <span className="mk-key is-publish" data-spot="publish"><Globe size={14} /></span>
          </div>
          <div className={`mp-page${on(device, 'mk-canvas')}`}>
            {device ? <div className={`mk-device is-${device}`}>{children}</div> : children}
          </div>
          <div className={`mp-edit-top${on(selected)}`}><b>Heading (H1)</b><span className="mk-grow" /><span className="mk-key"><X size={13} /></span><span className="mk-button is-primary" data-spot="done"><Check size={13} />Done</span></div>
          <div className={`mp-edit-tools${on(selected)}`}>{TEXT_TOOLS.map(([Icon, label]) => <span key={label}><Icon size={15} />{label}</span>)}</div>
          <div className={`mp-tools${on(tools)}`} data-spot="tools-menu">
            {device && (
              <span className="mk-group">
                {DEVICES.map(([id, Icon]) => <span key={id} className={`mk-key${on(device === id)}`} data-spot={`device-${id}`}><Icon size={16} /></span>)}
              </span>
            )}
            <span className="mk-group">
              <span className={`mk-key${on(version === 1, 'is-off')}`} data-spot="undo"><Undo2 size={16} /></span>
              <span className="mk-count">v{version}/{versions}</span>
              <span className={`mk-key${on(version === versions, 'is-off')}`} data-spot="redo"><Redo2 size={16} /></span>
            </span>
          </div>
          <span className={`mk-saved${on(saved)}`}><Download size={13} />tip-splitter.html</span>
        </div>
      </div>
    </div>
  );
}

// The menu drawer. `history` lists an open project's versions; `end` scrolls it
// to the bottom; `lit` is the row being tapped.
function Drawer({ open, history = null, version, end = false, lit = null }) {
  const row = (id, Icon, label) => <span key={id} className={`mp-row${on(lit === id)}`} data-spot={`row-${id}`}><Icon size={16} />{label}</span>;
  return (
    <div className={`mp-scrim${on(open)}`}>
      <div className="mp-drawer">
        <div className="mp-drawer-head"><b>Menu</b><X size={16} /></div>
        <div className="mp-drawer-list">
          <div className={on(end, 'is-end').trim()}>
            <small>Create</small>
            {row('new', Sparkles, 'New project')}
            {row('templates', LayoutTemplate, 'Templates')}
            {history ? (
              <>
                <small>This project</small>
                {row('chat', MessageSquarePlus, 'New chat')}
                <small>History</small>
                {history.map(([n, label]) => <span key={n} className={`mp-row${on(n === version)}`} data-spot={`version-${n}`}><i>v{n}</i>{label}</span>)}
              </>
            ) : (
              <>
                <small>Import & Export</small>
                {row('import', FolderUp, 'Import a site')}
              </>
            )}
            <small>Projects</small>
            {row('projects', FolderOpen, 'All projects')}
            <small>Settings</small>
            {row('extensions', Plug, 'Extensions')}
            {row('settings', Settings, 'Settings')}
            <small>Help</small>
            {row('tour', Compass, 'Take the tour')}
          </div>
        </div>
      </div>
    </div>
  );
}

function StudiosScene() {
  const { beat, loop } = useBeats([1200, 1000, 1500, 1400, 1400, 1400, 1400, 900, 2600]);
  const studio = [NO_PICK, NO_PICK, 'app', 'website', 'game', 'agent', 'document', 'document', 'app'][beat];
  const next = ['app', 'app', 'app', 'website', 'game', 'agent', 'document', 'app', 'app'][beat];
  return (
    <Mock phone key={loop} point={beat < 1 ? null : `studio-${next}`} click={beat >= 2 && beat !== 7}>
      <Home studio={studio} />
    </Mock>
  );
}

function DescribeScene() {
  const { beat, loop } = useBeats([900, 700, 3400, 900, 500, 2400]);
  return (
    <Mock phone key={loop} point={beat < 1 ? null : beat < 3 ? 'composer' : 'send'} click={beat === 1 || beat === 4}>
      <Home ready={beat >= 3} sending={beat >= 5}>{beat >= 2 && <Typed text={IDEA} />}</Home>
    </Mock>
  );
}

// The build finishes in Chat; the card that says so opens Preview.
function BuildScene() {
  const { beat, loop } = useBeats([700, 2300, 1100, 1000, 400, 1500, 1000, 2800]);
  return (
    <Mock phone key={loop} point={[null, null, null, 'toast', 'toast', null, 'tip-20', 'tip-20'][beat]} click={beat === 4 || beat === 7}>
      <Project
        view={beat >= 5 ? 'preview' : 'chat'}
        toast={beat >= 2 && beat <= 4}
        chat={(
          <>
            <Mine>{IDEA}</Mine>
            {beat === 1 && <Working>Building your app…</Working>}
            {beat >= 2 && <Reply version={1}>Your <b>Tip Splitter</b> is ready. Pick a tip and each person’s share updates.</Reply>}
          </>
        )}
      >
        <TipApp tip={beat >= 7 ? 20 : 18} />
      </Project>
    </Mock>
  );
}

// In the order the words say it: a message changes the app, Ask doesn't, then
// Edit Mode (a key in Preview) rewrites the title on the page.
function RefineScene() {
  const { beat, loop } = useBeats([800, 1900, 600, 1300, 1600, 900, 1500, 800, 1500, 900, 1000, 900, 400, 1500, 900, 400, 2600]);
  const spot = ['chat-composer', 'chat-composer', 'chat-send', 'chat-send', 'mode', 'mode', 'mode', 'tab-preview', 'tab-preview', 'edit', 'edit', 'title', 'title', null, 'done', 'done', null][beat];
  return (
    <Mock phone key={loop} point={spot} click={[2, 5, 8, 10, 12, 15].includes(beat)} zoom={beat === 5 || beat === 6 ? 'mode' : beat === 9 || beat === 10 ? 'edit' : null} scale={1.3}>
      <Project
        view={beat >= 8 ? 'preview' : 'chat'}
        version={beat >= 16 ? 3 : beat >= 4 ? 2 : 1}
        ask={beat >= 5}
        editing={beat >= 10}
        selected={beat >= 12 && beat <= 15}
        composer={(beat === 1 || beat === 2) && <Typed text={CHANGE} />}
        chat={(
          <>
            <Reply version={1}>Your <b>Tip Splitter</b> is ready.</Reply>
            {beat >= 3 && <Mine>{CHANGE}</Mine>}
            {beat === 3 && <Working>Updating your app…</Working>}
            {beat >= 4 && <Reply version={2}>Done. The totals now sit on a dark card.</Reply>}
          </>
        )}
      >
        <TipApp
          look="dark"
          title={beat < 13 ? undefined : beat === 13 ? <Typed text={NEW_TITLE} speed={60} /> : NEW_TITLE}
          outline={beat === 11 ? 'hover' : beat >= 12 && beat <= 15 ? 'typing' : null}
        />
      </Project>
    </Mock>
  );
}

// Only in a narrow window on a computer: touch-only devices skip this step.
function DevicesScene() {
  const { beat, loop } = useBeats([1200, 900, 1000, 900, 1900, 800, 900, 900, 2600]);
  const device = beat < 3 ? 'phone' : beat < 7 ? 'tablet' : 'desktop';
  const open = (beat >= 1 && beat <= 3) || beat === 6 || beat === 7;
  return (
    <Mock phone key={loop} point={['tools', 'tools', 'device-tablet', 'device-tablet', null, 'tools', 'device-desktop', 'device-desktop', null][beat]} click={[1, 3, 5, 7].includes(beat)}>
      <Project view="preview" version={2} device={device} tools={open}><TipApp look="dark" /></Project>
    </Mock>
  );
}

const HISTORY = [[3, 'Try a warmer look'], [2, 'Make the total card dark'], [1, 'A tip calculator']];

// Preview tools step back and forward; the menu's History goes to any version.
function VersionsScene() {
  const { beat, loop } = useBeats([1200, 900, 800, 1600, 700, 1300, 900, 1300, 900, 700, 2600]);
  const version = beat >= 9 ? 1 : beat === 3 || beat === 4 ? 2 : 3;
  const tools = beat >= 1 && beat <= 5;
  const spot = ['tools', 'tools', 'undo', 'undo', 'redo', 'redo', 'menu-key', 'menu-key', 'version-1', 'version-1', null][beat];
  return (
    <Mock phone key={loop} point={spot} click={[1, 3, 5, 7, 9].includes(beat)} zoom={beat >= 2 && beat <= 5 ? 'tools-menu' : null} scale={1.2}>
      <Project view="preview" version={version} versions={3} tools={tools}><TipApp look={LOOKS[version]} /></Project>
      <Drawer open={beat === 7 || beat === 8 || beat === 9} history={HISTORY} version={version} />
    </Mock>
  );
}

// Publishing once signed in to Surge, as in TourScenes.
function ShareScene() {
  const { beat, loop } = useBeats([900, 900, 2100, 900, 1900, 1500, 900, 1500, 900, 700, 900, 2600], 7);
  const spot = ['publish', 'publish', 'confirm', 'confirm', 'confirm', null, 'copy', 'copy', 'close', 'close', 'download', 'download'][beat];
  return (
    <Mock phone key={loop} point={spot} click={[1, 4, 7, 9, 11].includes(beat)}>
      <Project view="preview" version={2} saved={beat >= 11}><TipApp look="dark" /></Project>
      <PublishWindow open={beat >= 2 && beat <= 8} stage={beat < 4 ? 'ready' : beat === 4 ? 'publishing' : 'live'} copied={beat >= 7} />
    </Mock>
  );
}

const EXTENSIONS = [
  ['Contact forms', 'Get messages by email', Mail], ['Payments', 'Take card payments', CreditCard], ['Analytics', 'See who visits', ChartNoAxesColumn],
];

// Settings on its Extensions tab: the list, then one extension's own page.
function ExtensionsWindow({ open, detail, enabled }) {
  return (
    <div className={`mk-scrim${on(open)}`}>
      <div className="mk-dialog mp-settings">
        <div className="mk-dialog-head"><b>Settings</b><span className="mk-grow" /><span data-spot="settings-close"><X size={15} /></span></div>
        <div className="mp-settings-tabs"><b><Sparkles size={13} />AI</b><b className="is-on"><Plug size={13} />Extensions</b><b><Settings size={13} />Tools</b></div>
        <div className="mk-dialog-body">
          {detail ? (
            <div key="detail" className="mp-extension">
              <small><ArrowLeft size={12} />Extensions</small>
              <p><span className="mk-badge"><Mail size={16} /></span><b>Contact forms</b></p>
              <p className="mp-enable"><span><b>Enable contact forms</b><small>Forms in what you build send their entries to your email.</small></span><i className={`mk-toggle${on(enabled)}`} data-spot="toggle" /></p>
            </div>
          ) : EXTENSIONS.map(([name, text, Icon], i) => (
            <div key={name} className="mk-extension" data-spot={`extension-${i}`}>
              <span className="mk-badge"><Icon size={16} /></span>
              <span><b>{name}</b><small>{text}</small></span>
            </div>
          ))}
        </div>
        <div className="mk-dialog-foot"><span className="mk-button is-primary">Done</span></div>
      </div>
    </div>
  );
}

function YoursScene() {
  const { beat, loop } = useBeats([1000, 1100, 900, 1600, 900, 1100, 900, 1700, 700, 1200, 1000, 2400]);
  const spot = ['menu-key', 'menu-key', 'row-extensions', 'row-extensions', 'extension-0', 'extension-0', 'toggle', 'toggle', 'settings-close', 'menu-key', null, 'row-tour'][beat];
  return (
    <Mock phone key={loop} point={spot} click={[1, 3, 5, 7, 8, 9].includes(beat)}>
      <Home />
      <Drawer open={beat === 1 || beat === 2 || beat >= 9} end={beat >= 10} lit={beat === 2 ? 'extensions' : beat === 11 ? 'tour' : null} />
      <ExtensionsWindow open={beat >= 3 && beat <= 7} detail={beat >= 5} enabled={beat >= 7} />
    </Mock>
  );
}

// Each creation is held up in the middle, then steps back to its place in the grid.
function ReadyScene() {
  const { beat, loop } = useBeats([400, 1000, 1000, 1000, 1100, 800, 2000, 6000]);
  return <Mock phone key={loop}><Finale shown={beat} big={beat >= 1 && beat <= 4 ? beat - 1 : null} ask={beat >= 6} help={beat >= 7} /></Mock>;
}

export default {
  studios: StudiosScene, describe: DescribeScene, build: BuildScene, refine: RefineScene,
  devices: DevicesScene, versions: VersionsScene, share: ShareScene, yours: YoursScene,
  ready: ReadyScene,
};
