/**
 * Fechamento de terceiros pelo acordo mensal.
 *
 * Valor da hora do mês = valor mensal fechado ÷ horas que deveriam ser trabalhadas no mês.
 * Segunda a sexta: 8h. Sábado: 4h. Domingo e dia sem expediente: 0h.
 * O almoço já sai das horas trabalhadas registradas; aqui só se multiplica pelo valor da hora.
 * Vale-transporte e alimentação ficam fora desta conta.
 */

import {
  calcularPagamentoDiaTerceiro,
  horaParaMinutos,
} from "./terceirosPagamento";

export const TERCEIROS_HORAS_DIA_UTIL = 8;
export const TERCEIROS_HORAS_SABADO = 4;
/** Presença a partir daqui cruza quase 24h e entra como registro suspeito. */
export const TERCEIROS_MINUTOS_SUSPEITO = 20 * 60;

export type QuinzenaTerceiros = 1 | 2;

export type PeriodoPagamentoTerceiros = {
  ano: number;
  mes: number;
  quinzena: QuinzenaTerceiros;
  inicio: string;
  fim: string;
  dataPagamento: string;
};

export type RegistroFechamentoTerceiros = {
  dataServico: string;
  horaEntrada: string;
  horaSaida: string;
  almocouNaEmpresaOverride?: boolean | null;
  descontaDescansoOverride?: boolean | null;
  minutosDescansoOverride?: number | null;
  pausaMinutosPadrao?: number | null;
  /** Dia já marcado como pago na baixa diária. */
  pago?: boolean;
};

export type AlertaFechamentoTerceiros = {
  tipo: "sem_registro" | "suspeito";
  data: string;
  texto: string;
};

export type ModeloPagamentoTerceiros = "acordo_mensal" | "regra_atual";

export function normalizarModeloPagamento(
  v: string | null | undefined,
): ModeloPagamentoTerceiros {
  return v === "acordo_mensal" ? "acordo_mensal" : "regra_atual";
}

export type FatiaMesAcordo = {
  ano: number;
  mes: number;
  inicio: string;
  fim: string;
  valorMensal: number | null;
  horasEsperadasMes: number;
  valorHora: number | null;
  horasTrabalhadas: number;
  valorHoras: number | null;
};

export type FechamentoPrestadorTerceiros = {
  modelo: ModeloPagamentoTerceiros;
  valorMensal: number | null;
  horasEsperadasMes: number | null;
  valorHora: number | null;
  horasEsperadasPeriodo: number;
  horasTrabalhadas: number;
  diferencaHoras: number;
  diasSemRegistro: string[];
  valorHoras: number | null;
  /** Só na regra atual: total diário já usado hoje, sem recalcular pelo acordo. */
  valorRegraAtual: number | null;
  valorAPagar: number | null;
  /** O que ainda falta pagar: só os dias ainda em aberto. */
  valorEmAberto: number | null;
  valorValeTransporte: number;
  valorAlimentacao: number;
  meses: FatiaMesAcordo[];
  alertas: AlertaFechamentoTerceiros[];
};

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function partesIso(iso: string): { ano: number; mes: number; dia: number } | null {
  const m = ISO.exec(iso.trim());
  if (!m) return null;
  return { ano: Number(m[1]), mes: Number(m[2]), dia: Number(m[3]) };
}

function isoDeUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${day}`;
}

function utcDeIso(iso: string): Date | null {
  const p = partesIso(iso);
  if (!p) return null;
  return new Date(Date.UTC(p.ano, p.mes - 1, p.dia));
}

export function ultimoDiaDoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

export function periodoPagamentoTerceiros(
  ano: number,
  mes: number,
  quinzena: QuinzenaTerceiros,
): PeriodoPagamentoTerceiros {
  const ultimo = ultimoDiaDoMes(ano, mes);
  const mm = String(mes).padStart(2, "0");
  if (quinzena === 1) {
    return {
      ano,
      mes,
      quinzena,
      inicio: `${ano}-${mm}-01`,
      fim: `${ano}-${mm}-15`,
      dataPagamento: `${ano}-${mm}-15`,
    };
  }
  const fim = `${ano}-${mm}-${String(ultimo).padStart(2, "0")}`;
  return {
    ano,
    mes,
    quinzena,
    inicio: `${ano}-${mm}-16`,
    fim,
    dataPagamento: fim,
  };
}

/** Quinzena que contém a data civil. */
export function quinzenaDaData(iso: string): QuinzenaTerceiros {
  const p = partesIso(iso);
  if (!p) return 1;
  return p.dia <= 15 ? 1 : 2;
}

export function cadaDiaIso(inicio: string, fim: string): string[] {
  const a = utcDeIso(inicio);
  const b = utcDeIso(fim);
  if (!a || !b || a.getTime() > b.getTime()) return [];
  const out: string[] = [];
  for (let t = a.getTime(); t <= b.getTime(); t += 24 * 60 * 60 * 1000) {
    out.push(isoDeUtc(new Date(t)));
  }
  return out;
}

export function horasEsperadasNoDia(
  iso: string,
  diasSemExpediente: ReadonlySet<string>,
): number {
  if (diasSemExpediente.has(iso)) return 0;
  const d = utcDeIso(iso);
  if (!d) return 0;
  const dow = d.getUTCDay();
  if (dow === 0) return 0;
  if (dow === 6) return TERCEIROS_HORAS_SABADO;
  return TERCEIROS_HORAS_DIA_UTIL;
}

export function horasEsperadasNoIntervalo(
  inicio: string,
  fim: string,
  diasSemExpediente: ReadonlySet<string>,
): number {
  return cadaDiaIso(inicio, fim).reduce(
    (soma, dia) => soma + horasEsperadasNoDia(dia, diasSemExpediente),
    0,
  );
}

export function horasEsperadasDoMes(
  ano: number,
  mes: number,
  diasSemExpediente: ReadonlySet<string>,
): number {
  const mm = String(mes).padStart(2, "0");
  const ultimo = String(ultimoDiaDoMes(ano, mes)).padStart(2, "0");
  return horasEsperadasNoIntervalo(
    `${ano}-${mm}-01`,
    `${ano}-${mm}-${ultimo}`,
    diasSemExpediente,
  );
}

export function valorHoraDoMes(
  valorMensal: number,
  horasEsperadasMes: number,
): number | null {
  if (!Number.isFinite(valorMensal) || valorMensal <= 0) return null;
  if (!Number.isFinite(horasEsperadasMes) || horasEsperadasMes <= 0) return null;
  return valorMensal / horasEsperadasMes;
}

/** Valor do dia no acordo: horas já sem almoço × hora do mês. Sem VT e sem alimentação. */
export function valorDiaDoAcordo(
  horasTrabalhadas: number,
  valorHora: number | null,
): number | null {
  if (valorHora == null || !Number.isFinite(horasTrabalhadas) || !Number.isFinite(valorHora)) {
    return null;
  }
  return round2(horasTrabalhadas * valorHora);
}

export function valorDasHorasDoAcordo(
  horasTrabalhadas: number,
  valorMensal: number,
  horasEsperadasMes: number,
): number | null {
  const hora = valorHoraDoMes(valorMensal, horasEsperadasMes);
  if (hora == null || !Number.isFinite(horasTrabalhadas)) return null;
  return round2(horasTrabalhadas * hora);
}

export function minutosPresenteRegistro(
  horaEntrada: string,
  horaSaida: string,
): number | null {
  const ent = horaParaMinutos(horaEntrada);
  const sai = horaParaMinutos(horaSaida);
  if (ent == null || sai == null || sai === ent) return null;
  return sai < ent ? 24 * 60 - ent + sai : sai - ent;
}

export function registroCruzaQuaseUmDia(
  horaEntrada: string,
  horaSaida: string,
): boolean {
  const min = minutosPresenteRegistro(horaEntrada, horaSaida);
  return min != null && min >= TERCEIROS_MINUTOS_SUSPEITO;
}

/**
 * Acordo vigente na data: o de maior vigência que já começou.
 * Vigência posterior não altera fechamento antigo.
 */
export function acordoVigenteEm<T extends { vigenciaInicio: string; valorMensal: number }>(
  acordos: T[],
  dataIso: string,
): T | null {
  const validos = acordos
    .filter((a) => a.vigenciaInicio <= dataIso && Number.isFinite(a.valorMensal) && a.valorMensal > 0)
    .sort((a, b) => a.vigenciaInicio.localeCompare(b.vigenciaInicio));
  return validos.at(-1) ?? null;
}

function mesesDoIntervalo(inicio: string, fim: string): Array<{ ano: number; mes: number; inicio: string; fim: string }> {
  const dias = cadaDiaIso(inicio, fim);
  const out: Array<{ ano: number; mes: number; inicio: string; fim: string }> = [];
  for (const dia of dias) {
    const p = partesIso(dia);
    if (!p) continue;
    const atual = out.at(-1);
    if (!atual || atual.ano !== p.ano || atual.mes !== p.mes) {
      out.push({ ano: p.ano, mes: p.mes, inicio: dia, fim: dia });
    } else {
      atual.fim = dia;
    }
  }
  return out;
}

export function fecharPrestadorPeriodo(input: {
  inicio: string;
  fim: string;
  modelo?: ModeloPagamentoTerceiros;
  valorMensal: number | null;
  /** Valor mensal vigente no primeiro dia de cada mês, quando o intervalo cruza meses. */
  valorMensalPorMes?: (ano: number, mes: number) => number | null;
  diasSemExpediente: ReadonlySet<string>;
  registros: RegistroFechamentoTerceiros[];
  diariaBase?: number | null;
  /** Dias depois desta data ainda não entram como falta de registro. */
  hojeIso?: string | null;
}): FechamentoPrestadorTerceiros {
  const modelo = input.modelo ?? "acordo_mensal";
  const horasEsperadasPeriodo = horasEsperadasNoIntervalo(
    input.inicio,
    input.fim,
    input.diasSemExpediente,
  );

  const porDia = new Map<string, RegistroFechamentoTerceiros>();
  for (const r of input.registros) {
    if (r.dataServico >= input.inicio && r.dataServico <= input.fim) {
      porDia.set(r.dataServico, r);
    }
  }

  let horasTrabalhadas = 0;
  let valorValeTransporte = 0;
  let valorAlimentacao = 0;
  let valorRegraAtual = 0;
  let valorEmAbertoRegra = 0;
  const horasPorDia = new Map<string, number>();
  const alertas: AlertaFechamentoTerceiros[] = [];

  for (const r of Array.from(porDia.values())) {
    const pag = calcularPagamentoDiaTerceiro({
      horaEntrada: r.horaEntrada,
      horaSaida: r.horaSaida,
      diariaBase: input.diariaBase,
      almocouNaEmpresaOverride: r.almocouNaEmpresaOverride,
      pausaMinutosPadrao: r.pausaMinutosPadrao,
      minutosDescansoOverride: r.minutosDescansoOverride,
      descontaDescansoOverride: r.descontaDescansoOverride,
    });
    if (!pag) continue;
    horasTrabalhadas += pag.horasTrabalhadas;
    horasPorDia.set(r.dataServico, pag.horasTrabalhadas);
    if (modelo !== "acordo_mensal") {
      valorValeTransporte += pag.valorValeTransporte;
      valorAlimentacao += pag.valorAlimentacao;
    }
    valorRegraAtual += pag.valorTotal;
    if (!r.pago) valorEmAbertoRegra += pag.valorTotal;
    if (registroCruzaQuaseUmDia(r.horaEntrada, r.horaSaida)) {
      alertas.push({
        tipo: "suspeito",
        data: r.dataServico,
        texto: `Registro de ${r.dataServico} cruza quase 24h (${r.horaEntrada}–${r.horaSaida}).`,
      });
    }
  }

  horasTrabalhadas = round2(horasTrabalhadas);
  const limiteFalta = input.hojeIso && input.hojeIso < input.fim ? input.hojeIso : input.fim;
  const diasSemRegistro =
    modelo === "acordo_mensal"
      ? cadaDiaIso(input.inicio, limiteFalta).filter(
          (dia) => horasEsperadasNoDia(dia, input.diasSemExpediente) > 0 && !porDia.has(dia),
        )
      : [];
  for (const dia of diasSemRegistro) {
    alertas.push({
      tipo: "sem_registro",
      data: dia,
      texto: `Dia ${dia} sem registro.`,
    });
  }

  const meses: FatiaMesAcordo[] = mesesDoIntervalo(input.inicio, input.fim).map((fatia) => {
    const horasEsperadasMes = horasEsperadasDoMes(fatia.ano, fatia.mes, input.diasSemExpediente);
    const valorMesBruto = input.valorMensalPorMes
      ? input.valorMensalPorMes(fatia.ano, fatia.mes)
      : input.valorMensal;
    const valorMes =
      valorMesBruto != null && Number.isFinite(valorMesBruto) && valorMesBruto > 0
        ? valorMesBruto
        : null;
    const horasMes = round2(
      cadaDiaIso(fatia.inicio, fatia.fim).reduce((s, dia) => s + (horasPorDia.get(dia) ?? 0), 0),
    );
    const hora = valorMes == null ? null : valorHoraDoMes(valorMes, horasEsperadasMes);
    return {
      ano: fatia.ano,
      mes: fatia.mes,
      inicio: fatia.inicio,
      fim: fatia.fim,
      valorMensal: valorMes,
      horasEsperadasMes,
      valorHora: hora == null ? null : round4(hora),
      horasTrabalhadas: horasMes,
      valorHoras: valorMes == null ? null : valorDasHorasDoAcordo(horasMes, valorMes, horasEsperadasMes),
    };
  });

  const umMes = meses.length === 1 ? meses[0] : null;
  const valorHorasAcordo =
    modelo !== "acordo_mensal" || meses.some((m) => m.valorHoras == null)
      ? null
      : round2(meses.reduce((s, m) => s + (m.valorHoras ?? 0), 0));
  const valorRegra = round2(valorRegraAtual);
  let valorEmAbertoAcordo = 0;
  let diasAcordo = 0;
  let diasPagosAcordo = 0;
  if (modelo === "acordo_mensal") {
    for (const r of Array.from(porDia.values())) {
      const horas = horasPorDia.get(r.dataServico);
      if (horas == null) continue;
      diasAcordo += 1;
      if (r.pago) {
        diasPagosAcordo += 1;
        continue;
      }
      const fatia = meses.find(
        (m) => r.dataServico >= m.inicio && r.dataServico <= m.fim,
      );
      valorEmAbertoAcordo += valorDiaDoAcordo(horas, fatia?.valorHora ?? null) ?? 0;
    }
  }
  const valorEmAberto =
    modelo === "acordo_mensal"
      ? valorHorasAcordo == null
        ? null
        : diasAcordo > 0 && diasPagosAcordo === diasAcordo
          ? 0
          : diasPagosAcordo === 0
            ? valorHorasAcordo
            : round2(valorEmAbertoAcordo)
      : round2(valorEmAbertoRegra);

  return {
    modelo,
    valorMensal: umMes?.valorMensal ?? null,
    horasEsperadasMes: umMes?.horasEsperadasMes ?? null,
    valorHora: umMes?.valorHora ?? null,
    horasEsperadasPeriodo,
    horasTrabalhadas,
    diferencaHoras: round2(horasTrabalhadas - horasEsperadasPeriodo),
    diasSemRegistro,
    valorHoras: modelo === "acordo_mensal" ? valorHorasAcordo : null,
    valorRegraAtual: modelo === "regra_atual" ? valorRegra : null,
    valorAPagar: modelo === "acordo_mensal" ? valorHorasAcordo : valorRegra,
    valorEmAberto,
    valorValeTransporte: round2(valorValeTransporte),
    valorAlimentacao: round2(valorAlimentacao),
    meses,
    alertas,
  };
}
