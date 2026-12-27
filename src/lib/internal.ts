import type { Signal } from '@angular/core';
import type { DefaultsCollection, FlagManager, FlagValue } from '@zenmanage/sdk';

/**
 * Bookkeeping the flag helpers share with the service. Kept out of the service's public type:
 * it isn't API.
 */
export interface ServiceInternals {
  /** The flags `injectFlag` and the directives have read, for the bootstrap payload. */
  evaluated: Map<string, FlagValue>;
  /**
   * Which flags the loaded rules contain, or `null` until they have loaded. Never a default the
   * SDK served because they couldn't load (see `loadedFlags`). Tells "the live value" apart from
   * "the SDK fell back to the default because nothing loaded".
   */
  live: Signal<ReadonlySet<string> | null>;
  /**
   * Whether the current manager's rules have loaded without a failure, as an SDK that reports
   * failures (`getLoadError()`, 5.2.0) can say. Stays true after a later failed reload: the
   * rules already in memory keep answering. Without it an empty `live` can't be told apart from
   * a load that failed.
   */
  loadVerified: Signal<boolean>;
  /**
   * The `defaults` the app configured, without the entries taken from a bootstrap payload. Those
   * are the server's answers to other reads, so a read that names no default doesn't fall back
   * to them: the payload only seeds what shows until the rules load.
   */
  configuredDefaults: Signal<DefaultsCollection | undefined>;
  /**
   * The manager the bootstrap payload was evaluated for. Once the context or defaults change
   * the service has another one, and the server's values no longer apply to it.
   */
  seedManager: FlagManager;
}

const internals = new WeakMap<object, ServiceInternals>();

export function registerInternals(service: object, value: ServiceInternals): void {
  internals.set(service, value);
}

export function internalsOf(service: object): ServiceInternals {
  const value = internals.get(service);

  if (!value) {
    throw new Error('This Zenmanage service was not created by provideZenmanage().');
  }

  return value;
}
