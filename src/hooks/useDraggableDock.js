import { useCallback, useEffect, useRef, useState } from 'react';
import { DOCK_ORIGIN, DOCK_KEY_STEP, clampDockOffset, isDockMoved } from '../lib/dockPosition';

// Lets the user drag the floating click-to-edit dock (PreviewPane) by its
// grip, so it can be moved off whatever part of the page it covers (a footer
// line, say). The offset lives here, in the pane, so the dock stays where it
// was put while the selection changes and when the next edit opens it; it
// resets with a double-click (or Home) on the grip.
//
// The dock is kept inside the visible canvas: below the pane's toolbar and
// inside the pane, with a small gap. Pointer capture keeps the drag going
// while the pointer is over the preview frame, and the grip never takes
// focus from the page, so a text edit in progress stays open.
export function useDraggableDock(paneEl, enabled) {
  const [offset, setOffset] = useState(DOCK_ORIGIN);
  const [dragging, setDragging] = useState(false);
  const [dock, setDock] = useState(null);
  const dragRef = useRef(null);

  // The visible canvas, in viewport pixels: the pane below its toolbar.
  const boundsFor = useCallback(() => {
    if (!paneEl) return null;
    const pane = paneEl.getBoundingClientRect();
    const header = paneEl.querySelector('.preview-pane-header');
    const top = header ? header.getBoundingClientRect().bottom : pane.top;
    return { left: pane.left, right: pane.right, top, bottom: pane.bottom };
  }, [paneEl]);

  // The dock's box including its grip, which sits above the pill.
  const rectFor = useCallback((node) => {
    const rect = node.getBoundingClientRect();
    const grip = node.querySelector('.element-bar-dock-grip');
    const top = grip ? Math.min(rect.top, grip.getBoundingClientRect().top) : rect.top;
    return { left: rect.left, top, width: rect.width, height: rect.bottom - top };
  }, []);

  // Moves the dock to move(current offset), kept on the canvas.
  const moveBy = useCallback((move) => {
    setOffset((prev) => {
      if (!dock) return prev;
      const wanted = move(prev);
      if (!isDockMoved(wanted)) return isDockMoved(prev) ? DOCK_ORIGIN : prev;
      const next = clampDockOffset(wanted, rectFor(dock), prev, boundsFor());
      return next.x === prev.x && next.y === prev.y ? prev : next;
    });
  }, [dock, rectFor, boundsFor]);

  // Keep a moved dock on the canvas when the pane is resized or the dock
  // comes back after the pane changed size.
  useEffect(() => {
    if (!enabled || !dock || !paneEl) return undefined;
    const reclamp = () => moveBy((prev) => prev);
    if (typeof ResizeObserver === 'undefined') {
      reclamp();
      return undefined;
    }
    // Also fires once on observe, which covers the dock coming back.
    const observer = new ResizeObserver(reclamp);
    observer.observe(paneEl);
    return () => observer.disconnect();
  }, [enabled, dock, paneEl, moveBy]);

  const onPointerDown = (e) => {
    if (!enabled || !dock || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      start: offset,
      rect: rectFor(dock),
      bounds: boundsFor(),
    };
    setDragging(true);
  };

  const onPointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    const wanted = { x: drag.start.x + e.clientX - drag.startX, y: drag.start.y + e.clientY - drag.startY };
    setOffset(clampDockOffset(wanted, drag.rect, drag.start, drag.bounds));
  };

  const endDrag = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    dragRef.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    setDragging(false);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Home') { e.preventDefault(); setOffset(DOCK_ORIGIN); return; }
    const step = e.shiftKey ? DOCK_KEY_STEP * 3 : DOCK_KEY_STEP;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    moveBy((prev) => ({ x: prev.x + move[0], y: prev.y + move[1] }));
  };

  const gripProps = {
    // Pressing the grip must not move focus out of the page being edited.
    onMouseDown: (e) => e.preventDefault(),
    onPointerDown,
    onPointerMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
    onDoubleClick: () => setOffset(DOCK_ORIGIN),
    onKeyDown,
  };

  const style = enabled && isDockMoved(offset)
    ? { '--dock-x': `${offset.x}px`, '--dock-y': `${offset.y}px` }
    : undefined;

  return { attach: setDock, gripProps, style, dragging: enabled && dragging, moved: enabled && isDockMoved(offset) };
}
