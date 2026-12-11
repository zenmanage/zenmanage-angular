import { TransferState } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Flag, FlagManager, FlagValue } from '@zenmanage/sdk';
import { describe, expect, it, vi } from 'vitest';
import { buildBootstrapPayload } from '../src/lib/bootstrap';
import { injectBooleanFlag, injectFlag, injectVariant } from '../src/lib/inject-flag';
import { ZENMANAGE_STATE_KEY } from '../src/lib/tokens';
import { ZenmanageFlagsService } from '../src/lib/zenmanage-flags.service';
import { flag, installFakeApi } from './fakeApi';
import { mount, until } from './helpers';

/**
 * A server-rendered page hands the browser the values the server read. They show until the
 * browser's own rules have loaded. A load that worked and holds no flags ends that: the page
 * shows the caller's default. A load that failed, or that an older SDK can't vouch for, keeps
 * the server's value.
 */

function transferred(flags: Record<string, FlagValue>) {
  return {
    provide: TransferState,
    useFactory: () => {
      const state = new TransferState();
      state.set(ZENMANAGE_STATE_KEY, buildBootstrapPayload(flags));
      return state;
    },
  };
}

const fromServer = { beta: true, mode: 'stepper', limit: 9 };

/** A manager whose rules hold no flags, with or without `getLoadError()`. */
function emptyRules(readLoadError: (() => Error | null) | undefined) {
  const manager = {
    withDefaults: vi.fn(() => manager),
    withContext: vi.fn(() => manager),
    all: vi.fn(async () => [] as Flag[]),
    single: vi.fn(async () => null),
    refreshRules: vi.fn(async () => {}),
    ...(readLoadError ? { getLoadError: vi.fn(readLoadError) } : {}),
  } as unknown as FlagManager;

  return { flags: () => manager } as never;
}

describe('a server value when the browser’s rules load', () => {
  it('gives way to the default when the load worked and holds no flags', async () => {
    installFakeApi([]);
    const { fixture, result } = mount(
      () => ({
        gate: injectBooleanFlag('beta'),
        variant: injectVariant('mode'),
        limit: injectFlag('limit', 3),
      }),
      {},
      [transferred(fromServer)]
    );

    // Until the rules load, the server's answers are what the page shows.
    expect(result.gate.value()).toBe(true);
    expect(result.variant.variant()).toBe('stepper');
    expect(result.limit.value()).toBe(9);

    await until(fixture, () => {
      expect(result.gate.value()).toBe(false);
      expect(result.variant.variant()).toBe('control');
      expect(result.limit.value()).toBe(3);
    });
    expect(result.gate.error()).toBeNull();
  });

  it('gives way to the default after a read that started the load, with preload off', async () => {
    installFakeApi([]);
    const { fixture, result } = mount(() => injectBooleanFlag('beta'), { preload: false }, [
      transferred(fromServer),
    ]);
    expect(result.value()).toBe(true);

    await until(fixture, () => expect(result.value()).toBe(false));
    expect(result.error()).toBeNull();
  });

  it('keeps showing the default when a refresh fails after the empty load', async () => {
    const api = installFakeApi([]);
    const { fixture, result } = mount(() => injectBooleanFlag('beta'), {}, [
      transferred(fromServer),
    ]);
    const flags = TestBed.inject(ZenmanageFlagsService);
    expect(result.value()).toBe(true);
    await until(fixture, () => expect(result.value()).toBe(false));

    api.goOffline();
    await flags.refresh().catch(() => undefined);
    await until(fixture, () => expect(flags.error()).toBeInstanceOf(Error));
    fixture.detectChanges();

    expect(result.value()).toBe(false);
  });

  it('keeps showing the default when a later reload reports a failure', async () => {
    let failure: Error | null = null;
    const manager = {
      withDefaults: vi.fn(() => manager),
      withContext: vi.fn(() => manager),
      all: vi.fn(async () => [] as Flag[]),
      single: vi.fn(async () => null),
      refreshRules: vi.fn(async () => {
        failure = new Error('rules unavailable');
        throw failure;
      }),
      getLoadError: vi.fn(() => failure),
    } as unknown as FlagManager;
    const { fixture, result } = mount(
      () => injectBooleanFlag('beta'),
      { client: { flags: () => manager } as never },
      [transferred(fromServer)]
    );
    const flags = TestBed.inject(ZenmanageFlagsService);
    await until(fixture, () => expect(result.value()).toBe(false));

    await flags.refresh().catch(() => undefined);
    fixture.detectChanges();

    expect(flags.error()).toBe(failure);
    expect(result.value()).toBe(false);
  });

  it('keeps the server value when the load failed', async () => {
    installFakeApi([flag('beta', false)]).goOffline();
    const { fixture, result } = mount(() => injectBooleanFlag('beta'), {}, [
      transferred(fromServer),
    ]);

    await until(fixture, () => expect(result.error()).toBeInstanceOf(Error));
    expect(result.value()).toBe(true);
  });

  it('keeps the server value when a failed load comes back with no flags', async () => {
    const failure = new Error('rules unavailable');
    const { fixture, result } = mount(
      () => injectBooleanFlag('beta'),
      { client: emptyRules(() => failure) },
      [transferred(fromServer)]
    );

    await until(fixture, () => expect(result.error()).toBe(failure));
    expect(result.value()).toBe(true);
  });

  it('shows the default for a load that worked, as an SDK that reports it says', async () => {
    const { fixture, result } = mount(
      () => injectBooleanFlag('beta'),
      { client: emptyRules(() => null) },
      [transferred(fromServer)]
    );

    await until(fixture, () => expect(result.value()).toBe(false));
  });

  it('keeps the server value with an SDK that cannot say whether the load worked', async () => {
    const { fixture, result } = mount(
      () => injectBooleanFlag('beta'),
      { client: emptyRules(undefined) },
      [transferred(fromServer)]
    );

    // Give the load every chance to settle first.
    await until(fixture, () => expect(result.error()).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 30));
    fixture.detectChanges();

    expect(result.value()).toBe(true);
  });

  it('shows the live value, not the default, once rules with flags load', async () => {
    installFakeApi([flag('beta', false), flag('unrelated', 'x')]);
    const { fixture, result } = mount(() => injectBooleanFlag('beta', true), {}, [
      transferred(fromServer),
    ]);

    await until(fixture, () => expect(result.value()).toBe(false));
  });
});
