export const TICKET_TYPES = [
  {
    code: 'SP',
    title: 'Atendimento prioritário',
    description: 'Para pessoas com direito a atendimento preferencial.',
    tone: 'violet',
    spoken: 'prioritária',
  },
  {
    code: 'SG',
    title: 'Atendimento geral',
    description: 'Para cadastros, coletas e demais serviços do laboratório.',
    tone: 'blue',
    spoken: 'geral',
  },
  {
    code: 'SE',
    title: 'Retirada de exames',
    description: 'Fluxo rápido para resultados que já estão disponíveis.',
    tone: 'green',
    spoken: 'retirada de exames',
  },
]

export const STATUS_LABELS = {
  EMITIDA: 'Emitida',
  AGUARDANDO: 'Aguardando',
  CHAMADA: 'Chamada',
  CHAMADA_NOVAMENTE: 'Chamada novamente',
  EM_ATENDIMENTO: 'Em atendimento',
  ATENDIDA: 'Atendida',
  NAO_COMPARECEU: 'Não compareceu',
  DESCARTADA: 'Descartada',
}

export function statusLabel(status) {
  return STATUS_LABELS[status] || status
}
