import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FAQ_CATEGORIES,
  FAQ_ITEMS,
  PRODUCT_PAYMENT_MODEL_LABEL,
  PRODUCT_PRICE_LABEL,
  filterFaqItems,
  getCategoryCount,
  getCategoryLabel,
} from './faqData';

test('FAQ items have unique IDs, non-empty questions, and valid categories', () => {
  const seenIds = new Set<string>();
  const validCategories = new Set(FAQ_CATEGORIES.map((c) => c.id));

  assert.ok(FAQ_ITEMS.length >= 16, 'Expected comprehensive FAQ coverage');

  for (const item of FAQ_ITEMS) {
    assert.ok(item.id.trim().length > 0);
    assert.equal(seenIds.has(item.id), false, `Duplicate FAQ id: ${item.id}`);
    seenIds.add(item.id);

    assert.ok(validCategories.has(item.category), `Invalid category: ${item.category}`);
    assert.ok(item.question.trim().length > 10, `Question too short: ${item.id}`);
    assert.ok(item.answerParagraphs.length >= 1, `Missing answer paragraphs: ${item.id}`);
    for (const p of item.answerParagraphs) {
      assert.ok(p.trim().length > 0, `Empty paragraph in ${item.id}`);
    }
  }
});

test('Every FAQ category has at least 3 questions and accurate counts', () => {
  let sumByCategories = 0;
  for (const cat of FAQ_CATEGORIES) {
    const filtered = filterFaqItems(FAQ_ITEMS, cat.id);
    assert.ok(
      filtered.length >= 3,
      `Category ${cat.id} should have at least 3 items, found ${filtered.length}`
    );
    assert.equal(getCategoryCount(FAQ_ITEMS, cat.id), filtered.length);
    assert.equal(getCategoryLabel(cat.id), cat.label);
    sumByCategories += filtered.length;
  }
  assert.equal(getCategoryCount(FAQ_ITEMS, 'all'), FAQ_ITEMS.length);
  assert.equal(sumByCategories, FAQ_ITEMS.length);
});

test('FAQ copy reflects verified pricing and avoids unsupported claims', () => {
  assert.equal(PRODUCT_PRICE_LABEL, '25 000 Ar');
  assert.equal(PRODUCT_PAYMENT_MODEL_LABEL, 'Fandoavana indray mandeha');

  const combinedText = FAQ_ITEMS.map((item) =>
    [item.question, ...item.answerParagraphs, ...(item.highlights ?? [])].join(' ')
  ).join('\n');

  assert.ok(combinedText.includes('25 000 Ar'));
  // Ensure we do not falsely advertise unsupported native .xlsx export or language switcher
  assert.equal(/\b\.xlsx\b/i.test(combinedText), false);
  assert.equal(/safidy fiteny|frantsay|anglisy/i.test(combinedText), false);
});
