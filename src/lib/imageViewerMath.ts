export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const ZOOM_STEP = 0.5;

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export function clampZoom(
  scale: number,
  min: number = MIN_ZOOM,
  max: number = MAX_ZOOM,
): number {
  if (!Number.isFinite(scale)) return min;
  const clamped = Math.min(max, Math.max(min, scale));
  return Math.round(clamped * 100) / 100;
}

export function stepZoom(
  currentScale: number,
  direction: 'in' | 'out',
  step: number = ZOOM_STEP,
): number {
  const safeCurrent = clampZoom(currentScale);
  const delta = direction === 'in' ? step : -step;
  return clampZoom(safeCurrent + delta);
}

export function wheelZoom(
  currentScale: number,
  deltaY: number,
  sensitivity: number = 0.0018,
): number {
  const safeCurrent = clampZoom(currentScale);
  if (!Number.isFinite(deltaY) || deltaY === 0) return safeCurrent;
  // Cap single wheel event delta so high-velocity trackpad events remain controllable
  const boundedDelta = Math.max(-240, Math.min(240, deltaY));
  const next = safeCurrent * Math.exp(-boundedDelta * sensitivity);
  return clampZoom(next);
}

export function getPointerDistance(p1: Point, p2: Point): number {
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

export function computePinchScale(
  startDistance: number,
  currentDistance: number,
  startScale: number,
): number {
  const safeStartScale = clampZoom(startScale);
  if (
    !Number.isFinite(startDistance) ||
    !Number.isFinite(currentDistance) ||
    startDistance <= 0 ||
    currentDistance <= 0
  ) {
    return safeStartScale;
  }
  return clampZoom(safeStartScale * (currentDistance / startDistance));
}

export function clampPanOffset(
  offset: Point,
  scale: number,
  viewportSize: Size,
  contentSize: Size,
): Point {
  const safeScale = clampZoom(scale);
  if (safeScale <= MIN_ZOOM) {
    return { x: 0, y: 0 };
  }

  const safeX = Number.isFinite(offset.x) ? offset.x : 0;
  const safeY = Number.isFinite(offset.y) ? offset.y : 0;

  if (
    viewportSize.width <= 0 ||
    viewportSize.height <= 0 ||
    contentSize.width <= 0 ||
    contentSize.height <= 0
  ) {
    return { x: safeX, y: safeY };
  }

  const scaledWidth = contentSize.width * safeScale;
  const scaledHeight = contentSize.height * safeScale;

  // Allow panning whenever scaled image exceeds the viewport, plus a small 24px breathing margin
  const maxX = Math.max(0, (scaledWidth - viewportSize.width) / 2 + 24 * (safeScale > 1 ? 1 : 0));
  const maxY = Math.max(0, (scaledHeight - viewportSize.height) / 2 + 24 * (safeScale > 1 ? 1 : 0));

  const effectiveMaxX = scaledWidth > viewportSize.width ? maxX : 0;
  const effectiveMaxY = scaledHeight > viewportSize.height ? maxY : 0;

  return {
    x: Math.round(Math.min(effectiveMaxX, Math.max(-effectiveMaxX, safeX)) * 10) / 10,
    y: Math.round(Math.min(effectiveMaxY, Math.max(-effectiveMaxY, safeY)) * 10) / 10,
  };
}

export function scalePanForZoom(
  currentOffset: Point,
  oldScale: number,
  newScale: number,
  viewportSize: Size,
  contentSize: Size,
): Point {
  const safeOld = clampZoom(oldScale);
  const safeNew = clampZoom(newScale);
  if (safeNew <= MIN_ZOOM) {
    return { x: 0, y: 0 };
  }
  const ratio = safeNew / safeOld;
  return clampPanOffset(
    {
      x: currentOffset.x * ratio,
      y: currentOffset.y * ratio,
    },
    safeNew,
    viewportSize,
    contentSize,
  );
}
