import { test } from 'node:test'
import assert from 'node:assert/strict'

import { apply, trimToolResultContent } from '../host.js'

const DEADLINE_CODE = 'persistent-deadline'

/** Let queued microtasks and one timer turn run. */
const flush = () => new Promise(resolve => setImmediate(resolve))
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

function goalView(overrides = {}) {
  const now = Date.now()
  return {
    id: 'goal-test',
    revision: 1,
    objective: 'Finish the persistent task',
    phase: 'active',
    maxGoalRounds: 2000,
    roundsStarted: 0,
    createdAt: now,
    updatedAt: now,
    activation: 'armed',
    ...overrides,
  }
}

function createHarness({ config = {}, agents: agentSpecs = [], goal = null, failPause = false, services = {} } = {}) {
  const listeners = new Map()
  const cleanups = []
  const commands = []
  const calls = { set: [], create: [], pause: [], resume: [], block: [], clear: [] }
  const agents = new Map()
  const sections = new Map()
  const warnings = []
  let currentGoal = goal

  function emit(name, ...args) {
    for (const listener of listeners.get(name) ?? []) listener(...args)
  }

  const presetNames = ['read-only', 'workspace-write', 'danger-full-access', 'codex']
  const presetService = {
    // DSH 0.3 exposes the configured presets through catalog()/resolve()
    // instead of the names property used by 0.2.
    catalog() {
      return { options: presetNames.map(value => ({ value })) }
    },
    resolve(name) {
      if (!presetNames.includes(name)) throw new Error(`unknown preset: ${name}`)
      return { name }
    },
    current(session) {
      return session.preset ?? 'workspace-write'
    },
    set(session, name) {
      calls.set.push({ sessionId: session.id, name })
      if (session.preset === name) return
      session.preset = name
      emit('session/event', session, {
        type: 'permission/preset',
        seq: 0,
        time: Date.now(),
        data: { preset: name },
      })
    },
  }

  const goalService = {
    get(agent) {
      return typeof currentGoal === 'function' ? currentGoal(agent) : currentGoal
    },
    create(agent, request) {
      calls.create.push({ agentId: agent.id, request })
      const now = Date.now()
      currentGoal = {
        id: 'goal-new',
        revision: 1,
        objective: request.objective,
        phase: 'active',
        maxGoalRounds: request.maxGoalRounds,
        roundsStarted: 0,
        createdAt: now,
        updatedAt: now,
        activation: 'armed',
      }
      emit('goal/changed', {
        agent,
        change: {
          operation: 'create',
          ref: { id: currentGoal.id, revision: currentGoal.revision },
          goal: currentGoal,
        },
      })
      return currentGoal
    },
    pause(agent, ref) {
      calls.pause.push(ref)
      if (failPause) throw new Error('pause rejected by fake')
      assert.equal(currentGoal?.phase, 'active', 'pause requires an active goal')
      currentGoal = {
        ...currentGoal,
        phase: 'paused',
        activation: 'disarmed',
        revision: currentGoal.revision + 1,
        updatedAt: Date.now(),
      }
      emit('goal/changed', {
        agent,
        change: {
          operation: 'pause',
          ref: { id: currentGoal.id, revision: currentGoal.revision },
          goal: currentGoal,
        },
      })
      return currentGoal
    },
    resume(agent, ref) {
      calls.resume.push(ref)
      assert.ok(currentGoal, 'resume requires a current goal')
      currentGoal = {
        ...currentGoal,
        phase: 'active',
        activation: 'armed',
        revision: currentGoal.revision + 1,
        updatedAt: Date.now(),
      }
      emit('goal/changed', {
        agent,
        change: {
          operation: 'resume',
          ref: { id: currentGoal.id, revision: currentGoal.revision },
          goal: currentGoal,
        },
      })
      return currentGoal
    },
    block(agent, ref, reason) {
      calls.block.push({ ref, reason })
      assert.equal(currentGoal?.phase, 'active', 'block requires an active goal')
      currentGoal = {
        ...currentGoal,
        phase: 'blocked',
        activation: 'disarmed',
        revision: currentGoal.revision + 1,
        blockedReason: reason,
        updatedAt: Date.now(),
      }
      emit('goal/changed', {
        agent,
        change: {
          operation: 'block',
          ref: { id: currentGoal.id, revision: currentGoal.revision },
          goal: currentGoal,
        },
      })
      return currentGoal
    },
    clear(agent, ref) {
      calls.clear.push(ref)
      currentGoal = undefined
      emit('goal/changed', {
        agent,
        change: { operation: 'clear', ref: { id: ref.id, revision: ref.revision + 1 } },
      })
    },
  }

  const ctx = {
    logger: { warn: (...args) => { warnings.push(args.map(String).join(' ')) } },
    agents: {
      list: () => [...agents.values()],
      get: id => agents.get(id),
    },
    get(name) {
      if (name === 'permissionPresets') return presetService
      if (name === 'goals') return goalService
      if (Object.prototype.hasOwnProperty.call(services, name)) return services[name]
      return undefined
    },
    on(name, listener) {
      if (!listeners.has(name)) listeners.set(name, [])
      listeners.get(name).push(listener)
      return () => {
        const list = listeners.get(name)
        const index = list?.indexOf(listener) ?? -1
        if (index >= 0) list.splice(index, 1)
      }
    },
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') cleanups.push(disposer)
      return () => {}
    },
    inject(deps, callback) {
      callback(ctx)
      return { dispose: async () => {} }
    },
    commands: {
      register(definition) {
        commands.push(definition)
      },
    },
  }

  function addAgent(id, { preset = 'workspace-write', origin } = {}) {
    const session = {
      id,
      preset,
      header: origin === undefined ? { id } : { id, origin },
    }
    const agent = {
      id,
      session,
      ctx: {
        inject(deps, callback) {
          let disposed = false
          if (deps.includes('systemPrompt')) {
            callback({
              systemPrompt: {
                section(definition) {
                  const definitions = sections.get(agent) ?? []
                  definitions.push(definition)
                  sections.set(agent, definitions)
                  return () => {
                    const index = definitions.indexOf(definition)
                    if (index >= 0) definitions.splice(index, 1)
                    if (definitions.length === 0) sections.delete(agent)
                  }
                },
              },
            })
          }
          return {
            dispose: async () => {
              if (disposed) return
              disposed = true
              sections.delete(agent)
            },
          }
        },
      },
    }
    agents.set(id, agent)
    return agent
  }

  for (const spec of agentSpecs) addAgent(spec.id, spec)
  apply(ctx, config)

  const agent = (id = agentSpecs[0]?.id ?? 'agent-1') => {
    assert.ok(agents.has(id), `missing fake agent "${id}"`)
    return agents.get(id)
  }
  const command = () => {
    assert.equal(commands.length, 1, 'expected one /codex command')
    return commands[0]
  }
  const sectionText = (id) => {
    const definitions = sections.get(agent(id)) ?? []
    return definitions.map(definition => definition.text()).filter(Boolean).join('\n')
  }
  const sectionTexts = (id) => {
    const definitions = sections.get(agent(id)) ?? []
    return definitions.map(definition => ({ name: definition.name, text: definition.text() }))
  }
  const runPreStep = async (id = 'a', messages = []) => {
    const target = agent(id)
    const payload = {
      agent: target,
      messages,
      turn: 1,
      step: 1,
      signal: new AbortController().signal,
      modelSelection: { provider: 'test', model: 'test' },
    }
    let index = 0
    const next = async () => {
      const entries = listeners.get('agent/pre-step') ?? []
      if (index >= entries.length) return { kind: 'enter', messages }
      const listener = entries[index++]
      return listener(payload, next)
    }
    return next()
  }
  const switchPreset = (id, name) => {
    const target = agent(id)
    target.session.preset = name
    emit('session/event', target.session, {
      type: 'permission/preset',
      seq: 0,
      time: Date.now(),
      data: { preset: name },
    })
  }
  const userMessage = (id, text, source = 'user') => {
    const target = agent(id)
    emit('session/event', target.session, {
      type: 'user/message',
      seq: 0,
      time: Date.now(),
      data: {
        id: 'message-1',
        role: 'user',
        source: { kind: source },
        content: [{ type: 'text', text }],
      },
    })
  }
  const dispose = async () => {
    await Promise.all(cleanups.map(cleanup => Promise.resolve(cleanup())))
  }
  const goalRef = () => {
    assert.ok(currentGoal, 'expected a current fake goal')
    return { id: currentGoal.id, revision: currentGoal.revision }
  }
  const knobEvent = (id, effectivePreset, type = 'sandbox/mode') => {
    const target = agent(id)
    target.session.preset = effectivePreset
    emit('session/event', target.session, {
      type,
      seq: 0,
      time: Date.now(),
      data: type === 'sandbox/mode' ? { mode: effectivePreset } : { policy: effectivePreset },
    })
  }

  return {
    ctx: { ...ctx, agents: ctx.agents },
    addAgent,
    agent,
    sectionText,
    sectionTexts,
    runPreStep,
    command,
    switchPreset,
    knobEvent,
    userMessage,
    dispose,
    calls,
    warnings,
    getGoal: () => currentGoal,
    setGoal: (value) => { currentGoal = value },
    resumeGoal: (id = agentSpecs[0]?.id ?? 'agent-1') => goalService.resume(agent(id), goalRef()),
    pauseGoal: (id = agentSpecs[0]?.id ?? 'agent-1') => goalService.pause(agent(id), goalRef()),
    emit,
  }
}

test('auto-created goal uses event.data and the persistent round cap', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: {
      autoGoal: true,
      persistent: true,
      persistentMaxGoalRounds: 4321,
      persistentDeadlineMs: 600000,
    },
  })
  try {
    h.userMessage('a', 'Build the feature and verify every requirement')
    await flush()
    assert.equal(h.calls.create.length, 1)
    assert.equal(h.calls.create[0].request.objective, 'Build the feature and verify every requirement')
    assert.equal(h.calls.create[0].request.maxGoalRounds, 4321)
  } finally {
    await h.dispose()
  }
})

test('delegated subagent sessions do not auto-create goals', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex', origin: 'subagent' }],
    config: { autoGoal: true },
  })
  try {
    h.userMessage('a', 'This child task must never become a persistent goal')
    await flush()
    assert.equal(h.calls.create.length, 0)
  } finally {
    await h.dispose()
  }
})

test('autoGoal false skips goal creation but still clears a deadline-blocked goal', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { autoGoal: false, persistent: true, persistentDeadlineMs: 600000 },
    goal: goalView({
      phase: 'blocked',
      activation: 'disarmed',
      blockedReason: { code: DEADLINE_CODE, message: 'time budget ended' },
    }),
  })
  try {
    h.userMessage('a', 'Please continue with another substantive step')
    await flush()
    assert.equal(h.calls.clear.length, 1)
    assert.equal(h.calls.create.length, 0)
    assert.equal(h.getGoal(), undefined)
  } finally {
    await h.dispose()
  }
})

test('autoGoal uses autoGoalRounds when persistent mode is off', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { autoGoal: true, persistent: false, autoGoalRounds: 321 },
  })
  try {
    h.userMessage('a', 'An objective that should get the configured round cap')
    await flush()
    assert.equal(h.calls.create.length, 1)
    assert.equal(h.calls.create[0].request.maxGoalRounds, 321)
  } finally {
    await h.dispose()
  }
})

test('/codex off is a no-op when Codex mode is already off', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'danger-full-access' }],
    config: {},
  })
  try {
    const result = h.command().handler({ agent: h.agent('a'), rawInput: 'off' })
    await flush()
    assert.equal(result.kind, 'success')
    assert.match(result.text, /already off/)
    assert.equal(h.calls.set.length, 0)
    assert.equal(h.calls.pause.length, 0)
    assert.equal(h.agent('a').session.preset, 'danger-full-access')
  } finally {
    await h.dispose()
  }
})

test('/codex off pauses the goal and /codex on resumes the goal it paused', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { persistent: true, persistentDeadlineMs: 600000 },
    goal: goalView(),
  })
  try {
    const off = h.command().handler({ agent: h.agent('a'), rawInput: 'off' })
    await flush()
    assert.equal(off.kind, 'success')
    assert.equal(h.calls.pause.length, 1)
    assert.equal(h.calls.set.at(-1).name, 'workspace-write')
    assert.equal(h.getGoal().phase, 'paused')
    assert.equal(h.agent('a').session.preset, 'workspace-write')

    const on = h.command().handler({ agent: h.agent('a'), rawInput: 'on' })
    await flush()
    assert.equal(on.kind, 'success')
    assert.equal(h.calls.set.at(-1).name, 'codex')
    assert.equal(h.calls.resume.length, 1)
    assert.equal(h.getGoal().phase, 'active')
    assert.equal(h.getGoal().activation, 'armed')
    assert.equal(h.agent('a').session.preset, 'codex')
  } finally {
    await h.dispose()
  }
})

test('leaving via the Permissions selector pauses the goal', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { persistent: true, persistentDeadlineMs: 600000 },
    goal: goalView(),
  })
  try {
    h.switchPreset('a', 'workspace-write')
    await flush()
    assert.equal(h.calls.pause.length, 1)
    assert.equal(h.getGoal().phase, 'paused')
  } finally {
    await h.dispose()
  }
})

test('/codex off aborts if the running goal cannot be paused', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { persistent: true, persistentDeadlineMs: 600000 },
    goal: goalView(),
    failPause: true,
  })
  try {
    const result = h.command().handler({ agent: h.agent('a'), rawInput: 'off' })
    await flush()
    assert.equal(result.kind, 'error')
    assert.match(result.text, /could not pause/)
    assert.equal(h.calls.set.length, 0)
    assert.equal(h.agent('a').session.preset, 'codex')
    assert.equal(h.getGoal().phase, 'active')
    assert.equal(h.getGoal().activation, 'armed')
  } finally {
    await h.dispose()
  }
})

test('an active but disarmed goal is neither paused on leave nor re-armed on re-entry', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { persistent: true, persistentDeadlineMs: 600000 },
    goal: goalView({ activation: 'disarmed' }),
  })
  try {
    h.command().handler({ agent: h.agent('a'), rawInput: 'off' })
    await flush()
    assert.equal(h.calls.pause.length, 0)
    assert.equal(h.getGoal().phase, 'active')
    assert.equal(h.getGoal().activation, 'disarmed')
    assert.equal(h.agent('a').session.preset, 'workspace-write')

    h.command().handler({ agent: h.agent('a'), rawInput: 'on' })
    await flush()
    assert.equal(h.calls.resume.length, 0)
    assert.equal(h.getGoal().phase, 'active')
    assert.equal(h.getGoal().activation, 'disarmed')
    assert.equal(h.agent('a').session.preset, 'codex')
  } finally {
    await h.dispose()
  }
})

test('a knob-only effective preset change also pauses the running goal', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { persistent: true, persistentDeadlineMs: 600000 },
    goal: goalView(),
  })
  try {
    h.knobEvent('a', 'workspace-write')
    await flush()
    assert.equal(h.calls.pause.length, 1)
    assert.equal(h.getGoal().phase, 'paused')
    assert.equal(h.agent('a').session.preset, 'workspace-write')
  } finally {
    await h.dispose()
  }
})

test('a manual resume and pause outside Codex mode is not undone on re-entry', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { persistent: true, persistentDeadlineMs: 600000 },
    goal: goalView(),
  })
  try {
    h.command().handler({ agent: h.agent('a'), rawInput: 'off' })
    await flush()
    assert.equal(h.calls.pause.length, 1)

    h.resumeGoal()
    await flush()
    h.pauseGoal()
    await flush()
    const resumesBeforeReentry = h.calls.resume.length
    assert.equal(resumesBeforeReentry, 1)

    h.command().handler({ agent: h.agent('a'), rawInput: 'on' })
    await flush()
    assert.equal(h.calls.resume.length, resumesBeforeReentry)
    assert.equal(h.getGoal().phase, 'paused')
  } finally {
    await h.dispose()
  }
})

test('events after unload do not create goals or arm timers', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { autoGoal: true, persistent: true, persistentDeadlineMs: 600000 },
  })
  await h.dispose()
  h.userMessage('a', 'This message arrives after the plugin was unloaded')
  await flush()
  assert.equal(h.calls.create.length, 0)
  assert.equal(h.calls.block.length, 0)
})

test('an armed goal is blocked with the deadline code when its budget expires', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { persistent: true, persistentDeadlineMs: 80 },
    goal: goalView({ createdAt: Date.now() - 50 }),
  })
  try {
    await wait(120)
    assert.equal(h.calls.block.length, 1)
    assert.equal(h.calls.block[0].reason.code, DEADLINE_CODE)
    assert.match(h.calls.block[0].reason.message, /wall-clock budget ended/)
    assert.equal(h.getGoal().phase, 'blocked')
  } finally {
    await h.dispose()
  }
})

test('a disarmed goal waits, then an overdue resume is blocked', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { persistent: true, persistentDeadlineMs: 70 },
    goal: goalView({ createdAt: Date.now() - 50, activation: 'disarmed' }),
  })
  try {
    await wait(100)
    assert.equal(h.calls.block.length, 0)
    h.calls.resume.length = 0
    // A resume commits a goal/change and arms continuation. The deadline is
    // already overdue, so the plugin's next check must block it.
    h.setGoal({ ...h.getGoal(), phase: 'active', activation: 'armed', revision: h.getGoal().revision + 1 })
    h.emit('goal/changed', {
      agent: h.agent('a'),
      change: {
        operation: 'resume',
        ref: { id: h.getGoal().id, revision: h.getGoal().revision },
        goal: h.getGoal(),
      },
    })
    await wait(40)
    assert.equal(h.calls.block.length, 1)
    assert.equal(h.calls.block[0].reason.code, DEADLINE_CODE)
  } finally {
    await h.dispose()
  }
})

test('the next user message clears a deadline-blocked goal and starts a fresh one', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: {
      autoGoal: true,
      persistent: true,
      persistentMaxGoalRounds: 1500,
      persistentDeadlineMs: 600000,
    },
    goal: goalView({
      phase: 'blocked',
      activation: 'disarmed',
      blockedReason: { code: DEADLINE_CODE, message: 'time budget ended' },
    }),
  })
  try {
    h.userMessage('a', 'Start the next run with a fresh budget')
    await flush()
    assert.equal(h.calls.clear.length, 1)
    assert.equal(h.calls.create.length, 1)
    assert.equal(h.calls.create[0].request.maxGoalRounds, 1500)
    assert.equal(h.getGoal().phase, 'active')
  } finally {
    await h.dispose()
  }
})

test('the protocol carries the configured cap, deadline, and autoGoal mode', async () => {
  const config = {
    autoGoal: false,
    persistent: true,
    persistentMaxGoalRounds: 777,
    persistentDeadlineMs: 60000,
  }
  const createdAt = Date.now() - 5000
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config,
    goal: goalView({ createdAt }),
  })
  try {
    const text = h.sectionText('a')
    assert.match(text, /Persistent run/)
    assert.match(text, /persistent-deadline/)
    assert.match(text, /\(777 unless the user names one\)/)
    assert.doesNotMatch(text, /harness creates one automatically/)
    assert.match(text, /wall-clock budget 1 minute/)
    assert.ok(text.includes(new Date(createdAt + config.persistentDeadlineMs).toISOString()))
    assert.match(text, /automatic rounds armed/)
    assert.doesNotMatch(text, /__GOAL_START__|__PERSISTENT__/)
  } finally {
    await h.dispose()
  }
})

test('the protocol omits the persistent section when persistent mode is off', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { persistent: false, autoGoalRounds: 200 },
    goal: goalView(),
  })
  try {
    const text = h.sectionText('a')
    assert.doesNotMatch(text, /Persistent run/)
    assert.doesNotMatch(text, /persistent-deadline/)
    assert.match(text, /\(200 unless the user names one\)/)
  } finally {
    await h.dispose()
  }
})

test('the protocol is absent outside Codex mode', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'workspace-write' }],
    config: { persistent: true },
    goal: goalView(),
  })
  try {
    assert.equal(h.sectionText('a'), '')
  } finally {
    await h.dispose()
  }
})

test('the protocol points UI work at the optional impeccable skill', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { persistent: false },
  })
  try {
    const text = h.sectionText('a')
    assert.match(text, /### Frontend and UI quality/)
    assert.ok(text.includes('`impeccable` skill'))
    assert.match(text, /PRODUCT\.md or DESIGN\.md/)
    assert.match(text, /critique or audit/)
  } finally {
    await h.dispose()
  }
})

test('the protocol carries an integrated 3D art-direction playbook', async () => {
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { persistent: false },
  })
  try {
    const text = h.sectionText('a')
    assert.match(text, /### Art direction for 3D and real-time scenes/)
    assert.match(text, /one dominant\s+silhouette/)
    assert.match(text, /prefers-reduced-motion/)
    assert.match(text, /capture headless screenshots/)
    assert.match(text, /do not copy a\s+reference's UI/)
    assert.match(text, /screenshot or recording is\s+part of the evidence/)
    assert.ok(text.indexOf('### Building something visual or interactive') < text.indexOf('### Art direction for 3D and real-time scenes'))
    assert.ok(text.indexOf('### Art direction for 3D and real-time scenes') < text.indexOf('### Frontend and UI quality'))
  } finally {
    await h.dispose()
  }
})

test('trimToolResultContent keeps only the configured head and tail', () => {
  const blocks = [
    { type: 'text', text: 'A'.repeat(3000) },
    { type: 'image', attachment: { id: 'keep-me' } },
    { type: 'text', text: 'B'.repeat(3000) },
  ]
  const trimmed = trimToolResultContent(blocks, 100, 40)
  assert.ok(trimmed)
  assert.equal(trimmed.filter(block => block.type === 'image').length, 1)
  const text = trimmed.filter(block => block.type === 'text').map(block => block.text).join('')
  assert.ok(text.length < 1000)
  assert.ok(text.includes('Codex mode'))
  assert.ok(text.startsWith('A'.repeat(100)))
  assert.ok(text.endsWith('B'.repeat(40)))
  assert.equal(trimToolResultContent([{ type: 'text', text: 'short' }], 100, 40), null)
})

test('context guard prunes oversized tool results early, before the hard limit', async () => {
  const state = { window: 1_000_000, total: 560_000 }
  const tokenMeter = {
    measure: () => ({ totalTokens: state.total }),
    contextPressure: () => ({ contextWindow: state.window, pressureTokens: state.total }),
    estimateMessage: () => 0,
  }
  let prunes = 0
  const toolResultPruner = {
    pruneSession() {
      prunes += 1
      state.total = 300_000
      return {}
    },
  }
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { autoGoal: false },
    services: { tokenMeter, toolResultPruner },
  })
  h.agent('a').options = { maxTokens: 256_000 }
  try {
    const decision = await h.runPreStep('a')
    assert.equal(decision.kind, 'enter')
    assert.equal(prunes, 1)
    assert.equal(h.calls.block.length, 0)
  } finally {
    await h.dispose()
  }
})

test('context guard does an emergency deep prune before blocking', async () => {
  const state = { window: 1_000_000, total: 800_000 }
  const tokenMeter = {
    measure: () => ({ totalTokens: state.total }),
    contextPressure: () => ({ contextWindow: state.window, pressureTokens: state.total }),
    estimateMessage: () => 250,
  }
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { autoGoal: false },
    services: { tokenMeter },
  })
  const original = {
    id: 'tool-message',
    role: 'tool',
    source: { kind: 'tool', callId: 'call-1' },
    content: [{ type: 'text', text: 'X'.repeat(6000) }],
  }
  const event = { type: 'tool/result', seq: 12, data: { message: original } }
  const appended = []
  const target = h.agent('a')
  target.options = { maxTokens: 256_000 }
  target.session.surface = { nodes: [12] }
  target.session.eventAt = seq => (seq === 12 ? event : undefined)
  target.session.deriveEventMessage = item => item.data.message
  target.session.append = (type, data, options) => {
    appended.push({ type, data, options })
    if (type === 'tool/result') state.total = 300_000
    return { seq: 100 + appended.length }
  }
  try {
    const decision = await h.runPreStep('a')
    assert.equal(decision.kind, 'enter')
    assert.equal(h.calls.block.length, 0)
    assert.equal(appended[0].type, 'compaction/prune')
    assert.equal(appended[1].type, 'tool/result')
    assert.equal(appended[1].options.surfaceOp.op, 'replace')
    assert.ok(appended[1].data.message.content[0].text.length < 6000)
    assert.match(appended[1].data.message.content[0].text, /Codex mode/)
  } finally {
    await h.dispose()
  }
})

test('context guard blocks an unfixable oversized request instead of sending it', async () => {
  const state = { window: 1_000_000, total: 800_000 }
  const tokenMeter = {
    measure: () => ({ totalTokens: state.total }),
    contextPressure: () => ({ contextWindow: state.window, pressureTokens: state.total }),
    estimateMessage: () => 0,
  }
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    goal: goalView(),
    config: { autoGoal: false },
    services: { tokenMeter },
  })
  h.agent('a').options = { maxTokens: 256_000 }
  try {
    await assert.rejects(
      () => h.runPreStep('a'),
      error => error.code === 'CODEX_CONTEXT_LIMIT' && /before it was sent/.test(error.message),
    )
    assert.equal(h.calls.block.length, 1)
    assert.equal(h.calls.block[0].reason.code, 'codex-context-limit')
    assert.equal(h.getGoal().phase, 'blocked')
    assert.equal(h.warnings.length, 0)
  } finally {
    await h.dispose()
  }
})

test('a context-blocked goal is cleared only after the pressure is low enough', async () => {
  const state = { window: 1_000_000, total: 800_000 }
  const tokenMeter = {
    measure: () => ({ totalTokens: state.total }),
    contextPressure: () => ({ contextWindow: state.window, pressureTokens: state.total }),
    estimateMessage: () => 0,
  }
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    goal: goalView({
      phase: 'blocked',
      activation: 'disarmed',
      blockedReason: { code: 'codex-context-limit', message: 'context guard' },
    }),
    config: { autoGoal: true },
    services: { tokenMeter },
  })
  h.agent('a').options = { maxTokens: 256_000 }
  try {
    h.userMessage('a', 'Please continue after the context was reduced')
    await flush()
    assert.equal(h.calls.clear.length, 0)
    assert.equal(h.getGoal().phase, 'blocked')

    state.total = 100_000
    h.userMessage('a', 'Please continue after the context was reduced')
    await flush()
    assert.equal(h.calls.clear.length, 1)
    assert.equal(h.getGoal().phase, 'active')
  } finally {
    await h.dispose()
  }
})

test('protocol and live run state are separate system-prompt sections', async () => {
  const createdAt = Date.now() - 5000
  const h = createHarness({
    agents: [{ id: 'a', preset: 'codex' }],
    config: { persistent: true, persistentDeadlineMs: 60_000 },
    goal: goalView({ createdAt }),
  })
  try {
    const entries = h.sectionTexts('a')
    assert.deepEqual(entries.map(entry => entry.name), ['codex:mode', 'codex:run-state'])
    const mode = entries[0].text
    const state = entries[1].text
    const deadline = new Date(createdAt + 60_000).toISOString()
    assert.match(mode, /Persistent run/)
    assert.ok(!mode.includes(deadline), 'the static protocol must not carry a changing deadline')
    assert.ok(state.includes(deadline))
    assert.match(state, /automatic rounds armed/)
  } finally {
    await h.dispose()
  }
})
