import { describe, expect, it } from "vitest";
import { lerPedidoAlteracao } from "./cursorBridgeRoutes";

describe("pedido de alteração do agente externo", () => {
  it("aceita pedido com contexto", () => {
    const lido = lerPedidoAlteracao({
      pedido: "Hoje não cobre Thyper; siga o calendário de 14 dias.",
      contextoConversacao: "Calendário do dia 6 pede só correção de pH.",
      projetoId: 2,
      solicitadoPorNome: "agente da fazenda",
    });
    expect(lido).toMatchObject({
      pedido: "Hoje não cobre Thyper; siga o calendário de 14 dias.",
      projetoId: 2,
      solicitadoPorNome: "agente da fazenda",
    });
  });

  it("recusa pedido curto", () => {
    expect(lerPedidoAlteracao({ pedido: "muda" })).toEqual({
      error: "Descreva o pedido com pelo menos 8 caracteres.",
    });
  });
});
