import { arrowWings, lineEnds } from '../../lib/document/shapes';
import { fontCss, loadFont, measureText } from '../../lib/document/fonts';
import { layoutText } from '../../lib/document/opLayout';

const turn = (op) => (op.angle ? `rotate(${op.angle} ${op.x + op.w / 2} ${op.y + op.h / 2})` : undefined);

function TextOp({ op }) {
  loadFont(op);
  return (
    <g transform={turn(op)} style={{ fontSize: op.size, letterSpacing: (op.spacing || 0) * op.size, whiteSpace: 'pre' }}>
      {layoutText(op, measureText).lines.map((line, i) => (
        <text key={i} y={op.y + line.baseline}>
          {line.parts.map((part, k) => <tspan key={k} x={op.x + line.x + part.x} fill={part.style.color} style={fontCss(part.style)}>{part.text}</tspan>)}
        </text>
      ))}
    </g>
  );
}

function ShapeOp({ op }) {
  const common = { fill: op.fill || 'none', stroke: op.stroke || 'none', strokeWidth: op.strokeWidth, opacity: op.opacity };
  if (op.shape === 'rect') return <rect x={op.x} y={op.y} width={op.w} height={op.h} transform={turn(op)} {...common} />;
  if (op.shape === 'ellipse') return <ellipse cx={op.x + op.w / 2} cy={op.y + op.h / 2} rx={op.w / 2} ry={op.h / 2} transform={turn(op)} {...common} />;
  const [from, to] = lineEnds(op);
  const lines = [[from, to], ...(op.shape === 'arrow' ? arrowWings(from, to, op.strokeWidth).map((wing) => [to, wing]) : [])];
  return (
    <g transform={turn(op)} stroke={op.stroke || '#000000'} strokeWidth={op.strokeWidth} strokeLinecap="round" opacity={op.opacity}>
      {lines.map(([a, b], i) => <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />)}
    </g>
  );
}

// One edit as it will look in the finished PDF. `images`: { [hash]: url }.
export function OpShape({ op, images }) {
  if (op.type === 'text') return <TextOp op={op} />;
  if (op.type === 'shape') return <ShapeOp op={op} />;
  if (op.type === 'image') return images[op.hash] ? <image href={images[op.hash]} x={op.x} y={op.y} width={op.w} height={op.h} opacity={op.opacity} preserveAspectRatio="none" transform={turn(op)} /> : null;
  if (op.type === 'highlight') return <g style={{ mixBlendMode: 'multiply' }} fill={op.color}>{op.rects.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} />)}</g>;
  if (op.type === 'ink') {
    return (
      <g fill="none" stroke={op.color} strokeWidth={op.width} strokeLinecap="round" strokeLinejoin="round">
        {op.strokes.map((stroke, i) => <polyline key={i} points={(stroke.length === 1 ? [stroke[0], [stroke[0][0] + 0.01, stroke[0][1]]] : stroke).map((p) => p.join(',')).join(' ')} />)}
      </g>
    );
  }
  if (op.type === 'redact') return <g className="doc-redact">{op.rects.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} />)}</g>;
  if (op.type === 'link') return <rect className="doc-link-area" x={op.x} y={op.y} width={op.w} height={op.h} />;
  if (op.type === 'field') {
    const size = Math.max(6, Math.min(12, op.h * 0.6));
    const label = op.kind === 'checkbox' ? '' : op.value || op.name;
    return (
      <g>
        <rect className="doc-field-area" x={op.x} y={op.y} width={op.w} height={op.h} />
        {op.kind === 'checkbox' && op.value && <polyline points={`${op.x + op.w * 0.22},${op.y + op.h * 0.52} ${op.x + op.w * 0.42},${op.y + op.h * 0.73} ${op.x + op.w * 0.8},${op.y + op.h * 0.27}`} fill="none" stroke="#111827" strokeWidth={Math.max(1, op.w * 0.1)} />}
        {label && <svg x={op.x} y={op.y} width={op.w} height={op.h}><text x={3} y={op.multiline ? size + 3 : op.h / 2 + size * 0.35} fontSize={size} fill={op.value ? '#111827' : '#6b7280'} fontFamily="sans-serif">{label}{op.kind === 'dropdown' ? ' ▾' : ''}</text></svg>}
      </g>
    );
  }
  return null;
}
