import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { FlagValue } from '@zenmanage/sdk';
import { describe, expect, it } from 'vitest';
import { ZenmanageFlagGuard, canActivateFlag, canMatchFlag } from '../src/lib/guards';
import { injectBooleanFlag, injectFlag, injectVariant } from '../src/lib/inject-flag';
import type { ZenmanageRouteFlagOptions } from '../src/lib/types';
import { ZenmanageIfFlagDirective } from '../src/lib/zenmanage-if-flag.directive';
import { ZenmanageIfVariantDirective } from '../src/lib/zenmanage-if-variant.directive';
import { flag, installFakeApi } from './fakeApi';
import { configure, mount, render, service, text, until, untilLoaded } from './helpers';

// Values that read as "on" or "off" if converted, in flags that aren't booleans.
const NOT_BOOLEAN: Array<[string, Parameters<typeof flag>[1]]> = [
  ['a number holding 0', 0],
  ['a number holding 42', 42],
  ['an empty string', ''],
  ['the string "true"', 'true'],
  ['the string "false"', 'false'],
  ['a JSON object', { on: true }],
];

describe('reading a flag that is not a boolean as a boolean', () => {
  it.each(NOT_BOOLEAN)('is off for %s, even with a default of true', async (_name, value) => {
    installFakeApi([flag('mistyped', value)]);
    configure();
    const flags = service();

    expect(await flags.isEnabled('mistyped')).toBe(false);
    expect(await flags.isEnabled('mistyped', true)).toBe(false);
    expect((await flags.getValue('mistyped', true)).value).toBe(false);
  });

  it.each(NOT_BOOLEAN)(
    'is off in injectFlag and injectBooleanFlag for %s',
    async (_name, value) => {
      installFakeApi([flag('mistyped', value)]);
      const { fixture, result } = mount(() => ({
        generic: injectFlag('mistyped', true),
        boolean: injectBooleanFlag('mistyped', true),
      }));
      await untilLoaded(fixture, result.generic, result.boolean);

      expect(result.generic.value()).toBe(false);
      expect(result.boolean.value()).toBe(false);
    }
  );

  it('still reads a boolean flag, and gives a missing flag the default', async () => {
    installFakeApi([flag('on', true), flag('off', false)]);
    configure();
    const flags = service();

    expect(await flags.isEnabled('on')).toBe(true);
    expect(await flags.isEnabled('off', true)).toBe(false);
    expect(await flags.isEnabled('missing', true)).toBe(true);
    expect(await flags.isEnabled('missing')).toBe(false);
    expect((await flags.getValue('on', false)).value).toBe(true);
    expect((await flags.getValue('missing', true)).value).toBe(true);
  });
});

describe('reading a flag as a different string or number type', () => {
  it.each<[string, Parameters<typeof flag>[1], FlagValue, FlagValue]>([
    ['a boolean as a string', true, 'fallback', ''],
    ['a number as a string', 42, 'fallback', ''],
    ['a boolean as a number', true, 7, 0],
    ['a numeric string as a number', '42', 7, 0],
    ['a string as a string', 'one-page', 'fallback', 'one-page'],
    ['a number as a number', 42, 7, 42],
  ])('reads %s', async (_name, value, fallback, expected) => {
    installFakeApi([flag('typed', value)]);
    configure();

    expect((await service().getValue('typed', fallback)).value).toBe(expected);
  });

  it('gives getVariant and injectVariant an empty string for a boolean flag', async () => {
    installFakeApi([flag('beta', true)]);
    const { fixture, result } = mount(() => injectVariant('beta', 'control'));
    await untilLoaded(fixture, result);

    expect(result.variant()).toBe('');
    expect(await service().getVariant('beta')).toBe('');
  });
});

describe('reading a flag with an array default', () => {
  const flags = [
    flag('on', true),
    flag('limit', 7),
    flag('mode', 'one-page'),
    flag('theme', { color: 'teal' }),
    flag('steps', [1, 2]),
  ];
  const keys = ['on', 'limit', 'mode', 'theme', 'steps', 'missing'];
  const expected = [[], [], [], [], [1, 2], [9]];

  it('gives getValue an array, whatever the flag holds', async () => {
    installFakeApi(flags);
    configure();
    const values = await Promise.all(
      keys.map(async (key) => (await service().getValue<number[]>(key, [9])).value)
    );

    expect(values).toEqual(expected);
  });

  it('gives injectFlag an array, whatever the flag holds', async () => {
    installFakeApi(flags);
    const { fixture, result } = mount(() => keys.map((key) => injectFlag<number[]>(key, [9])));
    await untilLoaded(fixture, ...result);

    expect(result.map((state) => state.value())).toEqual(expected);
  });
});

// prettier-ignore

@Component({
  imports: [ZenmanageIfFlagDirective, ZenmanageIfVariantDirective],
  template: `
    <span *zenmanageIfFlag="'limit'; default: true; else: off">on</span>
    <ng-template #off><i>off</i></ng-template>
    <span *zenmanageIfFlag="'limit'; invert: true">inverted</span>
    <span *zenmanageIfVariant="'beta'; is: 'true'; else: other">matched</span>
    <ng-template #other><i>other</i></ng-template>
  `,
})
class MistypedHost {}

describe('directives on a flag of another type', () => {
  it('treats it as off, and does not match a variant against a boolean flag', async () => {
    installFakeApi([flag('limit', 25), flag('beta', true)]);
    configure();
    const fixture = render(MistypedHost);

    await until(fixture, () => expect(text(fixture)).toBe('offinvertedother'));
  });
});

@Component({ template: 'page' })
class Page {}

@Component({ template: 'home' })
class Home {}

async function visit(routes: Routes): Promise<string> {
  configure({}, [provideRouter([{ path: '', component: Home }, ...routes])]);
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl('/beta');
  return TestBed.inject(Router).url;
}

describe('route guards on a flag that is not a boolean', () => {
  const options: ZenmanageRouteFlagOptions = { key: 'beta', defaultValue: true };

  it.each<[string, Routes]>([
    [
      'canActivateFlag',
      [{ path: 'beta', component: Page, canActivate: [canActivateFlag(options)] }],
    ],
    [
      'canMatchFlag',
      [
        { path: 'beta', component: Page, canMatch: [canMatchFlag(options)] },
        { path: 'beta', redirectTo: '' },
      ],
    ],
    [
      'ZenmanageFlagGuard',
      [
        {
          path: 'beta',
          component: Page,
          canActivate: [ZenmanageFlagGuard],
          data: { zenmanageFlag: options },
        },
      ],
    ],
  ])('keeps the route closed with %s', async (_name, routes) => {
    installFakeApi([flag('beta', 'everyone')]);

    expect(await visit(routes)).toBe('/');
  });

  it('opens an inverted route, since the flag counts as off', async () => {
    installFakeApi([flag('beta', 'everyone')]);

    expect(
      await visit([
        {
          path: 'beta',
          component: Page,
          canActivate: [canActivateFlag({ key: 'beta', invert: true })],
        },
      ])
    ).toBe('/beta');
  });

  it('still matches a string flag against an expected variant', async () => {
    installFakeApi([flag('beta', 'everyone')]);

    expect(
      await visit([
        {
          path: 'beta',
          component: Page,
          canActivate: [canActivateFlag({ key: 'beta', expectedVariant: 'everyone' })],
        },
      ])
    ).toBe('/beta');
  });
});
