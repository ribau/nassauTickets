# Requisitos iniciais

Este documento resume a especificação fornecida. A fase 1 entregou o protótipo de emissão. A fase 2 está implementada na API e nas telas de totem, guichê, painel e gestão.

## Requisitos funcionais

| ID | Requisito | Entrega | Situação |
| --- | --- | --- | --- |
| RF01 | Emitir senhas SP, SG e SE com sequência diária por tipo. | Fase 1 | Implementado na API |
| RF02 | Formatar a senha como `YYMMDD-PPSQ`. | Fase 1 | Implementado na API |
| RF03 | Manter filas separadas e selecionar a próxima senha conforme prioridade. | Fase 2 | Implementado |
| RF04 | Permitir chamar, chamar novamente, iniciar e finalizar atendimento. | Fase 2 | Implementado |
| RF05 | Exibir no painel as cinco últimas senhas chamadas, sem antecipar a próxima. | Fase 2 | Implementado |
| RF06 | Marcar como não compareceu após duas chamadas sem atendimento. | Fase 2 | Implementado |
| RF07 | Descartar senhas pendentes após as 17h e concluir atendimentos iniciados. | Fase 2 | Implementado |
| RF08 | Autenticar atendentes e oferecer perfil adicional de gestor. | Fase 2 | Implementado |
| RF09 | Emitir relatórios diário, mensal, detalhado, de tempo médio e auditoria. | Fase 2 | Implementado |
| RF10 | Registrar atendente, guichê e horários de cada etapa do atendimento. | Fase 2 | Implementado |

## Regras de negócio

- **RN01:** o expediente para chamadas ocorre das 7h às 17h.
- **RN02:** a alternância básica é `[SP] -> [SE|SG] -> [SP] -> [SE|SG]`.
- **RN03:** quando disponível após uma SP, a SE precede a SG; filas vazias não impedem o avanço.
- **RN04:** qualquer guichê pode atender qualquer tipo de senha.
- **RN05:** a sequência possui três dígitos, é independente por tipo e reinicia diariamente.
- **RN06:** a senha transita por EMITIDA, AGUARDANDO, CHAMADA, CHAMADA_NOVAMENTE, EM_ATENDIMENTO e ATENDIDA, podendo terminar em NÃO_COMPARECEU.
- **RN07:** o painel mostra apenas as cinco últimas senhas efetivamente chamadas.
- **RN08:** duas solicitações simultâneas de atendentes não podem reservar a mesma senha.

Decisão de implementação do RF07: a partir das 17h, somente senhas `AGUARDANDO` passam a `DESCARTADA`. Chamada e rechamada ficam bloqueadas. Início, conclusão e não comparecimento de uma senha já chamada continuam disponíveis. Antes das 7h não há descarte das senhas do próprio dia.

## Requisitos não funcionais

- **RNF01 - Segurança:** senhas de acesso devem ser armazenadas com hash e o acesso aos relatórios deve ser autorizado por perfil.
- **RNF02 - Privacidade/LGPD:** coletar somente nome e login de quem atende, sem dados do paciente. Senhas, horários e auditoria ficam retidos por 365 dias; depois disso a senha e os eventos dela são removidos. O gestor exporta o CSV antes desse prazo.
- **RNF03 - Acessibilidade:** interface navegável por teclado, com contraste adequado, foco visível e rótulos para leitores de tela.
- **RNF04 - Concorrência:** a seleção da próxima senha deve ser atômica no backend.
- **RNF05 - Disponibilidade:** frontend e painel devem informar indisponibilidade da API sem exibir dados incorretos.
- **RNF06 - Auditoria:** eventos de chamada e atendimento devem ser rastreáveis e não editáveis pelo atendente.
- **RNF07 - Desempenho:** operações comuns devem responder em até dois segundos em condições normais.

## Critérios de aceite da fase 1

1. O projeto instala e executa a partir de `frontend/`.
2. O usuário escolhe um tipo e recebe uma senha no padrão definido.
3. A sequência aumenta de forma independente para SP, SG e SE durante a sessão.
4. O layout funciona em telas pequenas e grandes.
5. A estrutura, documentação, branches e histórico seguem o documento da atividade.

## Critérios de aceite da fase 2

1. `npm test` no backend cobre a fila, o expediente, a concorrência, os relatórios e a retenção.
2. O totem emite senha pela API e informa quando o servidor ou o expediente está indisponível.
3. O painel lista no máximo cinco senhas já chamadas e esconde a lista se a API não responder.
4. O atendente chama, rechama, inicia, conclui ou marca ausência; o gestor consulta relatórios e auditoria.
5. A senha de acesso não é gravada em texto puro e o atendente não altera eventos de auditoria.

