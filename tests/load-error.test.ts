import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Context, type Flag, type FlagManager } from '@zenmanage/sdk';
import { describe, expect, it, vi } from 'vitest';
import { injectFlag } from '../src/lib/inject-flag';
import { flag, installFakeApi } from './fakeApi';
import { configure, mount, service, untilLoaded } from './helpers';

/**
 * `@zenmanage/sdk` serves defaults rather than throwing when it can't load the rules, and keeps
 * the reason in `getLoadError()` (5.2.0). The service reads it after every load, so a failed load
 * shows as `error` and reaches `onError` once, and the defaults are still served.
 */

describe('a rules load that fails inside the SDK', () => {
  it('sets the error, ends loading and calls onError once', async () => {
    installFakeApi([flag('promo', true)]).goOffline();
    const onError = vi.fn();
    configure({ onError });
    const flags = service();

    await flags.whenReady();

    expect(flags.isLoading()).toBe(false);
    expect(flags.isReady()).toBe(false);
    expect(flags.error()).toBeInstanceOf(Error);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(flags.error());
  });

  it('still serves the defaults and throws nothing while rendering', async () => {
    installFakeApi([flag('promo', true)]).goOffline();
    const onError = vi.fn();
    const { fixture, result } = mount(() => injectFlag('promo', 'fallback'), { onError });

    await untilLoaded(fixture, result);

    expect(result.value()).toBe('fallback');
    expect(result.isLoading()).toBe(false);
    expect(result.error()).toBe(service().error());
    expect(service().error()).not.toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
    await expect(service().isEnabled('promo', true)).resolves.toBe(true);
  });

  it('reports once however often the failure is read', async () => {
    installFakeApi([flag('promo', true)]).goOffline();
    const onError = vi.fn();
    configure({ onError });
    const flags = service();
    await flags.whenReady();

    await flags.isEnabled('promo');
    await flags.getVariant('promo');
    await flags.whenReady();

    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('does not report the failure again when preload() reads it inside the SDK pause', async () => {
    const api = installFakeApi([flag('promo', true)]);
    api.goOffline();
    const onError = vi.fn();
    configure({ onError });
    const flags = service();
    await flags.whenReady();
    const loads = api.rulesLoads().length;
    const first = flags.error();

    await expect(flags.preload()).rejects.toBe(first);
    expect(flags.error()).toBe(first);

    expect(api.rulesLoads()).toHaveLength(loads);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('reports a failure of refresh() as its own, and clears the error once a refresh succeeds', async () => {
    const api = installFakeApi([flag('promo', true)]);
    api.goOffline();
    const onError = vi.fn();
    configure({ onError });
    const flags = service();
    await flags.whenReady();
    const first = flags.error();

    await expect(flags.refresh()).rejects.toBeInstanceOf(Error);
    const second = flags.error();

    expect(second).not.toBe(first);
    expect(onError).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenLastCalledWith(second);

    api.goOnline();
    await flags.refresh();

    expect(flags.error()).toBeNull();
    expect(flags.isReady()).toBe(true);
    expect(onError).toHaveBeenCalledTimes(2);
    await expect(flags.isEnabled('promo')).resolves.toBe(true);
  });

  it('does not report the failure again when a refresh failure is later seen by a new manager', async () => {
    const api = installFakeApi([flag('promo', true)]);
    api.goOffline();
    const onError = vi.fn();
    const context = signal<Context | undefined>(Context.single('user', 'a'));
    configure({ onError, context });
    const flags = service();
    await flags.whenReady();
    await expect(flags.refresh()).rejects.toBeInstanceOf(Error);
    expect(onError).toHaveBeenCalledTimes(2);

    context.set(Context.single('user', 'b'));
    TestBed.tick();
    await vi.waitFor(() => expect(flags.isLoading()).toBe(false));

    expect(flags.error()).not.toBeNull();
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('reports a failure when preload is off, on the first evaluation', async () => {
    installFakeApi([flag('promo', true)]).goOffline();
    const onError = vi.fn();
    configure({ preload: false, onError });
    const flags = service();

    expect(flags.error()).toBeNull();
    await expect(flags.isEnabled('promo', true)).resolves.toBe(true);

    expect(flags.isReady()).toBe(true);
    expect(flags.error()).toBeInstanceOf(Error);
    expect(onError).toHaveBeenCalledTimes(1);

    await flags.isEnabled('promo', true);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('reports nothing when the rules load', async () => {
    installFakeApi([flag('promo', true)]);
    const onError = vi.fn();
    configure({ onError });
    const flags = service();

    await flags.whenReady();

    expect(flags.error()).toBeNull();
    expect(flags.isReady()).toBe(true);
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('a manager that reports its load error', () => {
  function client(readLoadError: (() => Error | null) | undefined) {
    const manager = {
      withDefaults: vi.fn(() => manager),
      withContext: vi.fn(() => manager),
      all: vi.fn(async () => [] as Flag[]),
      single: vi.fn(),
      refreshRules: vi.fn(async () => {}),
      ...(readLoadError ? { getLoadError: vi.fn(readLoadError) } : {}),
    } as unknown as FlagManager;

    return { client: { flags: () => manager } as never, manager };
  }

  it('reports a new failure object as a new failure', async () => {
    let current: Error | null = new Error('first');
    const onError = vi.fn();
    const { client: fake } = client(() => current);
    configure({ client: fake, onError });
    const flags = service();
    await flags.whenReady();
    expect(onError).toHaveBeenCalledTimes(1);

    current = new Error('second');
    await flags.preload().catch(() => undefined);

    expect(flags.error()?.message).toBe('second');
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('clears the error when the SDK has none after a later load', async () => {
    let current: Error | null = new Error('down');
    const { client: fake } = client(() => current);
    configure({ client: fake });
    const flags = service();
    await flags.whenReady();
    expect(flags.error()?.message).toBe('down');

    current = null;
    await flags.preload();

    expect(flags.error()).toBeNull();
    expect(flags.isReady()).toBe(true);
  });

  it('reports a failure again after a success in between', async () => {
    let current: Error | null = new Error('down');
    const onError = vi.fn();
    const { client: fake } = client(() => current);
    configure({ client: fake, onError });
    const flags = service();
    await flags.whenReady();

    current = null;
    await flags.preload();
    current = new Error('down again');
    await flags.preload().catch(() => undefined);

    expect(onError).toHaveBeenCalledTimes(2);
    expect(flags.error()?.message).toBe('down again');
  });

  it('reports nothing from an SDK that predates getLoadError()', async () => {
    const onError = vi.fn();
    const { client: fake } = client(undefined);
    configure({ client: fake, onError });
    const flags = service();

    await flags.whenReady();

    expect(flags.error()).toBeNull();
    expect(flags.isReady()).toBe(true);
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('a rules load that a later read starts', () => {
  const RETRY_SECONDS = 31;
  const TTL_SECONDS = 60;

  function advance(seconds: number): void {
    vi.setSystemTime(Date.now() + seconds * 1000);
  }

  function useClock(): void {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-10T12:00:00Z'));
  }

  it('clears the error when a retry succeeds on a later read, with preload off', async () => {
    useClock();

    try {
      const api = installFakeApi([flag('promo', true)]);
      api.goOffline();
      const onError = vi.fn();
      configure({ preload: false, cacheTtl: TTL_SECONDS, onError });
      const flags = service();

      await expect(flags.isEnabled('promo')).resolves.toBe(false);
      const failure = flags.error();
      expect(failure).toBeInstanceOf(Error);
      expect(onError).toHaveBeenCalledTimes(1);

      // Inside the SDK's pause a read starts no load and reports nothing new
      await flags.isEnabled('promo');
      expect(flags.error()).toBe(failure);
      expect(onError).toHaveBeenCalledTimes(1);

      api.goOnline();
      advance(RETRY_SECONDS);
      await expect(flags.isEnabled('promo')).resolves.toBe(true);

      expect(flags.error()).toBeNull();
      expect(flags.isReady()).toBe(true);
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a reload after cacheTtl that fails, and keeps serving the old rules', async () => {
    useClock();

    try {
      const api = installFakeApi([flag('promo', true)]);
      const onError = vi.fn();
      configure({ preload: false, cacheTtl: TTL_SECONDS, onError });
      const flags = service();
      await expect(flags.isEnabled('promo')).resolves.toBe(true);
      expect(flags.error()).toBeNull();

      api.goOffline();
      advance(TTL_SECONDS + 1);
      await expect(flags.isEnabled('promo')).resolves.toBe(true);

      expect(flags.error()).toBeInstanceOf(Error);
      expect(flags.isReady()).toBe(true);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(flags.error());

      await flags.isEnabled('promo');
      expect(onError).toHaveBeenCalledTimes(1);

      // The next failed attempt is a new failure
      advance(RETRY_SECONDS);
      const first = flags.error();
      await flags.isEnabled('promo');
      expect(flags.error()).not.toBe(first);
      expect(onError).toHaveBeenCalledTimes(2);

      api.goOnline();
      advance(RETRY_SECONDS);
      await flags.isEnabled('promo');
      expect(flags.error()).toBeNull();
      expect(onError).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a reload after cacheTtl that fails when preload is on, and leaves isReady alone', async () => {
    useClock();

    try {
      const api = installFakeApi([flag('promo', true)]);
      const onError = vi.fn();
      configure({ cacheTtl: TTL_SECONDS, onError });
      const flags = service();
      await flags.whenReady();
      expect(flags.isReady()).toBe(true);

      api.goOffline();
      advance(TTL_SECONDS + 1);
      await expect(flags.isEnabled('promo')).resolves.toBe(true);

      expect(flags.error()).toBeInstanceOf(Error);
      expect(flags.isReady()).toBe(true);
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('recovers from a first load that failed: clears the error, becomes ready and re-reads', async () => {
    useClock();

    try {
      const api = installFakeApi([flag('promo', true)]);
      api.goOffline();
      const onError = vi.fn();
      configure({ onError });
      const flags = service();
      await flags.whenReady();
      expect(flags.isReady()).toBe(false);
      const revision = flags.revision();

      api.goOnline();
      advance(RETRY_SECONDS);
      await expect(flags.isEnabled('promo')).resolves.toBe(true);

      expect(flags.error()).toBeNull();
      expect(flags.isReady()).toBe(true);
      expect(flags.revision()).toBeGreaterThan(revision);
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not clear an error it got from somewhere other than the SDK', async () => {
    const throwing = {
      withDefaults: vi.fn(() => throwing),
      withContext: vi.fn(() => throwing),
      all: vi.fn(async () => {
        throw new Error('boom');
      }),
      single: vi.fn(async () => flag('x', true) as never),
    } as unknown as FlagManager;
    configure({ client: { flags: () => throwing } as never });
    const flags = service();

    await flags.whenReady();
    await flags.getFlag('x').catch(() => undefined);

    expect(flags.error()?.message).toBe('boom');
  });
});

describe('a refresh()', () => {
  function client(refresh: () => Promise<void>, readLoadError: () => Error | null) {
    const manager = {
      withDefaults: vi.fn(() => manager),
      withContext: vi.fn(() => manager),
      all: vi.fn(async () => [] as Flag[]),
      single: vi.fn(),
      refreshRules: vi.fn(refresh),
      getLoadError: vi.fn(readLoadError),
    } as unknown as FlagManager;

    return { flags: () => manager } as never;
  }

  it('reports a failure the SDK kept although the refresh resolved, once', async () => {
    let kept: Error | null = null;
    const onError = vi.fn();
    configure({
      client: client(
        async () => undefined,
        () => kept
      ),
      onError,
    });
    const flags = service();
    await flags.whenReady();
    expect(flags.error()).toBeNull();

    kept = new Error('reload failed');
    await expect(flags.refresh()).resolves.toBeUndefined();

    expect(flags.error()).toBe(kept);
    expect(flags.isReady()).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(kept);

    await flags.refresh();
    expect(onError).toHaveBeenCalledTimes(1);

    kept = null;
    await flags.refresh();
    expect(flags.error()).toBeNull();
  });

  it('uses the error the SDK kept for a refresh that throws a value that is not an Error', async () => {
    const kept = new Error('plain string');
    const onError = vi.fn();
    configure({
      client: client(
        async () => {
          throw 'plain string';
        },
        () => kept
      ),
      onError,
    });
    const flags = service();
    await flags.whenReady();
    onError.mockClear();

    await expect(flags.refresh()).rejects.toBe(kept);
    await flags.getFlag('x').catch(() => undefined);

    expect(flags.error()).toBe(kept);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
