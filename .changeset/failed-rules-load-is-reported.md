---
'@zenmanage/angular': minor
---

A rules load that fails is now reported. Before, the SDK served your defaults and nothing said the load had failed, so `error()` stayed `null`, `onError` wasn't called and `isReady()` was `true`, the same as for an environment with no flags. Now `error()` is set, `isReady()` is `false` and `onError` is called once for the failure, and `isEnabled()`, `injectFlag()` and the rest still serve your defaults. The error clears when a later load or `refresh()` succeeds. Any read can start a load, so a failure is reported by the read that met it: the first one with `preload: false`, or a reload after `cacheTtl`. `error()` clears when a later read's retry succeeds, without a `refresh()`.

This needs `@zenmanage/sdk` 5.2.0 or later. With an earlier version nothing is reported, as before. The peer range doesn't change.
