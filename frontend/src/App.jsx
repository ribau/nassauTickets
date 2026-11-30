import { useCallback, useEffect, useState } from 'react'
import Management from './components/Management.jsx'
import Panel from './components/Panel.jsx'
import ServiceDesk from './components/ServiceDesk.jsx'
import Totem from './components/Totem.jsx'
import { formatDay } from './format.js'
import { api } from './services/api.js'

const PAGES = [
  ['totem', 'Totem'],
  ['painel', 'Painel'],
  ['atendimento', 'Atendimento'],
]

export default function App() {
  const [page, setPage] = useState('totem')
  const [status, setStatus] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [panel, setPanel] = useState([])
  const [offline, setOffline] = useState(false)
  const [user, setUser] = useState(null)
  const [ticket, setTicket] = useState(null)
  const [actionError, setActionError] = useState('')
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    try {
      const [nextStatus, nextPanel] = await Promise.all([api('/status'), api('/panel')])
      setStatus(nextStatus)
      setPanel(nextPanel)
      setOffline(false)
      return true
    } catch {
      setStatus(null)
      setPanel([])
      setOffline(true)
      return false
    } finally {
      setLoaded(true)
    }
  }, [])

  const run = useCallback(async (action) => {
    setActionError('')
    setMessage('')
    try {
      await action()
      await refresh()
      return true
    } catch (error) {
      if (!error.status) {
        setStatus(null)
        setPanel([])
        setOffline(true)
      } else {
        setActionError(error.message)
      }
      return false
    }
  }, [refresh])

  useEffect(() => {
    refresh()
    api('/me').then(setUser).catch((error) => {
      if (error.status === 401) setUser(null)
    })
    const id = setInterval(refresh, 5000)
    return () => clearInterval(id)
  }, [refresh])

  useEffect(() => {
    if (page === 'gestao' && !user?.manager) setPage('atendimento')
  }, [page, user])

  useEffect(() => {
    const titles = {
      totem: 'Totem',
      painel: 'Painel',
      atendimento: 'Atendimento',
      gestao: 'Gestão',
    }
    document.title = `${titles[page]} | nassauTickets`
  }, [page])

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#totem" onClick={(event) => { event.preventDefault(); setPage('totem') }}>
          <span className="brand-mark">n</span>
          <span>nassau<strong>Tickets</strong></span>
        </a>
        <nav className="main-nav" aria-label="Navegação principal">
          {PAGES.map(([id, label]) => (
            <button key={id} className="nav-button" type="button" aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}>{label}</button>
          ))}
          {user?.manager && (
            <button className="nav-button" type="button" aria-current={page === 'gestao' ? 'page' : undefined} onClick={() => setPage('gestao')}>Gestão</button>
          )}
        </nav>
      </header>
      <main id="conteudo">
        {offline && <p className="notice notice-error" role="alert">Sistema indisponível. Verifique a conexão com o servidor. Nenhum dado em tempo real está sendo exibido.</p>}
        {actionError && <p className="notice notice-error" role="alert">{actionError}</p>}
        {message && <p className="notice" role="status">{message}</p>}
        {page === 'totem' && <Totem status={status} loaded={loaded} offline={offline} ticket={ticket} run={run} onTicket={setTicket} />}
        {page === 'painel' && <Panel panel={panel} offline={offline} />}
        {page === 'atendimento' && <ServiceDesk user={user} setUser={setUser} status={status} offline={offline} run={run} onMessage={setMessage} />}
        {page === 'gestao' && user?.manager && <Management status={status} offline={offline} run={run} onMessage={setMessage} />}
      </main>
      <footer>
        <span>nassauTickets</span>
        <span>{status?.date ? formatDay(status.date) : 'Laboratório de análises clínicas'}</span>
      </footer>
    </div>
  )
}
