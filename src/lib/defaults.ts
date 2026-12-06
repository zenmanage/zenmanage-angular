import { DefaultsCollection, type FlagValue } from '@zenmanage/sdk';

/** Combines two collections. `base` wins where both define a key. */
export function mergeDefaults(
  base?: DefaultsCollection,
  bootstrap?: DefaultsCollection
): DefaultsCollection | undefined {
  if (!base && !bootstrap) {
    return undefined;
  }

  const merged = new DefaultsCollection();

  for (const source of [bootstrap, base]) {
    if (!source) {
      continue;
    }

    for (const key of source.keys()) {
      const value = source.get(key);
      if (value !== undefined) {
        merged.set(key, value);
      }
    }
  }

  return merged;
}

/** Lists a collection's entries in key order, so two equal collections describe the same. */
export function describeDefaults(defaults: DefaultsCollection | undefined): string {
  if (defaults === undefined) {
    return '';
  }

  return JSON.stringify(
    defaults
      .keys()
      .sort()
      .map((key) => [key, defaults.get(key)])
  );
}

/** What a read that may name no default of its own settles on. */
export interface ReadDefault<T> {
  /** What shows until the flag has landed, and the type the result is read as. */
  shown: T;
  /** The default handed to the SDK, as the collection holds it. */
  send: FlagValue;
}

/**
 * A default named on the read always wins, as an inline default does in `@zenmanage/sdk`.
 * Without one, the collection's `entry` applies, then `builtIn`. The entry goes to the SDK as
 * it is, so the flag and its usage report carry what the collection holds, while `shown` reads
 * it as the type the read gives.
 */
export function readDefault<T extends boolean | string>(
  named: T | undefined,
  entry: FlagValue | undefined,
  builtIn: T,
  readEntry: (entry: FlagValue) => T
): ReadDefault<T> {
  if (named !== undefined) {
    return { shown: named, send: named };
  }

  if (entry === undefined) {
    return { shown: builtIn, send: builtIn };
  }

  return { shown: readEntry(entry), send: entry };
}

/** Only a `true` entry turns a boolean read, directive or guard on. */
export const readGateEntry = (entry: FlagValue): boolean => entry === true;

/** An entry that isn't a string reads as `""`, as a flag of another type does. */
export const readVariantEntry = (entry: FlagValue): string =>
  typeof entry === 'string' ? entry : '';
