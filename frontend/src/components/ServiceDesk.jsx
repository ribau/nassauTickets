import { useEffect, useState } from 'react'
import { statusLabel } from '../constants.js'
import { api, post } from '../services/api.js'
import { announceTicket } from '../services/speech.js'

function valuesFrom(event) {
  event.preventDefault()
  return Object.fromEntries(new FormData(event.currentTarget))
}

function ServiceDesk({ user, setUser, status, offline, run, onMessage }) {
  const [counters, setCounters] = useState([])
  const [counter, setCounter] = useState('')
  const [current, setCurrent] = useState(null)

  useEffect(() => {
    if (offline) setCurrent(null)
  }, [offline])

  useEffect(() => {
    if (!user) {
      setCounters([])
      setCurrent(null)
      setCounter('')
      return undefined
    }

    let active = true
    async function load() {
      try {
        const [nextCounters, nextCurrent] = await Promise.all([api('/counters'), api('/current')])
        if (!active) return
        setCounters(nextCounters)
        if (!offline) setCurrent(nextCurrent)
        setCounter((value) => value || (nextCounters[0] ? String(nextCounters[0].id) : ''))
      } catch (error) {
        if (active && error.status === 401) setUser(null)
      }
    }

    load()
    const id = setInterval(load, 5000)
    return () => {
      active = false
      clearInterval(id)
    }
  }, [user, offline, setUser])

  if (!user && !status) {
    return <p className="queue-empty">{offline ? 'O acesso volta quando o servidor responder.' : 'Verificando o servidor…'}</p>
  }

  if (!user && status.setupRequired) {
    return (
      <section className="page-intro">
        <span className="eyebrow">Primeiro acesso</span>
        <h1>Criar gestor</h1>
        <p>Esta conta administra atendentes, guichês e relatórios. A senha fica armazenada com hash.</p>
        <form className="queue-card form-card" onSubmit={(event) => {
          const body = valuesFrom(event)
          run(async () => {
            await post('/setup', body)
            onMessage('Gestor criado. Faça login para continuar.')
          })
        }}>
          <label>Nome<input name="name" required maxLength="120" /></label>
          <label>Login<input name="login" required maxLength="80" autoComplete="username" /></label>
          <label>Senha<input name="password" type="password" required minLength="8" autoComplete="new-password" /></label>
          <button className="primary-button" type="submit" disabled={offline}>Criar gestor</button>
        </form>
      </section>
    )
  }

  if (!user) {
    return (
      <section className="page-intro">
        <span className="eyebrow">Equipe</span>
        <h1>Acesso do atendente</h1>
        <p>Entre para chamar senhas e registrar o atendimento do seu guichê.</p>
        <form className="queue-card form-card" onSubmit={(event) => {
          const body = valuesFrom(event)
          run(async () => setUser(await post('/login', body)))
        }}>
          <label>Login<input name="login" required autoComplete="username" /></label>
          <label>Senha<input name="password" type="password" required autoComplete="current-password" /></label>
          <button className="primary-button" type="submit" disabled={offline}>Entrar</button>
        </form>
      </section>
    )
  }

  const actions = [
    ['CHAMADA', 'recall', 'Chamar novamente', !status?.open || offline, 'secondary-button'],
    ['CHAMADA', 'start', 'Iniciar atendimento', offline, 'primary-button'],
    ['CHAMADA_NOVAMENTE', 'start', 'Iniciar atendimento', offline, 'primary-button'],
    ['CHAMADA_NOVAMENTE', 'absent', 'Não compareceu', offline, 'danger-button'],
    ['EM_ATENDIMENTO', 'finish', 'Finalizar atendimento', offline, 'primary-button'],
  ].filter(([state]) => state === current?.status)

  return (
    <section className="page-intro">
      <span className="eyebrow">Guichê</span>
      <h1>Atendimento</h1>
      <p>
        Olá, {user.name}.{' '}
        <button className="button-link" type="button" onClick={() => run(async () => {
          await post('/logout')
          setUser(null)
        })}>Sair</button>
      </p>
      <div className="queue-card desk-card">
        <label>
          Guichê
          <select value={counter} onChange={(event) => setCounter(event.target.value)} disabled={Boolean(current) || counters.length === 0}>
            {counters.length === 0 && <option value="">Nenhum guichê</option>}
            {counters.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
        </label>
        {current ? (
          <div aria-live="polite">
            <span className="desk-number">{current.number}</span>
            <p>{current.counter_name} · {statusLabel(current.status)}</p>
            <div className="actions">
              {actions.map(([, action, label, disabled, tone]) => (
                <button
                  key={action}
                  className={tone}
                  type="button"
                  disabled={disabled}
                  onClick={() => run(async () => {
                    const updated = await post(`/tickets/${current.id}/${action}`)
                    if (action === 'recall') announceTicket(updated, { recall: true })
                    setCurrent(await api('/current'))
                  })}
                >{label}</button>
              ))}
            </div>
          </div>
        ) : (
          <div className="actions">
            <button
              className="primary-button"
              type="button"
              disabled={offline || !status?.open || !counter}
              onClick={() => run(async () => {
                const called = await post('/call', { counterId: Number(counter) })
                announceTicket(called)
                setCurrent(await api('/current'))
              })}
            >Chamar próxima senha</button>
          </div>
        )}
      </div>
    </section>
  )
}

export default ServiceDesk
