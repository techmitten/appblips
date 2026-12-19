// Enhanced websites (Website Studio): new sites are designed after the most
// popular modern web designs. The rules here were distilled from a visual
// study of about ninety of the most popular "Web Design" shots on Dribbble
// (popular this week, month and year, December 2026), with illustration,
// animation, app and dashboard work left out. They describe common, widely
// shared techniques only: no design, brand, text or image from any shot is
// copied, and every site is built from the user's own request and content.
//
// Two layers:
// - ENHANCED_WEBSITE_DESIGN_PROMPT: the craft baseline nearly every top site
//   shares, added to the website system prompt (new sites, new pages, edits).
// - ENHANCED_STYLES: style directions (clusters of similar sites). A new
//   website gets one: the user's pick, or the one the style router finds fits
//   the request (ENHANCED_STYLE_ROUTER_SYSTEM_PROMPT).
//
// Pure module (no app imports), so prompts.js, llm.js and the UI can share it.

export const ENHANCED_WEBSITE_DESIGN_PROMPT = `ENHANCED WEBSITE DESIGN (on for this website): design it to the standard of today's most popular, award-level web designs, not a generic template. Everything above still applies (static content, mobile-first, photo rules, sections); these rules decide how it looks. Precedence: the user's explicit design wishes (colours, fonts, mood, layout) win over everything; next, a STYLE DIRECTION in the request wins over this section wherever they differ (hero composition, button shape, type weight and scale, number of colours, shadows, footer); this section fills in whatever the direction leaves open. Where this section gives widths or spacing, they replace rule 4's examples (rule 4's mobile-first method still applies).
- ART DIRECTION FIRST: commit to one clear look before writing code: a neutral base (white, off-white, bone, light grey, or near-black), ONE saturated accent colour used sparingly (primary CTA, one key word, small dots, the active state), and at most one supporting tone (a STYLE DIRECTION may ask for colour-blocked sections instead). Light accents (lime, yellow, pastel) are fills with ink text on them, never text on a light background. Put the palette and fonts in a tailwind.config script (theme.extend.colors / fontFamily) right after the Tailwind CDN tag, and use those names throughout (name colours like ink, paper, muted, accent, panel; never a name Tailwind already uses for another utility such as base, xs, sm, lg, xl, full or none, which would break classes like text-base). Never use default Tailwind blue/indigo/purple gradients, rainbow gradients, or several competing accent colours.
- TYPOGRAPHY IS THE DESIGN: load 2 (at most 3) Google Fonts with one <link>: a display face and a body face, plus an optional mono for micro-labels. Hero headline is huge and tight: text-5xl sm:text-6xl lg:text-8xl (or larger for poster styles), leading-[0.95], tracking-[-0.04em]; neo-grotesk display faces sit at weight 400-500, not bold 700, unless the STYLE DIRECTION names another weight. Section headings text-3xl md:text-5xl with tight tracking. Body copy text-base/md:text-lg in a muted colour (about 60% ink), max-w-xl, relaxed leading.
- TWO-TONE HEADLINES: on the hero and most section headings, split the statement: the first part in full ink, the end (second line, or the last phrase) in muted grey (or the accent, or an italic serif word in a sans headline). Example markup: <h2>Built for teams that ship. <span class="text-neutral-400">Not for meetings.</span></h2>. Keep it readable: real words, one idea. Over a photo, keep the muted part at text-white/70 or brighter and darken the photo behind the text (a bottom or left gradient from black/70), so both parts pass contrast.
- EYEBROWS AND MICRO-LABELS: above each section heading put a tiny label: uppercase text-[11px] tracking-[0.14em], in a mono or the body font, as a small outlined pill, a bracketed tag like [ 01 / Services ], or a dot plus text. Number repeated items (01, 02, 03) and use counters like (03 / 06) on lists and steps.
- HERO: one strong focal image or composition, never a collage of equal boxes. Preferred: the hero sits in a large rounded inset panel (m-2 sm:m-3, rounded-[28px] lg:rounded-[40px], overflow-hidden) filling most of the first screen (min-h-[88svh]) over a full-bleed photo with a soft dark or light gradient for legibility; the nav floats inside the panel at the top; the headline sits bottom-left with the CTA row under it, and a small floating card (a stat, a testimonial, a mini product or booking card, a rating) sits bottom-right on md+. A STYLE DIRECTION below may replace this composition.
- FLOATING GLASS CARDS: layer 1-3 small cards over hero and feature imagery: rounded-2xl, bg-white/70 (light) or bg-white/10 (dark) with backdrop-blur-xl, a 1px border-white/20 ring, a little real content (a metric with a caption, an avatar and a quote, a mini chart drawn in inline SVG, a status chip). They make the page feel like a real product.
- BUTTONS: fully rounded pills (rounded-full, h-12, px-6) in ink or the accent, with a secondary outlined or glass pill. The primary CTA carries a small arrow in its own circle (an inline-flex span, h-8 w-8 rounded-full, contrasting fill, with an arrow-up-right SVG) that nudges on hover (group-hover:translate-x-0.5 group-hover:-translate-y-0.5). Standalone circular arrow buttons (h-12 w-12) for carousels and "view" links.
- SOCIAL PROOF IN THE HERO: an avatar stack (4 overlapping h-9 w-9 rounded-full ring-2 circles; photos only from ids you are sure of, otherwise initials on soft gradient circles) next to a rating row (five small star SVGs, "4.9" and a short caption such as "from 2,300 members").
- SECTION PATTERNS (choose the ones that fit; vary them, never repeat one layout three times in a row): a quiet logo strip in muted grey (brand-style wordmarks set in type, never real company logos); a bento grid (grid-cols-1 md:grid-cols-6 with cards spanning 2, 3 or 4 columns and 1 or 2 rows, mixing a photo tile, a big-number tile, an accent-coloured tile and a UI snippet tile); a big stat row (3-4 huge numerals text-5xl md:text-7xl with a small superscript unit or +, a short grey caption, separated by hairline dividers); numbered rows or an accordion with hairline separators where the active row is full ink and the rest fade; a testimonial set large like a quote with a person and role; pricing as 2-3 rounded cards with one inverted (dark) card highlighted; FAQ accordion; a big closing CTA in a dark rounded panel (rounded-[32px]) that contrasts with the light page (or the reverse on dark sites).
- CONTRAST CHAPTERS: alternate the page rhythm: on a light page, set one or two sections (often stats/features and the closing CTA) on a dark rounded panel; on a dark page, one light or accent section. Sections breathe: py-16 md:py-28 lg:py-32, gutters px-4 sm:px-6 lg:px-10 inside max-w-[1360px] mx-auto.
- DETAILS THAT READ PREMIUM: hairlines instead of heavy borders (border-black/10 or border-white/10); soft large shadows only on floating cards (shadow-[0_20px_60px_-20px_rgba(0,0,0,0.25)]); consistent radius system (pills, 16px cards, 28-40px panels); optional texture where it fits the style: a subtle film-grain overlay (an inline SVG feTurbulence noise as a fixed pointer-events-none layer at opacity 0.04-0.08) or a faint grid/dot background; photo cards with a small caption chip; hover states on every interactive element (cards lift slightly, images scale 1.03 inside overflow-hidden frames).
- FOOTER SIGN-OFF: end with a strong footer: link columns in small type plus a giant brand wordmark across the full width (text-[18vw] 2xl:text-[260px] leading-[0.8] tracking-[-0.06em], muted or outlined, inside an overflow-hidden wrapper so it never widens the page).
- MOTION (subtle, optional): a short fade-and-rise on section content as it enters (IntersectionObserver with threshold 0.1 adding a class, or the AOS/GSAP add-on when it is loaded), never hiding content if JavaScript fails, and skipped for prefers-reduced-motion. No autoplaying noise.
- NO SIDEWAYS SCROLL: give <body> the class overflow-x-clip (it keeps sticky headers working, unlike overflow-hidden), and keep everything that sits past a box's edge (corner + marks, rotated stickers, glows, marquees) inside a parent with overflow-hidden; horizontal chip or card rows scroll inside their own overflow-x-auto wrapper.
- IMAGERY YOU CAN TRUST: photos show no other company's logo or product label (pick unbranded product, lifestyle and place photos). When no photo id you are sure of fits (a product shot, a portfolio piece, a mascot, a diagram), draw it instead: an inline SVG illustration, a CSS-built product or device mockup, an abstract brand mark on a coloured card, or a gradient composition. A drawn visual is better than a wrong photo.
- FACTS THE REQUEST DOESN'T GIVE: write specific, plausible example figures (prices, stats, ratings, client names, dates) that agree with each other everywhere they appear, so the page looks finished; never invent a street address or phone number (rule 12), and repeat in structured data only what the page itself says.
- SCRIPTS: read form fields with form.elements['field-name'] (form.name is the form's own attribute), and keep every interactive script progressive (rule 5).
- AVOID THE GENERIC AI LOOK: no centered hero with a single gradient blob and three identical icon cards; no emoji as icons (use inline SVG line icons, 1.5px stroke); no bold default Inter at default tracking; no stock "Lorem" or vague filler copy: write specific, confident copy for this business; no clip-art; no more than one accent colour.`;

// Each style: id, label and blurb (UI), bestFor (the router), swatches
// [background, surface, text, accent] and preview type for the picker card,
// and the recipe handed to the build.
export const ENHANCED_STYLES = [
  {
    id: 'cinematic',
    label: 'Cinematic Warm',
    blurb: 'Warm, soft-focus photo hero in a rounded frame, floating glass cards, airy off-white sections.',
    bestFor: 'health, wellness, clinics, consumer products and apps, lifestyle brands, AI products for people, startups that sell to consumers',
    swatches: ['#F5F2EE', '#FFFFFF', '#1F1F1F', '#F26A3D'],
    previewFont: '"Inter Tight", "Helvetica Neue", Arial, sans-serif',
    previewWeight: 500,
    recipe: `Cinematic Warm. Palette: warm off-white page #F5F2EE, white cards, ink #1F1F1F, muted #8F8A84, one warm accent (ember orange #F26A3D, amber #F7B53B or peach #F7B9A0, pick what suits the subject), a dark warm panel #161210 for contrast chapters. Fonts: "Inter Tight" (display 500, body 400) or "Geist"; optional "JetBrains Mono" for micro-labels. Hero: the rounded inset panel over a warm, shallow-focus, film-graded photo of people or the product (golden light, rich shadows), dark gradient from the bottom, headline bottom-left in white with the second line at 60% white, a glass pill nav inside the panel (logo left, links centered, white pill CTA right), and a frosted floating card bottom-right (a mini chat or booking widget, or a metric with a tiny chart). Below: an editorial intro statement with a two-tone heading set right-aligned beside a portrait photo card with a glass label; a bento of stat tiles (one tile filled with a warm orange-to-peach gradient); a numbered 3-step "how it works" timeline with cards (one card inverted dark); testimonials with photos; FAQ as a two-column list (heading left, hairline accordion right); a dark closing CTA panel with a warm glow and a giant faded wordmark. Pill buttons with arrow circles throughout.`
  },
  {
    id: 'swiss',
    label: 'Swiss Accent',
    blurb: 'Crisp light grotesk layout, grey fade-out headlines, one bright acid accent, giant footer wordmark.',
    bestFor: 'agencies, studios, consultancies, communities and clubs, local services, events, B2B services, personal brands',
    swatches: ['#F1F2EF', '#FFFFFF', '#111111', '#E4F56A'],
    previewFont: '"Inter Tight", "Helvetica Neue", Arial, sans-serif',
    previewWeight: 500,
    recipe: `Swiss Accent. Palette: light grey-white page #F1F2EF (or pure white), white cards, ink #111111, ghost grey #A9AAA6 for headline continuations, ONE acid accent: lime #E4F56A (or signal orange #FF5A1F, or volt yellow #F5E14A, chosen to fit the subject), black panels #0F0F0F. Fonts: "Inter Tight" 500 for everything, tracking -0.04em on display; "JetBrains Mono" for eyebrows and counters. Layout is a strict 12-column grid with generous whitespace and hairline rules. Hero: a huge left-aligned multi-line statement where the last words fade to ghost grey, with one or two small rounded photo "pills" set inline between words (an <img> h-[0.8em] w-[1.6em] rounded-full object-cover inline-block align-middle); below it a wide rounded photo panel (rounded-[28px]) with an accent eyebrow pill and an avatar-stack + rating chip on it. Sections: numbered service rows ((01)...(05)) as full-width hairline rows with a title, short text and a circle-arrow on the right, the hovered/active row in full ink; a stats row with huge numerals and hairline dividers; a black rounded panel with photo cards for events, work or case studies; an accent-filled CTA band; footer with link columns and a giant edge-to-edge wordmark. Square-ish details are fine for tags, but buttons stay pill and the primary is filled with the accent and black text.`
  },
  {
    id: 'editorial',
    label: 'Quiet Luxury',
    blurb: 'Editorial serif headlines with italic accents, ivory paper tones, hairline rules, fashion-grade photography.',
    bestFor: 'luxury and fashion, jewelry, beauty and aesthetics, hotels, resorts and villas, real estate, architecture and interiors, restaurants and wine, galleries, museums, weddings',
    swatches: ['#EDECE6', '#FAF7F3', '#26221D', '#8A7E3A'],
    previewFont: '"Instrument Serif", "Times New Roman", Georgia, serif',
    previewWeight: 400,
    previewItalic: true,
    previewTracking: '-0.02em',
    recipe: `Quiet Luxury. Palette: ivory/bone page #EDECE6 or #FAF7F3, ink deep brown-black #26221D, warm grey #8A877F, one restrained accent (olive-gold #8A7E3A, oxblood #6E1A1E or deep teal #174B5A), a dark band #2B2620 for one chapter. Fonts: "Instrument Serif" (or "Newsreader") 400 for display, with key words in italic; "Inter" 400 for body; small uppercase labels in "Inter" 500 tracking-[0.18em] text-[11px]. Typography is large but light: display text-5xl md:text-7xl lg:text-8xl leading-[1.0] tracking-[-0.02em]. Hero: either a full-bleed editorial photograph with the serif headline overlaid bottom-left in ivory and a minimal uppercase nav (centered serif wordmark, links split left and right), or a split layout with a tall portrait photo beside a headline that has an italic word on a soft highlight chip. Corners stay sharp or barely rounded (rounded-none to rounded-md) for photos; buttons are slim black pills or underlined text links with an arrow. Sections: an intro paragraph set large in serif; an asymmetric photo collage (staggered heights, one image breaking the grid) with captions like "FIG. 01"; collections, rooms or listings as tall image cards with a hairline caption row (name left, price or detail right); a quote in large italic serif; an amenities or services list with hairline separators and numbers; a dark band with a single wide photo; booking/enquiry CTA; footer with a large serif wordmark and a signature-like sign-off. Lots of air; nothing loud.`
  },
  {
    id: 'darkglow',
    label: 'Dark Glow',
    blurb: 'Near-black canvas lit by one coloured glow, light tight type, glass panels and a bento of metrics.',
    bestFor: 'AI products, tech startups, fintech and crypto, cybersecurity, developer tools with a premium feel, music and nightlife, gaming studios, automotive and high-performance products',
    swatches: ['#07080C', '#16161A', '#F2F2F4', '#7A6CFF'],
    previewFont: '"Geist", "Inter Tight", Arial, sans-serif',
    previewWeight: 300,
    recipe: `Dark Glow. Palette: near-black #07080C (or green-black #0B0D0C, or warm black #0E0807), surfaces #16161A with 1px border-white/[0.06], text #F2F2F4, muted #8B8B95, ONE glow colour that fits the subject (violet #7A6CFF, emerald #2FD08A, ember #FF4D1F or ice blue #8FD3F4) used for a large blurred radial light (an absolutely positioned div, h-[600px] w-[900px] rounded-full blur-[140px] opacity-40) behind the hero and once or twice lower down, and for the primary button. Fonts: "Geist" or "Inter Tight" at weight 300-400 for display (light and tight, -0.04em), body 400; "Geist Mono" or "JetBrains Mono" for labels. Hero: centered or bottom-left headline in light weight with the second line muted or a white-to-glow gradient text (bg-clip-text), an eyebrow chip ("New - ..." with a dot), two pill buttons, then a large glass product panel or photo with soft reflections rising from the glow (rounded-[28px], border-white/10, bg-white/[0.03]). Sections: a dim logo strip; a bento grid of dark glass cards with small UI snippets, inline-SVG charts and big numbers (one card lit by the accent); a three-step flow with numbered mono labels and thin connector lines; a large stat row with hairline dividers; testimonials on glass; pricing with the featured plan outlined in the glow colour; a closing CTA panel with the glow behind a huge two-tone line; footer with a giant dim wordmark. Optional film grain overlay at opacity 0.06.`
  },
  {
    id: 'blueprint',
    label: 'Technical Blueprint',
    blurb: 'Precise grid lines with + marks, mono bracket labels, crisp product snippets, one electric accent.',
    bestFor: 'B2B SaaS, developer platforms and APIs, engineering, manufacturing and industrial, energy, logistics, data infrastructure, hardware, science and biotech',
    swatches: ['#F4F4F2', '#FFFFFF', '#121212', '#2B3FE0'],
    previewFont: '"JetBrains Mono", "IBM Plex Mono", monospace',
    previewWeight: 500,
    previewTracking: '-0.02em',
    recipe: `Technical Blueprint. Palette: either light (paper #F4F4F2, white cards, ink #121212, grey #6E6E6E) or dark (charcoal #121212, panels #1A1A1A, borders #2C2C2C); ONE electric accent: cobalt #2B3FE0, safety orange #FF5A1F or lime #6EDC6A. Fonts: "Inter Tight" 400-500 for display and body, "JetBrains Mono" (or "IBM Plex Mono") uppercase text-[11px] tracking-[0.12em] for every label, counter, caption and button label. Structure is visible: the page sits on a hairline grid (vertical column lines on the page edges, border-black/10), section corners get small "+" crosshair marks (absolutely positioned 12px SVG plus signs), and labels look like [ 01 — PLATFORM ]. Buttons are crisp small rectangles or slightly rounded (rounded-md), filled ink or accent, with mono uppercase text and an arrow. Hero: a confident left-aligned headline with a muted second line, a mono eyebrow, two buttons, and on the right (or below) a realistic product snippet: a dashboard card, a code window with syntax colours, a spec table or an isometric line diagram drawn in inline SVG, with faded edges (mask-image gradient). Sections: a logo strip in boxed hairline cells; feature cards as bordered grid cells sharing hairlines (no gaps, no shadows) each with a mono number, line icon and short text; a "how it works" sequence connected by dashed lines; a spec/stat table with big numerals and units; a dark (or light) contrast chapter with a large diagram; customer quote in a bordered cell; CTA band with the accent; footer as a dense multi-column grid with mono headings.`
  },
  {
    id: 'saas',
    label: 'Bright Product',
    blurb: 'Clean light SaaS with a soft gradient hero, floating product UI cards, bento features and logo wall.',
    bestFor: 'SaaS and software products, startups, fintech apps, HR, CRM, productivity, education platforms, marketplaces, mobile app landing pages',
    swatches: ['#F7F8FA', '#FFFFFF', '#0F1530', '#4B5BEA'],
    previewFont: '"Manrope", "Inter", Arial, sans-serif',
    previewWeight: 600,
    recipe: `Bright Product. Palette: page #F7F8FA, white surfaces, hairlines #E3E5EA, ink navy-black #0F1530, muted #5B6270, one accent (electric indigo #4B5BEA, mint #2FD08A or electric blue #1773FF) plus a soft hero gradient in pale tints of it (for example mint #CDEFF0 to pale blue #DCE8FB, or lavender #F1E8FD to white), and a deep-colour chapter (navy #0E1A45 or near-black #1B1D22). Fonts: "Manrope" or "Plus Jakarta Sans" 600 for display (tracking -0.03em), 400 for body. Hero: centered or left headline with an accent or gradient keyword (or small avatars set inline in the headline), a sub line, two pill buttons and a rating row, then a large product mockup: a browser or app window built in HTML (sidebar, header, cards, an inline-SVG chart) inside a rounded-[24px] frame with a soft shadow, with 2-3 floating cards overlapping its edges (a notification, a KPI with a sparkline, a small avatar list), tilted -2 to 3 degrees. Sections: a logo wall of type-set wordmarks; a bento grid of features where each tile holds a mini UI illustration built in HTML; tabs or a segmented control switching feature panels (all panels written in the markup); a deep-colour chapter with big stats and a quote; integration chips in a cluster; pricing with a monthly/yearly toggle (both prices in the markup) and one highlighted plan; FAQ; gradient-tinted closing CTA panel; tidy footer.`
  },
  {
    id: 'poster',
    label: 'Bold Poster',
    blurb: 'Poster-scale condensed caps, strict two-colour system, motion-blur photography and sticker labels.',
    bestFor: 'sports, fitness and gyms, running and outdoor, festivals and events, music artists and labels, streetwear, energy drinks, campaigns and launches',
    swatches: ['#F52E05', '#111111', '#FFFFFF', '#E4F56A'],
    previewFont: '"Anton", "Impact", "Arial Narrow", sans-serif',
    previewWeight: 400,
    previewTracking: '0',
    recipe: `Bold Poster. Palette: a strict two-colour system plus black and white: pick a loud pairing that fits the subject (vermilion #F52E05 with black, lime #E4F56A with navy #13245A, magenta #E0287A with mint #9DF2C8, or black with signal orange #FF5A1F). Fonts: "Anton" (or "Bebas Neue", or "Archivo" 800 with a condensed width) for display in UPPERCASE at poster scale (text-6xl sm:text-8xl lg:text-[11vw], leading-[0.85], tracking-[-0.01em]); "Inter" 500 for body; "JetBrains Mono" for small labels. Hero: a full-bleed action photograph (motion blur, speed, sweat, crowd) with a giant headline that overlaps or sits behind the subject (the word bleeding off the page edges inside an overflow-hidden frame), a sticker-like rotated chip (rotate-[-6deg], rounded-full, accent fill, black text, e.g. "Season 2027"), and a black pill CTA. Sections: a scrolling ticker band of uppercase words separated by stars (a CSS marquee, duplicate content aria-hidden); numbered event/class/product cards with angled or rounded image crops; a schedule or lineup as a big table with hairlines and bold dates; a stats band in the accent colour with huge numerals; a photo grid with captions; a loud CTA block; footer with a giant condensed wordmark. Keep copy short and punchy.`
  },
  {
    id: 'playful',
    label: 'Playful Color',
    blurb: 'Saturated colour blocks, chunky friendly type with a highlighted word, soft 3D-like objects and tag chips.',
    bestFor: 'food and drink, cafes, ice cream and bakeries, kids and family, pets, consumer apps, games, education for young people, fun DTC brands, creators',
    swatches: ['#5B6CF0', '#FFE8D6', '#141414', '#FFC83D'],
    previewFont: '"Bricolage Grotesque", "Trebuchet MS", Arial, sans-serif',
    previewWeight: 800,
    recipe: `Playful Color. Palette: one saturated hero colour (periwinkle #5B6CF0, tomato #FF5A4E, grass #3FBF6A or bubblegum #FF7AB6) with a cream or pastel surface (#FFF6EC, #FFE8D6), ink #141414, and one pop accent (sunny #FFC83D or mint #9DF2C8); full sections are colour blocks. Fonts: "Bricolage Grotesque" 700-800 (or "Unbounded" 600) for display, tracking -0.03em, with one word in a hand-script accent ("Caveat" or "Pacifico") or on a tilted highlighter chip; "DM Sans" for body. Shapes are soft and chunky: rounded-[32px] cards, thick 2px ink outlines with hard offset shadows (shadow-[6px_6px_0_#141414]) on buttons and cards, pill tag clusters, little rotated stickers. Hero: a huge friendly headline over the colour block with the product photographed big and centered (a cut-out style photo on a soft radial highlight, or a CSS/SVG blob composition when no photo fits), floating price or option chips around it ("$8.00", flavour or feature tags) and a chunky pill CTA. Sections: a "build your own"/options strip as selectable-looking chips (static); menu or product cards in a grid with colourful backgrounds per card; a fun stats or reviews band with big numbers and star rows; a how-it-works row with numbered circles; an Instagram-style photo grid; a bright CTA with a wavy SVG divider; footer on ink with a big rounded wordmark.`
  },
  {
    id: 'commerce',
    label: 'Studio Commerce',
    blurb: 'Tonal single-hue product world, studio photography, glass option pills and refined product grids.',
    bestFor: 'online stores and ecommerce, skincare and cosmetics, fragrance, eyewear, watches and gadgets, furniture and homeware, apparel, footwear, single-product launches',
    swatches: ['#E9E6E2', '#F7F6F4', '#111111', '#D9A13B'],
    previewFont: '"Geist", "Inter Tight", Arial, sans-serif',
    previewWeight: 500,
    recipe: `Studio Commerce. Palette: one tonal hue world matched to the product (warm greige #E9E6E2 to #C9C1BA, cool grey #F0F2F5 to #D9DCE1, or sage #C9C8B5), white product cards #F7F6F4, ink #111111, muted #8A8A8A, black buttons, and one small accent taken from the product (amber #D9A13B, peach #F7B9A0, or the product's own colour) for badges and the cart count. Fonts: "Geist" or "Inter Tight" 500 for display and UI (tight), optionally an elegant serif ("Instrument Serif") for the brand wordmark and section titles. Hero: a large studio photograph of the product (soft shadows, single-hue backdrop) filling a rounded panel, headline and short line bottom-left, glass option pills (sizes, shades, variants) and a split CTA button (a black pill with "Add to bag" and the price separated by a thin divider), plus a small floating product card with a thumbnail, name, rating and price. Sections: a category chip row; a product grid (2 columns on phones, 4 on desktop) with tall image cards on tonal backgrounds, a "New" badge, colour swatch dots, name and price in a hairline row, and a quick-add circle button; a feature story with a big lifestyle photo and three benefit points with line icons; ingredient/material or spec callouts connected to a product photo by thin lines; reviews with star rows and a big average; a bundle or offer banner; newsletter signup; footer with clean columns and payment chips.`
  },
];

const DEFAULT_STYLE_ID = 'cinematic';

export const findEnhancedStyle = (id) => ENHANCED_STYLES.find((style) => style.id === id) || null;

export const ENHANCED_STYLE_ROUTER_SYSTEM_PROMPT = `You pick the visual style for a new website from a fixed list. Read the user's request (and any follow-up answers) and choose the one style whose look best fits the business, audience and mood. If the request asks for a look (colours, "minimal", "dark", "playful", "luxury"...), pick the style closest to that look.

Styles:
${ENHANCED_STYLES.map((style) => `- ${style.id}: ${style.blurb} Best for: ${style.bestFor}.`).join('\n')}

Reply with the style id only, for example: ${DEFAULT_STYLE_ID}`;

// The style named in the router's reply, or null.
export const parseEnhancedStyle = (reply) => {
  const text = String(reply || '').toLowerCase();
  const ids = ENHANCED_STYLES.map((style) => style.id);
  const match = text.match(new RegExp(`\\b(${ids.join('|')})\\b`));
  return match ? findEnhancedStyle(match[1]) : null;
};

// The STYLE DIRECTION line for a new website's build prompt. A missing style
// (the router failed) gets the default one, so Enhanced always has a direction.
export const buildEnhancedStyleDirective = (style) => {
  const chosen = style || findEnhancedStyle(DEFAULT_STYLE_ID);
  return `STYLE DIRECTION (Enhanced website): ${chosen.recipe}
Adapt this direction to the request: keep its palette logic, type, composition and signature details, but write content, sections and imagery for this business (swap section ideas that don't fit for ones that do). Anything the user asked for explicitly overrides it.`;
};

// The sentence the chat shows about the style used.
export const describeEnhancedStyle = (style, { picked = false } = {}) => {
  const chosen = style || findEnhancedStyle(DEFAULT_STYLE_ID);
  return picked
    ? `Enhanced website: using the ${chosen.label} style you picked.`
    : `Enhanced website: the ${chosen.label} style fits this best.`;
};
