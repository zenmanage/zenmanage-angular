import type { Flag, FlagValue } from '@zenmanage/sdk';
import type { WidenFlagValue } from './types';

/**
 * Reads a flag as the type of `fallback`: a boolean, number or string, or a JSON object or array.
 * Values aren't converted: a flag of another type reads as `false`, `0`, `""`, `{}` or `[]`.
 */
export function coerceFlagValue<T extends FlagValue>(flag: Flag, fallback: T): WidenFlagValue<T> {
  // Not asBool(), which is `true` for every flag that isn't a boolean.
  if (typeof fallback === 'boolean') {
    return flag.isEnabled() as WidenFlagValue<T>;
  }

  if (typeof fallback === 'number') {
    return flag.asNumber() as WidenFlagValue<T>;
  }

  if (typeof fallback === 'string') {
    return flag.asString() as WidenFlagValue<T>;
  }

  return asDefaultShape(flag.asJson(), fallback) as WidenFlagValue<T>;
}

/**
 * An array default is typed to give an array, and the caller may call `map` on it. Anything else
 * read through one, such as the `{}` `asJson()` gives for a flag without JSON or a JSON flag's
 * object, is `[]`. Every other value is returned as it is.
 */
export function asDefaultShape(value: FlagValue, fallback: FlagValue): FlagValue {
  return Array.isArray(fallback) && !Array.isArray(value) ? [] : value;
}
