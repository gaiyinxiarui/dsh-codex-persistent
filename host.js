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

### Building something visual or interactive

When the request is a game, demo, visualization, or anything a person will
look at or play, asset work, automation, and playability are part of the job,
not a later polish step.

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
  controls and known limits. A screenshot or recording is optional;
  correctness first.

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

  /** Compose the protocol for one agent, adding the live persistent-run facts. */
  const modeText = (agent) => {
    if (!isOn(agent)) return ''
    const goalService = goals()
    const start = goalStartBullet(autoGoal && goalService !== undefined, goalRounds)
    let persistentBlock = ''
    if (persistent && goalService !== undefined) {
      persistentBlock = PERSISTENT_PROTOCOL
      const view = goalOf(agent)
      if (view !== undefined && view !== null) {
        if (view.phase === 'active') {
          persistentBlock += `\n\n${activeRunText(view, persistentDeadlineMs)}`
        } else if (view.phase === 'blocked' && view.blockedReason?.code === DEADLINE_BLOCK_CODE) {
          persistentBlock += `\n\n${deadlineBlockedRunText(view)}`
        }
      }
    }
    return PROTOCOL
      .replace('__GOAL_START__', () => start)
      .replace('__PERSISTENT__', () => persistentBlock)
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
              } else if (view.phase !== 'complete') {
                text += `; goal ${view.phase}`
              }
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
