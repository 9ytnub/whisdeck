# Contributing to Whisdeck

Thank you for wanting to help. Small fixes, clear questions and honest ideas are all welcome. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ask or report

- **Something does not work:** open a [bug report](https://github.com/9ytnub/whisdeck/issues/new/choose).
- **An idea, or a question:** open a feature request and say what you are trying to do.
- **A security problem:** do not open an issue. Read [SECURITY.md](SECURITY.md).

Never put real people's contact details in an issue, a test or a screenshot. Use made-up names and numbers. Keys and tokens count too.

## Set up

You need Node 24 or later. Then:

```bash
corepack enable    # gives you the pnpm version set in package.json
pnpm install
pnpm dev           # then open http://127.0.0.1:4322
```

The dev server starts with made-up people, once. Its data is separate from any other copy of the app. To get the made-up people back, clear the site data for that address.

## Checks

Run these before you open a pull request:

```bash
pnpm typecheck
pnpm test
```

The server has its own tests. They need an empty, throwaway Postgres database. From the repository root, build once, then run them from `server/`:

```bash
pnpm build && node scripts/server.mjs
cd server
pnpm install --ignore-workspace
DATABASE_URL=postgres://... node --test
```

## Android

`pnpm android` builds the Android app. You need:

- JDK 21
- The Android SDK packages `platforms;android-36` and `build-tools;36.0.0`:

```bash
sdkmanager "platforms;android-36" "build-tools;36.0.0"
```

If JDK 21 or the SDK is not in the usual place, set `JAVA_HOME` and `ANDROID_HOME`.

Your build is signed with your own key. Android updates an app only when the new one has the same key, so your build cannot update the released app. Test on a phone that does not have the released app.

## What makes a change easy to accept

- It is small and does one thing. Split a big change into several.
- New logic comes with a test.
- It adds no new dependency unless you talked about it first, in an issue.
- It uses plain words in the interface.
- It works offline.
- It never weakens the guardrails in [docs/architecture.md](docs/architecture.md).

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Make your change and run the checks.
3. Open a pull request. The template asks what changed and why, and how you checked it.
4. A maintainer will review it and may ask for changes. That is part of the process, and it is not a judgment on you.

## Releases

For maintainers:

1. Raise the version in `package.json`.
2. Update `CHANGELOG.md`.
3. Push a tag named `vX.Y.Z`.

A version tag builds everything at once.

## License

By contributing, you agree that your work is released under the MIT licence. See [LICENSE](LICENSE).
