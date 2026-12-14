/**
 * Browser half of the Hector bell.
 *
 * Ring: Enter in the composer, Enter in an approval panel, or a click on a
 * confirm button (send / allow / submit). Both listeners are capture-phase and
 * never call preventDefault, so the page keeps its own behavior.
 *
 * Settings: a Plugins settings tab picks the bell, its volume, and uploads a
 * custom audio file. Writes go to the Host half, which stores them outside the
 * package so reinstalling keeps the user's choice.
 */
window.__ModuleLoader__.load({
  id: 'dsh-hector-bell',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const BASE = 'hector-bell'
    const NS = 'hector-bell'
    const DEFAULT_SOUND = 'hector-bell.wav'
    const DEFAULT_VOLUME = 0.85
    // One bell per gesture: Enter on a focused button also emits a click.
    const DEDUPE_MS = 300

    const zh = {
      tab: '叮叮叔模拟器',
      title: '叮叮叔模拟器',
      desc: '按回车发送、回车确认或点击发送/允许/提交按钮时播放铃声。修改立即生效。',
      enabled: '启用铃声',
      volume: '音量',
      sound: '音效',
      preview: '试听',
      upload: '上传音频',
      uploadHint: '支持 wav / mp3 / ogg / m4a，最大 5 MB。上传后会加入音效列表并立刻启用。',
      saved: '已保存',
      uploaded: '已添加音效 {name}',
      uploading: '正在上传…',
      tooLarge: '文件超过 5 MB',
      loadFailed: '读取设置失败',
      saveFailed: '保存失败',
    }

    const en = {
      tab: 'Hector bell',
      title: 'Hector bell',
      desc: 'Rings when Enter sends or confirms, or when you click Send, Allow, or Submit. Changes apply immediately.',
      enabled: 'Enable the bell',
      volume: 'Volume',
      sound: 'Sound',
      preview: 'Preview',
      upload: 'Upload audio',
      uploadHint: 'wav / mp3 / ogg / m4a, up to 5 MB. An upload is added to the list and used right away.',
      saved: 'Saved',
      uploaded: 'Added {name}',
      uploading: 'Uploading…',
      tooLarge: 'The file is larger than 5 MB',
      loadFailed: 'Cannot read the settings',
      saveFailed: 'Save failed',
    }

    /**
     * Labels that mean "this button confirms". Latin words match the start of
     * the accessible name; CJK words and multi-word phrases match anywhere.
     */
    const CONFIRM_WORDS = [
      'send', 'submit', 'next',
      'allow', 'allow once', 'always allow', 'approve',
      'confirm', 'ok', 'answer',
      'siguiente', 'permitir', 'permitir una vez', 'permitir siempre',
      'enviar', 'confirmar', 'responder', 'aprobar',
      'suivant', 'autoriser', 'autoriser une fois', 'toujours autoriser',
      'envoyer', 'confirmer', 'répondre', 'approuver',
      'weiter', 'erlauben', 'einmal zulassen', 'immer zulassen',
      'senden', 'bestätigen', 'antworten', 'genehmigen',
      'далее', 'разрешить', 'разрешить один раз', 'всегда разрешать',
      'отправить', 'подтвердить', 'ответить',
      'próximo', 'permitir', 'aprovar', 'enviar', 'confirmar', 'responder',
      '发送', '提交', '下一题', '允许', '允许一次', '始终允许', '仅允许一次',
      '批准', '确认', '确定', '回答',
      '送信', '次へ', '許可', '承認', '確認', '回答',
    ]

    /** Labels that mean the opposite, so a shared primary style stays silent. */
    const NEGATIVE_WORDS = [
      'reject', 'cancel', 'stop', 'skip', 'close', 'dismiss', 'no',
      'rechazar', 'saltar', 'rejeter', 'ablehnen', 'отклонить', 'rejeitar', 'pular',
      '拒绝', '取消', '停止', '跳过', '关闭', '放弃', '拒否', 'スキップ',
    ]

    function normalizeLabel(value) {
      return String(value || '')
        .replace(/[\u200b-\u200d\ufeff]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
        .replace(/[：:…。.!！?？]+$/g, '')
    }

    function matches(label, word) {
      if (word.includes(' ') || /[\u3040-\u30ff\u3400-\u9fff]/.test(word)) return label.includes(word)
      return label === word || label.startsWith(`${word} `)
    }

    function buttonLabel(button) {
      return normalizeLabel(
        button.getAttribute('aria-label')
        || button.getAttribute('title')
        || button.textContent
        || '',
      )
    }

    function isConfirmButton(button) {
      if (!button) return false
      if (button.disabled || button.getAttribute('aria-disabled') === 'true') return false
      const label = buttonLabel(button)
      if (label) {
        if (NEGATIVE_WORDS.some((word) => matches(label, word))) return false
        if (CONFIRM_WORDS.some((word) => matches(label, word))) return true
      }
      // The composer's send button and the shared primary Button both carry a
      // `*_primary` CSS-module class (for example `GRgSLq_primary`). A labelled
      // negative returned above, so Stop and Reject stay silent.
      const className = typeof button.className === 'string' ? button.className : ''
      return className
        .split(/\s+/)
        .some((name) => name === 'primary' || name.endsWith('_primary') || name.endsWith('-primary'))
    }

    /** Enter outside a text field, or Enter in a non-empty rich-text editor. */
    function isConfirmEnter(event) {
      if (!event || event.key !== 'Enter') return false
      if (event.isComposing || event.keyCode === 229) return false
      if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false

      const target = event.target
      if (!target || typeof target.closest !== 'function') return true

      // The composer is the page's rich-text editor: ring only once it has text,
      // so an empty Enter (nothing to send) stays silent. Excluding
      // contenteditable="false" keeps a focused inline chip resolving to its
      // editable parent instead of going quiet.
      const editable = target.closest('textarea, input, select, [contenteditable]:not([contenteditable="false"])')
      if (!editable) return true
      if (editable.isContentEditable) return (editable.textContent || '').trim().length > 0
      return false
    }

    function soundUrl(name) {
      return `${BASE}/sound/${encodeURIComponent(name)}`
    }

    function clampVolume(value) {
      const number = Number(value)
      if (!Number.isFinite(number)) return DEFAULT_VOLUME
      return Math.min(1, Math.max(0, number))
    }

    async function request(method, endpoint, body) {
      const response = await fetch(`${BASE}/${endpoint}`, {
        method,
        credentials: 'same-origin',
        cache: 'no-store',
        ...(body === undefined
          ? {}
          : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      })
      let payload = null
      try {
        payload = await response.json()
      } catch {
        // A non-JSON response is still an error; fall through with the status.
      }
      if (!response.ok || !payload || payload.ok !== true) {
        throw new Error(payload?.error?.message || `HTTP ${response.status}`)
      }
      return payload.value
    }

    const styles = {
      card: { display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '640px', padding: '4px 0' },
      title: { fontSize: '15px', fontWeight: 600 },
      hint: { fontSize: '12px', lineHeight: 1.5, opacity: 0.7 },
      row: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' },
      label: { width: '96px', flex: '0 0 auto', fontSize: '13px' },
      value: { fontSize: '12px', width: '44px', opacity: 0.8 },
      select: { minWidth: '200px', padding: '5px 8px', font: 'inherit', color: 'inherit', background: 'transparent', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', borderRadius: '6px' },
      button: { padding: '5px 12px', font: 'inherit', fontSize: '13px', color: 'inherit', background: 'transparent', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', borderRadius: '6px', cursor: 'pointer' },
      note: { fontSize: '12px', color: 'var(--dsw-alias-state-success-primary, #3a8f57)' },
      error: { fontSize: '12px', color: 'var(--dsw-alias-state-error-primary, #c0392b)', whiteSpace: 'pre-wrap' },
      upload: { fontSize: '12px' },
    }

    function apply(ctx) {
      let settings = { enabled: true, volume: DEFAULT_VOLUME, sound: DEFAULT_SOUND }
      let template = null
      let disposed = false
      let lastRingAt = 0

      const t = ctx.locale.bind(NS)

      function loadTemplate() {
        try {
          if (template) template.pause()
        } catch {
          // An element that never loaded has nothing to pause.
        }
        template = null
        if (!settings.enabled) return
        try {
          template = new Audio(soundUrl(settings.sound))
          template.preload = 'auto'
          template.volume = clampVolume(settings.volume)
          template.load()
        } catch (error) {
          console.warn('[hector-bell] cannot prepare the bell audio', error)
          template = null
        }
      }

      function ring() {
        if (disposed || !settings.enabled) return
        const now = Date.now()
        if (now - lastRingAt < DEDUPE_MS) return
        lastRingAt = now
        if (!template) loadTemplate()
        if (!template) return
        try {
          const node = template.cloneNode(true)
          node.volume = clampVolume(settings.volume)
          const playing = node.play()
          if (playing && typeof playing.catch === 'function') {
            playing.catch((error) => {
              // Autoplay policy can reject a non-gesture play; the bell is an
              // effect, so a refusal must never break the page.
              console.warn('[hector-bell] playback was refused', error)
            })
          }
        } catch (error) {
          console.warn('[hector-bell] playback failed', error)
        }
      }

      async function refresh() {
        let value
        try {
          value = await request('GET', 'state')
        } catch {
          return null
        }
        if (disposed || !value) return null
        const next = {
          enabled: value.enabled !== false,
          volume: clampVolume(value.volume),
          sound: typeof value.sound === 'string' && value.sound ? value.sound : DEFAULT_SOUND,
        }
        const changed = next.enabled !== settings.enabled || next.sound !== settings.sound
        settings = next
        if (changed || !template) loadTemplate()
        else template.volume = next.volume
        return value
      }

      function SettingsPanel() {
        const [data, setData] = React.useState(null)
        const [draftVolume, setDraftVolume] = React.useState(null)
        const [error, setError] = React.useState(null)
        const [note, setNote] = React.useState(null)
        const [busy, setBusy] = React.useState(false)
        const volumeTimer = React.useRef(null)

        React.useEffect(() => {
          let alive = true
          refresh()
            .then((value) => {
              if (alive) setData(value)
            })
            .catch((reason) => {
              if (alive) setError(`${t('loadFailed')}: ${String(reason?.message ?? reason)}`)
            })
          return () => {
            alive = false
            if (volumeTimer.current !== null) clearTimeout(volumeTimer.current)
          }
        }, [])

        async function apply(patch) {
          setBusy(true)
          setError(null)
          setNote(null)
          try {
            const next = await request('POST', 'config', patch)
            setData(next)
            setDraftVolume(null)
            await refresh()
            setNote(t('saved'))
          } catch (reason) {
            setError(`${t('saveFailed')}: ${String(reason?.message ?? reason)}`)
          } finally {
            setBusy(false)
          }
        }

        function onVolume(event) {
          const value = clampVolume(Number(event.target.value) / 100)
          setDraftVolume(value)
          if (volumeTimer.current !== null) clearTimeout(volumeTimer.current)
          volumeTimer.current = setTimeout(() => {
            volumeTimer.current = null
            void apply({ volume: value })
          }, 350)
        }

        function preview() {
          try {
            const node = new Audio(soundUrl(data.sound))
            node.volume = clampVolume(draftVolume ?? data.volume)
            const playing = node.play()
            if (playing && typeof playing.catch === 'function') playing.catch(() => {})
          } catch {
            // A preview that cannot play is not an error worth surfacing.
          }
        }

        function readBase64(file) {
          return new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onerror = () => reject(new Error('cannot read the file'))
            reader.onload = () => {
              const result = String(reader.result || '')
              resolve(result.slice(result.indexOf(',') + 1))
            }
            reader.readAsDataURL(file)
          })
        }

        async function onFile(event) {
          const file = event.target.files?.[0]
          if (!file) return
          setBusy(true)
          setError(null)
          setNote(t('uploading'))
          try {
            if (file.size > 5 * 1024 * 1024) throw new Error(t('tooLarge'))
            const base64 = await readBase64(file)
            const uploaded = await request('POST', 'upload', { name: file.name, data: base64 })
            const next = await request('POST', 'config', { sound: uploaded.name })
            setData(next)
            setDraftVolume(null)
            await refresh()
            setNote(t('uploaded', { name: uploaded.name }))
          } catch (reason) {
            setError(`${t('saveFailed')}: ${String(reason?.message ?? reason)}`)
            setNote(null)
          } finally {
            setBusy(false)
            event.target.value = ''
          }
        }

        if (!data) {
          return h('div', { style: styles.card },
            error ? h('div', { style: styles.error }, error) : h('div', { style: styles.hint }, '…'))
        }

        const volume = Math.round((draftVolume ?? data.volume) * 100)
        return h('div', { style: styles.card },
          h('div', { style: styles.title }, t('title')),
          h('div', { style: styles.hint }, t('desc')),
          h('div', { style: styles.row },
            h('span', { style: styles.label }, t('enabled')),
            h('input', {
              type: 'checkbox',
              checked: data.enabled,
              disabled: busy,
              onChange: (event) => void apply({ enabled: event.target.checked }),
            })),
          h('div', { style: styles.row },
            h('span', { style: styles.label }, t('volume')),
            h('input', {
              type: 'range',
              min: 0,
              max: 100,
              step: 5,
              value: volume,
              disabled: busy,
              onChange: onVolume,
              style: { width: '220px' },
            }),
            h('span', { style: styles.value }, `${volume}%`)),
          h('div', { style: styles.row },
            h('span', { style: styles.label }, t('sound')),
            h('select', {
              value: data.sound,
              disabled: busy,
              style: styles.select,
              onChange: (event) => void apply({ sound: event.target.value }),
            }, data.sounds.map((name) => h('option', { key: name, value: name }, name))),
            h('button', { type: 'button', style: styles.button, disabled: busy, onClick: preview }, t('preview'))),
          h('div', { style: styles.row },
            h('span', { style: styles.label }, t('upload')),
            h('input', {
              type: 'file',
              accept: '.wav,.mp3,.ogg,.m4a,audio/*',
              disabled: busy,
              style: styles.upload,
              onChange: onFile,
            })),
          h('div', { style: styles.hint }, t('uploadHint')),
          error ? h('div', { style: styles.error }, error) : null,
          note ? h('div', { style: styles.note }, note) : null)
      }

      const onKeyDown = (event) => {
        if (isConfirmEnter(event)) ring()
      }

      const onClick = (event) => {
        const target = event.target
        if (!target || typeof target.closest !== 'function') return
        const button = target.closest('button, [role="button"], input[type="submit"], input[type="button"]')
        if (isConfirmButton(button)) ring()
      }

      ctx.effect(() => {
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('keydown', onKeyDown, true)
          disposed = true
          try {
            if (template) template.pause()
          } catch {
            // Nothing to release.
          }
          template = null
        }
      }, 'hector-bell: enter key')

      ctx.effect(() => {
        document.addEventListener('click', onClick, true)
        return () => document.removeEventListener('click', onClick, true)
      }, 'hector-bell: confirm buttons')

      ctx.effect(() => {
        const onFocus = () => {
          void refresh()
        }
        const onVisibility = () => {
          if (document.visibilityState === 'visible') void refresh()
        }
        window.addEventListener('focus', onFocus)
        document.addEventListener('visibilitychange', onVisibility)
        return () => {
          window.removeEventListener('focus', onFocus)
          document.removeEventListener('visibilitychange', onVisibility)
        }
      }, 'hector-bell: settings refresh')

      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'hector-bell: dictionaries')

      // DSH 0.3 renders plugin configuration on the Plugins page, not in
      // Settings: `plugins.bundle.config` is keyed by the bundle package name and
      // shows this component on the bundle's own page. `view: 'summary'` is the
      // one-liner form the row list asks for; only the page renders the form.
      const BundleConfig = (ownerProps = {}) => (ownerProps.view === 'summary' ? null : h(SettingsPanel))
      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key: 'dsh-hector-bell',
        locale: NS,
        inject: () => ({ t }),
      }, BundleConfig))

      loadTemplate()
      void refresh()
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
