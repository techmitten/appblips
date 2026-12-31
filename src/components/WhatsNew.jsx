import { ArrowLeft, ArrowUpRight, Bot, Cloud, Eye, FileText, FolderUp, Gauge, GripHorizontal, KeyRound, Layers, LayoutTemplate, Megaphone, MousePointerClick, Palette, PanelLeft, Paperclip, ShieldAlert, ShieldCheck, Smartphone, Sparkles, Users, Video, Wand2 } from 'lucide-react';
import '../styles/app/whats-new.css';
import { DISCORD_URL, DOCS_URL, GITHUB_URL } from '../lib/constants';

// Keep announcements here so new entries can be added without changing the layout.
// A card has one link (href + label) or several (links: [{ href, label }]).
const UPDATES = [
  {
    id: 'document-styler',
    category: 'Document studio',
    Icon: Palette,
    title: 'Give a document a new look with the Styler.',
    description: 'The AI designs three new looks for your whole document, from columns and side panels to cover pages and backgrounds. Look through every page in each of them, compare with the original, and apply the one you like. Your words stay the same.',
    highlights: [
      'See every page before you choose',
      'Nothing changes until you click Apply, and one undo brings the old look back',
      'Four new fonts: Lato, Poppins, PT Serif and Playfair Display',
    ],
    href: `${DOCS_URL}documents/styler`,
    label: 'Read the Styler guide',
  },
  {
    id: 'document-studio',
    category: 'Document studio',
    Icon: FileText,
    title: 'Edit PDFs in the new Document studio.',
    description: 'Open a PDF to change its text, fill in and create form fields, sign, redact for good, and move, merge or split pages. The AI can suggest changes that you accept one by one, or write a new document from a description. Export to PDF, Word or pictures.',
    highlights: [
      'Edit existing text, add your own, sign and redact',
      'AI changes wait for your approval',
      'Export to PDF (with a password if you like), Word, PNG or JPEG',
    ],
    href: `${DOCS_URL}features/documents`,
    label: 'Read the Document studio guide',
  },
  {
    id: 'android-publishing-removed',
    category: 'Notice',
    Icon: ShieldAlert,
    title: 'Publishing apps to Android has been removed for now.',
    description: 'We decided to remove the App Publisher (Beta) feature for Android until further notice because of security-related issues. We’re working on a better solution and will share news here when it’s ready.',
    highlights: [
      'Android publishing is unavailable until further notice',
      'A better solution is in the works',
      'Publishing your projects to the web still works as usual',
    ],
  },
  {
    id: 'app-store-removed',
    category: 'Notice',
    Icon: Megaphone,
    title: 'The App Store has been removed.',
    description: 'Browsing, voting on and submitting apps in the App Store is no longer available. Your own projects aren’t affected, and you can still publish them to the web and share the link.',
    highlights: [
      'App Store browsing, votes & submissions are gone',
      'Your saved projects aren’t affected',
      'Publishing to the web still works as usual',
    ],
  },
  {
    id: 'tailwind-v4',
    category: 'Website & app building',
    Icon: Layers,
    title: 'New projects now use Tailwind CSS v4.',
    description: 'New projects are built with Tailwind CSS v4, and the visual editor’s color pickers and preview screenshots support it too. Projects made earlier with v3 keep working as before.',
    highlights: [
      'Tailwind v4 for new projects',
      'Existing v3 projects keep working',
      'Works with the visual editor & exports',
    ],
  },
  {
    id: 'plist-security-update',
    category: 'Security',
    Icon: ShieldCheck,
    title: 'Security update for desktop & mobile build tools.',
    description: 'We patched a high-severity vulnerability (GHSA-rwwr-mcmf-whxp) in the plist parser used by our Capacitor and Electron packaging tools, and bumped related build dependencies. Your projects and data aren’t affected—this hardens our build pipeline and brings npm audit back to zero vulnerabilities.',
    highlights: [
      'Fixes GHSA-rwwr-mcmf-whxp in plist via plist 5.2.2',
      'Adds prototype-pollution & resource-exhaustion hardening',
      '0 known vulnerabilities in npm audit',
    ],
    href: `${GITHUB_URL}/releases`,
    label: 'Explore release notes',
  },
  {
    id: 'enhanced-websites',
    category: 'Website studio',
    Icon: Palette,
    title: 'Enhanced websites with 14 art-directed styles & 8 layouts.',
    description: 'Turn on Enhanced in the Website studio prompt box (or Settings → AI) to give new websites a stronger visual direction. Leave it on Auto or choose from 14 styles, now including Noir Editorial, Terminal Mono and Midnight Navy, paired with 8 page layouts. Anything you specify in your prompt always wins.',
    highlights: [
      'Off by default; toggle right in the prompt box',
      'Auto or 14 visual styles across 8 layouts',
      'Your prompt’s colors, fonts & layout always take priority',
    ],
    href: `${DOCS_URL}features/building-apps#enhanced-websites`,
    label: 'See Enhanced websites guide',
  },
  {
    id: 'starter-templates',
    category: 'Templates',
    Icon: LayoutTemplate,
    title: 'Start faster with ready-made templates.',
    description: 'Browse and preview starter templates—including the new Phantom PC Repair—and filter by Websites, Apps or Games before jumping straight into editing with AI. More templates are on the way.',
    highlights: [
      'New: Phantom PC Repair, with pricing, FAQ & online booking',
      'Filter by Websites, Apps or Games',
      'Preview on desktop or mobile before using',
      'More templates coming soon',
    ],
  },
  {
    id: 'live-code-peek-reasoning',
    category: 'Live preview',
    Icon: Eye,
    title: 'Better live code preview with thinking states.',
    description: 'Click Show code while a project builds to see what’s happening even before code starts streaming—with a Waiting for code… state and live thinking text/summaries whenever the AI is reasoning.',
    highlights: [
      'Shows streamed thinking & reasoning summaries',
      'Clear Waiting for code… state before output begins',
      'Toggleable via Settings → Workspace → Live code preview',
    ],
    href: `${DOCS_URL}features/live-preview`,
    label: 'Read live preview docs',
  },
  {
    id: 'draggable-edit-toolbar',
    category: 'Visual editor',
    Icon: GripHorizontal,
    title: 'Draggable Edit Mode toolbar.',
    description: 'If the floating Edit Mode bar covers part of your page, drag the grip on its top edge to move it anywhere inside the preview. Double-click the grip (or press Home) to snap it back, or nudge it with the arrow keys (hold Shift for bigger steps).',
    highlights: [
      'Drag anywhere inside the preview',
      'Keyboard arrow-key nudging & Home to reset',
      'Position stays put across selections and edits',
    ],
    href: `${DOCS_URL}features/editing-apps`,
    label: 'Read editing docs',
  },
  {
    id: 'agent-attachments',
    category: 'Agent studio',
    Icon: Paperclip,
    title: 'Image attachments & multi-file uploads in Agent chat.',
    description: 'Attach or paste up to 10 files at once from the home composer or in chat—including images the Agent can see, plus PDFs, Word files, spreadsheets, data and code. Each file can be up to 10 MB (4 MB for text and code).',
    highlights: ['Up to 10 files per message', 'Images the Agent can see', 'Up to 10 MB per file (4 MB text/code)'],
    href: `${DOCS_URL}features/agent`,
    label: 'Explore Agent mode',
  },
  {
    id: 'agent-background',
    category: 'Agent studio',
    Icon: Cloud,
    title: 'Live Agent tasks keep running in the background.',
    description: 'Agent tasks now continue in the cloud by default even if you close the tab or turn off your computer—reopen the chat from Saved projects to check progress and download results. Prefer tasks to stop when you leave? Toggle Run Live Agent in background in Settings → AI.',
    highlights: ['Runs continue if you close the tab', 'Resume from Saved projects', 'Toggleable in Settings → AI'],
    href: `${DOCS_URL}features/agent`,
    label: 'Read Agent docs',
  },
  {
    id: 'youtube-embeds',
    category: 'Visual editor',
    Icon: Video,
    title: 'Embed, resize & swap YouTube videos in Edit Mode.',
    description: 'Right-click (or press and hold on touchscreens) anywhere on your page and choose Add Video to embed a YouTube video, Short, live stream or playlist—with start times preserved. Right-click an embed to resize it or use Change video to swap the link while keeping player settings.',
    highlights: ['Videos, Shorts, live streams & playlists', 'Small, Medium, Large & Full width sizes', 'Swap in place with Change video'],
    href: `${DOCS_URL}features/editing-apps`,
    label: 'Read editing docs',
  },
  {
    id: 'touch-edit-mode',
    category: 'Visual editor',
    Icon: Smartphone,
    title: 'Touchscreen Edit Mode & multi-select on phones and tablets.',
    description: 'Edit Mode now works smoothly with touch: tap Select more (or press and hold → Select) to pick multiple elements for bulk edits or deletion, drag the move handle above an element to reposition it, and press and hold to open the context menu.',
    highlights: ['Select more multi-select mode', 'Drag handle to move elements', 'Press-and-hold context menu'],
    href: `${DOCS_URL}features/editing-apps#edit-on-a-phone-or-tablet`,
    label: 'See touch editing guide',
  },
  {
    id: 'agent-studio',
    category: 'Agent studio',
    Icon: Bot,
    title: 'Agent mode: an assistant with its own Linux computer.',
    description: 'Switch to the Agent studio to run code, install packages, analyse data and create files in a private Linux sandbox on your own Pollinations account. Attach up to 10 files at once, preview web outputs live with automatic linting, and download results individually or as a .zip.',
    highlights: ['Private Linux sandbox', 'Multi-file uploads & .zip downloads', 'Live preview & automatic linting'],
    href: `${DOCS_URL}features/agent`,
    label: 'Explore Agent mode',
  },
  {
    id: 'smart-studio',
    category: 'Projects',
    Icon: Wand2,
    title: 'Automatic project naming.',
    description: 'New projects get a fitting name from your first prompt. You can also enable clarifying questions and smart engine options in Settings.',
    highlights: ['AI-generated project titles', 'Clarifying questions & smart add-ons'],
    href: `${DOCS_URL}features/building-apps`,
    label: 'Read building docs',
  },
  {
    id: 'platform-and-rail',
    category: 'Platforms & UI',
    Icon: Layers,
    title: 'Launch splash screen, cleaner menus & mobile polish.',
    description: 'The sidebar now groups Import & Export and Help into tidy menus for faster navigation. A new launch splash screen greets you on startup (with a toggle in Settings → Appearance), alongside mobile UI polish.',
    highlights: ['Regrouped Import & Export and Help menus', 'Toggleable launch splash screen', 'Mobile UI polish'],
  },
  {
    id: 'click-to-edit',
    category: 'Visual editor',
    Icon: MousePointerClick,
    title: 'Upgraded click-to-edit visual canvas.',
    description: 'Select elements directly in the live preview to resize images, move text and images, and fine-tune formatting with the expanded element and text toolbars—no extra AI prompt needed.',
    highlights: ['Resize & move images or text', 'Container-aware image resizing', 'Expanded formatting toolbars'],
  },
  {
    id: 'unified-workspace',
    category: 'Workspace',
    Icon: PanelLeft,
    title: 'A unified hero & build workspace.',
    description: 'The start screen and build canvas now flow together in one continuous workspace, with a collapsible sidebar for quick access to new projects, recents and settings.',
    highlights: ['Seamless transition into building', 'Collapsible sidebar', 'Cleaner mobile slide-out menu'],
  },
  {
    id: 'token-usage',
    category: 'Transparency',
    Icon: Gauge,
    title: 'Live token counter & usage breakdown.',
    description: 'Keep an eye on estimated chat tokens right in the Build pane header—on desktop and phones alike. Click the counter to open a full usage breakdown, with real counts preserved even if you stop a request mid-stream.',
    highlights: ['Header counter on desktop & mobile', 'Detailed usage breakdown panel', 'Real counts kept on stopped runs'],
  },
  {
    id: 'browser-direct-keys',
    category: 'Privacy & BYOK',
    Icon: KeyRound,
    title: 'Own API keys go straight to the provider.',
    description: 'When using your own API key in the browser version, chat requests now travel directly from your browser to the AI provider instead of passing through the AppBlips server.',
    highlights: ['Direct browser-to-provider requests', 'No AppBlips proxy for your own keys'],
    href: `${DOCS_URL}ai-providers`,
    label: 'Explore AI providers',
  },
  {
    id: 'create',
    category: 'Product highlights',
    Icon: Sparkles,
    title: 'One idea. Three ways to build.',
    description: 'Start with a mobile & web app, a responsive website or a browser game. Pick your studio, describe your idea and bring it to life with a live preview.',
    highlights: ['A studio for every idea', 'Live previews as you build', 'Your code, yours to keep'],
    href: `${GITHUB_URL}/releases`,
    label: 'Explore release notes',
  },
  {
    id: 'import',
    category: 'Workflow',
    Icon: FolderUp,
    title: 'Your next project can start with what you already have.',
    description: 'Import an AppBlips HTML page or a multi-file ZIP, then keep editing with AI. Export your work or publish it when you’re ready to share.',
    href: DOCS_URL,
    label: 'Read the docs',
  },
  {
    id: 'community',
    category: 'Community',
    Icon: Users,
    title: 'Made something? Let’s see it.',
    description: 'Explore community-built websites and games in AppBlips. Join us on Discord to share your creations, swap ideas and help shape what comes next.',
    href: DISCORD_URL,
    label: 'Join the conversation',
  },
];

export default function WhatsNew({ onBack }) {
  return (
    <main id="whats-new" className="whats-new mx-auto w-full max-w-4xl flex-1 px-4 sm:px-6 md:px-10" aria-labelledby="whats-new-title">
      <button type="button" onClick={onBack} className="studio-nav-link studio-focus whats-new-back">
        <ArrowLeft size={16} aria-hidden="true" /> Back
      </button>
      <header className="whats-new-header">
        <span className="studio-eyebrow"><span className="studio-eyebrow-dot" aria-hidden="true" /> The AppBlips bulletin</span>
        <h1 id="whats-new-title" className="studio-text-strong">What’s <span>new.</span></h1>
        <p className="studio-text-muted">Fresh updates, announcements and ideas for your next build.</p>
      </header>
      <div className="whats-new-feed">
        {UPDATES.map(({ id, category, Icon, title, description, highlights, href, label, links = href ? [{ href, label }] : [] }, index) => (
          <article key={id} className="whats-new-card" aria-labelledby={`update-${id}`}>
            <div className="whats-new-meta studio-text-soft">
              <span className="whats-new-category"><Icon size={15} aria-hidden="true" />{category}</span>
              {index === 0 && <span className="whats-new-featured"><Megaphone size={13} aria-hidden="true" /> In the spotlight</span>}
            </div>
            <h2 id={`update-${id}`} className="studio-text-strong">{title}</h2>
            <p className="studio-text-muted">{description}</p>
            {highlights && <ul className="whats-new-highlights studio-text-muted">{highlights.map((highlight) => <li key={highlight}>{highlight}</li>)}</ul>}
            {links.length > 0 && (
              <div className="whats-new-links">
                {links.map((link) => (
                  <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" className="studio-nav-link studio-focus whats-new-link">
                    {link.label}<ArrowUpRight size={16} aria-hidden="true" />
                  </a>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
      <p className="whats-new-end studio-text-soft">Built with your ideas. Keep them coming.</p>
    </main>
  );
}
