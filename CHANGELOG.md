# @zenmanage/angular

## [Unreleased]

### Minor Changes

- This package now needs `@zenmanage/sdk` 5.4.0 or later, so the peer dependency range is `^5.4.0` (it was `^5.3.0`). Update both together. (ZEN-2337)
- When a `refresh()` fails, reads and directives keep the values from the rules they already have. Before, they could fall back to your defaults. This comes with `@zenmanage/sdk` 5.4.0. (ZEN-2337)
- `isReady()` stays `true` when the context or defaults change after a failed `refresh()`, because the rules from the earlier load still work. Before, it became `false`, which could hide content you show only when it is `true`. `error` is still set. (ZEN-2337)
- `getServerFlags()` returns your `defaults` when the rules can't be loaded. Before, it returned an empty list. This comes with `@zenmanage/sdk` 5.4.0. (ZEN-2337)

## 2.5.1

### Patch Changes

- Ready for the versions of `@zenmanage/sdk` after 5.3.2, in which `all()` lists your defaults when the rules can't be loaded (up to 5.3.2 it lists nothing). The service took any list with flags in it for rules that had loaded. So on a server-rendered page whose browser can't load the rules, the server's values would have been replaced by your defaults, and `getBootstrapPayload()` on the server would have sent your `defaults` to the browser as flag values. Now the server's values stay on screen and the payload holds only flags from the rules, as before. Update this package before, or together with, `@zenmanage/sdk`. Nothing changes with 5.3.2 or earlier. (ZEN-2547)

## 2.5.0

### Minor Changes

- Updated the development dependencies `jsdom` (29.1.1 to 31.3.0), `eslint` (10.16.0 to 10.17.0), `@changesets/cli` (3.1.0 to 3.2.0), `@types/node` (22.20.7 to 22.20.8) and `prettier` (3.10.2 to 3.10.3), and the `changesets/action` action (2.1.2 to 2.2.0) that publishing uses, and reformatted the example files to match prettier. These updates don't change the code or what you install.

## 2.4.0

### Minor Changes

- Hashed identifiers: the API can now list the identifiers that rules and segments target as hashes. Pass the context's identifier as it is: `@zenmanage/sdk` hashes it the same way before it compares, in the browser, on the server and for the context transferred to the browser. This needs `@zenmanage/sdk` 5.3.0 or later, so the peer range is now `^5.3.0` (it was `^4.0.0 || ^5.0.0`): install `@zenmanage/sdk` 5.3.0 or later with this release.

### Patch Changes

- Updated the development dependencies `@typescript-eslint/parser` and `@typescript-eslint/eslint-plugin` (8.74.0 to 8.76.0) and `eslint-config-prettier` (10.1.9 to 10.2.0), and pinned the GitHub Actions that CI and publishing use by commit SHA. These updates don't change the code or what you install.

## 2.3.2

### Patch Changes

- Updated the development dependency `prettier` (3.10.1 to 3.10.2) and reformatted the example files to match it. These updates don't change what you install or how the SDK behaves.
- The development type-check of `src` and `tests` now runs on TypeScript 7 (a development dependency only). The compiler that builds the package is unchanged.

## 2.3.1

### Patch Changes

- 64ba405: On a server-rendered page, a rules load that works and holds no flags now ends the server's value: `injectFlag()` and the helpers built on it show your default, as they do for any other flag the rules don't hold. Before, the browser kept the server's value, because an empty list looked the same as a load that failed. A load that fails still keeps the server's value. This needs `@zenmanage/sdk` 5.2.0 or later: with an earlier version an empty list keeps the server's value, as before.

- Updated the development dependencies `@angular/common`, `@angular/compiler`, `@angular/compiler-cli`, `@angular/core`, `@angular/platform-browser`, `@angular/platform-server` and `@angular/router` (20.3.35 to 20.3.36). The peer dependency ranges don't change. These updates don't change the code or what you install.

## 2.3.0

### Minor Changes

- 4e29053: A rules load that fails is now reported. Before, the SDK served your defaults and nothing said the load had failed, so `error()` stayed `null`, `onError` wasn't called and `isReady()` was `true`, the same as for an environment with no flags. Now `error()` is set and `onError` is called once for the failure, and `isEnabled()`, `injectFlag()` and the rest still serve your defaults. A failed first load (the preload) also sets `isReady()` to `false`. Any read can start a load, so a failure is reported by the read that met it: the first one with `preload: false`, or a reload after `cacheTtl`. Those, and a failed `refresh()`, leave `isReady()` alone. The error clears when a later load or `refresh()` succeeds, without a `refresh()` if a read's retry works, and a service whose preload failed becomes ready again.

  This needs `@zenmanage/sdk` 5.2.0 or later. With an earlier version nothing is reported, as before. The peer range doesn't change.

## 2.2.0

### Minor Changes

- The `defaults` collection now applies to `injectBooleanFlag`, `injectVariant`, `isEnabled`, `getVariant`, `*zenmanageIfFlag`, `*zenmanageIfVariant` and the route guards when you don't give them a default of their own. Before, their built-in `false` and `'control'` always won, so the collection never reached them. This covers the collection in `provideZenmanage` and the one passed on a single call or guard, which comes first.

  If you pass `defaults`, check its entries before upgrading: for a flag that doesn't exist or can't be loaded, a variant read now gives the entry instead of `'control'` (an entry that isn't a string reads as `""`), and a `true` entry now turns a boolean read, directive or guard on (or off, with `invert`).

  A default you name on the read still wins, as in `@zenmanage/sdk`. `injectFlag`, `injectConfig` and `getValue` always take a default and are unchanged. The README now has a Defaults section that says so.

## 2.1.0

### Minor Changes

- Moved the development tools to new major versions: Vitest and `@vitest/coverage-v8` (4.1.12 to 5.1.2), ESLint (8.57.1 to 10.16.0, with the lint rules now in the flat `eslint.config.js`) and `eslint-config-prettier` (9.1.2 to 10.1.9). This adds the development dependencies `@eslint/js` 10.0.1 and `globals` 17.15.0. These updates don't change the code or what you install.

### Patch Changes

- Updated the development dependency `@changesets/cli` (3.0.3 to 3.1.0). This also clears a medium `glob` advisory in the development tree.

## 2.0.0

### Major Changes

- bc2f4b8: **Breaking:** flags are no longer converted when they are read as another type, and `@zenmanage/sdk` 4.0.0 or newer is now required. Install it together with this release.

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

- e7ce628: **Breaking:** Node.js 22.12 or newer is now required. Node.js 20 is end-of-life and is no longer tested or listed in `engines`.

### Patch Changes

- Development dependency updates: `@changesets/cli` 2 to 3, `vitest` and `@vitest/coverage-v8` 1 to 4, `jsdom` 24 to 29 and `typescript-eslint` 6 to 8, and in the smoke app `vitest` 1 to 5, `jsdom` 24 to 31 and `@types/node` 22 to 26. The release workflow now runs on Node 22. The README links to the website docs.
- `@zenmanage/sdk` 5 is now supported. The peer dependency range is `^4.0.0 || ^5.0.0`.

## 1.0.0

First public release. The API below is the 1.0 surface, and semantic versioning applies from here. The Changed, Removed, and Fixed entries are relative to the internal 0.1.0 snapshot.

### Added

- `provideZenmanage`, `ZenmanageModule.forRoot`, `ZenmanageFlagsService`, the `*zenmanageIfFlag` and `*zenmanageIfVariant` directives, and the `canActivateFlag`, `canMatchFlag`, and `ZenmanageFlagGuard` route guards.
- `injectFlag`, `injectBooleanFlag`, `injectVariant`, and `injectConfig`, which return signals for the value, loading state, error, and the SDK's `Flag`.
- JSON flags. Pass an object or array as the default to `injectFlag` or `injectConfig` and read the flag's JSON value. `ZenmanageFlagsService.getValue` reads them too.
- Reactive keys, context, and defaults. `injectFlag` takes a signal or function for the key, the default, and its own context, and `provideZenmanage`'s `context` and `defaults` options take a signal or function. Changing any of them re-evaluates every flag on screen.
- The package identifies itself to the API as `zenmanage-angular/<version>` instead of the base SDK's `zenmanage-javascript`. This relies on `ConfigBuilder.withClientAgent()` from `@zenmanage/sdk` 3.5.0.
- Angular SSR. The server evaluates flags while it renders and waits for them (through `PendingTasks`), then hands the flags the page read to the browser through `TransferState`. The browser starts from them, so its first render matches the server HTML. Once the browser's rules load, its own evaluation replaces the server's value; if they never load, the server's value stays. Set `transferContext` to send the user's context too. A flag read for a context of its own is left out of the payload, and the server's values stop serving as fallbacks once the context changes. See `docs/SSR.md`.
- `getFlagValue`, `getServerFlag`, `getServerFlags`, `getBootstrapPayload`, `createServerManager`, `createServerClient`, and `clearServerClients` for server code outside a component. On a server `provideZenmanage` and these helpers share one client per configuration, so a request reuses the rules the one before it fetched. Server clients cache rules for 60 seconds unless you set `cacheTtl`.
- `ZenmanageFlagsService.revision`, `whenReady()`, `preload()`, `refresh()`, and `getBootstrapPayload()`, and signals for `isReady`, `isLoading`, `error`, `manager`, `context`, and `defaults`.
- A `loading` template for both directives, and `default`, `invert`, and `context` inputs on both.
- Works zone-based and zoneless, on Angular 20, 21, and 22.

### Changed

- Angular 20 or newer and `@zenmanage/sdk` 3.5.1 or newer are now required. Angular 17 to 19 are no longer supported.
- The first load starts when the application does, but it no longer blocks application startup. Before, an `APP_INITIALIZER` waited for it. Components show `isLoading` until the flags are in.
- Evaluations wait for the first load, so every consumer reads from the same cache. Before, each could trigger its own rules fetch.
- A result only counts for the key and context that produced it. Before, a slow response for an old key or context could overwrite a newer one.
- `refresh()` re-fetches rules from the API and re-evaluates every consumer. Before, it re-read the cache. A refresh doesn't set `isLoading`, so the directives keep their content mounted while it runs.
- A failed first load settles on the defaults, sets `error`, and calls `onError`, instead of leaving consumers waiting.
- `injectFlag('k', false).value()` is typed `boolean`, and `injectFlag('k', 'control').value()` is `string`. The literal default doesn't leak into the type.
- The directives evaluate with signals, and render their `else` template for a flag that is off. They show the `loading` template (or nothing) until the first value arrives. Before, they showed nothing until a promise resolved, and rendered `else` when an evaluation threw.
- `*zenmanageIfFlag`'s `default` input is a boolean.
- `ZenmanageFlagsService` exposes the client as `client` and the manager as the `manager()` signal.
- The package root points at the built output, so `npm publish` from the repository root ships a working package.

### Removed

- `getRuntimeSnapshot()`, `markReadyWithoutPreload()`, the `ZENMANAGE_FLAG_MANAGER` token, and `createZenmanageProviders`, `createZenmanageFlagManager`, `createZenmanageClient`. Use the service's signals and `provideZenmanage`.
- `docs/PUBLISHING.md`. Releases go out through Changesets; see `CONTRIBUTING.md`.

### Fixed

- `npm publish` shipped a package whose root `package.json` had no entry point.

## 0.1.0

### Added

- Initial Angular SDK package built on top of `@zenmanage/sdk`.
- `provideZenmanage` standalone provider factory and `ZenmanageModule.forRoot` support.
- `ZenmanageFlagsService` for flag evaluation and refresh.
- `ZenmanageIfFlagDirective` and `ZenmanageIfVariantDirective` structural directives.
- Route guard helpers: `canActivateFlag`, `canMatchFlag`, and class-based `ZenmanageFlagGuard`.
