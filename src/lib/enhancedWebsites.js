// Enhanced websites (Website Studio): new sites are designed after a wide
// variety of contemporary web design directions rather than one recurring
// template. Every site is built from the user's own request and content.
//
// Three layers:
// - ENHANCED_WEBSITE_DESIGN_PROMPT: the shared craft bar (art direction,
//   typography discipline, contrast, spacing, trustworthy imagery, clean
//   scripts) without locking every site into one hero, button or footer mold.
// - ENHANCED_STYLES: distinct modern visual directions (palette, typography,
//   surfaces, imagery, interactive feel). A new website gets one: the user's
//   pick, or the one the style router selects for the request ('auto').
// - ENHANCED_LAYOUTS: distinct page architectures (navigation, hero framing,
//   section cadence, footer structure) paired with the chosen style so
//   consecutive websites vary structurally as well as visually.
//
// Pure module (no app imports), so prompts.js, llm.js and the UI can share it.

export const ENHANCED_WEBSITE_DESIGN_PROMPT = `ENHANCED WEBSITE DESIGN (on for this website): design it to the standard of today's best contemporary web design, not a generic template. Everything above still applies (static content, mobile-first, photo rules, sections); these rules govern visual craft. Precedence: the user's explicit design wishes (colours, fonts, mood, layout) win over everything; next, the STYLE DIRECTION and LAYOUT ARCHITECTURE in the request win over this section wherever they differ; this section sets the shared craft bar. Where this section gives widths or spacing, they replace rule 4's examples (rule 4's mobile-first method still applies).
- ART DIRECTION FIRST: commit to the palette and mood of the STYLE DIRECTION before writing code. Define the site's semantic colour and font tokens in the Tailwind v4 @theme block (--color-* and --font-* variables in the <style type="text/tailwindcss"> right after the Tailwind CDN tag; on a site that already loads Tailwind v3, its tailwind.config script instead), and use those names throughout (name colours like ink, paper, muted, accent, panel; never a name Tailwind already uses for another utility such as base, xs, sm, lg, xl, full or none, which would break classes like text-base). Light accents (lime, yellow, pastel) are fills with dark ink text on them, never text on a light background. Never use default Tailwind blue/indigo/purple gradients, rainbow gradients, or competing accent colours.
- TYPOGRAPHY AS STRUCTURE: load 2 (at most 3) Google Fonts with one <link> that fit the STYLE DIRECTION (for example a characterful display face paired with a crisp body font, and an optional mono for technical labels). Give the hero headline real presence and clear hierarchy over section headings and body copy (text-base/md:text-lg in a readable muted ink, max-w-prose, relaxed leading). Let the STYLE DIRECTION decide type weight, casing, tracking and whether headlines use split tones, italic accents or solid ink.
- VARIED STRUCTURE & RHYTHM: follow the LAYOUT ARCHITECTURE and STYLE DIRECTION for the navigation bar, hero composition, button geometry, section patterns and footer. Do NOT fall back to the same default formula (rounded inset hero panel + floating glass cards + arrow-circle pill buttons + 4.9 avatar stack + dark rounded CTA + giant 18vw footer wordmark) unless the chosen STYLE DIRECTION or LAYOUT ARCHITECTURE specifically asks for it. Vary section compositions down the page — never repeat the same card grid three times in a row. Give sections generous breathing room (py-16 md:py-24 lg:py-32, gutters px-4 sm:px-6 lg:px-10 inside a purposeful max-width container).
- SURFACE & INTERACTION CRAFT: keep border radius, border weight, shadow style and button geometry consistent with the STYLE DIRECTION (sharp editorial frames, hairline architectural grids, soft rounded surfaces, or bold offset-shadow blocks — never mix them randomly). Add thoughtful hover and focus states on links, buttons and cards (subtle lift, colour shift, underline reveal, or 1.03 image zoom inside overflow-hidden frames). Keep text contrast high everywhere, especially over photographs (use a directional scrim or solid backing when text sits over imagery).
- MOTION (subtle, optional): a light entrance transition on scroll (IntersectionObserver with threshold 0.1, or the AOS/GSAP add-on when loaded) that never leaves content invisible if JavaScript fails and respects prefers-reduced-motion. No distracting loops or autoplaying noise.
- NO SIDEWAYS SCROLL: give <body> the class overflow-x-clip (it keeps sticky headers and sticky rails working, unlike overflow-hidden), and keep decorative overhangs (crosshairs, rotated stickers, glows, marquees) inside a parent with overflow-hidden; horizontal card or chip strips scroll inside their own overflow-x-auto wrapper.
- IMAGERY YOU CAN TRUST: photos show no other company's logo or product label (pick unbranded product, lifestyle and place photos). When no photo rule 7 allows fits (a product shot, a portfolio piece, a mascot, a diagram), craft it instead: an inline SVG illustration, a CSS/HTML product or UI mockup, a typographic poster tile, or a clean graphic composition. A crafted visual is better than a wrong photo.
- FACTS THE REQUEST DOESN'T GIVE: write specific, plausible example figures (prices, stats, dates, names) that agree with each other everywhere they appear, so the page looks finished; never invent a street address or phone number (rule 12), and repeat in structured data only what the page itself says.
- SCRIPTS: read form fields with form.elements['field-name'] (form.name is the form's own attribute), and keep every interactive script progressive (rule 5).
- AVOID THE GENERIC AI LOOK: no centered hero with a single purple/blue gradient blob and three identical icon cards; no emoji as icons (use crisp inline SVG icons, 1.5px stroke); no default unstyled Inter at default tracking; no "Lorem" or vague marketing clichés — write specific, grounded copy for this business.`;

// Distinct modern page architectures. Paired with a style direction so sites
// vary in navigation, hero composition, section cadence and footer structure.
export const ENHANCED_LAYOUTS = [
  {
    id: 'split-editorial',
    label: 'Asymmetric Split',
    directive: `Navigation: clean sticky top bar (brand left, concise links center or right, one clear CTA). Hero: asymmetric 55/45 split on desktop — strong left-aligned headline, concise subcopy and primary/secondary actions on one side, a tall framed photograph, visual stage or interactive card on the other (stacked cleanly on mobile). Page cadence: alternate asymmetrical two-column story blocks, a focused feature or service index, a prominent quote or proof band, and a crisp closing CTA strip. Footer: structured multi-column directory with brand summary left and grouped links right (no oversized background wordmark).`,
  },
  {
    id: 'inset-frame',
    label: 'Framed Hero Panel',
    directive: `Navigation: floating bar nestled inside the top of the hero frame. Hero: a large rounded inset panel (m-2 sm:m-3, rounded-[28px] lg:rounded-[36px], overflow-hidden, min-h-[84svh]) over a full-bleed photograph or rich atmospheric canvas with a legible scrim, headline bottom-left with CTAs beneath it and one small floating detail card bottom-right on md+. Page cadence: mix a two-column editorial intro, a varied bento or metric grid, a numbered process or highlight strip, and one contrasting dark/light closing CTA panel. Footer: link columns above a bold full-width brand wordmark inside an overflow-hidden wrapper.`,
  },
  {
    id: 'centered-stage',
    label: 'Centered Stage',
    directive: `Navigation: minimal slim top bar with centered links and a compact right CTA. Hero: centered typographic opener with generous breathing room, crisp headline, short subcopy and CTA row leading directly into a wide focal visual stage below (an HTML product/app window, curated gallery frame, or featured showcase). Page cadence: quiet trust/partner row, tabbed or segmented interactive showcase, a balanced 2- or 3-column breakdown, pricing or comparison cards if relevant, and a focused centered CTA band. Footer: compact single-band or tidy 4-column footer with newsletter or quick links.`,
  },
  {
    id: 'magazine-asymmetric',
    label: 'Editorial Magazine',
    directive: `Navigation: editorial masthead with centered or left brand wordmark, sparse uppercase links and a subtle bottom hairline rule. Hero: oversized display typography paired with staggered or overlapping portrait/landscape photography and small figure captions ("FIG. 01"). Page cadence: large lead-in statement paragraph, staggered multi-column gallery or showcase cards, an editorial pull-quote, hairline-separated list or menu rows, and an understated enquiry/booking band. Footer: refined minimal colophon with brand mark, essential links and a short sign-off.`,
  },
  {
    id: 'hairline-matrix',
    label: 'Architectural Grid',
    directive: `Navigation: hairline-bordered top bar divided into crisp structural cells. Hero: left-aligned statement with technical/eyebrow metadata on one side and a structured spec card, diagram or live-feeling preview panel on the other, framed by subtle 1px hairline rules rather than heavy drop shadows. Page cadence: border-sharing grid cells (no bulky card gaps), a stepped horizontal or vertical timeline, a clean data/spec table or metric strip, and a high-contrast accent CTA band. Footer: dense architectural multi-column grid with hairline dividers.`,
  },
  {
    id: 'sticky-rail',
    label: 'Sticky Side Rail',
    directive: `Navigation: on desktop (lg+), a clean sticky left rail (w-64/w-72, border-r hairline) holding the brand mark, section jump links, key status/hours or contact info and primary CTA; collapses to a standard sticky top bar with mobile menu below lg. Hero: bold full-width opening canvas inside the main column with immediate visual impact and concise headline. Page cadence: modular scrolling chapters inside the main column — alternating wide media panels, compact two-column cards, scannable lists and an interactive FAQ or detail drawer. Footer: compact closing bar integrated at the bottom of the main column.`,
  },
  {
    id: 'color-chapters',
    label: 'Color-Blocked Chapters',
    directive: `Navigation: clean edge-to-edge top bar matching the hero's surface colour. Hero: full-width colour-blocked opening band with bold typography, a strong focal visual (photo cutout, graphic composition or product shot) and playful or punchy metadata chips. Page cadence: distinct full-width horizontal chapters that alternate tonal surfaces (base, tinted surface, deep ink, and one accent chapter) with varied column layouts (2-col, 3-col, 4-col strip) so each scroll feels like a fresh chapter. Footer: high-contrast dark or ink closing block with clear navigation and contact links.`,
  },
  {
    id: 'showcase-strip',
    label: 'Showcase Strip',
    directive: `Navigation: streamlined single-row header with logo, 3-4 links and an accent CTA. Hero: compact, high-impact typographic header (headline left, short summary + CTA right on desktop) immediately anchored by a full-bleed horizontal scrolling showcase strip or staggered card deck right above the fold. Page cadence: interactive filter or tab switcher for offerings/work, a focused visual story section, concise customer proof or metrics, and a bold side-by-side closing CTA banner. Footer: clean horizontal bar + structured link groups.`,
  },
];

// Each style: id, label and blurb (UI), bestFor (the router), swatches
// [background, surface, text, accent] and preview type for the picker card,
// compatible layout ids, and the visual recipe handed to the build.
export const ENHANCED_STYLES = [
  {
    id: 'cinematic',
    label: 'Cinematic Warm',
    blurb: 'Warm, soft-focus photography, sunlit stone tones, frosted overlays and calm human storytelling.',
    bestFor: 'health, wellness, clinics, consumer lifestyle brands, hospitality, travel, human-centered products and apps',
    swatches: ['#F5F2EE', '#FFFFFF', '#1F1F1F', '#F26A3D'],
    previewFont: '"Inter Tight", "Helvetica Neue", Arial, sans-serif',
    previewWeight: 500,
    layouts: ['inset-frame', 'split-editorial', 'showcase-strip', 'color-chapters'],
    recipe: `Cinematic Warm. Palette: warm off-white page #F5F2EE, crisp white cards, charcoal ink #1F1F1F, warm muted #7A746D, one warm accent (ember #F26A3D, amber #E5A024 or terracotta #D96B43), plus a deep warm espresso #161210 for a contrasting chapter. Fonts: "Inter Tight" (display 500, body 400) or "Geist"; optional "JetBrains Mono" for subtle captions. Hero: lead with warm, shallow-focus, natural-light photography (golden light, human warmth, rich shadows) and legible scrims where text overlays imagery, paired with 1-2 restrained frosted glass details (backdrop-blur-md, border-white/20) where they add real info. Surfaces & details: soft generous corners (rounded-2xl to rounded-[32px]), pill buttons with subtle directional hover cues, airy spacing, warm tonal photography and calm storytelling sections suited to the subject.`
  },
  {
    id: 'swiss',
    label: 'Swiss Accent',
    blurb: 'Crisp neo-grotesk typography, strict grid discipline, ghost-grey contrast and one sharp acid accent.',
    bestFor: 'agencies, design studios, consultancies, architecture firms, communities, events, B2B services, portfolios',
    swatches: ['#F1F2EF', '#FFFFFF', '#111111', '#E4F56A'],
    previewFont: '"Inter Tight", "Helvetica Neue", Arial, sans-serif',
    previewWeight: 500,
    layouts: ['hairline-matrix', 'split-editorial', 'sticky-rail', 'showcase-strip'],
    recipe: `Swiss Accent. Palette: crisp cool-light paper #F1F2EF (or pure white), white surfaces, ink #111111, ghost grey #8F918C for secondary headline phrases or metadata, ONE acid spot accent (lime #E4F56A, signal orange #FF5A1F, or volt yellow #F5E14A), and deep matte black #0F0F0F for contrast bands. Fonts: "Inter Tight" 500 for display (tight tracking -0.04em) and 400 for body; "JetBrains Mono" for small indices and tags. Hero: bold typographic statement with disciplined 12-column alignment, crisp whitespace and purposeful imagery (optionally inline photo pills or a sharp framed visual). Surfaces & details: hairline 1px dividers (border-black/10), numbered index rows ((01), (02)...) that sharpen on hover, clean pill or crisp rectangular buttons filled with the acid accent and black ink text.`
  },
  {
    id: 'editorial',
    label: 'Quiet Luxury',
    blurb: 'Editorial serif headlines with italic accents, ivory paper tones, hairline rules and gallery-grade imagery.',
    bestFor: 'luxury, fashion, jewelry, beauty and spas, boutique hotels, real estate, architecture, fine dining, wineries, galleries, weddings',
    swatches: ['#EDECE6', '#FAF7F3', '#26221D', '#8A7E3A'],
    previewFont: '"Instrument Serif", "Times New Roman", Georgia, serif',
    previewWeight: 400,
    previewItalic: true,
    previewTracking: '-0.02em',
    layouts: ['magazine-asymmetric', 'split-editorial', 'sticky-rail', 'inset-frame'],
    recipe: `Quiet Luxury. Palette: ivory/bone paper #EDECE6 or #FAF7F3, deep espresso-black ink #26221D, warm stone grey #7A766E, one restrained heritage accent (olive-gold #8A7E3A, oxblood #6E1A1E or deep slate-teal #174B5A), and one dark band #231F1A for depth. Fonts: "Instrument Serif" or "Cormorant Garamond" / "Newsreader" 400 for display (weaving italic words for emphasis), paired with "Inter" 400 for body and wide-tracked uppercase micro-labels (tracking-[0.18em] text-[11px]). Hero: editorial full-bleed or tall portrait photography paired with light, poised serif display type (leading-[1.0], tracking-[-0.02em]). Surfaces & details: sharp or barely rounded photo corners (rounded-none to rounded-md), fine hairline rules, underlined text links with delicate arrows or slim ink pills, generous whitespace and zero visual clutter.`
  },
  {
    id: 'darkglow',
    label: 'Dark Glow',
    blurb: 'Obsidian canvas lit by one atmospheric radial glow, crisp light typography and translucent dark panels.',
    bestFor: 'AI platforms, developer tools, cybersecurity, fintech and crypto, audio/music tech, gaming studios, high-performance hardware',
    swatches: ['#07080C', '#16161A', '#F2F2F4', '#7A6CFF'],
    previewFont: '"Geist", "Inter Tight", Arial, sans-serif',
    previewWeight: 300,
    layouts: ['centered-stage', 'split-editorial', 'hairline-matrix', 'inset-frame'],
    recipe: `Dark Glow. Palette: near-black obsidian #07080C (or deep emerald-black #080D0B, or warm charcoal #0D0908), elevated dark surfaces #14151A with 1px border-white/[0.08], crisp off-white text #F2F2F4, muted #9495A0, and ONE atmospheric glow colour (violet #7A6CFF, emerald #2FD08A, ember #FF4D1F or ice cyan #67C6F0) used for a soft radial ambient light behind the hero and for primary highlights. Fonts: "Geist" or "Inter Tight" at light/regular weight 300-400 for display (tracking -0.04em), 400 for body, and "JetBrains Mono" for crisp labels. Hero: poised light-weight display headline with subtle accent highlight and a translucent dark showcase panel or dramatic photography emerging from the ambient glow. Surfaces & details: dark glass cards (bg-white/[0.03], border-white/10), hairline dividers, crisp data visuals or inline-SVG diagrams, subtle hover border brightening.`
  },
  {
    id: 'blueprint',
    label: 'Technical Blueprint',
    blurb: 'Architectural hairline grid, monospaced bracket labels, crisp diagrams/UI snippets and one electric accent.',
    bestFor: 'B2B SaaS, APIs and developer platforms, engineering, robotics, manufacturing, energy, logistics, data infrastructure, biotech',
    swatches: ['#F4F4F2', '#FFFFFF', '#121212', '#2B3FE0'],
    previewFont: '"JetBrains Mono", "IBM Plex Mono", monospace',
    previewWeight: 500,
    previewTracking: '-0.02em',
    layouts: ['hairline-matrix', 'sticky-rail', 'split-editorial', 'centered-stage'],
    recipe: `Technical Blueprint. Palette: crisp engineering paper #F4F4F2 with pure white cells, ink #121212, technical grey #666666 (or dark graphite #121212 with #1A1A1A cells and #2C2C2C lines), and ONE electric accent (cobalt #2B3FE0, safety orange #FF5A1F or signal green #1FA95B). Fonts: "Inter Tight" or "IBM Plex Sans" 400-500 for display and body, paired with "JetBrains Mono" or "IBM Plex Mono" uppercase text-[11px] tracking-[0.12em] for section indices ([ 01 — SYSTEM ]), specs, counters and button labels. Hero: sharp left-aligned technical headline paired with a crafted product snippet, code block, spec table or clean inline-SVG schematic. Surfaces & details: visible 1px hairline grid structure, small "+" corner marks inside overflow-hidden containers, crisp small-radius buttons (rounded-sm to rounded-md), zero heavy drop shadows, high-signal scannable information.`
  },
  {
    id: 'saas',
    label: 'Bright Product',
    blurb: 'Luminous light interface with soft tinted washes, crafted HTML product mockups and clear visual hierarchy.',
    bestFor: 'SaaS apps, productivity tools, fintech apps, HR and CRM platforms, edtech, marketplaces, mobile app landing pages',
    swatches: ['#F7F8FA', '#FFFFFF', '#0F1530', '#4B5BEA'],
    previewFont: '"Manrope", "Inter", Arial, sans-serif',
    previewWeight: 600,
    layouts: ['centered-stage', 'split-editorial', 'showcase-strip', 'color-chapters'],
    recipe: `Bright Product. Palette: airy light canvas #F7F8FA, crisp white cards, hairline borders #E2E6EE, deep ink #0F1530, slate muted #555E70, ONE vibrant product accent (electric indigo #4B5BEA, emerald #10B981, or azure #1773FF) paired with a very soft pastel tint wash in the hero, and one deep navy/ink section (#0E1A45 or #111827) for contrast. Fonts: "Manrope" or "Plus Jakarta Sans" 600-700 for display (tracking -0.03em), 400-500 for body. Hero: clear value proposition with two contrasting buttons and a crisp, realistic HTML/CSS product mockup (app UI, dashboard widget, interactive preview or inline-SVG chart) with clean soft elevation. Surfaces & details: clean rounded-xl to rounded-2xl cards, interactive tabs or pricing toggles when appropriate, structured integration chips and crisp line icons.`
  },
  {
    id: 'poster',
    label: 'Bold Poster',
    blurb: 'Poster-scale condensed uppercase type, punchy high-contrast colour pairing, kinetic photography and bold framing.',
    bestFor: 'sports, fitness clubs, running and outdoor gear, festivals, concerts, music labels, streetwear, launches and campaigns',
    swatches: ['#F52E05', '#111111', '#FFFFFF', '#E4F56A'],
    previewFont: '"Anton", "Impact", "Arial Narrow", sans-serif',
    previewWeight: 400,
    previewTracking: '0',
    layouts: ['color-chapters', 'showcase-strip', 'magazine-asymmetric', 'inset-frame'],
    recipe: `Bold Poster. Palette: a decisive two-colour impact system plus black and white (vermilion #F52E05 + ink #111111, acid lime #E4F56A + deep navy #13245A, magenta #E0287A + crisp white, or ink + signal orange #FF5A1F). Fonts: "Anton", "Bebas Neue" or condensed "Archivo" 800 in UPPERCASE at poster scale (leading-[0.86], tracking-[-0.01em]); "Inter" 500 for concise body copy; "JetBrains Mono" for dates, times and tags. Hero: dramatic action or editorial photography paired with oversized condensed typography, punchy metadata badges (e.g. season/date stamp) and a high-contrast CTA. Surfaces & details: bold horizontal dividers, optional CSS marquee ticker (with aria-hidden duplicate inside overflow-hidden), tight punchy copy, crisp schedule/lineup grids and strong typographic rhythm.`
  },
  {
    id: 'playful',
    label: 'Playful Color',
    blurb: 'Joyful saturated colour blocks, chunky friendly display type, tactile outlines and expressive visual energy.',
    bestFor: 'food and drink, cafes, bakeries, ice cream shops, kids and family, pets, games, consumer apps, fun DTC brands, creators',
    swatches: ['#5B6CF0', '#FFE8D6', '#141414', '#FFC83D'],
    previewFont: '"Bricolage Grotesque", "Trebuchet MS", Arial, sans-serif',
    previewWeight: 800,
    layouts: ['color-chapters', 'split-editorial', 'showcase-strip', 'centered-stage'],
    recipe: `Playful Color. Palette: joyful saturated hero colour (periwinkle #5B6CF0, coral-tomato #FF5A4E, meadow green #2EB866 or berry pink #F45B9A) paired with warm cream/pastel chapters (#FFF7ED, #FFE8D6), deep ink #141414, and one sunny pop accent (#FFC83D or mint #86EFAC). Fonts: "Bricolage Grotesque" 700-800 (or "Fredoka" / "Unbounded") for expressive display headings (tracking -0.03em), optionally one accented word in a hand-script ("Caveat") or tilted highlight pill; "DM Sans" for friendly body copy. Hero: cheerful colour-blocked composition with inviting product/lifestyle photography or crafted SVG visuals, playful price/tag chips and a tactile CTA. Surfaces & details: soft chunky rounded-[28px] cards, crisp 2px ink borders with playful offset shadows (shadow-[5px_5px_0_#141414]) where fitting, colourful section transitions and upbeat copy.`
  },
  {
    id: 'commerce',
    label: 'Studio Commerce',
    blurb: 'Single-hue studio backdrops, crisp product presentation, refined variant selectors and clean merchandising grids.',
    bestFor: 'online stores, ecommerce, skincare, cosmetics, fragrance, eyewear, watches, gadgets, furniture, homeware, apparel, footwear',
    swatches: ['#E9E6E2', '#F7F6F4', '#111111', '#D9A13B'],
    previewFont: '"Geist", "Inter Tight", Arial, sans-serif',
    previewWeight: 500,
    layouts: ['split-editorial', 'showcase-strip', 'inset-frame', 'magazine-asymmetric'],
    recipe: `Studio Commerce. Palette: a cohesive tonal backdrop matched to the goods (warm greige #E9E6E2, cool studio grey #EFF1F4, or muted sage #D6D8CE), clean light cards #F8F7F5, crisp ink #111111, muted #767676, solid ink buttons and one restrained product accent (amber #D9A13B, terracotta #C86D51 or brand hue) for badges and active states. Fonts: "Geist" or "Inter Tight" 500 for clean UI and headings, optionally paired with "Instrument Serif" for editorial brand accents. Hero: studio-lit product or lifestyle photography with immediate merchandising clarity — concise headline, variant/category pills and a clear shopping CTA. Surfaces & details: clean 2-to-4 column product grids with tall image frames, swatch dots, crisp name/price rows, material/spec callouts and structured reviews.`
  },
  {
    id: 'brutalist',
    label: 'Neo-Brutalist',
    blurb: 'Raw high-contrast paper and ink, sharp corners, bold 2px structural frames, hard shadows and electric spot colour.',
    bestFor: 'indie tech, creative agencies, developer communities, cultural institutions, zines, podcasts, music, events, unconventional startups',
    swatches: ['#F6F5F0', '#FFFFFF', '#0D0D0D', '#FF4D00'],
    previewFont: '"Space Grotesk", "Helvetica Neue", Arial, sans-serif',
    previewWeight: 700,
    previewTracking: '-0.03em',
    layouts: ['hairline-matrix', 'sticky-rail', 'color-chapters', 'split-editorial'],
    recipe: `Neo-Brutalist. Palette: raw off-white newsprint #F6F5F0 (or stark white #FFFFFF), pure black ink #0D0D0D, stark white or pale-tint blocks, and ONE punchy spot colour (electric vermilion #FF4D00, acid yellow #FFE600, or cobalt #0047FF). Fonts: "Space Grotesk" or "Syne" 700 for commanding display headlines, "IBM Plex Mono" or "Space Mono" for metadata, badges and buttons, and crisp sans for readable body copy. Hero: unapologetic typographic hierarchy with sharp-cornered (rounded-none or rounded-[2px]) 2px solid black bordered containers, bold graphic framing and an immediate focal visual or interactive element. Surfaces & details: 2px ink borders, hard offset shadows (shadow-[4px_4px_0_#0D0D0D]) that press down on hover (hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0_#0D0D0D]), sharp rectangular buttons, high-contrast black/accent section breaks and zero soft blurry gradients.`
  },
  {
    id: 'organic',
    label: 'Organic Modern',
    blurb: 'Earth-toned linen and sage palette, warm humanist serif + clean sans, arch photo masks and calm natural rhythm.',
    bestFor: 'organic food, coffee roasters, farm-to-table restaurants, wellness retreats, skincare, sustainability, ceramics, interiors, florists, yoga',
    swatches: ['#F4EFE6', '#FBF8F3', '#232B24', '#5A7258'],
    previewFont: '"Fraunces", Georgia, serif',
    previewWeight: 500,
    previewTracking: '-0.02em',
    layouts: ['magazine-asymmetric', 'split-editorial', 'color-chapters', 'showcase-strip'],
    recipe: `Organic Modern. Palette: warm linen #F4EFE6, soft cream surfaces #FBF8F3, deep forest-charcoal ink #232B24, warm olive-grey muted #6B6E63, and ONE natural earth accent (sage #5A7258, clay terracotta #B85D3B, or deep moss #2F4F3E) plus a rich earthy band (#263329) for contrast. Fonts: "Fraunces" (or "Playfair Display" / "Lora") 400-500 for warm humanist display headings, paired with "Plus Jakarta Sans" or "DM Sans" 400 for clean body copy. Hero: unhurried composition pairing tactile natural photography (optionally framed with subtle arch tops rounded-t-full or soft organic curves) with warm serif typography and grounded, honest copy. Surfaces & details: tactile warm-tinted cards with subtle 1px borders (border-black/[0.08]), soft organic radii, generous whitespace, calm natural storytelling and understated buttons.`
  },
  {
    id: 'noir',
    label: 'Noir Editorial',
    blurb: 'Charcoal gallery canvas, dramatic serif italics, fine hairline rules and warm brass highlights.',
    bestFor: 'fine dining, cocktail bars, luxury hospitality, architecture, photography portfolios, film and creative studios, watches, evening fashion',
    swatches: ['#11100E', '#1C1A16', '#F3EFE6', '#C8A96A'],
    previewFont: '"Cormorant Garamond", Georgia, serif',
    previewWeight: 500,
    previewItalic: true,
    previewTracking: '-0.02em',
    layouts: ['magazine-asymmetric', 'inset-frame', 'split-editorial', 'sticky-rail'],
    recipe: `Noir Editorial. Palette: rich charcoal-espresso canvas #11100E, lifted matte cards #1C1A16, warm ivory ink #F3EFE6, stone-grey muted #A39B8F, hairline borders border-[#F3EFE6]/12, and ONE restrained metallic accent (champagne brass #C8A96A, aged copper #C97D55, or muted burgundy #A44A52). Fonts: "Cormorant Garamond" or "Instrument Serif" 400-500 for tall display headlines (mixing roman and italic phrases), paired with "Inter" 400 for calm body copy and wide-tracked uppercase micro-labels (tracking-[0.2em] text-[11px]). Hero: moody low-key photography or dramatic tonal framing with generous dark negative space, poised serif typography and a quiet underlined link or crisp thin-bordered button. Surfaces & details: sharp editorial corners (rounded-none to rounded-sm), delicate horizontal rules, numbered gallery captions, unhurried vertical rhythm and zero neon glows or heavy drop shadows.`
  },
  {
    id: 'terminal',
    label: 'Terminal Mono',
    blurb: 'Carbon-dark matte workspace, crisp monospaced type, tight hairline grids and sharp phosphor green.',
    bestFor: 'CLIs, developer tools, open-source projects, Linux and systems software, APIs, DevOps, security tools, engineering portfolios, hardware specs',
    swatches: ['#0C0E0D', '#151A17', '#E6F0EA', '#3EE08F'],
    previewFont: '"JetBrains Mono", "IBM Plex Mono", monospace',
    previewWeight: 500,
    previewTracking: '-0.03em',
    layouts: ['hairline-matrix', 'sticky-rail', 'split-editorial', 'centered-stage'],
    recipe: `Terminal Mono. Palette: deep carbon #0C0E0D, flat matte panels #151A17 with 1px hairline borders #232B26, crisp phosphor-white text #E6F0EA, muted sage-slate #87968D, and ONE sharp terminal accent (signal green #3EE08F, amber CRT #F2B149, or ice mint #5EEAD4). Fonts: "JetBrains Mono" or "IBM Plex Mono" 400-600 for display headlines, indices (// 01), command snippets and tags, paired with "IBM Plex Sans" or "Inter" 400 for longer body prose so paragraphs stay effortless to read. Hero: direct, high-signal left-aligned headline with a realistic terminal/CLI preview, copyable command box, or structured spec panel inside a crisp 1px frame. Surfaces & details: flat zero-glow surfaces, sharp corners (rounded-sm to rounded-md), subtle status dots, tabular numbers, dense scannable rows and compact high-contrast buttons.`
  },
  {
    id: 'midnight',
    label: 'Midnight Navy',
    blurb: 'Deep sapphire-navy canvas, bold geometric type, layered slate panels and crisp electric cyan.',
    bestFor: 'modern SaaS, fintech, aerospace, EV and mobility, sports tech, audio gear, analytics platforms, media apps, night events',
    swatches: ['#0B132B', '#152242', '#F1F5FF', '#38BDF8'],
    previewFont: '"Plus Jakarta Sans", "Inter", Arial, sans-serif',
    previewWeight: 700,
    previewTracking: '-0.03em',
    layouts: ['centered-stage', 'split-editorial', 'showcase-strip', 'color-chapters'],
    recipe: `Midnight Navy. Palette: deep sapphire-navy canvas #0B132B, layered slate-navy surfaces #152242 with 1px borders border-sky-200/12, crisp cool-white ink #F1F5FF, steel muted #94A8C7, and ONE clear electric accent (sky cyan #38BDF8, bright teal #2DD4BF, or cobalt #60A5FA). Fonts: "Plus Jakarta Sans" or "Space Grotesk" 700 for confident, punchy geometric headlines (tracking -0.03em), paired with "Inter" 400-500 for clean body copy. Hero: bold high-contrast typographic opening paired with crisp product photography, an HTML dashboard/app preview or bold metric strip resting on layered navy panels. Surfaces & details: clean rounded-xl to rounded-2xl panels, tonal depth achieved through stepped navy surfaces rather than heavy shadows, sharp pill or rounded-lg buttons, crisp line icons and energetic horizontal rhythm.`
  },
];

const DEFAULT_STYLE_ID = 'cinematic';

export const findEnhancedStyle = (id) => ENHANCED_STYLES.find((style) => style.id === id) || null;
export const findEnhancedLayout = (id) => ENHANCED_LAYOUTS.find((layout) => layout.id === id) || null;

// Fisher-Yates shuffle returning a new array.
const shuffle = (items, random = Math.random) => {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1)) % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

const formatRouterStyles = (styles) =>
  styles.map((style) => `- ${style.id}: ${style.blurb} Best for: ${style.bestFor}.`).join('\n');

// Builds the system prompt for Auto style routing. Shuffles the style list to
// counter LLM position bias and passes recently used styles so consecutive
// websites explore a genuine variety of modern styles instead of repeating one.
export const buildEnhancedStyleRouterPrompt = ({ recentStyleIds = [], random = Math.random } = {}) => {
  const ordered = shuffle(ENHANCED_STYLES, random);
  const recent = (Array.isArray(recentStyleIds) ? recentStyleIds : [])
    .map((id) => findEnhancedStyle(id)?.id)
    .filter(Boolean);
  const recentNote = recent.length
    ? `\n\nRecently used styles (prefer a DIFFERENT fitting style from these so consecutive websites look genuinely distinct, unless the user explicitly asked for that exact aesthetic): ${recent.join(', ')}.`
    : '';

  return `You pick the visual style for a new website from a fixed list of modern web design directions. Read the user's request (and any follow-up answers) and choose the one style whose look best fits the business, audience and mood. If the request asks for a specific look (colours, "minimal", "dark", "playful", "luxury", "brutalist", "organic"...), pick the style closest to that look. When several styles fit well, favor a fresh, distinctive choice rather than defaulting to the same safe option.${recentNote}

Styles:
${formatRouterStyles(ordered)}

Reply with the style id only (one word from the list above, no punctuation or explanation).`;
};

// Static router prompt exported for callers/tests that inspect all style ids.
export const ENHANCED_STYLE_ROUTER_SYSTEM_PROMPT = `You pick the visual style for a new website from a fixed list of modern web design directions. Read the user's request (and any follow-up answers) and choose the one style whose look best fits the business, audience and mood. If the request asks for a specific look (colours, "minimal", "dark", "playful", "luxury", "brutalist", "organic"...), pick the style closest to that look. When several styles fit well, favor a fresh, distinctive choice rather than defaulting to the same safe option.

Styles:
${formatRouterStyles(ENHANCED_STYLES)}

Reply with the style id only (one word from the list above, no punctuation or explanation).`;

// The style named in the router's reply, or null.
export const parseEnhancedStyle = (reply) => {
  const text = String(reply || '').toLowerCase();
  const ids = ENHANCED_STYLES.map((style) => style.id);
  const match = text.match(new RegExp(`\\b(${ids.join('|')})\\b`));
  return match ? findEnhancedStyle(match[1]) : null;
};

// Picks a varied fallback style when Auto routing fails or returns no id,
// avoiding recently used styles so fallbacks don't collapse onto one look.
export const pickFallbackEnhancedStyle = ({ recentStyleIds = [], random = Math.random } = {}) => {
  const recentSet = new Set(Array.isArray(recentStyleIds) ? recentStyleIds : []);
  const fresh = ENHANCED_STYLES.filter((style) => !recentSet.has(style.id));
  const pool = fresh.length ? fresh : ENHANCED_STYLES;
  return pool[Math.floor(random() * pool.length) % pool.length] || findEnhancedStyle(DEFAULT_STYLE_ID);
};

// Picks a compatible page layout architecture for a style, avoiding recently
// used layouts so consecutive builds have distinct navigation, heroes & footers.
export const pickEnhancedLayout = (style, { recentLayoutIds = [], random = Math.random } = {}) => {
  const chosenStyle = style || findEnhancedStyle(DEFAULT_STYLE_ID);
  const compatible = (chosenStyle?.layouts || [])
    .map((id) => findEnhancedLayout(id))
    .filter(Boolean);
  const candidates = compatible.length ? compatible : ENHANCED_LAYOUTS;
  const recentSet = new Set(Array.isArray(recentLayoutIds) ? recentLayoutIds : []);
  const fresh = candidates.filter((layout) => !recentSet.has(layout.id));
  const pool = fresh.length ? fresh : candidates;
  return pool[Math.floor(random() * pool.length) % pool.length] || ENHANCED_LAYOUTS[0];
};

// The STYLE DIRECTION + LAYOUT ARCHITECTURE lines for a new website's build
// prompt. A missing style falls back to a default, and a missing layout picks
// a compatible architecture so every Enhanced site has both visual & structural direction.
export const buildEnhancedStyleDirective = (style, { layout = undefined, recentLayoutIds = [], random = Math.random } = {}) => {
  const chosen = style || findEnhancedStyle(DEFAULT_STYLE_ID);
  const chosenLayout = layout === null
    ? null
    : (typeof layout === 'string' ? findEnhancedLayout(layout) : layout) || pickEnhancedLayout(chosen, { recentLayoutIds, random });
  const layoutLine = chosenLayout
    ? `\nLAYOUT ARCHITECTURE (${chosenLayout.label}): ${chosenLayout.directive}`
    : '';
  return `STYLE DIRECTION (Enhanced website): ${chosen.recipe}${layoutLine}
Adapt this direction and layout to the request: keep its palette logic, typography, page architecture and signature details, while writing content, sections and imagery tailored to this specific business. Anything the user asked for explicitly overrides it.`;
};

// The sentence the chat shows about the style used.
export const describeEnhancedStyle = (style, { picked = false } = {}) => {
  const chosen = style || findEnhancedStyle(DEFAULT_STYLE_ID);
  return picked
    ? `Enhanced website: using the ${chosen.label} style you picked.`
    : `Enhanced website: the ${chosen.label} style fits this best.`;
};
