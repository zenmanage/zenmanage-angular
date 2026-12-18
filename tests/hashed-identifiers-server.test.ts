// @vitest-environment node
import '@angular/compiler';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideServerRendering, renderApplication } from '@angular/platform-server';
import { Context } from '@zenmanage/sdk';
import { describe, expect, it, vi } from 'vitest';
import { contextFromBootstrapPayload } from '../src/lib/bootstrap';
import { injectVariant } from '../src/lib/inject-flag';
import { provideZenmanage } from '../src/lib/providers';
import {
  clearServerClients,
  getBootstrapPayload,
  getFlagValue,
  getServerFlag,
  getServerFlags,
  createServerManager,
} from '../src/lib/server';
import type { BootstrapPayload, ZenmanageAngularOptions } from '../src/lib/types';
import {
  ALICE,
  BOB,
  NOTHING_MATCHES,
  digest,
  flagPayload,
  identifierFlags,
  marker,
  raw,
  rule,
  stubFile,
} from './hashed';

// A server key in a rules file whose context and segment rules list digests: the Node.js path,
// through the server helpers and through server rendering. See ./hashed.ts.

const base = { environmentToken: 'srv_test_key', enableUsageReporting: false };

async function serverRead(context: Context | undefined): Promise<Record<string, string>> {
  const flags = await getServerFlags({ ...base, context });

  return Object.fromEntries(
    flags.filter((flag) => flag.getKey() in ALICE).map((flag) => [flag.getKey(), flag.asString()])
  );
}

describe('the server helpers on a hashed rules file', () => {
  it('match context and segment rules for the request context, whatever the comparer', async () => {
    stubFile(identifierFlags(digest), marker());

    expect(await serverRead(Context.single('user', 'alice'))).toEqual(ALICE);
  });

  it('serve the other outcome to a context that is not listed', async () => {
    stubFile(identifierFlags(digest), marker());

    expect(await serverRead(Context.single('user', 'bob'))).toEqual(BOB);
  });

  it('serve the same values as the same rules listing raw identifiers', async () => {
    const rawFetch = stubFile(identifierFlags(raw), undefined);
    const fromRaw = await serverRead(Context.single('user', 'alice'));

    // Server clients are shared per configuration and keep their rules, so forget the first one:
    // otherwise the second read would be served from the raw file the first one cached
    clearServerClients();
    const hashedFetch = stubFile(identifierFlags(digest), marker());
    const fromDigests = await serverRead(Context.single('user', 'alice'));

    const rulesLoads = (fetchMock: typeof rawFetch): number =>
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/rules.json')).length;
    expect(rulesLoads(rawFetch)).toBe(1);
    expect(rulesLoads(hashedFetch)).toBe(1);
    expect(fromDigests).toEqual(fromRaw);
    expect(fromDigests).toEqual(ALICE);
  });

  it.each([
    ['no context at all', undefined],
    ['a context with no identifier', new Context('user')],
    ['an empty identifier', Context.single('user', '')],
  ])('match no context or segment rule for %s, negated ones included', async (_name, context) => {
    stubFile(identifierFlags(digest), marker());

    expect(await serverRead(context)).toEqual(NOTHING_MATCHES);
  });

  it('read one flag through getServerFlag and getFlagValue', async () => {
    stubFile(identifierFlags(digest), marker());

    const flag = await getServerFlag({
      ...base,
      key: 'context-equal',
      defaultValue: 'fallback',
      context: Context.single('user', 'alice'),
    });
    const value = await getFlagValue(
      { ...base, key: 'segment-in', context: Context.single('user', 'alice') },
      'fallback'
    );
    const other = await getFlagValue(
      { ...base, key: 'segment-in', context: Context.single('user', 'bob') },
      'fallback'
    );

    expect(flag.asString()).toBe('match');
    expect(value).toBe('match');
    expect(other).toBe('fallback');
  });

  it('give each request its own context from the one shared client and rules file', async () => {
    const fetchMock = stubFile(identifierFlags(digest), marker());

    const [alice, bob, nobody] = await Promise.all([
      serverRead(Context.single('user', 'alice')),
      serverRead(Context.single('user', 'bob')),
      serverRead(undefined),
    ]);

    expect(alice).toEqual(ALICE);
    expect(bob).toEqual(BOB);
    expect(nobody).toEqual(NOTHING_MATCHES);
    // the marker belongs to the cached rules, not to a request: one load serves all three
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/rules.json'))
    ).toHaveLength(1);
  });

  it('leave the context passed in as the raw identifier', async () => {
    stubFile(identifierFlags(digest), marker());
    const context = Context.single('user', 'alice');

    const flag = await createServerManager({ ...base, context }).single(
      'context-equal',
      'fallback'
    );

    expect(flag.asString()).toBe('match');
    expect(context.getIdentifier()).toBe('alice');
  });
});

describe('server rendering on a hashed rules file', () => {
  @Component({
    selector: 'app-root',
    template: `<p>{{ equal().variant() }}|{{ segment().variant() }}|{{ notin().variant() }}</p>`,
  })
  class Page {
    readonly equal = () => this.reads[0];
    readonly segment = () => this.reads[1];
    readonly notin = () => this.reads[2];
    private readonly reads = [
      injectVariant('context-equal', 'fallback'),
      injectVariant('segment-in', 'fallback'),
      injectVariant('context-notin', 'fallback'),
    ];
  }

  async function render(options: Partial<ZenmanageAngularOptions>): Promise<string> {
    return renderApplication(
      (context) =>
        bootstrapApplication(
          Page,
          {
            providers: [
              provideZonelessChangeDetection(),
              provideServerRendering(),
              provideZenmanage({ ...base, ...options }),
            ],
          },
          context
        ),
      { document: '<html><body><app-root></app-root></body></html>', url: '/' }
    );
  }

  function visibleText(html: string): string {
    return html
      .replace(/<script[\s\S]*?<\/script>/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function transferred(html: string): BootstrapPayload {
    const match = /<script id="ng-state" type="application\/json">([\s\S]*?)<\/script>/.exec(html);

    return (JSON.parse(match?.[1] ?? '{}') as Record<string, BootstrapPayload>)[
      'zenmanage-flags'
    ] as BootstrapPayload;
  }

  it('renders what the rules serve to the request context', async () => {
    stubFile(identifierFlags(digest), marker());

    expect(visibleText(await render({ context: Context.single('user', 'alice') }))).toBe(
      'match|match|fallback'
    );
    expect(visibleText(await render({ context: Context.single('user', 'bob') }))).toBe(
      'fallback|fallback|match'
    );
    expect(visibleText(await render({ context: undefined }))).toBe('fallback|fallback|fallback');
  });

  it('puts the raw identifier, not a digest, in the payload for the browser when asked', async () => {
    stubFile(identifierFlags(digest), marker());
    const context = Context.single('user', 'alice', 'Alice');

    const withContext = transferred(await render({ context, transferContext: true }));
    const without = transferred(await render({ context }));

    expect(withContext.flags).toEqual({
      'context-equal': 'match',
      'segment-in': 'match',
      'context-notin': 'fallback',
    });
    expect(contextFromBootstrapPayload(withContext)?.getIdentifier()).toBe('alice');
    expect(JSON.stringify(withContext)).not.toContain(digest('alice'));
    expect(without.context).toBeUndefined();
  });
});

describe('getBootstrapPayload on a hashed rules file', () => {
  it('holds the values for the request context, and the context only when asked', async () => {
    stubFile(
      [
        ...identifierFlags(digest),
        flagPayload('plain', 'boolean', { boolean: true }),
        flagPayload('listed', 'boolean', { boolean: false }, [
          rule('context', 'in', [{ identifier: digest('alice'), type: 'user' }], { boolean: true }),
        ]),
      ],
      marker()
    );
    const context = Context.single('user', 'alice');

    const payload = await getBootstrapPayload({
      ...base,
      context,
      keys: ['listed', 'plain', 'context-equal'],
      includeContext: true,
    });
    const anonymous = await getBootstrapPayload({ ...base, keys: ['listed', 'context-equal'] });

    expect(payload.flags).toEqual({ listed: true, plain: true, 'context-equal': 'match' });
    expect(payload.context).toMatchObject({ identifier: 'alice' });
    expect(anonymous.flags).toEqual({ listed: false, 'context-equal': 'fallback' });
    expect(anonymous.context).toBeUndefined();
  });

  it('stops identifier rules only, for an algorithm the engine does not know', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubFile([...identifierFlags(digest), flagPayload('plain', 'boolean', { boolean: true })], {
      algorithm: 'sha512',
      salt: 'abc',
    });

    const payload = await getBootstrapPayload({
      ...base,
      context: Context.single('user', 'alice'),
      keys: ['context-equal', 'plain'],
    });

    expect(payload.flags).toEqual({ 'context-equal': 'fallback', plain: true });
  });
});
