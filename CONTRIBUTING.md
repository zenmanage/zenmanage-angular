# Contributing

Thanks for your interest in contributing to the Zenmanage Angular SDK.

## Development Setup

```bash
npm install
npm run validate
```

Development needs Node 22.13 or newer. The test and build tools require it. The published package declares Node 22.12 or newer, the oldest Node 22 that Angular 20 runs on.

Lockfile: generate it with npm 10 (what Node 22 ships). A lockfile written by npm 11 can fail `npm ci` on npm 10.

## Branching

- Create feature branches from `main`
- Keep pull requests focused and small
- Include tests for behavior changes

## Quality Requirements

Before opening a pull request:

```bash
npm run format
npm run lint
npm run type-check
npm run test:coverage
npm run build
npm run test:smoke
```

`test:smoke` packs the build, installs it in a copy of `examples/smoke-app` and runs the app's tests there, the way a user's project would. Set `SMOKE_ANGULAR_VERSION` (for example `20` or `latest`) to try another Angular version.

## TypeScript 7

The first half of `npm run type-check` (`tsc` on `src` and `tests`) runs TypeScript 7, installed as the `@typescript/native` dev dependency. Both packages ship a `tsc` binary, so the script calls the native one by path.

Everything else stays on TypeScript 5.x: `ngc` (the examples check and the smoke test), `ng-packagr` and typescript-eslint. TypeScript 7 has no compiler API, and Angular 20 refuses TypeScript 6 (`@angular/compiler-cli` and `ng-packagr` peer range `>=5.8 <6.0`). The package supports Angular 20 to 22, so the compiler can't move until Angular 20 is dropped.

Generate the lockfile with npm 10 (what Node 22 ships). Both npm 10 and npm 11 install from it.

## Testing Guidelines

- Add tests for all public API changes
- Add regression tests for bug fixes
- Make a fallback in a test differ from the live value, so the fallback can't pass for it
- Compare rendered text, not HTML strings
- Keep coverage above configured thresholds

## Pull Request Checklist

- [ ] Code is formatted and lint-clean
- [ ] Type-check passes
- [ ] Tests pass with coverage
- [ ] README/docs are updated
- [ ] Changelog updated (if needed)

## Release Notes with Changesets

When your PR changes package behavior, add a changeset:

```bash
npm run changeset
```

This creates a file under `.changeset/` used by the automated release workflow. `npm run version-packages` also keeps `src/lib/identity.ts` in step with `package.json`; a test fails if the two differ.

If you write a `CHANGELOG.md` entry by hand instead, title the heading exactly `## X.Y.Z` with the real version in place of the placeholder (for example `## 1.0.0`): no brackets and no date. The release workflow copies the section with that heading into the GitHub Release, and falls back to the whole file when none matches.
