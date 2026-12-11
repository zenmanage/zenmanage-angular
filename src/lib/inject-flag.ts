import {
  DestroyRef,
  assertInInjectionContext,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import type { Flag, FlagManager, FlagValue } from '@zenmanage/sdk';
import { readDefault, readGateEntry, readVariantEntry, type ReadDefault } from './defaults';
import { internalsOf } from './internal';
import type {
  FlagResult,
  InjectFlagOptions,
  MaybeSource,
  VariantResult,
  WidenFlagValue,
} from './types';
import { coerceFlagValue, coercePayloadValue } from './coerce';
import {
  ZenmanageFlagsService,
  describeContext,
  readSource,
  toError,
} from './zenmanage-flags.service';

interface Resolution<T> {
  key: string;
  manager: FlagManager;
  contextSignature: string;
  flag: Flag | null;
  value: T;
  error: Error | null;
}

/**
 * Reads a flag as signals. Call it in an injection context (a constructor or a field
 * initializer). `key`, `defaultValue` and `options.context` accept a signal or a function, and
 * the signals update when any of them, the service's context or a refresh changes.
 *
 * The value is the default until the first evaluation has landed. A result only counts for
 * the key, context and flag manager that produced it, so switching any of them never shows the
 * previous answer. A refresh keeps the last value on screen while it re-evaluates.
 */
export function injectFlag<T extends FlagValue>(
  key: MaybeSource<string>,
  defaultValue: MaybeSource<T>,
  options: InjectFlagOptions = {}
): FlagResult<WidenFlagValue<T>> {
  assertInInjectionContext(injectFlag);

  return readFlag<T>(
    key,
    () => {
      const named = readSource(defaultValue);
      return { shown: named, send: named };
    },
    options
  );
}

/**
 * The read behind `injectFlag` and the shorthands. `fallback` says what shows until the flag has
 * landed and what the SDK is given as its default: for a read that names none, the
 * configured `defaults` entry for the key.
 */
function readFlag<T extends FlagValue>(
  key: MaybeSource<string>,
  fallback: () => ReadDefault<T>,
  options: InjectFlagOptions
): FlagResult<WidenFlagValue<T>> {
  const service = inject(ZenmanageFlagsService);
  const { evaluated, live, loadVerified, seedManager } = internalsOf(service);
  const currentKey = computed(() => readSource(key));
  const currentRead = computed(fallback, {
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  const currentDefault = computed(() => currentRead().shown);
  const currentContext = computed(() => readSource(options.context));
  const contextSignature = computed(() => describeContext(currentContext()));
  const resolution = signal<Resolution<WidenFlagValue<T>> | null>(null);
  let evaluation = 0;
  let isDestroyed = false;

  inject(DestroyRef).onDestroy(() => {
    isDestroyed = true;
  });

  async function evaluate(): Promise<void> {
    evaluation += 1;
    const current = evaluation;
    const evaluatedKey = currentKey();
    const read = untracked(currentRead);
    const fallback = read.shown;
    const signature = contextSignature();
    const context = currentContext();

    try {
      // Waits for the service's load, so every consumer reads from the same warm cache instead
      // of each triggering its own rules fetch. If the load failed, the SDK answers with the
      // default and the service's error is surfaced.
      const { flag, manager } = await service.evaluate(evaluatedKey, read.send, { context });

      if (current === evaluation && !isDestroyed) {
        const value = coerceFlagValue(flag, fallback);
        // The payload is what the page shows for the service's context. A flag read for a
        // context of its own would put another user's answer where the base context's belongs.
        if (context === undefined) {
          evaluated.set(evaluatedKey, value);
        }
        resolution.set({
          key: evaluatedKey,
          manager,
          contextSignature: signature,
          flag,
          value,
          error: null,
        });
      }
    } catch (error) {
      if (current === evaluation && !isDestroyed) {
        resolution.set({
          key: evaluatedKey,
          manager: untracked(service.manager),
          contextSignature: signature,
          flag: null,
          value: fallback as WidenFlagValue<T>,
          error: toError(error),
        });
      }
    }
  }

  // A result only counts for the key, manager and context that produced it. After any of them
  // changes, the previous result is ignored until the new one lands. A refresh keeps the last
  // value on screen while re-evaluating.
  const settled = computed(() => {
    const result = resolution();

    return result !== null &&
      result.key === currentKey() &&
      result.manager === service.manager() &&
      result.contextSignature === contextSignature()
      ? result
      : null;
  });

  // The payload's value for this key, while it's the best answer there is: what the server read,
  // until the browser's rules have loaded and its own evaluation replaces it. Without it the
  // browser would render the default first and swap, which doesn't match the server's HTML. If
  // the rules never load, or a load fails, it stays. It applies only to the manager the payload
  // was evaluated for, and not to a context of this call's own.
  const seed = computed(() => {
    const flags = service.bootstrap?.flags;
    const seededKey = currentKey();

    if (
      flags === undefined ||
      // A key the payload doesn't hold, even one every object inherits, such as `constructor`.
      !Object.prototype.hasOwnProperty.call(flags, seededKey) ||
      flags[seededKey] === undefined ||
      service.manager() !== seedManager ||
      currentContext() !== undefined
    ) {
      return undefined;
    }

    // The SDK answers with no flags, rather than an error, when it can't reach the API. From
    // `@zenmanage/sdk` 5.2.0 it also keeps the reason (`error` is set), so an empty list from a
    // load that worked is an environment with no flags: the browser shows the caller's default,
    // and a later failed reload doesn't bring the server's value back. An earlier SDK can't say,
    // so there an empty list keeps the server's value, as does a load that failed.
    const loaded = live();
    const rulesLoaded = loaded !== null && (loaded.size > 0 || loadVerified());
    return rulesLoaded && settled() !== null
      ? undefined
      : coercePayloadValue(flags[seededKey], currentDefault());
  });

  const value = computed<WidenFlagValue<T>>(() => {
    const seeded = seed();

    if (seeded !== undefined) {
      return seeded;
    }

    const result = settled();
    return result ? result.value : (currentDefault() as WidenFlagValue<T>);
  });

  effect(() => {
    currentKey();
    currentRead();
    contextSignature();
    service.manager();
    service.revision();
    untracked(() => void evaluate());
  });

  return {
    key: currentKey,
    value,
    flag: computed(() => settled()?.flag ?? null),
    isLoading: computed(() => seed() === undefined && (service.isLoading() || settled() === null)),
    error: computed(() => service.error() ?? settled()?.error ?? null),
    refresh: () => service.refresh(),
  };
}

/**
 * Reads a boolean flag. A default you name wins. Without one, a flag that doesn't exist takes
 * the `defaults` entry for the key (only `true` turns it on), else `false`.
 */
export function injectBooleanFlag(
  key: MaybeSource<string>,
  defaultValue?: MaybeSource<boolean | undefined>,
  options: InjectFlagOptions = {}
): FlagResult<boolean> {
  assertInInjectionContext(injectBooleanFlag);
  const { configuredDefaults } = internalsOf(inject(ZenmanageFlagsService));

  return readFlag<boolean>(
    key,
    () =>
      readDefault(
        readSource(defaultValue),
        configuredDefaults()?.get(readSource(key)),
        false,
        readGateEntry
      ),
    options
  );
}

/**
 * Reads a string flag. A default you name wins. Without one, a flag that doesn't exist takes
 * the `defaults` entry for the key (one that isn't a string reads as `""`), else `'control'`.
 */
export function injectVariant(
  key: MaybeSource<string>,
  defaultVariant?: MaybeSource<string | undefined>,
  options: InjectFlagOptions = {}
): VariantResult {
  assertInInjectionContext(injectVariant);
  const { configuredDefaults } = internalsOf(inject(ZenmanageFlagsService));

  const result = readFlag<string>(
    key,
    () =>
      readDefault(
        readSource(defaultVariant),
        configuredDefaults()?.get(readSource(key)),
        'control',
        readVariantEntry
      ),
    options
  );

  return {
    key: result.key,
    variant: result.value,
    flag: result.flag,
    isLoading: result.isLoading,
    error: result.error,
    refresh: result.refresh,
  };
}

export function injectConfig<T extends FlagValue>(
  key: MaybeSource<string>,
  defaultValue: MaybeSource<T>,
  options?: InjectFlagOptions
): FlagResult<WidenFlagValue<T>> {
  assertInInjectionContext(injectConfig);
  return injectFlag<T>(key, defaultValue, options);
}
