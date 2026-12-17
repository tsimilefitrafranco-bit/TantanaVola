import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampPanOffset,
  clampZoom,
  computePinchScale,
  getPointerDistance,
  scalePanForZoom,
  stepZoom,
  wheelZoom,
} from './imageViewerMath';

test('clampZoom bounds scale between MIN_ZOOM and MAX_ZOOM and handles non-finite inputs', () => {
  assert.equal(clampZoom(0.2), MIN_ZOOM);
  assert.equal(clampZoom(1), 1);
  assert.equal(clampZoom(2.5), 2.5);
  assert.equal(clampZoom(10), MAX_ZOOM);
  assert.equal(clampZoom(Number.NaN), MIN_ZOOM);
});

test('stepZoom increments and decrements cleanly within bounds', () => {
  assert.equal(stepZoom(1, 'in'), 1.5);
  assert.equal(stepZoom(1.5, 'in'), 2);
  assert.equal(stepZoom(MAX_ZOOM, 'in'), MAX_ZOOM);
  assert.equal(stepZoom(2, 'out'), 1.5);
  assert.equal(stepZoom(1, 'out'), MIN_ZOOM);
});

test('wheelZoom zooms in on negative deltaY and out on positive deltaY', () => {
  const zoomedIn = wheelZoom(1, -120);
  assert.ok(zoomedIn > 1 && zoomedIn <= MAX_ZOOM);

  const zoomedOut = wheelZoom(2, 120);
  assert.ok(zoomedOut < 2 && zoomedOut >= MIN_ZOOM);

  assert.equal(wheelZoom(1.5, 0), 1.5);
});

test('getPointerDistance and computePinchScale calculate two-finger pinch correctly', () => {
  const dist = getPointerDistance({ x: 0, y: 0 }, { x: 30, y: 40 });
  assert.equal(dist, 50);

  assert.equal(computePinchScale(100, 200, 1), 2);
  assert.equal(computePinchScale(200, 100, 2), 1);
  assert.equal(computePinchScale(100, 50, 1), MIN_ZOOM);
  assert.equal(computePinchScale(100, 600, 1), MAX_ZOOM);
  assert.equal(computePinchScale(0, 100, 1.5), 1.5);
});

test('clampPanOffset resets to origin at 1x and clamps inside zoomed bounds', () => {
  const viewport = { width: 1000, height: 700 };
  const content = { width: 900, height: 600 };

  assert.deepEqual(clampPanOffset({ x: 120, y: -80 }, 1, viewport, content), {
    x: 0,
    y: 0,
  });

  // At 2x: scaled is 1800 x 1200 -> overflow is 800w, 500h -> maxX = 400 + 24 = 424, maxY = 250 + 24 = 274
  const clamped = clampPanOffset({ x: 999, y: -999 }, 2, viewport, content);
  assert.equal(clamped.x, 424);
  assert.equal(clamped.y, -274);
});

test('scalePanForZoom preserves proportional pan and re-centers at MIN_ZOOM', () => {
  const viewport = { width: 1000, height: 700 };
  const content = { width: 900, height: 600 };

  const scaledUp = scalePanForZoom({ x: 100, y: -50 }, 1.5, 3, viewport, content);
  assert.deepEqual(scaledUp, { x: 200, y: -100 });

  const resetToOne = scalePanForZoom({ x: 200, y: -100 }, 3, 1, viewport, content);
  assert.deepEqual(resetToOne, { x: 0, y: 0 });
});
