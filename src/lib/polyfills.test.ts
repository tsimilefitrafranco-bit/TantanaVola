import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyObjectHasOwnPolyfill,
  applyPrototypeAtPolyfills,
  atIndexPolyfill,
} from './polyfills';

test('applyObjectHasOwnPolyfill installs spec-compliant Object.hasOwn when missing', () => {
  const fakeObjCtor = {} as ObjectConstructor;
  applyObjectHasOwnPolyfill(fakeObjCtor);
  assert.equal(typeof fakeObjCtor.hasOwn, 'function');

  const proto = { inherited: 1 };
  const sample = Object.create(proto);
  sample.own = 42;

  assert.equal(fakeObjCtor.hasOwn(sample, 'own'), true);
  assert.equal(fakeObjCtor.hasOwn(sample, 'inherited'), false);
  assert.throws(() => fakeObjCtor.hasOwn(null as unknown as object, 'own'), TypeError);
});

test('atIndexPolyfill supports positive, negative, and out-of-bounds indices', () => {
  const items = ['a', 'b', 'c'];
  assert.equal(atIndexPolyfill.call(items, 0), 'a');
  assert.equal(atIndexPolyfill.call(items, -1), 'c');
  assert.equal(atIndexPolyfill.call(items, -3), 'a');
  assert.equal(atIndexPolyfill.call(items, 3), undefined);
  assert.equal(atIndexPolyfill.call(items, -4), undefined);
});

test('applyPrototypeAtPolyfills keeps Array.prototype.at and String.prototype.at functional', () => {
  applyPrototypeAtPolyfills();
  assert.equal(['x', 'y', 'z'].at(-1), 'z');
  assert.equal('TantanaVola'.at(-1), 'a');
  assert.equal('TantanaVola'.at(0), 'T');
  assert.equal('TantanaVola'.at(99), undefined);
});
