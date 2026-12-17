import { useEffect, useRef } from 'react';
import { computeFormScrollTop, findFirstFocusableInput } from '../lib/formFocus';

export interface UseFormAutoScrollFocusOptions {
  /** Set true for modal overlay forms so the background page does not scroll. */
  isModal?: boolean;
  /** Skip automatic window scrolling while still focusing the first input. */
  skipScroll?: boolean;
  /** Only scroll when the form top or first input is outside the comfortable visible area. */
  onlyScrollIfNeeded?: boolean;
  /** Extra top clearance below sticky headers (px). */
  topMargin?: number;
}

export function getStickyHeaderHeight(): number {
  if (typeof document === 'undefined') return 0;
  const stickyHeader = document.querySelector<HTMLElement>('header.sticky, [data-sticky-header="true"]');
  if (!stickyHeader) return 0;
  const rect = stickyHeader.getBoundingClientRect();
  // Only subtract if header actually sits pinned near the top of viewport
  if (rect.height > 0 && rect.top <= 4) {
    return Math.ceil(rect.height);
  }
  return 0;
}

export function scrollToAndFocusForm(
  formEl: HTMLFormElement | null,
  options: UseFormAutoScrollFocusOptions = {}
): void {
  if (!formEl || typeof window === 'undefined') return;

  const firstInput = findFirstFocusableInput(formEl);

  const isFixedOverlay = Boolean(options.isModal || formEl.closest('.fixed'));
  if (!options.skipScroll && !isFixedOverlay) {
    const formRect = formEl.getBoundingClientRect();
    const inputRect = firstInput ? firstInput.getBoundingClientRect() : null;
    const headerHeight = getStickyHeaderHeight();
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 1024;
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 768;

    let shouldSkip = false;
    if (options.onlyScrollIfNeeded) {
      const safeCeiling =
        viewportWidth < 1024 ? Math.round(viewportHeight * 0.5) : Math.round(viewportHeight * 0.78);
      const formTopVisible = formRect.top >= headerHeight + 4;
      const inputVisible =
        !inputRect || (inputRect.top >= headerHeight + 4 && inputRect.bottom <= safeCeiling);
      shouldSkip = formTopVisible && inputVisible;
    }

    if (!shouldSkip) {
      const targetTop = computeFormScrollTop({
        currentScrollY: window.scrollY || window.pageYOffset || 0,
        formTop: formRect.top,
        formHeight: formRect.height,
        firstInputTop: inputRect ? inputRect.top : null,
        firstInputHeight: inputRect ? inputRect.height : 44,
        headerHeight,
        viewportWidth,
        viewportHeight,
        topMargin: options.topMargin ?? 14,
      });

      if (targetTop !== null) {
        const prefersReducedMotion =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({
          top: targetTop,
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      }
    }
  }

  if (firstInput) {
    try {
      firstInput.focus({ preventScroll: true });
    } catch {
      firstInput.focus();
    }
  }
}

/**
 * Automatically scrolls the page to a newly opened form (below any sticky header)
 * and focuses its first appropriate editable input field.
 *
 * Pass an incrementing `triggerKey` when clicking an "Edit" / "Open" button
 * might target an already-open form (e.g., switching from one item to another).
 */
export function useFormAutoScrollFocus(
  isOpen: boolean,
  triggerKey: number | string = 0,
  options: UseFormAutoScrollFocusOptions = {}
) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const {
    isModal = false,
    skipScroll = false,
    onlyScrollIfNeeded = false,
    topMargin = 14,
  } = options;

  useEffect(() => {
    if (!isOpen) return;

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        scrollToAndFocusForm(formRef.current, {
          isModal,
          skipScroll,
          onlyScrollIfNeeded,
          topMargin,
        });
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [isOpen, triggerKey, isModal, skipScroll, onlyScrollIfNeeded, topMargin]);

  return formRef;
}
