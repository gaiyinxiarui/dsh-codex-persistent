/**
 * Codex mode browser half.
 *
 * Two surfaces, both scoped to the session's permission preset:
 *
 * - **Start gate** — the blank new-conversation screen opens behind a modal
 *   asking which mode this conversation runs in. It closes only after the user
 *   answers, so a conversation cannot begin in an implicitly chosen mode.
 * - **Exit chip** — while a conversation runs in Codex mode, a `Codex` chip in
 *   the composer turns the mode off. It shows an infinity mark while a
 *   persistent goal is active. Nothing Codex-specific renders in the default
 *   mode, and the chip fades out instead of blinking away when the preset
 *   changes underneath it.
 */

window.__ModuleLoader__.load({
  id: 'dsh-codex-persistent',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    // Portals let the start dialog cover the whole window. The shared module
    // table may not expose react-dom, so fall back to an inline fixed overlay.
    let createPortal = null
    try {
      const ReactDOM = require('react-dom')
      if (ReactDOM !== null && typeof ReactDOM.createPortal === 'function') createPortal = ReactDOM.createPortal
    } catch {
      createPortal = null
    }

    const NS = 'codexMode'
    const ACCENT = '#7c5cff'

    const CHIP_TRANSITION = 'background 120ms ease, border-color 120ms ease, opacity 220ms ease'

    const chipStyle = {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '5px',
      height: '24px',
      padding: '0 9px 0 7px',
      borderRadius: '999px',
      border: `1px solid color-mix(in srgb, ${ACCENT} 65%, transparent)`,
      background: `color-mix(in srgb, ${ACCENT} 18%, transparent)`,
      color: 'inherit',
      font: 'inherit',
      fontSize: '12px',
      lineHeight: '1',
      cursor: 'pointer',
      whiteSpace: 'nowrap',
      transition: CHIP_TRANSITION,
    }

    const chipHoverStyle = {
      borderColor: `color-mix(in srgb, ${ACCENT} 85%, transparent)`,
      background: `color-mix(in srgb, ${ACCENT} 30%, transparent)`,
    }

    const chipBusyStyle = { cursor: 'default', opacity: 0.6 }

    const gateBackdropStyle = {
      position: 'fixed',
      inset: 0,
      zIndex: 9999,
      display: 'grid',
      placeItems: 'center',
      padding: '24px',
      background: 'rgba(8, 8, 12, 0.52)',
      backdropFilter: 'blur(3px)',
      WebkitBackdropFilter: 'blur(3px)',
      color: 'CanvasText',
      fontFamily: 'inherit',
    }

    const gateCardStyle = {
      position: 'relative',
      width: 'min(520px, calc(100vw - 32px))',
      maxHeight: 'min(90vh, 640px)',
      overflowY: 'auto',
      boxSizing: 'border-box',
      padding: '22px',
      borderRadius: '18px',
      border: '1px solid color-mix(in srgb, CanvasText 16%, transparent)',
      background: 'var(--dsw-alias-surface-1, Canvas)',
      color: 'CanvasText',
      boxShadow: '0 24px 64px rgba(0, 0, 0, 0.38)',
      font: 'inherit',
      transition: 'opacity 160ms ease, transform 160ms ease',
    }

    const gateTitleStyle = { margin: '0 0 6px', fontSize: '16px', fontWeight: 600, lineHeight: '1.35' }
    const gateBodyStyle = { margin: '0 0 16px', fontSize: '13px', lineHeight: '1.6', opacity: 0.72 }

    const gateOptionBase = {
      display: 'block',
      width: '100%',
      boxSizing: 'border-box',
      textAlign: 'left',
      padding: '12px 14px',
      marginBottom: '10px',
      borderRadius: '12px',
      border: '1px solid color-mix(in srgb, CanvasText 18%, transparent)',
      background: 'transparent',
      color: 'inherit',
      font: 'inherit',
      cursor: 'pointer',
      transition: 'background 120ms ease, border-color 120ms ease, transform 90ms ease',
    }

    const gateOptionDefaultHover = {
      borderColor: 'color-mix(in srgb, CanvasText 42%, transparent)',
      background: 'color-mix(in srgb, CanvasText 7%, transparent)',
      boxShadow: '0 6px 18px rgba(0, 0, 0, 0.10)',
    }

    const gateOptionTitleStyle = { display: 'block', fontSize: '14px', fontWeight: 600, marginBottom: '3px' }
    const gateOptionBadgeStyle = { marginLeft: '8px', fontSize: '11px', fontWeight: 400, opacity: 0.6 }
    const gateOptionDescStyle = { display: 'block', fontSize: '12px', lineHeight: '1.55', opacity: 0.78 }
    const gateErrorStyle = { marginTop: '4px', fontSize: '12px', color: '#f87171' }
    const gateHintStyle = { marginTop: '2px', fontSize: '12px', lineHeight: '1.55', opacity: 0.55 }
    const gateEscapeStyle = {
      marginTop: '8px',
      padding: '4px 0',
      border: 'none',
      background: 'transparent',
      color: 'inherit',
      font: 'inherit',
      fontSize: '12px',
      textDecoration: 'underline',
      cursor: 'pointer',
      opacity: 0.8,
    }

    const gateCloseStyle = {
      position: 'absolute',
      top: '10px',
      right: '10px',
      width: '28px',
      height: '28px',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 0,
      border: 'none',
      borderRadius: '8px',
      background: 'transparent',
      color: 'inherit',
      cursor: 'pointer',
      opacity: 0.55,
      transition: 'background 120ms ease, opacity 120ms ease',
    }

    const gateCloseHoverStyle = {
      opacity: 1,
      background: 'color-mix(in srgb, CanvasText 10%, transparent)',
    }

    function Glyph() {
      return h(
        'svg',
        {
          width: 12,
          height: 12,
          viewBox: '0 0 16 16',
          'aria-hidden': true,
          style: { flex: 'none', display: 'block' },
        },
        h('path', {
          d: 'M3.5 3 L8.5 8 L3.5 13',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M10 13 L13 13',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
        }),
      )
    }

    /**
     * Exit control. Hidden in the default mode; when the preset changes away
     * from Codex it stays mounted for one short fade so the click does not make
     * the control vanish under the pointer.
     */
    function CodexChip({ useProjection, setCodex, t }) {
      const selection = useProjection('permissions')
      const isOn = selection !== undefined && selection !== null && selection.currentValue === 'codex'
      const goalProjection = useProjection('goal')
      const goal = goalProjection !== undefined && goalProjection !== null ? goalProjection.goal : undefined
      const persistentActive = isOn && goal?.phase === 'active'
      const deadlineBlocked = isOn && goal?.phase === 'blocked'
        && goal.blockedReason?.code === 'persistent-deadline'
      const [busy, setBusy] = useState(false)
      const [failed, setFailed] = useState(false)
      const [hovered, setHovered] = useState(false)
      const [rendered, setRendered] = useState(isOn)
      const [visible, setVisible] = useState(isOn)

      useEffect(() => {
        if (isOn) {
          setRendered(true)
          setVisible(true)
          return undefined
        }
        if (!rendered) return undefined
        // Fade the exit control out instead of unmounting it under the pointer:
        // the same path runs when the preset changes from the Permissions menu.
        setVisible(false)
        const timer = setTimeout(() => { setRendered(false) }, 280)
        return () => clearTimeout(timer)
      }, [isOn, rendered])

      const onClick = useCallback(() => {
        if (busy) return
        setBusy(true)
        setFailed(false)
        Promise.resolve()
          .then(() => setCodex())
          .catch(() => { setFailed(true) })
          .then(() => { setBusy(false) })
      }, [busy, setCodex])

      if (!rendered) return null

      const controlLabel = failed
        ? t('failed')
        : (deadlineBlocked ? t('turnOffBudgetEnded')
          : (persistentActive ? t('turnOffPersistent') : t('turnOff')))

      const style = {
        ...chipStyle,
        ...(hovered && isOn && !busy ? chipHoverStyle : {}),
        ...(busy ? chipBusyStyle : {}),
        ...(visible ? {} : { opacity: 0, pointerEvents: 'none' }),
      }

      return h(
        'button',
        {
          type: 'button',
          onClick,
          disabled: busy || !isOn,
          'aria-label': controlLabel,
          title: controlLabel,
          style,
          onMouseEnter: () => { setHovered(true) },
          onMouseLeave: () => { setHovered(false) },
        },
        h(Glyph),
        persistentActive ? h('span', {
          'aria-hidden': true,
          style: { fontSize: '13px', fontWeight: 600, lineHeight: '1' },
        }, '∞') : null,
        h('span', null, t('label')),
        deadlineBlocked ? h('span', {
          style: { fontSize: '11px', lineHeight: '1', opacity: 0.75 },
        }, t('budgetEnded')) : null,
      )
    }

    /**
     * Start-of-conversation gate. The answer is component-local, so every
     * blank conversation asks again — including a reused blank session.
     */
    function CodexGate({ useProjection, setCodex, discard, t }) {
      const selection = useProjection('permissions')
      const isCodex = selection !== undefined && selection !== null && selection.currentValue === 'codex'
      const [answered, setAnswered] = useState(false)
      const [busy, setBusy] = useState(false)
      const [failed, setFailed] = useState(false)
      const [hover, setHover] = useState(-1)
      const [pressed, setPressed] = useState(-1)
      const [shown, setShown] = useState(false)
      const [closing, setClosing] = useState(false)
      const [closeHover, setCloseHover] = useState(false)
      const dialogRef = useRef(null)
      const primaryRef = useRef(null)

      useEffect(() => {
        const timer = setTimeout(() => { setShown(true) }, 0)
        return () => clearTimeout(timer)
      }, [])

      useEffect(() => {
        if (answered) return undefined
        // The composer autofocuses after this subtree mounts; take the keyboard
        // back and keep it inside the dialog while the gate is open. The safe
        // Default option takes focus so Enter never lands on Codex by accident.
        const focusTimer = setTimeout(() => { (primaryRef.current ?? dialogRef.current)?.focus?.() }, 0)
        const onFocusIn = (event) => {
          const dialog = dialogRef.current
          if (dialog !== null && !dialog.contains(event.target)) (primaryRef.current ?? dialog).focus()
        }
        document.addEventListener('focusin', onFocusIn, true)
        return () => {
          clearTimeout(focusTimer)
          document.removeEventListener('focusin', onFocusIn, true)
        }
      }, [answered])

      if (answered) return null

      const answer = (next, switchFirst) => {
        if (busy) return
        setBusy(true)
        setFailed(false)
        Promise.resolve()
          // If the permissions projection has not loaded yet we cannot know the
          // current mode; both commands are idempotent on the host, so force the
          // chosen state instead of closing on a guessed "already default".
          .then(() => (switchFirst || selection == null ? setCodex(next) : undefined))
          .then(() => {
            // Let the dialog fade before it unmounts instead of blinking away.
            setClosing(true)
            setTimeout(() => { setAnswered(true) }, 150)
          })
          .catch(() => { setFailed(true); setBusy(false) })
      }

      const optionStyle = (index) => ({
        ...gateOptionBase,
        ...(hover === index ? gateOptionDefaultHover : {}),
        ...(pressed === index ? { transform: 'scale(0.99)' } : {}),
        ...(busy ? { opacity: 0.7, cursor: 'default' } : {}),
      })

      const hoverHandlers = (index) => ({
        onMouseEnter: () => { setHover(index) },
        onMouseLeave: () => { setHover(-1); setPressed(-1) },
        onMouseDown: () => { setPressed(index) },
        onMouseUp: () => { setPressed(-1) },
      })

      /** Close without choosing: abandon the blank conversation instead of
       *  leaving it in an implicitly chosen mode. */
      const dismiss = () => {
        if (busy) return
        setBusy(true)
        setClosing(true)
        setTimeout(() => {
          Promise.resolve()
            .then(() => discard())
            .catch(() => {})
            .then(() => { setAnswered(true) })
        }, 150)
      }

      const dialog = h(
        'div',
        {
          style: {
            ...gateBackdropStyle,
            opacity: shown && !closing ? 1 : 0,
            transition: 'opacity 150ms ease',
          },
        },
        h(
          'div',
          {
            ref: dialogRef,
            tabIndex: -1,
            role: 'dialog',
            'aria-modal': true,
            'aria-labelledby': 'codex-mode-gate-title',
            onKeyDown: (event) => {
              if (event.key === 'Escape') {
                event.stopPropagation()
                dismiss()
              }
            },
            style: {
              ...gateCardStyle,
              opacity: shown && !closing ? 1 : 0,
              transform: shown && !closing ? 'none' : 'translateY(6px)',
            },
          },
          h('button', {
            type: 'button',
            'aria-label': t('gateClose'),
            title: t('gateClose'),
            onClick: dismiss,
            style: { ...gateCloseStyle, ...(closeHover ? gateCloseHoverStyle : {}) },
            onMouseEnter: () => { setCloseHover(true) },
            onMouseLeave: () => { setCloseHover(false) },
          },
          h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': true },
            h('path', {
              d: 'M4 4 L12 12 M12 4 L4 12',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 1.6,
              strokeLinecap: 'round',
            }))),
          h('h2', { id: 'codex-mode-gate-title', style: gateTitleStyle }, t('gateTitle')),
          h('p', { style: gateBodyStyle }, t('gateBody')),
          h('button', {
            type: 'button',
            ref: primaryRef,
            disabled: busy,
            onClick: () => answer(false, isCodex),
            style: optionStyle(0),
            ...hoverHandlers(0),
          },
          h('span', { style: gateOptionTitleStyle },
            t('gateDefault'),
            h('span', { style: gateOptionBadgeStyle }, t('gateRecommended'))),
          h('span', { style: gateOptionDescStyle }, t('gateDefaultDesc'))),
          h('button', {
            type: 'button',
            disabled: busy,
            onClick: () => answer(true, !isCodex),
            style: optionStyle(1),
            ...hoverHandlers(1),
          },
          h('span', { style: gateOptionTitleStyle }, t('gateCodex')),
          h('span', { style: gateOptionDescStyle }, t('gateCodexDesc'))),
          h('div', { style: gateHintStyle }, t('gateHint')),
          failed ? h('div', { style: gateErrorStyle }, t('gateFailed')) : null,
          failed
            ? h('button', {
              type: 'button',
              onClick: () => { setAnswered(true) },
              style: gateEscapeStyle,
            }, t('gateEscape'))
            : null,
        ),
      )

      return createPortal !== null ? createPortal(dialog, document.body) : dialog
    }

    return {
      inject: ['slots', 'sessions', 'locale'],
      apply(ctx) {
        const sessions = ctx.sessions

        const dictionaries = {
          zh: {
            label: 'Codex',
            turnOff: '退出 Codex 模式，恢复此前的权限预设',
            turnOffPersistent: '持续目标（受时间预算约束）— 点击退出 Codex 模式，恢复此前的权限预设',
            turnOffBudgetEnded: '时间预算已到期 — 发送一条新消息可开始新的目标；点击退出 Codex 模式，恢复此前的权限预设',
            budgetEnded: '预算到期',
            failed: '切换失败，请重试或用 /codex off',
            gateTitle: '开始之前，先选模式',
            gateBody: '这次对话按哪种方式运行？选定后对话才会开始。默认模式不会再出现任何 Codex 功能。',
            gateCodex: 'Codex 模式',
            gateCodexDesc: '默认配置下：完全文件访问、不再弹审批；目标级任务会自动建立目标并持续运行，直到完成、被阻塞或时间预算耗尽，Token 用量可能大幅增加。',
            gateDefault: '默认模式',
            gateDefaultDesc: 'DeepSeek Harness 原本的行为：按当前权限预设运行，该问的时候会问你。',
            gateRecommended: '推荐',
            gateHint: '开始后可用输入框的 Codex 按钮或 /codex off 退出 Codex 模式，也可在权限选择器里切换；想重新选择模式可以新建一个对话。Codex 模式会不弹审批直接执行命令并持续自主运行，建议在 Git 仓库里用；Token 用量也可能明显增加。',
            gateFailed: '切换失败，请重试；也可以用 /codex 命令。',
            gateEscape: '先按当前模式开始',
            gateClose: '关闭并放弃这个新对话',
          },
          en: {
            label: 'Codex',
            turnOff: 'Leave Codex mode and restore the previous permission preset',
            turnOffPersistent: 'Persistent goal (time-budgeted) — click to leave Codex mode and restore the previous permission preset',
            turnOffBudgetEnded: 'Time budget ended — send a new message to start a fresh goal; click to leave Codex mode and restore the previous permission preset',
            budgetEnded: 'Budget ended',
            failed: 'The switch failed; retry or use /codex off',
            gateTitle: 'Choose a mode to begin',
            gateBody: 'How should this conversation run? The gate closes once you choose. Default mode shows no Codex features at all.',
            gateCodex: 'Codex mode',
            gateCodexDesc: 'With the default setup: full file access, no approval prompts, and objective-sized tasks run as persistent goals until done, blocked, or out of time budget. Token use can rise substantially.',
            gateDefault: 'Default mode',
            gateDefaultDesc: 'DeepSeek Harness as shipped: run under the current permission preset and ask when needed.',
            gateRecommended: 'Recommended',
            gateHint: 'To leave Codex mode later, use the Codex chip or /codex off; the Permissions selector can also switch modes, and a new conversation asks again. Codex mode runs commands without approval prompts and keeps working autonomously; keep the work in a Git repository so you can undo it. Token use can also rise substantially.',
            gateFailed: 'The switch failed. Try again, or use the /codex command.',
            gateEscape: 'Start with the current mode',
            gateClose: 'Close and discard this new conversation',
          },
        }

        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'codex-mode: dictionaries')

        const setCodex = async (sessionId, next) => {
          const live = sessions.binding(sessionId)?.session
          if (live === undefined) throw new Error('this session is not materialized yet')
          const result = await live.command(next ? '/codex on' : '/codex off')
          if (!result.ok) {
            throw new Error(`codex switch failed: ${result.error.code}: ${result.error.message}`)
          }
          if (!result.value.matched) throw new Error('the host offers no /codex command')
          return true
        }

        /**
         * Abandon the blank conversation. Archiving the current session is the
         * supported "clear the selection" action: the UI returns to the New
         * Session view, so dismissing the gate never leaves a half-started
         * conversation in an implicitly chosen mode.
         */
        const discardSession = async (sessionId) => {
          let workspace
          try {
            workspace = ctx.get('uiWorkspace')
          } catch {
            workspace = undefined
          }
          if (workspace === undefined) return false
          await workspace.archiveSession(sessionId)
          return true
        }

        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'codex-mode',
          order: 10,
          locale: NS,
          inject: (sessionId) => ({ setCodex: () => setCodex(sessionId, false) }),
        }, CodexChip))

        ctx.slots.inject('conversation.hero.options', () => ctx.slots.register({
          name: 'conversation.hero.options',
          id: 'codex-mode-gate',
          order: -10,
          locale: NS,
          inject: (sessionId) => ({
            sessionId,
            setCodex: (next) => setCodex(sessionId, next),
            discard: () => discardSession(sessionId),
          }),
        }, CodexGate))
      },
    }
  },
})
