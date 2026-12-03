---
'@zenmanage/angular': major
---

**Breaking:** flags are no longer converted when they are read as another type, and `@zenmanage/sdk` 4.0.0 or newer is now required. Install it together with this release.

A boolean read is `true` only for a boolean flag that is on. This covers `isEnabled()`, `getValue()`, `injectFlag`, `injectBooleanFlag`, `getFlagValue`, `*zenmanageIfFlag`, and the route guards without `expectedVariant`. A flag of another type is `false`, even when the default is `true`. A missing flag still gets the default.

| Flag value | Read as                 | Before   | Now     |
| ---------- | ----------------------- | -------- | ------- |
| `42`       | boolean                 | `true`   | `false` |
| `"on"`     | boolean                 | `true`   | `false` |
| `true`     | string (`getVariant()`) | `"true"` | `""`    |
| `42`       | string                  | `"42"`   | `""`    |
| `true`     | number                  | `1`      | `0`     |
| `"42"`     | number                  | `42`     | `0`     |

An array default now always gives an array from `getValue()`, `injectFlag`, `injectConfig`, and `getFlagValue`. A flag that holds no array reads as `[]`, where it used to give `{}` or the flag's JSON object.

`injectFlag` and the directives now read a value from a bootstrap payload (`TransferState` or the `bootstrap` option) the same way, so the browser's first render matches the server. Before, they skipped a value of another type than the default and showed the default: from a `getBootstrapPayload` payload that held a number, `injectFlag(key, true)` was `true` where the server read `false`, and stayed `true` if the rules never loaded. It now starts at `false`, with `isLoading` false. Other defaults start at `0`, `""`, `{}`, or `[]`. An object default also takes a JSON array from the payload, since the server returns it. A key the payload doesn't hold still starts from the default.

**Check this before upgrading.**

- A string or number flag that you read as a boolean switches from on to off if its value was not empty or zero. With `invert`, it switches the other way.
- `*zenmanageIfVariant` and `expectedVariant` no longer match `'true'` or `'false'` against a boolean flag. Use `*zenmanageIfFlag` or a guard without `expectedVariant`.
- `TransferState` holds one value for each key. If a page reads a flag with defaults of two types, the reads that don't match that value now start at `false`, `0`, `""`, `{}`, or `[]` instead of their default, and stay there if the rules never load. Read each flag as one type.
- If your own code calls `asBool()` on a `Flag`, `@zenmanage/sdk` 4.0.0 makes it `true` for every flag that isn't a boolean. Use `flag.isEnabled()` instead.
