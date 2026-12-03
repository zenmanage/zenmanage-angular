import type { FlagValue } from '@zenmanage/sdk';
import { flag } from './fakeApi';

interface MistypedRead {
  name: string;
  key: string;
  value: Parameters<typeof flag>[1];
  fallback: FlagValue;
  /** What the server reads, and so what a browser has to start from. */
  expected: FlagValue;
}

const plain = { theme: 'plain' };

/**
 * Flags read with a default of another type. No default equals what the server reads, so a read
 * that shows its default can't pass. The server and browser tests share these: they run in
 * different environments and have to agree.
 */
export const MISTYPED_READS: MistypedRead[] = [
  { name: 'a number as a boolean', key: 'limit', value: 7, fallback: true, expected: false },
  { name: 'a string as a boolean', key: 'word', value: 'false', fallback: true, expected: false },
  { name: 'JSON as a boolean', key: 'panel', value: { on: true }, fallback: true, expected: false },
  { name: 'a boolean as a string', key: 'beta', value: true, fallback: 'control', expected: '' },
  { name: 'a number as a string', key: 'retries', value: 3, fallback: 'control', expected: '' },
  { name: 'a boolean as a number', key: 'dark', value: true, fallback: 9, expected: 0 },
  { name: 'a numeric string as a number', key: 'size', value: '42', fallback: 9, expected: 0 },
  { name: 'a boolean as an object', key: 'promo', value: false, fallback: plain, expected: {} },
  { name: 'a number as an object', key: 'timeout', value: 1500, fallback: plain, expected: {} },
  { name: 'a string as an object', key: 'mode', value: 'stepper', fallback: plain, expected: {} },
  // Not mistyped to the server: both are JSON, and it returns the array.
  { name: 'an array as an object', key: 'steps', value: [1, 2], fallback: plain, expected: [1, 2] },
];

export const MISTYPED_FLAGS = MISTYPED_READS.map(({ key, value }) => flag(key, value));

/** The payload `getBootstrapPayload` builds for those flags: their own values. */
export const MISTYPED_VALUES: Record<string, FlagValue> = Object.fromEntries(
  MISTYPED_READS.map(({ key, value }) => [key, value])
);
