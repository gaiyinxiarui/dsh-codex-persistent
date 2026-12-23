# dsh-codex-persistent

**Codex-style autonomy for DeepSeek Harness.** An unofficial community bundle
that adds a full-access permission preset, an operating protocol, and persistent
goal runs with a wall-clock budget.

Repository: <https://github.com/gaiyinxiarui/dsh-codex-persistent>

npm: <https://www.npmjs.com/package/dsh-codex-persistent>

> 中文简介：给 DeepSeek Harness 增加 Codex 风格的完全访问权限预设、持续作业协议和带墙钟预算的持久 Goal；协议还内置 3D / 实时视觉美术指导。非 OpenAI 或 DeepSeek 官方项目；权限很高，请只在信任的仓库中使用。

> **Unofficial project.** Not affiliated with, endorsed by, or sponsored by
> OpenAI or DeepSeek. "OpenAI", "Codex", "DeepSeek", and "DeepSeek Harness" are
> trademarks of their respective owners and are used only to describe intent
> and compatibility. See [NOTICE.md](NOTICE.md).

> **High privilege.** The `codex` preset combines `danger-full-access` with the
> `never` approval policy. Commands and file edits can run without per-action
> prompts. Read [Safety and limits](#safety-and-limits) before enabling it.

Tested with DeepSeek Harness `0.3.0-rc.4`. Declared DSH range:
`>=0.2.2-rc.1 <0.4.0-0`.

## Quick start

1. Install the bundle (see [Install](#install)) and restart DSH.
2. Start a new conversation. The start gate asks **Default mode** or **Codex
   mode**.
3. Pick Codex mode and describe the task. With the default configuration, the
   first substantive message creates a persistent goal and the goal round driver
   keeps working toward it.
4. Leave the mode with the `Codex` chip above the composer or `/codex off`.
   A running goal that the plugin paused is resumed when you re-enter the mode
   in the same DSH process.
5. Use `/codex status` for the mode, budget, and active deadline. `/codex on`
   switches an existing conversation into the mode.

No configuration is required; the defaults are the intended setup.

## What it adds

This is one bundle with four cooperating layers:

1. **A `codex` permission preset.** It bundles `danger-full-access` with the
   `never` approval policy, so a session using it has full file access and runs
   commands without stopping for approval. It sits beside the shipped
   `read-only`, `workspace-write`, and `danger-full-access` presets.
2. **An operating protocol.** While the session's effective preset is `codex`,
   the host appends the protocol to that agent's system prompt. It asks the
   model to ground itself in the repository, plan with a todo list, make the
   smallest correct change, verify with the project's own tests or build, work
   autonomously, use subagents and worktrees when useful, finish like a pull
   request, and apply the built-in art-direction playbook to 3D and real-time
   visual work. Switching away removes the protocol on the next step.
3. **Persistent goals.** An active goal in Codex mode is given a wall-clock
   budget measured from its durable creation time (24 hours by default). The
   host keeps a timer for it and blocks the goal with the stable reason code
   `persistent-deadline` when the budget expires and continuation is armed.
4. **A context guard.** Before a Codex step is sent, the plugin prunes bulky
   tool output early, then checks the request after DSH's compaction listeners
   have run. If the request still would not fit the model window, it blocks the
   goal and stops before sending an oversized request. See
   [Long context and the context guard](#long-context-and-the-context-guard).

The plugin adds no model capability. Native single-request long-running
reasoning, audio/video understanding, and model-specific features depend on the
model and the DSH adapter.

## Install

This is a DeepSeek Harness bundle; it is not a standalone application and it is
not an OpenAI plugin. You need a working DSH installation (Desktop or CLI) and a
profile to install it into.

### From npm

The package is published on npm as `dsh-codex-persistent`. In DSH, open
**Plugins → Add plugin** and enter the package name:

```text
dsh-codex-persistent
```

Use the package source that matches your network. The public npm registry is
canonical; a local mirror may take a few minutes to sync a newly published
version. Installing the package into your profile with
`npm install dsh-codex-persistent`, or with your profile's package manager, is
equivalent.

### From a checkout

If you want to inspect or develop the code first:

1. Clone the repository to a path you keep:

   ```sh
   git clone https://github.com/gaiyinxiarui/dsh-codex-persistent.git
   ```

2. In your DSH profile directory (the directory containing the profile's
   `package.json`), add the checkout as a linked dependency and add
   `dsh-codex-persistent` to `dsh.profile.bundles`:

   ```json
   {
     "dependencies": {
       "dsh-codex-persistent": "link:/absolute/path/to/dsh-codex-persistent"
     },
     "dsh": {
       "profile": {
         "bundles": [
           "...your existing bundles...",
           "dsh-codex-persistent"
         ]
       }
     }
   }
   ```

   Keep the existing dependencies and bundle entries in your profile. If you
   are replacing the earlier private `@local/codex-mode` package, replace its
   dependency and bundle entry with the new name.

3. From the profile directory, install dependencies with pnpm:

   ```sh
   pnpm install
   ```

4. Restart DSH. Open **Plugins** and confirm that `dsh-codex-persistent` is
   active. If a page was already open, reload it once so the client bundle is
   composed.

The installation is deliberately a normal DSH bundle. Review the host/plugin
code or use a dedicated profile first if you want to evaluate it before using it
in your everyday profile.

## How to use it

- **Start gate** — a blank new conversation opens behind a dialog asking
  Default mode or Codex mode. The dialog blocks the window and keeps the
  keyboard inside it until you answer. Dismissing it archives the blank session
  and returns to the New Session view.
- **Composer chip** — a tinted `Codex` chip appears above the composer only in
  Codex mode. It turns the mode off. It shows `∞` while a time-budgeted goal is
  current and `Budget ended` when the host blocked a goal at its deadline.
- **Commands** — in a conversation send `/codex on`, `/codex off`, or
  `/codex status`. `off` restores the permission preset that was active before
  `on` (falling back to `workspace-write`), pauses a running goal, and does
  nothing if Codex mode is already off. `status` reports the preset, persistent
  budget, and any active goal deadline.
- **Permissions selector** — because Codex mode is a permission preset, the
  shipped Permissions selector also lists it. Selecting it there has the same
  effect; switching away pauses a running goal.
- **Goal tools** — DSH's `/goal` tools remain the way to inspect, edit, pause,
  resume, or clear goals. This plugin manages the mode and the wall-clock
  budget; it does not replace those tools.

## Configuration

The bundle's patch mounts the plugin with these optional fields. Edit them in
the profile patch layer if your setup differs:

```yaml
- id: codex-mode
  name: 'dsh-codex-persistent'
  config:
    restorePreset: workspace-write  # used by /codex off when nothing was remembered
    autoGoal: true                  # create a goal from the first substantive message
    autoGoalRounds: 200             # round cap for auto goals when persistent is false
    autoGoalMinChars: 12            # shorter messages count as steering, not objectives
    persistent: true                # give Codex goals a wall-clock budget
    persistentDeadlineMs: 86400000  # 24 hours from goal creation
    persistentMaxGoalRounds: 2000   # auto-goal round cap while persistent is true
    contextGuard: true              # guard oversized requests in Codex mode
    earlyPruneRatio: 0.55            # prune bulky tool output at 55% of the window; 0 disables
    contextGuardHeadroomTokens: 32768 # margin below contextWindow minus reserved output
    emergencyPruneHeadChars: 1024     # deeper fallback trim: head kept
    emergencyPruneTailChars: 256      # deeper fallback trim: tail kept
```

The permission preset id is fixed to `codex`: the host, the start gate, the
chip, and the Permissions selector all refer to that id. The old `presetName`
configuration field is not read.

`persistent: false` disables the wall-clock timer and omits the persistent
protocol section; automatic goals use `autoGoalRounds`. Non-positive or
non-integer values for numeric fields fall back to their defaults rather than
failing activation. There is no per-session switch to disable the budget while
`persistent` is true.

`contextGuard: false` disables the context guard. `earlyPruneRatio` accepts a
fraction from 0 to less than 1; 0 turns off model-free early pruning. The guard
is inactive when the DSH profile does not provide `tokenMeter`. Without the
separate `toolResultPruner` service the early trim is skipped, but the deeper
fallback and hard guard still work. The head/tail settings apply only to that
deeper fallback trim.

## Persistent runs

The "give it one sentence and walk away" behaviour is a DSH **goal**: one
objective per session that survives turns, restarts, and forks. The goal round
driver queues another round when the agent is idle until the goal completes,
blocks, or reaches its round cap. This plugin adds a wall-clock budget on top of
that.

- **Automatic goal.** With the default `autoGoal: true`, the first non-slash
  user message of at least `autoGoalMinChars` characters in a Codex mode episode
  creates a goal with that message as the objective. The check is a length
  heuristic, not an objective classifier. Later messages steer the same goal.
  Delegated child sessions do not auto-create goals.
- **Budget.** `persistentDeadlineMs` (default 86400000, 24 hours) is measured
  from the goal's `createdAt`. Editing a goal does not reset it; a new goal gets
  a fresh budget. The budget is wall-clock time, not active time.
- **Enforcement.** The host keeps one timer per agent with an active Codex goal.
  If the budget expires while the goal is still active and armed, the host
  blocks it with `blockedReason.code = 'persistent-deadline'`. A goal whose
  continuation is disarmed waits; resuming it after the deadline blocks it then.
- **Fresh run after the deadline.** On the next user message in Codex mode, a
  goal blocked by `persistent-deadline` is cleared and the auto-goal marker is
  reset. A substantive message can then auto-create a fresh goal.
- **Round cap.** `persistentMaxGoalRounds` (default 2000) is the automatic
  goal's round allowance. If it runs out before the wall-clock deadline, the
  driver records its own round-limit blocker; this plugin does not auto-clear
  that blocker.
- **Model awareness.** The protocol shows the active goal's creation time,
  budget, host deadline, and whether automatic rounds are armed. The protocol
  asks the model to use DSH's time-context readings. The host enforces the
  deadline whether or not the model tracks time.

Rounds run only while the DSH process is open. There is no cloud VM or
scheduler in this plugin. Closing the app stops the rounds, and an overdue goal
will be blocked when it is resumed. After a session resume or fork, DSH
intentionally disarms automatic continuation; use the goal bar or `/goal resume`
to continue. A turn already in progress is allowed to finish after a deadline;
no new automatic round starts after the goal is blocked.

## Long context and the context guard

DSH owns model context compaction: its `dsh-compaction-basic` backend
automatically condenses old history and has a `/compact` command. This plugin
adds a guard around that for Codex mode:

- **Early trims.** Once a Codex step is near `earlyPruneRatio` (default 55% of
  the context window), the plugin uses DSH's `toolResultPruner` to shrink
  oversized tool results without a model call. This happens well before DSH's
  normal compaction pressure threshold, so large logs and test dumps do not
  keep consuming the window.
- **Guard after compaction.** On every Codex step the guard waits for DSH's
  compaction listeners to finish, then measures the remaining request with
  `ctx.tokenMeter`. If the request is within `contextGuardHeadroomTokens` of
  `contextWindow - reserved completion`, it performs a deeper deterministic
  tool-result trim (`emergencyPruneHeadChars` / `emergencyPruneTailChars`).
  If that is still not enough, the guard steps down to smaller head/tail
  budgets before giving up.
- **Never send a doomed request.** If the request still would not fit, the
  guard blocks the active goal with
  `blockedReason.code = 'codex-context-limit'` and raises an error before any
  model call. It does not retry the oversized request. A context-blocked goal
  is cleared automatically only once the session has actually become small
  enough for the next message. `/codex status` shows the current estimated
  context use.
- **Smaller prompt updates.** The operating protocol is a static system-prompt
  section. Changing goal facts (deadline and activation) live in a separate
  small section, so a goal change does not append another copy of the whole
  protocol to the conversation.
- **When compaction is broken.** DSH's summarizer normally uses the model that
  produced the last assistant message. If that model becomes rate-limited or
  unavailable, compaction can fail even after switching to a new model; the
  same old model keeps failing while the new model has not yet answered. In
  that case configure `summarizationProvider` / `summarizationModel` for DSH
  compaction, wait for the limit to reset, or start a new session. The context
  guard stops before repeating the oversized request; it does not override
  DSH's compaction-route selection.
- **Limits of the guard.** Only tool-result text can be trimmed without a
  model call. It cannot shrink the system prompt, tool schemas, user messages,
  or assistant prose. DSH's compaction remains necessary for real
  summarization; if it cannot make enough room, the guard fails safely instead
  of hammering the API with the same request.

## Art direction for 3D scenes

The static protocol includes an original art-direction playbook for 3D
scenes, shader work, visualizations, and game worlds. It is prompt guidance,
not a bundled renderer, scene, asset pack, or skill. It sits after the
general *Building something visual or interactive* checklist and before the
UI-specific *Frontend and UI quality* section:

- **Brief before code.** Name one visual thesis, a dominant silhouette, one
  focal point, a restrained palette, the key-light direction, and a material
  or motion rule. The viewer must have somewhere obvious to look first.
- **Compose in layers.** Use a large readable mass and negative space, a small
  high-contrast subject, and clear near/middle/far planes. Judge the
  silhouette at thumbnail size with fog and bloom off. Scale comes from
  proportion and contrast, not object count.
- **Geometry from rules; materials as light models.** Build major masses and
  repeated structure first, then seeded variation. Layer macro/mid/micro
  material detail, use world-space texture projection, derive normals or
  roughness from height/noise, and share one lighting model across surfaces.
- **Atmosphere and a single grade.** Use depth-aware layered fog, consistent
  sun direction and cloud shadow, cool ambient fill, restrained warm
  rim/emissive accents, and contact shadows. Finish with a soft highlight
  shoulder, gentle S-curve, slight vignette, and dithering; bloom only truly
  bright accents instead of stacking filters.
- **Motion and performance budget.** Animate wind, water, light, and camera
  parallax with restraint; respect `prefers-reduced-motion`, pause hidden
  work, and keep a composed still when WebGL is missing. Cap DPR/pixels, add
  cheaper shadow/reflection/cloud/vegetation branches, refresh expensive
  targets only when state changes, and fade detail with distance.
- **Judge with images.** Capture headless screenshots at three key moments
  or cameras plus a low-quality pass; inspect them full-size and as
  thumbnails. Fix console errors and broken assets, change one parameter at
  a time, and do not excuse a weak silhouette, value grouping, or focus with
  more shader detail.

The playbook tells the model to learn visual principles from references,
never to copy their UI, code, shaders, models, textures, or branding. It is
general real-time rendering guidance, not a reproduction of any external
project. It is also independent of the optional Impeccable skill: that skill
is still the frontend/UI playbook, while this 3D guidance is part of the
plugin's own protocol.

## Safety and limits

- **Full access is intentional and real.** `danger-full-access` + `never` means
  commands are unconfined and are not approved one by one. Use the mode in
  trusted repositories, keep version control or backups, and switch to a
  confined preset when you no longer want autonomy. The start gate carries its
  own warning and `/codex on` reports the budget and token cost, but the model
  can still make mistakes or take irreversible actions.
- **Token use is not capped.** The budget is a wall-clock deadline plus a round
  budget, not a spending or token limit. Persistent runs can consume
  substantially more quota.
- **The plugin adds no tools or sandbox.** Everything it asks for uses the
  tools and services already mounted in DSH. It changes permissions, guidance,
  goal orchestration, and context safety.
- **Mode is a permission preset.** Selecting the **Codex mode** entry in the
  shipped Permissions selector is the same as entering the mode, and it grants
  the same full-access/no-approval combination. Leaving through that selector
  also pauses a running goal.
- **Model authority.** Inside an automatic goal round with no human message in
  that turn, the model cannot pause the goal and `blocked` is rejected until the
  goal tool's required minimum consecutive rounds have passed. If a run must
  stop immediately for a human decision, pause it from the goal bar or with
  `/goal pause`. The protocol tells the model where to point the user.
- **The gate is a UI guard, not a Host lock.** It covers the window and keeps
  focus, but an API or automation client that bypasses the browser is not
  stopped by it. Use another preset for those clients.
- **Preset table replacement.** The bundle replaces the `permission` row's
  preset table and repeats the shipped entries. If a later DSH release changes
  its shipped table, update `cordis.patch.yml` to keep those presets available.
- **No bundled Impeccable.** The protocol may mention the optional `impeccable`
  skill, but the skill and its engine are not part of this package. See below.

## Compatibility

- Declared DSH range: `>=0.2.2-rc.1 <0.4.0-0`. The current release was loaded
  and checked against DSH `0.3.0-rc.4`.
- DSH 0.3 changed the permission-presets service: configured presets are read
  through `catalog()` / `resolve()` rather than the old `names` property. The
  plugin uses the new API and keeps a fallback for older DSH builds.
- DSH is evolving quickly. If the plugin does not appear in the Plugins page, or
  a host error is logged after a DSH upgrade, check the plugin's
  `engines.dsh` range and the DSH upgrade guides for changed host APIs. The
  protocol inserts its section through the current prompt-section API and is
  evaluated at assembly time.
- Client surfaces live in the composer and new-session areas. After installing
  or updating the plugin, reload a page that was already open so the client
  bundle is composed again.

## Optional design companion: Impeccable

When a session's skill catalog already contains a skill named `impeccable`, the
protocol tells the model to load it for frontend/UI work, follow its design
playbooks, run `critique` or `audit` before declaring UI work done, and use its
deterministic detector on changed UI.

[Impeccable](https://github.com/pbakaus/impeccable) is a separate project by
Paul Bakaus / Renaissance Geek, licensed Apache-2.0. It is **not bundled**, not
required, and this plugin is not affiliated with or endorsed by Impeccable.
Install it separately from its own repository and follow that project's
installation instructions and license. DSH's skill-only support means
Impeccable's checks run when the model or user invokes them; the plugin does not
install an automatic hook.

## Development

Requires Node.js 24 or newer for the tests.

```sh
node --test
```

The 26 host tests drive the plugin with fake permission and goal services and
cover automatic goal creation, subagent suppression, mode transitions including
knob-only changes, pause/resume matching, deadline blocking, pause failures,
unload guards, the optional Impeccable protocol pointer, the 3D art-direction
playbook, the context guard, early/emergency tool-result pruning,
blocked-goal recovery, and the split protocol/run-state prompt sections.
Client rendering is not covered by the host test harness; verify the running
page after a reload.

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution notes and
[SECURITY.md](SECURITY.md) for the security-reporting path.

## License

MIT. See [LICENSE](LICENSE). Trademark information and third-party references
are in [NOTICE.md](NOTICE.md).

The context-trimming helper is adapted from DSH's MIT-licensed tool-result
pruner with attribution in [NOTICE.md](NOTICE.md); the rest is original plugin
code. This repository does not bundle the DSH application, OpenAI or DeepSeek
logos, the Impeccable skill, or an Impeccable engine.
