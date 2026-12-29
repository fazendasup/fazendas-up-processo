/**
 * Ciclo recorrente de 14 dias (dia 0 a dia 13) da água contínua.
 * O químico vale para o volume que circula (caixa principal + caixas conectadas).
 * Não tem data final: depois do dia 13 o dia 0 recomeça sozinho (cálculo pela âncora).
 */
import protocolo from "../docs/erp/ciclo_fases_14d_quimicos.json";

export const CICLO_RECORRENTE_DIAS = 14;
export const FUSO_CICLO_RECORRENTE = "America/Manaus";
/** Âncora inicial: 23/12/2026 = dia 0 = Infinito. */
export const ANCORA_INICIAL_CICLO_RECORRENTE = "2026-12-23";
export const UV_OFF_HORAS = 24;
export const PH_MIN = 5.8;
export const PH_MAX = 6.2;
/** Espera mínima entre a correção de pH e a confirmação / o próximo produto (10–15 min). */
export const ESPERA_CORRECAO_PH_MIN = 10;
/** A correção de pH é só orientação do dia por enquanto: sem registro e sem travar os produtos. */
export const EXIGIR_REGISTRO_CORRECAO_PH = false;

export type ProdutoQuimico = "infinito" | "cercobin" | "thyper" | "h2o2";
export type ProdutoCiclo = "hidroxido_potassio" | ProdutoQuimico;
export type RegraUvDia = "desligar" | "religar_apos_24h" | "ligado";

export const NOME_PRODUTO: Record<ProdutoCiclo, string> = {
  hidroxido_potassio: "Hidróxido de potássio",
  infinito: "Infinito",
  cercobin: "Cercobin",
  thyper: "Thyper",
  h2o2: "H₂O₂ 200V",
};

export const NOME_CORRECAO_PH = "Correção de pH";

export type DiaCalendario = {
  dia: number;
  /** Produto além da correção de pH (que entra todo dia, sempre antes). */
  produto: "infinito" | "cercobin" | "thyper" | null;
  uv: RegraUvDia;
  textoUv: string;
};

/** Thyper entra em todo dia livre: fora de Infinito/Cercobin, do dia seguinte e da véspera desses produtos. */
export const CALENDARIO_14D: readonly DiaCalendario[] = [
  { dia: 0, produto: "infinito", uv: "desligar", textoUv: "Desligar no momento da aplicação. Manter off 24 h." },
  { dia: 1, produto: null, uv: "religar_apos_24h", textoUv: "Religar somente se já passaram 24 h da aplicação do dia 0." },
  { dia: 2, produto: null, uv: "ligado", textoUv: "UV ligado" },
  { dia: 3, produto: "cercobin", uv: "desligar", textoUv: "Desligar no momento da aplicação. Manter off 24 h." },
  { dia: 4, produto: null, uv: "religar_apos_24h", textoUv: "Religar somente se já passaram 24 h da aplicação do dia 3." },
  { dia: 5, produto: "thyper", uv: "ligado", textoUv: "UV ligado" },
  { dia: 6, produto: null, uv: "ligado", textoUv: "UV ligado" },
  { dia: 7, produto: "infinito", uv: "desligar", textoUv: "Desligar no momento da aplicação. Manter off 24 h." },
  { dia: 8, produto: null, uv: "religar_apos_24h", textoUv: "Religar somente se já passaram 24 h da aplicação do dia 7." },
  { dia: 9, produto: "thyper", uv: "ligado", textoUv: "UV ligado" },
  { dia: 10, produto: "thyper", uv: "ligado", textoUv: "UV ligado" },
  { dia: 11, produto: "thyper", uv: "ligado", textoUv: "UV ligado" },
  { dia: 12, produto: "thyper", uv: "ligado", textoUv: "UV ligado" },
  { dia: 13, produto: null, uv: "ligado", textoUv: "UV ligado" },
];

/** Só Infinito e Cercobin desligam o UV. Thyper e hidróxido de potássio não. */
export function produtoDesligaUv(produto: ProdutoCiclo): boolean {
  return produto === "infinito" || produto === "cercobin";
}

function sistemico(produto: ProdutoCiclo): produto is "infinito" | "cercobin" {
  return produtoDesligaUv(produto);
}

function sanitizante(produto: ProdutoCiclo): produto is "thyper" | "h2o2" {
  return produto === "thyper" || produto === "h2o2";
}

// ---------- Datas (calendário de Manaus) ----------

export function ymdManaus(instante: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO_CICLO_RECORRENTE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instante);
}

export function somarDiasYmd(ymd: string, dias: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + dias)).toISOString().slice(0, 10);
}

export function diasEntreYmd(deYmd: string, ateYmd: string): number {
  const [y1, m1, d1] = deYmd.split("-").map(Number);
  const [y2, m2, d2] = ateYmd.split("-").map(Number);
  return Math.round((Date.UTC(y2!, m2! - 1, d2!) - Date.UTC(y1!, m1! - 1, d1!)) / 86_400_000);
}

/** Dia do ciclo (0–13) em `ymd`. Antes da âncora: null. */
export function diaDoCiclo(ancoraYmd: string, ymd: string): number | null {
  const diff = diasEntreYmd(ancoraYmd, ymd);
  if (diff < 0) return null;
  return diff % CICLO_RECORRENTE_DIAS;
}

/** Data do dia 0 do ciclo que contém `ymd`. */
export function inicioDoCicloYmd(ancoraYmd: string, ymd: string): string {
  const dia = diaDoCiclo(ancoraYmd, ymd) ?? 0;
  return somarDiasYmd(ymd, -dia);
}

/** 1 = primeiro ciclo a partir da âncora. */
export function numeroDoCiclo(ancoraYmd: string, ymd: string): number {
  const diff = diasEntreYmd(ancoraYmd, ymd);
  return diff < 0 ? 0 : Math.floor(diff / CICLO_RECORRENTE_DIAS) + 1;
}

export function calendarioDoDia(ancoraYmd: string, ymd: string): DiaCalendario | null {
  const dia = diaDoCiclo(ancoraYmd, ymd);
  return dia == null ? null : CALENDARIO_14D[dia]!;
}

export function timelineDoCiclo(ancoraYmd: string, hojeYmd: string) {
  const inicio = inicioDoCicloYmd(ancoraYmd, hojeYmd);
  return CALENDARIO_14D.map((item) => ({ ...item, ymd: somarDiasYmd(inicio, item.dia) }));
}

// ---------- Doses (referência do protocolo do sistema) ----------

type Variante = { litros: number } & Record<string, string | number>;

const VARIANTES = Object.values(protocolo.variantes) as Variante[];
const CHAVE_DOSE: Record<ProdutoQuimico, string> = {
  infinito: "infinito",
  cercobin: "cercobin",
  thyper: "thyper",
  h2o2: "h2o2",
};

function parseDose(texto: string): { valor: number; unidade: string } | null {
  const m = String(texto).trim().match(/^([\d.,]+)\s*(.*)$/);
  if (!m) return null;
  const valor = Number(m[1]!.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(valor) ? { valor, unidade: m[2]!.trim() } : null;
}

function formatarNumero(n: number): string {
  const arred = n >= 100 ? Math.round(n) : Math.round(n * 10) / 10;
  return arred.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

export type DoseCalculada = {
  texto: string;
  valor: number;
  unidade: string;
  referencia: string;
};

/**
 * Dose pelo volume, proporcional à variante de tanque do protocolo mais próxima
 * (310 / 500 / 3000 / 4500 L). Volume igual ao de uma variante devolve a dose dela.
 */
export function doseProdutoPorVolume(produto: ProdutoQuimico, volumeLitros: number): DoseCalculada | null {
  if (!Number.isFinite(volumeLitros) || volumeLitros <= 0) return null;
  const chave = CHAVE_DOSE[produto];
  const candidatas = VARIANTES.filter((v) => parseDose(String(v[chave] ?? "")));
  if (candidatas.length === 0) return null;
  const base = candidatas.reduce((melhor, v) =>
    Math.abs(Math.log(v.litros / volumeLitros)) < Math.abs(Math.log(melhor.litros / volumeLitros)) ? v : melhor,
  );
  const ref = parseDose(String(base[chave]))!;
  const valor = (ref.valor * volumeLitros) / base.litros;
  return {
    valor,
    unidade: ref.unidade,
    texto: `${formatarNumero(valor)} ${ref.unidade}`.trim(),
    referencia: `${base.litros.toLocaleString("pt-BR")} L = ${base[chave]}`,
  };
}

/** Caixas orientadas na aplicação: distribuir a dose por caixa acelera a circulação. */
export const CAIXAS_ORIENTACAO_L = [500, 1000] as const;

/** Parte da dose total que cabe a uma caixa (proporcional ao volume dela). */
export function doseDaCaixa(
  produto: ProdutoQuimico,
  volumeTotalLitros: number,
  volumeCaixaLitros: number,
): DoseCalculada | null {
  const total = doseProdutoPorVolume(produto, volumeTotalLitros);
  if (!total || !(volumeCaixaLitros > 0)) return null;
  const valor = (total.valor * volumeCaixaLitros) / volumeTotalLitros;
  return { ...total, valor, texto: `${formatarNumero(valor)} ${total.unidade}`.trim() };
}

export const REFERENCIA_CORRECAO_PH = {
  estoque: protocolo.koh.estoque,
  faixa: protocolo.ph,
  espera: "Esperar 10–15 min e confirmar pH 5,8–6,2.",
  aviso: protocolo.koh.aviso,
};

export function phNaFaixa(ph: number | null | undefined): boolean {
  return ph != null && Number.isFinite(ph) && ph >= PH_MIN && ph <= PH_MAX;
}

// ---------- Eventos e bloqueios ----------

export type EventoCiclo = {
  tipo: "correcao_ph" | "aplicacao" | "uv_religado" | string;
  produto?: string | null;
  dataHora: Date;
  phFinal?: number | null;
  phConfirmadoEm?: Date | null;
};

export type ResultadoValidacao =
  | { ok: true; avisos: string[] }
  | { ok: false; motivo: string; proximaJanela: string | null; avisos: string[] };

function ultimoYmd(eventos: EventoCiclo[], produtos: string[]): string | null {
  let ultimo: Date | null = null;
  for (const e of eventos) {
    if (e.tipo !== "aplicacao" || !e.produto || !produtos.includes(e.produto)) continue;
    if (!ultimo || e.dataHora > ultimo) ultimo = e.dataHora;
  }
  return ultimo ? ymdManaus(ultimo) : null;
}

function aplicadoNoDia(eventos: EventoCiclo[], produtos: string[], ymd: string): boolean {
  return eventos.some(
    (e) => e.tipo === "aplicacao" && !!e.produto && produtos.includes(e.produto) && ymdManaus(e.dataHora) === ymd,
  );
}

function fmtYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

export function fmtDataHoraManaus(instante: Date): { data: string; hora: string } {
  const data = new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO_CICLO_RECORRENTE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(instante);
  const hora = new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO_CICLO_RECORRENTE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(instante);
  return { data, hora };
}

/** Correção de pH estável hoje: pH confirmado na faixa, ≥10 min depois da dosagem. */
export function correcaoPhEstavelHoje(eventos: EventoCiclo[], agora: Date) {
  const hoje = ymdManaus(agora);
  const doDia = eventos
    .filter((e) => e.tipo === "correcao_ph" && ymdManaus(e.dataHora) === hoje)
    .sort((a, b) => b.dataHora.getTime() - a.dataHora.getTime());
  const ultima = doDia[0] ?? null;
  const liberaEm = ultima ? new Date(ultima.dataHora.getTime() + ESPERA_CORRECAO_PH_MIN * 60_000) : null;
  const estavel = Boolean(ultima && ultima.phConfirmadoEm && phNaFaixa(ultima.phFinal));
  return { ultima, liberaEm, estavel };
}

/**
 * Motor de bloqueios do ciclo. Recusa e mostra o motivo + a próxima janela.
 * `agora` é o horário da aplicação.
 */
export function validarAplicacao(input: {
  produto: ProdutoQuimico;
  agora: Date;
  ancoraYmd: string;
  eventos: EventoCiclo[];
  /** Exige o registro da correção de pH (desligado por enquanto). */
  exigirCorrecaoPh?: boolean;
}): ResultadoValidacao {
  const { produto, agora, ancoraYmd, eventos } = input;
  const exigirPh = input.exigirCorrecaoPh ?? EXIGIR_REGISTRO_CORRECAO_PH;
  const hoje = ymdManaus(agora);
  const avisos: string[] = [];
  const bloquear = (motivo: string, proximaJanelaYmd: string | null, textoJanela?: string): ResultadoValidacao => ({
    ok: false,
    motivo,
    proximaJanela: textoJanela ?? (proximaJanelaYmd ? `a partir de ${fmtYmd(proximaJanelaYmd)}` : null),
    avisos,
  });

  const ph = correcaoPhEstavelHoje(eventos, agora);
  if (exigirPh && !ph.ultima) {
    return bloquear(
      "Faça a correção de pH com hidróxido de potássio antes de qualquer outro produto.",
      null,
      "depois de registrar a correção de pH de hoje e confirmar pH 5,8–6,2",
    );
  }
  if (exigirPh && !ph.estavel) {
    const libera = ph.liberaEm && ph.liberaEm > agora ? fmtDataHoraManaus(ph.liberaEm) : null;
    return bloquear(
      "Correção de pH sem pH estável confirmado (5,8–6,2).",
      null,
      libera
        ? `confirmar o pH a partir das ${libera.hora} (10–15 min após a correção)`
        : "depois de confirmar pH 5,8–6,2 na correção de hoje",
    );
  }
  if (exigirPh && ph.liberaEm && agora < ph.liberaEm) {
    return bloquear(
      "Aguarde 10–15 min depois da correção de pH.",
      null,
      `a partir das ${fmtDataHoraManaus(ph.liberaEm).hora}`,
    );
  }

  const ontem = somarDiasYmd(hoje, -1);
  const amanha = somarDiasYmd(hoje, 1);

  if (sistemico(produto)) {
    const outro = produto === "infinito" ? "cercobin" : "infinito";
    if (aplicadoNoDia(eventos, [outro], hoje)) {
      return bloquear("Infinito e Cercobin no mesmo dia.", amanha);
    }
    if (aplicadoNoDia(eventos, ["thyper", "h2o2"], hoje)) {
      return bloquear(`Thyper no mesmo dia de ${NOME_PRODUTO[produto]}.`, amanha);
    }
    if (aplicadoNoDia(eventos, ["thyper", "h2o2"], ontem)) {
      return bloquear(`Thyper na véspera de ${NOME_PRODUTO[produto]}.`, amanha);
    }
    if (produto === "infinito") {
      const ultimoInfinito = ultimoYmd(eventos, ["infinito"]);
      if (ultimoInfinito && diasEntreYmd(ultimoInfinito, hoje) < 7) {
        return bloquear("Infinito antes de 7 dias após o Infinito anterior.", somarDiasYmd(ultimoInfinito, 7));
      }
    } else {
      const ultimoInfinito = ultimoYmd(eventos, ["infinito"]);
      if (ultimoInfinito && diasEntreYmd(ultimoInfinito, hoje) < 3) {
        return bloquear("Cercobin antes de 3 dias após Infinito.", somarDiasYmd(ultimoInfinito, 3));
      }
      const ultimoCercobin = ultimoYmd(eventos, ["cercobin"]);
      if (ultimoCercobin && diasEntreYmd(ultimoCercobin, hoje) < 14) {
        return bloquear("Cercobin antes de 14 dias após o Cercobin anterior.", somarDiasYmd(ultimoCercobin, 14));
      }
    }
  }

  if (sanitizante(produto)) {
    if (aplicadoNoDia(eventos, ["infinito", "cercobin"], hoje)) {
      return bloquear("Thyper no mesmo dia de Infinito ou Cercobin.", somarDiasYmd(hoje, 2));
    }
    if (aplicadoNoDia(eventos, ["infinito", "cercobin"], ontem)) {
      return bloquear("Thyper no dia seguinte de Infinito ou Cercobin.", amanha);
    }
    const doDiaSeguinte = calendarioDoDia(ancoraYmd, amanha);
    if (doDiaSeguinte && (doDiaSeguinte.produto === "infinito" || doDiaSeguinte.produto === "cercobin")) {
      return bloquear(
        `Thyper na véspera de ${NOME_PRODUTO[doDiaSeguinte.produto]} (amanhã é o dia ${doDiaSeguinte.dia} do ciclo).`,
        null,
        "no próximo dia de Thyper do calendário",
      );
    }
  }

  const previsto = calendarioDoDia(ancoraYmd, hoje);
  const produtoDoCalendario = produto === "h2o2" ? "thyper" : produto;
  if (previsto && previsto.produto !== produtoDoCalendario) {
    avisos.push(
      `Fora do calendário: hoje é o dia ${previsto.dia} do ciclo (${
        previsto.produto ? `previsto ${NOME_PRODUTO[previsto.produto]}` : "só correção de pH"
      }).`,
    );
  }
  return { ok: true, avisos };
}

// ---------- UV ----------

export type EstadoUv = {
  uvEstado: "ligado" | "desligado";
  uvOffInicio: Date | null;
  uvPodeLigarEm: Date | null;
  uvReligadoEm: Date | null;
};

export type AlertaUv = {
  nivel: "vermelho" | "verde" | "nenhum";
  estado: "LIGADO" | "DESLIGADO";
  podeLigar: boolean;
  mensagem: string | null;
  podeLigarEm: Date | null;
};

/** UV desligado na aplicação de Infinito/Cercobin; nova aplicação reinicia as 24 h. */
export function uvAposAplicacao(dataHora: Date): Omit<EstadoUv, "uvReligadoEm"> & { uvReligadoEm: null } {
  return {
    uvEstado: "desligado",
    uvOffInicio: dataHora,
    uvPodeLigarEm: new Date(dataHora.getTime() + UV_OFF_HORAS * 3_600_000),
    uvReligadoEm: null,
  };
}

export function mensagemDesligueUv(produto: "infinito" | "cercobin"): string {
  return `DESLIGUE O UV AGORA. ${NOME_PRODUTO[produto]} aplicado. UV fica desligado por 24 horas.`;
}

export function alertaUv(estado: EstadoUv, agora: Date): AlertaUv {
  if (estado.uvEstado !== "desligado" || !estado.uvPodeLigarEm) {
    return { nivel: "nenhum", estado: "LIGADO", podeLigar: false, mensagem: null, podeLigarEm: null };
  }
  if (agora < estado.uvPodeLigarEm) {
    const { data, hora } = fmtDataHoraManaus(estado.uvPodeLigarEm);
    return {
      nivel: "vermelho",
      estado: "DESLIGADO",
      podeLigar: false,
      mensagem: `UV DESLIGADO. Pode ligar somente em ${data} às ${hora}.`,
      podeLigarEm: estado.uvPodeLigarEm,
    };
  }
  return {
    nivel: "verde",
    estado: "DESLIGADO",
    podeLigar: true,
    mensagem: "Já passaram 24 h. PODE LIGAR O UV.",
    podeLigarEm: estado.uvPodeLigarEm,
  };
}

/** Bloqueia confirmar "UV ligado" antes de uv_pode_ligar_em. */
export function validarReligarUv(estado: EstadoUv, agora: Date): ResultadoValidacao {
  if (estado.uvEstado !== "desligado") return { ok: false, motivo: "O UV já está ligado.", proximaJanela: null, avisos: [] };
  if (estado.uvPodeLigarEm && agora < estado.uvPodeLigarEm) {
    const { data, hora } = fmtDataHoraManaus(estado.uvPodeLigarEm);
    return {
      ok: false,
      motivo: "Religar UV antes de 24 h.",
      proximaJanela: `em ${data} às ${hora}`,
      avisos: [],
    };
  }
  return { ok: true, avisos: [] };
}

// ---------- Tarefas do dia ----------

export type TarefaCicloDia = {
  chave: "correcao_ph" | "produto";
  titulo: string;
  produto: ProdutoCiclo;
  feita: boolean;
};

export function tarefasDoDia(input: { ancoraYmd: string; agora: Date; eventos: EventoCiclo[] }): TarefaCicloDia[] {
  const hoje = ymdManaus(input.agora);
  const dia = calendarioDoDia(input.ancoraYmd, hoje);
  if (!dia) return [];
  const ph = correcaoPhEstavelHoje(input.eventos, input.agora);
  const tarefas: TarefaCicloDia[] = [
    {
      chave: "correcao_ph",
      titulo: `${NOME_CORRECAO_PH} (hidróxido de potássio)`,
      produto: "hidroxido_potassio",
      feita: ph.estavel,
    },
  ];
  if (dia.produto) {
    const produtos = dia.produto === "thyper" ? ["thyper", "h2o2"] : [dia.produto];
    tarefas.push({
      chave: "produto",
      titulo: dia.produto === "thyper" ? "Thyper (ou H₂O₂ 200V)" : NOME_PRODUTO[dia.produto],
      produto: dia.produto,
      feita: aplicadoNoDia(input.eventos, produtos, hoje),
    });
  }
  return tarefas;
}
