// Run: node --test testing/testDockPosition.js
// Where the floating click-to-edit dock may be dragged (lib/dockPosition.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { clampDockOffset, isDockMoved, DOCK_ORIGIN, DOCK_EDGE_GAP } from '../src/lib/dockPosition.js';

// A 1000x700 canvas starting at (100, 60), and a 600x60 dock drawn centred
// near its bottom with no offset.
const bounds = { left: 100, right: 1100, top: 60, bottom: 760 };
const rect = { left: 300, top: 680, width: 600, height: 60 };

test('a move inside the canvas is kept as is', () => {
  assert.deepEqual(clampDockOffset({ x: -50, y: -300 }, rect, DOCK_ORIGIN, bounds), { x: -50, y: -300 });
});

test('the dock stops a small gap from every edge', () => {
  const far = clampDockOffset({ x: -5000, y: -5000 }, rect, DOCK_ORIGIN, bounds);
  assert.equal(rect.left + far.x, bounds.left + DOCK_EDGE_GAP);
  assert.equal(rect.top + far.y, bounds.top + DOCK_EDGE_GAP);
  const near = clampDockOffset({ x: 5000, y: 5000 }, rect, DOCK_ORIGIN, bounds);
  assert.equal(rect.left + near.x + rect.width, bounds.right - DOCK_EDGE_GAP);
  assert.equal(rect.top + near.y + rect.height, bounds.bottom - DOCK_EDGE_GAP);
});

test('an already moved dock is measured from its default spot', () => {
  const current = { x: 100, y: -200 };
  const moved = { ...rect, left: rect.left + current.x, top: rect.top + current.y };
  assert.deepEqual(clampDockOffset({ x: 120, y: -220 }, moved, current, bounds), { x: 120, y: -220 });
  assert.deepEqual(clampDockOffset({ x: 5000, y: 0 }, moved, current, bounds).x, bounds.right - DOCK_EDGE_GAP - rect.width - rect.left);
});

test('a dock wider than the canvas stays centred instead of jumping aside', () => {
  const wide = { left: 50, top: 680, width: 1200, height: 60 };
  assert.equal(clampDockOffset({ x: 300, y: 0 }, wide, DOCK_ORIGIN, bounds).x, 0);
});

test('missing measurements leave the dock at its default spot', () => {
  assert.deepEqual(clampDockOffset({ x: 10, y: 10 }, null, DOCK_ORIGIN, bounds), DOCK_ORIGIN);
  assert.deepEqual(clampDockOffset({ x: 10, y: 10 }, rect, DOCK_ORIGIN, null), DOCK_ORIGIN);
});

test('isDockMoved', () => {
  assert.equal(isDockMoved(DOCK_ORIGIN), false);
  assert.equal(isDockMoved({ x: 0, y: -4 }), true);
});
