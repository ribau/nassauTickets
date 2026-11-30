import { useEffect, useRef } from 'react'
import { TICKET_TYPES } from '../constants.js'
import { formatDateTime } from '../format.js'
import { announceTicket } from '../services/speech.js'

function typeName(code) {
  return TICKET_TYPES.find((item) => item.code === code)?.title || code
}

function Panel({ panel, offline }) {
  const seen = useRef(null)
  const latest = panel[0]

  useEffect(() => {
    if (!latest) return
    const key = `${latest.number}-${latest.recalled_at || latest.called_at}`
    if (seen.current && seen.current !== key) {
      announceTicket(latest, { recall: Boolean(latest.recalled_at) })
    }
    seen.current = key
  }, [latest])

  return (
    <section className="page-intro">
      <span className="eyebrow">Chamadas do dia</span>
      <h1>Painel de chamadas</h1>
      <p>Somente as cinco últimas senhas já chamadas. A próxima da fila não aparece aqui.</p>
      {offline ? null : latest ? (
        <>
          <article className="panel-current" aria-live="polite">
            <span>Senha atual</span>
            <strong>{latest.number}</strong>
            <p>{typeName(latest.type)} · {latest.counter_name}</p>
            <p>{latest.recalled_at ? `Última chamada ${formatDateTime(latest.recalled_at)}` : `Chamada ${formatDateTime(latest.called_at)}`}</p>
          </article>
          {panel.length > 1 && (
            <ol className="panel-list">
              {panel.slice(1).map((item) => (
                <li key={`${item.number}-${item.recalled_at || item.called_at}`}>
                  <strong>{item.number}</strong>
                  <span>{item.counter_name}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      ) : (
        <p className="queue-empty">Nenhuma senha chamada hoje.</p>
      )}
    </section>
  )
}

export default Panel
