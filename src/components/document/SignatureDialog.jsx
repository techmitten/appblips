import { useEffect, useRef, useState } from 'react';
import { bundledFonts, familyStack } from '../../lib/document/fonts';
import Modal, { ModalCloseButton } from '../Modal';

// Handwriting that comes with the app (document.css), so it looks the same
// everywhere. `size`: in points. `pen`: how much the thin lines are thickened,
// in ems, to look like ink.
const FONTS = [
  { name: 'Classic', font: 'AppBlips Sign Classic', size: 54, pen: 0.008 },
  { name: 'Everyday', font: 'AppBlips Sign Everyday', size: 38, pen: 0 },
  { name: 'Flowing', font: 'AppBlips Sign Flowing', size: 46, pen: 0.006 },
  { name: 'Quick', font: 'AppBlips Sign Quick', size: 46, pen: 0 },
].map((one) => ({ ...one, family: `"${one.font}", "AppBlips Sign Letters", cursive` }));
// Plain type, in the font of ordinary text in a document.
const PLAIN = [{ font: 'sans' }];
FONTS.push({ name: 'Plain', family: `${familyStack('sans')}, sans-serif`, size: 28, pen: 0, plain: true });
const INKS = ['#111827', '#1d4ed8'];
const SCALE = 3;

// A canvas cut down to what is drawn on it, as a PNG blob, or null when blank.
function trimmed(canvas) {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!data[(y * width + x) * 4 + 3]) continue;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) return Promise.resolve(null);
  const out = document.createElement('canvas');
  out.width = right - left + 1;
  out.height = bottom - top + 1;
  out.getContext('2d').drawImage(canvas, -left, -top);
  return new Promise((resolve) => out.toBlob((blob) => resolve({ blob, width: out.width / SCALE, height: out.height / SCALE }), 'image/png'));
}

// A name written in one of FONTS, with room for all of its loops.
async function written(text, { family, size, pen, plain }, color) {
  const css = `${size * SCALE}px ${family}`;
  // Without it, a font still loading would be left out of the picture.
  await (plain ? bundledFonts(PLAIN) : document.fonts.load(css, text)).catch(() => {});
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  context.font = css;
  const box = context.measureText(text);
  const edge = 4 * SCALE;
  canvas.width = Math.ceil(box.actualBoundingBoxLeft + box.actualBoundingBoxRight) + edge * 2;
  canvas.height = Math.ceil(box.actualBoundingBoxAscent + box.actualBoundingBoxDescent) + edge * 2;
  context.font = css;
  context.fillStyle = color;
  context.strokeStyle = color;
  context.lineJoin = 'round';
  context.lineWidth = pen * size * SCALE;
  const at = [box.actualBoundingBoxLeft + edge, box.actualBoundingBoxAscent + edge];
  context.fillText(text, ...at);
  if (pen) context.strokeText(text, ...at);
  return canvas;
}

function DrawPad({ color, strokes, onStrokes }) {
  const canvasRef = useRef(null);
  const strokeRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = color;
    context.lineWidth = 2.4 * SCALE;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    for (const stroke of strokes) {
      context.beginPath();
      context.moveTo(...stroke[0]);
      stroke.slice(1).forEach((p, i) => {
        const next = stroke[i + 2] || p;
        context.quadraticCurveTo(p[0], p[1], (p[0] + next[0]) / 2, (p[1] + next[1]) / 2);
      });
      if (stroke.length === 1) context.lineTo(stroke[0][0] + 0.1, stroke[0][1]);
      context.stroke();
    }
  }, [color, strokes]);
  const point = (event) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return [((event.clientX - rect.left) / rect.width) * canvasRef.current.width, ((event.clientY - rect.top) / rect.height) * canvasRef.current.height];
  };
  return (
    <canvas
      ref={canvasRef}
      id="doc-signature-canvas"
      className="doc-sign-pad"
      width={420 * SCALE}
      height={150 * SCALE}
      aria-label="Draw your signature here"
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); strokeRef.current = [point(e)]; onStrokes([...strokes, strokeRef.current]); }}
      onPointerMove={(e) => { if (!strokeRef.current) return; strokeRef.current = [...strokeRef.current, point(e)]; onStrokes([...strokes.slice(0, -1), strokeRef.current]); }}
      onPointerUp={() => { strokeRef.current = null; }}
      onPointerCancel={() => { strokeRef.current = null; }}
    />
  );
}

// Makes a signature picture by drawing, typing or picking one.
// `onDone({ blob, width, height })` in points.
export default function SignatureDialog({ onDone, onPickImage, onClose }) {
  const [tab, setTab] = useState('draw');
  const [color, setColor] = useState(INKS[0]);
  const [strokes, setStrokes] = useState([]);
  const [typed, setTyped] = useState('');
  const [font, setFont] = useState(FONTS[0]);
  useEffect(() => {
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => { bundledFonts(PLAIN).catch(() => {}); }, []);

  const finish = async () => {
    const canvas = tab === 'type' ? await written(typed.trim(), font, color) : document.getElementById('doc-signature-canvas');
    const picture = await trimmed(canvas);
    if (picture) onDone(picture);
  };
  const ready = tab === 'draw' ? strokes.length > 0 : Boolean(typed.trim());

  return (
    <Modal cardProps={{ role: 'dialog', 'aria-modal': true, 'aria-label': 'Add a signature' }}>
      <div className="doc-dialog">
        <header><h2>Add a signature</h2><ModalCloseButton onClick={onClose} /></header>
        <div className="doc-tabs" role="tablist">
          {[['draw', 'Draw'], ['type', 'Type']].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>)}
          <button type="button" role="tab" aria-selected={false} onClick={onPickImage}>Use a picture</button>
        </div>
        {tab === 'draw' ? <DrawPad color={color} strokes={strokes} onStrokes={setStrokes} /> : (
          <div className="doc-sign-type">
            <input type="text" value={typed} maxLength={80} placeholder="Your name" aria-label="Your name" autoFocus onChange={(e) => setTyped(e.target.value)} />
            {FONTS.map((one) => <button key={one.name} type="button" aria-pressed={font === one} aria-label={`${one.name} style`} title={one.name} style={{ fontFamily: one.family, fontSize: `${one.size * 0.65}px`, WebkitTextStroke: one.pen ? `${one.pen}em` : undefined, color }} onClick={() => setFont(one)}>{typed || 'Your name'}</button>)}
          </div>
        )}
        <div className="doc-sign-row">
          {INKS.map((ink) => <button key={ink} type="button" className="doc-swatch" style={{ background: ink }} aria-label={ink === INKS[0] ? 'Black' : 'Blue'} aria-pressed={color === ink} onClick={() => setColor(ink)} />)}
          {tab === 'draw' && strokes.length > 0 && <button type="button" className="doc-small-btn" onClick={() => setStrokes([])}>Clear</button>}
        </div>
        <p className="doc-note">This places a picture of your signature on the page. It is not a certificate-based digital signature.</p>
        <footer>
          <button type="button" className="doc-small-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="doc-small-btn is-primary" disabled={!ready} onClick={finish}>Place signature</button>
        </footer>
      </div>
    </Modal>
  );
}
