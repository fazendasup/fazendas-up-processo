import { describe, expect, it } from "vitest";
import {
  ParametroInvalido,
  ROTAS_LEITURA_COMERCIAL,
  diaMeioDia,
  fimDiaSp,
  inicioDiaSp,
  serializarSeguro,
} from "./comercialLeituraRotas";
import { chaveErpValida, validarRotasSomenteLeitura } from "./comercialLeituraRoutes";
import { operacaoEhEscrita } from "./prismaSomenteLeitura";

function rota(caminho: string) {
  const r = ROTAS_LEITURA_COMERCIAL.find((x) => x.caminho === caminho);
  if (!r) throw new Error(`rota ${caminho} ausente`);
  return r;
}

describe("autenticação por ERP_API_KEY", () => {
  const chave = "segredo-de-teste-123";
  it("aceita Bearer e X-API-Key", () => {
    expect(chaveErpValida({ headers: { authorization: `Bearer ${chave}` } }, chave)).toBe(true);
    expect(chaveErpValida({ headers: { "x-api-key": chave } }, chave)).toBe(true);
  });
  it("recusa chave errada, ausente ou servidor sem chave", () => {
    expect(chaveErpValida({ headers: { authorization: "Bearer outra" } }, chave)).toBe(false);
    expect(chaveErpValida({ headers: {} }, chave)).toBe(false);
    expect(chaveErpValida({ headers: { authorization: `Bearer ${chave}` } }, undefined)).toBe(false);
    expect(chaveErpValida({ headers: { authorization: "Bearer " } }, "")).toBe(false);
  });
});

describe("somente leitura", () => {
  it("toda rota aponta para uma query do comercial", () => {
    expect(() => validarRotasSomenteLeitura()).not.toThrow();
  });
  it("recusa mutação e procedimento fora do comercial", () => {
    const base = { pagina: "x", descricao: "x", parametros: [], entrada: () => undefined };
    expect(() =>
      validarRotasSomenteLeitura([{ ...base, caminho: "/x", procedimento: "comercial.pedidos.salvarPedido" }]),
    ).toThrow(/não é consulta/);
    expect(() => validarRotasSomenteLeitura([{ ...base, caminho: "/x", procedimento: "users.list" }])).toThrow(
      /fora do comercial/,
    );
  });
  it("GET continua somente leitura; edição fica em /acoes com a mesma chave", () => {
    expect(ROTAS_LEITURA_COMERCIAL.every((r) => r.procedimento.startsWith("comercial."))).toBe(true);
  });
  it("não expõe conciliação com reparo, configurações nem integrações", () => {
    const procs = ROTAS_LEITURA_COMERCIAL.map((r) => r.procedimento);
    expect(procs).not.toContain("comercial.pedidos.conciliacaoPainel");
    expect(procs).not.toContain("comercial.pedidos.statusSemana");
    expect(procs.some((p) => p.startsWith("comercial.configuracoes"))).toBe(false);
    expect(procs.some((p) => p.startsWith("comercial.integracoes"))).toBe(false);
    expect(new Set(ROTAS_LEITURA_COMERCIAL.map((r) => r.caminho)).size).toBe(ROTAS_LEITURA_COMERCIAL.length);
  });
});

describe("parâmetros", () => {
  it("dia segue a tela de Pedidos (meio-dia de Manaus)", () => {
    const entrada = rota("/pedidos/agenda").entrada({ query: { dia: "2026-12-23", cliente: "abc" }, params: {} }) as {
      dia: Date;
      contaAzulCustomerId: string;
    };
    expect(entrada.dia.toISOString()).toBe(diaMeioDia("2026-12-23").toISOString());
    expect(entrada.contaAzulCustomerId).toBe("abc");
    expect(entrada).not.toHaveProperty("busca");
  });

  it("período do painel usa início e fim do dia (America/Sao_Paulo)", () => {
    const entrada = rota("/painel/resumo").entrada({ query: { inicio: "2026-12-01", fim: "2026-12-23" }, params: {} }) as {
      inicio: Date;
      fim: Date;
    };
    expect(entrada.inicio.getTime()).toBe(inicioDiaSp("2026-12-01").getTime());
    expect(entrada.fim.getTime()).toBe(fimDiaSp("2026-12-23").getTime());
  });

  it("valida formato e obrigatórios", () => {
    expect(() => rota("/pedidos/agenda").entrada({ query: { dia: "23/12/2026" }, params: {} })).toThrow(ParametroInvalido);
    expect(() => rota("/painel/resumo").entrada({ query: { inicio: "2026-12-10", fim: "2026-12-01" }, params: {} })).toThrow(
      ParametroInvalido,
    );
    expect(() => rota("/pedidos/inadimplencia/resumo").entrada({ query: {}, params: {} })).toThrow(ParametroInvalido);
    expect(rota("/pedidos/inadimplencia/resumo").entrada({ query: { clientes: "a, b,a" }, params: {} })).toEqual({
      contaAzulCustomerIds: ["a", "b"],
    });
    expect(() => rota("/produtos").entrada({ query: { incluirInativos: "talvez" }, params: {} })).toThrow(ParametroInvalido);
  });

  it("inadimplentes não força atualização no Conta Azul", () => {
    expect(rota("/pedidos/inadimplentes").entrada({ query: { dia: "2026-12-23", forcarAtualizacao: "true" }, params: {} })).toEqual({
      dia: "2026-12-23",
    });
  });

  it("entregadores sem e-mail", () => {
    const pos = rota("/entregas/entregadores").pos!;
    expect(pos([{ id: "1", nome: "Ana", email: "ana@x.com", perfil: "LOGISTICA" }])).toEqual([
      { id: "1", nome: "Ana", perfil: "LOGISTICA" },
    ]);
  });
});

describe("Prisma somente leitura", () => {
  it("classifica escrita e leitura", () => {
    for (const op of ["create", "update", "updateMany", "upsert", "delete", "deleteMany", "$executeRaw", "$executeRawUnsafe"]) {
      expect(operacaoEhEscrita(op)).toBe(true);
    }
    for (const op of ["findMany", "findFirst", "findUnique", "count", "aggregate", "groupBy", "$queryRaw"]) {
      expect(operacaoEhEscrita(op)).toBe(false);
    }
    expect(operacaoEhEscrita("$queryRawUnsafe", ["UPDATE x SET a=1"])).toBe(true);
    expect(operacaoEhEscrita("$queryRawUnsafe", ["SELECT 1"])).toBe(false);
  });
});

describe("serialização segura", () => {
  it("remove senha, hash, token, secret e chaves em qualquer nível", () => {
    const saida = serializarSeguro({
      nome: "Cliente",
      senha: "x",
      usuario: { passwordHash: "h", accessToken: "t", perfil: "ADMIN" },
      rota: { rastreioToken: "abc", paradas: [{ clientSecret: "s", ordem: 1 }] },
      apiKey: "k",
    });
    expect(saida).toEqual({ nome: "Cliente", usuario: { perfil: "ADMIN" }, rota: { paradas: [{ ordem: 1 }] } });
  });

  it("converte Date, BigInt, Decimal e Map", () => {
    class Decimal {
      constructor(private v: number) {}
      toNumber() {
        return this.v;
      }
      toFixed() {
        return String(this.v);
      }
    }
    expect(
      serializarSeguro({
        d: new Date("2026-12-23T12:00:00Z"),
        b: BigInt(42),
        valor: new Decimal(12.5),
        m: new Map([["a", 1]]),
        f: () => 1,
      }),
    ).toEqual({ d: "2026-12-23T12:00:00.000Z", b: 42, valor: 12.5, m: { a: 1 } });
  });

  it("converte Decimal do Prisma sem protótipo ({ s, e, d })", async () => {
    const { Prisma } = await import("../comercial/generated/prisma");
    for (const v of ["12.5", "0.07", "-3", "1234567.891", "0", "35"]) {
      const plano = { ...new Prisma.Decimal(v) };
      expect(serializarSeguro({ preco: plano })).toEqual({ preco: Number(v) });
      expect(serializarSeguro({ preco: new Prisma.Decimal(v) })).toEqual({ preco: Number(v) });
    }
  });
});
