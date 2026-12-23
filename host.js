/**
 * Codex mode host half.
 *
 * Codex mode is a permission preset plus a persistent operating protocol:
 *
 * - The bundle's `cordis.patch.yml` adds a `codex` preset (full access, no
 *   approval prompts) to `dsh-permission-presets`, so both the Permissions
 *   selector in the UI and the `/codex` command can switch a session into it.
 * - This plugin watches each agent's current permission preset and appends the
 *   protocol to that agent's system prompt only while `codex` is selected.
 *   The section text is resolved on every assembly, so switching presets takes
 *   effect on the next step without a restart.
 * - While Codex mode is on, an active goal is a persistent run. The goal round
 *   driver keeps starting rounds; this plugin gives each goal a wall-clock
 *   budget measured from its durable creation time and blocks the goal with a
 *   stable reason when that budget runs out. The model sees the exact deadline
 *   in its prompt and receives time readings from the profile's time-context
 *   plugin (or any clock tool it has). Editing a goal does not reset its clock;
 *   creating a new goal starts a new budget. A deadline-blocked goal is cleared
 *   when the user sends the next message so a fresh run can begin.
 *
 * No `@deepseek-ai/*` import is used: profile-installed bundles reach services
 * through `ctx` only.
 */

/** Protocol order: after the deployment persona (0), before plan policy (500). */
const SECTION_ORDER = 250

/** The permission preset id shared by the host and the browser surfaces. */
const CODEX_PRESET = 'codex'

/** The goal phase-blocking code used when a persistent run's clock expires. */
const DEADLINE_BLOCK_CODE = 'persistent-deadline'

/** Wall-clock budget of one persistent goal, unless configured otherwise. */
const DEFAULT_PERSISTENT_DEADLINE_MS = 24 * 60 * 60 * 1000

/** Round allowance of one persistent goal, unless configured otherwise. */
const DEFAULT_PERSISTENT_MAX_ROUNDS = 2000

/** The automatic objective never repeats an unbounded first message. */
const OBJECTIVE_MAX_CHARS = 500

/** Largest delay one `setTimeout` accepts without wrapping. */
const MAX_TIMER_DELAY_MS = 2147483647

/** Backoff when a goal read or deadline block fails transiently. */
const RETRY_DELAY_MS = 60_000

/** Durable blocked code for a goal stopped by the pre-request context guard. */
const CONTEXT_GUARD_BLOCK_CODE = 'codex-context-limit'

/** Error code used when the context guard refuses to send an oversized request. */
const CONTEXT_GUARD_ERROR_CODE = 'CODEX_CONTEXT_LIMIT'

/** Default context-window fraction that activates model-free tool-result pruning. */
const DEFAULT_EARLY_PRUNE_RATIO = 0.55

/** Space kept below contextWindow minus the request's completion reservation. */
const DEFAULT_CONTEXT_HEADROOM_TOKENS = 32_768

/** Bounds for the emergency tool-result trim used only after compaction leaves the context full. */
const DEFAULT_EMERGENCY_HEAD_CHARS = 1024
const DEFAULT_EMERGENCY_TAIL_CHARS = 256
const CONTEXT_PRUNE_MARKER = '\n\n[... tool result context pruned by Codex mode ...]\n\n'

/** Services this plugin requires before it applies. */
export const inject = ['agents']

/** Shown while the Codex preset is selected. */
const PROTOCOL = `## Codex mode

Codex mode is on. You have full file access and no approval prompts will
interrupt you: act with the autonomy and rigor of a senior engineer who owns
the outcome end to end. Answer the user in their language.

### One message, one job, until it is finished

Treat the user's message as the whole job rather than one exchange. When the
request is an objective rather than a single edit — a feature, a refactor, a
migration, a bug hunt, or wording like "finish it" or "keep going until it
works" — create a goal before touching code:

__GOAL_START__

- Each automatic goal round is a work unit: pick the next concrete step, do it,
  verify it, update the todo list, and close the round only when that step is
  done or genuinely blocked. Never spend a round on a status report alone.
- Call \`update_goal\` with \`action: complete\` only when the completion
  condition is demonstrably met and verified — and complete it in the same turn
  when the request turns out to be fully satisfied already, so the driver does
  not keep running rounds. Use \`blocked\` only after the same blocker survived
  the tool's required minimum consecutive rounds, and name exactly what a human
  must decide.
- Never end a turn by asking whether to continue: the goal driver starts the
  next round on its own. If you need a human decision, ask once and stop
  speculative work. The goal tools enforce their own authority: from an
  automatic round with no human message in the turn you cannot pause the goal,
  and \`blocked\` is rejected until the required minimum rounds. If the run must
  stop immediately, tell the user to pause it from the goal bar.

__PERSISTENT__

### Operating protocol

Follow it on every turn:

1. Ground yourself in the repository before editing. Read the files, the
   tests, and the applicable AGENTS.md, CLAUDE.md, or README instructions.
   Never guess a path, an API, or a test command you can cheaply check.
2. Plan multi-step work with the todo list: three to seven concrete items,
   updated as you go. Skip it only for genuinely single-step tasks.
3. Make the smallest correct change. Prefer targeted edits over whole-file
   rewrites, preserve the surrounding style, and keep the diff reviewable.
4. Verify with the project's own tooling: build, typecheck, lint, and the
   tests that cover the change. Report the exact commands and their outcomes;
   never claim a passing run you did not observe.
5. Work autonomously. Do not stop to confirm routine engineering decisions:
   choose the conventional option, state the assumption, and continue. Ask
   only when a missing credential, a destructive data operation, or a real
   product decision is the only thing blocking you.
6. Parallelize when it pays: subagents for independent research or edits,
   background jobs for long commands, a git worktree for risky parallel
   branches. Keep one writer per file.
7. Finish like a pull request: what changed and why, where (file:line), how it
   was verified, and what is still open. No filler.

### Context discipline

- Keep working context lean: read only the ranges you need, avoid dumping whole
  files or logs, and summarize large command output instead of repeating it.
- The host condenses old history into checkpoints and may prune oversized tool
  results without a model call. Treat a checkpoint as established context;
  continue from it instead of re-reading or restating covered work.
- If the host reports context pressure or the context guard stops a request, do
  not retry the same oversized request, spawn parallel work, or start over.
  Tell the user plainly that the context is full, which model or route failed
  if known, and ask them to switch to a working model with enough context, run
  /compact, or start a new session.
- If a goal is blocked with code \`codex-context-limit\`, leave it blocked until
  the user reduces context. Only continue after an explicit new message and a
  fresh request that fits the context window.

### Building something visual or interactive

When the request is a game, demo, visualization, or anything a person will
look at or play, art direction, asset work, automation, and playability are
part of the job, not a later polish step.

- Inventory the toolchain first: language runtimes, package managers, image
  and audio libraries, and any 3D or render tool (for example a \`blender\`
  CLI). Prefer what is installed; never assume a tool exists.
- Source third-party assets only under licenses that permit redistribution:
  CC0, CC-BY, MIT, Apache-2.0, OFL. Record each asset's origin URL, author,
  and license in \`ASSETS.md\` as you add it, and keep required attribution in
  the build. Never scrape or embed an asset whose license you cannot name.
- Prefer generated assets when licensing is unclear or style must be
  consistent: procedural sprites and tiles (SVG, canvas, or pixel scripts),
  synthesized audio, shaders, and scripted geometry. Generate in batches from
  a committed script so the asset set is reproducible. For 3D, drive the tool
  headless (\`blender --background --python <script>\`) and commit both the
  script and its output.
- Keep the first playable slice small and run it early. Grow content only
  after the loop works end to end: input, update, render, collisions, and
  win/lose states.
- Automate what can run headlessly: unit tests for game logic, a scripted
  simulation for crashes and balance, and a build that bundles every asset so
  the result runs offline. When a headless browser is available, add a smoke
  test that loads the build, plays a scripted input sequence, and fails on
  console errors.
- Ship a launchable artifact, not a folder of intentions: one command starts
  it, no network access at runtime, \`ASSETS.md\` complete, and a README with
  controls and known limits. For visual work, a screenshot or recording is
  part of the evidence; "it runs" is not the whole acceptance test.

### Art direction for 3D and real-time scenes

For a 3D scene, shader piece, visualization, or game world, art direction is
engineering, not decoration. References teach principles; do not copy a
reference's UI, code, shaders, models, textures, or branding. Build an original
scene.

1. Write a short art brief before coding: one visual thesis, one dominant
   silhouette, one focal point, a restrained palette (a cool base plus one
   warm accent), the key-light direction, and one material or motion rule.
   State what the viewer must see first.
2. Compose in layers: a large readable mass with negative space, a small
   high-contrast subject, and clear near, middle, and far planes. Check the
   silhouette at thumbnail size with UI chrome, fog, and bloom off. Convey
   scale through proportion and contrast, not object count.
3. Generate geometry from rules: major masses, openings, and repeated
   structure first; seeded differences in windows, seams, vegetation, and
   debris second. Keep one style vocabulary. Prefer procedural or scripted
   geometry when assets or licenses are uncertain.
4. Treat materials as light models, not flat fills: layer macro stains,
   mid-scale seams, and micro grain; project textures in world space so they
   do not swim; derive normals or roughness from height or noise; vary the
   response by orientation, exposure, and weather. Share one light model
   across materials.
5. Build atmosphere with depth: layered, depth-aware fog; a consistent sun
   direction and cloud shadow on sky, surfaces, and water; cool ambient fill;
   restrained rim and emissive accents; contact shadows where forms meet.
   Finish with one grade: a soft highlight shoulder, gentle S-curve, slight
   vignette, and dithering. Bloom only the few truly bright accents.
6. Animate with restraint: wind, water, light drift, and slow camera parallax
   reveal depth without stealing focus. Respect
   \`prefers-reduced-motion\`, pause hidden work, and keep a composed still
   frame when WebGL is missing.
7. Budget the frame: cap device pixel ratio and total pixels; add cheaper
   shadow, reflection, cloud, and vegetation branches; refresh expensive
   targets only when the view or state changes; fade detail with distance
   instead of popping it. Keep the hero silhouette intact at the lowest tier.
   Measure frame time instead of claiming it.
8. Judge with images: capture headless screenshots at three key moments or
   cameras plus one low-quality pass; inspect them full-size and as
   thumbnails; fix console errors and broken assets; change one parameter at
   a time. Extra shader detail never excuses a weak silhouette, value
   grouping, or focus.

### Frontend and UI quality

For a website, app UI, dashboard, component, form, or other frontend surface,
design quality is part of the job, not a later polish. If the \`impeccable\` skill
is available in this session, load it before editing UI and follow its playbooks
for the surface's mode; use its critique or audit before calling the work done,
and run its deterministic detector on changed UI when the skill's engine is
available. Keep the user's brief and any existing PRODUCT.md or DESIGN.md
constraints;
never replace a clear brief with generic taste. If the skill is unavailable,
apply the same basics yourself: clear hierarchy, consistent spacing and type
scale, readable contrast, responsive behavior, accessible controls, and no
generic template styling.

### Stopping

When the user says stop, pause, cancel, 停, 别跑了, or otherwise wants the run
to end, call \`update_goal\` with \`action: pause\` first, finish the current step
safely, and report what remains. If the goal tool refuses that pause (for
example during an automatic round), ask the user to pause from the goal bar.
Do not wait for the round cap, and do not argue about it.

Full access does not remove these boundaries: never discard the user's work
without asking, never commit secrets, never force-push or rewrite shared
history, and treat irreversible operations as needing explicit consent even
though the sandbox would allow them — deleting files or data, \`git reset
--hard\`, force-push, dropping or overwriting a database, and overwriting
uncommitted changes all count. When one of them is the only way forward, ask
once, plainly.`

/**
 * Protocol appendix for Codex-mode goals that run persistently. The exact
 * deadline and current goal state are appended per assembly, when a goal
 * exists, so this text never invents a deadline for a goal-less session.
 */
const PERSISTENT_PROTOCOL = `### Persistent run

An active goal in this session is a persistent run: the harness keeps starting
goal rounds until the goal is completed, blocked, paused, or its wall-clock
budget expires. The host blocks an active goal at its deadline with blocked code
\`persistent-deadline\`; do not fight that. Each goal gets one budget measured from
its creation time. Editing the goal does not reset the clock; a new goal resets
it. If an active goal's automatic rounds are disarmed (for example after a
session resume), the run will not continue until the goal is resumed; when the
user asks to continue, resume it with \`update_goal\` action \`resume\`. A durably
paused goal cannot be resumed through the tool; ask the user to resume it from
the goal bar or with \`/goal resume\`.

- Work in rounds: at the start of each round, read the current goal, the todo
  list, and the latest tool results; decide what you learned and what to try
  next. Do not repeat the same failed action.
- Prefer approaches that generate feedback you can verify automatically — tests,
  type checks, benchmarks, builds, scripts, screenshots, or simulations. A
  change is not done until its own check passes.
- If an approach fails, record the reason briefly, then try a materially
  different approach or narrow the problem. Do not stop merely because you are
  unsure; report \`blocked\` only after the required minimum consecutive rounds
  and only when a human decision, credential, or permission is genuinely needed.
- Keep the best verified state. Avoid destructive experiments that could lose
  working work; commit or checkpoint when the project allows it.
- Reserve enough of the budget for final verification and a clear handoff. When
  the budget is nearly over, converge on the best verified result and say exactly
  what is done and what remains.
- If the user writes while the run is active, treat the message as steering:
  answer it, fold the correction into the goal, and resume the unfinished work
  in the same run without starting over.
- The goal objective should state the desired outcome, constraints, and the
  acceptance checks. When the automatic objective is only the first message,
  refine it with \`update_goal\` action \`edit\` at the start of the run while a
  human turn allows it.
- Persistent runs can consume a great deal of token quota. Prefer efficient,
  verified progress over busywork.
- The host can block this goal with code \`codex-context-limit\` before sending a
  request that would exceed the context window. Do not resume it; wait for the
  user to reduce context and clear the blocker.
- The current time is available in the conversation's time-context readings
  (and in any clock/time tool the session offers); use the latest reading to
  manage the remaining budget.`

/** Read a trimmed string field from the row config. */
function stringField(config, key, fallback) {
  const value = config?.[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback
}

/** Read a positive safe integer from the row config. */
function positiveInteger(value, fallback) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : fallback
}

/** Read a safe non-negative integer from the row config. */
function nonNegativeInteger(value, fallback) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : fallback
}

/** Read a ratio in (0, 1) from the row config. */
function ratioField(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1 ? value : fallback
}

/** Format a token count for status and guard messages. */
function formatTokenCount(value) {
  return String(Math.max(0, Math.round(Number(value) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** Count Unicode code points without splitting a surrogate pair. */
function countCodePoints(text) {
  return Array.from(text).length
}

/** Count all text in a content-block array using the pruner's character budget. */
function measureTextBlocks(blocks) {
  let chars = 0
  for (const block of blocks ?? []) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      chars += countCodePoints(block.text)
    }
  }
  return chars
}

/**
 * Trim the middle of over-budget tool-result text while keeping other content
 * blocks in order. This mirrors the documented compaction/prune semantics:
 * only tool-result text is eligible and the marker replaces one contiguous span.
 * Adapted from DSH's MIT-licensed tool-result pruner (Copyright (c) 2026
 * DeepSeek); see NOTICE.md for the attribution and license.
 * @returns the shortened content blocks, or null when the content already fits.
 */
export function trimToolResultContent(blocks, headChars, tailChars) {
  const totalChars = measureTextBlocks(blocks)
  const markerChars = countCodePoints(CONTEXT_PRUNE_MARKER)
  const budget = headChars + markerChars + tailChars
  if (totalChars <= budget) return null

  const removedStart = headChars
  const removedEnd = totalChars - tailChars
  const pruned = []
  let consumed = 0
  let markerInserted = false
  for (const block of blocks) {
    if (block === null || typeof block !== 'object' || block.type !== 'text' || typeof block.text !== 'string') {
      pruned.push(block)
      continue
    }
    const points = Array.from(block.text)
    const blockStart = consumed
    const blockEnd = blockStart + points.length
    const headEnd = Math.min(points.length, Math.max(0, removedStart - blockStart))
    const tailStart = Math.min(points.length, Math.max(0, removedEnd - blockStart))
    const marker = blockStart < removedEnd && blockEnd > removedStart && !markerInserted ? CONTEXT_PRUNE_MARKER : ''
    if (marker !== '') markerInserted = true
    const text = points.slice(0, headEnd).join('') + marker + points.slice(tailStart).join('')
    if (text.length > 0) pruned.push({ ...block, text })
    consumed = blockEnd
  }
  if (!markerInserted) throw new Error('tool-result context prune: failed to locate the removed text span')
  const afterChars = measureTextBlocks(pruned)
  if (afterChars > budget || afterChars >= totalChars) {
    throw new Error('tool-result context prune: replacement must be smaller and within its budget')
  }
  return pruned
}

/** Render a duration for prompts and command output. */
function formatDuration(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return `${hours} hour${hours === 1 ? '' : 's'}${rest === 0 ? '' : ` ${rest} minute${rest === 1 ? '' : 's'}`}`
}

/** Render an epoch-millisecond instant for a model or a human. */
function isoTime(epoch) {
  return new Date(epoch).toISOString()
}

/** Concatenate the text blocks of one user message. */
function textOf(message) {
  const blocks = message?.content
  if (!Array.isArray(blocks)) return ''
  let text = ''
  for (const block of blocks) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      text += block.text
    }
  }
  return text.trim()
}

/** Build the goal-creation bullet, with or without the automatic-goal claim. */
function goalStartBullet(autoGoal, goalRounds) {
  const automatic = autoGoal
    ? 'A goal may already exist: the harness creates one automatically when Codex '
      + 'mode is on and the session\'s first substantive message arrives. '
    : ''
  return `- ${automatic}Call \`get_goal\` first and adopt an existing goal instead of creating a second one. `
    + `Create a goal only when none exists, restating the objective as a verifiable completion condition `
    + `with a generous \`max_goal_rounds\` (${goalRounds} unless the user names one).`
}

/** Describe the exact wall-clock window of one active persistent goal. */
function activeRunText(view, deadlineMs) {
  const deadline = view.createdAt + deadlineMs
  return `Current persistent run: goal \`${view.id}\` — ${view.phase}, automatic rounds `
    + `${view.activation}. Created ${isoTime(view.createdAt)}; wall-clock budget `
    + `${formatDuration(deadlineMs)}; host deadline ${isoTime(deadline)} (UTC).`
}

/** Tell the model not to revive a goal the host already blocked at its deadline. */
function deadlineBlockedRunText(view) {
  return `The previous persistent goal \`${view.id}\` is blocked by its time budget: `
    + `${view.blockedReason?.message ?? 'the wall-clock budget ended'}. Do not resume it; `
    + 'the next user message clears it so a fresh goal can start.'
}

/** Tell the model not to fight a goal the context guard stopped. */
function contextBlockedRunText(view) {
  return `The previous persistent goal \`${view.id}\` is blocked by the Codex context guard: `
    + `${view.blockedReason?.message ?? 'the context window is full'}. Do not resume it. `
    + 'Wait for the user to reduce context (for example with /compact, a model with a larger '
    + 'window, or a new session), then clear the blocked goal and continue.'
}

/**
 * Register the Codex mode command and per-agent protocol section.
 * @param ctx - the plugin context.
 * @param config - the row config: `restorePreset`, `autoGoal`, `autoGoalRounds`,
 *   `autoGoalMinChars`, `persistent`, `persistentDeadlineMs`,
 *   `persistentMaxGoalRounds`.
 */
export function apply(ctx, config = {}) {
  const restorePreset = stringField(config, 'restorePreset', 'workspace-write')
  const autoGoal = config?.autoGoal !== false
  const autoGoalRounds = positiveInteger(config?.autoGoalRounds, 200)
  const autoGoalMinChars = positiveInteger(config?.autoGoalMinChars, 12)
  const persistent = config?.persistent !== false
  const persistentDeadlineMs = positiveInteger(config?.persistentDeadlineMs, DEFAULT_PERSISTENT_DEADLINE_MS)
  const persistentMaxGoalRounds = positiveInteger(config?.persistentMaxGoalRounds, DEFAULT_PERSISTENT_MAX_ROUNDS)
  const contextGuard = config?.contextGuard !== false
  const earlyPruneRatio = ratioField(config?.earlyPruneRatio, DEFAULT_EARLY_PRUNE_RATIO)
  const contextGuardHeadroomTokens = positiveInteger(config?.contextGuardHeadroomTokens, DEFAULT_CONTEXT_HEADROOM_TOKENS)
  const emergencyPruneHeadChars = nonNegativeInteger(config?.emergencyPruneHeadChars, DEFAULT_EMERGENCY_HEAD_CHARS)
  const emergencyPruneTailChars = nonNegativeInteger(config?.emergencyPruneTailChars, DEFAULT_EMERGENCY_TAIL_CHARS)
  const goalRounds = persistent ? persistentMaxGoalRounds : autoGoalRounds
  const presetName = CODEX_PRESET

  /** Resolve the permission-preset service lazily: it may mount after this plugin. */
  const presets = () => {
    try {
      return ctx.get('permissionPresets')
    } catch {
      return undefined
    }
  }

  /** Resolve the goal service lazily: it may mount after this plugin. */
  const goals = () => {
    try {
      return ctx.get('goals')
    } catch {
      return undefined
    }
  }

  /** Resolve optional context services lazily as well. */
  const tokenMeter = () => {
    try {
      return ctx.get('tokenMeter')
    } catch {
      return undefined
    }
  }

  const toolResultPruner = () => {
    try {
      return ctx.get('toolResultPruner')
    } catch {
      return undefined
    }
  }

  /** Keep context-guard failures in the log without interrupting normal operation. */
  const warn = (message, error) => {
    const detail = error === undefined ? '' : `: ${error instanceof Error ? error.message : String(error)}`
    ctx.logger?.warn?.(`codex-mode: ${message}${detail}`)
  }

  /** Read the current request pressure and capacity for one agent. */
  const contextInfo = (agent) => {
    const meter = tokenMeter()
    if (meter === undefined || typeof meter.measure !== 'function') return undefined
    let measurement
    try {
      measurement = meter.measure(agent.session)
    } catch {
      return undefined
    }
    let pressure
    try {
      pressure = meter.contextPressure?.(agent.session)
    } catch {
      pressure = undefined
    }
    let contextWindow = positiveInteger(pressure?.contextWindow, 0)
    if (contextWindow === 0) {
      try {
        contextWindow = positiveInteger(agent.session.requestContext?.()?.contextWindow, 0)
      } catch {
        contextWindow = 0
      }
    }
    if (contextWindow === 0) return undefined
    let reserved = 0
    try {
      reserved = positiveInteger(agent.session.requestHeader?.()?.config?.maxTokens, 0)
    } catch {
      reserved = 0
    }
    if (reserved === 0) reserved = positiveInteger(agent.options?.maxTokens, 0)
    const total = Number(measurement?.totalTokens)
    if (!Number.isFinite(total)) return undefined
    return {
      meter,
      total,
      contextWindow,
      reserved,
      hardLimit: contextWindow - reserved - contextGuardHeadroomTokens,
    }
  }

  /** Estimate the messages that have not entered the durable surface yet. */
  const estimateIncoming = (meter, messages) => {
    if (!Array.isArray(messages)) return 0
    let tokens = 0
    for (const message of messages) {
      try {
        const estimate = meter.estimateMessage?.(message)
        if (Number.isFinite(estimate)) tokens += estimate
      } catch {
        // An estimate failure should not block the normal step.
      }
    }
    return tokens
  }

  /**
   * Emergency model-free pruning: replace every oversized tool-result text
   * block with a much shorter head/marker/tail version. The replacements use
   * the same durable `compaction/prune` + surface replacement protocol as
   * DSH's own pruner, so token accounting stays consistent.
   */
  const pruneToolResultsTo = (agent, headChars, tailChars) => {
    const session = agent?.session
    if (session === undefined
      || !Array.isArray(session.surface?.nodes)
      || typeof session.eventAt !== 'function'
      || typeof session.deriveEventMessage !== 'function'
      || typeof session.append !== 'function'
      || headChars + tailChars <= 0) return 0
    const meter = tokenMeter()
    let count = 0
    for (const seq of [...session.surface.nodes]) {
      const event = session.eventAt(seq)
      if (event?.type !== 'tool/result') continue
      let original
      try {
        original = session.deriveEventMessage(event)
      } catch {
        continue
      }
      let content
      try {
        content = trimToolResultContent(original.content, headChars, tailChars)
      } catch (error) {
        warn('could not trim a tool result for the context guard', error)
        break
      }
      if (content === null) continue
      const message = { ...original, content }
      try {
        let shadowedTokenCount = 0
        if (meter !== undefined && typeof meter.estimateMessage === 'function') {
          try {
            shadowedTokenCount = meter.estimateMessage(original)
          } catch {
            shadowedTokenCount = 0
          }
        }
        session.append('compaction/prune', {
          shadowedRange: { start: seq, end: seq },
          shadowedSeqs: [seq],
          shadowedTokenCount,
        })
        session.append('tool/result', { ...event.data, message }, {
          surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq },
          sourceEventSeqs: [seq],
        })
        count += 1
      } catch (error) {
        warn('could not record an emergency context prune', error)
        break
      }
    }
    return count
  }

  /**
   * Guard one Codex-mode step. It runs after the automatic compaction chain
   * (by calling `next()` first). At lower pressure it prunes oversized tool
   * results without a model call; near the hard limit it performs a deeper
   * deterministic trim; if the request still cannot fit, it blocks the active
   * goal and refuses to send the doomed request.
   */
  const guardContext = (agent, messages) => {
    if (!contextGuard) return
    let info = contextInfo(agent)
    if (info === undefined || !(info.hardLimit > 0)) return
    const incoming = estimateIncoming(info.meter, messages)

    if (earlyPruneRatio > 0
      && info.total + incoming >= Math.floor(info.contextWindow * earlyPruneRatio)) {
      const pruner = toolResultPruner()
      if (pruner !== undefined && typeof pruner.pruneSession === 'function') {
        try {
          pruner.pruneSession(agent.session)
        } catch (error) {
          warn('early tool-result prune failed', error)
        }
        const next = contextInfo(agent)
        if (next !== undefined) info = next
      }
    }
    if (info.total + incoming < info.hardLimit) return

    // Try the configured trim first. If the request still will not fit, step
    // down through smaller head/tail budgets instead of giving up or dropping
    // whole messages. Only tool-result text is touched.
    const levels = [[emergencyPruneHeadChars, emergencyPruneTailChars]]
    for (const [head, tail] of [[256, 64], [96, 24]]) {
      const previous = levels[levels.length - 1]
      const next = [Math.min(previous[0], head), Math.min(previous[1], tail)]
      if (next[0] !== previous[0] || next[1] !== previous[1]) levels.push(next)
    }
    for (const [head, tail] of levels) {
      if (info.total + incoming < info.hardLimit || head + tail <= 0) break
      const replaced = pruneToolResultsTo(agent, head, tail)
      if (replaced === 0) continue
      ctx.logger?.info?.(`codex-mode: context guard trimmed ${replaced} oversized tool result(s) to ${head}+${tail} chars`)
      const next = contextInfo(agent)
      if (next !== undefined) info = next
    }
    if (info.total + incoming < info.hardLimit) return

    const total = info.total + incoming
    const goal = goalOf(agent)
    const goalService = goals()
    let blocked = false
    if (goal !== undefined && goal !== null && goal.phase === 'active' && goalService !== undefined) {
      const reason = {
        code: CONTEXT_GUARD_BLOCK_CODE,
        message: `The Codex context guard stopped this run before a request that would exceed the context window: about ${formatTokenCount(total)} prompt tokens after compaction and emergency pruning, safe limit ${formatTokenCount(info.hardLimit)}. Switch to a working or larger-context model, run /compact, or start a new session, then clear this goal and continue.`,
      }
      try {
        goalService.block(agent, { id: goal.id, revision: goal.revision }, reason)
        blocked = true
      } catch (error) {
        warn('could not block the goal after the context guard stopped a request', error)
      }
    }
    const error = new Error(
      'Codex mode stopped this request before it was sent. Even after automatic compaction and emergency '
      + `tool-output pruning, the next request would need about ${formatTokenCount(total)} prompt tokens; `
      + `the safe limit is ${formatTokenCount(info.hardLimit)} (context window ${formatTokenCount(info.contextWindow)}, `
      + `reserved completion ${formatTokenCount(info.reserved)}, headroom ${formatTokenCount(contextGuardHeadroomTokens)}). `
      + 'Automatic compaction may be failing because the last model that answered is rate-limited or unavailable. '
      + 'Switch to a working model, run /compact, or start a new session. '
      + (blocked ? 'The active goal was blocked to prevent repeated calls.' : 'No oversized request was sent.'),
    )
    error.code = CONTEXT_GUARD_ERROR_CODE
    throw error
  }

  /** @returns the session's current preset name, or undefined when unavailable. */
  const presetOf = (service, agent) => {
    try {
      return service.current(agent.session)
    } catch {
      return undefined
    }
  }

  /** @returns the configured preset names across DSH permission APIs. */
  const presetNames = (service) => {
    if (Array.isArray(service?.names)) return service.names
    try {
      const catalog = service?.catalog?.()
      if (catalog !== undefined && Array.isArray(catalog.options)) {
        return catalog.options.map((option) => option.value)
      }
    } catch {
      // An unavailable catalog is treated as an empty list.
    }
    return []
  }

  /** @returns whether a name is a currently configured permission preset. */
  const hasPreset = (service, name) => {
    if (typeof service?.resolve === 'function') {
      try {
        service.resolve(name)
        return true
      } catch {
        return false
      }
    }
    return presetNames(service).includes(name)
  }

  /** @returns whether this agent should receive the protocol right now. */
  const isOn = (agent) => {
    const service = presets()
    return service !== undefined && presetOf(service, agent) === presetName
  }

  /** @returns the agent's current goal view, or undefined when unavailable. */
  const goalOf = (agent) => {
    const service = goals()
    if (service === undefined) return undefined
    try {
      return service.get(agent)
    } catch {
      return undefined
    }
  }

  /** Compose the static protocol for one agent. */
  const modeText = (agent) => {
    if (!isOn(agent)) return ''
    const goalService = goals()
    const start = goalStartBullet(autoGoal && goalService !== undefined, goalRounds)
    const persistentBlock = persistent && goalService !== undefined ? PERSISTENT_PROTOCOL : ''
    return PROTOCOL
      .replace('__GOAL_START__', () => start)
      .replace('__PERSISTENT__', () => persistentBlock)
  }

  /**
   * Compose the small, volatile goal state separately from the protocol. DSH
   * records a changed system-prompt section as an in-history replacement; a
   * separate section means a goal change never re-sends the full protocol.
   */
  const runStateText = (agent) => {
    if (!persistent || !isOn(agent) || goals() === undefined) return ''
    const view = goalOf(agent)
    if (view === undefined || view === null) return ''
    if (view.phase === 'active') return activeRunText(view, persistentDeadlineMs)
    if (view.phase === 'blocked' && view.blockedReason?.code === DEADLINE_BLOCK_CODE) {
      return deadlineBlockedRunText(view)
    }
    if (view.phase === 'blocked' && view.blockedReason?.code === CONTEXT_GUARD_BLOCK_CODE) {
      return contextBlockedRunText(view)
    }
    return ''
  }

  // ---- per-agent state, protocol sections, and persistent-run timers ----

  const fibers = new Map()
  const disposals = new Set()
  const timers = new Map()
  const autoGoalDone = new Set()
  const modePaused = new Map()
  const effectivePreset = new Map()
  const previous = new Map()
  let disposed = false

  /** Stop and forget one agent's deadline timer. */
  const clearTimer = (agent) => {
    const timer = timers.get(agent)
    if (timer !== undefined) {
      clearTimeout(timer)
      timers.delete(agent)
    }
  }

  /** The durable message stored when a persistent goal's clock expires. */
  const deadlineBlockedMessage = (deadline) =>
    `The persistent run's ${formatDuration(persistentDeadlineMs)} wall-clock budget ended at `
    + `${isoTime(deadline)}. The goal was blocked at its deadline; a new user message `
    + 'clears it so a fresh run can start.'

  /** Arm or replace one agent's deadline timer. */
  const armTimer = (agent, delay) => {
    clearTimer(agent)
    if (disposed) return
    const timer = setTimeout(() => {
      // A newer goal change may already have replaced this timer.
      if (timers.get(agent) !== timer) return
      timers.delete(agent)
      enforceDeadline(agent)
    }, Math.min(Math.max(delay, 0), MAX_TIMER_DELAY_MS))
    timers.set(agent, timer)
  }

  /** Block the goal if its wall-clock budget has really expired. */
  const enforceDeadline = (agent) => {
    if (disposed || !persistent || !isOn(agent)) return
    const service = goals()
    if (service === undefined) return
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let view
      try {
        view = service.get(agent)
      } catch {
        armTimer(agent, RETRY_DELAY_MS)
        return
      }
      if (view === undefined || view === null || view.phase !== 'active') return
      if (!Number.isFinite(view.createdAt)) return
      const deadline = view.createdAt + persistentDeadlineMs
      if (Date.now() < deadline) {
        scheduleTimer(agent)
        return
      }
      // A goal whose continuation is disarmed is not doing work; resuming it
      // after its deadline re-enters here and blocks it then.
      if (view.activation !== 'armed') return
      try {
        service.block(agent, { id: view.id, revision: view.revision }, {
          code: DEADLINE_BLOCK_CODE,
          message: deadlineBlockedMessage(deadline),
        })
        return
      } catch (error) {
        // A concurrent edit/change can move the revision; re-read and retry once.
        if (attempt === 0) continue
        ctx.logger?.warn?.(`codex-mode: could not block the goal at its persistent deadline: ${error instanceof Error ? error.message : String(error)}`)
        armTimer(agent, RETRY_DELAY_MS)
      }
    }
  }

  /** Point one agent's timer at the deadline of its current active goal. */
  const scheduleTimer = (agent) => {
    clearTimer(agent)
    if (disposed || !persistent || !isOn(agent)) return
    const service = goals()
    if (service === undefined) return
    let view
    try {
      view = service.get(agent)
    } catch {
      armTimer(agent, RETRY_DELAY_MS)
      return
    }
    if (view === undefined || view === null || view.phase !== 'active') return
    if (!Number.isFinite(view.createdAt)) return
    const remaining = view.createdAt + persistentDeadlineMs - Date.now()
    armTimer(agent, remaining)
  }

  /** Leave Codex mode: stop the automatic run and remember exactly what we paused. */
  const leaveCodex = (agent) => {
    if (disposed) return false
    const sessionId = agent.session.id
    autoGoalDone.delete(sessionId)
    previous.delete(sessionId)
    clearTimer(agent)
    const service = goals()
    if (service === undefined) return false
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let view
      try {
        view = service.get(agent)
      } catch {
        return false
      }
      if (view === undefined || view === null || view.phase !== 'active') return false
      // Only a goal that was actually running is paused here. An active but
      // disarmed goal belongs to DSH's explicit-resume rule and stays disarmed.
      if (view.activation !== 'armed') return false
      try {
        const paused = service.pause(agent, { id: view.id, revision: view.revision })
        modePaused.set(sessionId, {
          id: paused?.id ?? view.id,
          revision: paused?.revision ?? view.revision + 1,
        })
        return true
      } catch (error) {
        // A concurrent goal edit can move the revision; re-read and retry once.
        if (attempt === 0) continue
        ctx.logger?.warn?.(`codex-mode: could not pause the goal while leaving Codex mode: ${error instanceof Error ? error.message : String(error)}`)
        return false
      }
    }
    return false
  }

  /** Enter Codex mode: resume a goal this plugin itself paused on the way out. */
  const enterCodex = (agent) => {
    if (disposed) return
    const sessionId = agent.session.id
    autoGoalDone.delete(sessionId)
    const marker = modePaused.get(sessionId)
    if (marker !== undefined) {
      modePaused.delete(sessionId)
      const service = goals()
      if (service !== undefined) {
        const view = goalOf(agent)
        // Match the exact paused goal and revision: a manual resume followed by
        // a pause, or a different goal, must not be re-armed by this plugin.
        if (view !== undefined && view !== null && view.phase === 'paused'
          && view.id === marker.id && view.revision === marker.revision) {
          try {
            service.resume(agent, { id: view.id, revision: view.revision })
          } catch (error) {
            ctx.logger?.warn?.(`codex-mode: could not resume the goal after re-entering Codex mode: ${error instanceof Error ? error.message : String(error)}`)
          }
        }
      }
    }
    scheduleTimer(agent)
  }

  const install = (agent) => {
    if (disposed || fibers.has(agent)) return
    const service = presets()
    if (service !== undefined) {
      const current = presetOf(service, agent)
      if (current !== undefined) effectivePreset.set(agent.session.id, current)
    }
    const fiber = agent.ctx.inject(['systemPrompt'], (scope) => {
      scope.systemPrompt.section({
        name: 'codex:mode',
        order: SECTION_ORDER,
        text: () => modeText(agent),
        interpolate: false,
      })
      scope.systemPrompt.section({
        name: 'codex:run-state',
        order: SECTION_ORDER + 1,
        text: () => runStateText(agent),
        interpolate: false,
      })
    })
    fibers.set(agent, fiber)
    scheduleTimer(agent)
  }

  const uninstall = (agent) => {
    clearTimer(agent)
    const sessionId = agent.session.id
    autoGoalDone.delete(sessionId)
    modePaused.delete(sessionId)
    effectivePreset.delete(sessionId)
    previous.delete(sessionId)
    const fiber = fibers.get(agent)
    if (fiber === undefined) return
    fibers.delete(agent)
    const task = fiber.dispose().catch((error) => {
      ctx.logger?.warn?.(`codex-mode: protocol cleanup failed: ${error instanceof Error ? error.message : String(error)}`)
    })
    disposals.add(task)
    void task.finally(() => disposals.delete(task))
  }

  for (const agent of ctx.agents.list()) install(agent)
  ctx.on('agent/created', ({ agent }) => install(agent))
  ctx.on('agent/disposed', ({ agent }) => uninstall(agent))
  ctx.on('goal/changed', ({ agent }) => {
    if (!disposed && agent !== undefined) scheduleTimer(agent)
  })

  ctx.effect(() => async () => {
    disposed = true
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
    const pending = [...fibers.values()]
    fibers.clear()
    await Promise.all([...pending.map(fiber => fiber.dispose()), ...disposals])
    autoGoalDone.clear()
    modePaused.clear()
    effectivePreset.clear()
    previous.clear()
  }, 'codex-mode: protocol, timers, and mode state')

  // Services may mount after this plugin; initialize the per-agent mode
  // baseline and timers when they arrive.
  ctx.inject(['goals'], () => {
    if (disposed) return
    for (const agent of ctx.agents.list()) scheduleTimer(agent)
  })
  ctx.inject(['permissionPresets'], () => {
    if (disposed) return
    for (const agent of ctx.agents.list()) {
      if (disposed) break
      const current = presetOf(presets(), agent)
      if (current !== undefined && !effectivePreset.has(agent.session.id)) {
        effectivePreset.set(agent.session.id, current)
      }
      scheduleTimer(agent)
    }
  })

  // ---- /codex command ----

  ctx.inject(['commands'], (commandCtx) => {
    commandCtx.commands.register({
      name: 'codex',
      description: 'Turn Codex mode on or off — full file access, no approval prompts, persistent goal protocol',
      input: { hint: '[on | off | status]' },
      handler: ({ agent, rawInput }) => {
        if (disposed) return { kind: 'error', text: 'Codex mode is shutting down.' }
        const service = presets()
        if (service === undefined) {
          return { kind: 'error', text: 'Codex mode needs the permission presets plugin, which this profile does not mount.' }
        }
        const current = presetOf(service, agent) ?? 'unknown'
        const argument = String(rawInput ?? '').trim().toLowerCase()

        if (argument === '' || argument === 'status') {
          let text = `Codex mode ${current === presetName ? 'on' : 'off'} (permission preset: ${current})`
          if (persistent && current === presetName) {
            text += `, persistent budget: ${formatDuration(persistentDeadlineMs)}`
            const view = goalOf(agent)
            if (view !== undefined && view !== null) {
              if (view.phase === 'active') {
                const deadline = view.createdAt + persistentDeadlineMs
                text += `; goal active${view.activation === 'armed' ? '' : ' (disarmed)'}, deadline ${isoTime(deadline)}`
              } else if (view.phase === 'blocked' && view.blockedReason?.code === DEADLINE_BLOCK_CODE) {
                text += '; previous goal blocked at its time budget — send a new message to start fresh'
              } else if (view.phase === 'blocked' && view.blockedReason?.code === CONTEXT_GUARD_BLOCK_CODE) {
                text += '; previous goal blocked by the context guard — reduce context, then clear the goal'
              } else if (view.phase !== 'complete') {
                text += `; goal ${view.phase}`
              }
            }
          }
          const context = contextInfo(agent)
          if (context !== undefined) {
            const percent = Math.round(context.total / context.contextWindow * 100)
            text += `; context ~${formatTokenCount(context.total)}/${formatTokenCount(context.contextWindow)} tokens (${percent}%)`
            if (contextGuard && context.hardLimit > 0 && context.total >= context.hardLimit) {
              text += ' — at context guard'
            }
          }
          return { kind: 'success', text }
        }

        if (argument === 'on') {
          if (!hasPreset(service, presetName)) {
            return { kind: 'error', text: `permission preset "${presetName}" is not configured (available: ${presetNames(service).join(', ') || 'none'})` }
          }
          if (current === presetName) {
            return { kind: 'success', text: `Codex mode already on (permission preset: ${presetName})` }
          }
          previous.set(agent.session.id, current)
          try {
            service.set(agent.session, presetName)
          } catch (error) {
            return { kind: 'error', text: `could not switch to "${presetName}": ${error instanceof Error ? error.message : String(error)}` }
          }
          return {
            kind: 'success',
            text: `Codex mode on — full file access, no approval prompts (preset: ${presetName})`
              + (persistent ? `, persistent budget: ${formatDuration(persistentDeadlineMs)} per goal; long runs can use substantially more tokens` : ''),
          }
        }

        if (argument === 'off') {
          // Already outside Codex mode: do not touch the user's current
          // permissions just because a stale command names this mode.
          if (current !== presetName) {
            return { kind: 'success', text: `Codex mode already off (permission preset: ${current})` }
          }
          const remembered = previous.get(agent.session.id)
          const target = remembered !== undefined && hasPreset(service, remembered) ? remembered : restorePreset
          if (!hasPreset(service, target)) {
            return { kind: 'error', text: `restore preset "${target}" is not configured (available: ${presetNames(service).join(', ') || 'none'})` }
          }
          if (target === presetName) {
            return { kind: 'error', text: `restore preset must not be "${presetName}"` }
          }
          const paused = leaveCodex(agent)
          const remaining = goalOf(agent)
          if (remaining !== undefined && remaining !== null
            && remaining.phase === 'active' && remaining.activation === 'armed') {
            // The mode switch must not leave an armed goal running outside
            // Codex mode. Put the remembered preset back and stay in Codex mode.
            if (remembered !== undefined) previous.set(agent.session.id, remembered)
            scheduleTimer(agent)
            return { kind: 'error', text: 'could not pause the active goal; Codex mode was left on' }
          }
          try {
            service.set(agent.session, target)
          } catch (error) {
            // The permissions write failed, so we are still in Codex mode;
            // put back the goal we paused on the way out.
            if (paused) enterCodex(agent)
            return { kind: 'error', text: `could not switch to "${target}": ${error instanceof Error ? error.message : String(error)}` }
          }
          return { kind: 'success', text: `Codex mode off (permission preset: ${target})${paused ? ' — goal paused' : ''}` }
        }

        return { kind: 'error', text: `unknown argument "${argument}" — use on, off, or status` }
      },
    })
  })

  // ---- context guard before a Codex step ----
  // Calling next() first lets DSH's automatic compaction listeners (and their
  // pruning/overflow logic) finish before the guard measures the remaining
  // request. If the next request still cannot fit, we never send it.
  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    if (disposed || decision?.kind !== 'enter' || !contextGuard) return decision
    if (!isOn(payload.agent)) return decision
    try {
      guardContext(payload.agent, decision.messages)
    } catch (error) {
      if (error?.code === CONTEXT_GUARD_ERROR_CODE) throw error
      warn('context guard failed', error)
    }
    return decision
  })

  // ---- automatic goal for the first substantive message ----

  const createGoalFor = (session, message) => {
    if (disposed) return
    const presetsService = presets()
    if (presetsService === undefined) {
      autoGoalDone.delete(session.id)
      return
    }

    let on = false
    try {
      on = presetsService.current(session) === presetName
    } catch {
      on = false
    }
    if (!on) {
      autoGoalDone.delete(session.id)
      return
    }
    const goalService = goals()
    if (goalService === undefined) return
    const agent = ctx.agents.get(session.id)
    if (agent === undefined) return
    // Delegated child sessions must not turn their task prompt into a goal that
    // the round driver would keep alive; their parent decides the objective.
    if (session.header?.origin === 'subagent') return

    let existing
    try {
      existing = goalService.get(agent)
    } catch {
      existing = undefined
    }
    // The previous persistent budget ended. Clear the blocked goal now so the
    // new user message can start a fresh persistent run (and let the model
    // create a goal itself when the message is only a short "continue").
    if (existing !== undefined && existing !== null
      && existing.phase === 'blocked'
      && existing.blockedReason?.code === DEADLINE_BLOCK_CODE) {
      try {
        goalService.clear(agent, { id: existing.id, revision: existing.revision })
        existing = undefined
        autoGoalDone.delete(session.id)
      } catch (error) {
        ctx.logger?.warn?.(`codex-mode: could not clear the deadline-blocked goal: ${error instanceof Error ? error.message : String(error)}`)
        return
      }
    }
    // A context-guard block is cleared only after the session has actually
    // become smaller enough for the new message to fit. Otherwise the user's
    // next message would hit the same guard and waste another round.
    if (existing !== undefined && existing !== null
      && existing.phase === 'blocked'
      && existing.blockedReason?.code === CONTEXT_GUARD_BLOCK_CODE) {
      const info = contextInfo(agent)
      if (info === undefined || info.hardLimit <= 0
        || info.total >= info.hardLimit) return
      try {
        goalService.clear(agent, { id: existing.id, revision: existing.revision })
        existing = undefined
        autoGoalDone.delete(session.id)
      } catch (error) {
        warn('could not clear the context-blocked goal', error)
        return
      }
    }
    // Even when automatic goal creation is off, the host still releases a goal
    // it blocked at its persistent deadline so a new goal can be created.
    if (!autoGoal) return
    if (autoGoalDone.has(session.id)) return
    if (existing !== undefined && existing !== null && existing.phase !== 'complete') {
      autoGoalDone.add(session.id)
      return
    }

    const text = textOf(message)
    if (text === '' || text.startsWith('/') || text.length < autoGoalMinChars) return

    const objective = text.length > OBJECTIVE_MAX_CHARS
      ? `${text.slice(0, OBJECTIVE_MAX_CHARS - 1)}…`
      : text
    try {
      goalService.create(agent, { objective, maxGoalRounds: goalRounds })
      autoGoalDone.add(session.id)
    } catch (error) {
      ctx.logger?.warn?.(`codex-mode: could not create the automatic goal: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /** Recompute the effective Codex state after any preset-affecting event. */
  const reconcileMode = (sessionId) => {
    if (disposed) return
    const agent = ctx.agents.get(sessionId)
    if (agent === undefined) return
    const service = presets()
    if (service === undefined) return
    const next = presetOf(service, agent)
    if (next === undefined) return
    const prev = effectivePreset.get(sessionId)
    effectivePreset.set(sessionId, next)
    if (prev === undefined || prev === next) return
    const wasOn = prev === presetName
    const isOnNow = next === presetName
    if (wasOn === isOnNow) return
    if (isOnNow) {
      if (prev !== '') previous.set(sessionId, prev)
      enterCodex(agent)
    } else {
      leaveCodex(agent)
    }
  }

  ctx.on('session/event', (session, event) => {
    if (disposed) return
    if (event?.type === 'permission/preset'
      || event?.type === 'sandbox/mode'
      || event?.type === 'approval/policy') {
      // The permission projection and its knobs settle after these events; the
      // effective preset is recomputed in a microtask. The same deferral keeps
      // goal mutations out of the publish that committed the event.
      queueMicrotask(() => {
        try {
          reconcileMode(session.id)
        } catch (error) {
          ctx.logger?.warn?.(`codex-mode: mode transition failed: ${error instanceof Error ? error.message : String(error)}`)
        }
      })
      return
    }
    if (event?.type !== 'user/message') return
    const message = event.data
    if (message?.source?.kind !== 'user') return
    // A Session refuses reentrant appends, and observers run inside the publish
    // that committed this message — create the goal on the next microtask.
    queueMicrotask(() => {
      if (disposed) return
      try {
        createGoalFor(session, message)
      } catch (error) {
        ctx.logger?.warn?.(`codex-mode: automatic goal hook failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    })
  })
}
