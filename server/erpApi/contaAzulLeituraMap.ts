/**
 * Mapeamento estável das respostas de leitura do Conta Azul para a API comercial.
 * Funções puras: sem HTTP, sem banco.
 */

import { diasEntreYmd } from "../comercial/integrations/conta-azul/conta-azul-date-window";

export type ClienteCaLeitura = {
  id: string;
  nome: string | null;
  documento: string | null;
  email: string | null;
  telefone: string | null;
};

export type CobrancaCaLeitura = {
  id: string | null;
  status: string | null;
  linkCobranca: string | null;
  linkBoleto: string | null;
  boletoPdf: null;
  linhaDigitavel: string | null;
};

export type TituloCaLeitura = {
  id: string;
  descricao: string | null;
  vendaId: string | null;
  origemVenda: string | null;
  numeroVenda: string | null;
  numeroNf: string | null;
  tipoNf: string | null;
  valorOriginal: number;
  valorPago: number;
  saldo: number;
  vencimento: string | null;
  dataPagamento: string | null;
  status: string | null;
  formaPagamento: string | null;
  clienteId: string | null;
  clienteNome: string | null;
  linkCobranca: string | null;
  linkBoleto: string | null;
  boletoPdf: null;
  linhaDigitavel: string | null;
  baixas: Array<{ data: string | null; valor: number | null }>;
};

export type ItemDocumentoCa = {
  id: string | null;
  nome: string;
  tipo: string | null;
  quantidade: number;
  valorUnitario: number;
  total: number;
};

export type ItemErpConferencia = {
  nome: string;
  quantidade: number;
  precoUnit: number | null;
};

const STATUS_BUSCA: Record<string, string> = {
  PENDENTE: "EM_ABERTO",
  EM_ABERTO: "EM_ABERTO",
  PENDING: "EM_ABERTO",
  QUITADO: "RECEBIDO",
  RECEBIDO: "RECEBIDO",
  PAGO: "RECEBIDO",
  ACQUITTED: "RECEBIDO",
  ATRASADO: "ATRASADO",
  OVERDUE: "ATRASADO",
  RECEBIDO_PARCIAL: "RECEBIDO_PARCIAL",
  PARCIAL: "RECEBIDO_PARCIAL",
  PARTIAL: "RECEBIDO_PARCIAL",
  RENEGOCIADO: "RENEGOCIADO",
  RENEGOTIATED: "RENEGOCIADO",
  PERDIDO: "PERDIDO",
  LOST: "PERDIDO",
  CANCELADO: "CANCELADO",
};

export function textoOpcional(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t : null;
}

export function numeroOpcional(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  if (v != null && typeof v === "object" && "toNumber" in (v as object)) {
    const n = Number((v as { toNumber: () => number }).toNumber());
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) ? n : null;
}

export function arredondar2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function ymdDe(v: unknown): string | null {
  const s = textoOpcional(v);
  if (!s) return null;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m?.[1] ?? null;
}

export function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

export function listaDe(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function mapearStatusBusca(status: string | undefined): string | undefined {
  if (!status) return undefined;
  const chave = status.trim().toUpperCase();
  const mapeado = STATUS_BUSCA[chave];
  if (!mapeado) {
    throw new Error(`status inválido: ${status}`);
  }
  if (mapeado === "CANCELADO") {
    throw new Error("status CANCELADO não é filtro da busca de contas a receber");
  }
  return mapeado;
}

export function mapearClienteCa(raw: unknown): ClienteCaLeitura | null {
  const o = asRecord(raw);
  if (!o) return null;
  const id = textoOpcional(o.id);
  if (!id) return null;
  return {
    id,
    nome: textoOpcional(o.nome),
    documento: textoOpcional(o.documento ?? o.cpfCnpj ?? o.cpf_cnpj),
    email: textoOpcional(o.email),
    telefone: textoOpcional(o.telefone ?? o.celular),
  };
}

function pickNumeroVenda(raw: Record<string, unknown>): string | null {
  const evento = asRecord(raw.evento);
  const referencia = raw.referencia;
  const refId =
    typeof referencia === "string"
      ? referencia
      : textoOpcional(asRecord(referencia)?.id);
  const candidatos = [evento?.codigo_referencia, raw.codigo_referencia, refId, raw.indice];
  for (const c of candidatos) {
    const s = textoOpcional(c);
    if (s) return s;
  }
  return null;
}

function pickNf(raw: Record<string, unknown>): { numeroNf: string | null; tipoNf: string | null } {
  const fatura = asRecord(raw.fatura);
  if (!fatura) return { numeroNf: null, tipoNf: null };
  return {
    numeroNf: textoOpcional(fatura.numero),
    tipoNf: textoOpcional(fatura.tipo_fatura),
  };
}

function pickVendaId(raw: Record<string, unknown>): { vendaId: string | null; origemVenda: string | null } {
  const evento = asRecord(raw.evento);
  const ref = asRecord(evento?.referencia) ?? asRecord(raw.referencia);
  const vendaId = textoOpcional(ref?.id);
  const origem = textoOpcional(ref?.origem);
  return { vendaId, origemVenda: origem };
}

function mapearBaixas(raw: unknown): Array<{ data: string | null; valor: number | null }> {
  return listaDe(raw)
    .map((item) => {
      const o = asRecord(item);
      if (!o) return null;
      return {
        data: ymdDe(o.data_pagamento ?? o.data ?? o.data_baixa),
        valor: numeroOpcional(o.valor ?? o.valor_pago ?? o.valor_liquido),
      };
    })
    .filter((b): b is { data: string | null; valor: number | null } => b != null);
}

export function cobrancaVazia(): CobrancaCaLeitura {
  return {
    id: null,
    status: null,
    linkCobranca: null,
    linkBoleto: null,
    boletoPdf: null,
    linhaDigitavel: null,
  };
}

export function mapearCobrancaCa(raw: unknown, tipoSolicitacao?: string | null): CobrancaCaLeitura {
  const o = asRecord(raw);
  if (!o) return cobrancaVazia();
  const url = textoOpcional(o.url ?? o.URL);
  const tipo = (tipoSolicitacao ?? textoOpcional(o.tipo) ?? "").toUpperCase();
  const ehBoleto = /BOLETO/.test(tipo) || Boolean(textoOpcional(o.linha_digitavel));
  return {
    id: textoOpcional(o.id),
    status: textoOpcional(o.status),
    linkCobranca: url,
    linkBoleto: ehBoleto ? url : null,
    boletoPdf: null,
    linhaDigitavel: textoOpcional(o.linha_digitavel),
  };
}

const STATUS_BOLETO_INUTIL = new Set([
  "CANCELADO",
  "INVALIDO",
  "EXPIRADO",
  "FALHA_EMISSAO",
  "FALHA_CANCELAR",
  "EM_CANCELAMENTO",
  "EXTORNADO",
]);

function boletoUtil(solicitacao: { id: string | null; tipo: string | null; status: string | null }): boolean {
  if (!solicitacao.id) return false;
  if (!/BOLETO/i.test(solicitacao.tipo ?? "")) return false;
  return !STATUS_BOLETO_INUTIL.has((solicitacao.status ?? "").toUpperCase());
}

export function idCobrancaDaParcela(detalhe: unknown): { id: string | null; tipo: string | null } {
  const o = asRecord(detalhe);
  if (!o) return { id: null, tipo: null };
  const solicitacoes = listaDe(o.solicitacoes_cobrancas).map((item) => {
    const s = asRecord(item) ?? {};
    return {
      id: textoOpcional(s.id),
      tipo: textoOpcional(s.tipo_solicitacao_cobranca ?? s.tipo),
      status: textoOpcional(s.status_solicitacao_cobranca ?? s.status),
    };
  });
  const autorizada = textoOpcional(o.id_boleto_bancario_autorizado);
  const viva = [...solicitacoes].reverse().find(boletoUtil);
  const ultima = textoOpcional(o.id_ultimo_solicitacao_cobranca);
  const ultimaOk = ultima
    ? solicitacoes.find((item) => item.id === ultima && boletoUtil(item))?.id ?? null
    : null;
  const id = autorizada ?? viva?.id ?? ultimaOk ?? solicitacoes.find((s) => s.id)?.id ?? null;
  const escolhida = solicitacoes.find((s) => s.id === id) ?? solicitacoes.at(-1);
  return { id, tipo: escolhida?.tipo ?? (id ? "BOLETO" : null) };
}

export function mapearTituloCa(raw: unknown, extra?: Partial<TituloCaLeitura>): TituloCaLeitura | null {
  const o = asRecord(raw);
  if (!o) return null;
  const id = textoOpcional(o.id);
  if (!id) return null;
  const valorPago = numeroOpcional(o.pago ?? o.valor_pago) ?? 0;
  const saldo = numeroOpcional(o.nao_pago ?? o.saldo) ?? 0;
  const composicao = asRecord(o.valor_composicao);
  const valorOriginal =
    numeroOpcional(o.total) ??
    numeroOpcional(o.valor_total_liquido) ??
    numeroOpcional(composicao?.valor_liquido) ??
    arredondar2(valorPago + saldo);
  const { numeroNf, tipoNf } = pickNf(o);
  const { vendaId, origemVenda } = pickVendaId(o);
  const cliente = asRecord(o.cliente);
  const baixas = mapearBaixas(o.baixas);
  const dataPagamento = ymdDe(o.data_pagamento) ?? baixas.map((b) => b.data).filter(Boolean).at(-1) ?? null;
  const titulo: TituloCaLeitura = {
    id,
    descricao: textoOpcional(o.descricao),
    vendaId,
    origemVenda,
    numeroVenda: pickNumeroVenda(o),
    numeroNf,
    tipoNf,
    valorOriginal: arredondar2(valorOriginal),
    valorPago: arredondar2(valorPago),
    saldo: arredondar2(saldo),
    vencimento: ymdDe(o.data_vencimento),
    dataPagamento,
    status: textoOpcional(o.status),
    formaPagamento: textoOpcional(o.metodo_pagamento ?? o.forma_pagamento),
    clienteId: textoOpcional(cliente?.id) ?? textoOpcional(o.cliente_id),
    clienteNome: textoOpcional(cliente?.nome),
    linkCobranca: null,
    linkBoleto: null,
    boletoPdf: null,
    linhaDigitavel: null,
    baixas,
    ...extra,
  };
  return titulo;
}

export function aplicarCobrancaNoTitulo(titulo: TituloCaLeitura, cobranca: CobrancaCaLeitura): TituloCaLeitura {
  return {
    ...titulo,
    linkCobranca: cobranca.linkCobranca,
    linkBoleto: cobranca.linkBoleto,
    boletoPdf: null,
    linhaDigitavel: cobranca.linhaDigitavel,
  };
}

export function diasAtraso(vencimento: string | null, dataReferencia: string): number {
  if (!vencimento || vencimento >= dataReferencia) return 0;
  return Math.max(0, diasEntreYmd(vencimento, dataReferencia));
}

export function tituloVencidoEmAberto(titulo: TituloCaLeitura, dataReferencia: string): boolean {
  if (titulo.saldo <= 0.009) return false;
  if (!titulo.vencimento || titulo.vencimento >= dataReferencia) return false;
  const st = (titulo.status ?? "").toUpperCase();
  if (st === "QUITADO" || st === "RECEBIDO" || st === "CANCELADO" || st === "PERDIDO") return false;
  return true;
}

export function normalizarNomeItem(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function mapearItemDocumentoCa(raw: unknown): ItemDocumentoCa | null {
  const o = asRecord(raw);
  if (!o) return null;
  const nome =
    textoOpcional(o.nome) ??
    textoOpcional(o.descricao) ??
    textoOpcional(o.produto) ??
    textoOpcional(asRecord(o.item)?.nome);
  if (!nome) return null;
  const quantidade = numeroOpcional(o.quantidade ?? o.qtd) ?? 1;
  const valorUnitario = numeroOpcional(o.valor ?? o.preco ?? o.preco_unitario ?? o.valor_unitario) ?? 0;
  const total = numeroOpcional(o.valor_total ?? o.total) ?? arredondar2(quantidade * valorUnitario);
  return {
    id: textoOpcional(o.id) ?? textoOpcional(o.id_item),
    nome,
    tipo: textoOpcional(o.tipo),
    quantidade,
    valorUnitario: arredondar2(valorUnitario),
    total: arredondar2(total),
  };
}

export function totalItensErp(itens: ItemErpConferencia[]): { total: number | null; incompleto: boolean } {
  let soma = 0;
  let incompleto = false;
  for (const item of itens) {
    if (item.precoUnit == null || !Number.isFinite(item.precoUnit)) {
      incompleto = true;
      continue;
    }
    soma += item.quantidade * item.precoUnit;
  }
  return { total: incompleto ? null : arredondar2(soma), incompleto };
}

const TOLERANCIA = 0.02;

function nomesCompativeis(a: string, b: string): boolean {
  const na = normalizarNomeItem(a);
  const nb = normalizarNomeItem(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na))) return true;
  return false;
}

export function divergenciasItens(
  erp: ItemErpConferencia[],
  ca: ItemDocumentoCa[],
): { itensDivergentes: Array<Record<string, unknown>>; divergencias: string[] } {
  const itensDivergentes: Array<Record<string, unknown>> = [];
  const divergencias: string[] = [];
  const usados = new Set<number>();

  for (const itemErp of erp) {
    const idxExato = ca.findIndex((c, i) => !usados.has(i) && normalizarNomeItem(c.nome) === normalizarNomeItem(itemErp.nome));
    const idx =
      idxExato >= 0
        ? idxExato
        : ca.findIndex((c, i) => !usados.has(i) && nomesCompativeis(itemErp.nome, c.nome));
    if (idx < 0) {
      itensDivergentes.push({
        nome: itemErp.nome,
        motivo: "somente_no_erp",
        quantidadeErp: itemErp.quantidade,
        quantidadeContaAzul: null,
        precoErp: itemErp.precoUnit,
        precoContaAzul: null,
      });
      divergencias.push(`Item só no ERP: ${itemErp.nome}`);
      continue;
    }
    usados.add(idx);
    const itemCa = ca[idx]!;
    const qtdDiff = Math.abs(itemErp.quantidade - itemCa.quantidade) > 0.0005;
    const precoDiff =
      itemErp.precoUnit != null && Math.abs(itemErp.precoUnit - itemCa.valorUnitario) > TOLERANCIA;
    if (qtdDiff || precoDiff) {
      itensDivergentes.push({
        nome: itemErp.nome,
        motivo: qtdDiff && precoDiff ? "quantidade_e_preco" : qtdDiff ? "quantidade" : "preco",
        quantidadeErp: itemErp.quantidade,
        quantidadeContaAzul: itemCa.quantidade,
        precoErp: itemErp.precoUnit,
        precoContaAzul: itemCa.valorUnitario,
      });
      if (qtdDiff) {
        divergencias.push(
          `Quantidade diferente em ${itemErp.nome}: ERP ${itemErp.quantidade}, Conta Azul ${itemCa.quantidade}`,
        );
      }
      if (precoDiff) {
        divergencias.push(
          `Preço diferente em ${itemErp.nome}: ERP ${itemErp.precoUnit}, Conta Azul ${itemCa.valorUnitario}`,
        );
      }
    }
  }

  ca.forEach((itemCa, i) => {
    if (usados.has(i)) return;
    itensDivergentes.push({
      nome: itemCa.nome,
      motivo: "somente_no_conta_azul",
      quantidadeErp: null,
      quantidadeContaAzul: itemCa.quantidade,
      precoErp: null,
      precoContaAzul: itemCa.valorUnitario,
    });
    divergencias.push(`Item só no Conta Azul: ${itemCa.nome}`);
  });

  return { itensDivergentes, divergencias };
}

export function mensagemErroContaAzulLeitura(erro: unknown): { status: number; mensagem: string } {
  const bruto = erro instanceof Error ? erro.message : String(erro ?? "");
  const mensagem = bruto
    .replace(/Bearer\s+\S+/gi, "Bearer ***")
    .replace(/access[_-]?token[=:]\s*\S+/gi, "access_token=***")
    .replace(/refresh[_-]?token[=:]\s*\S+/gi, "refresh_token=***")
    .slice(0, 280);
  if (/não conectado|nao conectado/i.test(mensagem)) {
    return { status: 503, mensagem: "Conta Azul não conectado. Configure em Comercial → Configurações." };
  }
  if (/\(404\)|não encontrad|nao encontrad/i.test(mensagem)) {
    return { status: 404, mensagem: mensagem || "Documento não encontrado no Conta Azul." };
  }
  if (/\(429\)|limitou as consultas/i.test(mensagem)) {
    return { status: 429, mensagem: mensagem || "A Conta Azul limitou as consultas." };
  }
  if (/\(401\)|\(403\)|unauthorized/i.test(mensagem)) {
    return {
      status: 503,
      mensagem: "A Conta Azul recusou a autenticação da integração. Reconecte em Comercial → Configurações.",
    };
  }
  if (/Conta Azul \(\d+\)|fora do ar/i.test(mensagem)) {
    return { status: 502, mensagem };
  }
  return { status: 502, mensagem: mensagem || "Não foi possível consultar a Conta Azul." };
}

export function ehErroNaoEncontradoCa(erro: unknown): boolean {
  const msg = erro instanceof Error ? erro.message : String(erro ?? "");
  return /\(404\)/.test(msg);
}
