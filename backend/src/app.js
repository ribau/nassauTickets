import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { TYPES, formatTicket, isBusinessHours, selectNext, transition } from './domain/queue.js'

const RETENTION_DAYS = 365
const SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  login TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  manager INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS counters (
  id INTEGER PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY,
  number TEXT UNIQUE NOT NULL,
  type TEXT NOT NULL,
  day TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  status TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id),
  counter_id INTEGER REFERENCES counters(id),
  called_at TEXT,
  recalled_at TEXT,
  started_at TEXT,
  finished_at TEXT,
  UNIQUE (day, type, sequence)
);
CREATE INDEX IF NOT EXISTS queue_idx ON tickets (day, status, type, id);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id),
  user_id INTEGER REFERENCES users(id),
  counter_id INTEGER REFERENCES counters(id),
  event TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS queue_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  previous_type TEXT
);
INSERT OR IGNORE INTO queue_state (id) VALUES (1);
`

const ACTIONS = {
  recall: { status: 'CHAMADA_NOVAMENTE', field: 'recalled_at' },
  start: { status: 'EM_ATENDIMENTO', field: 'started_at' },
  finish: { status: 'ATENDIDA', field: 'finished_at' },
  absent: { status: 'NAO_COMPARECEU', field: null },
}

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}

function fail(status, message) {
  const error = new Error(message)
  error.status = status
  throw error
}

function shiftDay(day, amount) {
  const date = new Date(`${day}T12:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + amount)
  return date.toISOString().slice(0, 10)
}

function averageServiceMinutes(tickets) {
  const samples = tickets.filter((ticket) => ticket.status === 'ATENDIDA' && ticket.started_at && ticket.finished_at)
  if (samples.length === 0) return null
  const totalMs = samples.reduce((sum, ticket) => sum + (Date.parse(ticket.finished_at) - Date.parse(ticket.started_at)), 0)
  return Math.round(totalMs / samples.length / 6000) / 10
}

function validText(value, max = 120) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`
}

function verifyPassword(password, stored) {
  const [salt, value] = String(stored || '').split(':')
  if (!salt || !value || !/^[0-9a-f]+$/i.test(value)) return false
  const actual = scryptSync(password, salt, 64)
  const expected = Buffer.from(value, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

async function readBody(req) {
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 20000) fail(413, 'Dados excedem o limite')
  }
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail(400, 'JSON inválido')
    return parsed
  } catch (error) {
    if (error.status) throw error
    fail(400, 'JSON inválido')
  }
}

function json(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(data))
}

function setCookie(res, token) {
  const value = token
    ? `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`
    : 'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'
  res.setHeader('Set-Cookie', value)
}

export function createApp({
  dbPath = process.env.DB_PATH || 'nassautickets.sqlite',
  now = () => new Date(),
  staticDir = null,
} = {}) {
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA foreign_keys = ON')
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL')
  db.exec(SCHEMA)
  const sessions = new Map()
  const get = (sql, ...params) => db.prepare(sql).get(...params)
  const all = (sql, ...params) => db.prepare(sql).all(...params)
  const run = (sql, ...params) => db.prepare(sql).run(...params)

  function instant() {
    const value = now()
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) fail(500, 'Erro interno do servidor')
    return value.toISOString()
  }

  function clockParts() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Fortaleza',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now()).reduce((data, part) => {
      data[part.type] = part.value
      return data
    }, {})
    let hour = Number(String(parts.hour).replace(/\D/g, ''))
    if (hour === 24) hour = 0
    return {
      day: `${parts.year}-${parts.month}-${parts.day}`,
      hour,
      minute: Number(String(parts.minute).replace(/\D/g, '')),
    }
  }

  const today = () => clockParts().day
  const working = () => {
    const { hour, minute } = clockParts()
    return isBusinessHours(hour, minute)
  }
  const afterClose = () => clockParts().hour >= 17

  function tx(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function record(ticketId, userId, counterId, action) {
    run(
      'INSERT INTO events (ticket_id, user_id, counter_id, event, occurred_at) VALUES (?, ?, ?, ?, ?)',
      ticketId,
      userId,
      counterId,
      action,
      instant(),
    )
  }

  function present(id) {
    return get(
      `SELECT t.*, u.name AS attendant, c.name AS counter_name
       FROM tickets t
       LEFT JOIN users u ON u.id = t.user_id
       LEFT JOIN counters c ON c.id = t.counter_id
       WHERE t.id = ?`,
      id,
    )
  }

  function maintenance() {
    const day = today()
    const cutoff = shiftDay(day, -RETENTION_DAYS)
    const discardToday = afterClose() ? 1 : 0
    tx(() => {
      const expired = all('SELECT id FROM tickets WHERE day < ?', cutoff)
      for (const ticket of expired) {
        run('DELETE FROM events WHERE ticket_id = ?', ticket.id)
        run('DELETE FROM tickets WHERE id = ?', ticket.id)
      }
      const stale = all(
        `SELECT id FROM tickets
         WHERE status = 'AGUARDANDO' AND (day < ? OR (day = ? AND ? = 1))`,
        day,
        day,
        discardToday,
      )
      for (const ticket of stale) {
        transition('AGUARDANDO', 'DESCARTADA')
        run(`UPDATE tickets SET status = 'DESCARTADA' WHERE id = ?`, ticket.id)
        record(ticket.id, null, null, 'DESCARTADA')
      }
    })
  }

  function issue(type) {
    if (!TYPES.includes(type)) fail(400, 'Tipo inválido')
    if (!working()) fail(409, 'Emissão disponível das 7h às 17h')
    return tx(() => {
      const day = today()
      const sequence = (get('SELECT MAX(sequence) AS n FROM tickets WHERE day = ? AND type = ?', day, type).n || 0) + 1
      if (sequence > 999) fail(409, 'Limite diário de senhas atingido')
      const number = formatTicket(type, sequence, day)
      const id = run(
        `INSERT INTO tickets (number, type, day, sequence, status, issued_at)
         VALUES (?, ?, ?, ?, 'AGUARDANDO', ?)`,
        number,
        type,
        day,
        sequence,
        instant(),
      ).lastInsertRowid
      record(id, null, null, 'EMITIDA')
      record(id, null, null, 'AGUARDANDO')
      return present(id)
    })
  }

  function callNext(user, counterId) {
    if (!working()) fail(409, 'Chamadas disponíveis das 7h às 17h')
    if (!Number.isInteger(counterId) || counterId < 1) fail(400, 'Guichê inválido')
    return tx(() => {
      const counter = get('SELECT * FROM counters WHERE id = ? AND active = 1', counterId)
      if (!counter) fail(400, 'Guichê inválido')
      const busy = get(
        `SELECT id FROM tickets
         WHERE (user_id = ? OR counter_id = ?)
           AND status IN ('CHAMADA', 'CHAMADA_NOVAMENTE', 'EM_ATENDIMENTO')`,
        user.id,
        counterId,
      )
      if (busy) fail(409, 'Atendente ou guichê já possui atendimento em andamento')
      const day = today()
      const hasCallsToday = get('SELECT 1 FROM tickets WHERE day = ? AND called_at IS NOT NULL LIMIT 1', day)
      const previousType = hasCallsToday ? get('SELECT previous_type FROM queue_state WHERE id = 1').previous_type : null
      const waiting = all(`SELECT * FROM tickets WHERE day = ? AND status = 'AGUARDANDO' ORDER BY id`, day)
      const chosen = selectNext(waiting, previousType)
      if (!chosen) fail(404, 'Não há senhas aguardando')
      const calledAt = instant()
      run(
        `UPDATE tickets SET status = 'CHAMADA', user_id = ?, counter_id = ?, called_at = ? WHERE id = ?`,
        user.id,
        counterId,
        calledAt,
        chosen.id,
      )
      run('UPDATE queue_state SET previous_type = ? WHERE id = 1', chosen.type)
      record(chosen.id, user.id, counterId, 'CHAMADA')
      return present(chosen.id)
    })
  }

  function change(id, user, action) {
    const target = ACTIONS[action]
    if (!target) fail(404, 'Ação inválida')
    if (action === 'recall' && !working()) fail(409, 'Chamadas disponíveis das 7h às 17h')
    return tx(() => {
      const ticket = present(id)
      if (!ticket) fail(404, 'Senha não encontrada')
      if (ticket.user_id !== user.id) fail(403, 'Atendimento pertence a outro atendente')
      try {
        transition(ticket.status, target.status)
      } catch (error) {
        fail(409, error.message)
      }
      if (target.field) {
        run(`UPDATE tickets SET status = ?, ${target.field} = ? WHERE id = ?`, target.status, instant(), id)
      } else {
        run('UPDATE tickets SET status = ? WHERE id = ?', target.status, id)
      }
      record(id, user.id, ticket.counter_id, target.status)
      return present(id)
    })
  }

  function report(from, to) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '') || from > to) {
      fail(400, 'Informe um período válido')
    }
    const tickets = all(
      `SELECT t.*, u.name AS attendant, c.name AS counter_name
       FROM tickets t
       LEFT JOIN users u ON u.id = t.user_id
       LEFT JOIN counters c ON c.id = t.counter_id
       WHERE t.day BETWEEN ? AND ?
       ORDER BY t.id DESC`,
      from,
      to,
    )
    const audit = all(
      `SELECT e.id, e.event, e.occurred_at, t.number, u.name AS attendant, c.name AS counter_name
       FROM events e
       JOIN tickets t ON t.id = e.ticket_id
       LEFT JOIN users u ON u.id = e.user_id
       LEFT JOIN counters c ON c.id = e.counter_id
       WHERE t.day BETWEEN ? AND ?
       ORDER BY e.id`,
      from,
      to,
    )
    const count = (rows, status) => rows.filter((ticket) => ticket.status === status).length
    const byType = {}
    for (const type of TYPES) {
      const rows = tickets.filter((ticket) => ticket.type === type)
      byType[type] = {
        issued: rows.length,
        served: count(rows, 'ATENDIDA'),
        noShow: count(rows, 'NAO_COMPARECEU'),
        discarded: count(rows, 'DESCARTADA'),
        averageMinutes: averageServiceMinutes(rows),
      }
    }
    const noShow = count(tickets, 'NAO_COMPARECEU')
    const discarded = count(tickets, 'DESCARTADA')
    const unservedPercent = tickets.length ? Math.round((noShow + discarded) * 1000 / tickets.length) / 10 : null
    return {
      from,
      to,
      summary: {
        issued: tickets.length,
        served: count(tickets, 'ATENDIDA'),
        noShow,
        discarded,
        unservedPercent,
        averageMinutes: averageServiceMinutes(tickets),
        byType,
      },
      tickets,
      audit,
    }
  }

  function authenticate(req) {
    const token = (req.headers.cookie || '')
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('session='))
      ?.slice(8)
    const session = token ? sessions.get(token) : undefined
    if (!session || session.expires < Date.now()) {
      if (token) sessions.delete(token)
      return null
    }
    return { token, id: session.id, name: session.name, manager: session.manager }
  }

  function serveStatic(req, res, pathname) {
    if (!staticDir || (req.method !== 'GET' && req.method !== 'HEAD')) return false
    let relative = pathname
    try {
      relative = decodeURIComponent(pathname)
    } catch {
      return false
    }
    if (relative.includes('\0')) return false
    if (relative === '/') relative = '/index.html'
    const root = path.resolve(staticDir)
    const filePath = path.resolve(root, `.${relative}`)
    if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) return false
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return false
    const type = CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
    res.writeHead(200, { 'Content-Type': type })
    res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(filePath))
    return true
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      const pathname = url.pathname
      const method = req.method
      if (!pathname.startsWith('/api/')) {
        if (serveStatic(req, res, pathname)) return
        return json(res, 404, { error: 'Não encontrado' })
      }

      maintenance()
      if (method === 'GET' && pathname === '/api/status') {
        return json(res, 200, {
          open: working(),
          setupRequired: !get('SELECT id FROM users LIMIT 1'),
          date: today(),
        })
      }
      if (method === 'POST' && pathname === '/api/setup') {
        const body = await readBody(req)
        if (!validText(body.name) || !validText(body.login, 80) || typeof body.password !== 'string' || body.password.length < 8) {
          fail(400, 'Informe nome, login e senha com ao menos 8 caracteres')
        }
        tx(() => {
          if (get('SELECT id FROM users LIMIT 1')) fail(403, 'Configuração já realizada')
          run(
            'INSERT INTO users (name, login, password, manager) VALUES (?, ?, ?, 1)',
            body.name.trim(),
            body.login.trim(),
            hashPassword(body.password),
          )
          for (let number = 1; number <= 3; number += 1) run('INSERT INTO counters (name) VALUES (?)', `Guichê ${number}`)
        })
        return json(res, 201, { message: 'Gestor criado' })
      }
      if (method === 'POST' && pathname === '/api/login') {
        const body = await readBody(req)
        const login = typeof body.login === 'string' ? body.login.trim() : ''
        const user = get('SELECT * FROM users WHERE login = ?', login)
        if (!user || typeof body.password !== 'string' || !verifyPassword(body.password, user.password)) {
          fail(401, 'Login ou senha inválidos')
        }
        const profile = {
          id: user.id,
          name: user.name,
          manager: Boolean(user.manager),
        }
        const token = randomBytes(32).toString('hex')
        sessions.set(token, { ...profile, expires: Date.now() + 8 * 60 * 60 * 1000 })
        setCookie(res, token)
        return json(res, 200, profile)
      }
      if (method === 'POST' && pathname === '/api/tickets') {
        const body = await readBody(req)
        return json(res, 201, issue(body.type))
      }
      if (method === 'GET' && pathname === '/api/panel') {
        return json(res, 200, all(
          `SELECT t.number, t.type, t.sequence, t.called_at, t.recalled_at, c.name AS counter_name
           FROM tickets t
           JOIN counters c ON c.id = t.counter_id
           WHERE t.called_at IS NOT NULL AND t.day = ?
           ORDER BY COALESCE(t.recalled_at, t.called_at) DESC, t.id DESC
           LIMIT 5`,
          today(),
        ))
      }

      const user = authenticate(req)
      if (!user) fail(401, 'Faça login para continuar')
      if (method === 'POST' && pathname === '/api/logout') {
        sessions.delete(user.token)
        setCookie(res, '')
        return json(res, 200, { ok: true })
      }
      if (method === 'GET' && pathname === '/api/me') {
        return json(res, 200, { id: user.id, name: user.name, manager: user.manager })
      }
      if (method === 'GET' && pathname === '/api/counters') {
        return json(res, 200, all('SELECT id, name FROM counters WHERE active = 1 ORDER BY id'))
      }
      if (method === 'GET' && pathname === '/api/current') {
        const current = get(
          `SELECT id FROM tickets
           WHERE user_id = ? AND status IN ('CHAMADA', 'CHAMADA_NOVAMENTE', 'EM_ATENDIMENTO')
           ORDER BY id DESC LIMIT 1`,
          user.id,
        )
        return json(res, 200, current ? present(current.id) : null)
      }
      if (method === 'POST' && pathname === '/api/call') {
        const body = await readBody(req)
        return json(res, 200, callNext(user, Number(body.counterId)))
      }
      const actionMatch = pathname.match(/^\/api\/tickets\/(\d+)\/(recall|start|finish|absent)$/)
      if (method === 'POST' && actionMatch) {
        return json(res, 200, change(Number(actionMatch[1]), user, actionMatch[2]))
      }
      if (!user.manager) fail(403, 'Acesso exclusivo do gestor')
      if (method === 'POST' && pathname === '/api/users') {
        const body = await readBody(req)
        if (!validText(body.name) || !validText(body.login, 80) || typeof body.password !== 'string' || body.password.length < 8) {
          fail(400, 'Dados inválidos')
        }
        try {
          run(
            'INSERT INTO users (name, login, password, manager) VALUES (?, ?, ?, 0)',
            body.name.trim(),
            body.login.trim(),
            hashPassword(body.password),
          )
        } catch (error) {
          if (/UNIQUE/i.test(error.message || '')) fail(409, 'Login já cadastrado')
          throw error
        }
        return json(res, 201, { ok: true })
      }
      if (method === 'POST' && pathname === '/api/counters') {
        const body = await readBody(req)
        if (!validText(body.name, 30)) fail(400, 'Informe o nome do guichê')
        try {
          run('INSERT INTO counters (name) VALUES (?)', body.name.trim())
        } catch (error) {
          if (/UNIQUE/i.test(error.message || '')) fail(409, 'Guichê já cadastrado')
          throw error
        }
        return json(res, 201, { ok: true })
      }
      if (method === 'GET' && pathname === '/api/reports') {
        return json(res, 200, report(url.searchParams.get('from'), url.searchParams.get('to')))
      }
      return json(res, 404, { error: 'Não encontrado' })
    } catch (error) {
      if (!error.status && /UNIQUE/i.test(error.message || '')) {
        return json(res, 409, { error: 'Não foi possível reservar o registro. Tente novamente.' })
      }
      if (!error.status) console.error(error)
      return json(res, error.status || 500, { error: error.status ? error.message : 'Erro interno do servidor' })
    }
  })

  return { server, db }
}
