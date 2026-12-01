# Casos de uso

| Caso | Agentes | Fluxo principal | Alternativas |
| --- | --- | --- | --- |
| **UC01 · Emitir senha** | Cliente e Sistema | O cliente escolhe SP, SG ou SE no Totem. O sistema gera a sequência diária por tipo, registra emissão e espera, e mostra a senha. | Fora do expediente ou sem conexão, o Totem informa o motivo e bloqueia a emissão. |
| **UC02 · Acessar o guichê** | Atendente, Gestor e Sistema | O atendente entra com login e senha e seleciona um guichê ativo. | O primeiro acesso cria o gestor e três guichês. Credenciais inválidas mantêm o usuário na tela de acesso. |
| **UC03 · Chamar próxima senha** | Atendente e Sistema | Com o atendente e o guichê livres, o sistema reserva a próxima senha elegível em transação, atualiza o painel e anuncia prioridade, sequência e guichê. | Fila vazia, guichê ocupado ou expediente fechado impedem a chamada. |
| **UC04 · Acompanhar a chamada** | Cliente e Sistema | O painel mostra as chamadas mais recentes, até o limite de cinco. | Uma rechamada leva a senha ao topo com o texto “Última chamada”. Se a API parar de responder, o painel informa a falha e oculta a lista. |
| **UC05 · Encerrar atendimento ou registrar ausência** | Atendente e Sistema | O atendente inicia e finaliza o atendimento. O sistema registra os horários e libera o guichê. | O atendente pode rechamar. Após a segunda chamada, pode marcar ausência ou iniciar o atendimento se o cliente aparecer. |
| **UC06 · Administrar cadastros** | Gestor e Sistema | O gestor cadastra atendentes e adiciona guichês ativos. | O sistema rejeita login ou nome de guichê duplicado. |
| **UC07 · Consultar relatório e auditoria** | Gestor e Sistema | O gestor seleciona o dia ou mês, consulta os indicadores e pode exportar o resultado em CSV. | Em períodos sem registro, os totais ficam zerados e as métricas sem amostra ficam sem valor. |
| **UC08 · Fechar o expediente** | Sistema e Atendente | A partir das 17h, o sistema bloqueia emissões e chamadas e descarta as senhas que ainda aguardam. | O atendente pode concluir o atendimento de uma senha já chamada ou marcar ausência após a segunda chamada. |

Consulte o [fluxo principal e a máquina de estados](../models/uml/diagramas.md) e os [protótipos das telas](../mockups/README.md).
