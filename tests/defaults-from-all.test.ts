import { TransferState } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DefaultsCollection, Zenmanage, type FlagValue } from '@zenmanage/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildBootstrapPayload } from '../src/lib/bootstrap';
import { injectBooleanFlag, injectConfig, injectFlag, injectVariant } from '../src/lib/inject-flag';
import { ZENMANAGE_STATE_KEY } from '../src/lib/tokens';
import type { ZenmanageAngularOptions } from '../src/lib/types';
import { ZenmanageFlagsService } from '../src/lib/zenmanage-flags.service';
import { flag, installFakeApi } from './fakeApi';
import { serveDefaultsFromAll } from './fixedSdk';
import { CLIENT_KEY, mount, until, type Mounted } from './helpers';

/**
 * When the rules can't be loaded, the SDK's `all()` lists the manager's defaults, and those
 * include the server's values. That list must not pass for rules that loaded: the server's
 * values would give way to the defaults in the page.
 */

const fromServer: Record<string, FlagValue> = {
  beta: true,
  mode: 'stepper',
  limit: 9,
  theme: { color: 'teal' },
};

function reads() {
  return {
    beta: injectBooleanFlag('beta'),
    mode: injectVariant('mode'),
    limit: injectFlag('limit', 3),
    theme: injectConfig('theme', { color: 'plain' }),
  };
}

type Reads = ReturnType<typeof reads>;

const shown = ({ beta, mode, limit, theme }: Reads) => ({
  beta: beta.value(),
  mode: mode.variant(),
  limit: limit.value(),
  theme: theme.value(),
});

function mountReads(options: Partial<ZenmanageAngularOptions> = {}): Mounted<Reads> {
  return mount(reads, options, [
    {
      provide: TransferState,
      useFactory: () => {
        const state = new TransferState();
        state.set(ZENMANAGE_STATE_KEY, buildBootstrapPayload(fromServer));
        return state;
      },
    },
  ]);
}

/** Waits until the load has failed and every helper has read its flag. */
async function failed({ fixture, result }: Mounted<Reads>): Promise<void> {
  await until(fixture, () => {
    expect(Object.values(result).every((read) => read.error() !== null)).toBe(true);
    expect(Object.values(result).every((read) => read.flag() !== null)).toBe(true);
  });
  fixture.detectChanges();
}

describe('a server value when the SDK answers a failed load with defaults', () => {
  beforeEach(serveDefaultsFromAll);

  it.each([
    ['with preload', {}],
    ['with preload off', { preload: false }],
  ])('stays on screen, %s', async (_title, options) => {
    installFakeApi([flag('beta', false)]).goOffline();
    const mounted = mountReads(options);
    expect(shown(mounted.result)).toEqual(fromServer);

    await failed(mounted);

    expect(shown(mounted.result)).toEqual(fromServer);
  });

  it('stays on screen when the provider has defaults of its own', async () => {
    installFakeApi([flag('beta', false)]).goOffline();
    const defaults = DefaultsCollection.fromObject({ beta: false, mode: 'mine', other: 1 });
    const mounted = mountReads({ defaults });

    await failed(mounted);

    expect(shown(mounted.result)).toEqual(fromServer);
  });

  it('stays on screen when loading again fails too', async () => {
    installFakeApi([flag('beta', false)]).goOffline();
    const mounted = mountReads();
    await failed(mounted);

    await expect(TestBed.inject(ZenmanageFlagsService).preload()).rejects.toBeInstanceOf(Error);
    await failed(mounted);

    expect(shown(mounted.result)).toEqual(fromServer);
  });

  it('gives way to the live values once a refresh works', async () => {
    const api = installFakeApi([flag('beta', false), flag('limit', 7)]);
    api.goOffline();
    const mounted = mountReads();
    await failed(mounted);

    api.goOnline();
    await TestBed.inject(ZenmanageFlagsService).refresh();

    // `mode` and `theme` aren't in the rules, so they show their defaults
    await until(mounted.fixture, () =>
      expect(shown(mounted.result)).toEqual({
        beta: false,
        mode: 'control',
        limit: 7,
        theme: { color: 'plain' },
      })
    );
  });

  it('gives way to the live values once a later read loads the rules', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const api = installFakeApi([flag('beta', false), flag('limit', 7)]);
    api.goOffline();
    const mounted = mountReads();
    await failed(mounted);

    api.goOnline();
    vi.setSystemTime(Date.now() + 31_000);
    await TestBed.inject(ZenmanageFlagsService).getFlag('beta');

    await until(mounted.fixture, () =>
      expect(shown(mounted.result)).toMatchObject({ beta: false, mode: 'control', limit: 7 })
    );
  });

  it('gives way to rules from an earlier load, even when reloading them fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const api = installFakeApi([flag('beta', false), flag('limit', 7)]);
    const client = new Zenmanage({
      environmentToken: CLIENT_KEY,
      enableUsageReporting: false,
      cacheTtl: 60,
    });
    await client.flags().all();

    vi.setSystemTime(Date.now() + 61_000);
    api.goOffline();
    const mounted = mountReads({ client });
    await failed(mounted);

    await until(mounted.fixture, () =>
      expect(shown(mounted.result)).toMatchObject({ beta: false, limit: 7 })
    );
  });
});

describe('getBootstrapPayload() of the service when the SDK answers a failed load with defaults', () => {
  it('holds only what the page showed, and no defaults for the flags it is limited to', async () => {
    serveDefaultsFromAll();
    installFakeApi([flag('limit', 7)]).goOffline();
    const { fixture, result } = mount(() => injectFlag('limit', 3), {
      defaults: DefaultsCollection.fromObject({ limit: 5, extra: 'x' }),
    });
    await until(fixture, () => expect(result.flag()).not.toBeNull());
    const flags = TestBed.inject(ZenmanageFlagsService);

    expect((await flags.getBootstrapPayload()).flags).toEqual({ limit: 3 });
    expect((await flags.getBootstrapPayload({ keys: ['limit', 'extra'] })).flags).toEqual({});
  });
});
