# Security policy

## Supported versions

Only the latest release gets security fixes. Update to it to get them.

## Report a problem

Report it privately at https://github.com/9ytnub/whisdeck/security/advisories/new

Do not open a public issue or pull request for a security problem.

## What to include

- What the problem is, and what someone could do with it.
- The steps to reproduce it, or a proof of concept.
- The version or commit, and where it runs: the browser, the Android app, or your own server.

Use made-up names and numbers in anything you send.

## What to expect

We aim to reply within 7 days. This is a best-effort target, not a promise. We will keep you informed while we work on it.

## Scope

In scope:

- The Whisdeck app, in the browser and as the Android app.
- The server and its dashboard in this repository.
- The release pipeline, which builds and publishes the app, the server and the Android package.

Known and accepted. These are limits of the design, and they are described here on purpose:

- The server can read the deck it stores, including people marked not relevant. It is not end-to-end encrypted.
- A connected device has full access to the deck. It can read, change and delete all of it.
- Backups are not encrypted.

Reports showing that one of these is worse than described are still welcome.

## Verify a download

Each release has a `SHA256SUMS` file. In the folder with both files, check the Android package against it:

```bash
sha256sum --check --ignore-missing SHA256SUMS
```

Then check that the package was built from this repository, using the [GitHub CLI](https://cli.github.com/):

```bash
gh attestation verify whisdeck.apk --repo 9ytnub/whisdeck
```
