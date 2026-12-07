import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTransportError, retryRead, requireFreshRead } from '../../client/src/lib/connectivity';

test('cancelled reads are not transport failures', () => {
  const controller = new AbortController();
  controller.abort();
  const error = new DOMException('Aborted', 'AbortError');
  assert.equal(isTransportError(error, controller.signal), false);
  assert.equal(isTransportError(error), true);
  assert.equal(isTransportError(new TypeError('Failed to fetch')), true);
  assert.equal(isTransportError(new Error('Invalid data')), false);
});

test('one transient read retry; cached responses cannot masquerade as fresh online data', () => {
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const nav = { onLine: true };
  try {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: nav });
    assert.equal(retryRead(0, new TypeError('Failed to fetch')), true);
    assert.equal(retryRead(0, new Error('503: unavailable')), true);
    assert.equal(retryRead(1, new Error('503: unavailable')), false);
    assert.equal(retryRead(0, new Error('401: expired')), false);
    assert.equal(retryRead(0, new Error('403: forbidden')), false);
    assert.equal(retryRead(0, new DOMException('Timed out', 'AbortError')), false);
    const cached = Response.json({}, {headers:{'X-SOWA-Cached':'1'}});
    assert.throws(() => requireFreshRead(cached), /Fresh data could not be loaded/);
    requireFreshRead(Response.json({}));
    nav.onLine = false;
    assert.equal(retryRead(0, new TypeError('Failed to fetch')), false);
    assert.doesNotThrow(() => requireFreshRead(cached));
  } finally {
    if (oldNavigator) Object.defineProperty(globalThis, 'navigator', oldNavigator);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
});
