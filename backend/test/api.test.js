import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { createApp } from '../src/app.js'

function createClient(port) {
  let cookie = ''
  return async function request(pathname, { method = 'GET', body, rawBody } = {}) {
    const headers = {}
    if (cookie) headers.cookie = cookie
    if (body !== undefined || rawBody !== undefined) headers['content-type'] = 'application/json'
    const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
      method,
      headers,
      body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
    })
    const session = response.headers.getSetCookie?.().find((item) => item.startsWith('session='))
    if (session) {
      const value = session.split(';')[0]
      cookie = value.endsWith('=') ? '' : value
    }
    const text = await response.text()
    return { status: response.status, data: text ? JSON.parse(text) : null }
  }
}

async function withApp(fn) {
  let current = new Date('2026-11-30T15:00:00.000Z')
  const app = createApp({ dbPath: ':memory:', now: () => current })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const request = createClient(app.server.address().port)
  try {
    const port = app.server.address().port
    await fn({
      request,
      client: () => createClient(port),
      app,
      at(iso) { current = new Date(iso) },
    })
  } finally {
    await new Promise((resolve) => app.server.close(resolve))
    app.db.close()
  }
}

async function setupManager(request, login = 'gestor') {
  const created = await request('/api/setup', {
    method: 'POST',
    body: { name: 'Gestor do laboratório', login, password: 'senha-gestor' },
  })
  assert.equal(created.status, 201, JSON.stringify(created.data))
  const session = await request('/api/login', {
    method: 'POST',
    body: { login, password: 'senha-gestor' },
  })
  assert.equal(session.status, 200, JSON.stringify(session.data))
  assert.equal(session.data.manager, true)
  assert.equal(Object.hasOwn(session.data, 'password'), false)
  return session.data
}

describe('API integrada', { concurrency: 1 }, () => {
  test('configura o gestor, protege a senha e rejeita segundo cadastro inicial', async () => {
    await withApp(async ({ request, app }) => {
      const weak = await request('/api/setup', {
        method: 'POST',
        body: { name: 'Gestor', login: 'gestor', password: 'curta' },
      })
      assert.equal(weak.status, 400)
      await setupManager(request)
      const stored = app.db.prepare('SELECT password FROM users WHERE login = ?').get('gestor')
      assert.equal(stored.password.includes('senha-gestor'), false)
      assert.match(stored.password, /^[0-9a-f]+:[0-9a-f]+$/i)
      const again = await request('/api/setup', {
        method: 'POST',
        body: { name: 'Outro', login: 'outro', password: 'senha-outra' },
      })
      assert.equal(again.status, 403)
      const invalid = await request('/api/login', {
        method: 'POST',
        body: { login: 'gestor', password: 'senha-errada' },
      })
      assert.equal(invalid.status, 401)
    })
  })

  test('separa permissões de atendente e gestor e publica auditoria no relatório', async () => {
    await withApp(async ({ request, at, client }) => {
      await setupManager(request)
      const created = await request('/api/users', {
        method: 'POST',
        body: { name: 'Ana Atendente', login: 'ana', password: 'senha-balcao' },
      })
      assert.equal(created.status, 201)
      const duplicate = await request('/api/users', {
        method: 'POST',
        body: { name: 'Ana', login: 'ana', password: 'senha-balcao' },
      })
      assert.equal(duplicate.status, 409)
      await request('/api/logout', { method: 'POST' })

      const attendant = client()
      const denied = await attendant('/api/login', {
        method: 'POST',
        body: { login: 'ana', password: 'senha-balcao' },
      })
      assert.equal(denied.status, 200)
      assert.equal(denied.data.manager, false)
      const reportDenied = await attendant('/api/reports?from=2026-11-30&to=2026-11-30')
      assert.equal(reportDenied.status, 403)
      const issued = await attendant('/api/tickets', { method: 'POST', body: { type: 'SP' } })
      assert.equal(issued.status, 201)
      assert.equal(issued.data.number, '261130-SP001')
      const counters = await attendant('/api/counters')
      const called = await attendant('/api/call', { method: 'POST', body: { counterId: counters.data[0].id } })
      assert.equal(called.status, 200)
      at('2026-11-30T15:10:00.000Z')
      const started = await attendant(`/api/tickets/${called.data.id}/start`, { method: 'POST' })
      assert.equal(started.status, 200)
      at('2026-11-30T15:20:00.000Z')
      const finished = await attendant(`/api/tickets/${called.data.id}/finish`, { method: 'POST' })
      assert.equal(finished.status, 200)
      assert.equal(finished.data.status, 'ATENDIDA')

      await attendant('/api/logout', { method: 'POST' })
      await request('/api/login', { method: 'POST', body: { login: 'gestor', password: 'senha-gestor' } })
      const report = await request('/api/reports?from=2026-11-30&to=2026-11-30')
      assert.equal(report.status, 200)
      assert.equal(report.data.summary.issued, 1)
      assert.equal(report.data.summary.served, 1)
      assert.equal(report.data.summary.averageMinutes, 10)
      assert.equal(report.data.summary.byType.SP.served, 1)
      assert.equal(report.data.summary.byType.SP.averageMinutes, 10)
      assert.equal(report.data.summary.byType.SG.averageMinutes, null)
      assert.equal(report.data.summary.unservedPercent, 0)
      assert.deepEqual(report.data.audit.map((event) => event.event), [
        'EMITIDA', 'AGUARDANDO', 'CHAMADA', 'EM_ATENDIMENTO', 'ATENDIDA',
      ])
      const missing = await request('/api/events', { method: 'POST', body: { event: 'ALTERADO' } })
      assert.equal(missing.status, 404)
      const unchanged = await request('/api/reports?from=2026-11-30&to=2026-11-30')
      assert.equal(unchanged.data.audit.length, 5)
    })
  })

  test('reinicia a alternância no novo expediente e contabiliza a ausência no relatório', async () => {
    await withApp(async ({ request, at }) => {
      await setupManager(request)
      const issue = (type) => request('/api/tickets', { method: 'POST', body: { type } })
      const call = () => request('/api/call', { method: 'POST', body: { counterId: 1 } })
      const change = (ticket, action) => request(`/api/tickets/${ticket.id}/${action}`, { method: 'POST' })
      await issue('SP')
      const yesterday = await call()
      assert.equal(yesterday.data.type, 'SP')
      await change(yesterday.data, 'start')
      await change(yesterday.data, 'finish')

      at('2026-12-01T10:00:00.000Z')
      await issue('SG')
      await issue('SP')
      const first = await call()
      assert.equal(first.data.number, '261201-SP001')
      await change(first.data, 'start')
      at('2026-12-01T10:12:00.000Z')
      await change(first.data, 'finish')
      const second = await call()
      assert.equal(second.data.type, 'SG')
      await change(second.data, 'recall')
      await change(second.data, 'absent')

      const { data: report } = await request('/api/reports?from=2026-12-01&to=2026-12-01')
      assert.equal(report.summary.averageMinutes, 12)
      assert.equal(report.summary.byType.SP.averageMinutes, 12)
      assert.equal(report.summary.byType.SG.averageMinutes, null)
      assert.equal(report.summary.unservedPercent, 50)
      const calls = report.audit.filter((event) => event.number === second.data.number && event.counter_name)
      assert.deepEqual(calls.map((event) => event.event), ['CHAMADA', 'CHAMADA_NOVAMENTE', 'NAO_COMPARECEU'])
    })
  })

  test('alterna a fila, impede reserva dupla e limita o painel às chamadas feitas', async () => {
    await withApp(async ({ request, at, client }) => {
      await setupManager(request)
      await request('/api/users', {
        method: 'POST',
        body: { name: 'Bruno', login: 'bruno', password: 'senha-balcao' },
      })
      const bruno = client()
      await bruno('/api/login', { method: 'POST', body: { login: 'bruno', password: 'senha-balcao' } })
      const firstCounters = await request('/api/counters')
      const secondCounters = await bruno('/api/counters')
      for (const type of ['SP', 'SE', 'SG', 'SP']) {
        const issued = await request('/api/tickets', { method: 'POST', body: { type } })
        assert.equal(issued.status, 201)
      }
      const hidden = await request('/api/panel')
      assert.deepEqual(hidden.data, [])

      const expected = ['261130-SP001', '261130-SE001', '261130-SP002', '261130-SG001']
      for (const [index, number] of expected.entries()) {
        at(`2026-11-30T15:${String(index).padStart(2, '0')}:00.000Z`)
        const called = await request('/api/call', { method: 'POST', body: { counterId: firstCounters.data[0].id } })
        assert.equal(called.status, 200, JSON.stringify(called.data))
        assert.equal(called.data.number, number)
        const blocked = await request('/api/call', { method: 'POST', body: { counterId: firstCounters.data[1].id } })
        assert.equal(blocked.status, 409)
        const finished = await request(`/api/tickets/${called.data.id}/finish`, { method: 'POST' })
        assert.equal(finished.status, 409)
        await request(`/api/tickets/${called.data.id}/start`, { method: 'POST' })
        await request(`/api/tickets/${called.data.id}/finish`, { method: 'POST' })
      }
      const panel = await request('/api/panel')
      assert.deepEqual(panel.data.map((item) => item.number), [...expected].reverse())

      for (let count = 0; count < 2; count += 1) {
        const issued = await request('/api/tickets', { method: 'POST', body: { type: 'SG' } })
        assert.equal(issued.status, 201)
      }
      at('2026-11-30T15:10:00.000Z')
      const [one, two] = await Promise.all([
        request('/api/call', { method: 'POST', body: { counterId: firstCounters.data[0].id } }),
        bruno('/api/call', { method: 'POST', body: { counterId: secondCounters.data[1].id } }),
      ])
      assert.equal(one.status, 200)
      assert.equal(two.status, 200)
      assert.notEqual(one.data.number, two.data.number)
      const limited = await request('/api/panel')
      assert.equal(limited.data.length, 5)
      assert.equal(limited.data.some((item) => item.number === '261130-SP001'), false)
      const sameCounter = await request('/api/call', { method: 'POST', body: { counterId: secondCounters.data[1].id } })
      assert.equal(sameCounter.status, 409)
      const absentTooSoon = await request(`/api/tickets/${one.data.id}/absent`, { method: 'POST' })
      assert.equal(absentTooSoon.status, 409)
      const recalled = await request(`/api/tickets/${one.data.id}/recall`, { method: 'POST' })
      assert.equal(recalled.status, 200)
      const absent = await request(`/api/tickets/${one.data.id}/absent`, { method: 'POST' })
      assert.equal(absent.status, 200)
      assert.equal(absent.data.status, 'NAO_COMPARECEU')
      const foreign = await request(`/api/tickets/${two.data.id}/start`, { method: 'POST' })
      assert.equal(foreign.status, 403)
    })
  })

  test('descarta senhas aguardando após as 17h e permite concluir atendimento já chamado', async () => {
    await withApp(async ({ request, at }) => {
      await setupManager(request)
      const waiting = await request('/api/tickets', { method: 'POST', body: { type: 'SE' } })
      const active = await request('/api/tickets', { method: 'POST', body: { type: 'SP' } })
      const counters = await request('/api/counters')
      const called = await request('/api/call', { method: 'POST', body: { counterId: counters.data[0].id } })
      assert.equal(called.data.id, active.data.id)

      at('2026-11-30T09:00:00.000Z')
      const morning = await request('/api/status')
      assert.equal(morning.data.open, false)
      assert.equal(morning.data.date, '2026-11-30')
      const stillWaiting = await request('/api/reports?from=2026-11-30&to=2026-11-30')
      assert.equal(stillWaiting.data.tickets.find((ticket) => ticket.id === waiting.data.id).status, 'AGUARDANDO')

      at('2026-11-30T15:00:00.000Z')
      at('2026-11-30T20:30:00.000Z')
      const closed = await request('/api/status')
      assert.equal(closed.data.open, false)
      const lateIssue = await request('/api/tickets', { method: 'POST', body: { type: 'SG' } })
      assert.equal(lateIssue.status, 409)
      const lateRecall = await request(`/api/tickets/${called.data.id}/recall`, { method: 'POST' })
      assert.equal(lateRecall.status, 409)
      const started = await request(`/api/tickets/${called.data.id}/start`, { method: 'POST' })
      assert.equal(started.status, 200)
      const finished = await request(`/api/tickets/${called.data.id}/finish`, { method: 'POST' })
      assert.equal(finished.status, 200)
      const report = await request('/api/reports?from=2026-11-30&to=2026-11-30')
      assert.equal(report.data.tickets.find((ticket) => ticket.id === waiting.data.id).status, 'DESCARTADA')
      assert.equal(report.data.summary.discarded, 1)
      assert.equal(report.data.summary.served, 1)
      assert.equal(report.data.summary.unservedPercent, 50)
      const panel = await request('/api/panel')
      assert.equal(panel.data.length, 1)
      assert.equal(panel.data[0].number, active.data.number)
    })
  })

  test('remove senhas e auditoria com mais de 365 dias e recusa payload inválido', async () => {
    await withApp(async ({ request, at }) => {
      at('2025-11-30T15:00:00.000Z')
      await setupManager(request)
      const issued = await request('/api/tickets', { method: 'POST', body: { type: 'SG' } })
      assert.equal(issued.data.number, '251130-SG001')
      at('2026-11-30T15:00:00.000Z')
      const kept = await request('/api/reports?from=2025-11-30&to=2025-11-30')
      assert.equal(kept.data.summary.issued, 1)
      at('2026-12-01T15:00:00.000Z')
      const removed = await request('/api/reports?from=2025-11-30&to=2025-11-30')
      assert.equal(removed.data.summary.issued, 0)
      assert.equal(removed.data.summary.unservedPercent, null)
      assert.equal(removed.data.audit.length, 0)
      const invalidJson = await request('/api/tickets', { method: 'POST', rawBody: '{' })
      assert.equal(invalidJson.status, 400)
      const invalidType = await request('/api/tickets', { method: 'POST', body: { type: 'XX' } })
      assert.equal(invalidType.status, 400)
      const invalidPeriod = await request('/api/reports?from=2026-12-02&to=2026-12-01')
      assert.equal(invalidPeriod.status, 400)
      await request('/api/logout', { method: 'POST' })
      const anonymous = await request('/api/call', { method: 'POST', body: { counterId: 1 } })
      assert.equal(anonymous.status, 401)
    })
  })
})
