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

An array default now always gives an array from `getValue()`, `injectFlag`, `injectConfig`, and `getFlagValue`. A flag that holds no array reads as `[]`, where it used to give `{}` or the flag's JSON object. A server value of another shape starts an array default at `[]` too, so the browser matches the server.

**Check this before upgrading.**

- A string or number flag that you read as a boolean switches from on to off if its value was not empty or zero. With `invert`, it switches the other way.
- `*zenmanageIfVariant` and `expectedVariant` no longer match `'true'` or `'false'` against a boolean flag. Use `*zenmanageIfFlag` or a guard without `expectedVariant`.
- If your own code calls `asBool()` on a `Flag`, `@zenmanage/sdk` 4.0.0 makes it `true` for every flag that isn't a boolean. Use `flag.isEnabled()` instead.
