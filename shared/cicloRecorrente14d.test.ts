import { describe, expect, it } from "vitest";
import {
  ANCORA_INICIAL_CICLO_RECORRENTE as ANCORA,
  CALENDARIO_14D,
  alertaUv,
  diaDoCiclo,
  doseDaCaixa,
  doseProdutoPorVolume,
  inicioDoCicloYmd,
  mensagemDesligueUv,
  numeroDoCiclo,
  tarefasDoDia,
  timelineDoCiclo,
  uvAposAplicacao,
  validarAplicacao,
  validarReligarUv,
  type EventoCiclo,
} from "./cicloRecorrente14d";

/** Instante em Manaus (UTC-4). */
function manaus(ymd: string, hora = "08:00"): Date {
  return new Date(`${ymd}T${hora}:00-04:00`);
}

function dataDoDia(dia: number, ciclo = 0): string {
  const d = new Date(`${ANCORA}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dia + ciclo * 14);
  return d.toISOString().slice(0, 10);
}

function correcaoPh(ymd: string, hora = "07:00", ph = 6.0): EventoCiclo {
  const dataHora = manaus(ymd, hora);
  return { tipo: "correcao_ph", dataHora, phFinal: ph, phConfirmadoEm: new Date(dataHora.getTime() + 15 * 60_000) };
}

function aplicacao(produto: string, ymd: string, hora = "08:00"): EventoCiclo {
  return { tipo: "aplicacao", produto, dataHora: manaus(ymd, hora) };
}

describe("calendário de 14 dias", () => {
  it("segue exatamente a tabela", () => {
    expect(CALENDARIO_14D.map((d) => d.produto)).toEqual([
      "infinito", null, null, "cercobin", null, "thyper", null,
      "infinito", null, "thyper", "thyper", "thyper", "thyper", null,
    ]);
    const uvOff = CALENDARIO_14D.filter((d) => d.uv === "desligar").map((d) => d.dia);
    expect(uvOff).toEqual([0, 3, 7]);
    expect(CALENDARIO_14D.filter((d) => d.uv === "religar_apos_24h").map((d) => d.dia)).toEqual([1, 4, 8]);
    expect(CALENDARIO_14D[10]!.produto).toBe("thyper");
  });

  it("é recorrente: depois do dia 13 recomeça no dia 0, sem data final", () => {
    expect(diaDoCiclo(ANCORA, "2026-12-23")).toBe(0);
    expect(diaDoCiclo(ANCORA, "2027-01-05")).toBe(13);
    expect(diaDoCiclo(ANCORA, "2027-01-06")).toBe(0);
    expect(diaDoCiclo(ANCORA, "2027-01-13")).toBe(7);
    expect(diaDoCiclo(ANCORA, "2028-06-01")).not.toBeNull();
    expect(numeroDoCiclo(ANCORA, "2027-01-06")).toBe(2);
    expect(inicioDoCicloYmd(ANCORA, "2027-01-10")).toBe("2027-01-06");
    expect(diaDoCiclo(ANCORA, "2026-12-22")).toBeNull();
  });

  it("próximo Infinito cai 48 h depois do último Thyper (dia 12 → novo dia 0)", () => {
    const tl = timelineDoCiclo(ANCORA, "2027-01-01");
    expect(tl[12]!.produto).toBe("thyper");
    expect(diaDoCiclo(ANCORA, "2027-01-06")).toBe(0);
    expect(tl[12]!.ymd).toBe("2027-01-04");
  });
});

describe("doses pela referência do sistema", () => {
  it("volume igual a uma variante usa a dose dela", () => {
    expect(doseProdutoPorVolume("infinito", 3000)!.texto).toBe("210 ml");
    expect(doseProdutoPorVolume("cercobin", 500)!.texto).toBe("10 g");
    expect(doseProdutoPorVolume("thyper", 310)!.texto).toBe("6,2 ml");
    expect(doseProdutoPorVolume("h2o2", 3000)!.texto).toBe("9 ml");
  });
  it("outro volume escala da variante mais próxima", () => {
    expect(doseProdutoPorVolume("infinito", 10500)!.texto).toBe("735 ml");
    expect(doseProdutoPorVolume("thyper", 10500)!.texto).toBe("210 ml");
    expect(doseProdutoPorVolume("infinito", 0)).toBeNull();
  });
});

describe("dose por caixa", () => {
  it("5.500 L em circulação: 500 L e 1.000 L recebem a parte proporcional", () => {
    expect(doseProdutoPorVolume("infinito", 5500)!.texto).toBe("385 ml");
    expect(doseDaCaixa("infinito", 5500, 500)!.texto).toBe("35 ml");
    expect(doseDaCaixa("infinito", 5500, 1000)!.texto).toBe("70 ml");
    expect(doseDaCaixa("cercobin", 5500, 500)!.texto).toBe("10 g");
    expect(doseDaCaixa("cercobin", 5500, 1000)!.texto).toBe("20 g");
    expect(doseDaCaixa("thyper", 5500, 500)!.texto).toBe("10 ml");
    expect(doseDaCaixa("h2o2", 5500, 1000)!.texto).toBe("3 ml");
  });
});

describe("motor de bloqueios", () => {
  const dia0 = dataDoDia(0);

  it("sem correção de pH estável, bloqueia qualquer químico", () => {
    const r = validarAplicacao({ produto: "infinito", agora: manaus(dia0), ancoraYmd: ANCORA, eventos: [], exigirCorrecaoPh: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toMatch(/correção de pH/);

    const semConfirmar: EventoCiclo = { tipo: "correcao_ph", dataHora: manaus(dia0, "07:55") };
    const r2 = validarAplicacao({ produto: "infinito", agora: manaus(dia0, "07:58"), ancoraYmd: ANCORA, eventos: [semConfirmar], exigirCorrecaoPh: true });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.proximaJanela).toMatch(/08:05/);

    const foraDaFaixa = correcaoPh(dia0, "07:00", 6.5);
    expect(validarAplicacao({ produto: "infinito", agora: manaus(dia0), ancoraYmd: ANCORA, eventos: [foraDaFaixa], exigirCorrecaoPh: true }).ok).toBe(false);
  });

  it("por padrão a correção de pH não trava os produtos", () => {
    expect(validarAplicacao({ produto: "infinito", agora: manaus(dia0), ancoraYmd: ANCORA, eventos: [] }).ok).toBe(true);
  });

  it("dia 0 com pH estável libera o Infinito", () => {
    const r = validarAplicacao({ produto: "infinito", agora: manaus(dia0), ancoraYmd: ANCORA, eventos: [correcaoPh(dia0)] });
    expect(r).toEqual({ ok: true, avisos: [] });
  });

  it("Infinito e Cercobin no mesmo dia", () => {
    const eventos = [correcaoPh(dia0), aplicacao("infinito", dia0)];
    const r = validarAplicacao({ produto: "cercobin", agora: manaus(dia0, "10:00"), ancoraYmd: ANCORA, eventos });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toBe("Infinito e Cercobin no mesmo dia.");
  });

  it("Cercobin antes de 3 dias após Infinito, com próxima janela", () => {
    const d2 = dataDoDia(2);
    const r = validarAplicacao({
      produto: "cercobin",
      agora: manaus(d2),
      ancoraYmd: ANCORA,
      eventos: [aplicacao("infinito", dia0), correcaoPh(d2)],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.motivo).toBe("Cercobin antes de 3 dias após Infinito.");
      expect(r.proximaJanela).toBe("a partir de 26/12/2026");
    }
    const d3 = dataDoDia(3);
    expect(
      validarAplicacao({ produto: "cercobin", agora: manaus(d3), ancoraYmd: ANCORA, eventos: [aplicacao("infinito", dia0), correcaoPh(d3)] }).ok,
    ).toBe(true);
  });

  it("Infinito antes de 7 dias e Cercobin antes de 14 dias", () => {
    const d6 = dataDoDia(6);
    const r = validarAplicacao({ produto: "infinito", agora: manaus(d6), ancoraYmd: ANCORA, eventos: [aplicacao("infinito", dia0), correcaoPh(d6)] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.proximaJanela).toBe("a partir de 30/12/2026");

    const d10 = dataDoDia(10);
    const r2 = validarAplicacao({
      produto: "cercobin",
      agora: manaus(d10),
      ancoraYmd: ANCORA,
      eventos: [aplicacao("infinito", dataDoDia(7)), aplicacao("cercobin", dataDoDia(3)), correcaoPh(d10)],
    });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.motivo).toBe("Cercobin antes de 14 dias após o Cercobin anterior.");
  });

  it("Thyper: mesmo dia, dia seguinte e véspera de Infinito/Cercobin", () => {
    const mesmoDia = validarAplicacao({
      produto: "thyper",
      agora: manaus(dia0, "10:00"),
      ancoraYmd: ANCORA,
      eventos: [correcaoPh(dia0), aplicacao("infinito", dia0)],
    });
    expect(mesmoDia.ok).toBe(false);

    const d1 = dataDoDia(1);
    const diaSeguinte = validarAplicacao({ produto: "thyper", agora: manaus(d1), ancoraYmd: ANCORA, eventos: [aplicacao("infinito", dia0), correcaoPh(d1)] });
    expect(diaSeguinte.ok).toBe(false);
    if (!diaSeguinte.ok) expect(diaSeguinte.motivo).toBe("Thyper no dia seguinte de Infinito ou Cercobin.");

    const d6 = dataDoDia(6);
    const vespera = validarAplicacao({ produto: "h2o2", agora: manaus(d6), ancoraYmd: ANCORA, eventos: [correcaoPh(d6)] });
    expect(vespera.ok).toBe(false);
    if (!vespera.ok) expect(vespera.motivo).toMatch(/véspera de Infinito/);

    const vesperaCercobin = validarAplicacao({ produto: "thyper", agora: manaus(dataDoDia(2)), ancoraYmd: ANCORA, eventos: [correcaoPh(dataDoDia(2))] });
    expect(vesperaCercobin.ok).toBe(false);
  });

  it("Thyper nos dias livres 5, 9, 10, 11 e 12 passa; Infinito com Thyper na véspera bloqueia", () => {
    for (const dia of [5, 9, 10, 11, 12]) {
      const ymd = dataDoDia(dia);
      const eventos = [aplicacao("infinito", dataDoDia(0)), aplicacao("cercobin", dataDoDia(3)), aplicacao("infinito", dataDoDia(7)), correcaoPh(ymd)];
      expect(validarAplicacao({ produto: "thyper", agora: manaus(ymd), ancoraYmd: ANCORA, eventos }).ok).toBe(true);
    }
    const d7 = dataDoDia(7);
    const r = validarAplicacao({ produto: "infinito", agora: manaus(d7), ancoraYmd: ANCORA, eventos: [aplicacao("thyper", dataDoDia(6)), correcaoPh(d7)] });
    expect(r.ok).toBe(false);
  });

  it("fora do calendário vira aviso, não bloqueio", () => {
    const d9 = dataDoDia(9);
    const r = validarAplicacao({ produto: "infinito", agora: manaus(d9), ancoraYmd: ANCORA, eventos: [correcaoPh(d9)] });
    expect(r.ok).toBe(true);
    expect(r.avisos[0]).toMatch(/Fora do calendário/);
  });
});

describe("UV", () => {
  const aplicadoEm = manaus("2026-12-23", "08:30");

  it("Infinito/Cercobin desliga por 24 h e bloqueia religar antes", () => {
    expect(mensagemDesligueUv("infinito")).toBe("DESLIGUE O UV AGORA. Infinito aplicado. UV fica desligado por 24 horas.");
    const uv = uvAposAplicacao(aplicadoEm);
    expect(uv.uvPodeLigarEm!.getTime() - aplicadoEm.getTime()).toBe(24 * 3_600_000);

    const antes = alertaUv(uv, manaus("2026-12-24", "08:00"));
    expect(antes).toMatchObject({ nivel: "vermelho", estado: "DESLIGADO", podeLigar: false });
    expect(antes.mensagem).toBe("UV DESLIGADO. Pode ligar somente em 24/12/2026 às 08:30.");
    expect(validarReligarUv(uv, manaus("2026-12-24", "08:29")).ok).toBe(false);

    const depois = alertaUv(uv, manaus("2026-12-24", "08:30"));
    expect(depois).toMatchObject({ nivel: "verde", podeLigar: true, mensagem: "Já passaram 24 h. PODE LIGAR O UV." });
    expect(validarReligarUv(uv, manaus("2026-12-24", "08:30")).ok).toBe(true);
  });

  it("nova aplicação reinicia a contagem a partir da última", () => {
    const nova = uvAposAplicacao(manaus("2026-12-26", "09:00"));
    expect(alertaUv(nova, manaus("2026-12-27", "08:00")).mensagem).toBe("UV DESLIGADO. Pode ligar somente em 27/12/2026 às 09:00.");
  });

  it("ligado por padrão", () => {
    expect(alertaUv({ uvEstado: "ligado", uvOffInicio: null, uvPodeLigarEm: null, uvReligadoEm: null }, aplicadoEm).estado).toBe("LIGADO");
  });
});

describe("tarefas do dia", () => {
  it("correção de pH todo dia + produto do calendário", () => {
    const t0 = tarefasDoDia({ ancoraYmd: ANCORA, agora: manaus("2026-12-23"), eventos: [] });
    expect(t0.map((t) => t.produto)).toEqual(["hidroxido_potassio", "infinito"]);
    const t1 = tarefasDoDia({ ancoraYmd: ANCORA, agora: manaus("2026-12-24"), eventos: [] });
    expect(t1.map((t) => t.produto)).toEqual(["hidroxido_potassio"]);
    const t9 = tarefasDoDia({ ancoraYmd: ANCORA, agora: manaus("2027-01-01"), eventos: [] });
    expect(t9.map((t) => t.produto)).toEqual(["hidroxido_potassio", "thyper"]);
    const t6 = tarefasDoDia({ ancoraYmd: ANCORA, agora: manaus("2026-12-29"), eventos: [] });
    expect(t6.map((t) => t.produto)).toEqual(["hidroxido_potassio"]);
    const t5 = tarefasDoDia({
      ancoraYmd: ANCORA,
      agora: manaus("2026-12-28"),
      eventos: [correcaoPh("2026-12-28"), aplicacao("h2o2", "2026-12-28")],
    });
    expect(t5.every((t) => t.feita)).toBe(true);
    expect(JSON.stringify(t5)).not.toMatch(/KOH/);
  });
});
