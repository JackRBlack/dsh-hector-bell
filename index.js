/**
 * DSH plugin: Hector bell (叮叮叔模拟器).
 *
 * The browser half rings a bell on the moments chosen in its settings page:
 * the user sends a message, confirms or submits something, a choice starts
 * waiting for the user, a reply finishes, or a run fails or is stopped. It also
 * renders that settings page, which picks the bell audio.
 *
 * This host half serves the audio, the display settings, and the settings page's
 * writes. Since DSH 0.3 the Web server admits each route itself (default policy
 * `required`): the plugin passes no auth rule and never calls
 * `connection.admit()` itself.
 *
 * Routes (all under /hector-bell, authenticated by the Web server):
 *   GET  /version      build marker, used to prove the routes are live
 *   GET  /state        read-only settings: { enabled, volume, sound, triggers, sounds }
 *   POST /config       save { enabled?, volume?, sound?, triggers? }
 *   POST /upload       store an audio file as data: { name, data }
 *   GET  /sound/<name> the audio bytes from ./sounds
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'hector-bell'
export const inject = []

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SOUNDS_DIR = path.join(HERE, 'sounds')
const PREFIX = '/hector-bell'
const DEFAULT_SOUND = 'hector-bell.wav'
const SOUND_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(wav|mp3|ogg|m4a)$/
const UPLOAD_EXTENSIONS = new Set(['.wav', '.mp3', '.ogg', '.m4a'])
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
const CONFIG_BYTES = 64 * 1024
const CONTENT_TYPES = {
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
}
const VERSION = '0.4.0'
const DEFAULT_TRIGGERS = Object.freeze({
  send: true,
  confirm: true,
  needsChoice: true,
  replyDone: true,
  abnormalEnd: false,
})
const TRIGGER_KEYS = Object.keys(DEFAULT_TRIGGERS)
const DEFAULT_CONFIG = { enabled: true, volume: 0.85, sound: DEFAULT_SOUND, triggers: DEFAULT_TRIGGERS }

/** Copy only the known booleans; a missing or malformed switch keeps its fallback. */
function normalizeTriggers(raw, fallback = DEFAULT_TRIGGERS) {
  const value = raw && typeof raw === 'object' ? raw : {}
  const triggers = {}
  for (const key of TRIGGER_KEYS) {
    triggers[key] = typeof value[key] === 'boolean' ? value[key] : fallback[key]
  }
  return triggers
}

/** Keep the configured sound inside ./sounds and inside a supported media type. */
function normalizeConfig(raw) {
  const config = raw && typeof raw === 'object' ? raw : {}
  const volume = Number(config.volume)
  return {
    enabled: config.enabled !== false,
    volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : DEFAULT_CONFIG.volume,
    sound: typeof config.sound === 'string' && SOUND_NAME.test(config.sound) ? config.sound : DEFAULT_CONFIG.sound,
    triggers: normalizeTriggers(config.triggers),
  }
}

/** The user's own choices live outside the package so reinstalling keeps them. */
function configDir() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'hector-bell')
}

async function readStoredConfig() {
  try {
    const raw = await fsp.readFile(path.join(configDir(), 'config.json'), 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

async function writeStoredConfig(value) {
  const dir = configDir()
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 })
  const target = path.join(dir, 'config.json')
  const tmp = `${target}.${process.pid}.tmp`
  await fsp.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  await fsp.rename(tmp, target)
}

async function listSounds() {
  try {
    const entries = await fsp.readdir(SOUNDS_DIR, { withFileTypes: true })
    return entries
      .filter((entry) => entry.isFile() && SOUND_NAME.test(entry.name))
      .map((entry) => entry.name)
      .sort()
  } catch {
    return []
  }
}

/** A safe name for an uploaded file: no separators, a supported extension, bounded stem. */
function uploadName(raw) {
  const base = path.basename(String(raw || '')).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '')
  const extension = path.extname(base).toLowerCase()
  if (!UPLOAD_EXTENSIONS.has(extension)) return null
  const stem = base.slice(0, -extension.length).replace(/[.-]+$/, '').slice(0, 60) || 'custom'
  return `${stem}${extension}`
}

/** Never overwrite an existing bell: keep `name-1.wav`, `name-2.wav`, ... */
async function freeName(name) {
  const extension = path.extname(name)
  const stem = name.slice(0, -extension.length)
  let candidate = name
  for (let index = 1; index < 1000; index += 1) {
    try {
      await fsp.access(path.join(SOUNDS_DIR, candidate))
      candidate = `${stem}-${index}${extension}`
    } catch {
      return candidate
    }
  }
  throw new Error('too many files with that name')
}

export async function apply(ctx, rawConfig) {
  const stored = await readStoredConfig()
  let config = normalizeConfig({ ...(rawConfig && typeof rawConfig === 'object' ? rawConfig : {}), ...(stored || {}) })
  const logger = ctx.logger ?? console

  async function state() {
    return { ...config, triggers: { ...config.triggers }, sounds: await listSounds() }
  }

  ctx.inject(['webServer'], (webCtx) => {
    const server = webCtx.webServer
    if (!server || typeof server.register !== 'function') {
      logger.warn?.('[hector-bell] this composition has no web server; the bell cannot reach a page')
      return
    }

    const sendJson = (res, status, body) => {
      res.statusCode = status
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify(body))
    }

    const reject = (res, status, code, message) => sendJson(res, status, { ok: false, error: { code, message } })

    const readJson = async (req, limit) => {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > limit) throw new Error('request body is too large')
        chunks.push(chunk)
      }
      if (!chunks.length) return {}
      try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        throw new Error('request body is not valid JSON')
      }
    }

    const saveConfig = async (patch) => {
      const incoming = patch && typeof patch === 'object' ? patch : {}
      // A triggers patch is partial: a checkbox only sends its own switch, so
      // keep every other switch from the current settings.
      const next = normalizeConfig({
        ...config,
        ...incoming,
        triggers: normalizeTriggers(incoming.triggers, config.triggers),
      })
      const sounds = await listSounds()
      if (!sounds.includes(next.sound) && next.sound !== DEFAULT_SOUND) {
        throw Object.assign(new Error('unknown sound'), { code: 'UNKNOWN_SOUND' })
      }
      config = next
      await writeStoredConfig(next)
      return state()
    }

    const saveUpload = async (body) => {
      const name = uploadName(body?.name)
      if (!name) throw Object.assign(new Error('only .wav, .mp3, .ogg and .m4a are accepted'), { code: 'BAD_FILE' })
      const data = typeof body?.data === 'string' ? body.data : ''
      if (!data) throw Object.assign(new Error('missing audio data'), { code: 'NO_DATA' })
      const bytes = Buffer.from(data, 'base64')
      if (!bytes.length) throw Object.assign(new Error('audio data is empty'), { code: 'EMPTY' })
      if (bytes.length > MAX_UPLOAD_BYTES) {
        throw Object.assign(new Error('audio file is larger than 5 MiB'), { code: 'TOO_LARGE' })
      }
      await fsp.mkdir(SOUNDS_DIR, { recursive: true })
      const target = await freeName(name)
      await fsp.writeFile(path.join(SOUNDS_DIR, target), bytes, { mode: 0o600 })
      return { name: target, sounds: await listSounds() }
    }

    const serveSound = async (req, res, fileName) => {
      if (!SOUND_NAME.test(fileName)) {
        reject(res, 404, 'NOT_FOUND', 'unknown sound')
        return
      }
      const file = path.join(SOUNDS_DIR, fileName)
      let stat
      try {
        stat = await fsp.stat(file)
      } catch {
        reject(res, 404, 'NOT_FOUND', 'unknown sound')
        return
      }
      if (!stat.isFile()) {
        reject(res, 404, 'NOT_FOUND', 'unknown sound')
        return
      }
      res.statusCode = 200
      res.setHeader('content-type', CONTENT_TYPES[path.extname(fileName).toLowerCase()] ?? 'application/octet-stream')
      res.setHeader('content-length', String(stat.size))
      res.setHeader('cache-control', 'no-cache')
      res.setHeader('x-content-type-options', 'nosniff')
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      const stream = fs.createReadStream(file)
      stream.on('error', (error) => {
        logger.warn?.(`[hector-bell] sound read failed: ${error.message}`)
        res.destroy()
      })
      stream.pipe(res)
    }

    // DSH 0.3: the Web server admits the request itself before it calls this
    // handler and passes the live Peer as the trailing argument, so the route
    // only needs the default `required` auth policy.
    const handler = async (req, res, peer) => {
      let pathname
      try {
        pathname = new URL(req.url || '/', 'http://localhost').pathname
      } catch {
        reject(res, 400, 'BAD_REQUEST', 'malformed request target')
        return
      }

      if (pathname === `${PREFIX}/version`) {
        sendJson(res, 200, { ok: true, value: { version: VERSION } })
        return
      }

      if (pathname === `${PREFIX}/state`) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.setHeader('allow', 'GET, HEAD')
          reject(res, 405, 'METHOD', 'GET or HEAD only')
          return
        }
        sendJson(res, 200, { ok: true, value: await state() })
        return
      }

      if (pathname === `${PREFIX}/config` || pathname === `${PREFIX}/upload`) {
        if (req.method !== 'POST') {
          res.setHeader('allow', 'POST')
          reject(res, 405, 'METHOD', 'POST only')
          return
        }
        try {
          if (pathname === `${PREFIX}/config`) {
            const body = await readJson(req, CONFIG_BYTES)
            if (body && body.sound !== undefined) {
              const sounds = await listSounds()
              if (!sounds.includes(body.sound)) {
                reject(res, 400, 'UNKNOWN_SOUND', 'unknown sound')
                return
              }
            }
            sendJson(res, 200, { ok: true, value: await saveConfig(body) })
            return
          }
          const body = await readJson(req, 8 * 1024 * 1024)
          sendJson(res, 200, { ok: true, value: await saveUpload(body) })
          return
        } catch (error) {
          reject(res, 400, String(error.code ?? 'FAILED'), String(error.message ?? error))
          return
        }
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('allow', 'GET, HEAD')
        reject(res, 405, 'METHOD', 'GET or HEAD only')
        return
      }

      if (pathname.startsWith(`${PREFIX}/sound/`)) {
        const encoded = pathname.slice(`${PREFIX}/sound/`.length)
        let fileName
        try {
          fileName = decodeURIComponent(encoded)
        } catch {
          reject(res, 400, 'BAD_REQUEST', 'malformed sound name')
          return
        }
        await serveSound(req, res, fileName)
        return
      }
      reject(res, 404, 'NOT_FOUND', 'unknown endpoint')
    }

    webCtx.effect(
      () => server.register({ kind: 'prefix', path: PREFIX, handler }),
      'hector-bell: routes',
    )
  })
}
