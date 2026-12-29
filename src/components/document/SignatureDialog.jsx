import { useEffect, useRef, useState } from 'react';
import Modal, { ModalCloseButton } from '../Modal';

const FONTS = ['"Snell Roundhand", "Segoe Script", "Brush Script MT", "Apple Chancery", cursive', '"Bradley Hand", "Segoe Print", "Comic Sans MS", cursive', 'Georgia, "Times New Roman", serif'];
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

  const finish = async () => {
    let canvas = document.getElementById('doc-signature-canvas');
    if (tab === 'type') {
      canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      const css = `${40 * SCALE}px ${font}`;
      context.font = css;
      canvas.width = Math.ceil(context.measureText(typed).width) + 60 * SCALE;
      canvas.height = 110 * SCALE;
      context.font = css;
      context.fillStyle = color;
      context.fillText(typed, 30 * SCALE, 68 * SCALE);
    }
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
            {FONTS.map((family) => <button key={family} type="button" aria-pressed={font === family} style={{ fontFamily: family, color }} onClick={() => setFont(family)}>{typed || 'Your name'}</button>)}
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
