import { describe, expect, it } from "vitest";
import {
  dedupePlanosGerminacaoPorVariedadeDia,
  filtrarPlanosSomenteGerminacaoPlantio,
  isPlanoAtrasado,
  marcoAtualDoPlano,
} from "./planosPlantioOperacao";

function plano(status: string, datas: Partial<Record<string, string>> = {}) {
  return {
    status,
    dataInicioGerminacao: datas.germ ?? "2026-10-01",
    dataTransplantioMudas: datas.mudas ?? "2026-10-06",
    dataTransplantioVeg: datas.veg ?? "2026-10-20",
    dataTransplantioMat: datas.mat ?? "2026-11-10",
    dataColheitaPrevista: datas.colheita ?? "2026-12-08",
  };
}

const hoje = new Date(2026, 9, 11, 12, 0, 0);

describe("marcoAtualDoPlano", () => {
  it("lote planejado mostra só a germinação", () => {
    const marco = marcoAtualDoPlano(plano("planejado", { germ: "2026-10-15" }), hoje);
    expect(marco).toEqual({ tipo: "germinacao", ymd: "2026-10-15", atrasado: false });
  });

  it("germinação vencida fica em atraso", () => {
    const marco = marcoAtualDoPlano(plano("planejado", { germ: "2026-10-08" }), hoje);
    expect(marco?.tipo).toBe("germinacao");
    expect(marco?.atrasado).toBe(true);
    expect(isPlanoAtrasado(plano("planejado", { germ: "2026-10-08" }), hoje.getTime())).toBe(true);
  });

  it("em germinação o passo é o transplantio para mudas", () => {
    const marco = marcoAtualDoPlano(plano("em_germinacao", { mudas: "2026-10-09" }), hoje);
    expect(marco).toMatchObject({ tipo: "mudas", atrasado: true });
  });

  it("em produção segura a vegetativa vencida até a data da maturação", () => {
    const marco = marcoAtualDoPlano(
      plano("em_producao", { veg: "2026-10-08", mat: "2026-10-25" }),
      hoje,
    );
    expect(marco).toMatchObject({ tipo: "veg", atrasado: true });
  });

  it("em produção mostra a vegetativa futura quando ela ainda não venceu", () => {
    const marco = marcoAtualDoPlano(plano("em_producao", { veg: "2026-10-18" }), hoje);
    expect(marco).toEqual({ tipo: "veg", ymd: "2026-10-18", atrasado: false });
  });

  it("colhido sai do cronograma", () => {
    expect(marcoAtualDoPlano(plano("colhido"), hoje)).toBeNull();
    expect(isPlanoAtrasado(plano("colhido", { colheita: "2026-10-01" }), hoje.getTime())).toBe(false);
  });
});

describe("dedupePlanosGerminacaoPorVariedadeDia", () => {
  it("mantém só 1 planejado atrasado por variedade (o mais antigo)", () => {
    const lista = [
      { id: 2, variedadeId: 75, status: "planejado", dataInicioGerminacao: "2026-10-05" },
      { id: 1, variedadeId: 75, status: "planejado", dataInicioGerminacao: "2026-10-01" },
      { id: 3, variedadeId: 82, status: "planejado", dataInicioGerminacao: "2026-10-02" },
    ];
    const out = dedupePlanosGerminacaoPorVariedadeDia(lista, "2026-10-11");
    expect(out.map((p) => p.id).sort()).toEqual([1, 3]);
  });

  it("a fila do dia não cobra germinação vencida", () => {
    const lista = [
      { id: 20, variedadeId: 75, status: "planejado", dataInicioGerminacao: "2026-10-10" },
      { id: 21, variedadeId: 75, status: "planejado", dataInicioGerminacao: "2026-10-11" },
      { id: 22, variedadeId: 82, status: "planejado", dataInicioGerminacao: "2026-10-12" },
    ];
    expect(filtrarPlanosSomenteGerminacaoPlantio(lista, hoje).map((p) => p.id)).toEqual([21]);
  });

  it("no dia da germinação colapsa clones da mesma variedade", () => {
    const lista = [
      { id: 10, variedadeId: 75, status: "planejado", dataInicioGerminacao: "2026-10-11" },
      { id: 11, variedadeId: 75, status: "planejado", dataInicioGerminacao: "2026-10-11" },
    ];
    const out = filtrarPlanosSomenteGerminacaoPlantio(lista, hoje);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe(10);
  });
});
