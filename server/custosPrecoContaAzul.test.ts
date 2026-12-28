import { beforeEach, describe, expect, it, vi } from "vitest";
import { margemLiquidaNoPreco, precoComMargemIndividual, precoPorMetaCentavos } from "@shared/custosPrecoContaAzul";
import {
  consultarPrecoContaAzul, exigirProjetoComercial, publicarPrecoContaAzul, publicarPrecoInput,
} from "./custosPrecoContaAzul";

const mocks = vi.hoisted(() => ({
  get: vi.fn(), patch: vi.fn(), ficha: vi.fn(), calcular: vi.fn(),
  produto: vi.fn(), atualizar: vi.fn(), log: vi.fn(), credencial: vi.fn(),
}));
vi.mock("./comercial/db", () => {
  const tx = {
    produtoComercial: { findFirst: mocks.produto, updateMany: mocks.atualizar },
    $executeRaw: mocks.log,
  };
  return {
    getComercialPrisma: () => ({ ...tx, $transaction: (fn: (db: typeof tx) => unknown) => fn(tx) }),
  };
});
vi.mock("./comercial/env", () => ({ getComercialEnv: () => ({}) }));
vi.mock("./comercial/owner-projeto", () => ({ getComercialOwnerProjetoId: async () => 1 }));
vi.mock("./comercial/integrations/conta-azul/sync.service", () => ({
  ensureValidAccessToken: mocks.credencial,
}));
vi.mock("./comercial/integrations/conta-azul/conta-azul.client", () => ({
  createContaAzulHttp: () => "simulado", contaAzulGet: mocks.get, contaAzulPatch: mocks.patch,
}));
vi.mock("./custosProdutoDb", () => ({ getCustoProdutoFichaById: mocks.ficha }));
vi.mock("./custosProdutoResolver", () => ({ calcularFichaCompleta: mocks.calcular }));

const custo = {
  custoPorUnidade: 5.12, deducoesVenda: { impostoPct: 6, taxaPagamentoPorUnidade: 0.06 }, alertas: [],
};
const proposta = {
  fichaId: 42, produtoId: "p1", contaAzulId: "ca1", margemPct: 25, personalizada: true,
  anterior: 837, novo: 751,
};
const remoto = {
  id: "ca1", nome: "Alface", codigo_sku: "SKU1", ativo: true, estoque: { valor_venda: 8.37 },
};

describe("proposta de preço pela margem líquida", () => {
  it("substitui a geral só quando há margem individual e arredonda para cima", () => {
    expect(precoComMargemIndividual(custo, "20", "")).toEqual({
      personalizada: false, margemPct: 20, centavos: 700,
    });
    expect(precoComMargemIndividual(custo, "20", "25,00")).toEqual({
      personalizada: true, margemPct: 25, centavos: 751,
    });
    expect(precoComMargemIndividual(custo, "20", "30").centavos).toBe(810);
    expect(precoComMargemIndividual(custo, "20", "0").centavos).toBe(552);
    expect(publicarPrecoInput.safeParse({ ...proposta, margemPct: 27.55 }).success).toBe(true);
  });

  it("não substitui uma margem inválida pela geral nem publica estimativas incompletas", () => {
    for (const valor of ["94", "100", "-1", "27,502", "xyz"]) {
      expect(precoComMargemIndividual(custo, "20", valor).centavos).toBeNull();
    }
    expect(precoPorMetaCentavos({ ...custo, alertas: ["sem receita"] }, 20)).toBeNull();
    expect(precoPorMetaCentavos({ ...custo, deducoesVenda: null }, 20)).toBeNull();
    expect(precoPorMetaCentavos({ ...custo, custoPorUnidade: null }, 20)).toBeNull();
    expect(margemLiquidaNoPreco({ ...custo, deducoesVenda: null }, 8.37)).toBeNull();
    expect(margemLiquidaNoPreco(custo, null)).toBeNull();
    expect(margemLiquidaNoPreco(custo, 0)).toBeNull();
  });

  it("mostra a margem líquida atual do preço informado", () => {
    const imposto = 8.37 * 0.06;
    const margem = 8.37 - 5.12 - imposto - 0.06;
    expect(margemLiquidaNoPreco(custo, 8.37)).toBeCloseTo((margem / 8.37) * 100, 8);
    expect(margemLiquidaNoPreco(custo, 5)).toBeLessThan(0);
  });
});

describe("publicação no Conta Azul com integração simulada", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.ficha.mockResolvedValue({ id: 42, ativo: true, produtoComercialId: "p1" });
    mocks.calcular.mockResolvedValue(custo);
    mocks.produto.mockResolvedValue({ sku: "SKU1" });
    mocks.credencial.mockResolvedValue({ accessToken: "simulado" });
    mocks.atualizar.mockResolvedValue({ count: 1 });
    mocks.get.mockResolvedValue(remoto);
  });

  it("limita a integração ao projeto comercial ativo", async () => {
    await exigirProjetoComercial(1, true);
    await expect(exigirProjetoComercial(2, true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(exigirProjetoComercial(1, false)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("consulta o valor no estoque do produto sem gravar", async () => {
    expect(await consultarPrecoContaAzul(1, proposta)).toBe(837);
    expect(mocks.ficha).toHaveBeenCalledWith(1, 42);
    expect(mocks.get).toHaveBeenCalledWith("simulado", "/v1/produtos/ca1");
    expect(mocks.patch).not.toHaveBeenCalled();
    expect(mocks.log).not.toHaveBeenCalled();
  });

  it.each([
    { ativo: false }, { codigo_sku: "outro" }, { id: "outro" }, { estoque: {} },
    { formato: "VARIACAO" }, { estoque: { valor_venda: 8.38 } },
  ])("bloqueia mudança de preço ou cadastro divergente: %j", async alteracao => {
    mocks.get.mockResolvedValue({ ...remoto, ...alteracao });
    await expect(publicarPrecoContaAzul(1, 2, proposta)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(mocks.patch).not.toHaveBeenCalled();
    expect(mocks.atualizar).not.toHaveBeenCalled();
  });

  it("recusa vínculo alterado, custo desatualizado e preço arbitrário", async () => {
    mocks.produto.mockResolvedValueOnce(null);
    await expect(publicarPrecoContaAzul(1, 2, proposta)).rejects.toThrow(/vínculo/);
    mocks.calcular.mockResolvedValueOnce({ ...custo, custoPorUnidade: 6 });
    await expect(publicarPrecoContaAzul(1, 2, proposta)).rejects.toThrow(/custo/);
    await expect(publicarPrecoContaAzul(1, 2, { ...proposta, novo: 100 })).rejects.toThrow(/custo/);
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.patch).not.toHaveBeenCalled();
  });

  it("envia somente o preço-base e sincroniza após a releitura", async () => {
    mocks.get.mockResolvedValueOnce(remoto).mockResolvedValueOnce({ ...remoto, estoque: { valor_venda: 7.51 } });
    expect(await publicarPrecoContaAzul(1, 2, proposta)).toEqual({ alterado: true });
    expect(mocks.patch).toHaveBeenCalledWith("simulado", "/v1/produtos/ca1", { valor_venda: 7.51 }, 1);
    expect(mocks.get).toHaveBeenCalledTimes(2);
    expect(mocks.atualizar).toHaveBeenCalledWith({
      where: { id: "p1", contaAzulProdutoId: "ca1" }, data: { precoBase: 7.51 },
    });
    expect(mocks.log.mock.calls.at(-1)?.[0].join("")).toContain("estado='confirmado'");
  });

  it("não repete envio incerto nem grava no ERP sem confirmação remota", async () => {
    mocks.patch.mockRejectedValueOnce(new Error("timeout"));
    await expect(publicarPrecoContaAzul(1, 2, proposta)).rejects.toThrow(/não confirmado/);
    expect(mocks.patch).toHaveBeenCalledTimes(1);
    expect(mocks.get).toHaveBeenCalledTimes(2);
    expect(mocks.atualizar).not.toHaveBeenCalled();
  });

  it("registra a margem mesmo se o preço não precisa de alteração", async () => {
    mocks.get.mockResolvedValue({ ...remoto, estoque: { valor_venda: 7.51 } });
    expect(await publicarPrecoContaAzul(1, 2, { ...proposta, anterior: 751 })).toEqual({ alterado: false });
    expect(mocks.patch).not.toHaveBeenCalled();
    expect(mocks.log.mock.calls.at(-1)?.[0].join("")).toContain("estado='confirmado'");
  });
});
