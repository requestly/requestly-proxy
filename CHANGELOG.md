# Changelog

## [1.5.3](https://github.com/requestly/requestly-proxy/compare/v1.5.2...v1.5.3) (2026-12-01)


### 🐛 Bug Fixes

* **security:** fix(security): runtime dependency refresh (RQ-9420) (#122) ([](https://github.com/requestly/requestly-proxy/commit/f4b786af66797c75dfbf61a9d7b3e99c9aafa1e5)), closes [#122](https://github.com/requestly/requestly-proxy/issues/122) [133-#136](https://github.com/133-/issues/136)


### 🔧 Chores

* **security:** chore(security): harden .npmrc and patch dev-only vulnerable deps (RQ-9393) (#120) ([](https://github.com/requestly/requestly-proxy/commit/c5728a1d55ee3ca2d96641ceccbc43cf9e84d35c)), closes [#120](https://github.com/requestly/requestly-proxy/issues/120)
* **security:** chore(security): override undici to 6.29.1 (RQ-9393 follow-up) (#121) ([](https://github.com/requestly/requestly-proxy/commit/f644f02b7d692bf57ab0a69fe3c85b9222483444)), closes [#121](https://github.com/requestly/requestly-proxy/issues/121) [#120](https://github.com/requestly/requestly-proxy/issues/120)

## [1.5.2](https://github.com/requestly/requestly-proxy/compare/v1.5.1...v1.5.2) (2026-06-29)

## [1.5.1](https://github.com/requestly/requestly-proxy/compare/v1.5.0...v1.5.1) (2026-06-26)


### 🐛 Bug Fixes

* **proxy:** fix(proxy): make HTTP response handling Node 24 / Electron 42 safe (#113) ([](https://github.com/requestly/requestly-proxy/commit/e673ab9a015ec005c2a7312afc3cddf4b8200459)), closes [#113](https://github.com/requestly/requestly-proxy/issues/113) [#358](https://github.com/requestly/requestly-proxy/issues/358)
* **security:** fix(security): RQ-2426 — sandbox rule code (QuickJS-WASM) (#112) ([](https://github.com/requestly/requestly-proxy/commit/67de1087e3b5026ca37570897139ba3b0ce32541)), closes [#112](https://github.com/requestly/requestly-proxy/issues/112) [#112](https://github.com/requestly/requestly-proxy/issues/112)

# [1.5.0](https://github.com/requestly/requestly-proxy/compare/v1.4.0...v1.5.0) (2026-06-22)

# [1.4.0](https://github.com/requestly/requestly-proxy/compare/v1.3.14...v1.4.0) (2026-05-19)


### ✨ Features

* feat: serve amiusing.requestly.io response inline from the proxy (#99) ([](https://github.com/requestly/requestly-proxy/commit/592de1664fa26498ad256a30d6bdec6be33da41f)), closes [#99](https://github.com/requestly/requestly-proxy/issues/99)


### 🔧 Chores

* chore: add pkg.pr.new support ([](https://github.com/requestly/requestly-proxy/commit/5e99a5d5c5a12db009ef405077b164bb73f7edf8))
* chore: added codeowners ([](https://github.com/requestly/requestly-proxy/commit/fcf19c0a5ed518f2aff8593fd9156ce9ec52d6e1))

## [1.3.14](https://github.com/requestly/requestly-proxy/compare/v1.3.13...v1.3.14) (2026-01-05)

## [1.3.13](https://github.com/requestly/rq-proxy/compare/v1.3.12...v1.3.13) (2026-01-05)


### 🐛 Bug Fixes

* fix: support 204 in API Client via proxy (#73) ([](https://github.com/requestly/rq-proxy/commit/b5fdd94e5eae1c22c39b7a7f48a61eaf34102938)), closes [#73](https://github.com/requestly/rq-proxy/issues/73)


### 🔧 Chores

* [ENGG-5086] chore: improve content-type logic for body parsing (#74) ([](https://github.com/requestly/rq-proxy/commit/b0e812f4dc8b0fb4e8fa559c447bb56451477205)), closes [#74](https://github.com/requestly/rq-proxy/issues/74)
* chore: added pipelines for release (#75) ([](https://github.com/requestly/rq-proxy/commit/78b2507e9b061b09f8350580707bd374b91a9c97)), closes [#75](https://github.com/requestly/rq-proxy/issues/75)
* chore: update package-lock (#76) ([](https://github.com/requestly/rq-proxy/commit/bdf61520608c6f7106dc0d30c57344db4799a3bb)), closes [#76](https://github.com/requestly/rq-proxy/issues/76)
* chore: update package-lock (#77) ([](https://github.com/requestly/rq-proxy/commit/c31b2a35fe1da1792421f4347e81433f86d16938)), closes [#77](https://github.com/requestly/rq-proxy/issues/77)
