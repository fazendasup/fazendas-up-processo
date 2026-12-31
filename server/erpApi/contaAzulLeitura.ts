/**
 * Consultas somente leitura do Conta Azul na API comercial /api/erp/v1.
 * Reaproveita o cliente HTTP, o refresh OAuth e o tratamento de erro da integração.
 * A única gravação possível é a renovação do token já feita pelo restante do ERP.
 */

import type { Express, Request, Response } from "express";
import type { AxiosInstance } from "axios";
import type { PrismaClient } from "../comercial/generated/prisma";
import { getComercialPrisma } from "../comercial/db";
import { getComercialEnv } from "../comercial/env";
import {
  contaAzulGet,
  createContaAzulHttp,
} from "../comercial/integrations/conta-azul/conta-azul.client";
import {
  CA_MAX_INTERVALO_DIAS,
  addDaysYmd,
  janelasContaAzul,
} from "../comercial/integrations/conta-azul/conta-azul-date-window";
import { ensureValidAccessToken } from "../comercial/integrations/conta-azul/sync.service";
import { extrairMetadadosVendaDetalhe } from "../comercial/lib/composicao-valor";
import { extrairIdEventoFinanceiro } from "../comercial/integrations/conta-azul/venda-outbound.service";
import { textoErroContaAzul } from "@shared/contaAzulErroUsuario";
import { ParametroInvalido, hojeYmd, serializarSeguro } from "./comercialLeituraRotas";
import {
  aplicarCobrancaNoTitulo,
  asRecord,
  diasAtraso,
  divergenciasItens,
  ehErroNaoEncontradoCa,
  idCobrancaDaParcela,
  listaDe,
  mapearClienteCa,
  mapearCobrancaCa,
  mapearItemDocumentoCa,
  mapearStatusBusca,
  mapearTituloCa,
  mensagemErroContaAzulLeitura,
  numeroOpcional,
  textoOpcional,
  tituloVencidoEmAberto,
  totalItensErp,
  ymdDe,
  type ClienteCaLeitura,
  type ItemDocumentoCa,
  type ItemErpConferencia,
  type TituloCaLeitura,
} from "./contaAzulLeituraMap";

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const TAMANHOS_PAGINA = [10, 20, 50, 100] as const;
const LIMITE_MAX_LISTA = 50;
const LIMITE_MAX_TITULOS = 20;

export type RotaLeituraContaAzul = {
  metodo: "GET";
  caminho: string;
  pagina: string;
  descricao: string;
  parametros: string[];
};

export const ROTAS_LEITURA_CONTA_AZUL: RotaLeituraContaAzul[] = [
  {
    metodo: "GET",
    caminho: "/conta-azul/clientes",
    pagina: "Conta Azul",
    descricao: "Clientes no Conta Azul (id, nome, documento, email e telefone quando existirem).",
    parametros: ["busca", "pagina", "limite"],
  },
  {
    metodo: "GET",
    caminho: "/conta-azul/clientes/:contaAzulCustomerId/titulos",
    pagina: "Conta Azul",
    descricao: "Títulos a receber do cliente no Conta Azul, com cobrança quando a API fornecer.",
    parametros: [":contaAzulCustomerId", "status", "vencimentoDe", "vencimentoAte", "pagina", "limite"],
  },
  {
    metodo: "GET",
    caminho: "/conta-azul/titulos/vencidos",
    pagina: "Conta Azul",
    descricao: "Títulos vencidos em aberto, com cliente, saldo, atraso, venda, NF e cobrança quando houver.",
    parametros: ["dataReferencia", "pagina", "limite"],
  },
  {
    metodo: "GET",
    caminho: "/conta-azul/vendas/:id",
    pagina: "Conta Azul",
    descricao: "Venda ou orçamento no Conta Azul: itens, parcelas, status e NF quando houver.",
    parametros: [":id"],
  },
  {
    metodo: "GET",
    caminho: "/conta-azul/pedidos/:pedidoId/conferencia",
    pagina: "Conta Azul",
    descricao: "Confere o pedido do ERP com o documento vinculado no Conta Azul. Sem vínculo, não adivinha.",
    parametros: [":pedidoId"],
  },
];

function texto(q: Record<string, unknown>, nome: string): string | undefined {
  const v = q[nome];
  const s = Array.isArray(v) ? v[0] : v;
  if (typeof s !== "string") return undefined;
  const t = s.trim();
  return t === "" ? undefined : t;
}

function inteiro(q: Record<string, unknown>, nome: string, padrao: number, max: number): number {
  const s = texto(q, nome);
  if (s == null) return padrao;
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1) throw new ParametroInvalido(`${nome} deve ser inteiro ≥ 1`);
  if (n > max) throw new ParametroInvalido(`${nome} máximo: ${max}`);
  return n;
}

function ymdOpcional(q: Record<string, unknown>, nome: string): string | undefined {
  const s = texto(q, nome);
  if (s == null) return undefined;
  if (!YMD.test(s)) throw new ParametroInvalido(`${nome} deve estar no formato AAAA-MM-DD`);
  return s;
}

function idParam(valor: string | undefined, nome: string): string {
  const id = valor?.trim() ?? "";
  if (!id) throw new ParametroInvalido(`Parâmetro obrigatório: ${nome}`);
  if (id.length > 80) throw new ParametroInvalido(`${nome} inválido`);
  return id;
}

function tamanhoPaginaCa(limite: number): number {
  return TAMANHOS_PAGINA.find((t) => t >= limite) ?? 100;
}

function paginar<T>(itens: T[], pagina: number, limite: number): { itens: T[]; pagina: number; limite: number; total: number } {
  const inicio = (pagina - 1) * limite;
  return { itens: itens.slice(inicio, inicio + limite), pagina, limite, total: itens.length };
}

async function httpCa(): Promise<AxiosInstance> {
  const env = getComercialEnv();
  const prisma = getComercialPrisma();
  const cred = await ensureValidAccessToken(prisma, env);
  if (!cred?.accessToken) {
    throw new Error("Conta Azul não conectado. Configure em Comercial → Configurações.");
  }
  return createContaAzulHttp(env, cred.accessToken);
}

async function getCa<T>(http: AxiosInstance, path: string): Promise<T> {
  return contaAzulGet<T>(http, path);
}

type BuscaReceber = { itens?: unknown[]; itens_totais?: number };

async function buscarReceber(http: AxiosInstance, qs: URLSearchParams): Promise<BuscaReceber> {
  const query = qs.toString();
  try {
    return await getCa<BuscaReceber>(http, `/v1/financeiro/eventos-financeiros/contas-a-receber/buscar?${query}`);
  } catch (e) {
    if (!ehErroNaoEncontradoCa(e)) throw e;
    return getCa<BuscaReceber>(http, `/v1/financeiro/contas-a-receber?${query}`);
  }
}

async function buscarReceberTodas(
  http: AxiosInstance,
  montar: (pagina: number, tamanho: number) => URLSearchParams,
): Promise<unknown[]> {
  const tamanho = 100;
  const porId = new Map<string, unknown>();
  for (let pagina = 1; pagina <= 20; pagina++) {
    const res = await buscarReceber(http, montar(pagina, tamanho));
    const batch = res.itens ?? [];
    for (const item of batch) {
      const id = textoOpcional(asRecord(item)?.id);
      if (id) porId.set(id, item);
    }
    if (batch.length < tamanho) break;
  }
  return Array.from(porId.values());
}

async function detalharParcela(http: AxiosInstance, id: string): Promise<unknown | null> {
  try {
    return await getCa<unknown>(http, `/v1/financeiro/eventos-financeiros/parcelas/${encodeURIComponent(id)}`);
  } catch {
    return null;
  }
}

async function lerCobranca(http: AxiosInstance, id: string): Promise<unknown | null> {
  try {
    return await getCa<unknown>(http, `/v1/financeiro/cobrancas/${encodeURIComponent(id)}`);
  } catch {
    try {
      return await getCa<unknown>(
        http,
        `/v1/financeiro/eventos-financeiros/contas-a-receber/cobranca/${encodeURIComponent(id)}`,
      );
    } catch {
      return null;
    }
  }
}

async function enriquecerTitulo(http: AxiosInstance, bruto: unknown): Promise<TituloCaLeitura | null> {
  let titulo = mapearTituloCa(bruto);
  if (!titulo) return null;
  const detalhe = await detalharParcela(http, titulo.id);
  if (detalhe) {
    titulo = mapearTituloCa({ ...(asRecord(bruto) ?? {}), ...(asRecord(detalhe) ?? {}), id: titulo.id }) ?? titulo;
  }
  const cobrancaRef = idCobrancaDaParcela(detalhe ?? bruto);
  if (!cobrancaRef.id) return titulo;
  const cobrancaRaw = await lerCobranca(http, cobrancaRef.id);
  if (!cobrancaRaw) return titulo;
  return aplicarCobrancaNoTitulo(titulo, mapearCobrancaCa(cobrancaRaw, cobrancaRef.tipo));
}

async function enriquecerPagina(http: AxiosInstance, brutos: unknown[]): Promise<TituloCaLeitura[]> {
  const saida: TituloCaLeitura[] = [];
  for (const bruto of brutos) {
    const titulo = await enriquecerTitulo(http, bruto);
    if (titulo) saida.push(titulo);
  }
  return saida;
}

export async function listarClientesContaAzul(query: Record<string, unknown>): Promise<{
  itens: ClienteCaLeitura[];
  pagina: number;
  limite: number;
  total: number | null;
}> {
  const pagina = inteiro(query, "pagina", 1, 10_000);
  const limite = inteiro(query, "limite", 20, LIMITE_MAX_LISTA);
  const busca = texto(query, "busca");
  const http = await httpCa();
  const qs = new URLSearchParams({
    pagina: String(pagina),
    tamanho_pagina: String(tamanhoPaginaCa(limite)),
    tipo_perfil: "Cliente",
    tipo_ordenacao: "NOME",
    ordem_ordenacao: "ASC",
  });
  if (busca) qs.set("busca", busca);
  const raw = await getCa<Record<string, unknown>>(http, `/v1/pessoas?${qs.toString()}`);
  const lista = Array.isArray(raw.items) ? raw.items : Array.isArray(raw.itens) ? raw.itens : Array.isArray(raw) ? raw : [];
  const itens = lista
    .map(mapearClienteCa)
    .filter((c): c is ClienteCaLeitura => c != null)
    .slice(0, limite);
  const total =
    numeroOpcional(raw.totalItems) ??
    numeroOpcional(raw.total_items) ??
    numeroOpcional(raw.total_itens) ??
    numeroOpcional(raw.itens_totais);
  return { itens, pagina, limite, total };
}

function janelaTitulos(query: Record<string, unknown>): { de: string; ate: string } {
  const hoje = hojeYmd();
  let de = ymdOpcional(query, "vencimentoDe");
  let ate = ymdOpcional(query, "vencimentoAte");
  if (!de && !ate) {
    de = addDaysYmd(hoje, -CA_MAX_INTERVALO_DIAS);
    ate = addDaysYmd(hoje, CA_MAX_INTERVALO_DIAS);
  } else if (de && !ate) {
    ate = addDaysYmd(de, CA_MAX_INTERVALO_DIAS);
  } else if (!de && ate) {
    de = addDaysYmd(ate, -CA_MAX_INTERVALO_DIAS);
  }
  if (!de || !ate) throw new ParametroInvalido("vencimentoDe e vencimentoAte inválidos");
  if (de > ate) throw new ParametroInvalido("vencimentoDe deve ser menor ou igual a vencimentoAte");
  return { de, ate };
}

export async function listarTitulosClienteContaAzul(
  contaAzulCustomerId: string,
  query: Record<string, unknown>,
): Promise<{
  contaAzulCustomerId: string;
  periodo: { vencimentoDe: string; vencimentoAte: string };
  itens: TituloCaLeitura[];
  pagina: number;
  limite: number;
  total: number;
}> {
  const id = idParam(contaAzulCustomerId, "contaAzulCustomerId");
  const pagina = inteiro(query, "pagina", 1, 10_000);
  const limite = inteiro(query, "limite", 10, LIMITE_MAX_TITULOS);
  let statusBusca: string | undefined;
  try {
    statusBusca = mapearStatusBusca(texto(query, "status"));
  } catch (e) {
    throw new ParametroInvalido(e instanceof Error ? e.message : "status inválido");
  }
  const periodo = janelaTitulos(query);
  const http = await httpCa();
  const brutos: unknown[] = [];
  const vistos = new Set<string>();
  for (const janela of janelasContaAzul(periodo.de, periodo.ate)) {
    const lote = await buscarReceberTodas(http, (pag, tamanho) => {
      const qs = new URLSearchParams({
        data_vencimento_de: janela.de,
        data_vencimento_ate: janela.ate,
        pagina: String(pag),
        tamanho_pagina: String(tamanho),
        ids_clientes: id,
      });
      if (statusBusca) qs.set("status", statusBusca);
      return qs;
    });
    for (const item of lote) {
      const tituloId = textoOpcional(asRecord(item)?.id);
      const clienteId = textoOpcional(asRecord(asRecord(item)?.cliente)?.id);
      if (!tituloId || vistos.has(tituloId)) continue;
      if (clienteId && clienteId !== id) continue;
      vistos.add(tituloId);
      brutos.push(item);
    }
  }
  brutos.sort((a, b) => String(ymdDe(asRecord(a)?.data_vencimento) ?? "").localeCompare(String(ymdDe(asRecord(b)?.data_vencimento) ?? "")));
  const paginaBruta = paginar(brutos, pagina, limite);
  const itens = await enriquecerPagina(http, paginaBruta.itens);
  return {
    contaAzulCustomerId: id,
    periodo: { vencimentoDe: periodo.de, vencimentoAte: periodo.ate },
    itens,
    pagina,
    limite,
    total: paginaBruta.total,
  };
}

export async function listarTitulosVencidosContaAzul(query: Record<string, unknown>): Promise<{
  dataReferencia: string;
  itens: Array<TituloCaLeitura & { diasAtraso: number }>;
  pagina: number;
  limite: number;
  total: number;
}> {
  const dataReferencia = ymdOpcional(query, "dataReferencia") ?? hojeYmd();
  const pagina = inteiro(query, "pagina", 1, 10_000);
  const limite = inteiro(query, "limite", 10, LIMITE_MAX_TITULOS);
  const ate = addDaysYmd(dataReferencia, -1);
  const de = addDaysYmd(ate, -CA_MAX_INTERVALO_DIAS);
  const http = await httpCa();
  const coletados = new Map<string, unknown>();

  const coletar = async (status?: string) => {
    const lote = await buscarReceberTodas(http, (pag, tamanho) => {
      const qs = new URLSearchParams({
        data_vencimento_de: de,
        data_vencimento_ate: ate,
        pagina: String(pag),
        tamanho_pagina: String(tamanho),
      });
      if (status) qs.set("status", status);
      return qs;
    });
    for (const item of lote) {
      const id = textoOpcional(asRecord(item)?.id);
      if (id) coletados.set(id, item);
    }
  };

  try {
    await coletar("ATRASADO");
    await coletar("EM_ABERTO");
    await coletar("RECEBIDO_PARCIAL");
  } catch (e) {
    if (coletados.size === 0) {
      await coletar();
    } else {
      throw e;
    }
  }

  const vencidos = Array.from(coletados.values())
    .map((raw) => mapearTituloCa(raw))
    .filter((t): t is TituloCaLeitura => t != null)
    .filter((t) => tituloVencidoEmAberto(t, dataReferencia))
    .sort((a, b) => String(a.vencimento ?? "").localeCompare(String(b.vencimento ?? "")));

  const paginaItens = paginar(vencidos, pagina, limite);
  const enriquecidos = await enriquecerPagina(
    http,
    paginaItens.itens.map((t) => coletados.get(t.id) ?? t),
  );
  return {
    dataReferencia,
    itens: enriquecidos.map((t) => ({ ...t, diasAtraso: diasAtraso(t.vencimento, dataReferencia) })),
    pagina,
    limite,
    total: paginaItens.total,
  };
}

async function itensDaVenda(http: AxiosInstance, vendaId: string): Promise<ItemDocumentoCa[]> {
  const itens: ItemDocumentoCa[] = [];
  for (let pagina = 1; pagina <= 20; pagina++) {
    const raw = await getCa<Record<string, unknown>>(
      http,
      `/v1/venda/${encodeURIComponent(vendaId)}/itens?pagina=${pagina}&tamanho_pagina=50`,
    );
    const lote = listaDe(raw.itens ?? raw.items)
      .map(mapearItemDocumentoCa)
      .filter((i): i is ItemDocumentoCa => i != null);
    itens.push(...lote);
    if (lote.length < 50) break;
  }
  return itens;
}

async function parcelasDoEvento(http: AxiosInstance, eventoId: string): Promise<unknown[]> {
  const raw = await getCa<unknown>(
    http,
    `/v1/financeiro/eventos-financeiros/${encodeURIComponent(eventoId)}/parcelas`,
  );
  if (Array.isArray(raw)) return raw;
  const o = asRecord(raw);
  return listaDe(o?.itens ?? o?.parcelas);
}

async function notaDaVenda(
  http: AxiosInstance,
  vendaId: string,
  dataDocumento: string | null,
): Promise<{ numero: string | null; tipo: string | null; status: string | null }> {
  const ancora = dataDocumento ?? hojeYmd();
  try {
    const qs = new URLSearchParams({
      data_inicial: ancora,
      data_final: addDaysYmd(ancora, 14),
      id_venda: vendaId,
      pagina: "1",
      tamanho_pagina: "10",
    });
    const raw = await getCa<Record<string, unknown>>(http, `/v1/notas-fiscais?${qs.toString()}`);
    const primeira = asRecord(listaDe(raw.itens ?? raw.items)[0]);
    if (!primeira) return { numero: null, tipo: null, status: null };
    return {
      numero: textoOpcional(primeira.numero_nota ?? primeira.numero),
      tipo: textoOpcional(primeira.tipo ?? primeira.tipo_nota) ?? "NFE",
      status: textoOpcional(primeira.status),
    };
  } catch {
    return { numero: null, tipo: null, status: null };
  }
}

function totalDocumento(metaLiquido: number | null, raw: Record<string, unknown> | null): number | null {
  if (metaLiquido != null) return metaLiquido;
  const venda = asRecord(raw?.venda) ?? raw;
  const composicao = asRecord(venda?.composicao_valor) ?? asRecord(venda?.composicao_de_valor) ?? asRecord(raw?.composicao_de_valor);
  return (
    numeroOpcional(composicao?.valor_liquido) ??
    numeroOpcional(venda?.valor_total) ??
    numeroOpcional(raw?.valor_total) ??
    numeroOpcional(raw?.total)
  );
}

async function titulosDoDocumento(http: AxiosInstance, detalhe: unknown): Promise<TituloCaLeitura[]> {
  const eventoId = extrairIdEventoFinanceiro(detalhe);
  if (!eventoId) return [];
  try {
    const parcelas = await parcelasDoEvento(http, eventoId);
    return enriquecerPagina(http, parcelas);
  } catch {
    return [];
  }
}

async function lerVenda(http: AxiosInstance, id: string): Promise<Record<string, unknown>> {
  return getCa<Record<string, unknown>>(http, `/v1/venda/${encodeURIComponent(id)}`);
}

async function lerOrcamento(http: AxiosInstance, id: string): Promise<Record<string, unknown>> {
  return getCa<Record<string, unknown>>(http, `/v1/orcamentos/${encodeURIComponent(id)}`);
}

export async function obterVendaOuOrcamentoContaAzul(idBruto: string): Promise<Record<string, unknown>> {
  const id = idParam(idBruto, "id");
  const http = await httpCa();
  let tipo: "VENDA" | "ORCAMENTO" = "VENDA";
  let detalhe: Record<string, unknown> | null = null;
  try {
    detalhe = await lerVenda(http, id);
  } catch (e) {
    if (!ehErroNaoEncontradoCa(e)) throw e;
    detalhe = await lerOrcamento(http, id);
    tipo = "ORCAMENTO";
  }

  if (tipo === "ORCAMENTO" || textoOpcional(detalhe.situacao)?.startsWith("ORCAMENTO")) {
    if (tipo !== "ORCAMENTO") {
      try {
        detalhe = await lerOrcamento(http, id);
        tipo = "ORCAMENTO";
      } catch {
        /* permanece como venda se o orçamento não existir */
      }
    }
  }

  if (tipo === "ORCAMENTO") {
    const itens = listaDe(detalhe.itens)
      .map(mapearItemDocumentoCa)
      .filter((i): i is ItemDocumentoCa => i != null);
    const composicao = asRecord(detalhe.composicao_de_valor);
    const total =
      numeroOpcional(composicao?.valor_liquido) ??
      numeroOpcional(detalhe.valor_total) ??
      (itens.length ? itens.reduce((s, i) => s + i.total, 0) : null);
    const clienteId = textoOpcional(detalhe.id_cliente);
    let cliente: ClienteCaLeitura | null = clienteId
      ? { id: clienteId, nome: null, documento: null, email: null, telefone: null }
      : null;
    if (clienteId) {
      try {
        const pessoa = await getCa<unknown>(http, `/v1/pessoas/${encodeURIComponent(clienteId)}`);
        cliente = mapearClienteCa(pessoa) ?? cliente;
      } catch {
        /* nome do cliente fica nulo se o cadastro não vier */
      }
    }
    return {
      id: textoOpcional(detalhe.id) ?? id,
      numero: textoOpcional(detalhe.numero),
      tipo: "ORCAMENTO",
      cliente,
      data: ymdDe(detalhe.data_orcamento),
      total,
      itens,
      parcelas: [],
      titulos: [],
      status: textoOpcional(detalhe.situacao),
      notaFiscal: null,
      limitacoes: [
        "Orçamento no Conta Azul não gera título a receber até virar venda.",
        "NF vinculada não vem no GET do orçamento.",
      ],
    };
  }

  const meta = extrairMetadadosVendaDetalhe(detalhe);
  const venda = asRecord(detalhe.venda) ?? detalhe;
  const clienteRaw = asRecord(detalhe.cliente);
  const cliente: ClienteCaLeitura | null = clienteRaw
    ? {
        id: textoOpcional(clienteRaw.uuid ?? clienteRaw.id) ?? "",
        nome: textoOpcional(clienteRaw.nome),
        documento: textoOpcional(clienteRaw.documento ?? clienteRaw.cpf_cnpj),
        email: textoOpcional(clienteRaw.email),
        telefone: textoOpcional(clienteRaw.telefone),
      }
    : null;
  if (cliente && !cliente.id) cliente.id = textoOpcional(venda.id_cliente) ?? "";
  const data = ymdDe(venda.data_compromisso ?? venda.data ?? detalhe.data);
  let itens: ItemDocumentoCa[] = [];
  try {
    itens = await itensDaVenda(http, id);
  } catch {
    itens = listaDe(venda.itens ?? detalhe.itens)
      .map(mapearItemDocumentoCa)
      .filter((i): i is ItemDocumentoCa => i != null);
  }
  const titulos = await titulosDoDocumento(http, detalhe);
  const nfParcela = titulos.find((t) => t.numeroNf);
  const nfApi = await notaDaVenda(http, id, data);
  const condicao = asRecord(venda.condicao_pagamento);
  const parcelasCondicao = listaDe(condicao?.parcelas).map((p) => {
    const o = asRecord(p) ?? {};
    return {
      numero: numeroOpcional(o.numero),
      valor: numeroOpcional(o.valor),
      vencimento: ymdDe(o.data_vencimento),
      descricao: textoOpcional(o.descricao),
    };
  });

  return {
    id: textoOpcional(venda.id) ?? id,
    numero: textoOpcional(venda.numero),
    tipo: textoOpcional(meta.tipoNegociacao) ?? "VENDA",
    cliente: cliente?.id ? cliente : cliente,
    data,
    total: totalDocumento(meta.composicao?.valorLiquido ?? null, detalhe),
    itens,
    parcelas: parcelasCondicao,
    titulos,
    status: meta.situacaoNome ?? meta.statusDocumento,
    formaPagamento: textoOpcional(condicao?.tipo_pagamento),
    notaFiscal:
      nfApi.numero || nfParcela?.numeroNf
        ? {
            numero: nfApi.numero ?? nfParcela?.numeroNf ?? null,
            tipo: nfApi.tipo ?? nfParcela?.tipoNf ?? null,
            status: nfApi.status,
          }
        : null,
  };
}

function decimalNumero(v: unknown): number | null {
  return numeroOpcional(v);
}

export async function conferirPedidoContaAzul(
  prisma: PrismaClient,
  pedidoIdBruto: string,
): Promise<Record<string, unknown>> {
  const pedidoId = idParam(pedidoIdBruto, "pedidoId");
  const pedido = await prisma.pedidoOperacional.findUnique({
    where: { id: pedidoId },
    include: {
      cliente: { select: { id: true, nome: true, externalId: true } },
      itens: { select: { produtoNome: true, quantidade: true, precoUnit: true } },
      pedidoContaAzul: { select: { id: true, externalId: true, numeroVenda: true, valorLiquido: true, valorTotal: true } },
    },
  });
  if (!pedido) {
    const err = new Error("Pedido do ERP não encontrado.");
    (err as Error & { status: number }).status = 404;
    throw err;
  }

  const itensErp: ItemErpConferencia[] = pedido.itens.map((item) => ({
    nome: item.produtoNome,
    quantidade: Number(item.quantidade),
    precoUnit: decimalNumero(item.precoUnit),
  }));
  const totalErpInfo = totalItensErp(itensErp);
  const vinculoId =
    textoOpcional(pedido.contaAzulEnvioExternalId) ?? textoOpcional(pedido.pedidoContaAzul?.externalId);

  const base = {
    pedidoErp: {
      id: pedido.id,
      dataEntrega: pedido.dataEntrega.toISOString(),
      tipoVenda: pedido.tipoVenda,
      status: pedido.status,
      statusEnvioContaAzul: pedido.statusEnvioContaAzul,
      enviadoContaAzulEm: pedido.enviadoContaAzulEm?.toISOString() ?? null,
      freteCortesia: pedido.freteCortesia,
    },
    cliente: {
      id: pedido.cliente?.id ?? null,
      nome: pedido.cliente?.nome ?? null,
      contaAzulCustomerId: pedido.contaAzulCustomerId,
    },
    totalErp: totalErpInfo.total,
    statusEnvioContaAzul: pedido.statusEnvioContaAzul,
  };

  if (!vinculoId) {
    return {
      ...base,
      vinculoRegistrado: false,
      mensagem: "Não há vínculo registrado entre este pedido do ERP e um documento no Conta Azul.",
      contaAzul: null,
      itensDivergentes: [],
      titulos: [],
      divergencias: ["Não há vínculo registrado. A conferência não procura documento por valor."],
    };
  }

  let documento: Record<string, unknown>;
  try {
    documento = await obterVendaOuOrcamentoContaAzul(vinculoId);
  } catch (e) {
    const { mensagem } = mensagemErroContaAzulLeitura(e);
    return {
      ...base,
      vinculoRegistrado: true,
      contaAzul: {
        id: vinculoId,
        numero: pedido.pedidoContaAzul?.numeroVenda ?? null,
        encontrado: false,
      },
      itensDivergentes: [],
      titulos: [],
      divergencias: [`Vínculo registrado (${vinculoId}), mas o documento não foi lido no Conta Azul: ${mensagem}`],
    };
  }

  const itensCa = (Array.isArray(documento.itens) ? documento.itens : []) as ItemDocumentoCa[];
  const { itensDivergentes, divergencias } = divergenciasItens(itensErp, itensCa);
  const totalCa = numeroOpcional(documento.total);
  if (totalErpInfo.incompleto) {
    divergencias.push("Pedido ERP sem preço em todos os itens; o total ERP ficou nulo.");
  } else if (totalErpInfo.total != null && totalCa != null && Math.abs(totalErpInfo.total - totalCa) > 0.05) {
    divergencias.push(`Total diferente: ERP ${totalErpInfo.total}, Conta Azul ${totalCa}.`);
  }
  const titulos = Array.isArray(documento.titulos) ? documento.titulos : [];
  if (documento.tipo !== "ORCAMENTO" && titulos.length === 0) {
    divergencias.push("A venda no Conta Azul ainda não expôs títulos a receber.");
  }

  return {
    ...base,
    vinculoRegistrado: true,
    contaAzul: {
      id: documento.id ?? vinculoId,
      numero: documento.numero ?? pedido.pedidoContaAzul?.numeroVenda ?? null,
      tipo: documento.tipo ?? null,
      total: totalCa,
      status: documento.status ?? null,
      notaFiscal: documento.notaFiscal ?? null,
      encontrado: true,
    },
    itensDivergentes,
    titulos,
    divergencias,
  };
}

function statusLocal(erro: unknown): number | null {
  if (erro && typeof erro === "object" && "status" in erro && typeof (erro as { status: unknown }).status === "number") {
    return (erro as { status: number }).status;
  }
  return null;
}

export function registrarRotasLeituraContaAzul(
  app: Express,
  prefixo: string,
  prismaLeitura: () => PrismaClient,
): void {
  const responder = (
    caminho: string,
    executar: (req: Request) => Promise<unknown>,
  ) => {
    app.get(`${prefixo}${caminho}`, async (req: Request, res: Response) => {
      const inicio = Date.now();
      try {
        const dados = serializarSeguro(await executar(req));
        res.json({ ok: true, rota: caminho, geradoEm: new Date().toISOString(), dados });
        console.log(`[ERP API] GET ${caminho} 200 ${Date.now() - inicio}ms`);
      } catch (e) {
        if (e instanceof ParametroInvalido) {
          res.status(400).json({ ok: false, rota: caminho, erro: e.message });
          return;
        }
        const local = statusLocal(e);
        if (local === 404) {
          res.status(404).json({ ok: false, rota: caminho, erro: e instanceof Error ? e.message : "Não encontrado." });
          return;
        }
        const ca = mensagemErroContaAzulLeitura(
          e instanceof Error ? new Error(textoErroContaAzul(e.message)) : e,
        );
        if (ca.status >= 500) console.error(`[ERP API] GET ${caminho} ${ca.status}`);
        res.status(ca.status).json({ ok: false, rota: caminho, erro: ca.mensagem });
      }
    });
  };

  responder("/conta-azul/clientes", (req) => listarClientesContaAzul(req.query as Record<string, unknown>));
  responder("/conta-azul/titulos/vencidos", (req) =>
    listarTitulosVencidosContaAzul(req.query as Record<string, unknown>),
  );
  responder("/conta-azul/clientes/:contaAzulCustomerId/titulos", (req) =>
    listarTitulosClienteContaAzul(String(req.params.contaAzulCustomerId ?? ""), req.query as Record<string, unknown>),
  );
  responder("/conta-azul/vendas/:id", (req) => obterVendaOuOrcamentoContaAzul(String(req.params.id ?? "")));
  responder("/conta-azul/pedidos/:pedidoId/conferencia", (req) =>
    conferirPedidoContaAzul(prismaLeitura(), String(req.params.pedidoId ?? "")),
  );
}
