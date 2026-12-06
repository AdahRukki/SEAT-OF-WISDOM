import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkServerConnectivity, getServerUnavailable, reportApiFailure, reportApiResponse, shouldCheckConnectivity } from '../../client/src/lib/connectivity';

test('cancelled reads do not imply a network failure', () => {
  const controller = new AbortController();
  controller.abort();
  const error = new DOMException('Aborted', 'AbortError');
  assert.equal(shouldCheckConnectivity(error, controller.signal), false);
  assert.equal(shouldCheckConnectivity(error), true);
  assert.equal(shouldCheckConnectivity(new TypeError('Failed to fetch')), true);
  assert.equal(shouldCheckConnectivity(new Error('Invalid data')), false);
});

test('health probes distinguish request errors, confirmed outages, cached responses and recovery', async () => {
  const oldFetch = globalThis.fetch;
  const oldNow = Date.now;
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const events = new EventTarget();
  const nav = { onLine: true };
  const notices: string[] = [];
  let now = 10000, calls = 0;
  let healthy = true;
  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: events });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: nav });
    Date.now = () => now;
    for (const name of ['app:api-offline', 'app:api-online', 'app:server-status']) {
      events.addEventListener(name, () => notices.push(name));
    }
    globalThis.fetch = async (input, init) => {
      calls++;
      assert.match(String(input), /^\/api\/health\?t=/);
      assert.equal(init?.credentials, 'omit');
      assert.equal(init?.cache, 'no-store');
      if (!healthy) throw new TypeError('Failed to fetch');
      return Response.json({ ok: true, service: 'sowa' });
    };
    reportApiFailure();
    reportApiFailure();
    await checkServerConnectivity();
    assert.equal(calls, 1);
    assert.equal(getServerUnavailable(), false);
    assert.equal(notices.includes('app:api-offline'), false);

    now += 4000; healthy = false;
    reportApiFailure();
    await checkServerConnectivity();
    assert.equal(getServerUnavailable(), true);
    assert.equal(notices.filter(n => n === 'app:api-offline').length, 1);
    reportApiResponse(Response.json({}, { headers: { 'X-SOWA-Cached': '1' } }));
    assert.equal(getServerUnavailable(), true);
    assert.equal(calls, 2);

    reportApiResponse(new Response(null, { status: 403 }));
    assert.equal(getServerUnavailable(), false);
    now += 4000;
    nav.onLine = false;
    reportApiFailure();
    assert.equal(calls, 2);
    assert.equal(notices.filter(n => n === 'app:api-offline').length, 2);
    nav.onLine = true; healthy = true;
    await checkServerConnectivity();
    assert.equal(calls, 3);
    assert.equal(getServerUnavailable(), false);

    // An old failing probe must not override a more recent live response.
    now += 4000;
    let rejectProbe!: (error: Error) => void;
    globalThis.fetch = () => new Promise((_, reject) => { rejectProbe = reject; });
    const probe = checkServerConnectivity();
    reportApiResponse(Response.json({}));
    rejectProbe(new TypeError('Old request failed'));
    await probe;
    assert.equal(getServerUnavailable(), false);
  } finally {
    globalThis.fetch = oldFetch;
    Date.now = oldNow;
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (oldNavigator) Object.defineProperty(globalThis, 'navigator', oldNavigator);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
});
