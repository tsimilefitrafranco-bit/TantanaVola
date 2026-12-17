import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFormScrollTop,
  isDateTimeInputType,
  isFocusableFieldEligible,
  isTextEntryInputType,
  selectBestFocusableInput,
  type FocusableFieldDescriptor,
} from './formFocus.ts';

describe('formFocus helpers', () => {
  it('recognizes text-entry input types and excludes non-typing types', () => {
    for (const t of ['text', 'number', 'email', 'tel', 'password', 'search', 'url', undefined, null]) {
      assert.equal(isTextEntryInputType(t), true, `Expected ${String(t)} to be text entry`);
    }
    for (const t of ['checkbox', 'radio', 'button', 'submit', 'file', 'hidden', 'date', 'range', 'color']) {
      assert.equal(isTextEntryInputType(t), false, `Expected ${t} NOT to be text entry`);
    }
    assert.equal(isDateTimeInputType('date'), true);
    assert.equal(isDateTimeInputType('datetime-local'), true);
    assert.equal(isDateTimeInputType('text'), false);
  });

  it('skips disabled, hidden, readonly, checkbox, button, and select elements', () => {
    const fields: Array<FocusableFieldDescriptor & { id: string }> = [
      { id: 'hidden-1', tagName: 'INPUT', type: 'hidden', visible: true },
      { id: 'disabled-1', tagName: 'INPUT', type: 'text', disabled: true, visible: true },
      { id: 'readonly-1', tagName: 'INPUT', type: 'text', readOnly: true, visible: true },
      { id: 'invisible-1', tagName: 'INPUT', type: 'text', visible: false },
      { id: 'chk-1', tagName: 'INPUT', type: 'checkbox', visible: true },
      { id: 'btn-1', tagName: 'BUTTON', visible: true },
      { id: 'sel-1', tagName: 'SELECT', visible: true },
      { id: 'amount', tagName: 'INPUT', type: 'number', visible: true },
    ];

    for (const item of fields.slice(0, -1)) {
      assert.equal(isFocusableFieldEligible(item), false, `Should reject ${item.id}`);
    }

    const picked = selectBestFocusableInput(fields);
    assert.equal(picked?.id, 'amount');
  });

  it('prefers typing inputs over earlier date inputs and prioritizes required typing fields', () => {
    const dateFirstThenOptionalThenRequired: Array<FocusableFieldDescriptor & { id: string }> = [
      { id: 'date-field', tagName: 'INPUT', type: 'date', required: true, visible: true },
      { id: 'optional-note', tagName: 'INPUT', type: 'text', required: false, visible: true },
      { id: 'required-name', tagName: 'INPUT', type: 'text', required: true, visible: true },
    ];
    assert.equal(selectBestFocusableInput(dateFirstThenOptionalThenRequired)?.id, 'required-name');

    const optionalTypingBeforeDate: Array<FocusableFieldDescriptor & { id: string }> = [
      { id: 'date-field', tagName: 'INPUT', type: 'date', visible: true },
      { id: 'notes', tagName: 'TEXTAREA', visible: true },
    ];
    assert.equal(selectBestFocusableInput(optionalTypingBeforeDate)?.id, 'notes');

    const onlyDateFields: Array<FocusableFieldDescriptor & { id: string }> = [
      { id: 'd1', tagName: 'INPUT', type: 'date', visible: true },
      { id: 'd2', tagName: 'INPUT', type: 'date', required: true, visible: true },
    ];
    assert.equal(selectBestFocusableInput(onlyDateFields)?.id, 'd2');
  });

  it('computes scroll target clearing sticky header on desktop and mobile', () => {
    // Scrolled down to Y=700, form opens above viewport (formTop = -420)
    const desktopScrollUp = computeFormScrollTop({
      currentScrollY: 700,
      formTop: -420,
      formHeight: 360,
      firstInputTop: -340,
      headerHeight: 64,
      viewportWidth: 1440,
      viewportHeight: 900,
    });
    // docFormTop = 280, minus 64 - 14 = 202
    assert.equal(desktopScrollUp, 202);

    // Inline edit form below fold on mobile (currentScrollY=150, formTop=680, inputTop=780)
    const mobileScrollDown = computeFormScrollTop({
      currentScrollY: 150,
      formTop: 680,
      formHeight: 420,
      firstInputTop: 780,
      firstInputHeight: 44,
      headerHeight: 52,
      viewportWidth: 390,
      viewportHeight: 844,
    });
    // docFormTop = 830; 830 - 52 - 14 = 764; inputBottom = 150 + 780 + 44 = 974 -> 974 - 764 = 210 <= 388 (46% of 844)
    assert.equal(mobileScrollDown, 764);
  });

  it('nudges scroll on compact mobile viewport when first input sits low inside a tall form', () => {
    const scrollTarget = computeFormScrollTop({
      currentScrollY: 0,
      formTop: 80,
      formHeight: 520,
      firstInputTop: 440,
      firstInputHeight: 44,
      headerHeight: 52,
      viewportWidth: 390,
      viewportHeight: 844,
    });
    // idealTop = 80 - 52 - 14 = 14
    // docInputBottom = 484, maxInputBottom = Math.round(844 * 0.46) = 388 -> neededTop = 96
    assert.equal(scrollTarget, 96);
  });

  it('returns null when form is already aligned within tolerance', () => {
    const noJump = computeFormScrollTop({
      currentScrollY: 200,
      formTop: 78,
      formHeight: 300,
      firstInputTop: 150,
      headerHeight: 64,
      viewportWidth: 1440,
      viewportHeight: 900,
    });
    // docFormTop = 278; 278 - 64 - 14 = 200 -> diff is 0
    assert.equal(noJump, null);
  });
});
