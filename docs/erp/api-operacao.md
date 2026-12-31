# API de operação — leitura e edição (v1)

Base: `https://app.fazendasup.com.br/api/erp/operacao/v1`

Feita para um agente ler o estado e registrar os mesmos inputs das telas. Cada ação chama o procedimento tRPC da página, com as mesmas regras.

Páginas: Dashboard, Ciclos, Testes, Correção EC/pH, Plantio, Perdas processamento, Automação, Manutenção, POP e FIT, Estoque, Terceiros.

## Segurança

- Chave própria: `ERP_OPERACAO_API_KEY`. A `ERP_API_KEY` do comercial não abre esta API.
- Usuário: `ERP_OPERACAO_USER_ID` precisa ser um usuário `admin` ou `platform_admin`. As gravações ficam no nome dele.
- Header: `Authorization: Bearer <chave>` ou `X-API-Key: <chave>`.
- Projeto: header `x-projeto-id`. Sem ele, usa o projeto comercial principal.
- Sem a chave ou o usuário, a API responde `503`. Chave errada: `401`.
- Só as ações do catálogo existem. Não há rota genérica para qualquer procedimento.
- Exclusões e limpezas exigem `"confirmar": true`. Ciclo exige `"confirmacao": "EXCLUIR CICLO"`. Um plano exige `"EXCLUIR PLANO"`. Apagar todos os planos exige `"APAGAR TODOS OS PLANOS"`. Nessas três ações, `confirmar: true` sozinho não basta.
- Toda edição fica em `erp_operacao_api_log`. O agente pode enviar o pedido original em `X-Agente-Pedido`.
- Limite: 60 requisições/min (`ERP_OPERACAO_API_RATE_LIMIT_PER_MINUTE`).

## Uso

`GET /api/erp/operacao/v1` lista as ações, os campos e se exigem confirmação.

```http
POST /api/erp/operacao/v1/acoes/dashboard.fazenda
X-API-Key: <chave>
Content-Type: application/json

{}
```

```http
POST /api/erp/operacao/v1/acoes/medicoes.criar
X-API-Key: <chave>
X-Agente-Pedido: registrar EC 1.4 e pH 5.9 da caixa 3
Content-Type: application/json

{ "entrada": { "caixaAguaId": 3, "ec": 1.4, "ph": 5.9, "temperaturaAgua": 24, "dataHora": "2026-12-26T16:00:00-04:00" } }
```

Datas: `AAAA-MM-DD` (meio-dia de Manaus) ou ISO com hora.

Cálculos da calculadora, sem gravar:

- `POST /correcao/ec` — `volumeCaixaL`, `ecAtual`, `ecAlvo`, `receita` opcional
- `POST /correcao/ph` — `volumeCaixaL`, `phAtual`, `phAlvo`

Terceiros (`/terceiros-admin`):

- `terceiros.prestadores` — lista os prestadores ativos
- `terceiros.registros` — `{ "inicio": "2026-12-28", "fim": "2026-12-31", "prestadorId": null }`
- `terceiros.fechamento` — `{ "inicio": "2026-12-16", "fim": "2026-12-31", "prestadorId": null }`. Também aceita período livre, por exemplo `14` a `31/12/2026`. Se o intervalo cruzar dois meses, cada mês usa a hora dele.
- `terceiros.salvarAcordo` — valor mensal e vigência
- `terceiros.salvarModelo` — `acordo_mensal` ou `regra_atual`
- `terceiros.atualizarPrestador` — diária, pausa (`30` ou `60`) e observação
- `terceiros.ajustarRegistro` — horário, almoço e descanso de um dia
- `terceiros.marcarPeriodoPago` — só dia 15 ou último dia do mês; não altera os registros diários
- `terceiros.marcarPago` — `{ "id": 12, "pago": true }`
- `terceiros.excluirPrestador`, `terceiros.excluirRegistro` e `terceiros.removerDiaSemExpediente` exigem `"confirmar": true`

A identificação pública por CPF e o registro feito pelo próprio prestador ficam só na página `/terceiros`.

POP e FIT:

- `GET /bpf`
- `PUT /bpf` — `{ "conteudo": {}, "resumo": "...", "registrarRevisao": true }`
- `POST /bpf/restaurar` — `{ "id": 12, "confirmar": true }`

Sucesso: `{ "ok": true, "acao": "...", "dados": ... }`
Erro: `{ "ok": false, "erro": "..." }` com 400, 401, 404, 409 (falta confirmação), 429, 500 ou 503.
