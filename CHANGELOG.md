# Changelog

## 1.3.0 — 2026-12-23

- Added a built-in 3D art-direction playbook to the static Codex protocol.
  It asks the model to write a short visual brief, compose a readable
  silhouette and focal hierarchy, generate geometry from rules, treat
  materials as light models, layer depth-aware atmosphere and a single final
  grade, restrain motion, budget real-time performance, and verify the result
  with headless screenshots.
- Integrated the playbook with the existing visual-work and frontend guidance:
  screenshots and recordings are now part of the acceptance evidence for
  visual work, while UI still points to the optional Impeccable skill.
- Added a copy boundary: references are for learning principles; their UI,
  code, shaders, models, textures, and branding must not be copied.
- Added the art-direction playbook to the README and locale descriptions and
  added a host test (26 tests).

## 1.2.0 — 2026-12-22

- Added a Codex context guard. It prunes oversized tool results early, waits
  for DSH's compaction listeners, and then measures the remaining request with
  `tokenMeter`. If the request still will not fit, it blocks the goal with
  `codex-context-limit` and raises an actionable error before the oversized
  model request is sent. A context-blocked goal only clears after pressure
  actually drops.
- Added an emergency model-free tool-result trim that uses DSH's
  `compaction/prune` + replacement protocol and only runs after normal
  compaction leaves the context too large.
- Split the static Codex protocol from live goal facts into separate prompt
  sections, avoiding a full protocol re-injection on every goal change.
- Added context-discipline guidance to the protocol and context figures to
  `/codex status`.
- Added configuration for the guard: `contextGuard`, `earlyPruneRatio`,
  `contextGuardHeadroomTokens`, `emergencyPruneHeadChars`, and
  `emergencyPruneTailChars`.
- Added tests for early/emergency pruning, guarding, blocked-goal recovery,
  and prompt-section separation (25 host tests).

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
