import { useLayoutEffect, useRef } from 'react';
import { pageCss } from '../../lib/document/stylerHtml';

// One page of a Styler design (stylerHtml.js), in a shadow tree of its own so
// its stylesheet and the app's don't touch. `scale`: screen pixels per point.
export default function DesignPage({ page, css, scale }) {
  const ref = useRef(null);
  const { html, width, height } = page;
  useLayoutEffect(() => {
    const host = ref.current;
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = pageCss(css, { width, height });
    const box = document.createElement('div');
    box.innerHTML = html; // built from text nodes by layOutDesign
    root.replaceChildren(style, box);
  }, [css, html, width, height]);
  return (
    <span className="doc-thumb-page" style={{ width: width * scale, height: height * scale }}>
      <span className="doc-design-page" ref={ref} style={{ width, height, transform: `scale(${scale})` }} />
    </span>
  );
}
