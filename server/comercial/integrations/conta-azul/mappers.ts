import type { Prisma } from "../../generated/prisma/index.js";
import {
  OrigemPedido,
  StatusRelacionamento,
  TipoCliente,
} from "../../generated/prisma/index.js";
import type { ComposicaoValorPedido } from "../../lib/composicao-valor.js";

export type ContaAzulPessoaPayload = {
  id?: string;
  nome?: string;
  cpfCnpj?: string;
  email?: string;
  telefone?: string;
  endereco?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "object" && value) {
    const record = value as Record<string, unknown>;
    return firstString(record.nome, record.name, record.sigla, record.uf, record.descricao, record.description);
  }
  if (typeof value !== "string") return undefined;
  const out = value.trim();
  return out || undefined;
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    const out = str(value);
    if (out) return out;
  }
  return undefined;
}

function joinEndereco(parts: Array<string | undefined>): string | undefined {
  const out = parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part));
  return out.length ? out.join(", ") : undefined;
}

function extrairEnderecoContaAzul(raw: unknown): string | undefined {
  const root = asRecord(raw);
  if (!root) return undefined;
  for (const nested of [root.data, root.pessoa, root.cliente, root.customer]) {
    const nestedEndereco = extrairEnderecoContaAzul(nested);
    if (nestedEndereco) return nestedEndereco;
  }

  const enderecoRaw =
    root.endereco ??
    root.enderecoPrincipal ??
    root.endereco_principal ??
    root.address ??
    root.enderecos ??
    root.addresses;

  if (Array.isArray(enderecoRaw)) {
    for (const item of enderecoRaw) {
      const itemEndereco = extrairEnderecoContaAzul(item) ?? str(item);
      if (itemEndereco) return itemEndereco;
    }
  }

  const enderecoDireto = str(enderecoRaw);
  if (enderecoDireto) return enderecoDireto;

  const e = asRecord(enderecoRaw) ?? root;
  return joinEndereco([
    firstString(e.logradouro, e.nome_logradouro, e.rua, e.endereco, e.address, e.street),
    firstString(e.numero, e.numeroEndereco, e.numero_endereco, e.number, e.numberAddress),
    firstString(e.complemento, e.complement, e.complementoEndereco),
    firstString(e.bairro, e.neighborhood),
    firstString(e.cidade, e.municipio, e.city),
    firstString(e.estado, e.uf, e.state),
    firstString(e.cep, e.codigoPostal, e.codigo_postal, e.zipCode, e.zip_code),
  ]);
}

/** Resposta GET /v1/pessoas (OpenAPI Conta Azul) */
export type ContaAzulPessoasListResponse = {
  items?: Array<{
    id?: string;
    nome?: string;
    documento?: string;
    email?: string;
    telefone?: string;
    data_alteracao?: string;
    /** Pessoa ativa no Conta Azul (API não filtra por status na listagem). */
    ativo?: boolean;
    /** Ex.: ["CLIENTE","FORNECEDOR"] — não importar quem não for cliente de fato. */
    perfis?: string[];
    endereco?:
      | string
      | {
      logradouro?: string;
      numero?: string;
      complemento?: string;
      bairro?: string;
      cidade?: string;
      municipio?: string;
      estado?: string;
      uf?: string;
      cep?: string;
    }
      | null;
    enderecos?: Array<{
      logradouro?: string;
      numero?: string;
      complemento?: string;
      bairro?: string;
      cidade?: string;
      municipio?: string;
      estado?: string;
      uf?: string;
      cep?: string;
    }> | null;
  }>;
  totalItems?: number;
  total_items?: number;
  total_itens?: number;
};

/** `false` = inativo no CA; ausente/`true` = trata como ativo. */
export function pessoaContaAzulEstaAtiva(
  item: NonNullable<ContaAzulPessoasListResponse["items"]>[number],
): boolean {
  return item.ativo !== false;
}

/** Conta Azul separa perfis; só deve virar cadastro local quem tem perfil de cliente. */
export function pessoaItemTemPerfilCliente(
  item: NonNullable<ContaAzulPessoasListResponse["items"]>[number]
): boolean {
  const perfis = item.perfis;
  if (!perfis?.length) return true;
  return perfis.some(p => {
    const u = String(p).toUpperCase().trim();
    return u === "CLIENTE" || u === "CLIENT";
  });
}

/** Converte um item de GET /v1/pessoas para o formato usado no upsert local */
export function mapPessoaApiItem(
  item: NonNullable<ContaAzulPessoasListResponse["items"]>[number]
): ContaAzulPessoaPayload {
  return {
    id: item.id,
    nome: item.nome,
    cpfCnpj: item.documento ?? undefined,
    email: item.email ?? undefined,
    telefone: item.telefone ?? undefined,
    endereco: extrairEnderecoContaAzul(item),
  };
}

export function mapTipoCliente(
  payload: ContaAzulPessoaPayload,
  fallback: TipoCliente = "RESTAURANTE"
): TipoCliente {
  const n = (payload.nome ?? "").toLowerCase();
  if (n.includes("assinatura") || n.includes("plano"))
    return "PLANO_ASSINATURA";
  if (n.includes("mercado") || n.includes("super")) return "SUPERMERCADO";
  if (n.includes("avulso")) return "AVULSO";
  return fallback;
}

export function mapClienteUpsert(
  payload: ContaAzulPessoaPayload
): Prisma.ClienteUpsertArgs["create"] {
  const idExterno = payload.id ?? null;
  return {
    externalId: idExterno,
    nome: payload.nome ?? "Cliente sem nome",
    tipo: mapTipoCliente(payload),
    cnpjCpf: payload.cpfCnpj ?? null,
    endereco: payload.endereco ?? null,
    emailPrincipal: payload.email ?? null,
    telefoneWhatsapp: payload.telefone ?? null,
    contatoPrincipal: payload.nome ?? null,
    statusRelacionamento: StatusRelacionamento.ATIVO,
    tags: [],
    scoreComercial: null,
  };
}

export type ContaAzulPedidoItemPayload = {
  nome: string;
  sku?: string;
  categoria?: string | null;
  qtd?: number;
  preco?: number;
  custo?: number;
};

export type ContaAzulProdutoCategoriaLookup = {
  nome: string;
  categoria: string | null;
};

export type ContaAzulPedidoPayload = {
  id?: string;
  numeroVenda?: string;
  data?: string;
  total?: number;
  status?: string;
  itens?: ContaAzulPedidoItemPayload[];
};

export function extrairNumeroVendaContaAzul(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const candidates = [o.numero, o.numero_venda, o.numeroVenda, o.codigo, o.sequencia];
  for (const c of candidates) {
    if (typeof c === "number" && Number.isFinite(c)) return String(c);
    if (typeof c === "string" && c.trim()) return c.trim();
  }
  return null;
}

function extrairDataOperacionalVendaContaAzul(raw: Record<string, unknown>): string | undefined {
  const candidatos = [
    raw.data_entrega,
    raw.dataEntrega,
    raw.previsao_entrega,
    raw.previsaoEntrega,
    raw.data_previsao_entrega,
    raw.dataPrevisaoEntrega,
    raw.data_saida,
    raw.dataSaida,
    raw.data_execucao,
    raw.dataExecucao,
  ];
  for (const valor of candidatos) {
    if (typeof valor === "string" && valor.trim()) return valor.trim();
  }
  return undefined;
}

function normalizarProdutoNome(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function categoriaFallbackPorNome(nome: string): string | null {
  const n = normalizarProdutoNome(nome);
  if (/\b(micro|flor|flores|molho|manjericao)\b/.test(n)) return "Pote";
  if (/\b(alface frisee|mimosa|baby acelga)\b/.test(n)) return "Buque";
  if (/\b(alface|rucula|agriao|hortela|mix|folha)\b/.test(n))
    return "Desfolhado";
  return null;
}

function categoriaPorCatalogo(
  nome: string,
  catalogo: ContaAzulProdutoCategoriaLookup[]
): string | null {
  const alvo = normalizarProdutoNome(nome);
  if (!alvo) return null;
  const match = catalogo
    .map(p => ({
      nome: p.nome,
      categoria: p.categoria,
      normalizado: normalizarProdutoNome(p.nome),
    }))
    .filter(
      p =>
        p.categoria &&
        (alvo.includes(p.normalizado) || p.normalizado.includes(alvo))
    )
    .sort((a, b) => b.normalizado.length - a.normalizado.length)[0];
  return match?.categoria ?? null;
}

export function mapVendaItensResponse(
  raw: unknown,
  catalogo: ContaAzulProdutoCategoriaLookup[] = []
): ContaAzulPedidoItemPayload[] {
  if (!raw || typeof raw !== "object") return [];
  const root = raw as Record<string, unknown>;
  const rawItens = Array.isArray(root.itens)
    ? root.itens
    : Array.isArray(root.items)
      ? root.items
      : Array.isArray(root.produtos)
        ? root.produtos
        : [];

  return rawItens
    .map((rawItem): ContaAzulPedidoItemPayload | null => {
      if (!rawItem || typeof rawItem !== "object") return null;
      const item = rawItem as Record<string, unknown>;
      const tipo =
        typeof item.tipo === "string"
          ? item.tipo.toUpperCase().trim()
          : "PRODUTO";
      if (tipo && tipo !== "PRODUTO") return null;
      const nome =
        typeof item.nome === "string"
          ? item.nome
          : typeof item.descricao === "string"
            ? item.descricao
            : typeof item.produto === "string"
              ? item.produto
              : "";
      if (!nome.trim()) return null;
      if (
        /\b(entrega|frete|taxa|servico|serviço)\b/i.test(
          normalizarProdutoNome(nome)
        )
      )
        return null;
      const sku =
        typeof item.id_item === "string"
          ? item.id_item
          : typeof item.sku === "string"
            ? item.sku
            : typeof item.id === "string"
              ? item.id
              : undefined;
      const qtdRaw = item.quantidade ?? item.qtd;
      const precoRaw = item.valor ?? item.preco ?? item.preco_unitario;
      const custoRaw = item.custo ?? item.custo_unitario ?? item.custoUnitario;
      const qtd =
        typeof qtdRaw === "number"
          ? qtdRaw
          : typeof qtdRaw === "string"
            ? Number(qtdRaw)
            : 1;
      const preco =
        typeof precoRaw === "number"
          ? precoRaw
          : typeof precoRaw === "string"
            ? Number(precoRaw)
            : 0;
      const custo =
        typeof custoRaw === "number"
          ? custoRaw
          : typeof custoRaw === "string"
            ? Number(custoRaw)
            : undefined;
      return {
        nome,
        sku,
        categoria:
          categoriaPorCatalogo(nome, catalogo) ??
          categoriaFallbackPorNome(nome),
        qtd: Number.isFinite(qtd) && qtd > 0 ? qtd : 1,
        preco: Number.isFinite(preco) && preco >= 0 ? preco : 0,
        custo:
          custo != null && Number.isFinite(custo) && custo >= 0
            ? custo
            : undefined,
      };
    })
    .filter((item): item is ContaAzulPedidoItemPayload => item != null);
}

/** Item de `itens[]` em GET /v1/venda/busca (OpenAPI Conta Azul). */
export function mapVendaBuscaItem(raw: unknown): {
  clienteExternalId: string;
  payload: ContaAzulPedidoPayload;
} | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === "string" ? o.id : null;
  if (!id) return null;
  const totalCandidates = [
    o.total,
    o.valor_total,
    o.valorTotal,
    o.valor_liquido,
    o.valorLiquido,
  ];
  let total = NaN;
  for (const raw of totalCandidates) {
    const n =
      typeof raw === "number"
        ? raw
        : typeof raw === "string" && raw.trim()
          ? Number(raw)
          : NaN;
    if (Number.isFinite(n) && n > 0) {
      total = n;
      break;
    }
  }
  const dataOperacional = extrairDataOperacionalVendaContaAzul(o);
  const data = dataOperacional ?? (typeof o.data === "string" ? o.data : undefined);
  const cliente = o.cliente;
  let clienteExternalId: string | null = null;
  if (cliente && typeof cliente === "object") {
    const cid = (cliente as Record<string, unknown>).id;
    if (typeof cid === "string") clienteExternalId = cid;
  }
  if (!clienteExternalId) return null;
  const situacao = o.situacao;
  let status = "SYNC";
  if (situacao && typeof situacao === "object") {
    const nome = (situacao as Record<string, unknown>).nome;
    if (typeof nome === "string" && nome.trim()) status = nome;
  }
  const statusDoc = typeof o.status === "string" ? o.status.trim() : "";
  if (/^cancelad[oa]$/i.test(statusDoc)) status = "CANCELADO";
  return {
    clienteExternalId,
    payload: {
      id,
      numeroVenda: extrairNumeroVendaContaAzul(raw) ?? undefined,
      total: Number.isFinite(total) ? total : 0,
      data,
      status,
      itens: [],
    },
  };
}

/** Cliente embutido na venda quando ainda não sincronizamos o cadastro em GET /v1/pessoas. */
/** Data só com dia (YYYY-MM-DD) da Conta Azul — meio-dia em SP evita cair no dia anterior no dashboard. */
export function parseDataVendaContaAzul(data: string | undefined): Date {
  if (!data?.trim()) return new Date();
  const d = data.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    return new Date(`${d}T12:00:00-03:00`);
  }
  return new Date(d);
}

export function mapPessoaFromVendaClienteEmbutido(
  rawVenda: unknown
): ContaAzulPessoaPayload | null {
  if (!rawVenda || typeof rawVenda !== "object") return null;
  const cliente = (rawVenda as Record<string, unknown>).cliente;
  if (!cliente || typeof cliente !== "object") return null;
  const c = cliente as Record<string, unknown>;
  const id = typeof c.id === "string" ? c.id : null;
  if (!id) return null;
  return {
    id,
    nome: typeof c.nome === "string" ? c.nome : undefined,
    email: typeof c.email === "string" ? c.email : undefined,
    telefone: typeof c.telefone === "string" ? c.telefone : undefined,
    endereco: extrairEnderecoContaAzul(c),
  };
}

export function mapPedidoCreate(
  clienteId: string,
  payload: ContaAzulPedidoPayload,
  composicao: ComposicaoValorPedido,
  composicaoDetalhada = false,
  statusPedido?: string | null
): Prisma.PedidoCreateInput {
  return {
    externalId: payload.id ?? undefined,
    numeroVenda: payload.numeroVenda ?? undefined,
    dataPedido: parseDataVendaContaAzul(payload.data),
    valorTotal: composicao.valorLiquido,
    valorBruto: composicao.valorBruto,
    valorFrete: composicao.valorFrete,
    valorDesconto: composicao.valorDesconto,
    valorLiquido: composicao.valorLiquido,
    composicaoDetalhada,
    statusPedido: statusPedido ?? payload.status ?? "SYNC",
    origemPedido: OrigemPedido.CONTA_AZUL,
    cliente: { connect: { id: clienteId } },
    itens: {
      create:
        payload.itens?.map(i => ({
          sku: i.sku ?? null,
          produto: i.nome,
          categoria: i.categoria ?? null,
          quantidade: i.qtd ?? 1,
          precoUnit: i.preco ?? 0,
          custoUnit: i.custo ?? null,
        })) ?? [],
    },
  };
}

export type ContaAzulProdutoResumo = {
  id: string;
  nome: string;
  codigo: string | null;
  valorVenda: number | null;
  status: string | null;
  tipo: string | null;
  /**
   * Peso em kg vindo do Conta Azul (`pesos_dimensoes.peso_bruto`, com fallback
   * para `peso_liquido`). Usado para enriquecer o nome local com gramas/kg.
   */
  pesoLiquidoKg: number | null;
};

function numOuNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value.replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Extrai peso (kg) do payload Conta Azul (lista ou detalhe).
 * Prioriza peso bruto — é o campo que o time costuma preencher no CA.
 */
export function extrairPesoLiquidoKgContaAzul(raw: unknown): number | null {
  const item = asRecord(raw);
  if (!item) return null;
  const direto =
    numOuNull(item.peso_bruto) ??
    numOuNull(item.pesoBruto) ??
    numOuNull(item.peso_liquido) ??
    numOuNull(item.pesoLiquido) ??
    numOuNull(item.peso);
  if (direto != null && direto > 0) return direto;
  const dims =
    asRecord(item.pesos_dimensoes) ??
    asRecord(item.pesosDimensoes) ??
    asRecord(item.dimensoes);
  if (!dims) return null;
  const nested =
    numOuNull(dims.peso_bruto) ??
    numOuNull(dims.pesoBruto) ??
    numOuNull(dims.peso_liquido) ??
    numOuNull(dims.pesoLiquido);
  return nested != null && nested > 0 ? nested : null;
}

/**
 * Item de GET /v1/produtos (OpenAPI Conta Azul — inventário).
 * `statusHint`: quando a listagem filtra por status=ATIVO|INATIVO, a API às vezes
 * omite `status` no item — o hint evita tratar inativo como ativo no sync.
 */
export function mapProdutoContaAzulItem(
  raw: unknown,
  statusHint?: "ATIVO" | "INATIVO",
): ContaAzulProdutoResumo | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const idRaw = item.id;
  const id =
    typeof idRaw === "string"
      ? idRaw.trim()
      : typeof idRaw === "number" && Number.isFinite(idRaw)
        ? String(idRaw)
        : null;
  const nome = typeof item.nome === "string" ? item.nome.trim() : "";
  if (!id || !nome) return null;
  const tipo = typeof item.tipo === "string" ? item.tipo.toUpperCase().trim() : "PRODUTO";
  // Catálogo: aceita qualquer tipo com id+nome (PRODUTO, KIT, VARIACAO, etc.).
  // Filtrar por tipo fazia produtos válidos sumirem do sync.
  const codigoRaw =
    item.codigo ?? item.sku ?? item.ean ?? item.codigo_sku ?? item.codigoSku;
  const codigo =
    typeof codigoRaw === "string" && codigoRaw.trim()
      ? codigoRaw.trim()
      : typeof codigoRaw === "number" && Number.isFinite(codigoRaw)
        ? String(codigoRaw)
        : null;
  // A listagem traz o preço na raiz; GET /produtos/{id} retorna estoque.valor_venda.
  const estoque = item.estoque as { valor_venda?: unknown } | null;
  const valorRaw = item.valor_venda ?? item.valorVenda ?? estoque?.valor_venda;
  const valorVenda =
    typeof valorRaw === "number"
      ? valorRaw
      : typeof valorRaw === "string" && valorRaw.trim()
        ? Number(valorRaw)
        : null;
  let status = typeof item.status === "string" ? item.status.toUpperCase().trim() : null;
  if (!status && typeof item.ativo === "boolean") {
    status = item.ativo ? "ATIVO" : "INATIVO";
  }
  if (!status && statusHint) status = statusHint;
  // Listagem sem filtro de status (busca pontual) às vezes omite o campo;
  // sem default o produto entra no banco com status null e some do filtro
  // "somente ativos no Conta Azul".
  if (!status) status = "ATIVO";
  return {
    id,
    nome,
    codigo,
    valorVenda: valorVenda != null && Number.isFinite(valorVenda) ? valorVenda : null,
    status,
    tipo,
    pesoLiquidoKg: extrairPesoLiquidoKgContaAzul(item),
  };
}
