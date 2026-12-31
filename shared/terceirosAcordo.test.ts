import { describe, expect, it } from "vitest";
import { calcularPagamentoDiaTerceiro } from "./terceirosPagamento";
import {
  acordoVigenteEm,
  fecharPrestadorPeriodo,
  horasEsperadasDoMes,
  periodoPagamentoTerceiros,
  registroCruzaQuaseUmDia,
  valorDasHorasDoAcordo,
  valorDiaDoAcordo,
  valorHoraDoMes,
} from "./terceirosAcordo";

const feriadoDez = new Set(["2026-12-25"]);

describe("horas esperadas do mês", () => {
  it("dezembro de 2026 sem 25/12 tem 192h", () => {
    expect(horasEsperadasDoMes(2026, 12, feriadoDez)).toBe(192);
  });

  it("sábado entra com 4h e domingo fica de fora", () => {
    // 05/12/2026 sábado, 06/12 domingo
    expect(horasEsperadasDoMes(2026, 12, new Set())).toBe(200);
  });

  it("feriado em dia útil tira as 8h", () => {
    expect(horasEsperadasDoMes(2026, 12, new Set(["2026-12-25"]))).toBe(192);
  });
});

describe("valor da hora e conferência de dezembro", () => {
  it("R$ 2.000 em 192h dá hora de R$ 10,4167", () => {
    expect(valorHoraDoMes(2000, 192)).toBeCloseTo(10.4167, 4);
  });

  it("confere as quatro pessoas de 14 a 31/12/2026", () => {
    expect(valorDasHorasDoAcordo(115.92, 2000, 192)).toBe(1207.5);
    expect(valorDasHorasDoAcordo(123.42, 2000, 192)).toBe(1285.63);
    expect(valorDasHorasDoAcordo(107.92, 2000, 192)).toBe(1124.17);
    expect(valorDasHorasDoAcordo(69.45, 2000, 192)).toBe(723.44);
  });

  it("o valor do dia no acordo é só a hora, sem VT", () => {
    expect(valorDiaDoAcordo(7.03, 2000 / 192)).toBe(73.23);
  });

  it("valor mensal diferente muda a hora e o pagamento", () => {
    expect(valorHoraDoMes(2500, 192)).toBeCloseTo(13.0208, 4);
    expect(valorDasHorasDoAcordo(115.92, 2500, 192)).toBe(1509.38);
  });
});

describe("fechamento do período", () => {
  const periodo = periodoPagamentoTerceiros(2026, 12, 2);

  it("hora a mais paga e hora a menos desconta, sem teto de meio salário", () => {
    const fechamento = fecharPrestadorPeriodo({
      inicio: periodo.inicio,
      fim: periodo.fim,
      valorMensal: 2000,
      diasSemExpediente: feriadoDez,
      registros: [
        {
          dataServico: "2026-12-16",
          horaEntrada: "07:00",
          horaSaida: "17:00",
          pausaMinutosPadrao: 60,
        },
      ],
      hojeIso: "2026-12-31",
    });
    // 07–17 = 10h presente − 1h = 9h. A hora a mais entra no valor, sem teto.
    expect(fechamento.horasTrabalhadas).toBe(9);
    expect(fechamento.valorHoras).toBe(valorDasHorasDoAcordo(9, 2000, 192));
    expect(fechamento.valorHoras!).toBeGreaterThan(valorDasHorasDoAcordo(8, 2000, 192)!);
  });

  it("hora a menos desconta no valor a pagar", () => {
    const fechamento = fecharPrestadorPeriodo({
      inicio: periodoPagamentoTerceiros(2026, 12, 1).inicio,
      fim: periodoPagamentoTerceiros(2026, 12, 1).fim,
      valorMensal: 2000,
      diasSemExpediente: feriadoDez,
      registros: [
        {
          dataServico: "2026-12-01",
          horaEntrada: "08:00",
          horaSaida: "12:00",
          minutosDescansoOverride: 0,
        },
      ],
      hojeIso: "2026-12-15",
    });
    expect(fechamento.horasTrabalhadas).toBe(4);
    expect(fechamento.diferencaHoras).toBeLessThan(0);
    expect(fechamento.valorHoras).toBe(valorDasHorasDoAcordo(4, 2000, 192));
    expect(fechamento.valorHoras!).toBeLessThan(1000);
  });

  it("dia útil sem registro gera alerta e não trava o valor", () => {
    const fechamento = fecharPrestadorPeriodo({
      inicio: periodo.inicio,
      fim: periodo.fim,
      valorMensal: 2000,
      diasSemExpediente: feriadoDez,
      registros: [],
      hojeIso: "2026-12-31",
    });
    expect(fechamento.diasSemRegistro).toContain("2026-12-16");
    expect(fechamento.diasSemRegistro).not.toContain("2026-12-25");
    expect(fechamento.diasSemRegistro).not.toContain("2026-12-20");
    expect(fechamento.alertas.some((a) => a.tipo === "sem_registro")).toBe(true);
    expect(fechamento.valorHoras).toBe(0);
  });

  it("no acordo o almoço é na empresa e não entra vale-transporte", () => {
    const fechamento = fecharPrestadorPeriodo({
      inicio: periodo.inicio,
      fim: periodo.fim,
      modelo: "acordo_mensal",
      valorMensal: 2000,
      diasSemExpediente: feriadoDez,
      registros: [
        {
          dataServico: "2026-12-16",
          horaEntrada: "13:00",
          horaSaida: "21:00",
          pausaMinutosPadrao: 60,
        },
      ],
      hojeIso: "2026-12-16",
    });
    expect(fechamento.valorValeTransporte).toBe(0);
    expect(fechamento.valorAlimentacao).toBe(0);
    expect(fechamento.valorHoras).toBe(
      valorDasHorasDoAcordo(fechamento.horasTrabalhadas, 2000, 192),
    );
  });

  it("na regra atual o vale-transporte e a alimentação continuam", () => {
    const fechamento = fecharPrestadorPeriodo({
      inicio: periodo.inicio,
      fim: periodo.fim,
      modelo: "regra_atual",
      valorMensal: null,
      diasSemExpediente: feriadoDez,
      registros: [
        {
          dataServico: "2026-12-16",
          horaEntrada: "13:00",
          horaSaida: "21:00",
          pausaMinutosPadrao: 60,
        },
      ],
      hojeIso: "2026-12-16",
    });
    expect(fechamento.valorValeTransporte).toBe(10);
    expect(fechamento.valorAlimentacao).toBe(25);
  });

  it("registro de quase 24h vira alerta suspeito", () => {
    expect(registroCruzaQuaseUmDia("07:00", "06:30")).toBe(true);
    expect(registroCruzaQuaseUmDia("07:00", "16:00")).toBe(false);
    const fechamento = fecharPrestadorPeriodo({
      inicio: periodo.inicio,
      fim: periodo.fim,
      valorMensal: 2000,
      diasSemExpediente: feriadoDez,
      registros: [
        {
          dataServico: "2026-12-16",
          horaEntrada: "07:00",
          horaSaida: "06:30",
        },
      ],
      hojeIso: "2026-12-16",
    });
    expect(fechamento.alertas.some((a) => a.tipo === "suspeito")).toBe(true);
    expect(fechamento.valorHoras).not.toBeNull();
  });
});

describe("vigência do acordo", () => {
  it("usa o valor vigente e ignora acordo futuro", () => {
    const acordos = [
      { vigenciaInicio: "2026-12-01", valorMensal: 2000 },
      { vigenciaInicio: "2027-01-01", valorMensal: 2200 },
    ];
    expect(acordoVigenteEm(acordos, "2026-12-16")?.valorMensal).toBe(2000);
    expect(acordoVigenteEm(acordos, "2027-01-01")?.valorMensal).toBe(2200);
    expect(acordoVigenteEm(acordos, "2026-11-30")).toBeNull();
  });
});

describe("período livre e modelo de pagamento", () => {
  it("período livre de 14 a 31/12 usa a hora de dezembro", () => {
    const fechamento = fecharPrestadorPeriodo({
      inicio: "2026-12-14",
      fim: "2026-12-31",
      modelo: "acordo_mensal",
      valorMensal: 2000,
      diasSemExpediente: feriadoDez,
      registros: [
        {
          dataServico: "2026-12-14",
          horaEntrada: "07:00",
          horaSaida: "16:00",
          pausaMinutosPadrao: 60,
        },
      ],
      hojeIso: "2026-12-31",
    });
    expect(fechamento.horasTrabalhadas).toBe(8);
    expect(fechamento.valorHora).toBe(10.4167);
    expect(fechamento.valorAPagar).toBe(valorDasHorasDoAcordo(8, 2000, 192));
  });

  it("período que cruza dois meses usa a hora de cada mês", () => {
    const horasJan = horasEsperadasDoMes(2027, 1, new Set());
    const fechamento = fecharPrestadorPeriodo({
      inicio: "2026-12-31",
      fim: "2027-01-02",
      modelo: "acordo_mensal",
      valorMensal: 2000,
      valorMensalPorMes: (ano, mes) => (ano === 2027 && mes === 1 ? 2200 : 2000),
      diasSemExpediente: feriadoDez,
      registros: [
        {
          dataServico: "2026-12-31",
          horaEntrada: "07:00",
          horaSaida: "16:00",
          minutosDescansoOverride: 0,
        },
        {
          dataServico: "2027-01-02",
          horaEntrada: "07:00",
          horaSaida: "12:00",
          minutosDescansoOverride: 0,
        },
      ],
      hojeIso: "2027-01-02",
    });
    const dez = valorDasHorasDoAcordo(9, 2000, 192)!;
    const jan = valorDasHorasDoAcordo(5, 2200, horasJan)!;
    expect(fechamento.meses).toHaveLength(2);
    expect(fechamento.valorAPagar).toBe(Math.round((dez + jan) * 100) / 100);
  });

  it("regra atual mantém o valor diário já calculado", () => {
    const dia = calcularPagamentoDiaTerceiro({
      horaEntrada: "07:00",
      horaSaida: "16:00",
      diariaBase: 116,
    })!;
    const fechamento = fecharPrestadorPeriodo({
      inicio: "2026-12-16",
      fim: "2026-12-16",
      modelo: "regra_atual",
      valorMensal: 2000,
      diariaBase: 116,
      diasSemExpediente: feriadoDez,
      registros: [
        {
          dataServico: "2026-12-16",
          horaEntrada: "07:00",
          horaSaida: "16:00",
        },
      ],
      hojeIso: "2026-12-16",
    });
    expect(fechamento.valorAPagar).toBe(dia.valorTotal);
    expect(fechamento.valorHoras).toBeNull();
    expect(fechamento.valorRegraAtual).toBe(126);
    expect(fechamento.valorEmAberto).toBe(126);
  });

  it("dia marcado como pago sai do em aberto e o total do período permanece", () => {
    const fechamento = fecharPrestadorPeriodo({
      inicio: "2026-12-16",
      fim: "2026-12-17",
      modelo: "regra_atual",
      valorMensal: null,
      diariaBase: 116,
      diasSemExpediente: feriadoDez,
      registros: [
        {
          dataServico: "2026-12-16",
          horaEntrada: "07:00",
          horaSaida: "16:00",
          pago: true,
        },
        {
          dataServico: "2026-12-17",
          horaEntrada: "07:00",
          horaSaida: "16:00",
        },
      ],
      hojeIso: "2026-12-17",
    });
    expect(fechamento.valorAPagar).toBe(252);
    expect(fechamento.valorEmAberto).toBe(126);
  });

  it("no acordo, dia pago reduz o em aberto e o total do período permanece", () => {
    const diaAberto = {
      dataServico: "2026-12-17",
      horaEntrada: "07:00",
      horaSaida: "16:00",
      pausaMinutosPadrao: 60,
    };
    const fechamento = fecharPrestadorPeriodo({
      inicio: "2026-12-16",
      fim: "2026-12-17",
      modelo: "acordo_mensal",
      valorMensal: 2000,
      diasSemExpediente: feriadoDez,
      registros: [
        {
          dataServico: "2026-12-16",
          horaEntrada: "07:00",
          horaSaida: "16:00",
          pausaMinutosPadrao: 60,
          pago: true,
        },
        diaAberto,
      ],
      hojeIso: "2026-12-17",
    });
    const valorDia = valorDiaDoAcordo(8, valorHoraDoMes(2000, 192));
    expect(fechamento.horasTrabalhadas).toBe(16);
    expect(fechamento.valorAPagar).toBe(valorDasHorasDoAcordo(16, 2000, 192));
    expect(fechamento.valorEmAberto).toBe(valorDia);
    expect(fechamento.valorEmAberto!).toBeLessThan(fechamento.valorAPagar!);
  });

  it("no acordo, sem dia pago o em aberto acompanha o total do período", () => {
    const fechamento = fecharPrestadorPeriodo({
      inicio: "2026-12-16",
      fim: "2026-12-16",
      modelo: "acordo_mensal",
      valorMensal: 2000,
      diasSemExpediente: feriadoDez,
      registros: [
        {
          dataServico: "2026-12-16",
          horaEntrada: "07:00",
          horaSaida: "16:00",
          pausaMinutosPadrao: 60,
        },
      ],
      hojeIso: "2026-12-16",
    });
    expect(fechamento.valorEmAberto).toBe(fechamento.valorAPagar);
  });

  it("no acordo, todos os dias pagos zeram o em aberto", () => {
    const fechamento = fecharPrestadorPeriodo({
      inicio: "2026-12-16",
      fim: "2026-12-16",
      modelo: "acordo_mensal",
      valorMensal: 2000,
      diasSemExpediente: feriadoDez,
      registros: [
        {
          dataServico: "2026-12-16",
          horaEntrada: "07:00",
          horaSaida: "16:00",
          pausaMinutosPadrao: 60,
          pago: true,
        },
      ],
      hojeIso: "2026-12-16",
    });
    expect(fechamento.valorAPagar).toBe(valorDasHorasDoAcordo(8, 2000, 192));
    expect(fechamento.valorEmAberto).toBe(0);
  });
});
