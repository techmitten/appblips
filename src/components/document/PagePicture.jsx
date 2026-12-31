import { useEffect, useRef, useState } from 'react';
import { OpShape } from './OpsLayer';
import { useFontsVersion } from './useFontsVersion';

// A page as a picture, with everything on it, drawn once it comes near the
// view. `scale`: screen pixels per point.
export default function PagePicture({ page, doc, engine, images, scale, sharpness = 2 }) {
  useFontsVersion();
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  const [near, setNear] = useState(false);
  const ops = near ? doc.ops.filter((op) => op.pageId === page.id) : [];
  const erase = JSON.stringify(ops.filter((op) => op.replaces).flatMap((op) => op.replaces.ranges));
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setNear(true); }, { rootMargin: '300px' });
    observer.observe(hostRef.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!near || !page.sourceId) return undefined;
    let stale = false;
    engine().render(page.sourceId, page.index, { scale: scale * sharpness, forms: true, erase: JSON.parse(erase) }).then(({ width, height, data }) => {
      const canvas = canvasRef.current;
      if (stale || !canvas) return;
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
      canvas.dataset.ready = 'true';
    }).catch(() => { /* the page itself shows the error */ });
    return () => { stale = true; };
  }, [near, engine, page.sourceId, page.index, scale, sharpness, erase]);
  const sideways = page.rotation % 180 !== 0;
  const w = page.width * scale; const h = page.height * scale;
  return (
    <span ref={hostRef} className="doc-thumb-page" style={{ width: sideways ? h : w, height: sideways ? w : h }}>
      <span style={{ width: w, height: h, transform: `translate(-50%, -50%) rotate(${page.rotation}deg)` }}>
        <canvas ref={canvasRef} />
        <svg viewBox={`0 0 ${page.width} ${page.height}`}>{ops.map((op) => <OpShape key={op.id} op={op} images={images} />)}</svg>
      </span>
    </span>
  );
}
