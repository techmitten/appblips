// PDFium (Chrome's PDF engine, as WebAssembly) for the Document studio: opens,
// renders and reads PDFs, and removes text and redacted areas from them for
// good. Runs in the studio's worker (pdfWorker.js) and, for the tests, in Node.
//
// Every position in and out of here is in a page's "view space": PDF points
// from the top left corner of the page as a viewer shows it (its crop box,
// turned by its own /Rotate). viewToUser/userToView in geometry.js convert.
import { userToView, viewRectToUser } from './geometry.js';
import { PdfError } from './pdfErrors.js';

const FPDF_ANNOT = 0x01;
const MAY_MODIFY = 1 << 3; // the PDF permission to change the file
const REVERSE_BYTE_ORDER = 0x10; // RGBA instead of BGRA
const TEXT = 1; const PATH = 2; const IMAGE = 3; const FORM = 5;
const LINK = 2; const POPUP = 16; const WIDGET = 20; // kinds of annotation
const URI_ACTION = 3;
const FIELD_TYPES = { 2: 'checkbox', 3: 'radio', 4: 'dropdown', 5: 'list', 6: 'text' };
// Pages looked through, around the one in use, for the letters a font has.
const FONT_PAGES = 40;
// Whole documents kept ready per edited page, to redraw it at another size.
const MAX_WORK_DOCS = 6;
const MAX_PIXELS = 40_000_000;

const openError = (code, hadPassword) => {
  if (code === 4) return new PdfError(hadPassword ? 'That password is not right.' : 'This PDF needs a password.', 'password');
  if (code === 5) return new PdfError('This PDF uses a kind of protection that can’t be opened here.', 'security');
  return new PdfError('This file can’t be read as a PDF. It may be damaged.', 'format');
};

export function createPdfium(lib) {
  const m = lib.pdfium;
  const { malloc, free } = m.wasmExports;
  const docs = new Map(); // id -> { ptr, mem, doc, form, password }
  const work = new Map(); // key -> the same, with one page's removals done

  // Runs `fn` with zeroed memory of `size` bytes, freed afterwards.
  const withMem = (size, fn) => {
    const ptr = malloc(size);
    m.HEAPU8.fill(0, ptr, ptr + size);
    try { return fn(ptr); } finally { free(ptr); }
  };
  const f32 = (ptr, i) => m.HEAPF32[(ptr >> 2) + i];
  const f64 = (ptr, i) => m.HEAPF64[(ptr >> 3) + i];

  // A UTF-16 string from one of PDFium's "call twice" getters.
  const wide = (call) => {
    const size = call(0, 0);
    if (size <= 2) return '';
    return withMem(size + 2, (ptr) => { call(ptr, size); return m.UTF16ToString(ptr); });
  };
  const narrow = (call) => {
    const size = call(0, 0);
    if (size <= 1) return '';
    return withMem(size + 1, (ptr) => { call(ptr, size); return m.UTF8ToString(ptr); });
  };

  function load(bytes, password = '') {
    const mem = malloc(bytes.length);
    if (!mem) throw new PdfError('There isn’t enough memory to open this PDF.', 'memory');
    m.HEAPU8.set(bytes, mem);
    const doc = lib.FPDF_LoadMemDocument(mem, bytes.length, password);
    if (!doc) {
      const code = lib.FPDF_GetLastError();
      free(mem);
      throw openError(code, Boolean(password));
    }
    return { mem, doc, formInfo: 0, form: 0 };
  }

  // The form environment, needed to read fields and to draw them.
  function formOf(entry) {
    if (!entry.form) {
      entry.formInfo = lib.PDFiumExt_OpenFormFillInfo();
      entry.form = lib.PDFiumExt_InitFormFillEnvironment(entry.doc, entry.formInfo);
      // PDFium tints fields for on-screen filling; exports must not have that.
      if (entry.form) lib.FPDF_SetFormFieldHighlightAlpha(entry.form, 0);
    }
    return entry.form;
  }

  function unload(entry) {
    if (entry.form) lib.PDFiumExt_ExitFormFillEnvironment(entry.form);
    if (entry.formInfo) lib.PDFiumExt_CloseFormFillInfo(entry.formInfo);
    lib.FPDF_CloseDocument(entry.doc);
    free(entry.mem);
  }

  function withPage(entry, index, fn) {
    const page = lib.FPDF_LoadPage(entry.doc, index);
    if (!page) throw new PdfError(`Page ${index + 1} of this PDF can’t be read.`, 'page');
    try { return fn(page, geometryOf(page)); } finally { lib.FPDF_ClosePage(page); }
  }

  function geometryOf(page) {
    const box = withMem(16, (ptr) => {
      lib.FPDF_GetPageBoundingBox(page, ptr);
      const [left, top, right, bottom] = [0, 1, 2, 3].map((i) => f32(ptr, i));
      return [Math.min(left, right), Math.min(top, bottom), Math.max(left, right), Math.max(top, bottom)];
    });
    return {
      box,
      baseRotation: (((lib.FPDFPage_GetRotation(page) % 4) + 4) % 4) * 90,
      width: lib.FPDF_GetPageWidthF(page),
      height: lib.FPDF_GetPageHeightF(page),
    };
  }

  function save(entry) {
    const writer = lib.PDFiumExt_OpenFileWriter();
    try {
      if (!lib.PDFiumExt_SaveAsCopy(entry.doc, writer)) throw new PdfError('The PDF could not be written.', 'save');
      const size = lib.PDFiumExt_GetFileWriterSize(writer);
      return withMem(size, (ptr) => {
        lib.PDFiumExt_GetFileWriterData(writer, ptr, size);
        return m.HEAPU8.slice(ptr, ptr + size);
      });
    } finally {
      lib.PDFiumExt_CloseFileWriter(writer);
    }
  }

  const charBox = (text, i, ptr) => {
    if (!lib.FPDFText_GetCharBox(text, i, ptr, ptr + 8, ptr + 16, ptr + 24)) return null;
    const [left, right, bottom, top] = [f64(ptr, 0), f64(ptr, 1), f64(ptr, 2), f64(ptr, 3)];
    return right > left || top > bottom ? { left, right, bottom, top } : null;
  };

  // Removes the characters in `ranges` ([start, end) indexes into the page's
  // text as readPage reports it) from the page itself.
  function eraseChars(page, ranges) {
    const text = lib.FPDFText_LoadPage(page);
    const boxes = [];
    try {
      const count = lib.FPDFText_CountChars(text);
      withMem(32, (ptr) => {
        for (const [start, end] of ranges) {
          for (let i = Math.max(0, start); i < Math.min(end, count); i += 1) {
            const box = charBox(text, i, ptr);
            // The middle of the glyph's own box: a neighbour is only touched
            // if it is drawn over the same spot.
            if (box) boxes.push(shrink(box));
          }
        }
      });
    } finally {
      lib.FPDFText_ClosePage(text);
    }
    if (boxes.length) withoutPictures(page, boxes, () => redactQuads(page, boxes, false));
  }

  // Runs `fn` with the pictures under `boxes` lifted off the page, and puts
  // them back where they were: taking text out would blank the spots behind it
  // too. Only for changed text; a redaction has to reach the pictures.
  function withoutPictures(page, boxes, fn) {
    const order = Array.from({ length: lib.FPDFPage_CountObjects(page) }, (_, i) => lib.FPDFPage_GetObject(page, i));
    const lifted = order.map((object, at) => ({ object, at })).filter(({ object }) => {
      if (lib.FPDFPageObj_GetType(object) !== IMAGE) return false;
      const bounds = objectBounds(object);
      return bounds && boxes.some((box) => overlaps(bounds, box));
    }).filter(({ object }) => lib.FPDFPage_RemoveObject(page, object));
    try {
      fn();
    } finally {
      for (const { object, at } of lifted) {
        // After the nearest object before it that is still there.
        const now = new Map(Array.from({ length: lib.FPDFPage_CountObjects(page) }, (_, i) => [lib.FPDFPage_GetObject(page, i), i]));
        const before = order.slice(0, at).findLast((one) => now.has(one));
        lib.FPDFPage_InsertObjectAtIndex(page, object, before === undefined ? 0 : now.get(before) + 1);
      }
    }
    if (lifted.length && !lib.FPDFPage_GenerateContent(page)) throw new PdfError('The page could not be changed.', 'edit');
  }

  const shrink = ({ left, right, bottom, top }) => {
    const cx = (left + right) / 2; const cy = (top + bottom) / 2;
    const hw = Math.max(0.02, (right - left) * 0.2); const hh = Math.max(0.02, (top - bottom) * 0.2);
    return { left: cx - hw, right: cx + hw, bottom: cy - hh, top: cy + hh };
  };

  function redactQuads(page, boxes, blackBoxes) {
    withMem(boxes.length * 32, (ptr) => {
      boxes.forEach((b, i) => {
        m.HEAPF32.set([b.left, b.top, b.right, b.top, b.left, b.bottom, b.right, b.bottom], (ptr >> 2) + i * 8);
      });
      if (!lib.EPDFText_RedactInQuads(page, ptr, boxes.length, true, blackBoxes)) {
        // It reports false when there was no text to remove, which is fine
        // here: leftovers() decides whether a redaction worked.
      }
    });
    if (!lib.FPDFPage_GenerateContent(page)) throw new PdfError('The page could not be changed.', 'edit');
  }

  const objectBounds = (object) => withMem(16, (ptr) => {
    if (!lib.FPDFPageObj_GetBounds(object, ptr, ptr + 4, ptr + 8, ptr + 12)) return null;
    return { left: f32(ptr, 0), bottom: f32(ptr, 1), right: f32(ptr, 2), top: f32(ptr, 3) };
  });
  const overlaps = (a, b, slack = 0) => a.left < b.right - slack && a.right > b.left + slack && a.bottom < b.top - slack && a.top > b.bottom + slack;
  const covers = (a, b) => a.left <= b.left && a.right >= b.right && a.bottom <= b.bottom && a.top >= b.top;

  // Whether something with content is still under one of `areas` (user space).
  // Page backgrounds, table lines and underlines don't count (saysNothing).
  function leftovers(page, areas) {
    const text = lib.FPDFText_LoadPage(page);
    try {
      const count = lib.FPDFText_CountChars(text);
      const found = withMem(32, (ptr) => {
        for (let i = 0; i < count; i += 1) {
          if (lib.FPDFText_IsGenerated(text, i) === 1 || lib.FPDFText_GetUnicode(text, i) <= 32) continue;
          const box = charBox(text, i, ptr);
          if (box && areas.some((area) => overlaps(box, area, 0.05))) return true;
        }
        return false;
      });
      if (found) return true;
    } finally {
      lib.FPDFText_ClosePage(text);
    }
    // Objects inside a form object are placed by its matrix.
    const visit = (count, get, matrix) => {
      for (let i = 0; i < count; i += 1) {
        const object = get(i);
        const type = lib.FPDFPageObj_GetType(object);
        if (type === TEXT) continue; // read above, wherever it is nested
        const own = objectBounds(object);
        if (!own) { if (type !== PATH) return true; continue; }
        const bounds = matrix ? moved(own, matrix) : own;
        const under = areas.filter((area) => overlaps(bounds, area, 0.05));
        if (!under.length) continue;
        if (type === FORM) {
          const inner = objectMatrix(object);
          if (visit(lib.FPDFFormObj_CountObjects(object), (k) => lib.FPDFFormObj_GetObject(object, k), matrix ? times(inner, matrix) : inner)) return true;
        } else if (type !== PATH || !isPlain(object) || !under.every((area) => saysNothing(bounds, area))) {
          return true;
        }
      }
      return false;
    };
    return visit(lib.FPDFPage_CountObjects(page), (i) => lib.FPDFPage_GetObject(page, i), null);
  }

  const objectMatrix = (object) => withMem(24, (ptr) => {
    lib.FPDFPageObj_GetMatrix(object, ptr);
    return [0, 1, 2, 3, 4, 5].map((i) => f32(ptr, i));
  });
  const times = ([a, b, c, d, e, f], [A, B, C, D, E, F]) => [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F];
  const moved = ({ left, bottom, right, top }, [a, b, c, d, e, f]) => {
    const points = [[left, bottom], [right, bottom], [left, top], [right, top]].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
    const xs = points.map((p) => p[0]); const ys = points.map((p) => p[1]);
    return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
  };

  // A shading over the whole area, or a thin rule: an underline, or a table
  // line that runs on past the area. An upright line that ends inside it may
  // be part of a barcode or a chart.
  const saysNothing = (bounds, area) => {
    const width = bounds.right - bounds.left; const height = bounds.top - bounds.bottom;
    return covers(bounds, area) || (height < 3 && width > height * 3) || (width < 3 && bounds.bottom <= area.bottom && bounds.top >= area.top);
  };

  // One straight line or one upright rectangle.
  function isPlain(path) {
    const count = lib.FPDFPath_CountSegments(path);
    if (count < 2 || count > 5) return false;
    const points = [];
    for (let i = 0; i < count; i += 1) {
      const segment = lib.FPDFPath_GetPathSegment(path, i);
      if (lib.FPDFPathSegment_GetType(segment) === 1) return false; // a curve
      points.push(withMem(8, (ptr) => {
        lib.FPDFPathSegment_GetPoint(segment, ptr, ptr + 4);
        return [f32(ptr, 0), f32(ptr, 1)];
      }));
    }
    return points.slice(1).every(([x, y], i) => Math.abs(x - points[i][0]) < 0.01 || Math.abs(y - points[i][1]) < 0.01);
  }

  // `edits`: { erase: [[start, end]…], redact: [{ x, y, w, h }…] (view space) }
  // -> true when the page has to become a picture for the redaction to hold.
  function editPage(entry, index, { erase = [], redact = [] }) {
    if (erase.length) withPage(entry, index, (page) => eraseChars(page, erase));
    if (!redact.length) return false;
    return withPage(entry, index, (page, geometry) => {
      const areas = redact.map((rect) => {
        const [left, bottom, right, top] = viewRectToUser(rect, geometry);
        return { left, bottom, right, top };
      });
      // Text is cut out exactly. A picture or drawing under the area can't be
      // checked to the last pixel, so the page then becomes a picture itself.
      redactQuads(page, areas, false);
      return leftovers(page, areas);
    });
  }

  // -> { width, height, data: RGBA }
  function renderPage(entry, index, { scale = 1, forms = false, black = [] } = {}) {
    return withPage(entry, index, (page, geometry) => {
      const fit = Math.min(scale, Math.sqrt(MAX_PIXELS / Math.max(1, geometry.width * geometry.height)));
      const width = Math.max(1, Math.round(geometry.width * fit));
      const height = Math.max(1, Math.round(geometry.height * fit));
      const bitmap = lib.FPDFBitmap_Create(width, height, 1);
      if (!bitmap) throw new PdfError('There isn’t enough memory to draw this page.', 'memory');
      try {
        lib.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
        const flags = FPDF_ANNOT | REVERSE_BYTE_ORDER;
        lib.FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, flags);
        if (forms && formOf(entry)) {
          lib.FORM_OnAfterLoadPage(page, entry.form);
          lib.FPDF_FFLDraw(entry.form, bitmap, page, 0, 0, width, height, 0, flags);
          lib.FORM_OnBeforeClosePage(page, entry.form);
        }
        for (const { x, y, w, h } of black) {
          const left = Math.floor(x * fit); const top = Math.floor(y * fit);
          lib.FPDFBitmap_FillRect(bitmap, left, top, Math.ceil((x + w) * fit) - left, Math.ceil((y + h) * fit) - top, 0xff000000);
        }
        const start = lib.FPDFBitmap_GetBuffer(bitmap);
        return { width, height, data: new Uint8ClampedArray(m.HEAPU8.slice(start, start + width * height * 4).buffer) };
      } finally {
        lib.FPDFBitmap_Destroy(bitmap);
      }
    });
  }

  function readChars(page, geometry) {
    const text = lib.FPDFText_LoadPage(page);
    const chars = [];
    const fonts = new Map(); // text object -> { name, flags, n… }
    const order = []; // the page's fonts; `n` is a font's place in it
    try {
      const count = lib.FPDFText_CountChars(text);
      withMem(64, (ptr) => {
        for (let i = 0; i < count; i += 1) {
          const code = lib.FPDFText_GetUnicode(text, i);
          const char = { i, c: code ? String.fromCodePoint(code) : '', generated: lib.FPDFText_IsGenerated(text, i) === 1 };
          chars.push(char);
          if (char.generated || !code) continue;
          const box = charBox(text, i, ptr);
          if (box) {
            const a = userToView(box.left, box.bottom, geometry); const b = userToView(box.right, box.top, geometry);
            char.box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
          }
          lib.FPDFText_GetCharOrigin(text, i, ptr, ptr + 8);
          char.origin = userToView(f64(ptr, 0), f64(ptr, 1), geometry);
          // The loose box ends where the next character starts.
          if (lib.FPDFText_GetLooseCharBox(text, i, ptr)) {
            const a = userToView(f32(ptr, 0), f32(ptr, 3), geometry); const b = userToView(f32(ptr, 2), f32(ptr, 1), geometry);
            char.loose = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
          }
          lib.FPDFText_GetMatrix(text, i, ptr);
          const [ma, mb, mc, md] = [0, 1, 2, 3].map((k) => f32(ptr, k));
          char.size = lib.FPDFText_GetFontSize(text, i) * (Math.hypot(mc, md) || 1);
          // Which way the text runs on the page as shown, in degrees clockwise.
          char.angle = ((Math.round((-Math.atan2(mb, ma) * 180) / Math.PI) + geometry.baseRotation) % 360 + 360) % 360;
          // An upright font leaned over, the way browsers make up an italic.
          const lean = (ma * mc + mb * md) / Math.max(1e-6, ma * md - mb * mc);
          if (lean > 0.1 && lean < 0.6) char.slanted = true;
          const object = lib.FPDFText_GetTextObject(text, i);
          let font = fonts.get(object);
          if (!font) {
            const flagsPtr = ptr + 48;
            const name = narrow((buffer, size) => lib.FPDFText_GetFontInfo(text, i, buffer, size, flagsPtr));
            const flags = m.HEAP32[flagsPtr >> 2];
            const pointer = lib.FPDFTextObj_GetFont(object);
            if (!order.includes(pointer)) order.push(pointer);
            font = { name, flags, hidden: lib.FPDFTextObj_GetTextRenderMode(object) === 3, n: order.indexOf(pointer), type3: isType3(pointer) };
            fonts.set(object, font);
          }
          char.font = font;
          char.weight = lib.FPDFText_GetFontWeight(text, i);
          if (lib.FPDFText_GetFillColor(text, i, ptr, ptr + 4, ptr + 8, ptr + 12)) {
            char.color = [0, 1, 2].map((k) => m.HEAPU32[(ptr >> 2) + k] & 255);
          }
        }
      });
    } finally {
      lib.FPDFText_ClosePage(text);
    }
    return chars;
  }

  // A Type 3 font, whose letters are drawings in the PDF, has no font file.
  const isType3 = (font) => lib.FPDFFont_GetIsEmbedded(font) === 1 && withMem(4, (ptr) => {
    lib.FPDFFont_GetFontData(font, 0, 0, ptr);
    return m.HEAPU32[ptr >> 2] === 0;
  });

  // Every letter on a page with the font that draws it, in readChars' order.
  function eachLetter(page, fn) {
    const text = lib.FPDFText_LoadPage(page);
    try {
      const count = lib.FPDFText_CountChars(text);
      for (let i = 0; i < count; i += 1) {
        const code = lib.FPDFText_GetUnicode(text, i);
        if (!code || lib.FPDFText_IsGenerated(text, i) === 1) continue;
        const object = lib.FPDFText_GetTextObject(text, i);
        if (object) fn(code, lib.FPDFTextObj_GetFont(object));
      }
    } finally {
      lib.FPDFText_ClosePage(text);
    }
  }

  // Runs `fn(font)` with the nth font of a page, which lives as long as the page.
  function withFont(id, index, n, fn) {
    return withPage(need(id), index, (page) => {
      const order = [];
      eachLetter(page, (_code, font) => { if (!order.includes(font)) order.push(font); });
      return order[n] ? fn(order[n], page) : null;
    });
  }

  const glyphWidth = (font, code) => withMem(4, (ptr) => (lib.FPDFFont_GetGlyphWidth(font, code, 1000, ptr) ? f32(ptr, 0) / 1000 : 0));

  // A letter's outline in ems: [['M', x, y], ['L', x, y], ['C', …]…]
  function glyphPath(font, code) {
    const glyph = lib.FPDFFont_GetGlyphPath(font, code, 1);
    const count = glyph ? lib.FPDFGlyphPath_CountGlyphSegments(glyph) : 0;
    const path = [];
    withMem(8, (ptr) => {
      for (let i = 0; i < count; i += 1) {
        const segment = lib.FPDFGlyphPath_GetGlyphPathSegment(glyph, i);
        lib.FPDFPathSegment_GetPoint(segment, ptr, ptr + 4);
        const point = [f32(ptr, 0), f32(ptr, 1)];
        const type = lib.FPDFPathSegment_GetType(segment); // 0 line, 1 curve (three points), 2 move
        const last = path.at(-1);
        if (type === 2) path.push(['M', ...point]);
        else if (type === 0) path.push(['L', ...point]);
        else if (last?.[0] === 'C' && last.length < 7) last.push(...point);
        else path.push(['C', ...point]);
      }
    });
    return path.every((part) => part[0] !== 'C' || part.length === 7) ? path : [];
  }

  function readFields(entry, page, geometry) {
    const form = formOf(entry);
    if (!form) return [];
    const fields = [];
    const count = lib.FPDFPage_GetAnnotCount(page);
    for (let i = 0; i < count; i += 1) {
      const annot = lib.FPDFPage_GetAnnot(page, i);
      try {
        if (lib.FPDFAnnot_GetSubtype(annot) !== WIDGET) continue;
        const kind = FIELD_TYPES[lib.FPDFAnnot_GetFormFieldType(form, annot)];
        if (!kind) continue;
        const flags = lib.FPDFAnnot_GetFormFieldFlags(form, annot);
        const rect = withMem(16, (ptr) => {
          lib.FPDFAnnot_GetRect(annot, ptr); // left, top, right, bottom
          const a = userToView(f32(ptr, 0), f32(ptr, 1), geometry); const b = userToView(f32(ptr, 2), f32(ptr, 3), geometry);
          return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
        });
        const field = {
          ...rect,
          kind,
          name: wide((buffer, size) => lib.FPDFAnnot_GetFormFieldName(form, annot, buffer, size)),
          readOnly: Boolean(flags & 1),
        };
        if (kind === 'checkbox' || kind === 'radio') {
          // Its appearance state; FPDFAnnot_IsChecked says no to boxes other
          // software has ticked.
          const state = wide((buffer, size) => lib.FPDFAnnot_GetStringValue(annot, 'AS', buffer, size));
          field.value = Boolean(state) && state !== 'Off';
          if (kind === 'radio') field.option = wide((buffer, size) => lib.FPDFAnnot_GetFormFieldExportValue(form, annot, buffer, size));
        } else {
          field.value = wide((buffer, size) => lib.FPDFAnnot_GetFormFieldValue(form, annot, buffer, size));
          field.multiline = Boolean(flags & (1 << 12));
          if (kind !== 'text') {
            const options = lib.FPDFAnnot_GetOptionCount(form, annot);
            field.options = Array.from({ length: Math.max(0, options) }, (_, k) => wide((buffer, size) => lib.FPDFAnnot_GetOptionLabel(form, annot, k, buffer, size)));
          }
        }
        if (field.name) fields.push(field);
      } finally {
        lib.FPDFPage_CloseAnnot(annot);
      }
    }
    return fields;
  }

  // The pictures on a page (for the Word export): { x, y, w, h, width, height, data }.
  function readImages(entry, index) {
    return withPage(entry, index, (page, geometry) => {
      const images = [];
      const visit = (count, get, nested) => {
        for (let i = 0; i < count && images.length < 100; i += 1) {
          const object = get(i);
          const type = lib.FPDFPageObj_GetType(object);
          if (type === FORM && !nested) { visit(lib.FPDFFormObj_CountObjects(object), (k) => lib.FPDFFormObj_GetObject(object, k), true); continue; }
          if (type !== IMAGE || nested) continue; // a nested picture's place on the page isn't known
          const bounds = objectBounds(object);
          const bitmap = bounds && lib.FPDFImageObj_GetRenderedBitmap(entry.doc, page, object);
          if (!bitmap) continue;
          try {
            const width = lib.FPDFBitmap_GetWidth(bitmap); const height = lib.FPDFBitmap_GetHeight(bitmap);
            const stride = lib.FPDFBitmap_GetStride(bitmap); const start = lib.FPDFBitmap_GetBuffer(bitmap);
            if (lib.FPDFBitmap_GetFormat(bitmap) < 3 || width * height > MAX_PIXELS) continue;
            const alpha = lib.FPDFBitmap_GetFormat(bitmap) === 4;
            const data = new Uint8ClampedArray(width * height * 4);
            for (let y = 0; y < height; y += 1) {
              for (let x = 0; x < width; x += 1) {
                const from = start + y * stride + x * 4; const to = (y * width + x) * 4;
                data[to] = m.HEAPU8[from + 2]; data[to + 1] = m.HEAPU8[from + 1]; data[to + 2] = m.HEAPU8[from];
                data[to + 3] = alpha ? m.HEAPU8[from + 3] : 255;
              }
            }
            const a = userToView(bounds.left, bounds.bottom, geometry); const b = userToView(bounds.right, bounds.top, geometry);
            images.push({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]), width, height, data });
          } finally {
            lib.FPDFBitmap_Destroy(bitmap);
          }
        }
      };
      visit(lib.FPDFPage_CountObjects(page), (i) => lib.FPDFPage_GetObject(page, i), false);
      return images;
    });
  }

  // What is on a page besides text and pictures, for the Styler:
  // `nested`: a picture whose place isn't known, `drawings`: curves, slanted
  // lines or shadings, `marks`: comments and the like, `boxes`: upright lines
  // and boxes ({ x, y, w, h, filled }), `links`: { x, y, w, h, url }.
  function readExtras(entry, index) {
    return withPage(entry, index, (page, geometry) => {
      const out = { nested: false, drawings: false, marks: false, boxes: [], links: [] };
      const toView = (left, bottom, right, top) => {
        const a = userToView(left, bottom, geometry); const b = userToView(right, top, geometry);
        return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
      };
      const visit = (count, get, matrix) => {
        for (let i = 0; i < count; i += 1) {
          const object = get(i);
          const type = lib.FPDFPageObj_GetType(object);
          if (type === TEXT) continue;
          if (type === IMAGE) { if (matrix) out.nested = true; continue; }
          const placed = matrix ? times(objectMatrix(object), matrix) : objectMatrix(object);
          if (type === FORM) visit(lib.FPDFFormObj_CountObjects(object), (k) => lib.FPDFFormObj_GetObject(object, k), placed);
          else if (type !== PATH) out.drawings = true;
          else readPath(object, placed);
        }
      };
      const readPath = (path, matrix) => {
        const [fill, stroke] = withMem(8, (ptr) => { lib.FPDFPath_GetDrawMode(path, ptr, ptr + 4); return [m.HEAP32[ptr >> 2] !== 0, m.HEAP32[(ptr >> 2) + 1] !== 0]; });
        if (!fill && !stroke) return;
        const white = fill && !stroke && withMem(16, (ptr) => lib.FPDFPageObj_GetFillColor(path, ptr, ptr + 4, ptr + 8, ptr + 12) && [0, 1, 2].every((k) => m.HEAPU32[(ptr >> 2) + k] >= 250));
        if (white) return;
        const parts = [];
        const count = lib.FPDFPath_CountSegments(path);
        for (let i = 0; i < count; i += 1) {
          const segment = lib.FPDFPath_GetPathSegment(path, i);
          const type = lib.FPDFPathSegment_GetType(segment); // 0 line, 1 curve, 2 move
          if (type === 1) { out.drawings = true; return; }
          const { left, bottom } = moved(withMem(8, (ptr) => {
            lib.FPDFPathSegment_GetPoint(segment, ptr, ptr + 4);
            return { left: f32(ptr, 0), right: f32(ptr, 0), bottom: f32(ptr, 1), top: f32(ptr, 1) };
          }), matrix);
          if (type === 2 || !parts.length) parts.push([]);
          parts.at(-1).push([left, bottom]);
        }
        for (const points of parts) {
          if (points.length < 2) continue;
          if (points.length > 5 || !points.slice(1).every(([x, y], i) => Math.abs(x - points[i][0]) < 0.05 || Math.abs(y - points[i][1]) < 0.05)) { out.drawings = true; return; }
          const xs = points.map((p) => p[0]); const ys = points.map((p) => p[1]);
          if (out.boxes.length < 5000) out.boxes.push({ ...toView(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)), filled: fill });
        }
      };
      visit(lib.FPDFPage_CountObjects(page), (i) => lib.FPDFPage_GetObject(page, i), null);
      const annotations = lib.FPDFPage_GetAnnotCount(page);
      for (let i = 0; i < annotations; i += 1) {
        const annot = lib.FPDFPage_GetAnnot(page, i);
        if (![LINK, POPUP, WIDGET].includes(lib.FPDFAnnot_GetSubtype(annot))) out.marks = true;
        lib.FPDFPage_CloseAnnot(annot);
      }
      withMem(24, (ptr) => {
        while (out.links.length < 1000 && lib.FPDFLink_Enumerate(page, ptr, ptr + 4)) {
          const link = m.HEAP32[(ptr >> 2) + 1];
          const action = lib.FPDFLink_GetAction(link);
          if (!action || lib.FPDFAction_GetType(action) !== URI_ACTION || !lib.FPDFLink_GetAnnotRect(link, ptr + 8)) continue;
          const url = narrow((buffer, size) => lib.FPDFAction_GetURIPath(entry.doc, action, buffer, size));
          const [left, top, right, bottom] = [2, 3, 4, 5].map((k) => f32(ptr, k));
          out.links.push({ ...toView(left, bottom, right, top), url });
        }
      });
      return out;
    });
  }

  const need = (id) => {
    const entry = docs.get(id);
    if (!entry) throw new PdfError('This PDF is not open.', 'closed');
    return entry;
  };
  const copyOf = (entry) => load(entry.bytes, entry.password);

  const api = {
    // -> { pages: [{ width, height, box, baseRotation }], signatures, encrypted }
    open(id, bytes, password = '') {
      api.close(id);
      const entry = { ...load(bytes, password), bytes, password };
      const pages = [];
      try {
        const count = lib.FPDF_GetPageCount(entry.doc);
        for (let i = 0; i < count; i += 1) pages.push(withPage(entry, i, (_page, geometry) => geometry));
        if (!count) throw new PdfError('This PDF has no pages.', 'format');
      } catch (err) {
        unload(entry);
        throw err;
      }
      // Whoever protected the file may allow reading but not changing it.
      if (lib.EPDF_IsEncrypted(entry.doc) && !(lib.FPDF_GetDocPermissions(entry.doc) & MAY_MODIFY)) {
        unload(entry);
        throw new PdfError(password ? 'That password opens this PDF but doesn’t allow changing it. Enter its owner password.' : 'The author of this PDF doesn’t allow changing it. Enter its owner password to edit it.', 'password');
      }
      docs.set(id, entry);
      return { pages, signatures: lib.FPDF_GetSignatureCount(entry.doc) > 0, encrypted: Boolean(lib.EPDF_IsEncrypted(entry.doc)) };
    },

    close(id) {
      for (const [key, entry] of work) if (entry.source === id) { unload(entry); work.delete(key); }
      const entry = docs.get(id);
      if (entry) { unload(entry); docs.delete(id); }
    },

    // The page as an image, without the text in `erase`. The opened document
    // is never changed: a page with removals is drawn from its own copy.
    render(id, index, { scale = 1, erase = [], forms = false } = {}) {
      if (!erase.length) return renderPage(need(id), index, { scale, forms });
      const key = JSON.stringify([id, index, erase]);
      let entry = work.get(key);
      if (entry) work.delete(key);
      else {
        entry = { ...copyOf(need(id)), source: id };
        try { editPage(entry, index, { erase }); } catch (err) { unload(entry); throw err; }
      }
      work.set(key, entry);
      while (work.size > MAX_WORK_DOCS) {
        const [oldest, old] = work.entries().next().value;
        unload(old);
        work.delete(oldest);
      }
      return renderPage(entry, index, { scale, forms });
    },

    read(id, index) {
      const entry = need(id);
      return withPage(entry, index, (page, geometry) => ({
        chars: readChars(page, geometry),
        fields: readFields(entry, page, geometry),
      }));
    },

    // The nth font of a page (a character's `font.n`), or null when the PDF
    // doesn't contain it. -> { type3, used: [code point…] } or { look, glyphs:
    // [{ code, width, path }] } with the letters the PDF draws in it: PDFium
    // answers for others too, with a letter of some other font.
    font(id, index, n) {
      return withFont(id, index, n, (font, page) => {
        if (lib.FPDFFont_GetIsEmbedded(font) !== 1) return null;
        const type3 = isType3(font);
        const used = new Set();
        const collect = (from) => eachLetter(from, (code, other) => { if (other === font) used.add(code); });
        collect(page);
        if (type3) return { type3, used: [...used] };
        // The same pages every time, so the editor and the export agree.
        const entry = need(id);
        const first = Math.max(0, index - FONT_PAGES / 2);
        const last = Math.min(lib.FPDF_GetPageCount(entry.doc), first + FONT_PAGES);
        for (let i = first; i < last; i += 1) if (i !== index) try { withPage(entry, i, collect); } catch { /* a damaged page */ }
        const look = {
          name: narrow((buffer, size) => lib.FPDFFont_GetBaseFontName(font, buffer, size)),
          flags: lib.FPDFFont_GetFlags(font),
          weight: lib.FPDFFont_GetWeight(font),
        };
        return { type3, look, glyphs: [...used].map((code) => ({ code, width: glyphWidth(font, code), path: glyphPath(font, code) })) };
      });
    },

    // -> the letters' widths in ems, in the order of `codes`
    glyphWidths: (id, index, n, codes) => withFont(id, index, n, (font) => codes.map((code) => glyphWidth(font, code))) || [],

    images: (id, index) => readImages(need(id), index),
    inspect: (id, index) => readExtras(need(id), index),

    // Applies removals and redactions for good and returns the new file,
    // without a password. `edits`: { [pageIndex]: { erase, redact } }. Pages
    // a redaction could not be cut out of exactly come back in `pictures`, to
    // be replaced by the image given for them.
    apply(bytes, password, edits, { flatten = false } = {}) {
      const entry = load(bytes, password);
      const pictures = {};
      try {
        for (const [key, edit] of Object.entries(edits)) {
          const index = Number(key);
          if (!editPage(entry, index, edit)) continue;
          // Taken from the page as it was, with the areas painted over, so
          // everything around them keeps its look.
          const before = load(bytes, password);
          try {
            editPage(before, index, { erase: edit.erase });
            pictures[index] = renderPage(before, index, { scale: 200 / 72, forms: true, black: edit.redact });
          } finally {
            unload(before);
          }
        }
        if (flatten) {
          const count = lib.FPDF_GetPageCount(entry.doc);
          for (let i = 0; i < count; i += 1) withPage(entry, i, (page) => lib.FPDFPage_Flatten(page, 0));
        }
        if (lib.EPDF_IsEncrypted(entry.doc)) lib.EPDF_RemoveEncryption(entry.doc);
        return { bytes: save(entry), pictures };
      } finally {
        unload(entry);
      }
    },

    // Whether text is still readable under the redacted areas of a finished
    // file. `baseRotation`: the rotation the areas were marked at.
    hasTextUnder(bytes, index, rects, baseRotation) {
      const entry = load(bytes);
      try {
        return withPage(entry, index, (page, geometry) => {
          const chars = readChars(page, { ...geometry, baseRotation });
          return chars.some(({ box, c }) => box && c.trim() && rects.some(({ x, y, w, h }) => box[0] < x + w - 0.05 && box[2] > x + 0.05 && box[1] < y + h - 0.05 && box[3] > y + 0.05));
        });
      } finally {
        unload(entry);
      }
    },

    encrypt(bytes, password) {
      const entry = load(bytes);
      try {
        // The owner password is random, so nobody holds a second one.
        const owner = Array.from(crypto.getRandomValues(new Uint8Array(24)), (n) => n.toString(16).padStart(2, '0')).join('');
        if (!lib.EPDF_SetEncryption(entry.doc, password, owner, -4)) throw new PdfError('The password could not be set.', 'encrypt');
        return save(entry);
      } finally {
        unload(entry);
      }
    },

    bytesOf: (id) => need(id).bytes,
    passwordOf: (id) => need(id).password,
  };
  return api;
}
