/**
 * Lightweight, spec-aligned runtime polyfills for older mobile/desktop browsers
 * (e.g., iOS Safari < 15.4, Chrome/Android WebView < 93, Firefox < 92, Samsung Internet < 17).
 * Executed once at application entry before dependencies that use ES2022 helpers
 * (e.g., Object.hasOwn in QR/DOM utilities, .at() in PDF export).
 */

export function applyObjectHasOwnPolyfill(target: ObjectConstructor = Object): void {
  if (typeof target.hasOwn !== 'function') {
    Object.defineProperty(target, 'hasOwn', {
      value: function hasOwn(obj: object, prop: PropertyKey): boolean {
        if (obj === null || obj === undefined) {
          throw new TypeError('Cannot convert undefined or null to object');
        }
        return Object.prototype.hasOwnProperty.call(Object(obj), prop);
      },
      configurable: true,
      writable: true,
    });
  }
}

export function atIndexPolyfill<T>(this: ArrayLike<T>, index: number): T | undefined {
  const len = this.length >>> 0;
  const n = Math.trunc(Number(index)) || 0;
  const k = n >= 0 ? n : len + n;
  if (k < 0 || k >= len) return undefined;
  return this[k];
}

export function applyPrototypeAtPolyfills(): void {
  if (typeof Array.prototype.at !== 'function') {
    Object.defineProperty(Array.prototype, 'at', {
      value: atIndexPolyfill,
      configurable: true,
      writable: true,
    });
  }

  if (typeof String.prototype.at !== 'function') {
    Object.defineProperty(String.prototype, 'at', {
      value: function stringAt(this: string, index: number): string | undefined {
        const str = String(this);
        const len = str.length;
        const n = Math.trunc(Number(index)) || 0;
        const k = n >= 0 ? n : len + n;
        if (k < 0 || k >= len) return undefined;
        return str.charAt(k);
      },
      configurable: true,
      writable: true,
    });
  }
}

export function applyRuntimePolyfills(): void {
  applyObjectHasOwnPolyfill(Object);
  applyPrototypeAtPolyfills();
}

applyRuntimePolyfills();
