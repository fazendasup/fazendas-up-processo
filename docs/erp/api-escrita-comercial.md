# API de edição — Comercial / Pedidos (v1)

Base: `https://app.fazendasup.com.br/api/erp/v1/acoes`

A leitura continua em `GET /api/erp/v1`. A edição e o lançamento de pedidos usam a **mesma** `ERP_API_KEY` já configurada no Railway. Cada ação chama o procedimento tRPC da tela **Comercial → Pedidos**, com as mesmas regras.

## Segurança

- Chave: `ERP_API_KEY`, a mesma da API comercial. Header: `Authorization: Bearer <chave>` ou `X-API-Key: <chave>`.
- Usuário das gravações: `ERP_COMERCIAL_USER_ID`, ou `ERP_OPERACAO_USER_ID` se o primeiro estiver vazio. Precisa ser `admin` ou `platform_admin`.
- Sem a chave, a API responde `503`. Chave errada: `401`. Sem usuário admin válido, a edição responde `503`.
- Só as ações do catálogo existem.
- Cancelar, excluir, fechar semana, rejeitar pedido do site e lançar no Conta Azul exigem `"confirmar": true`.
- Toda edição fica em `erp_comercial_api_log`. O agente pode enviar o pedido original em `X-Agente-Pedido`.
- Limite: 60 requisições/min (`ERP_COMERCIAL_API_RATE_LIMIT_PER_MINUTE`).

As consultas `GET /api/erp/v1/...` continuam somente leitura. Gravação acontece só em `POST /api/erp/v1/acoes/:id`.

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

Ações principais: `pedidos.salvar`, `pedidos.alterarData`, `pedidos.cancelar`, `pedidos.statusClienteDia`, `pedidos.enviarContaAzul`, `contaAzul.clienteSalvar`. A lista completa sai no `GET /acoes`.

### Conta Azul · cadastro de cliente

`POST /api/erp/v1/acoes/contaAzul.clienteSalvar` exige `"confirmar": true`. Sem `contaAzulCustomerId`, cria. Com id, edita. Campo omitido na edição permanece.

```json
{
  "confirmar": true,
  "entrada": {
    "contaAzulCustomerId": "id-opcional",
    "nome": "Ana Silva",
    "documento": "000.000.000-00",
    "email": "ana@exemplo.com",
    "telefone": "92999990000",
    "cep": "69000000",
    "logradouro": "Rua A",
    "numero": "10",
    "complemento": "Sala 1",
    "bairro": "Centro",
    "cidade": "Manaus",
    "estado": "AM"
  }
}
```

Sucesso devolve o cadastro lido de volta: `id`, `nome`, `documento`, `email`, `telefone`. Se a leitura de volta falhar, `escritaIncerta: true` e um aviso para não repetir a escrita.

Validação de documento, e-mail e telefone acontece antes de chamar o Conta Azul. Erro: `400` com `campo` e `motivo`. Cliente inexistente na edição: `404`. Sem chave: `401`. Método diferente de POST: `405`.

A auditoria grava ator `agente`, id do cliente e campos alterados, com documento mascarado.

Limitações da API v2: PATCH é parcial; PUT substituiria o cadastro e não é usado. GET da pessoa devolve `tipo_pessoa` como `FISICA`/`JURIDICA`. Endereço na edição mescla com o primeiro endereço já gravado. A listagem de pessoas pode atrasar em relação ao GET por id.
