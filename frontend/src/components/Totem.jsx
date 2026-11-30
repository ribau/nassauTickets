import TicketOption from './TicketOption.jsx'
import { TICKET_TYPES } from '../constants.js'
import { post } from '../services/api.js'

function availability(status, loaded, offline) {
  if (!loaded) {
    return { title: 'Verificando disponibilidade', detail: 'Consultando o servidor.', tone: 'checking' }
  }
  if (offline || !status) {
    return { title: 'Sistema indisponível', detail: 'Sem conexão com o servidor.', tone: 'offline' }
  }
  if (status.open) {
    return { title: 'Atendimento aberto', detail: 'Emissão e chamadas das 7h às 17h.', tone: 'open' }
  }
  return {
    title: 'Fora do horário',
    detail: 'Novas senhas voltam às 7h. Atendimentos já iniciados podem ser concluídos.',
    tone: 'closed',
  }
}

function Totem({ status, loaded, offline, ticket, run, onTicket }) {
  const state = availability(status, loaded, offline)
  const closed = !status?.open || offline

  return (
    <>
      <section className="hero">
        <div>
          <span className="eyebrow">Laboratório de análises clínicas</span>
          <h1>Seu atendimento começa aqui.</h1>
          <p>Escolha o serviço desejado para emitir uma senha. O atendimento ocorre das 7h às 17h.</p>
        </div>
        <div className="status-card" aria-live="polite">
          <span className={`status-dot status-dot--${state.tone}`} aria-hidden="true" />
          <div>
            <strong>{state.title}</strong>
            <small>{state.detail}</small>
          </div>
        </div>
      </section>

      <section className="ticket-section" aria-labelledby="ticket-heading">
        <div className="section-heading">
          <div>
            <span className="eyebrow">Totem de autoatendimento</span>
            <h2 id="ticket-heading">Qual atendimento você precisa?</h2>
          </div>
          <p>Toque em uma opção para gerar sua senha.</p>
        </div>
        <div className="ticket-grid">
          {TICKET_TYPES.map((type) => (
            <TicketOption
              key={type.code}
              {...type}
              disabled={closed}
              onIssue={(code) => run(async () => onTicket(await post('/tickets', { type: code })))}
            />
          ))}
        </div>
      </section>

      <article className="receipt-card issued-ticket" aria-live="polite">
        <span className="eyebrow">Senha emitida</span>
        {ticket ? (
          <>
            <span className="ticket-number">{ticket.number}</span>
            <p>Aguarde a chamada no painel. Guarde este número.</p>
          </>
        ) : (
          <div className="empty-state">
            <span aria-hidden="true">#</span>
            <p>Sua senha aparecerá aqui após a escolha do atendimento.</p>
          </div>
        )}
      </article>
    </>
  )
}

export default Totem
