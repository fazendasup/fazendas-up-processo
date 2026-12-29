# API de edição — Comercial / Pedidos (v1)

Base: `https://app.fazendasup.com.br/api/erp/v1/acoes`

A leitura continua em `GET /api/erp/v1` com `ERP_API_KEY`. Esta API grava: edita e lança pedidos, e executa as mesmas ações da página **Comercial → Pedidos**. Cada ação chama o procedimento tRPC da tela, com as mesmas regras.

## Segurança

- Chave própria: `ERP_COMERCIAL_API_KEY`. A `ERP_API_KEY` de leitura **não** abre estas rotas. As duas chaves precisam ser diferentes.
- Usuário: `ERP_COMERCIAL_USER_ID` precisa ser `admin` ou `platform_admin`. As gravações ficam no nome do usuário comercial vinculado.
- Header: `Authorization: Bearer <chave>` ou `X-API-Key: <chave>`.
- Sem a chave ou o usuário, a API responde `503`. Chave errada: `401`.
- Só as ações do catálogo existem.
- Cancelar, excluir, fechar semana, rejeitar pedido do site e lançar no Conta Azul exigem `"confirmar": true`.
- Toda edição fica em `erp_comercial_api_log`. O agente pode enviar o pedido original em `X-Agente-Pedido`.
- Limite: 60 requisições/min (`ERP_COMERCIAL_API_RATE_LIMIT_PER_MINUTE`).

Configure no Railway: `ERP_COMERCIAL_API_KEY` e `ERP_COMERCIAL_USER_ID`. Sem isso, a leitura segue funcionando e a edição responde `503`.

## Uso

`GET /api/erp/v1/acoes` lista as ações, os campos e se exigem confirmação.

Lançar pedido:

```http
POST /api/erp/v1/acoes/pedidos.salvar
X-API-Key: <chave>
X-Agente-Pedido: lançar pedido da Karol para 2026-12-30
Content-Type: application/json

{
  "entrada": {
    "contaAzulCustomerId": "id-conta-azul",
    "dataEntrega": "2026-12-30",
    "tipoVenda": "RECORRENTE_SEMANAL",
    "itens": [{ "produtoId": "id-produto", "quantidade": 10 }]
  }
}
```

Editar o mesmo pedido: envie `id` junto com os itens.

Enviar ao Conta Azul:

```http
POST /api/erp/v1/acoes/pedidos.enviarContaAzul
X-API-Key: <chave>
Content-Type: application/json

{ "confirmar": true, "entrada": { "pedidoOperacionalId": "id-do-pedido" } }
```

Antes, consulte `POST /api/erp/v1/acoes/pedidos.validarEnvioContaAzul`.

Datas: `AAAA-MM-DD` (meio-dia de Manaus) ou ISO com hora. `dataReferencia` permanece `AAAA-MM-DD`.

Sucesso: `{ "ok": true, "acao": "...", "dados": ... }`
Erro: `{ "ok": false, "erro": "..." }` com 400, 401, 404, 409 (falta confirmação), 429, 500 ou 503.

Ações principais: `pedidos.salvar`, `pedidos.alterarData`, `pedidos.cancelar`, `pedidos.statusClienteDia`, `pedidos.enviarContaAzul`. A lista completa sai no `GET /acoes`.
