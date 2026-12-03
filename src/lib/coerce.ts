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
 * Reads a value from a bootstrap payload as `coerceFlagValue` reads the flag it came from. A
 * payload built from the flags' own values can hold a value of another type than `fallback`,
 * and the server read that flag as `false`, `0`, `""`, `{}` or `[]`.
 */
export function coercePayloadValue<T extends FlagValue>(
  value: FlagValue,
  fallback: T
): WidenFlagValue<T> {
  if (typeof fallback === 'boolean') {
    return (value === true) as WidenFlagValue<T>;
  }

  if (typeof fallback === 'number') {
    return (typeof value === 'number' ? value : 0) as WidenFlagValue<T>;
  }

  if (typeof fallback === 'string') {
    return (typeof value === 'string' ? value : '') as WidenFlagValue<T>;
  }

  const json = typeof value === 'object' && value !== null ? value : {};
  return asDefaultShape(json, fallback) as WidenFlagValue<T>;
}

/**
 * An array default is typed to give an array, and the caller may call `map` on it. Anything else
 * read through one, such as the `{}` `asJson()` gives for a flag without JSON or a JSON flag's
 * object, is `[]`. Every other value is returned as it is.
 */
function asDefaultShape(value: FlagValue, fallback: FlagValue): FlagValue {
  return Array.isArray(fallback) && !Array.isArray(value) ? [] : value;
}
