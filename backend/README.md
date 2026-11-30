# Backend do nassauTickets

API em Node.js 22.13 ou superior, usando `node:sqlite`.

```bash
cd backend
npm start
npm test
```

A API escuta em `127.0.0.1:3001` e cria `nassautickets.sqlite` no diretório atual. `DB_PATH` altera o arquivo e `PORT` altera a porta. Se `frontend/dist` existir, a mesma origem também serve a interface.

A sessão fica na memória do processo por 8 horas, em cookie `HttpOnly`. Ao reiniciar a API é preciso entrar de novo. Senhas de acesso usam scrypt. A escolha da próxima senha e a numeração diária ocorrem dentro de uma transação imediata.

Fora das 7h às 17h, no fuso `America/Fortaleza`, a emissão e as chamadas são recusadas. Às 17h as senhas `AGUARDANDO` do dia viram `DESCARTADA`; um atendimento já chamado ainda pode ser iniciado e concluído. Registros com mais de 365 dias são apagados junto com a auditoria da senha.

O arquivo `database/schema.sql` é a proposta MySQL da especificação e não é aplicado por esta API.

Rotas principais:

| Método | Rota | Acesso |
| --- | --- | --- |
| GET | `/api/status` | público |
| POST | `/api/setup` | público, só no primeiro uso |
| POST | `/api/login` e `/api/logout` | login público; logout autenticado |
| POST | `/api/tickets` | público, emissão |
| GET | `/api/panel` | público, cinco últimas chamadas |
| POST | `/api/call` | atendente |
| POST | `/api/tickets/:id/recall\|start\|finish\|absent` | atendente dono da senha |
| GET | `/api/reports?from=YYYY-MM-DD&to=YYYY-MM-DD` | gestor |
