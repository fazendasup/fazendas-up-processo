import { describe, expect, it } from "vitest";
import {
  colapsarEventosDuplicadosVariedadeFase,
  dateKeyLocal,
  eventosPorDia,
  type DiaEvento,
  type PlanoRow,
} from "./planejamentoCalendario";

function addDaysYmd(base: Date, days: number): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, 12, 0, 0, 0);
  return dateKeyLocal(d);
}

function plano(parcial: Partial<PlanoRow> & Pick<PlanoRow, "id" | "status">): PlanoRow {
  const hoje = new Date();
  hoje.setHours(12, 0, 0, 0);
  return {
    variedadeNome: "Alface",
    quantidadePlantas: 100,
    dataInicioGerminacao: addDaysYmd(hoje, 10),
    dataTransplantioMudas: addDaysYmd(hoje, 15),
    dataTransplantioVeg: addDaysYmd(hoje, 29),
    dataTransplantioMat: addDaysYmd(hoje, 50),
    dataColheitaPrevista: addDaysYmd(hoje, 78),
    ...parcial,
  };
}

describe("eventosPorDia somenteProximoMarco", () => {
  it("mostra só a germinação futura e esconde os marcos seguintes", () => {
    const hoje = new Date();
    hoje.setHours(12, 0, 0, 0);
    const germ = addDaysYmd(hoje, 10);
    const map = eventosPorDia(
      [plano({ id: 1, status: "planejado", dataInicioGerminacao: germ })],
      { somenteProximoMarco: true },
    );
    const dias = [...map.keys()];
    expect(dias).toEqual([germ]);
    expect(map.get(germ)?.map((e) => e.tipo)).toEqual(["germinacao"]);
  });

  it("lote atrasado aparece no dia de hoje", () => {
    const hoje = new Date();
    hoje.setHours(12, 0, 0, 0);
    const map = eventosPorDia(
      [plano({ id: 2, status: "planejado", dataInicioGerminacao: addDaysYmd(hoje, -30) })],
      { somenteProximoMarco: true },
    );
    const hojeKey = dateKeyLocal(hoje);
    expect(map.get(hojeKey)?.[0]?.atrasado).toBe(true);
    expect(map.get(hojeKey)?.[0]?.rotulo.startsWith("Em atraso")).toBe(true);
  });
});

describe("formatDatePlano via ymdLocalKey", () => {
  it("não desloca YYYY-MM-DD por fuso", async () => {
    const { formatDatePlano, ymdLocalKey } = await import("@shared/planosPlantioOperacao");
    expect(ymdLocalKey("2026-12-07")).toBe("2026-12-07");
    expect(formatDatePlano("2026-12-07")).toBe("07/12/26");
  });
});

describe("colapsarEventosDuplicadosVariedadeFase", () => {
  it("remove clones da mesma variedade/fase, mantém menor planoId e soma quantidades", () => {
    const evs: DiaEvento[] = [
      { id: "g-1", tipo: "germinacao", rotulo: "Germinar", variedade: "Brida", quantidade: 70, planoId: 1 },
      { id: "g-2", tipo: "germinacao", rotulo: "Germinar", variedade: "Brida", quantidade: 90, planoId: 2 },
      { id: "g-3", tipo: "germinacao", rotulo: "Germinar", variedade: "Crespa", quantidade: 100, planoId: 3 },
    ];
    const out = colapsarEventosDuplicadosVariedadeFase(evs);
    expect(out).toHaveLength(2);
    const brida = out.find((e) => e.variedade === "Brida");
    expect(brida?.quantidade).toBe(160);
    expect(brida?.planoId).toBe(1);
  });
});
