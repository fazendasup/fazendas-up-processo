import { diaIsoAmericaSp } from "@shared/comercial/periodo-america-sp";
import { getComercialEnv } from "../env";
import { getComercialPrisma } from "../db";
import {
  contaAzulGet,
  createContaAzulHttp,
} from "../integrations/conta-azul/conta-azul.client";
import {
  CA_MAX_INTERVALO_DIAS,
  addDaysYmd,
  janelasContaAzul,
  limitarJanelaCa,
} from "../integrations/conta-azul/conta-azul-date-window";
import { ensureValidAccessToken } from "../integrations/conta-azul/sync.service";
import { logger } from "../lib/logger";
import { diasCorridosDeAtraso, passouCarenciaInadimplencia } from "./inadimplencia-carencia";

export type TituloReceberCa = {
  id: string;
  descricao: string;
  dataVencimento: string | null;
  dataPagamento: string | null;
  /** Data da venda / competência no Conta Azul */
  dataCompetencia: string | null;
  status: string;
  valorTotal: number;
  valorAberto: number;
  valorPago: number;
  clienteId: string | null;
  clienteNome: string | null;
  categoria: string | null;
  referencia: string | null;
  /** Código de referência / nº da venda no evento */
  numeroVenda: string | null;
  /** Número da NF quando o Conta Azul expõe `fatura` */
  numeroNf: string | null;
  tipoNf: string | null;
};

export type ResumoInadimplenciaCliente = {
  contaAzulCustomerId: string;
  inadimplente: boolean;
  quantidadeTitulos: number;
  valorEmAberto: number;
};

type ParcelaRaw = {
  id?: string;
  descricao?: string;
  data_vencimento?: string;
  data_pagamento?: string;
  data_competencia?: string;
  status?: string;
  total?: number;
  pago?: number;
  nao_pago?: number;
  cliente?: { id?: string; nome?: string };
  categorias?: Array<{ nome?: string }>;
  referencia?: string | { id?: string; origem?: string; revisao?: string };
  indice?: number;
  fatura?: { numero?: number | string; rps?: number; tipo_fatura?: string };
  evento?: {
    id?: string;
    data_competencia?: string;
    codigo_referencia?: string | number;
    referencia?: { id?: string; origem?: string };
  };
  codigo_referencia?: string | number;
};

type BuscaResponse = { itens?: ParcelaRaw[]; itens_totais?: number };

const CACHE_TTL_MS = 90_000;
let cacheAtrasados: { at: number; itens: TituloReceberCa[] } | null = null;

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function isoHoje(): string {
  return diaIsoAmericaSp(new Date());
}

function pickNumeroVenda(raw: ParcelaRaw): string | null {
  const candidatos = [
    raw.evento?.codigo_referencia,
    raw.codigo_referencia,
    typeof raw.referencia === "string" ? raw.referencia : raw.referencia?.id,
    raw.indice,
  ];
  for (const c of candidatos) {
    if (c == null) continue;
    const s = String(c).trim();
    if (s) return s;
  }
  return null;
}

function pickNf(raw: ParcelaRaw): { numeroNf: string | null; tipoNf: string | null } {
  const fatura = raw.fatura;
  if (!fatura) return { numeroNf: null, tipoNf: null };
  const numero =
    fatura.numero != null && String(fatura.numero).trim()
      ? String(fatura.numero).trim()
      : null;
  const tipo = fatura.tipo_fatura?.trim() || null;
  return { numeroNf: numero, tipoNf: tipo };
}

function mapParcela(raw: ParcelaRaw): TituloReceberCa | null {
  const id = String(raw.id ?? "").trim();
  if (!id) return null;
  const valorAberto = num(raw.nao_pago);
  const valorPago = num(raw.pago);
  const valorTotal = num(raw.total) || valorAberto + valorPago;
  const { numeroNf, tipoNf } = pickNf(raw);
  const dataCompetencia =
    raw.data_competencia?.slice(0, 10) ??
    raw.evento?.data_competencia?.slice(0, 10) ??
    null;
  const referenciaStr =
    typeof raw.referencia === "string"
      ? raw.referencia
      : raw.referencia?.id != null
        ? String(raw.referencia.id)
        : raw.indice != null
          ? String(raw.indice)
          : null;
  return {
    id,
    descricao: String(raw.descricao ?? "").trim() || "Sem descrição",
    dataVencimento: raw.data_vencimento?.slice(0, 10) ?? null,
    dataPagamento: raw.data_pagamento?.slice(0, 10) ?? null,
    dataCompetencia,
    status: String(raw.status ?? "").trim() || "DESCONHECIDO",
    valorTotal,
    valorAberto,
    valorPago,
    clienteId: raw.cliente?.id?.trim() || null,
    clienteNome: raw.cliente?.nome?.trim() || null,
    categoria: raw.categorias?.[0]?.nome?.trim() || null,
    referencia: referenciaStr,
    numeroVenda: pickNumeroVenda(raw),
    numeroNf,
    tipoNf,
  };
}

/** Detalhe da parcela (traz fatura/NF e código da venda quando a listagem não traz). */
async function enriquecerTituloComDetalheParcela(
  http: ReturnType<typeof createContaAzulHttp>,
  titulo: TituloReceberCa,
): Promise<TituloReceberCa> {
  if (titulo.numeroNf && titulo.dataCompetencia && titulo.numeroVenda) {
    return titulo;
  }
  try {
    const raw = await contaAzulGet<ParcelaRaw>(
      http,
      `/v1/financeiro/eventos-financeiros/parcelas/${encodeURIComponent(titulo.id)}`,
    );
    const detalhado = mapParcela({ ...raw, id: raw.id ?? titulo.id });
    if (!detalhado) return titulo;
    return {
      ...titulo,
      descricao: detalhado.descricao || titulo.descricao,
      dataCompetencia: detalhado.dataCompetencia ?? titulo.dataCompetencia,
      numeroVenda: detalhado.numeroVenda ?? titulo.numeroVenda,
      numeroNf: detalhado.numeroNf ?? titulo.numeroNf,
      tipoNf: detalhado.tipoNf ?? titulo.tipoNf,
      referencia: detalhado.referencia ?? titulo.referencia,
    };
  } catch (err) {
    logger.warn(
      { err, parcelaId: titulo.id },
      "Conta Azul: falha ao detalhar parcela para cobrança WhatsApp",
    );
    return titulo;
  }
}

function tituloEmAtraso(t: TituloReceberCa, hoje: string): boolean {
  if (t.valorAberto <= 0.009) return false;
  if (/ATRASADO/i.test(t.status)) return true;
  if (t.dataPagamento) return false;
  if (t.dataVencimento && t.dataVencimento < hoje) return true;
  return false;
}

async function httpCa() {
  const env = getComercialEnv();
  const prisma = getComercialPrisma();
  const cred = await ensureValidAccessToken(prisma, env);
  if (!cred?.accessToken) {
    throw new Error(
      "Conta Azul não conectado. Configure em Comercial → Configurações.",
    );
  }
  return createContaAzulHttp(env, cred.accessToken);
}

async function buscarReceberPaginas(
  http: ReturnType<typeof createContaAzulHttp>,
  buildQs: (pagina: number) => URLSearchParams,
): Promise<ParcelaRaw[]> {
  const path = "/v1/financeiro/eventos-financeiros/contas-a-receber/buscar";
  const porId = new Map<string, ParcelaRaw>();
  const tamanho = 200;
  for (let pagina = 1; pagina <= 40; pagina++) {
    const qs = buildQs(pagina);
    qs.set("pagina", String(pagina));
    qs.set("tamanho_pagina", String(tamanho));
    let res: BuscaResponse;
    try {
      res = await contaAzulGet<BuscaResponse>(http, `${path}?${qs.toString()}`);
    } catch (err) {
      if (pagina === 1) throw err;
      logger.warn({ err, pagina }, "Conta Azul: página de receber falhou");
      break;
    }
    const batch = res.itens ?? [];
    for (const it of batch) {
      if (it.id) porId.set(it.id, it);
    }
    if (batch.length < tamanho) break;
  }
  return Array.from(porId.values());
}

/** Títulos a receber em atraso (cache curto). */
export async function listarTitulosEmAtrasoCa(opts?: {
  forceRefresh?: boolean;
}): Promise<TituloReceberCa[]> {
  if (
    !opts?.forceRefresh &&
    cacheAtrasados &&
    Date.now() - cacheAtrasados.at < CACHE_TTL_MS
  ) {
    return cacheAtrasados.itens;
  }

  const http = await httpCa();
  const hoje = isoHoje();
  // Conta Azul limita o intervalo de vencimento a 365 dias (inclusive).
  const vencDe = addDaysYmd(hoje, -CA_MAX_INTERVALO_DIAS);

  let raw: ParcelaRaw[] = [];
  try {
    raw = await buscarReceberPaginas(http, () => {
      const qs = new URLSearchParams({
        data_vencimento_de: vencDe,
        data_vencimento_ate: hoje,
        status: "ATRASADO",
      });
      return qs;
    });
  } catch (err) {
    logger.warn(
      { err },
      "Conta Azul: busca ATRASADO falhou — tentando abertos por vencimento",
    );
    try {
      raw = await buscarReceberPaginas(http, () => {
        const qs = new URLSearchParams({
          data_vencimento_de: vencDe,
          data_vencimento_ate: hoje,
        });
        return qs;
      });
    } catch (err2) {
      logger.error(
        { err: err2 },
        "Conta Azul: listagem de títulos em atraso indisponível",
      );
      throw err2;
    }
  }

  const itens = raw
    .map(mapParcela)
    .filter((t): t is TituloReceberCa => t != null)
    .filter((t) => tituloEmAtraso(t, hoje))
    .sort((a, b) =>
      String(a.dataVencimento ?? "").localeCompare(String(b.dataVencimento ?? "")),
    );

  cacheAtrasados = { at: Date.now(), itens };
  return itens;
}

/**
 * Títulos em inadimplência: em atraso no Conta Azul E já além de 2 dias úteis do vencimento
 * (a baixa costuma ser feita até 1 dia útil depois do pagamento).
 */
export async function listarTitulosInadimplentesCa(opts?: {
  forceRefresh?: boolean;
}): Promise<TituloReceberCa[]> {
  const hoje = isoHoje();
  const atrasados = await listarTitulosEmAtrasoCa(opts);
  return atrasados.filter((t) => passouCarenciaInadimplencia(t.dataVencimento, hoje));
}

export type ClienteInadimplenteCa = {
  contaAzulCustomerId: string;
  clienteNome: string | null;
  quantidadeTitulos: number;
  valorEmAberto: number;
  /** Vencimento mais antigo em aberto (YYYY-MM-DD). */
  vencimentoMaisAntigo: string | null;
  diasAtraso: number;
};

/** Um registro por cliente com título inadimplente (já aplicada a carência). */
export async function listarClientesInadimplentesCa(opts?: {
  forceRefresh?: boolean;
}): Promise<ClienteInadimplenteCa[]> {
  const hoje = isoHoje();
  const titulos = await listarTitulosInadimplentesCa(opts);
  const porCliente = new Map<string, ClienteInadimplenteCa>();
  for (const t of titulos) {
    const cid = t.clienteId?.trim();
    if (!cid) continue;
    const cur =
      porCliente.get(cid) ??
      {
        contaAzulCustomerId: cid,
        clienteNome: t.clienteNome,
        quantidadeTitulos: 0,
        valorEmAberto: 0,
        vencimentoMaisAntigo: null,
        diasAtraso: 0,
      };
    cur.quantidadeTitulos += 1;
    cur.valorEmAberto += t.valorAberto;
    if (t.dataVencimento && (!cur.vencimentoMaisAntigo || t.dataVencimento < cur.vencimentoMaisAntigo)) {
      cur.vencimentoMaisAntigo = t.dataVencimento;
    }
    porCliente.set(cid, cur);
  }
  return Array.from(porCliente.values()).map((c) => ({
    ...c,
    valorEmAberto: Math.round(c.valorEmAberto * 100) / 100,
    diasAtraso: c.vencimentoMaisAntigo ? diasCorridosDeAtraso(c.vencimentoMaisAntigo, hoje) : 0,
  }));
}

export async function resumoInadimplenciaPorClientes(
  contaAzulCustomerIds: string[],
): Promise<ResumoInadimplenciaCliente[]> {
  const ids = Array.from(
    new Set(contaAzulCustomerIds.map((id) => id.trim()).filter(Boolean)),
  );
  if (ids.length === 0) return [];

  const atrasados = await listarTitulosInadimplentesCa();
  const idSet = new Set(ids);
  const porCliente = new Map<string, { qtd: number; valor: number }>();

  for (const t of atrasados) {
    const cid = t.clienteId?.trim();
    if (!cid || !idSet.has(cid)) continue;
    const cur = porCliente.get(cid) ?? { qtd: 0, valor: 0 };
    cur.qtd += 1;
    cur.valor += t.valorAberto;
    porCliente.set(cid, cur);
  }

  return ids.map((id) => {
    const cur = porCliente.get(id);
    return {
      contaAzulCustomerId: id,
      inadimplente: Boolean(cur && cur.qtd > 0),
      quantidadeTitulos: cur?.qtd ?? 0,
      valorEmAberto: Math.round((cur?.valor ?? 0) * 100) / 100,
    };
  });
}

export async function detalheInadimplenciaCliente(
  contaAzulCustomerId: string,
): Promise<{
  contaAzulCustomerId: string;
  clienteNome: string | null;
  telefoneWhatsapp: string | null;
  inadimplente: boolean;
  valorEmAberto: number;
  titulos: TituloReceberCa[];
}> {
  const id = contaAzulCustomerId.trim();
  const prisma = getComercialPrisma();
  const [atrasados, clienteDb] = await Promise.all([
    listarTitulosInadimplentesCa(),
    prisma.cliente.findUnique({
      where: { externalId: id },
      select: { nome: true, telefoneWhatsapp: true },
    }),
  ]);
  let titulos = atrasados.filter((t) => t.clienteId === id);

  // Enriquece até 8 títulos com NF / data da venda (detalhe da parcela no CA).
  if (titulos.length > 0) {
    const http = await httpCa();
    const alvo = titulos.slice(0, 8);
    const enriquecidos = await Promise.all(
      alvo.map((t) => enriquecerTituloComDetalheParcela(http, t)),
    );
    titulos = [...enriquecidos, ...titulos.slice(8)];
  }

  const valorEmAberto =
    Math.round(titulos.reduce((s, t) => s + t.valorAberto, 0) * 100) / 100;
  return {
    contaAzulCustomerId: id,
    clienteNome: clienteDb?.nome ?? titulos[0]?.clienteNome ?? null,
    telefoneWhatsapp: clienteDb?.telefoneWhatsapp?.trim() || null,
    inadimplente: titulos.length > 0,
    valorEmAberto,
    titulos,
  };
}

/** Extrato a receber só deste cliente (pago + em aberto) no período. */
export async function extratoReceberClienteCa(input: {
  contaAzulCustomerId: string;
  dataInicio: string;
  dataFim: string;
}): Promise<{
  contaAzulCustomerId: string;
  clienteNome: string | null;
  periodo: { inicio: string; fim: string };
  titulos: TituloReceberCa[];
  totais: {
    recebido: number;
    emAberto: number;
    emAtraso: number;
    total: number;
  };
}> {
  const id = input.contaAzulCustomerId.trim();
  const http = await httpCa();
  const hoje = isoHoje();
  const periodo = limitarJanelaCa(input.dataInicio, input.dataFim);

  // Conta Azul exige data_vencimento_* (máx. 365 dias) e permite filtrar pagamento.
  const porId = new Map<string, TituloReceberCa>();

  const coletar = async (buildQs: () => URLSearchParams) => {
    const raw = await buscarReceberPaginas(http, () => {
      const qs = buildQs();
      qs.append("ids_clientes", id);
      return qs;
    });
    for (const r of raw) {
      const t = mapParcela(r);
      if (!t) continue;
      if (t.clienteId && t.clienteId !== id) continue;
      porId.set(t.id, t);
    }
  };

  for (const janela of janelasContaAzul(periodo.de, periodo.ate)) {
    await coletar(
      () =>
        new URLSearchParams({
          data_vencimento_de: janela.de,
          data_vencimento_ate: janela.ate,
        }),
    );
  }

  // Baixas no período com vencimento fora: varre ±2 anos em fatias ≤364 dias.
  const vencAmploDe = addDaysYmd(periodo.de, -(CA_MAX_INTERVALO_DIAS * 2));
  const vencAmploAte = addDaysYmd(periodo.ate, CA_MAX_INTERVALO_DIAS * 2);
  for (const janela of janelasContaAzul(vencAmploDe, vencAmploAte)) {
    await coletar(
      () =>
        new URLSearchParams({
          data_vencimento_de: janela.de,
          data_vencimento_ate: janela.ate,
          data_pagamento_de: periodo.de,
          data_pagamento_ate: periodo.ate,
        }),
    );
  }

  const titulos = Array.from(porId.values()).sort((a, b) => {
    const da = a.dataPagamento || a.dataVencimento || "";
    const db = b.dataPagamento || b.dataVencimento || "";
    return da.localeCompare(db);
  });

  let recebido = 0;
  let emAberto = 0;
  let emAtraso = 0;
  for (const t of titulos) {
    recebido += t.valorPago;
    emAberto += t.valorAberto;
    if (tituloEmAtraso(t, hoje)) emAtraso += t.valorAberto;
  }

  return {
    contaAzulCustomerId: id,
    clienteNome: titulos[0]?.clienteNome ?? null,
    periodo: { inicio: periodo.de, fim: periodo.ate },
    titulos,
    totais: {
      recebido: Math.round(recebido * 100) / 100,
      emAberto: Math.round(emAberto * 100) / 100,
      emAtraso: Math.round(emAtraso * 100) / 100,
      total: Math.round((recebido + emAberto) * 100) / 100,
    },
  };
}
