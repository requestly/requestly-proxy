# Rule fixtures

One file per rule type in `rules/`, in the shape the web app saves and the desktop app hands
to the proxy (`{ "<id>": <rule or group> }`).

Where the shapes come from:

- Cancel, Headers, QueryParam, Redirect, Replace, Request and Response follow the rules the
  Requestly web app exported for the extension's own tests
  (`requestly/interceptor` `browser-extension/mv3/tests/rules/*`, master `623995b07`). The
  extension-only `extensionRules` field is left out: the proxy never reads it.
- Delay, UserAgent and Script follow the editor's empty pair for each type
  (`requestly/interceptor` `app/src/config/constants/sub/rule-types.js`, `EMPTY_PAIR_FORMAT`).
  The UserAgent pair uses the editor's "Chrome on Windows" preset.

Every source matches a path that starts with `/u0p/<area>/`, so the rules never overlap.
Placeholders are filled in at run time by `test/harness/fixtures.js`:

| Placeholder | Becomes |
| --- | --- |
| `{{HTTP}}` | `localhost:<origin HTTP port>` |
| `{{HTTPS}}` | `localhost:<origin HTTPS port>` |
| `{{HTTP_V6}}` | `[::1]:<origin HTTP port>`, an http host that isn't `localhost` or `127.0.0.1` |
| `{{FILES}}` | the absolute path of `test/fixtures/files` |
