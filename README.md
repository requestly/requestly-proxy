# RQ-Proxy

Proxy that gives superpowers to all the Requestly clients
- android-sdk
- desktop-app

## Tests

`npm test` starts the built package (`dist/`) the way the desktop app does
(`RQProxyProvider.createInstance`), sends HTTP, HTTPS and WebSocket traffic through it to a local
test server, and checks every rule type against fixtures in `test/fixtures/rules`. Run
`npm run build` first.

To check that a change keeps behaviour, compare two builds scenario by scenario:

```sh
npm pack                                   # on master, then on your branch
npm run test:compare -- master.tgz branch.tgz
```

A build is an `npm pack` tarball or a directory holding the package. The command lists every field
that differs and exits non-zero if anything does. Script rules need the browser's `DOMParser`, which
only the desktop app provides, so they are tested in the desktop app, not here.
