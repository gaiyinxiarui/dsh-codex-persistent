# Changelog

## 1.1.0 — 2026-12-19

First public release prep.

- Renamed the package from the private `@local/codex-mode` name to the public
  `dsh-codex-persistent` package name and bundle.
- Added MIT license, trademark and optional-companion notices, security notes,
  contributor guidance, and a public README.
- Updated for DeepSeek Harness 0.3.0-rc.4. The permission-presets service now
  exposes configured presets through `catalog()` / `resolve()`; the plugin uses
  those APIs and keeps the old `names` fallback.
- Widened `engines.dsh` to `>=0.2.2-rc.1 <0.4.0-0`.
- Published the package to npm as `dsh-codex-persistent@1.1.0`.
- Removed model-specific promotional claims from package descriptions. The
  plugin remains an orchestration layer over DeepSeek Harness goals; it does not
  change model capabilities.

## 1.0.0

- Internal release: `codex` full-access permission preset, persistent operating
  protocol, automatic goals, wall-clock deadline blocking, and the start gate /
  composer chip client surfaces.
