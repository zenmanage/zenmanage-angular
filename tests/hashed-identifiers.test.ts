import { Component, TransferState, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Attribute, Context } from '@zenmanage/sdk';
import { describe, expect, it, vi } from 'vitest';
import { buildBootstrapPayload } from '../src/lib/bootstrap';
import { canActivateFlag } from '../src/lib/guards';
import { injectBooleanFlag, injectVariant } from '../src/lib/inject-flag';
import { ZENMANAGE_STATE_KEY } from '../src/lib/tokens';
import { ZenmanageIfFlagDirective } from '../src/lib/zenmanage-if-flag.directive';
import type { ZenmanageAngularOptions } from '../src/lib/types';
import {
  ALICE,
  BOB,
  NOTHING_MATCHES,
  OTHER_SALT,
  SALT,
  digest,
  flagPayload,
  identifierFlags,
  marker,
  raw,
  rule,
  rulesFile,
  stubFile,
  stubFiles,
} from './hashed';
import { configure, mount, render, service, text, until, untilLoaded } from './helpers';

// A client key in a rules file whose context and segment rules list digests, read by the real
// @zenmanage/sdk through the service, the inject helpers, the directives and the guards. See
// ./hashed.ts.

type Options = Partial<ZenmanageAngularOptions>;

/** Mounts a component that reads every identifier flag, and returns what each one serves. */
async function readAll(options: Options): Promise<Record<string, string>> {
  const { fixture, result } = mount(
    () =>
      Object.fromEntries(Object.keys(ALICE).map((key) => [key, injectVariant(key, 'fallback')])),
    options
  );

  await untilLoaded(fixture, ...Object.values(result));

  return Object.fromEntries(Object.entries(result).map(([key, state]) => [key, state.variant()]));
}

describe('a rules file that lists hashed identifiers, through the service and the inject helpers', () => {
  it('matches context and segment rules for the service context, whatever the comparer', async () => {
    stubFile(identifierFlags(digest), marker());

    expect(await readAll({ context: Context.single('user', 'alice') })).toEqual(ALICE);
  });

  it('serves the other outcome to a context that is not listed', async () => {
    stubFile(identifierFlags(digest), marker());

    expect(await readAll({ context: Context.single('user', 'bob') })).toEqual(BOB);
  });

  it('serves the same values as the same rules listing raw identifiers', async () => {
    stubFile(identifierFlags(raw), undefined);
    const fromRaw = await readAll({ context: Context.single('user', 'alice') });
    TestBed.resetTestingModule();

    stubFile(identifierFlags(digest), marker());
    const fromDigests = await readAll({ context: Context.single('user', 'alice') });

    expect(fromDigests).toEqual(fromRaw);
    expect(fromDigests).toEqual(ALICE);
  });

  it('keeps the type filter of a listed entry', async () => {
    stubFile(identifierFlags(digest), marker());

    // `alice` as a team is not the listed `user`, so nothing matches, negated rules included
    // matching the way they do on a raw file
    const served = await readAll({ context: Context.single('team', 'alice') });

    expect(served['context-equal']).toBe('fallback');
    expect(served['context-in']).toBe('fallback');
    expect(served['segment-in']).toBe('fallback');
  });

  it('hashes the identifier as it was given: case and surrounding spaces count', async () => {
    for (const identifier of ['Alice', 'ALICE', ' alice', 'alice ']) {
      stubFile(identifierFlags(digest), marker());

      const served = await readAll({ context: Context.single('user', identifier) });

      expect(served['context-equal']).toBe('fallback');
      TestBed.resetTestingModule();
    }
  });

  it('matches non-ASCII text as given', async () => {
    const identifier = 'jürgen-😀';
    stubFile(
      [
        flagPayload('unicode', 'string', { string: 'fallback' }, [
          rule('context', 'equal', [{ identifier: digest(identifier), type: 'user' }], {
            string: 'match',
          }),
        ]),
      ],
      marker()
    );

    const { fixture, result } = mount(() => injectVariant('unicode', 'fallback'), {
      context: Context.single('user', identifier),
    });

    await untilLoaded(fixture, result);
    expect(result.variant()).toBe('match');
  });

  it.each([
    ['no context at all', undefined],
    ['a context with no identifier', new Context('user')],
    ['an empty identifier', Context.single('user', '')],
  ])('matches no context or segment rule for %s, negated ones included', async (_name, context) => {
    stubFile(identifierFlags(digest), marker());

    expect(await readAll({ context })).toEqual(NOTHING_MATCHES);
  });

  it('leaves attribute rules and the flag target working', async () => {
    stubFile(
      [
        flagPayload('plan', 'string', { string: 'fallback' }, [
          {
            version: 'rul_plan',
            description: '',
            position: 1,
            criteria: {
              selector: 'attribute',
              selector_subtype: 'plan',
              comparer: 'equal',
              values: ['pro'],
            },
            value: { version: 'val_rule', value: { string: 'pro-plan' } },
          },
        ]),
        flagPayload('plain', 'boolean', { boolean: true }),
      ],
      marker()
    );
    const context = Context.single('user', 'alice');
    context.addAttribute(new Attribute('plan', ['pro']));

    const { fixture, result } = mount(
      () => ({ plan: injectVariant('plan', 'fallback'), plain: injectBooleanFlag('plain') }),
      { context }
    );

    await untilLoaded(fixture, result.plan, result.plain);
    expect(result.plan.variant()).toBe('pro-plan');
    expect(result.plain.value()).toBe(true);
  });

  it('stops identifier rules only, for an algorithm the engine does not know', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubFile([...identifierFlags(digest), flagPayload('plain', 'boolean', { boolean: true })], {
      algorithm: 'sha512',
      salt: SALT,
    });

    const { fixture, result } = mount(
      () => ({
        plain: injectBooleanFlag('plain'),
        rule: injectVariant('context-equal', 'fallback'),
      }),
      { context: Context.single('user', 'alice') }
    );

    await untilLoaded(fixture, result.plain, result.rule);
    expect(result.rule.variant()).toBe('fallback');
    expect(result.plain.value()).toBe(true);
    expect(result.rule.error()).toBeNull();
  });

  it.each([
    ['no salt', { algorithm: 'sha256' }],
    ['a numeric salt', { algorithm: 'sha256', salt: 123 }],
    ['an empty salt', { algorithm: 'sha256', salt: '' }],
  ])('stops identifier rules only, for a marker with %s', async (_name, brokenMarker) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubFile(identifierFlags(digest), brokenMarker);

    expect(await readAll({ context: Context.single('user', 'alice') })).toEqual(NOTHING_MATCHES);
  });

  it('answers the service methods the same way', async () => {
    stubFile(
      [
        ...identifierFlags(digest),
        flagPayload('beta', 'boolean', { boolean: false }, [
          rule('context', 'in', [{ identifier: digest('alice'), type: 'user' }], { boolean: true }),
        ]),
      ],
      marker()
    );
    configure({ context: Context.single('user', 'alice') });
    const flags = service();

    expect(await flags.isEnabled('beta')).toBe(true);
    expect(await flags.getVariant('segment-equal')).toBe('match');
    expect((await flags.getValue('context-in', 'fallback')).value).toBe('match');
    expect((await flags.getFlag('context-notequal', 'fallback')).asString()).toBe('fallback');
    // A context passed on the call replaces the service's, and is matched the same way
    expect(
      await flags.isEnabled('beta', undefined, { context: Context.single('user', 'bob') })
    ).toBe(false);
    expect(
      await flags.getVariant('context-equal', undefined, {
        context: Context.single('user', 'alice'),
      })
    ).toBe('match');
  });
});

describe('the context the service hands the engine', () => {
  it('is the raw identifier, not a digest', async () => {
    stubFile(identifierFlags(digest), marker());
    const context = Context.single('user', 'alice@example.com');
    configure({ context });

    await service().whenReady();

    expect(service().context()).toBe(context);
    expect(service().context()?.getIdentifier()).toBe('alice@example.com');
  });

  it('is not changed by reading flags from a hashed file', async () => {
    stubFile(identifierFlags(digest), marker());
    const context = Context.single('user', 'alice');

    await readAll({ context });

    expect(context.getIdentifier()).toBe('alice');
  });

  it('keeps matching, with no new rules request, when an equal context is passed again', async () => {
    const fetchMock = stubFile(identifierFlags(digest), marker());
    const context = signal(Context.single('user', 'alice'));

    const { fixture, result } = mount(() => injectVariant('context-equal', 'fallback'), {
      context,
    });
    await until(fixture, () => expect(result.variant()).toBe('match'));
    const requests = fetchMock.mock.calls.length;

    context.set(Context.single('user', 'alice'));
    await untilLoaded(fixture, result);

    expect(result.variant()).toBe('match');
    expect(fetchMock).toHaveBeenCalledTimes(requests);
  });

  it('re-evaluates the mounted helpers when the context changes', async () => {
    stubFile(identifierFlags(digest), marker());
    const context = signal<Context | undefined>(Context.single('user', 'alice'));

    const { fixture, result } = mount(() => injectVariant('context-equal', 'fallback'), {
      context,
    });
    await until(fixture, () => expect(result.variant()).toBe('match'));

    context.set(Context.single('user', 'bob'));
    await until(fixture, () => expect(result.variant()).toBe('fallback'));

    context.set(Context.single('user', 'alice'));
    await until(fixture, () => expect(result.variant()).toBe('match'));

    context.set(undefined);
    await until(fixture, () => expect(result.variant()).toBe('fallback'));
  });

  it('is the context the server sent, restored with the raw identifier, in the browser', async () => {
    stubFile(identifierFlags(digest), marker());
    const payload = buildBootstrapPayload(
      {},
      { context: Context.single('user', 'alice', 'Alice') }
    );
    const state = new TransferState();
    state.set(ZENMANAGE_STATE_KEY, payload);

    const { fixture, result } = mount(
      () => ({ flags: service(), value: injectVariant('context-equal', 'fallback') }),
      {},
      [{ provide: TransferState, useValue: state }]
    );

    await untilLoaded(fixture, result.value);

    expect(result.flags.context()?.getIdentifier()).toBe('alice');
    expect(result.value.variant()).toBe('match');
  });
});

describe('the directives and guards on a hashed rules file', () => {
  const gated = [
    flagPayload('beta', 'boolean', { boolean: false }, [
      rule('context', 'in', [{ identifier: digest('alice'), type: 'user' }], { boolean: true }),
    ]),
    flagPayload('beta-segment', 'boolean', { boolean: false }, [
      rule('segment', 'in', [{ identifier: digest('alice'), type: 'user' }], { boolean: true }),
    ]),
  ];

  // prettier-ignore

  @Component({
    imports: [ZenmanageIfFlagDirective],
    template: `
      <b *zenmanageIfFlag="'beta'; else: closed">gate open</b>
      <ng-template #closed><b>gate closed</b></ng-template>
      <i *zenmanageIfFlag="'beta-segment'; else: segmentClosed">segment open</i>
      <ng-template #segmentClosed><i>segment closed</i></ng-template>
    `,
  })
  class Gates {}

  it('opens a gate for a listed identifier, by context rule and by segment', async () => {
    stubFile(gated, marker());
    configure({ context: Context.single('user', 'alice') });

    const fixture = render(Gates);

    await until(fixture, () => expect(text(fixture)).toBe('gate opensegment open'));
  });

  it('keeps them closed for an identifier that is not listed', async () => {
    stubFile(gated, marker());
    configure({ context: Context.single('user', 'bob') });

    const fixture = render(Gates);

    await until(fixture, () => expect(text(fixture)).toBe('gate closedsegment closed'));
    // Both gates have resolved by now: let the rules load and every re-evaluation finish, then
    // check that nothing opened them afterwards
    await service().whenReady();
    await new Promise((resolve) => setTimeout(resolve, 20));
    fixture.detectChanges();
    expect(text(fixture)).toBe('gate closedsegment closed');
  });

  it('reads the same through injectBooleanFlag', async () => {
    stubFile(gated, marker());

    const alice = mount(() => injectBooleanFlag('beta'), {
      context: Context.single('user', 'alice'),
    });
    await untilLoaded(alice.fixture, alice.result);
    TestBed.resetTestingModule();

    stubFile(gated, marker());
    const bob = mount(() => injectBooleanFlag('beta'), { context: Context.single('user', 'bob') });
    await untilLoaded(bob.fixture, bob.result);

    expect(alice.result.value()).toBe(true);
    expect(bob.result.value()).toBe(false);
  });

  @Component({ template: 'page' })
  class Page {}

  @Component({ template: 'home' })
  class Home {}

  async function visit(context: Context | undefined, url: string): Promise<string> {
    const routes: Routes = [
      { path: '', component: Home },
      { path: 'beta', component: Page, canActivate: [canActivateFlag({ key: 'beta' })] },
    ];
    configure({ context }, [provideRouter(routes)]);
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);

    return TestBed.inject(Router).url;
  }

  it('lets a listed identifier through a route guard, and turns another one away', async () => {
    stubFile(gated, marker());
    expect(await visit(Context.single('user', 'alice'), '/beta')).toBe('/beta');

    TestBed.resetTestingModule();
    stubFile(gated, marker());
    expect(await visit(Context.single('user', 'bob'), '/beta')).toBe('/');
  });
});

describe('refresh() on a hashed rules file', () => {
  /** Loads `before`, swaps in `after`, calls refresh(), and returns the variant read before and after. */
  async function variantAcrossRefresh(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    expectedAfter: string
  ): Promise<{ before: string; after: string; error: Error | null; reloaded: boolean }> {
    // A flag whose value is different in the two files, so that waiting for it to change waits for
    // the refreshed rules to be read, even when the identifier flag serves `match` both times
    const withCanary = (file: Record<string, unknown>, value: string): Record<string, unknown> => ({
      ...file,
      flags: [...(file.flags as unknown[]), flagPayload('canary', 'string', { string: value })],
    });
    let served = withCanary(before, 'old');
    const fetchMock = stubFiles(() => served);
    const fileLoads = (): number =>
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/rules.json')).length;

    const { fixture, result } = mount(
      () => ({
        value: injectVariant('context-equal', 'fallback'),
        canary: injectVariant('canary', 'unset'),
      }),
      { context: Context.single('user', 'alice') }
    );
    await until(fixture, () => expect(result.canary.variant()).toBe('old'));
    const variantBefore = result.value.variant();
    const loadsBefore = fileLoads();

    served = withCanary(after, 'new');
    await service().refresh();
    await until(fixture, () => expect(result.canary.variant()).toBe('new'));
    await until(fixture, () => expect(result.value.variant()).toBe(expectedAfter));

    return {
      before: variantBefore,
      after: result.value.variant(),
      error: result.value.error(),
      // Without this, a refresh that kept the old rules would pass the cases that serve `match`
      reloaded: fileLoads() > loadsBefore,
    };
  }

  it('replaces the marker with the flags, so a new salt matches', async () => {
    const read = await variantAcrossRefresh(
      rulesFile(
        identifierFlags((id) => digest(id, SALT)),
        marker(SALT)
      ),
      rulesFile(
        identifierFlags((id) => digest(id, OTHER_SALT)),
        marker(OTHER_SALT)
      ),
      'match'
    );

    expect(read).toEqual({ before: 'match', after: 'match', error: null, reloaded: true });
  });

  it('goes back to raw identifiers when the new file has no marker', async () => {
    const read = await variantAcrossRefresh(
      rulesFile(identifierFlags(digest), marker()),
      rulesFile(identifierFlags(raw), undefined),
      'match'
    );

    expect(read).toEqual({ before: 'match', after: 'match', error: null, reloaded: true });
  });

  it('does not match a rule that still lists digests of the old salt', async () => {
    // digests made with SALT under a marker that names OTHER_SALT can't match
    const read = await variantAcrossRefresh(
      rulesFile(
        identifierFlags((id) => digest(id, SALT)),
        marker(SALT)
      ),
      rulesFile(
        identifierFlags((id) => digest(id, SALT)),
        marker(OTHER_SALT)
      ),
      'fallback'
    );

    expect(read).toEqual({ before: 'match', after: 'fallback', error: null, reloaded: true });
  });
});
