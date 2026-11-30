import { useEffect, useState } from 'react'
import { TICKET_TYPES, statusLabel } from '../constants.js'
import { formatDateTime, formatDay, monthRange } from '../format.js'
import { api, post } from '../services/api.js'

function valuesFrom(event) {
  event.preventDefault()
  return { values: Object.fromEntries(new FormData(event.currentTarget)), form: event.currentTarget }
}

function csvCell(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`
}

function downloadCsv(report) {
  const ticketHeader = ['Senha', 'Tipo', 'Emissão', 'Estado', 'Atendente', 'Guichê', 'Primeira chamada', 'Segunda chamada', 'Início', 'Fim']
  const ticketRows = report.tickets.map((ticket) => [
    ticket.number,
    ticket.type,
    formatDateTime(ticket.issued_at),
    statusLabel(ticket.status),
    ticket.attendant,
    ticket.counter_name,
    formatDateTime(ticket.called_at),
    formatDateTime(ticket.recalled_at),
    formatDateTime(ticket.started_at),
    formatDateTime(ticket.finished_at),
  ])
  const auditHeader = ['Senha', 'Evento', 'Atendente', 'Guichê', 'Quando']
  const auditRows = report.audit.map((event) => [
    event.number,
    event.event,
    event.attendant,
    event.counter_name,
    formatDateTime(event.occurred_at),
  ])
  const lines = [
    ticketHeader,
    ...ticketRows,
    [],
    ['Auditoria'],
    auditHeader,
    ...auditRows,
  ]
  const blob = new Blob([`\ufeff${lines.map((row) => row.map(csvCell).join(';')).join('\n')}`], { type: 'text/csv;charset=utf-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `nassautickets-${report.from}-a-${report.to}.csv`
  link.click()
  URL.revokeObjectURL(link.href)
}

function Management({ status, offline, run, onMessage }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [report, setReport] = useState(null)

  useEffect(() => {
    if (!status?.date) return
    setFrom((value) => value || status.date)
    setTo((value) => value || status.date)
  }, [status])

  const summary = report?.summary

  return (
    <section className="page-intro">
      <span className="eyebrow">Gestor</span>
      <h1>Gestão e relatórios</h1>
      <p>Os relatórios e a auditoria são exclusivos do gestor. O atendente não altera eventos já registrados.</p>
      <div className="split">
        <form className="queue-card form-card" onSubmit={(event) => {
          const { values, form } = valuesFrom(event)
          run(async () => {
            await post('/users', values)
            form.reset()
            onMessage('Atendente cadastrado.')
          })
        }}>
          <h2>Novo atendente</h2>
          <label>Nome<input name="name" required maxLength="120" autoComplete="off" /></label>
          <label>Login<input name="login" required maxLength="80" autoComplete="off" /></label>
          <label>Senha<input name="password" type="password" required minLength="8" autoComplete="new-password" /></label>
          <button className="primary-button" type="submit" disabled={offline}>Cadastrar</button>
        </form>
        <form className="queue-card form-card" onSubmit={(event) => {
          const { values, form } = valuesFrom(event)
          run(async () => {
            await post('/counters', values)
            form.reset()
            onMessage('Guichê cadastrado.')
          })
        }}>
          <h2>Novo guichê</h2>
          <label>Nome<input name="name" required maxLength="30" autoComplete="off" /></label>
          <button className="primary-button" type="submit" disabled={offline}>Cadastrar</button>
        </form>
      </div>

      <form className="queue-card form-card report-form" onSubmit={(event) => {
        event.preventDefault()
        run(async () => setReport(await api(`/reports?from=${from}&to=${to}`)))
      }}>
        <h2>Consulta</h2>
        <p>Use o mesmo dia para o relatório diário ou o intervalo do mês para o mensal.</p>
        <div className="split">
          <label>De<input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setReport(null) }} required /></label>
          <label>Até<input type="date" value={to} onChange={(event) => { setTo(event.target.value); setReport(null) }} required /></label>
        </div>
        <div className="actions">
          <button className="primary-button" type="submit" disabled={offline || !from || !to}>Consultar</button>
          <button className="secondary-button" type="button" disabled={!status?.date} onClick={() => { setFrom(status.date); setTo(status.date); setReport(null) }}>Hoje</button>
          <button className="secondary-button" type="button" disabled={!status?.date} onClick={() => {
            const range = monthRange(status.date)
            setFrom(range.from)
            setTo(range.to)
            setReport(null)
          }}>Mês atual</button>
        </div>
      </form>

      {summary && (
        <section className="queue-card">
          <h2>Resultado de {formatDay(report.from)} a {formatDay(report.to)}</h2>
          <ul className="metrics">
            <li><strong>{summary.issued}</strong><span>Emitidas</span></li>
            <li><strong>{summary.served}</strong><span>Atendidas</span></li>
            <li><strong>{summary.noShow}</strong><span>Não compareceu</span></li>
            <li><strong>{summary.discarded}</strong><span>Descartadas</span></li>
            <li><strong>{summary.averageMinutes == null ? '—' : `${summary.averageMinutes.toLocaleString('pt-BR')} min`}</strong><span>Tempo médio</span></li>
          </ul>
          <p>{TICKET_TYPES.map(({ code }) => `${code}: ${summary.byType[code].issued} emitidas / ${summary.byType[code].served} atendidas`).join(' · ')}</p>
          <button className="secondary-button" type="button" onClick={() => downloadCsv(report)}>Baixar relatório e auditoria</button>
          <div className="table-wrap">
            <table>
              <caption>Senhas do período</caption>
              <thead>
                <tr>
                  <th>Senha</th>
                  <th>Estado</th>
                  <th>Emissão</th>
                  <th>Atendente / guichê</th>
                  <th>Chamadas</th>
                  <th>Início / fim</th>
                </tr>
              </thead>
              <tbody>
                {report.tickets.length === 0 ? (
                  <tr><td colSpan="6">Nenhuma senha no período.</td></tr>
                ) : report.tickets.map((ticket) => (
                  <tr key={ticket.id}>
                    <td>{ticket.number}</td>
                    <td>{statusLabel(ticket.status)}</td>
                    <td>{formatDateTime(ticket.issued_at)}</td>
                    <td>{ticket.attendant || '—'} / {ticket.counter_name || '—'}</td>
                    <td>{formatDateTime(ticket.called_at)}<br />{formatDateTime(ticket.recalled_at)}</td>
                    <td>{formatDateTime(ticket.started_at)}<br />{formatDateTime(ticket.finished_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="table-wrap">
            <table>
              <caption>Auditoria do período</caption>
              <thead>
                <tr>
                  <th>Senha</th>
                  <th>Evento</th>
                  <th>Atendente</th>
                  <th>Guichê</th>
                  <th>Quando</th>
                </tr>
              </thead>
              <tbody>
                {report.audit.length === 0 ? (
                  <tr><td colSpan="5">Nenhum evento no período.</td></tr>
                ) : report.audit.map((event) => (
                  <tr key={event.id}>
                    <td>{event.number}</td>
                    <td>{event.event}</td>
                    <td>{event.attendant || '—'}</td>
                    <td>{event.counter_name || '—'}</td>
                    <td>{formatDateTime(event.occurred_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  )
}

export default Management
