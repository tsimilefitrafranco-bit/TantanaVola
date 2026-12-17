export interface FocusableFieldDescriptor {
  tagName: string;
  type?: string | null;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  visible?: boolean;
}

const TEXT_ENTRY_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'tel',
  'url',
  'password',
  'number',
]);

const DATETIME_INPUT_TYPES = new Set([
  'date',
  'datetime-local',
  'month',
  'time',
  'week',
]);

export function normalizeInputType(type?: string | null): string {
  const normalized = (type || 'text').trim().toLowerCase();
  return normalized || 'text';
}

export function isTextEntryInputType(type?: string | null): boolean {
  return TEXT_ENTRY_INPUT_TYPES.has(normalizeInputType(type));
}

export function isDateTimeInputType(type?: string | null): boolean {
  return DATETIME_INPUT_TYPES.has(normalizeInputType(type));
}

export function isFocusableFieldEligible(field: FocusableFieldDescriptor): boolean {
  if (field.disabled || field.readOnly || field.visible === false) {
    return false;
  }
  const tag = field.tagName.toUpperCase();
  if (tag === 'TEXTAREA') {
    return true;
  }
  if (tag === 'INPUT') {
    const t = normalizeInputType(field.type);
    if (t === 'hidden') return false;
    return isTextEntryInputType(t) || isDateTimeInputType(t);
  }
  return false;
}

/**
 * Selects the best initial editable input field from an ordered list of fields.
 * Prioritizes:
 * 1. First required typing input (<textarea> or text/number/email/tel/password/search/url)
 * 2. First typing input (<textarea> or text/number/email/tel/password/search/url)
 * 3. First required date/time input
 * 4. First date/time input
 * Skips buttons, <select> dropdowns, checkboxes, radios, disabled, hidden, and readonly fields.
 */
export function selectBestFocusableInput<T extends FocusableFieldDescriptor>(
  fields: readonly T[]
): T | null {
  const eligible = fields.filter(isFocusableFieldEligible);
  if (eligible.length === 0) return null;

  const isTypingField = (f: FocusableFieldDescriptor): boolean =>
    f.tagName.toUpperCase() === 'TEXTAREA' || isTextEntryInputType(f.type);

  const requiredTyping = eligible.find((f) => Boolean(f.required) && isTypingField(f));
  if (requiredTyping) return requiredTyping;

  const firstTyping = eligible.find(isTypingField);
  if (firstTyping) return firstTyping;

  const requiredDateTime = eligible.find(
    (f) => Boolean(f.required) && isDateTimeInputType(f.type)
  );
  if (requiredDateTime) return requiredDateTime;

  return eligible[0] ?? null;
}

export function isDomElementEditableAndVisible(el: HTMLElement): boolean {
  if (el instanceof HTMLInputElement) {
    if (el.disabled || el.readOnly) return false;
    if (el.type.toLowerCase() === 'hidden') return false;
  } else if (el instanceof HTMLTextAreaElement) {
    if (el.disabled || el.readOnly) return false;
  } else {
    return false;
  }

  if (el.getAttribute('aria-disabled') === 'true') return false;
  if (el.hasAttribute('hidden')) return false;
  if (el.closest('[hidden], [aria-hidden="true"]')) return false;

  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false;
    }
  }

  if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) {
    return false;
  }

  return true;
}

export function findFirstFocusableInput(
  container: HTMLElement
): HTMLInputElement | HTMLTextAreaElement | null {
  const candidates = Array.from(
    container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
  );
  if (candidates.length === 0) return null;

  const mapped = candidates.map((el) => ({
    el,
    tagName: el.tagName,
    type: el instanceof HTMLInputElement ? el.type : 'textarea',
    required: el.required || el.getAttribute('aria-required') === 'true',
    disabled: el.disabled,
    readOnly: el.readOnly,
    visible: isDomElementEditableAndVisible(el),
  }));

  return selectBestFocusableInput(mapped)?.el ?? null;
}

export interface FormScrollCalculationInput {
  currentScrollY: number;
  formTop: number;
  formHeight: number;
  firstInputTop: number | null;
  firstInputHeight?: number;
  headerHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  topMargin?: number;
}

/**
 * Computes the ideal window.scrollTo Y coordinate so the newly opened form
 * sits cleanly beneath any sticky top bar and keeps its first input comfortably
 * above the mobile on-screen keyboard zone. Returns null when no scroll jump is needed.
 */
export function computeFormScrollTop(input: FormScrollCalculationInput): number | null {
  const topMargin = input.topMargin ?? 14;
  const firstInputHeight = input.firstInputHeight ?? 44;

  const docFormTop = input.currentScrollY + input.formTop;
  let targetTop = Math.max(0, Math.round(docFormTop - input.headerHeight - topMargin));

  const isCompactViewport = input.viewportWidth < 1024;
  if (isCompactViewport && input.firstInputTop !== null && input.viewportHeight > 0) {
    const docInputBottom = input.currentScrollY + input.firstInputTop + firstInputHeight;
    const maxInputBottom = Math.round(input.viewportHeight * 0.46);
    const projectedInputBottom = docInputBottom - targetTop;
    if (projectedInputBottom > maxInputBottom) {
      const neededTopForInput = Math.max(0, Math.round(docInputBottom - maxInputBottom));
      targetTop = Math.max(targetTop, neededTopForInput);
    }
  }

  if (Math.abs(targetTop - input.currentScrollY) <= 8) {
    return null;
  }

  return targetTop;
}
