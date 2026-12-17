import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus, RotateCcw, X } from 'lucide-react';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  Point,
  Size,
  clampPanOffset,
  computePinchScale,
  getPointerDistance,
  scalePanForZoom,
  stepZoom,
  wheelZoom,
} from '../lib/imageViewerMath';

interface ImageLightboxProps {
  isOpen: boolean;
  src: string;
  alt: string;
  title?: string;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  isOpen,
  src,
  alt,
  title,
  onClose,
}) => {
  const [scale, setScale] = useState<number>(MIN_ZOOM);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [isInteracting, setIsInteracting] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const scaleRef = useRef(scale);
  const panRef = useRef(pan);
  scaleRef.current = scale;
  panRef.current = pan;

  const activePointersRef = useRef<Map<number, Point>>(new Map());
  const dragStartPointerRef = useRef<Point | null>(null);
  const dragStartPanRef = useRef<Point>({ x: 0, y: 0 });
  const pinchStartDistanceRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(MIN_ZOOM);
  const didDragRef = useRef(false);

  const getBounds = useCallback((): { viewport: Size; content: Size } => {
    const stage = stageRef.current;
    const img = imgRef.current;
    return {
      viewport: stage
        ? { width: stage.clientWidth, height: stage.clientHeight }
        : { width: 0, height: 0 },
      content: img
        ? { width: img.clientWidth, height: img.clientHeight }
        : { width: 0, height: 0 },
    };
  }, []);

  const applyScale = useCallback(
    (nextScale: number) => {
      const oldScale = scaleRef.current;
      const { viewport, content } = getBounds();
      const nextPan = scalePanForZoom(
        panRef.current,
        oldScale,
        nextScale,
        viewport,
        content,
      );
      setScale(nextScale);
      setPan(nextPan);
    },
    [getBounds],
  );

  const handleReset = useCallback(() => {
    setScale(MIN_ZOOM);
    setPan({ x: 0, y: 0 });
  }, []);

  // Reset zoom/pan and manage focus + body scroll lock when opened/closed
  useEffect(() => {
    if (!isOpen) return;

    setScale(MIN_ZOOM);
    setPan({ x: 0, y: 0 });
    activePointersRef.current.clear();
    dragStartPointerRef.current = null;
    pinchStartDistanceRef.current = null;
    didDragRef.current = false;

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 20);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        applyScale(stepZoom(scaleRef.current, 'in'));
      } else if (e.key === '-') {
        e.preventDefault();
        applyScale(stepZoom(scaleRef.current, 'out'));
      } else if (e.key === '0') {
        e.preventDefault();
        handleReset();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus?.();
    };
  }, [isOpen, src, onClose, applyScale, handleReset]);

  // Attach non-passive wheel listener to allow smooth zooming without scrolling page
  useEffect(() => {
    const stage = stageRef.current;
    if (!isOpen || !stage) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const nextScale = wheelZoom(scaleRef.current, e.deltaY);
      applyScale(nextScale);
    };

    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      stage.removeEventListener('wheel', onWheel);
    };
  }, [isOpen, applyScale]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const stage = stageRef.current;
    if (stage && stage.setPointerCapture) {
      try {
        stage.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported for synthetic pointers
      }
    }

    const pt = { x: e.clientX, y: e.clientY };
    activePointersRef.current.set(e.pointerId, pt);
    setIsInteracting(true);

    if (activePointersRef.current.size === 1) {
      dragStartPointerRef.current = pt;
      dragStartPanRef.current = panRef.current;
      pinchStartDistanceRef.current = null;
      didDragRef.current = false;
    } else if (activePointersRef.current.size === 2) {
      const points = Array.from(activePointersRef.current.values());
      pinchStartDistanceRef.current = getPointerDistance(points[0], points[1]);
      pinchStartScaleRef.current = scaleRef.current;
      dragStartPointerRef.current = null;
      didDragRef.current = true;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    e.stopPropagation();

    const pt = { x: e.clientX, y: e.clientY };
    activePointersRef.current.set(e.pointerId, pt);

    if (
      activePointersRef.current.size === 2 &&
      pinchStartDistanceRef.current !== null
    ) {
      const points = Array.from(activePointersRef.current.values());
      const dist = getPointerDistance(points[0], points[1]);
      const nextScale = computePinchScale(
        pinchStartDistanceRef.current,
        dist,
        pinchStartScaleRef.current,
      );
      applyScale(nextScale);
      didDragRef.current = true;
      return;
    }

    if (
      activePointersRef.current.size === 1 &&
      dragStartPointerRef.current !== null
    ) {
      const dx = pt.x - dragStartPointerRef.current.x;
      const dy = pt.y - dragStartPointerRef.current.y;
      if (Math.hypot(dx, dy) > 4) {
        didDragRef.current = true;
      }

      if (scaleRef.current > MIN_ZOOM) {
        const { viewport, content } = getBounds();
        const nextPan = clampPanOffset(
          {
            x: dragStartPanRef.current.x + dx,
            y: dragStartPanRef.current.y + dy,
          },
          scaleRef.current,
          viewport,
          content,
        );
        setPan(nextPan);
      }
    }
  };

  const endPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    e.stopPropagation();

    const stage = stageRef.current;
    if (stage && stage.hasPointerCapture && stage.hasPointerCapture(e.pointerId)) {
      try {
        stage.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }

    activePointersRef.current.delete(e.pointerId);

    if (activePointersRef.current.size === 1) {
      const remaining = Array.from(activePointersRef.current.values())[0];
      dragStartPointerRef.current = remaining;
      dragStartPanRef.current = panRef.current;
      pinchStartDistanceRef.current = null;
    } else if (activePointersRef.current.size === 0) {
      dragStartPointerRef.current = null;
      pinchStartDistanceRef.current = null;
      setIsInteracting(false);
    }
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    if (e.target === stageRef.current) {
      onClose();
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLImageElement>) => {
    e.stopPropagation();
    if (scale > MIN_ZOOM) {
      handleReset();
    } else {
      applyScale(2);
    }
  };

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const zoomPercent = Math.round(scale * 100);
  const canZoomIn = scale < MAX_ZOOM;
  const canZoomOut = scale > MIN_ZOOM;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title ? `Sary lehibe: ${title}` : 'Hijery sary lehibe'}
      data-testid="image-lightbox"
      data-zoom={zoomPercent}
      data-pan-x={Math.round(pan.x)}
      data-pan-y={Math.round(pan.y)}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[100] flex flex-col bg-slate-950/92 backdrop-blur-sm select-none"
    >
      {/* Top Bar: Title + Close (X) Button */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-20 flex items-center justify-between gap-3 border-b border-white/10 bg-slate-950/75 px-3 py-2.5 sm:px-5 sm:py-3"
      >
        <div className="min-w-0">
          {title && (
            <p className="truncate text-sm sm:text-base font-semibold text-white">
              {title}
            </p>
          )}
          <p className="text-[11px] sm:text-xs text-slate-300">
            Ampiasao ny + / −, ny kodiarana na rantsantanana hanalehibeazana, ary tariho hijerena ny antsipiriany.
          </p>
        </div>

        <button
          ref={closeBtnRef}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          aria-label="Hikatona ny fijerena sary"
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10 px-3 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
        >
          <X className="h-5 w-5" />
          <span className="ml-1.5 hidden sm:inline text-xs font-semibold">
            Hikatona
          </span>
        </button>
      </div>

      {/* Interactive Zoom & Pan Stage */}
      <div
        ref={stageRef}
        data-testid="image-lightbox-stage"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onClick={handleStageClick}
        className={`relative flex-1 flex items-center justify-center overflow-hidden touch-none p-3 sm:p-6 ${
          scale > MIN_ZOOM
            ? isInteracting
              ? 'cursor-grabbing'
              : 'cursor-grab'
            : 'cursor-default'
        }`}
      >
        <div
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
            transition: isInteracting
              ? 'none'
              : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
            transformOrigin: 'center center',
            willChange: 'transform',
          }}
          className="flex items-center justify-center"
        >
          <img
            ref={imgRef}
            src={src}
            alt={alt}
            draggable={false}
            referrerPolicy="no-referrer"
            onDoubleClick={handleDoubleClick}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-10.5rem)] max-w-[94vw] sm:max-w-[90vw] w-auto h-auto rounded-lg object-contain shadow-2xl ring-1 ring-white/15"
          />
        </div>
      </div>

      {/* Bottom Zoom Controls Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-20 flex items-center justify-center px-3 pb-4 pt-2 sm:pb-5"
      >
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-900/95 p-1.5 shadow-xl backdrop-blur-md">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              applyScale(stepZoom(scale, 'out'));
            }}
            disabled={!canZoomOut}
            aria-label="Hampihena ny haben’ny sary (−)"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-white transition-colors hover:bg-white/15 disabled:opacity-35 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
          >
            <Minus className="h-5 w-5" />
          </button>

          <span
            aria-live="polite"
            className="min-w-[58px] text-center font-mono text-xs sm:text-sm font-semibold tabular-nums text-white"
          >
            {zoomPercent}%
          </span>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              applyScale(stepZoom(scale, 'in'));
            }}
            disabled={!canZoomIn}
            aria-label="Hanalehibe ny sary (+)"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-white transition-colors hover:bg-white/15 disabled:opacity-35 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
          >
            <Plus className="h-5 w-5" />
          </button>

          {scale > MIN_ZOOM && (
            <>
              <div className="h-6 w-px bg-white/15 mx-0.5" aria-hidden="true" />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleReset();
                }}
                aria-label="Hamerina ny sary amin’ny habe voalohany"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
              >
                <RotateCcw className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">100%</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
