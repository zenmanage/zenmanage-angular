import { Component, TransferState, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Attribute, Context, DefaultsCollection, type FlagValue } from '@zenmanage/sdk';
import { describe, expect, it } from 'vitest';
import { buildBootstrapPayload } from '../src/lib/bootstrap';
import { canActivateFlag } from '../src/lib/guards';
import { injectBooleanFlag, injectFlag, injectVariant } from '../src/lib/inject-flag';
import { ZENMANAGE_STATE_KEY } from '../src/lib/tokens';
import { ZenmanageIfFlagDirective } from '../src/lib/zenmanage-if-flag.directive';
import { ZenmanageIfVariantDirective } from '../src/lib/zenmanage-if-variant.directive';
import { flag, installFakeApi } from './fakeApi';
import { configure, mount, render, service, text, until, untilLoaded } from './helpers';

// Runs against the real @zenmanage/sdk, whose precedence these reads depend on: a default named
// on the read wins, otherwise the collection's entry applies, then the built-in `false` or
// `'control'`.

function collection(entries: Record<string, FlagValue>): DefaultsCollection {
  return DefaultsCollection.fromObject(entries);
}

describe('the service, with a default named on the read or not', () => {
  it('reads a variant from the provider entry, else control', async () => {
    installFakeApi([]);
    configure({ defaults: collection({ checkout: 'one-page' }) });
    const flags = service();

    expect(await flags.getVariant('checkout')).toBe('one-page');
    expect(await flags.getVariant('other')).toBe('control');
  });

  it('lets a default named on the read win over the entry', async () => {
    installFakeApi([]);
    configure({ defaults: collection({ checkout: 'one-page', beta: true }) });
    const flags = service();

    expect(await flags.getVariant('checkout', 'stepper')).toBe('stepper');
    expect(await flags.isEnabled('beta', false)).toBe(false);
  });

  it('turns a boolean read on only for a true entry', async () => {
    installFakeApi([]);
    configure({
      defaults: collection({ on: true, off: false, word: 'true', count: 1, json: { on: true } }),
    });
    const flags = service();

    expect(await flags.isEnabled('on')).toBe(true);
    expect(await flags.isEnabled('off')).toBe(false);
    expect(await flags.isEnabled('word')).toBe(false);
    expect(await flags.isEnabled('count')).toBe(false);
    expect(await flags.isEnabled('json')).toBe(false);
    expect(await flags.isEnabled('absent')).toBe(false);
  });

  it('reads an entry that is not a string as an empty variant', async () => {
    installFakeApi([]);
    configure({ defaults: collection({ on: true, count: 3, json: { a: 1 } }) });
    const flags = service();

    expect(await flags.getVariant('on')).toBe('');
    expect(await flags.getVariant('count')).toBe('');
    expect(await flags.getVariant('json')).toBe('');
  });

  it('prefers the live flag to any default', async () => {
    installFakeApi([flag('checkout', 'stepper'), flag('beta', false)]);
    configure({ defaults: collection({ checkout: 'one-page', beta: true }) });
    const flags = service();

    expect(await flags.getVariant('checkout')).toBe('stepper');
    expect(await flags.isEnabled('beta')).toBe(false);
  });

  it('puts the collection passed on the call before the provider’s', async () => {
    installFakeApi([]);
    configure({ defaults: collection({ checkout: 'one-page', beta: true, mode: 'dark' }) });
    const flags = service();
    const onTheCall = { defaults: collection({ checkout: 'stepper', beta: false }) };

    expect(await flags.getVariant('checkout', undefined, onTheCall)).toBe('stepper');
    expect(await flags.isEnabled('beta', undefined, onTheCall)).toBe(false);
    // The call's collection replaces the SDK's, so the provider's entry still has to apply.
    expect(await flags.getVariant('mode', undefined, onTheCall)).toBe('dark');
    expect(await flags.getVariant('absent', undefined, onTheCall)).toBe('control');
  });

  it('uses a collection passed on the call when the provider has none', async () => {
    installFakeApi([]);
    configure();
    const flags = service();
    const onTheCall = { defaults: collection({ checkout: 'stepper', beta: true }) };

    expect(await flags.getVariant('checkout', undefined, onTheCall)).toBe('stepper');
    expect(await flags.isEnabled('beta', undefined, onTheCall)).toBe(true);
    expect(await flags.getVariant('checkout')).toBe('control');
  });

  it('answers from the entry when the API is unreachable', async () => {
    installFakeApi([flag('checkout', 'stepper')]).goOffline();
    configure({ defaults: collection({ checkout: 'one-page', beta: true }) });
    const flags = service();

    expect(await flags.getVariant('checkout')).toBe('one-page');
    expect(await flags.isEnabled('beta')).toBe(true);
  });

  it('keeps getFlag, getValue and a named default as they were', async () => {
    installFakeApi([]);
    configure({ defaults: collection({ limit: 20 }) });
    const flags = service();

    expect((await flags.getFlag('limit')).asNumber()).toBe(20);
    expect((await flags.getValue('limit', 10)).value).toBe(10);
  });
});

describe('injectVariant, injectBooleanFlag and injectFlag', () => {
  it('shows the entry from the first render on, and keeps it for a missing flag', async () => {
    installFakeApi([]);
    const { fixture, result } = mount(
      () => ({ variant: injectVariant('checkout'), gate: injectBooleanFlag('beta') }),
      { defaults: collection({ checkout: 'one-page', beta: true }) }
    );

    expect(result.variant.isLoading()).toBe(true);
    expect(result.variant.variant()).toBe('one-page');
    expect(result.gate.value()).toBe(true);

    await untilLoaded(fixture, result.variant, result.gate);

    expect(result.variant.variant()).toBe('one-page');
    expect(result.gate.value()).toBe(true);
    expect(result.variant.error()).toBeNull();
    expect(result.variant.flag()?.asString()).toBe('one-page');
  });

  it('falls back to control and false when the collection has no entry', async () => {
    installFakeApi([]);
    const { fixture, result } = mount(
      () => ({ variant: injectVariant('checkout'), gate: injectBooleanFlag('beta') }),
      { defaults: collection({ other: 'x' }) }
    );
    await untilLoaded(fixture, result.variant, result.gate);

    expect(result.variant.variant()).toBe('control');
    expect(result.gate.value()).toBe(false);
  });

  it('lets a default named on the read win', async () => {
    installFakeApi([]);
    const { fixture, result } = mount(
      () => ({
        variant: injectVariant('checkout', 'stepper'),
        gate: injectBooleanFlag('beta', false),
        flag: injectFlag('beta', false),
      }),
      { defaults: collection({ checkout: 'one-page', beta: true }) }
    );
    await untilLoaded(fixture, result.variant, result.gate, result.flag);

    expect(result.variant.variant()).toBe('stepper');
    expect(result.gate.value()).toBe(false);
    expect(result.flag.value()).toBe(false);
  });

  it('reads a type another than the read gives as off or empty', async () => {
    installFakeApi([]);
    const { fixture, result } = mount(
      () => ({ variant: injectVariant('beta'), gate: injectBooleanFlag('checkout') }),
      { defaults: collection({ checkout: 'one-page', beta: true }) }
    );
    await untilLoaded(fixture, result.variant, result.gate);

    expect(result.variant.variant()).toBe('');
    expect(result.gate.value()).toBe(false);
  });

  it('prefers the live flag to the entry', async () => {
    installFakeApi([flag('checkout', 'stepper'), flag('beta', false)]);
    const { fixture, result } = mount(
      () => ({ variant: injectVariant('checkout'), gate: injectBooleanFlag('beta') }),
      { defaults: collection({ checkout: 'one-page', beta: true }) }
    );
    await untilLoaded(fixture, result.variant, result.gate);

    expect(result.variant.variant()).toBe('stepper');
    expect(result.gate.value()).toBe(false);
  });

  it('follows a defaults signal and a key signal', async () => {
    installFakeApi([]);
    const defaults = signal<DefaultsCollection | undefined>(
      collection({ a: 'first', b: 'second' })
    );
    const key = signal('a');
    const { fixture, result } = mount(() => injectVariant(key), { defaults });
    await untilLoaded(fixture, result);

    expect(result.variant()).toBe('first');

    key.set('b');
    await until(fixture, () => expect(result.variant()).toBe('second'));

    defaults.set(collection({ a: 'first', b: 'changed' }));
    await until(fixture, () => expect(result.variant()).toBe('changed'));

    defaults.set(undefined);
    await until(fixture, () => expect(result.variant()).toBe('control'));
  });

  it('follows a default named on the read, a signal, back to the entry when it is cleared', async () => {
    installFakeApi([]);
    const named = signal<string | undefined>('named');
    const { fixture, result } = mount(() => injectVariant('checkout', named), {
      defaults: collection({ checkout: 'one-page' }),
    });
    await untilLoaded(fixture, result);

    expect(result.variant()).toBe('named');

    named.set(undefined);
    await until(fixture, () => expect(result.variant()).toBe('one-page'));
  });
});

// prettier-ignore

@Component({
  imports: [ZenmanageIfFlagDirective, ZenmanageIfVariantDirective],
  template: `
    <section>
      <span *zenmanageIfFlag="'beta'; else: off">gate-on</span>
      <ng-template #off><i>gate-off</i></ng-template>
      <span *zenmanageIfFlag="'beta'; invert: true">gate-inverted</span>
      <span *zenmanageIfFlag="'beta'; default: false; else: namedOff">named-on</span>
      <ng-template #namedOff><i>named-off</i></ng-template>
      <span *zenmanageIfVariant="'checkout'; is: 'one-page'; else: other">variant-match</span>
      <ng-template #other><i>variant-other</i></ng-template>
      <span *zenmanageIfVariant="'checkout'; is: 'control'; default: 'control'">named-control</span>
    </section>
  `,
})
class DefaultsHost {}

describe('the structural directives', () => {
  it('use the provider entry when they name no default, and their own when they do', async () => {
    installFakeApi([]);
    configure({ defaults: collection({ beta: true, checkout: 'one-page' }) });
    const fixture = render(DefaultsHost);

    await until(fixture, () =>
      expect(text(fixture)).toBe('gate-onnamed-offvariant-matchnamed-control')
    );
  });

  it('show their built-in default when the collection has no entry', async () => {
    installFakeApi([]);
    configure({ defaults: collection({ unrelated: true }) });
    const fixture = render(DefaultsHost);

    await until(fixture, () =>
      expect(text(fixture)).toBe('gate-offgate-invertednamed-offvariant-othernamed-control')
    );
  });

  it('prefer the live flag to the entry', async () => {
    installFakeApi([flag('beta', false), flag('checkout', 'stepper')]);
    configure({ defaults: collection({ beta: true, checkout: 'one-page' }) });
    const fixture = render(DefaultsHost);

    await until(fixture, () =>
      expect(text(fixture)).toBe('gate-offgate-invertednamed-offvariant-other')
    );
  });
});

@Component({ template: 'page' })
class Page {}

@Component({ template: 'home' })
class Home {}

async function browse(): Promise<(url: string) => Promise<string>> {
  const harness = await RouterTestingHarness.create();

  return async (url) => {
    await harness.navigateByUrl(url);
    return TestBed.inject(Router).url;
  };
}

describe('the route guards', () => {
  const home: Routes = [{ path: '', component: Home }];

  it('let a true provider entry activate a route that names no default', async () => {
    installFakeApi([]);
    const routes: Routes = [
      ...home,
      { path: 'beta', component: Page, canActivate: [canActivateFlag({ key: 'beta' })] },
      { path: 'other', component: Page, canActivate: [canActivateFlag({ key: 'other' })] },
    ];
    configure({ defaults: collection({ beta: true }) }, [provideRouter(routes)]);
    const go = await browse();

    // A blocked navigation stays where it was.
    expect(await go('/other')).toBe('/');
    expect(await go('/beta')).toBe('/beta');
  });

  it('let a default named on the guard win over the entry', async () => {
    installFakeApi([]);
    const routes: Routes = [
      ...home,
      {
        path: 'beta',
        component: Page,
        canActivate: [canActivateFlag({ key: 'beta', defaultValue: false })],
      },
    ];
    configure({ defaults: collection({ beta: true }) }, [provideRouter(routes)]);
    const go = await browse();

    expect(await go('/beta')).toBe('/');
  });

  it('use the guard’s own collection before the provider’s', async () => {
    installFakeApi([]);
    const routes: Routes = [
      ...home,
      {
        path: 'beta',
        component: Page,
        canActivate: [canActivateFlag({ key: 'beta', defaults: collection({ beta: false }) })],
      },
      {
        path: 'extra',
        component: Page,
        canActivate: [canActivateFlag({ key: 'extra', defaults: collection({ extra: true }) })],
      },
    ];
    configure({ defaults: collection({ beta: true }) }, [provideRouter(routes)]);
    const go = await browse();

    expect(await go('/beta')).toBe('/');
    expect(await go('/extra')).toBe('/extra');
  });

  it('match a variant against the entry when the guard names none', async () => {
    installFakeApi([]);
    const routes: Routes = [
      ...home,
      {
        path: 'one-page',
        component: Page,
        canActivate: [canActivateFlag({ key: 'checkout', expectedVariant: 'one-page' })],
      },
      {
        path: 'control',
        component: Page,
        canActivate: [canActivateFlag({ key: 'other', expectedVariant: 'control' })],
      },
      {
        path: 'stepper',
        component: Page,
        canActivate: [canActivateFlag({ key: 'checkout', expectedVariant: ['stepper'] })],
      },
    ];
    configure({ defaults: collection({ checkout: 'one-page' }) }, [provideRouter(routes)]);
    const go = await browse();

    expect(await go('/one-page')).toBe('/one-page');
    expect(await go('/control')).toBe('/control');
    expect(await go('/stepper')).toBe('/control');
  });

  it('keep an inverted guard consistent with the entry', async () => {
    installFakeApi([]);
    const routes: Routes = [
      ...home,
      {
        path: 'legacy',
        component: Page,
        canActivate: [canActivateFlag({ key: 'beta', invert: true })],
      },
    ];
    configure({ defaults: collection({ beta: true }) }, [provideRouter(routes)]);
    const go = await browse();

    expect(await go('/legacy')).toBe('/');
  });
});

// What the server rendered, for a user whose answers aren't anyone else's defaults.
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

function user(id: string): Context {
  const context = Context.single('user', id);
  context.addAttribute(new Attribute('plan', ['pro']));
  return context;
}

describe('the server’s payload is not a defaults collection', () => {
  const fromServer = { beta: true, mode: 'stepper' };

  it('does not answer a service read that names no default, once the rules are in', async () => {
    installFakeApi([flag('unrelated', 'x')]);
    configure({}, [transferred(fromServer)]);
    const flags = service();
    await flags.whenReady();

    expect(await flags.isEnabled('beta')).toBe(false);
    expect(await flags.getVariant('mode')).toBe('control');
  });

  it('does not answer a read for another context', async () => {
    installFakeApi([flag('unrelated', 'x')]);
    configure({}, [transferred(fromServer)]);
    const flags = service();
    const other = { context: user('someone-else') };

    expect(await flags.isEnabled('beta', undefined, other)).toBe(false);
    expect(await flags.getVariant('mode', undefined, other)).toBe('control');
  });

  it('prefers a configured entry, and still reads it for another context', async () => {
    installFakeApi([flag('unrelated', 'x')]);
    configure({ defaults: collection({ beta: false, mode: 'one-page' }) }, [
      transferred(fromServer),
    ]);
    const flags = service();
    const other = { context: user('someone-else') };

    expect(await flags.isEnabled('beta')).toBe(false);
    expect(await flags.getVariant('mode')).toBe('one-page');
    expect(await flags.getVariant('mode', undefined, other)).toBe('one-page');
  });

  it('stops showing a seeded key the loaded rules do not hold, for the built-in or the configured entry', async () => {
    installFakeApi([flag('unrelated', 'x')]);
    const { fixture, result } = mount(
      () => ({
        variant: injectVariant('mode'),
        configured: injectVariant('theme'),
        gate: injectBooleanFlag('beta'),
      }),
      { defaults: collection({ theme: 'plain' }) },
      [transferred({ ...fromServer, theme: 'dark' })]
    );

    // Until the rules load, the server's answers are what the page shows.
    expect(result.variant.variant()).toBe('stepper');
    expect(result.configured.variant()).toBe('dark');
    expect(result.gate.value()).toBe(true);

    await until(fixture, () => {
      expect(result.variant.variant()).toBe('control');
      expect(result.configured.variant()).toBe('plain');
      expect(result.gate.value()).toBe(false);
    });
  });

  it('gives a read with a context of its own the built-in, not the server’s answer', async () => {
    installFakeApi([flag('unrelated', 'x')]);
    const { fixture, result } = mount(
      () => injectVariant('mode', undefined, { context: user('someone-else') }),
      {},
      [transferred(fromServer)]
    );
    await untilLoaded(fixture, result);

    expect(result.variant()).toBe('control');
  });
});
