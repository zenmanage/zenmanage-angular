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
