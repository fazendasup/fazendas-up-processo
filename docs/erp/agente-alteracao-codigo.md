# Pedido de alteração de código pelo agente externo

O Assistente do app foi retirado. O agente externo pede mudança de tela, regra ou código nesta fila. O Cursor aplica o pedido no repositório.

Base: `https://app.fazendasup.com.br/api/cursor-bridge`

## Segurança

- Chave: `CURSOR_BRIDGE_SECRET` no Railway.
- Header: `Authorization: Bearer <chave>` ou `X-Cursor-Bridge-Secret: <chave>`.
- Sem a chave, a API responde `503`. Chave errada: `401`.

## Criar pedido

```http
POST /api/cursor-bridge/solicitacoes
Authorization: Bearer <chave>
Content-Type: application/json

{
  "pedido": "Na página Hoje, a cobrança de Thyper segue o calendário de 14 dias.",
  "contextoConversacao": "Hoje é dia 6 e o calendário pede só correção de pH.",
  "solicitadoPorNome": "agente externo"
}
```

`pedido` precisa ter de 8 a 8000 caracteres. `projetoId` é opcional; sem ele, usa o projeto da fazenda.

A resposta `201` traz o pedido com `status: "pendente"`.

## Acompanhar

- `GET /api/cursor-bridge/solicitacoes?status=pendente`
- `GET /api/cursor-bridge/solicitacoes/:id`

Status: `pendente`, `em_execucao`, `concluida`, `falhou`.

O pedido entra na fila. A alteração de código acontece quando o Cursor aplicar o pedido no projeto.
