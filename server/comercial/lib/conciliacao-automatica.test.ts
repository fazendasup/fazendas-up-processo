import { describe, expect, it } from "vitest";
import { diaCivilManaus, motivoNaoEnviarAutomatico } from "./conciliacao-automatica";
import {
  assinaturaContaAzulDoSnapshot,
  atualizarSnapshotComContaAzul,
  pedidoCriadoAPartirDoContaAzul,
  vinculoComToleranciaData,
} from "./conciliacao-pedidos";
import { avaliarClienteNaoAcumuladorPorDatas } from "./conciliacao-semanal";

const ca = {
  id: "ca1",
  externalId: "ext1",
  numeroVenda: "100",
  dataPedido: "2026-12-21T00:00:00.000Z",
  statusPedido: "APROVADO",
  valorLiquido: 50,
  itens: [
    { produto: "Alface Crespa", sku: "A1", quantidade: 10, precoUnit: 3 },
    { produto: "Rúcula", sku: null, quantidade: 4, precoUnit: 5 },
  ],
};

describe("motivoNaoEnviarAutomatico", () => {
  const ok = { status: "ENTREGUE", observacoes: null, acumula: false, temVendaCaSuspeita: false };
  it("envia pedido sem acúmulo pronto/entregue", () => {
    expect(motivoNaoEnviarAutomatico(ok)).toBeNull();
    expect(motivoNaoEnviarAutomatico({ ...ok, status: "PRONTO" })).toBeNull();
  });
  it("não envia acumulador, pendente, PF do site, site não liberado ou venda CA suspeita", () => {
    expect(motivoNaoEnviarAutomatico({ ...ok, acumula: true })).toMatch(/acumulado/);
    expect(motivoNaoEnviarAutomatico({ ...ok, status: "PENDENTE" })).toMatch(/pendente/);
    expect(
      motivoNaoEnviarAutomatico({ ...ok, observacoes: "Pedido pelo site (pessoa).\nPago via site. Liberado para produção." }),
    ).toMatch(/portal/);
    expect(motivoNaoEnviarAutomatico({ ...ok, observacoes: "Pedido pelo site." })).toMatch(/liberado/);
    expect(motivoNaoEnviarAutomatico({ ...ok, temVendaCaSuspeita: true })).toMatch(/duplicar/);
  });
});

describe("diaCivilManaus", () => {
  it("usa o fuso de Manaus (UTC-4)", () => {
    expect(diaCivilManaus(new Date("2026-12-24T03:30:00.000Z"))).toBe("2026-12-23");
    expect(diaCivilManaus(new Date("2026-12-24T04:30:00.000Z"))).toBe("2026-12-24");
  });
});

describe("snapshot da conciliação", () => {
  it("assinatura ignora ordem dos itens e muda quando o CA muda", () => {
    const a = assinaturaContaAzulDoSnapshot({ contaAzul: ca });
    const b = assinaturaContaAzulDoSnapshot({ contaAzul: { ...ca, itens: [...ca.itens].reverse() } });
    expect(a).not.toBeNull();
    expect(a).toBe(b);
    expect(assinaturaContaAzulDoSnapshot({ contaAzul: { ...ca, valorLiquido: 51 } })).not.toBe(a);
    expect(
      assinaturaContaAzulDoSnapshot({ contaAzul: { ...ca, itens: [{ ...ca.itens[0]!, quantidade: 11 }, ca.itens[1]!] } }),
    ).not.toBe(a);
  });

  it("snapshot do envio pelo FUP não tem assinatura (força a 1ª reavaliação)", () => {
    expect(assinaturaContaAzulDoSnapshot({ operacional: null, contaAzul: { origem: "envio_fup", modo: "VENDA" } })).toBeNull();
    expect(assinaturaContaAzulDoSnapshot(null)).toBeNull();
  });

  it("atualizar preserva envio (boleto), tolerância de data e operacional null", () => {
    const anterior = {
      toleranciaData: true,
      operacional: null,
      contaAzul: { origem: "envio_fup", modo: "VENDA", boleto: { id: "b1" } },
    };
    const novo = atualizarSnapshotComContaAzul(anterior, null, ca);
    expect(novo.envio).toEqual(anterior.contaAzul);
    expect(novo.contaAzul).toEqual(ca);
    expect(vinculoComToleranciaData(novo)).toBe(true);
    expect(pedidoCriadoAPartirDoContaAzul({ snapshotConciliacao: novo })).toBe(true);
    const deNovo = atualizarSnapshotComContaAzul(novo, null, { ...ca, valorLiquido: 60 });
    expect(deNovo.envio).toEqual(anterior.contaAzul);
  });
});

describe("avaliarClienteNaoAcumuladorPorDatas com vínculo em outro dia", () => {
  it("pedido vinculado conta no dia da venda — não vira 2 pendências", () => {
    const r = avaliarClienteNaoAcumuladorPorDatas({
      operacionais: [
        {
          dataEntrega: new Date("2026-12-22T00:00:00.000Z"),
          status: "ENTREGUE",
          pedidoContaAzulId: "v1",
          itens: [{ quantidade: 10 }],
        },
      ],
      vendas: [{ id: "v1", dataPedido: new Date("2026-12-21T00:00:00.000Z"), unidades: 10, valorLiquido: 30 }],
    });
    expect(r.status).toBe("ok");
  });

  it("sem vínculo continua comparando por dia", () => {
    const r = avaliarClienteNaoAcumuladorPorDatas({
      operacionais: [
        { dataEntrega: new Date("2026-12-22T00:00:00.000Z"), status: "ENTREGUE", pedidoContaAzulId: null, itens: [{ quantidade: 10 }] },
      ],
      vendas: [{ id: "v1", dataPedido: new Date("2026-12-21T00:00:00.000Z"), unidades: 10, valorLiquido: 30 }],
    });
    expect(r.status).not.toBe("ok");
  });
});
