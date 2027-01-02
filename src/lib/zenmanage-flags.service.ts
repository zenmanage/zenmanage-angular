import { isPlatformServer } from '@angular/common';
import {
  Injectable,
  PLATFORM_ID,
  PendingTasks,
  TransferState,
  computed,
  effect,
  inject,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import type { Observable } from 'rxjs';
import {
  DefaultsCollection,
  type Context,
  type Flag,
  type FlagManager,
  type FlagValue,
  type Zenmanage,
} from '@zenmanage/sdk';
import {
  buildBootstrapPayload,
  contextFromBootstrapPayload,
  defaultsFromBootstrapPayload,
  parseBootstrapPayload,
  peekValue,
} from './bootstrap';
import { coerceFlagValue } from './coerce';
import {
  describeDefaults,
  mergeDefaults,
  readDefault,
  readGateEntry,
  readVariantEntry,
} from './defaults';
import { registerInternals } from './internal';
import { loadedFlags } from './loaded-flags';
import { ZENMANAGE_CLIENT, ZENMANAGE_OPTIONS, ZENMANAGE_STATE_KEY } from './tokens';
import type {
  BootstrapPayload,
  FlagEvaluationOptions,
  FlagResolutionResult,
  MaybeSource,
  RuntimeBootstrapOptions,
} from './types';

/**
 * Clients whose rules have loaded at least once. `@zenmanage/sdk` keeps loaded rules when a later
 * load fails, and every manager made from the client shares them, so a new context or new defaults
 * still has rules to answer from. A list of flags alone can't say so: rules may hold no flags.
 */
const clientsWithRules = new WeakSet<Zenmanage>();

interface LoadState {
  manager: FlagManager;
  status: 'loading' | 'ready' | 'failed';
  error: Error | null;
  /**
   * The flags the loaded rules contain; `null` until they have loaded. Never a default the SDK
   * served because they couldn't load (see `loadedFlags`).
   */
  live: ReadonlySet<string> | null;
}

export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/** Reads a plain value, a signal or a function. */
export function readSource<T>(source: MaybeSource<T>): T {
  return typeof source === 'function' ? (source as () => T)() : source;
}

export function describeContext(context: Context | undefined): string {
  return context === undefined ? '' : JSON.stringify(context);
}

/**
 * Loads, evaluates and refreshes flags. Provided by `provideZenmanage` (or
 * `ZenmanageModule.forRoot`); inject it in a component, a guard or another service.
 *
 * The state is exposed as signals (and as observables for `async` pipes). A load starts when
 * the app does, so the first evaluation reads from a warm cache instead of every consumer
 * fetching the rules itself.
 */
@Injectable()
export class ZenmanageFlagsService {
  private readonly options = inject(ZENMANAGE_OPTIONS);
  private readonly transferState = inject(TransferState);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly isServer = isPlatformServer(inject(PLATFORM_ID));
  private readonly preloadEnabled = this.options.preload !== false;
  private readonly transferEnabled = this.options.transferState !== false;
  private readonly bootstrapDefaults: DefaultsCollection | undefined;
  /** The context the server's values were evaluated for. They are another user's answers for any other. */
  private readonly seedContextSignature: string;
  private readonly lives = new WeakMap<FlagManager, Promise<void>>();
  private readonly loadState = signal<LoadState | null>(null);
  /**
   * The manager whose rules have loaded and been reported as working, at least once. Once set it
   * stays: a later failed reload or refresh keeps serving the rules already in memory, so it
   * must not bring a server-rendered value back.
   */
  private readonly verifiedLoad = signal<FlagManager | null>(null);
  private readonly loads = new WeakMap<FlagManager, Promise<void>>();
  private readonly evaluated = new Map<string, FlagValue>();
  private readonly revisionState = signal(0);
  /** The error `onError` last heard about, so a failure the SDK keeps reporting is reported once. */
  private lastReported: Error | null = null;

  readonly client: Zenmanage = inject(ZENMANAGE_CLIENT);

  /** The payload the browser started from, when there was one. */
  readonly bootstrap: BootstrapPayload | null;

  /**
   * The flag manager for the current context and defaults. It is replaced only when their
   * content changes: an equal-but-new `Context` keeps the same manager, so nothing reloads.
   */
  readonly manager: Signal<FlagManager>;
  readonly context: Signal<Context | undefined>;
  readonly defaults: Signal<DefaultsCollection | undefined>;

  /** `true` once the initial load has succeeded (or immediately when `preload` is off). */
  readonly isReady: Signal<boolean>;
  /** `true` only while the initial load is in flight; background refreshes don't set it. */
  readonly isLoading: Signal<boolean>;
  readonly error: Signal<Error | null>;
  /** Bumps after every successful `refresh()` so consumers re-evaluate. */
  readonly revision: Signal<number> = this.revisionState.asReadonly();

  readonly isReady$: Observable<boolean>;
  readonly isLoading$: Observable<boolean>;
  readonly error$: Observable<Error | null>;

  constructor() {
    this.bootstrap = this.resolveBootstrap();
    this.bootstrapDefaults = defaultsFromBootstrapPayload(this.bootstrap);
    this.seedContextSignature = describeContext(untracked(() => this.currentContext()));

    this.context = computed(() => this.currentContext());
    this.defaults = computed(() => this.currentDefaults());

    // `context` and `defaults` are often built inline, so compare them by content: a
    // new-but-equal object must not replace the flag manager, which would put every consumer
    // back into its loading state.
    const signature = computed(
      () => `${describeContext(this.currentContext())}|${describeDefaults(this.currentDefaults())}`
    );
    this.manager = computed(() => {
      signature();
      return untracked(() => this.buildManager());
    });

    const state = computed(() => {
      const current = this.loadState();
      return current !== null && current.manager === this.manager() ? current : null;
    });
    this.isLoading = computed(
      () => this.preloadEnabled && (state() === null || state()?.status === 'loading')
    );
    this.isReady = computed(() => !this.preloadEnabled || state()?.status === 'ready');
    this.error = computed(() => state()?.error ?? null);
    const live = computed(() => state()?.live ?? null);
    const loadVerified = computed(() => this.verifiedLoad() === this.manager());

    this.isReady$ = toObservable(this.isReady);
    this.isLoading$ = toObservable(this.isLoading);
    this.error$ = toObservable(this.error);

    registerInternals(this, {
      evaluated: this.evaluated,
      live,
      loadVerified,
      configuredDefaults: computed(() => readSource(this.options.defaults)),
      seedManager: this.manager(),
    });

    // The first load. A manager replaced later (a reactive context changed) loads here too.
    void this.ensureLoad(this.manager());
    if (this.isReactive(this.options.context) || this.isReactive(this.options.defaults)) {
      effect(() => {
        const next = this.manager();
        untracked(() => void this.ensureLoad(next));
      });
    }

    if (this.isServer && this.transferEnabled) {
      // Runs when the server serializes the page, after everything it rendered has been read.
      this.transferState.onSerialize(ZENMANAGE_STATE_KEY, () =>
        buildBootstrapPayload(Object.fromEntries(this.evaluated), {
          context: this.options.transferContext ? this.currentContext() : undefined,
        })
      );
    }
  }

  /** Resolves once the first load has finished, whether or not it succeeded. Never rejects. */
  whenReady(): Promise<void> {
    return this.ensureLoad(this.manager());
  }

  /** Loads every flag again. Rejects with the load error. */
  async preload(): Promise<void> {
    const target = this.manager();
    this.loads.delete(target);
    await this.ensureLoad(target);

    const error = this.error();
    if (error) {
      throw error;
    }
  }

  /**
   * Re-fetches rules from the API and re-evaluates every consumer. A refresh doesn't set
   * `isLoading`: consumers keep serving their last value, so gated UI doesn't unmount and
   * remount on every refresh.
   */
  async refresh(): Promise<void> {
    const target = this.manager();
    const done = this.pendingTasks.add();

    try {
      await target.refreshRules();
      const flags = await loadedFlags(target);

      // The context changed while this ran: the new manager's own load is the one that counts.
      if (target !== this.manager()) {
        return;
      }

      // A refresh that resolves can still leave a failure behind: a reload the SDK started on its
      // own can fail while the refresh succeeds elsewhere. The SDK answers, so read what it kept.
      const failure = this.readLoadError(target);

      this.loadState.set({
        manager: target,
        status: 'ready',
        error: failure,
        live: new Set(flags.map((flag) => flag.getKey())),
      });
      this.verifyLoad(target, failure);
      this.revisionState.update((revision) => revision + 1);

      if (failure) {
        this.reportOnce(failure);
      }
    } catch (refreshError) {
      // The SDK keeps the failure of a refresh that throws. Using its object, rather than a
      // wrapper of our own, keeps a later read of the same failure from being reported again.
      const resolved = this.readLoadError(target) ?? toError(refreshError);

      if (target === this.manager()) {
        this.loadState.update((current) =>
          current?.manager === target ? { ...current, error: resolved } : current
        );
        this.report(resolved);
      }

      throw resolved;
    } finally {
      done();
    }
  }

  /**
   * Evaluates a flag once the first load has finished. `manager` is the one the result belongs
   * to, so a caller can tell that the context changed while it waited.
   */
  async evaluate(
    key: string,
    defaultValue?: FlagValue,
    options?: FlagEvaluationOptions
  ): Promise<{ flag: Flag; manager: FlagManager }> {
    const done = this.pendingTasks.add();

    try {
      const base = this.manager();
      await this.ensureLoad(base);

      if (!this.preloadEnabled) {
        await this.ensureLive(base);
      }

      let target = base;
      if (options?.context) {
        target = target.withContext(options.context);
      }
      if (options?.defaults) {
        target = target.withDefaults(options.defaults);
      }

      const flag = await target.single(key, defaultValue);
      await this.reconcileLoadError(base);

      return { flag, manager: base };
    } finally {
      done();
    }
  }

  async getFlag(
    key: string,
    defaultValue?: FlagValue,
    options?: FlagEvaluationOptions
  ): Promise<Flag> {
    return (await this.evaluate(key, defaultValue, options)).flag;
  }

  /**
   * `true` only for a boolean flag that is on. A flag of another type is `false`, whatever
   * `defaultValue` says: the default is for a flag that doesn't exist.
   *
   * Without a `defaultValue`, a flag that doesn't exist takes the entry for `key` in the call's
   * `defaults`, then in the provider's, else `false`. Only a `true` entry turns it on.
   */
  async isEnabled(
    key: string,
    defaultValue?: boolean,
    options?: FlagEvaluationOptions
  ): Promise<boolean> {
    const { send } = readDefault(defaultValue, this.entryFor(key, options), false, readGateEntry);

    return (await this.getFlag(key, send, options)).isEnabled();
  }

  /**
   * Without a `defaultVariant`, a flag that doesn't exist takes the entry for `key` in the
   * call's `defaults`, then in the provider's, else `'control'`. An entry that isn't a string
   * reads as `""`.
   */
  async getVariant(
    key: string,
    defaultVariant?: string,
    options?: FlagEvaluationOptions
  ): Promise<string> {
    const { shown, send } = readDefault(
      defaultVariant,
      this.entryFor(key, options),
      'control',
      readVariantEntry
    );

    return coerceFlagValue(await this.getFlag(key, send, options), shown);
  }

  /**
   * Evaluates a flag and returns its value as the type of `defaultValue`: a boolean, number or
   * string, or a JSON object or array.
   */
  async getValue<T extends FlagValue>(
    key: string,
    defaultValue: T,
    options?: FlagEvaluationOptions
  ): Promise<FlagResolutionResult<T>> {
    const flag = await this.getFlag(key, defaultValue, options);

    return { key, value: coerceFlagValue(flag, defaultValue), flag };
  }

  /** Packages flag values for the browser. Call it after the server render has finished. */
  async getBootstrapPayload(options: RuntimeBootstrapOptions = {}): Promise<BootstrapPayload> {
    const target = this.manager();
    await this.ensureLoad(target);

    let flags: Record<string, FlagValue>;

    if (options.keys) {
      const wanted = new Set(options.keys);
      const loaded = await loadedFlags(target);
      flags = Object.fromEntries(
        loaded
          .filter((flag) => wanted.has(flag.getKey()))
          .map((flag) => [flag.getKey(), peekValue(flag)])
      );
    } else {
      // What the page displayed, including flags answered from a default: the browser has to
      // start from the same values or the first render won't match.
      flags = Object.fromEntries(this.evaluated);
    }

    return buildBootstrapPayload(flags, {
      context: options.includeContext ? this.currentContext() : undefined,
    });
  }

  // The entry a read that names no default falls back to: the call's collection comes before
  // the provider's, which a call's own collection would otherwise replace. Entries that came
  // from a bootstrap payload don't count: they are the server's answers for its own reads, and
  // for the user it rendered for, so another read or another context must not inherit them.
  private entryFor(key: string, options: FlagEvaluationOptions | undefined): FlagValue | undefined {
    return options?.defaults?.get(key) ?? readSource(this.options.defaults)?.get(key);
  }

  private isReactive(source: unknown): boolean {
    return typeof source === 'function';
  }

  private resolveBootstrap(): BootstrapPayload | null {
    if (this.options.bootstrap !== undefined) {
      return this.options.bootstrap;
    }

    if (this.isServer || !this.transferEnabled) {
      return null;
    }

    return parseBootstrapPayload(this.transferState.get(ZENMANAGE_STATE_KEY, null));
  }

  // Without an explicit context the browser evaluates for the user the server evaluated for.
  // Only when no `context` option was given at all: a signal that becomes undefined (a user
  // logging out) means "no context", not "the server's user".
  private currentContext(): Context | undefined {
    return this.options.context === undefined
      ? contextFromBootstrapPayload(this.bootstrap)
      : readSource(this.options.context);
  }

  // The server's values are fallbacks for the user it rendered for. Once the context changes
  // (someone else signed in) they would hand that user the previous user's targeted answers
  // whenever the rules can't load, so they are dropped.
  private currentDefaults(): DefaultsCollection | undefined {
    const forSeedContext = describeContext(this.currentContext()) === this.seedContextSignature;

    return mergeDefaults(
      readSource(this.options.defaults),
      forSeedContext ? this.bootstrapDefaults : undefined
    );
  }

  // The manager is copied even without a context or defaults, so this app's context and defaults
  // never reach the client's own manager, which other callers of the same client share. The copy
  // shares the client's rules, their expiry and the wait after a failed load.
  private buildManager(): FlagManager {
    let manager = this.client
      .flags()
      .withDefaults(this.currentDefaults() ?? new DefaultsCollection());
    const context = this.currentContext();

    if (context) {
      manager = manager.withContext(context);
    }

    return manager;
  }

  // With `preload` off nothing has read the rules when the first evaluation starts. Reading them
  // here tells which flags they contain, so a server value stops standing in for the live one.
  private ensureLive(target: FlagManager): Promise<void> {
    let live = this.lives.get(target);

    if (!live) {
      const record = (keys: Set<string>, error: Error | null = null): void => {
        const current = this.loadState();

        if (current?.manager === target && current.live === null) {
          this.loadState.set({ ...current, live: keys, error });
          this.verifyLoad(target, error);
        }
      };

      live = loadedFlags(target).then(
        (flags) => {
          // The SDK serves defaults rather than throwing when it can't load the rules, and
          // keeps the reason: without `preload` this is the only place a failure shows up.
          const failure = this.readLoadError(target);
          record(new Set(flags.map((flag) => flag.getKey())), failure);

          if (failure) {
            this.reportOnce(failure);
          }
        },
        () => record(new Set())
      );
      this.lives.set(target, live);
    }

    return live;
  }

  // One load per manager, started by whichever consumer asks first. Resolves whatever
  // happens: the SDK serves defaults instead of throwing when it can't load rules, and a
  // load that does throw is reported through `error` and `onError`.
  private ensureLoad(target: FlagManager): Promise<void> {
    let load = this.loads.get(target);

    if (!load) {
      load = this.startLoad(target);
      this.loads.set(target, load);
    }

    return load;
  }

  /**
   * Why the SDK last failed to load the rules, or `null`. The SDK keeps the same error until a
   * later attempt replaces it or a load succeeds. A mock manager in an app's tests may have no
   * `getLoadError()`: then nothing is reported.
   */
  private readLoadError(manager: FlagManager): Error | null {
    return typeof manager.getLoadError === 'function' ? manager.getLoadError() : null;
  }

  /**
   * Brings `error` in line with what the SDK kept after a read. Any read can start a load: the
   * first one when `preload` is off, and a reload once `cacheTtl` has passed. A reload that
   * fails is reported (once, as for the first load) and a later retry that succeeds clears the
   * error, with no explicit `refresh()`. Only `error` changes for a failure: `isReady` keeps what
   * the first load decided. A mock manager without `getLoadError()` leaves `error` alone.
   */
  private async reconcileLoadError(target: FlagManager): Promise<void> {
    const current = this.loadState();

    if (
      current?.manager !== target ||
      current.status === 'loading' ||
      target !== this.manager() ||
      typeof target.getLoadError !== 'function'
    ) {
      return;
    }

    const failure = this.readLoadError(target);

    if (failure) {
      if (current.error !== failure) {
        this.loadState.set({ ...current, error: failure });
        this.reportOnce(failure);
      }
      return;
    }

    if (current.error === null) {
      return;
    }

    // The SDK has no failure any more: a retry succeeded. A first load that failed has no list
    // of live flags (and isn't ready), so read them from the rules now in memory.
    const flags = current.status === 'failed' ? await loadedFlags(target) : null;
    const latest = this.loadState();

    if (latest?.manager !== target || target !== this.manager() || this.readLoadError(target)) {
      return;
    }

    this.loadState.set({
      manager: target,
      status: 'ready',
      error: null,
      live: flags ? new Set(flags.map((flag) => flag.getKey())) : latest.live,
    });
    this.verifyLoad(target, null);

    if (flags) {
      // Consumers served a default while the load had failed: read the flags again.
      this.revisionState.update((revision) => revision + 1);
    }
  }

  /**
   * Remembers that the rules loaded without a failure. Only a manager with `getLoadError()` can
   * vouch for that, so a mock without it never counts: its empty list can't be told apart from a
   * failed load.
   */
  private verifyLoad(target: FlagManager, failure: Error | null): void {
    if (failure === null && typeof target.getLoadError === 'function') {
      this.verifiedLoad.set(target);
      clientsWithRules.add(this.client);
    }
  }

  /** Tells `onError` about a failure and remembers it. */
  private report(error: Error): void {
    this.lastReported = error;
    this.options.onError?.(error);
  }

  /**
   * Tells `onError` about a failure the SDK keeps reporting only the first time. The SDK pauses
   * after a failed load and shares its error with every manager made from the client, so a new
   * manager, a re-read or `preload()` inside that pause sees the failure it already reported.
   */
  private reportOnce(error: Error): void {
    if (this.lastReported !== error) {
      this.report(error);
    }
  }

  private startLoad(target: FlagManager): Promise<void> {
    if (!this.preloadEnabled) {
      this.loadState.set({ manager: target, status: 'ready', error: null, live: null });
      return Promise.resolve();
    }

    this.loadState.set({ manager: target, status: 'loading', error: null, live: null });
    // Keeps a server render (and `whenStable`) waiting until the rules are in.
    const done = this.pendingTasks.add();

    const settle = (next: Omit<LoadState, 'manager'>): void => {
      // A newer manager started loading meanwhile: its load is the one that counts.
      if (this.loadState()?.manager === target) {
        this.loadState.set({ manager: target, ...next });

        if (next.status === 'ready') {
          this.verifyLoad(target, next.error);
        }
      }
    };

    return loadedFlags(target)
      .then(
        (flags) => {
          const live = new Set(flags.map((flag) => flag.getKey()));
          // The SDK serves defaults rather than throwing when it can't load the rules, and keeps
          // the reason, so a failed load is read from the manager.
          const failure = this.readLoadError(target);

          if (failure) {
            // With rules from an earlier load the service is ready all the same
            const hasRules = flags.length > 0 || clientsWithRules.has(this.client);
            settle({ status: hasRules ? 'ready' : 'failed', error: failure, live });
            this.reportOnce(failure);
            return;
          }

          settle({ status: 'ready', error: null, live });
        },
        (loadError: unknown) => {
          const resolved = toError(loadError);
          settle({ status: 'failed', error: resolved, live: new Set() });
          this.report(resolved);
        }
      )
      .finally(done);
  }
}
