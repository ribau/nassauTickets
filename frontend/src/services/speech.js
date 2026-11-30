import { TICKET_TYPES } from '../constants.js'

export function announceTicket(ticket, { recall = false } = {}) {
  if (!ticket || typeof window === 'undefined' || !window.speechSynthesis) return
  const type = TICKET_TYPES.find((item) => item.code === ticket.type)
  const counter = ticket.counter_name ? `, ${ticket.counter_name}` : ''
  const utterance = new SpeechSynthesisUtterance(
    `${recall ? 'Última chamada. ' : ''}Senha ${type?.spoken || ticket.type}, ${ticket.sequence}${counter}.`,
  )
  utterance.lang = 'pt-BR'
  window.speechSynthesis.cancel()
  window.speechSynthesis.speak(utterance)
}
