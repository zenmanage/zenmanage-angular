---
'@zenmanage/angular': minor
---

The `defaults` collection now applies to `injectBooleanFlag`, `injectVariant`, `isEnabled`, `getVariant`, `*zenmanageIfFlag`, `*zenmanageIfVariant` and the route guards when you don't give them a default of their own. Before, their built-in `false` and `'control'` always won, so the collection never reached them. This covers the collection in `provideZenmanage` and the one passed on a single call or guard, which comes first.

If you pass `defaults`, check its entries before upgrading: for a flag that doesn't exist or can't be loaded, a variant read now gives the entry instead of `'control'` (an entry that isn't a string reads as `""`), and a `true` entry now turns a boolean read, directive or guard on (or off, with `invert`).

A default you name on the read still wins, as in `@zenmanage/sdk`. `injectFlag`, `injectConfig` and `getValue` always take a default and are unchanged. The README now has a Defaults section that says so.
