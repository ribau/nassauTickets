# nassauTickets

Sistema web para organizar o atendimento de um laboratório de análises clínicas com senhas prioritárias (SP), gerais (SG) e de retirada de exames (SE).

## Objetivo

Aplicar React, organização de projeto, documentação e versionamento com Git/GitHub. O repositório entrega o totem, o guichê do atendente, o painel de chamadas, a autenticação, os relatórios e a auditoria.

## Tecnologias

- React 19 e Vite
- Node.js 22, com `node:http` e `node:sqlite`
- JavaScript

O projeto roda em uma máquina. O servidor HTTP do Node serve a API e o frontend compilado. O SQLite guarda os dados em disco e usa transações para impedir que dois guichês reservem a mesma senha. Essa configuração simplifica a instalação acadêmica, pois dispensa um serviço de banco separado. O [esquema MySQL](backend/database/schema.sql) documenta a alternativa indicada no enunciado. Uma implantação com várias instâncias da API exigiria rever a persistência e o armazenamento das sessões.

## Visão geral

```text
Totem, guichê e painel (React) --> API local (Node.js) --> SQLite
```

A API escuta apenas em `127.0.0.1`. No desenvolvimento, o Vite encaminha `/api` para ela. Depois do build, a própria API serve a interface.

## Estrutura

```text
nassauTickets/
├── backend/
├── docs/
│   ├── branding/
│   ├── mer/
│   ├── mockups/
│   ├── models/uml/
│   └── requirements/
├── frontend/
├── .gitignore
├── LICENSE
└── README.md
```

## Instalação e execução

Requisito: Node.js 22.13 ou superior.

Em dois terminais:

```bash
cd backend
npm start
```

```bash
cd frontend
npm install
npm run dev
```

Abra o endereço informado pelo Vite. O primeiro acesso em Atendimento cria o gestor e três guichês. A senha de acesso precisa ter ao menos 8 caracteres e é armazenada com scrypt.

Para validar a API e as regras de fila:

```bash
cd backend
npm test
```

Para abrir tudo em um único endereço local:

```bash
cd frontend
npm install
npm run build
cd ../backend
npm start
```

Acesse `http://127.0.0.1:3001`. A variável `DB_PATH` troca o arquivo SQLite e `PORT` troca a porta da API.

## Regras operacionais

- Emissão e chamadas, inclusive a rechamada, ocorrem das 7h às 17h no fuso `America/Fortaleza`.
- A partir das 17h, senhas que ainda estão aguardando são descartadas. Uma senha já chamada pode ser iniciada, concluída ou marcada como não compareceu.
- O painel mostra somente as cinco últimas senhas chamadas.
- As chamadas alternam entre SP e uma senha não prioritária quando há ambas na fila. Na vez não prioritária, SE precede SG. Dentro de cada tipo, vale a ordem de emissão.
- Relatórios e auditoria são exclusivos do gestor. A consulta diária ou mensal mostra tempo médio por tipo e a taxa de senhas não atendidas.
- Senhas e eventos com mais de 365 dias são removidos.

## Branches

- `main`: versão estável e entregável.
- `dev`: desenvolvimento e integração das alterações.

O desenvolvimento é feito primeiro em `dev` e depois integrado a `main`.

## Membros

| Nome | Matrícula | Papel |
| --- | --- | --- |
| Vinícius Ribau | 01794959 | Scrum Master, Documentador, Desenvolvedor e Testador |

## Vídeo

[Apresentação narrada do nassauTickets](apresentacao-nassautickets.webm) (59 segundos). A demonstração acompanha a mesma senha do Totem ao relatório de Gestão.

## Documentação

- [Requisitos](docs/requirements/requisitos.md)
- [Casos de uso](docs/requirements/casos-de-uso.md)
- [Modelo de dados](docs/mer/modelo-entidade-relacionamento.md)
- [Diagramas](docs/models/uml/diagramas.md)
- [Protótipos das telas](docs/mockups/README.md)
- [Backend](backend/README.md)
