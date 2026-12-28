import { signal } from '@angular/core';
import { Context, DefaultsCollection } from '@zenmanage/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { injectFlag, injectVariant } from '../src/lib/inject-flag';
import { flag, installFakeApi, type FakeApi } from './fakeApi';
import { mount, service, untilLoaded } from './helpers';

// After a failed rules load `@zenmanage/sdk` waits before it asks the API again. The service
// copies the SDK's flag manager for each context and each set of defaults, so these tests run the
// real SDK and count requests: a copy must not start the wait over, or skip it.

/** The SDK tries a load three times before it counts as failed. */
const REQUESTS_PER_FAILED_LOAD = 3;
const WAIT_MS = 30_000;

let api: FakeApi;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  api = installFakeApi([flag('checkout', 'one-page')]);
});

function mountForUser(preload = true) {
  const userId = signal('user-1');
  const banner = signal('none');
  const { fixture, result } = mount(
    () => ({ checkout: injectFlag('checkout', 'fallback'), banner: injectVariant('banner') }),
    {
      preload,
      context: () => Context.single('user', userId()),
      defaults: () => DefaultsCollection.fromObject({ banner: banner() }),
    }
  );
  const flags = service();
  const ready = () => untilLoaded(fixture, result.checkout, result.banner);

  return {
    result,
    flags,
    ready,
    /** Changes an option and waits until every read has gone through the new manager. */
    async change(apply: () => void): Promise<void> {
      const before = flags.manager();
      apply();
      expect(flags.manager()).not.toBe(before);
      await ready();
    },
    userId,
    banner,
  };
}

describe('the service in an outage', () => {
  it.each([
    ['with preload', true],
    ['with preload off', false],
  ])('makes no request for a new context or new defaults during the wait, %s', async (_, on) => {
    api.goOffline();
    const { result, flags, ready, change, userId, banner } = mountForUser(on);
    await ready();
    expect(flags.error()).toBeInstanceOf(Error);
    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);

    await change(() => userId.set('user-2'));
    await change(() => userId.set('user-3'));
    await change(() => banner.set('winter'));

    expect(result.banner.variant()).toBe('winter');
    expect(result.checkout.value()).toBe('fallback');
    expect(flags.error()).toBeInstanceOf(Error);
    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);
  });

  it('makes no request for a read with its own context or defaults during the wait', async () => {
    api.goOffline();
    const { flags, ready } = mountForUser();
    await ready();

    const context = Context.single('user', 'user-2');
    const defaults = DefaultsCollection.fromObject({ checkout: 'own default' });
    expect(await flags.getVariant('checkout', undefined, { context, defaults })).toBe(
      'own default'
    );

    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);
  });

  it('asks the API again, once, for a new context after the wait', async () => {
    api.goOffline();
    const { ready, change, userId } = mountForUser();
    await ready();

    vi.setSystemTime(Date.now() + WAIT_MS - 1000);
    await change(() => userId.set('user-2'));
    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);

    vi.setSystemTime(Date.now() + 2000);
    await change(() => userId.set('user-3'));
    expect(api.requests).toHaveLength(2 * REQUESTS_PER_FAILED_LOAD);
  });

  it('keeps the rules when a refresh() fails, and makes no request for a new context after it', async () => {
    const { result, flags, ready, change, userId } = mountForUser();
    await ready();
    expect(result.checkout.value()).toBe('one-page');

    api.goOffline();
    api.requests.length = 0;
    await expect(flags.refresh()).rejects.toThrow('fetch failed');
    await change(() => userId.set('user-2'));

    expect(result.checkout.value()).toBe('one-page');
    expect(api.requests).toHaveLength(REQUESTS_PER_FAILED_LOAD);
  });

  it.each([
    ['hold flags', [flag('checkout', 'one-page')], 'one-page'],
    ['hold no flags', [], 'fallback'],
  ])(
    'stays ready for a new context or new defaults after a failed refresh(), when the rules %s',
    async (_, listed, value) => {
      api.setFlags(listed);
      const { result, flags, ready, change, userId, banner } = mountForUser();
      await ready();
      expect(flags.isReady()).toBe(true);

      api.goOffline();
      await expect(flags.refresh()).rejects.toThrow('fetch failed');
      const failure = flags.error();
      expect(failure).toBeInstanceOf(Error);

      for (const apply of [() => userId.set('user-2'), () => banner.set('winter')]) {
        await change(apply);
        expect(flags.isReady()).toBe(true);
        expect(flags.error()).toBe(failure);
        expect(result.checkout.value()).toBe(value);
      }
    }
  );

  it('stays not ready for a new context or new defaults when no rules ever loaded', async () => {
    api.goOffline();
    const { flags, ready, change, userId, banner } = mountForUser();
    await ready();
    expect(flags.isReady()).toBe(false);

    await change(() => userId.set('user-2'));
    expect(flags.isReady()).toBe(false);
    await change(() => banner.set('winter'));
    expect(flags.isReady()).toBe(false);
  });
});
