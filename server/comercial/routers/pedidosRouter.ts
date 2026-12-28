import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  OrigemPedido,
  Prisma,
  StatusRelacionamento,
  TipoCliente,
} from "../generated/prisma/index.js";
import type { PrismaClient } from "../generated/prisma/index.js";
import { composicaoDoPedidoParaDashboard } from "../lib/composicao-valor.js";
import {
  ESTOQUE_MIX_FOLHA_PADRAO,
  buildEstoqueVivoDia,
  calcularProcessamentoDoDia,
  normalizeEstoqueMixFolhaLeve,
  previewMixEstoqueVivo,
  quantidadePendenteProcessar,
  type ConfigProdutoEstoque,
  type EstoqueVivoMixCfg,
  type LinhaPedidoEstoque,
  type PedidoItemProcessamento,
} from "../lib/estoque-vivo.js";
import { alocarQuantidadePronta } from "../lib/alocar-quantidade-pronta.js";
import { classificarStatusPedido } from "../lib/pedido-status.js";
import {
  assertSemanaAnteriorFechada,
  calcularStatusSemana,
} from "../lib/fechamento.js";
import { obterBloqueioSemanaComReparo } from "../lib/fechamento-gate.js";
import { calcularConciliacaoSemanal } from "../lib/conciliacao-semanal.js";
import { repararConciliacaoSemana, usuarioReparo } from "../lib/conciliacao-semana-reparo.js";
import { comRecuperacaoEspacoMysql, liberarEspacoComercial } from "../lib/mysql-espaco.js";
import { fimSemana, GO_LIVE_PEDIDOS, inicioSemana, semanaAnteriorInicio, semanaIgnoraConciliacaoFechamento } from "../lib/semana.js";
import {
  chaveDestinoCopia,
  dataDestinoFallbackSemanaAnterior,
  fonteCopiaSemanal,
  mensagemCopiaSemanal,
} from "../lib/copiar-semana.js";
import {
  comercialProcedure,
  comercialRequirePerfis,
  router,
} from "../../_core/trpc";
import {
  aplicarCorrecaoConciliacao,
  aplicarCorrecaoAgregadaConciliacao,
  calcularDivergencias,
  calcularDivergenciasAgregadas,
  clienteAcumulaFaturamento,
  confirmarVinculoConciliacao,
  confirmarVinculoMultiploConciliacao,
  janelaCandidatosVinculo,
  opcoesCalcularDivergencias,
  opcoesCalcularDivergenciasParaPar,
  reconciliarDivergenciasAcumuloEsperadas,
  REGRA_ENTREGA_CONCILIACAO_SELECT,
  criarOperacionalDeVenda,
  desvincularConciliacao,
  diasEntrePedidos,
  documentoContaAzulConciliavel,
  ignorarVendaContaAzul,
  manterOperacionalComoVerdade,
  marcarVendaErrada,
  scoreCandidatoVinculoManual,
  scoreSugestaoVinculo,
} from "../lib/conciliacao-pedidos.js";
import { acumulaPedidosEfetivo, desligarAcumuloForaAllowlist } from "../lib/clientes-acumulo-cleanup.js";
import {
  criarIndiceProdutosOperacionais,
  criarResolverChaveItemConciliacao,
  listarProdutosFaltantesVenda,
} from "../lib/produto-operacional.js";
import { analisarPedidoPdf } from "../lib/importar-pedido-pdf.js";
import {
  desativarProdutosInativosNoContaAzul,
  importarProdutosParaOperacao,
  sincronizarCatalogoProdutosContaAzul,
  sincronizarCatalogoProdutosContaAzulExclusivo,
} from "../integrations/conta-azul/produtos-sync.service.js";
import {
  aprovarPedidoSite as aprovarPedidoSitePortal,
  pedidoAguardandoAprovacaoSite,
  pedidoDoSite,
  pedidoPessoaSite,
  pedidoSiteLiberadoNaOperacao,
  regraComercialEhFaturada,
  rejeitarPedidoSite as rejeitarPedidoSitePortal,
} from "../../portal/portalAprovacao";
import { CARENCIA_INADIMPLENCIA_DIAS_UTEIS } from "../lib/inadimplencia-carencia.js";
import {
  conciliacaoAutomaticaLigada,
  executarConciliacaoAutomatica,
} from "../lib/conciliacao-automatica.js";
import {
  alteracaoAfetaContaAzul,
  marcarAlteradoAposEnvioCa,
  pedidoJaEnviadoAoContaAzul,
} from "../lib/pedido-alterado-apos-envio.js";
import { canalDoPedido, clienteRecorrente, precoUnitarioVenda, type CanalVenda } from "@shared/precoCanal";
import { LojaErro } from "../../portal/portalLoja";
import {
  colapsarItensEstoqueSemanalPotes,
  reservadoPorProdutoComPotesMicroverde,
  sincronizarEstoqueAposPedidos,
  sincronizarEstoqueLojaDaSemana,
} from "../lib/estoque-semanal-portal.js";
const podeConfigurarEstoqueVivo = comercialRequirePerfis(
  "ADMIN",
  "GERENTE_COMERCIAL",
  "COMERCIAL",
  "OPERACOES"
);

const STATUS_PEDIDO = ["PENDENTE", "PRONTO", "ENTREGUE", "CANCELADO"] as const;
const statusSchema = z.enum(["PENDENTE", "PRONTO", "ENTREGUE", "CANCELADO"]);
const canalClienteSchema = z.enum(["supermercado", "restaurante", "outros"]);

/** Canal comercial do histórico: supermercado / restaurante / demais tipos. */
function tiposClienteDoCanal(
  canal: z.infer<typeof canalClienteSchema>,
): TipoCliente[] {
  if (canal === "supermercado") return [TipoCliente.SUPERMERCADO];
  if (canal === "restaurante") return [TipoCliente.RESTAURANTE];
  return [
    TipoCliente.PLANO_ASSINATURA,
    TipoCliente.AVULSO,
    TipoCliente.OUTROS,
  ];
}

/**
 * Filtra pedidos/avarias pelo canal do cadastro do cliente.
 * Usa clienteId E contaAzulCustomerId — muitos pedidos operacionais só têm o
 * externalId preenchido e a relação `cliente` fica null; filtrar só por
 * `cliente.tipo` deixava o restante da página (KPIs, produtos, CA) inconsistente.
 */
async function wherePedidoPorCanal(
  prisma: PrismaClient,
  canal: z.infer<typeof canalClienteSchema> | undefined,
): Promise<Prisma.PedidoOperacionalWhereInput> {
  if (!canal) return {};
  const tipos = tiposClienteDoCanal(canal);
  const clientes = await prisma.cliente.findMany({
    where: { tipo: { in: tipos } },
    select: { id: true, externalId: true },
  });
  const clienteIds = clientes.map(c => c.id);
  const externalIds = clientes
    .map(c => c.externalId?.trim())
    .filter((id): id is string => Boolean(id));
  if (clienteIds.length === 0 && externalIds.length === 0) {
    return { id: "__canal_sem_clientes__" };
  }
  const or: Prisma.PedidoOperacionalWhereInput[] = [];
  if (clienteIds.length > 0) or.push({ clienteId: { in: clienteIds } });
  if (externalIds.length > 0) {
    or.push({ contaAzulCustomerId: { in: externalIds } });
  }
  // Também pega quem tem a relação tipada (mesmo se externalId mudou).
  or.push({ cliente: { tipo: { in: tipos } } });
  return { OR: or };
}

async function whereAvariaPorCanal(
  prisma: PrismaClient,
  canal: z.infer<typeof canalClienteSchema> | undefined,
): Promise<Prisma.PedidoOperacionalAvariaWhereInput> {
  if (!canal) return {};
  const tipos = tiposClienteDoCanal(canal);
  const clientes = await prisma.cliente.findMany({
    where: { tipo: { in: tipos } },
    select: { id: true, externalId: true },
  });
  const clienteIds = clientes.map(c => c.id);
  const externalIds = clientes
    .map(c => c.externalId?.trim())
    .filter((id): id is string => Boolean(id));
  if (clienteIds.length === 0 && externalIds.length === 0) {
    return { id: "__canal_sem_clientes__" };
  }
  const or: Prisma.PedidoOperacionalAvariaWhereInput[] = [];
  if (clienteIds.length > 0) or.push({ clienteId: { in: clienteIds } });
  if (externalIds.length > 0) {
    or.push({ contaAzulCustomerId: { in: externalIds } });
  }
  or.push({ cliente: { tipo: { in: tipos } } });
  return { OR: or };
}

/** Nome/categoria atuais do catálogo ( Conta Azul ), com fallback ao snapshot do item. */
function comNomeCatalogoProduto<
  T extends {
    produtoNome: string;
    categoria?: string | null;
    produto?: { nome?: string | null; categoria?: string | null } | null;
  },
>(item: T): T {
  const nome = item.produto?.nome?.trim();
  return {
    ...item,
    produtoNome: nome || item.produtoNome,
    categoria: item.produto?.categoria ?? item.categoria,
  };
}
const tipoVendaSchema = z.enum([
  "RECORRENTE_SEMANAL",
  "RECORRENTE_QUINZENAL",
  "PLANO",
  "AVULSO",
]);
const periodoEntregaSchema = z.enum(["MANHA", "TARDE"]).nullable().optional();
const modoCompraSchema = z.enum(["UNIDADE", "KG"]);

function deveOcultarValores(ctx: {
  comercialUsuario?: { perfil?: string } | null;
}): boolean {
  return ctx.comercialUsuario?.perfil === "LIDER_COLHEITA";
}

function ocultarValoresPedido<T extends Record<string, any>>(pedido: T): T {
  return {
    ...pedido,
    itens: (pedido.itens ?? []).map((item: any) => ({
      ...item,
      precoUnit: null,
      produto: item.produto
        ? { ...item.produto, precoBase: null }
        : item.produto,
    })),
    cliente: pedido.cliente?.regraComercial
      ? {
          ...pedido.cliente,
          regraComercial: {
            ...pedido.cliente.regraComercial,
            valorTaxaEntrega: null,
            // Mantém % do boleto: é condição comercial, não preço de produto,
            // e apagar aqui faz salvarRegra gravar null sem querer.
            precosEspeciais: [],
          },
        }
      : pedido.cliente,
    pedidoContaAzul: pedido.pedidoContaAzul
      ? { ...pedido.pedidoContaAzul, valorLiquido: null, valorTotal: null }
      : pedido.pedidoContaAzul,
  };
}

function ocultarValoresConciliacaoCliente<T extends Record<string, any>>(
  row: T
): T {
  return {
    ...row,
    operacional: row.operacional
      ? { ...row.operacional, valorEstimado: null }
      : row.operacional,
    contaAzul: row.contaAzul
      ? {
          ...row.contaAzul,
          valorLiquido: null,
          valorGerencial: null,
          descontoBoletoValor: null,
        }
      : row.contaAzul,
    diffValor: null,
  };
}

type RegraOrdenacaoEntrega = {
  periodoEntrega?: string | null;
  horarioMaximoEntrega?: string | null;
};

function minutosDoHorario(horario: string | null | undefined): number | null {
  if (!horario) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(horario.trim());
  if (!match) return null;
  const horas = Number(match[1]);
  const minutos = Number(match[2]);
  if (
    !Number.isInteger(horas) ||
    !Number.isInteger(minutos) ||
    horas < 0 ||
    horas > 23 ||
    minutos < 0 ||
    minutos > 59
  ) {
    return null;
  }
  return horas * 60 + minutos;
}

function prioridadeEntregaAutomatica(
  regra: RegraOrdenacaoEntrega | null | undefined
): number {
  const periodoBase =
    regra?.periodoEntrega === "MANHA"
      ? 0
      : regra?.periodoEntrega === "TARDE"
        ? 12 * 60
        : 24 * 60;
  return minutosDoHorario(regra?.horarioMaximoEntrega) ?? periodoBase;
}

/** Ordem manual (1,2,3…) vem antes da prioridade automática de entrega. */
function chaveOrdenacaoProducao(
  prioridadeManual: number | null | undefined,
  prioridadeAutomatica: number
): number {
  return prioridadeManual != null && Number.isFinite(prioridadeManual)
    ? prioridadeManual
    : 10_000 + prioridadeAutomatica;
}

function compararEntregaPorRegra(
  a: {
    prioridadeEntrega?: number | null;
    cliente?: {
      nome?: string | null;
      regraComercial?: RegraOrdenacaoEntrega | null;
    } | null;
    criadoEm?: Date;
  },
  b: {
    prioridadeEntrega?: number | null;
    cliente?: {
      nome?: string | null;
      regraComercial?: RegraOrdenacaoEntrega | null;
    } | null;
    criadoEm?: Date;
  }
): number {
  const prioridadeA = chaveOrdenacaoProducao(
    a.prioridadeEntrega,
    prioridadeEntregaAutomatica(a.cliente?.regraComercial)
  );
  const prioridadeB = chaveOrdenacaoProducao(
    b.prioridadeEntrega,
    prioridadeEntregaAutomatica(b.cliente?.regraComercial)
  );
  if (prioridadeA !== prioridadeB) return prioridadeA - prioridadeB;
  const nomeA = a.cliente?.nome ?? "";
  const nomeB = b.cliente?.nome ?? "";
  const porNome = nomeA.localeCompare(nomeB, "pt-BR");
  if (porNome !== 0) return porNome;
  return (a.criadoEm?.getTime() ?? 0) - (b.criadoEm?.getTime() ?? 0);
}

function inicioDia(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

function fimDia(d: Date): Date {
  const out = new Date(d);
  out.setHours(23, 59, 59, 999);
  return out;
}

const CORTE_INICIO_PEDIDOS = inicioDia(GO_LIVE_PEDIDOS);

function antesDoCortePedidos(d: Date): boolean {
  return fimDia(d).getTime() < CORTE_INICIO_PEDIDOS.getTime();
}

function inicioComCortePedidos(d: Date): Date {
  const inicio = inicioDia(d);
  return inicio.getTime() < CORTE_INICIO_PEDIDOS.getTime()
    ? new Date(CORTE_INICIO_PEDIDOS)
    : inicio;
}

function intervaloComCortePedidos(
  inicio: Date,
  fim: Date
): { inicio: Date; fim: Date; vazio: boolean } {
  const outInicio = inicioComCortePedidos(inicio);
  const outFim = fimDia(fim);
  return {
    inicio: outInicio,
    fim: outFim,
    vazio: outFim.getTime() < outInicio.getTime(),
  };
}

function adicionarDias(d: Date, dias: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + dias);
  return out;
}

function diaSemana(d: Date): number {
  return d.getDay();
}

/** Dias de entrega da regra: getDay() 0=Dom … 6=Sáb. */
function normalizarDiasEntregaRegra(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .map(Number)
        .filter(d => Number.isInteger(d) && d >= 0 && d <= 6),
    ),
  ].sort((a, b) => a - b);
}

/**
 * Data na semana operacional (seg→dom) para um getDay().
 * `semanaInicio` deve ser a segunda 00:00 da semana destino.
 */
function dataNaSemanaPorDow(semanaInicio: Date, dow: number): Date {
  const offset = (dow + 6) % 7; // seg=0 … dom=6
  return inicioDia(adicionarDias(semanaInicio, offset));
}

function money(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

type MixEstoqueDb = {
  id: string;
  nome: string;
  produtoReferenciaId: string | null;
  perdaPercentual: unknown;
  ativo: boolean;
  produtoReferencia: { id: string; nome: string } | null;
  componentes: Array<{
    produtoId: string;
    quantidade: unknown;
    produto: { id: string; nome: string };
  }>;
};

function mapMixEstoqueDbParaCfg(row: MixEstoqueDb): EstoqueVivoMixCfg {
  return {
    id: row.id,
    nome: row.nome,
    produtoReferenciaId: row.produtoReferenciaId,
    produtoReferenciaNome: row.produtoReferencia?.nome ?? null,
    perdaPercentual: money(row.perdaPercentual) ?? 0,
    ativo: row.ativo,
    componentes: row.componentes.map(c => ({
      produtoId: c.produtoId,
      produtoNome: c.produto.nome,
      quantidade: money(c.quantidade) ?? 0,
    })),
  };
}

const mixEstoqueInclude = {
  produtoReferencia: { select: { id: true, nome: true } },
  componentes: {
    include: { produto: { select: { id: true, nome: true } } },
    orderBy: { produto: { nome: "asc" as const } },
  },
} satisfies Prisma.EstoqueVivoMixInclude;

const mixEstoqueComponenteSchema = z.object({
  produtoId: z.string().min(1),
  /** Gramas por 1 unidade do mix */
  quantidade: z.number().positive(),
});

const salvarMixEstoqueSchema = z.object({
  id: z.string().optional(),
  nome: z.string().min(1),
  produtoReferenciaId: z.string().nullable().optional(),
  perdaPercentual: z.number().min(0).max(99.99).default(0),
  ativo: z.boolean().default(true),
  componentes: z.array(mixEstoqueComponenteSchema).min(1),
});

async function registrarAuditoria(
  prisma: PrismaClient | Prisma.TransactionClient,
  pedidoId: string,
  usuario: { id: string; nome: string },
  acao: string,
  antes: unknown,
  depois: unknown
) {
  await prisma.pedidoOperacionalAuditoria.create({
    data: {
      pedidoId,
      usuarioId: usuario.id,
      usuarioNome: usuario.nome,
      acao,
      antes: antes == null ? undefined : (antes as Prisma.InputJsonValue),
      depois: depois == null ? undefined : (depois as Prisma.InputJsonValue),
    },
  });
}

function jsonObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function alertasAvariasDepoisPedidoOrigem(
  prisma: PrismaClient,
  pedidos: Array<{
    id: string;
    contaAzulCustomerId: string;
    dataEntrega: Date;
    criadoEm: Date;
  }>
) {
  if (pedidos.length === 0) return new Map<string, unknown>();

  const auditoriasCopia = await prisma.pedidoOperacionalAuditoria.findMany({
    where: {
      pedidoId: { in: pedidos.map(p => p.id) },
      acao: {
        in: ["pedido_copiado_semana_anterior", "pedido_copiado_para_dia"],
      },
    },
    select: { pedidoId: true, depois: true },
    orderBy: { criadoEm: "desc" },
  });

  const origemPorPedido = new Map<string, string>();
  for (const auditoria of auditoriasCopia) {
    if (origemPorPedido.has(auditoria.pedidoId)) continue;
    const depois = jsonObject(auditoria.depois);
    const pedidoOrigemId =
      typeof depois?.pedidoOrigemId === "string" ? depois.pedidoOrigemId : null;
    if (pedidoOrigemId) origemPorPedido.set(auditoria.pedidoId, pedidoOrigemId);
  }
  if (origemPorPedido.size === 0) return new Map<string, unknown>();

  const pedidosOrigem = await prisma.pedidoOperacional.findMany({
    where: { id: { in: Array.from(origemPorPedido.values()) } },
    select: {
      id: true,
      contaAzulCustomerId: true,
      dataEntrega: true,
      criadoEm: true,
    },
  });
  const origemPorId = new Map(pedidosOrigem.map(p => [p.id, p]));

  const criterios = pedidos
    .map(pedido => {
      const origemId = origemPorPedido.get(pedido.id);
      const origem = origemId ? origemPorId.get(origemId) : null;
      if (!origem) return null;
      return {
        contaAzulCustomerId: pedido.contaAzulCustomerId,
        criadoEm: { gt: origem.criadoEm },
        dataEntrega: {
          gte: inicioDia(origem.dataEntrega),
          lte: fimDia(pedido.dataEntrega),
        },
      };
    })
    .filter(Boolean) as Prisma.PedidoOperacionalAvariaWhereInput[];
  if (criterios.length === 0) return new Map<string, unknown>();

  const avarias = await prisma.pedidoOperacionalAvaria.findMany({
    where: { OR: criterios },
    include: { criadoPor: { select: { nome: true, email: true } } },
    orderBy: [{ dataEntrega: "desc" }, { criadoEm: "desc" }],
  });

  const alertas = new Map<string, unknown>();
  for (const pedido of pedidos) {
    const origemId = origemPorPedido.get(pedido.id);
    const origem = origemId ? origemPorId.get(origemId) : null;
    if (!origem) continue;
    const avariasPedido = avarias.filter(
      a =>
        a.contaAzulCustomerId === pedido.contaAzulCustomerId &&
        a.criadoEm > origem.criadoEm &&
        a.dataEntrega >= inicioDia(origem.dataEntrega) &&
        a.dataEntrega <= fimDia(pedido.dataEntrega)
    );
    if (avariasPedido.length === 0) continue;

    const quantidadeTotal = avariasPedido.reduce(
      (sum, a) => sum + (Number(a.quantidade ?? 0) || 0),
      0
    );
    alertas.set(pedido.id, {
      pedidoOrigemId: origem.id,
      dataPedidoBase: origem.dataEntrega,
      criadoEmPedidoBase: origem.criadoEm,
      quantidadeTotal,
      lancamentos: avariasPedido.slice(0, 5).map(a => ({
        id: a.id,
        dataEntrega: a.dataEntrega,
        produtoId: a.produtoId,
        produtoNome: a.produtoNome,
        categoria: a.categoria,
        quantidade: Number(a.quantidade ?? 0) || 0,
        observacoes: a.observacoes,
        criadoPor: a.criadoPor,
      })),
    });
  }

  return alertas;
}

const itemPedidoInput = z.object({
  produtoId: z.string().min(1, "Produto é obrigatório"),
  quantidade: z.number().positive("Quantidade deve ser maior que zero"),
  observacoes: z.string().optional(),
});

const avariaPedidoInput = z.object({
  produtoId: z.string().min(1, "Variedade da avaria é obrigatória"),
  quantidade: z
    .number()
    .positive("Quantidade de avaria deve ser maior que zero"),
  observacoes: z.string().optional(),
});

const nullablePositiveNumber = z.preprocess(value => {
  if (value === "" || value == null) return null;
  if (typeof value === "string") {
    const normalized = value.trim().replace(",", ".");
    return normalized === "" ? null : Number(normalized);
  }
  return value;
}, z.number().positive().nullable().optional());

const nullableNonNegativeNumber = z.preprocess(value => {
  if (value === "" || value == null) return null;
  if (typeof value === "string") {
    const normalized = value.trim().replace(",", ".");
    return normalized === "" ? null : Number(normalized);
  }
  return value;
}, z.number().nonnegative().nullable().optional());

const nullableNonNegativeInt = z.preprocess(value => {
  if (value === "" || value == null) return null;
  if (typeof value === "string") {
    const normalized = value.trim().replace(",", ".");
    return normalized === "" ? null : Number(normalized);
  }
  return value;
}, z.number().int().nonnegative().nullable().optional());

const nullableStringArray = z.array(z.string()).nullable().optional();

const produtoInput = z.object({
  id: z.string().optional(),
  nome: z.string().min(2, "Nome do produto é obrigatório"),
  /** Ignorado: o preço de venda vem só do Conta Azul (sincronização). */
  precoBase: z.number().nonnegative().nullable().optional(),
  categoria: z.string().nullable().optional(),
  ativo: z.boolean().default(true),
  modoCompra: modoCompraSchema.default("UNIDADE"),
  fatorCompraUnidade: nullablePositiveNumber,
  rendimentoPorKg: nullablePositiveNumber,
  ocultoListaCompra: z.boolean().default(false),
  mixAtivo: z.boolean().default(false),
  mixFolhaLeve: z.boolean().default(false),
  mixProdutoReferenciaId: z.string().nullable().optional(),
  mixVariedades: nullableStringArray,
});

function trpcDeLojaErro(err: unknown): never {
  if (err instanceof LojaErro) {
    const code =
      err.status === 404
        ? "NOT_FOUND"
        : err.status === 409
          ? "CONFLICT"
          : "BAD_REQUEST";
    throw new TRPCError({ code, message: err.message });
  }
  throw err;
}

export const pedidosRouter = router({
  me: comercialProcedure.query(({ ctx }) => ({
    id: ctx.comercialUsuario.id,
    nome: ctx.comercialUsuario.nome,
    perfil: ctx.comercialUsuario.perfil,
  })),

  /** Pedidos do site aguardando aprovação da fazenda. */
  pedidosSiteAprovacao: comercialProcedure.query(async ({ ctx }) => {
    const candidatos = await ctx.prisma!.pedidoOperacional.findMany({
      where: {
        status: "PENDENTE",
        observacoes: { contains: "Pedido pelo site" },
      },
      include: {
        cliente: {
          select: {
            id: true,
            nome: true,
            cnpjCpf: true,
            telefoneWhatsapp: true,
          },
        },
        itens: {
          select: {
            id: true,
            produtoNome: true,
            quantidade: true,
            precoUnit: true,
          },
        },
      },
      orderBy: [{ criadoEm: "desc" }],
      take: 80,
    });

    const pagamentos = await ctx.prisma!.portalPedidoPagamento.findMany({
      where: { pedidoId: { in: candidatos.map(p => p.id) } },
      select: { pedidoId: true, status: true },
    });
    const pagamentoPorPedido = new Map(
      pagamentos.map(p => [p.pedidoId, p.status] as const)
    );

    const contaAzulIds = [
      ...new Set(
        candidatos
          .map(p => p.contaAzulCustomerId?.trim())
          .filter((id): id is string => Boolean(id))
      ),
    ];
    const regras = contaAzulIds.length
      ? await ctx.prisma!.regraComercialCliente.findMany({
          where: { contaAzulCustomerId: { in: contaAzulIds } },
          select: { contaAzulCustomerId: true, prazoBoletoDias: true },
        })
      : [];
    const regraPorConta = new Map(
      regras.map(r => [r.contaAzulCustomerId, r] as const)
    );

    return candidatos
      .filter(p => {
        const statusPagamento = pagamentoPorPedido.get(p.id);
        return pedidoAguardandoAprovacaoSite({
          status: p.status,
          observacoes: p.observacoes,
          temPagamentoAguardandoOuPago: Boolean(
            statusPagamento && statusPagamento !== "CANCELADO"
          ),
        });
      })
      .map(p => {
        const total = p.itens.reduce((acc, it) => {
          const q = Number(it.quantidade);
          const pr = Number(it.precoUnit);
          return acc + (Number.isFinite(q) && Number.isFinite(pr) ? q * pr : 0);
        }, 0);
        const pessoaObs = pedidoPessoaSite(p.observacoes);
        const faturadoRegra = regraComercialEhFaturada(
          p.contaAzulCustomerId
            ? regraPorConta.get(p.contaAzulCustomerId) ?? null
            : null
        );
        const pagaAVista = pessoaObs || !faturadoRegra;
        return {
          id: p.id,
          dataEntrega: p.dataEntrega,
          criadoEm: p.criadoEm,
          observacoes: p.observacoes,
          tipoVenda: p.tipoVenda,
          cliente: p.cliente,
          itens: p.itens.map(it => ({
            id: it.id,
            produtoNome: it.produtoNome,
            quantidade: Number(it.quantidade),
            precoUnit: Number(it.precoUnit),
          })),
          total,
          pessoa: pagaAVista,
          pagaAVista,
          faturado: !pagaAVista,
          precisaAprovacao: true,
        };
      });
  }),

  aprovarPedidoSite: comercialProcedure
    .input(z.object({ pedidoId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      try {
        const result = await aprovarPedidoSitePortal({
          prisma: ctx.prisma!,
          pedidoId: input.pedidoId,
          usuario: { id: usuario.id, nome: usuario.nome },
        });
        const atualizado = await ctx.prisma!.pedidoOperacional.findUnique({
          where: { id: input.pedidoId },
          select: { dataEntrega: true },
        });
        return {
          success: true,
          pessoa: result.pessoa,
          pagaAVista: result.pagaAVista,
          faturado: result.faturado,
          pagamento: result.pagamento,
          dataEntrega: atualizado?.dataEntrega ?? null,
        };
      } catch (err) {
        trpcDeLojaErro(err);
      }
    }),

  rejeitarPedidoSite: comercialProcedure
    .input(
      z.object({
        pedidoId: z.string().min(1),
        motivo: z.string().max(500).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      try {
        const antes = await ctx.prisma!.pedidoOperacional.findUnique({
          where: { id: input.pedidoId },
          select: {
            dataEntrega: true,
            itens: { select: { produtoId: true } },
          },
        });
        await rejeitarPedidoSitePortal({
          prisma: ctx.prisma!,
          pedidoId: input.pedidoId,
          motivo: input.motivo,
          usuario: { id: usuario.id, nome: usuario.nome },
        });
        if (antes) {
          await sincronizarEstoqueAposPedidos(ctx.prisma!, [
            {
              dataEntrega: antes.dataEntrega,
              produtoIds: antes.itens.map(i => i.produtoId),
            },
          ]).catch(err =>
            console.warn("[rejeitarPedidoSite] sync estoque semana", err)
          );
        }
        return { success: true };
      } catch (err) {
        trpcDeLojaErro(err);
      }
    }),

  /** Capacidade semanal da loja do site + reservado (pedidos da semana) + disponível. */
  estoqueSemanal: comercialProcedure
    .input(z.object({ dia: z.coerce.date() }))
    .query(async ({ ctx, input }) => {
      const inicio = inicioSemana(input.dia);
      const fim = fimSemana(input.dia);
      const produtos = await ctx.prisma!.produtoComercial.findMany({
        where: {
          importadoOperacao: true,
          ativo: true,
          OR: [
            { visivelPortal: true },
            { estoqueLoja: { not: null } },
            // Potes Broto/Microverdes entram mesmo sem vitrine (reserva unificada).
            {
              AND: [
                { categoria: "Microverdes" },
                {
                  OR: [
                    { nome: { contains: "Broto" } },
                    { nome: { contains: "Microverde" } },
                  ],
                },
              ],
            },
          ],
        },
        select: {
          id: true,
          nome: true,
          categoria: true,
          modoCompra: true,
          visivelPortal: true,
          estoqueLoja: true,
        },
        orderBy: [{ categoria: "asc" }, { nome: "asc" }],
      });
      const planejados = await ctx.prisma!.estoqueSemanalPortal.findMany({
        where: { semanaInicio: inicio },
        select: { produtoId: true, quantidade: true, atualizadoEm: true },
      });
      const planejadoMap = new Map(
        planejados.map(p => [p.produtoId, p] as const)
      );
      const reservado = await reservadoPorProdutoComPotesMicroverde(
        ctx.prisma!,
        inicio,
        produtos.map(p => ({ id: p.id, nome: p.nome })),
      );
      const rotulo = `${String(inicio.getDate()).padStart(2, "0")}/${String(inicio.getMonth() + 1).padStart(2, "0")}–${String(fim.getDate()).padStart(2, "0")}/${String(fim.getMonth() + 1).padStart(2, "0")}`;
      const itensBrutos = produtos.map(p => {
        const plan = planejadoMap.get(p.id);
        const quantidade = plan ? Number(plan.quantidade) : null;
        const res = reservado.get(p.id) ?? 0;
        // Pode ficar negativo quando a reserva passa do planejado (painel operacional).
        const disponivel =
          quantidade == null
            ? null
            : Math.round((quantidade - res) * 1000) / 1000;
        return {
          produtoId: p.id,
          nome: p.nome,
          categoria: p.categoria,
          modoCompra: p.modoCompra,
          visivelPortal: p.visivelPortal,
          estoqueLoja: p.estoqueLoja == null ? null : Number(p.estoqueLoja),
          quantidade,
          reservado: res,
          disponivel,
          atualizadoEm: plan?.atualizadoEm ?? null,
        };
      });
      return {
        semanaInicio: inicio,
        semanaFim: fim,
        rotulo,
        itens: colapsarItensEstoqueSemanalPotes(itensBrutos),
      };
    }),

  salvarEstoqueSemanal: comercialProcedure
    .input(
      z.object({
        dia: z.coerce.date(),
        itens: z
          .array(
            z.object({
              produtoId: z.string().min(1),
              /** null = remove o planejado da semana (não sincroniza loja). */
              quantidade: z.number().min(0).max(999999).nullable(),
            })
          )
          .min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      const inicio = inicioSemana(input.dia);
      const ids = input.itens.map(i => i.produtoId);
      const existentes = await ctx.prisma!.produtoComercial.findMany({
        where: { id: { in: ids } },
        select: { id: true },
      });
      const ok = new Set(existentes.map(p => p.id));
      for (const item of input.itens) {
        if (!ok.has(item.produtoId)) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: `Produto ${item.produtoId} não encontrado`,
          });
        }
        if (item.quantidade == null) {
          await ctx.prisma!.estoqueSemanalPortal.deleteMany({
            where: { semanaInicio: inicio, produtoId: item.produtoId },
          });
          continue;
        }
        await ctx.prisma!.estoqueSemanalPortal.upsert({
          where: {
            semanaInicio_produtoId: {
              semanaInicio: inicio,
              produtoId: item.produtoId,
            },
          },
          create: {
            semanaInicio: inicio,
            produtoId: item.produtoId,
            quantidade: item.quantidade.toFixed(3),
            atualizadoPorId: usuario.id,
          },
          update: {
            quantidade: item.quantidade.toFixed(3),
            atualizadoPorId: usuario.id,
          },
        });
      }
      await sincronizarEstoqueLojaDaSemana(ctx.prisma!, inicio, ids);
      return { success: true, semanaInicio: inicio };
    }),

  clientes: comercialProcedure
    .input(
      z.object({
        busca: z.string().optional(),
        dia: z.coerce.date().optional(),
        limite: z.number().min(1).max(100).default(50),
      })
    )
    .query(async ({ ctx, input }) => {
      const whereBusca = input.busca?.trim()
        ? {
            OR: [
              { nome: { contains: input.busca.trim() } },
              { cnpjCpf: { contains: input.busca.trim() } },
              { externalId: { contains: input.busca.trim() } },
              { telefoneWhatsapp: { contains: input.busca.trim() } },
            ],
          }
        : {};
      const idsNoDia =
        input.dia && !antesDoCortePedidos(input.dia)
          ? await ctx.prisma!.pedidoOperacional.findMany({
              where: {
                dataEntrega: {
                  gte: inicioComCortePedidos(input.dia),
                  lte: fimDia(input.dia),
                },
              },
              select: { contaAzulCustomerId: true },
              distinct: ["contaAzulCustomerId"],
            })
          : null;

      return ctx.prisma!.cliente.findMany({
        where: {
          externalId: {
            not: null,
            ...(idsNoDia
              ? { in: idsNoDia.map(r => r.contaAzulCustomerId) }
              : {}),
          },
          // Emissão usa só clientes ativos (status no Conta Azul / relacionamento local).
          ...(idsNoDia
            ? {}
            : { statusRelacionamento: { not: StatusRelacionamento.INATIVO } }),
          ...whereBusca,
        },
        orderBy: { nome: "asc" },
        take: input.limite,
        select: {
          id: true,
          externalId: true,
          nome: true,
          cnpjCpf: true,
          contatoPrincipal: true,
          emailPrincipal: true,
          telefoneWhatsapp: true,
        },
      });
    }),

  contextoCliente: comercialProcedure
    .input(z.object({ contaAzulCustomerId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const cliente = await ctx.prisma!.cliente.findUnique({
        where: { externalId: input.contaAzulCustomerId },
        select: {
          id: true,
          externalId: true,
          nome: true,
          cnpjCpf: true,
          contatoPrincipal: true,
          emailPrincipal: true,
          telefoneWhatsapp: true,
        },
      });
      if (!cliente)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Cliente Conta Azul não encontrado",
        });
      const regra = await ctx.prisma!.regraComercialCliente.findUnique({
        where: { contaAzulCustomerId: input.contaAzulCustomerId },
        include: {
          precosEspeciais: { include: { produto: true } },
          padraoDias: {
            include: { itens: { include: { produto: { select: { id: true, nome: true } } } } },
            orderBy: { diaSemana: "asc" },
          },
        },
      });
      const padraoPedido = (regra?.padraoDias ?? []).map(dia => ({
        diaSemana: dia.diaSemana,
        itens: dia.itens.map(it => ({
          produtoId: it.produtoId,
          produtoNome: it.produto.nome,
          quantidade: Number(it.quantidade),
          observacoes: it.observacoes,
        })),
      }));
      const regraEfetiva = regra
        ? {
            ...regra,
            acumulaPedidos: acumulaPedidosEfetivo(regra.acumulaPedidos, cliente.nome),
            // Number plain para o input controlado da UI (evita Decimal quebrar o campo).
            valorTaxaEntrega:
              regra.valorTaxaEntrega == null ? null : Number(regra.valorTaxaEntrega),
            descontoBoletoPercentual:
              regra.descontoBoletoPercentual == null
                ? null
                : Number(regra.descontoBoletoPercentual),
            prazoBoletoDias: regra.prazoBoletoDias,
            precosEspeciais: regra.precosEspeciais.map((p) => ({
              ...p,
              preco: Number(p.preco),
            })),
            padraoPedido,
          }
        : regra;
      if (deveOcultarValores(ctx)) {
        const regraSemValores = regraEfetiva
          ? {
              ...regraEfetiva,
              valorTaxaEntrega: null,
              precosEspeciais: [],
              // Mantém descontoBoletoPercentual para não zerar ao regravar a regra.
            }
          : regraEfetiva;
        return { cliente, regra: regraSemValores, semRegras: !regra };
      }
      return { cliente, regra: regraEfetiva, semRegras: !regra };
    }),

  avisoAvariasCliente: comercialProcedure
    .input(
      z.object({
        contaAzulCustomerId: z.string().min(1),
        dia: z.coerce.date(),
        janelaDias: z.number().int().min(1).max(60).default(14),
      })
    )
    .query(async ({ ctx, input }) => {
      const fim = fimDia(input.dia);
      const inicio = inicioDia(
        adicionarDias(input.dia, -(input.janelaDias - 1))
      );
      const dataPedidoBase = inicioDia(adicionarDias(input.dia, -7));
      const pedidoBase = await ctx.prisma!.pedidoOperacional.findFirst({
        where: {
          contaAzulCustomerId: input.contaAzulCustomerId,
          dataEntrega: { gte: dataPedidoBase, lte: fimDia(dataPedidoBase) },
          status: { not: "CANCELADO" },
        },
        select: { id: true, dataEntrega: true, criadoEm: true },
        orderBy: { criadoEm: "desc" },
      });
      const avarias = await ctx.prisma!.pedidoOperacionalAvaria.findMany({
        where: {
          contaAzulCustomerId: input.contaAzulCustomerId,
          dataEntrega: {
            gte: pedidoBase ? inicioDia(pedidoBase.dataEntrega) : inicio,
            lte: fim,
          },
          ...(pedidoBase ? { criadoEm: { gt: pedidoBase.criadoEm } } : {}),
        },
        include: {
          criadoPor: { select: { nome: true, email: true } },
          pedido: { select: { id: true, status: true, tipoVenda: true } },
        },
        orderBy: [{ dataEntrega: "desc" }, { criadoEm: "desc" }],
      });

      const resumoPorProduto = new Map<
        string,
        {
          produtoId: string;
          produtoNome: string;
          categoria: string | null;
          quantidade: number;
        }
      >();
      let quantidadeTotal = 0;
      for (const avaria of avarias) {
        const quantidade = Number(avaria.quantidade ?? 0) || 0;
        quantidadeTotal += quantidade;
        const atual = resumoPorProduto.get(avaria.produtoId) ?? {
          produtoId: avaria.produtoId,
          produtoNome: avaria.produtoNome,
          categoria: avaria.categoria,
          quantidade: 0,
        };
        atual.quantidade += quantidade;
        resumoPorProduto.set(avaria.produtoId, atual);
      }

      return {
        janelaDias: input.janelaDias,
        inicio,
        fim,
        criterio: pedidoBase ? "APOS_PEDIDO_SEMANA_ANTERIOR" : "JANELA_RECENTE",
        pedidoBase,
        possuiAvarias: avarias.length > 0,
        quantidadeTotal,
        produtos: Array.from(resumoPorProduto.values()).sort(
          (a, b) =>
            b.quantidade - a.quantidade ||
            a.produtoNome.localeCompare(b.produtoNome, "pt-BR")
        ),
        lancamentos: avarias.map(a => ({
          id: a.id,
          pedidoId: a.pedidoId,
          dataEntrega: a.dataEntrega,
          produtoId: a.produtoId,
          produtoNome: a.produtoNome,
          categoria: a.categoria,
          quantidade: Number(a.quantidade ?? 0) || 0,
          observacoes: a.observacoes,
          criadoPor: a.criadoPor,
          pedido: a.pedido,
        })),
      };
    }),

  produtos: comercialProcedure
    .input(
      z
        .object({
          incluirInativos: z.boolean().default(false),
          apenasOperacao: z.boolean().default(true),
          busca: z.string().optional(),
        })
        .default({ incluirInativos: false, apenasOperacao: true })
    )
    .query(async ({ ctx, input }) => {
      const produtos = await ctx.prisma!.produtoComercial.findMany({
        where: {
          ...(input.apenasOperacao
            ? {
                contaAzulProdutoId: { not: null },
                importadoOperacao: true,
                ativo: true,
              }
            : input.incluirInativos
              ? { contaAzulProdutoId: { not: null } }
              : { contaAzulProdutoId: { not: null }, ativo: true }),
          ...(input.busca?.trim()
            ? { nome: { contains: input.busca.trim() } }
            : {}),
        },
        orderBy: [{ ativo: "desc" }, { nome: "asc" }],
        include: { _count: { select: { itensPedido: true } } },
      });
      return produtos.map(p => ({
        ...p,
        precoBase: deveOcultarValores(ctx) ? null : p.precoBase,
        usoPedidos: p._count.itensPedido,
      }));
    }),

  catalogoContaAzul: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z
        .object({
          busca: z.string().optional(),
          apenasDisponiveis: z.boolean().default(true),
          somenteAtivosContaAzul: z.boolean().default(true),
        })
        .default({ apenasDisponiveis: true, somenteAtivosContaAzul: true })
    )
    .query(async ({ ctx, input }) => {
      const busca = input.busca?.trim();
      const and: Prisma.ProdutoComercialWhereInput[] = [
        { contaAzulProdutoId: { not: null } },
      ];
      // Sem busca: só o que ainda pode ser ativado. Com busca: mostra também
      // o que já está na operação (evita achar que "sumiu").
      if (input.apenasDisponiveis && !busca) {
        and.push({
          OR: [{ importadoOperacao: false }, { ativo: false }],
        });
      }
      if (input.somenteAtivosContaAzul) {
        and.push({
          OR: [
            { statusContaAzul: { in: ["ATIVO", "ACTIVE"] } },
            { statusContaAzul: null },
          ],
        });
      }
      if (busca) {
        and.push({
          OR: [
            { nome: { contains: busca } },
            { sku: { contains: busca } },
          ],
        });
      }
      const produtos = await ctx.prisma!.produtoComercial.findMany({
        where: { AND: and },
        orderBy: [{ nome: "asc" }],
      });
      return produtos;
    }),

  sincronizarCatalogoContaAzul: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z
        .object({
          /** Busca pontual no Conta Azul (nome/SKU) — acelera achar produto novo. */
          busca: z.string().trim().min(1).max(120).optional(),
        })
        .default({}),
    )
    .mutation(async ({ ctx, input }) => {
      if (!ctx.comercialEnv) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Ambiente comercial indisponível.",
        });
      }
      const busca = input.busca?.trim() || undefined;
      // Aguarda o sync e devolve contagem — antes era fire-and-forget e a UI
      // só atualizava após 5s, sem saber se falhou ou se o produto entrou.
      const resultado = await sincronizarCatalogoProdutosContaAzulExclusivo(
        ctx.prisma!,
        ctx.comercialEnv,
        busca
          ? {
              busca,
              sku: /^[A-Za-z0-9._-]{2,40}$/.test(busca) ? busca : undefined,
            }
          : undefined,
      );
      return { status: "ok" as const, ...resultado, busca: busca ?? null };
    }),

  importarProdutosContaAzul: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(z.object({ produtoIds: z.array(z.string().min(1)).min(1) }))
    .mutation(async ({ ctx, input }) =>
      importarProdutosParaOperacao(ctx.prisma!, input.produtoIds)
    ),

  /**
   * Repara: desativa na operação produtos INATIVOS no Conta Azul.
   * Use após sync do catálogo para atualizar statusContaAzul.
   */
  repararProdutosInativosContaAzul: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z
        .object({
          sincronizarAntes: z.boolean().default(true),
        })
        .default({ sincronizarAntes: true }),
    )
    .mutation(async ({ ctx, input }) => {
      if (!ctx.comercialEnv) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Ambiente comercial indisponível.",
        });
      }
      let sync: Awaited<
        ReturnType<typeof sincronizarCatalogoProdutosContaAzul>
      > | null = null;
      if (input.sincronizarAntes) {
        sync = await sincronizarCatalogoProdutosContaAzulExclusivo(
          ctx.prisma!,
          ctx.comercialEnv,
        );
      }
      const reparo = await desativarProdutosInativosNoContaAzul(ctx.prisma!);
      return { sync, reparo };
    }),

  /** Atualização parcial do cadastro (página Produtos): só grava os campos enviados. */
  atualizarCadastroProduto: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        id: z.string().min(1),
        categoria: z.string().nullable().optional(),
        modoCompra: modoCompraSchema.optional(),
        fatorCompraUnidade: nullablePositiveNumber,
        rendimentoPorKg: nullablePositiveNumber,
        mixAtivo: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const existente = await ctx.prisma!.produtoComercial.findUnique({
        where: { id: input.id },
        select: { id: true, contaAzulProdutoId: true },
      });
      if (!existente) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Produto não encontrado." });
      }
      if (!existente.contaAzulProdutoId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Este produto não veio do Conta Azul e não pode ser usado na operação.",
        });
      }
      const data: Prisma.ProdutoComercialUpdateInput = {};
      if (input.categoria !== undefined) data.categoria = input.categoria?.trim() || null;
      if (input.modoCompra !== undefined) data.modoCompra = input.modoCompra;
      if (input.fatorCompraUnidade !== undefined) {
        data.fatorCompraUnidade =
          input.fatorCompraUnidade == null ? null : new Prisma.Decimal(input.fatorCompraUnidade);
      }
      if (input.rendimentoPorKg !== undefined) {
        data.rendimentoPorKg =
          input.rendimentoPorKg == null ? null : new Prisma.Decimal(input.rendimentoPorKg);
      }
      if (input.mixAtivo !== undefined) data.mixAtivo = input.mixAtivo;
      return ctx.prisma!.produtoComercial.update({ where: { id: input.id }, data });
    }),

  salvarProduto: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(produtoInput)
    .mutation(async ({ ctx, input }) => {
      if (!input.id) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Produtos devem ser importados do catálogo Conta Azul. Sincronize e selecione os itens na aba Produtos.",
        });
      }
      const existente = await ctx.prisma!.produtoComercial.findUnique({
        where: { id: input.id },
      });
      if (!existente)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Produto não encontrado.",
        });
      if (!existente.contaAzulProdutoId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Este produto não veio do Conta Azul e não pode ser usado na operação.",
        });
      }
      const data = {
        nome: existente.nome,
        categoria: input.categoria?.trim() || null,
        ativo: input.ativo,
        modoCompra: input.modoCompra,
        fatorCompraUnidade:
          input.fatorCompraUnidade == null
            ? null
            : new Prisma.Decimal(input.fatorCompraUnidade),
        rendimentoPorKg:
          input.rendimentoPorKg == null
            ? null
            : new Prisma.Decimal(input.rendimentoPorKg),
        ocultoListaCompra: input.ocultoListaCompra,
        mixAtivo: input.mixAtivo,
        mixFolhaLeve: input.mixFolhaLeve,
        mixProdutoReferenciaId: input.mixProdutoReferenciaId || null,
        mixVariedades: input.mixVariedades
          ? (input.mixVariedades as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      };
      return ctx.prisma!.produtoComercial.update({
        where: { id: input.id },
        data,
      });
    }),

  excluirProduto: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const usos = await ctx.prisma!.pedidoOperacionalItem.count({
        where: { produtoId: input.id },
      });
      if (usos > 0) {
        // Volta ao catálogo "Disponíveis" para poder reativar depois.
        return ctx.prisma!.produtoComercial.update({
          where: { id: input.id },
          data: { ativo: false, importadoOperacao: false },
        });
      }
      return ctx.prisma!.produtoComercial.delete({ where: { id: input.id } });
    }),

  salvarRegraCliente: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        contaAzulCustomerId: z.string().min(1),
        observacoesGerais: z.string().nullable().optional(),
        tipoVendaPadrao: tipoVendaSchema.nullable().optional(),
        periodoEntrega: periodoEntregaSchema,
        /** Dias de entrega: getDay() 0=Dom … 6=Sáb. Ex.: [1,4] = Seg e Qui. */
        diasEntrega: z
          .array(z.number().int().min(0).max(6))
          .max(7)
          .nullable()
          .optional(),
        horarioMaximoEntrega: z.string().nullable().optional(),
        cobraTaxaEntrega: z.boolean().default(false),
        valorTaxaEntrega: nullableNonNegativeNumber,
        prazoBoletoDias: nullableNonNegativeInt,
        descontoBoletoPercentual: z.preprocess(
          (value) => {
            if (value === "" || value == null) return null;
            if (typeof value === "string") {
              const normalized = value.trim().replace(",", ".");
              return normalized === "" ? null : Number(normalized);
            }
            return value;
          },
          z.number().min(0).max(100).nullable().optional(),
        ),
        acumulaPedidos: z.boolean().default(false),
        diasAcumulo: nullableNonNegativeInt,
        prazoBoletoAcumuloDias: nullableNonNegativeInt,
        precosEspeciais: z
          .array(
            z.object({ produtoId: z.string(), preco: z.number().nonnegative() })
          )
          .default([]),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      const cliente = await ctx.prisma!.cliente.findUnique({
        where: { externalId: input.contaAzulCustomerId },
      });
      if (!cliente)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Cliente Conta Azul não encontrado",
        });
      const diasEntregaJson =
        input.diasEntrega === undefined
          ? undefined
          : input.diasEntrega == null || input.diasEntrega.length === 0
            ? Prisma.JsonNull
            : ([...new Set(input.diasEntrega)].sort((a, b) => a - b) as Prisma.InputJsonValue);

      return ctx.prisma!.$transaction(async tx => {
        const regra = await tx.regraComercialCliente.upsert({
          where: { contaAzulCustomerId: input.contaAzulCustomerId },
          create: {
            contaAzulCustomerId: input.contaAzulCustomerId,
            observacoesGerais: input.observacoesGerais?.trim() || null,
            tipoVendaPadrao: input.tipoVendaPadrao ?? null,
            periodoEntrega: input.periodoEntrega ?? null,
            ...(diasEntregaJson !== undefined ? { diasEntrega: diasEntregaJson } : {}),
            horarioMaximoEntrega: input.horarioMaximoEntrega || null,
            cobraTaxaEntrega: input.cobraTaxaEntrega,
            valorTaxaEntrega:
              input.cobraTaxaEntrega && input.valorTaxaEntrega != null
                ? new Prisma.Decimal(input.valorTaxaEntrega)
                : null,
            prazoBoletoDias: input.prazoBoletoDias ?? null,
            descontoBoletoPercentual:
              input.descontoBoletoPercentual == null
                ? null
                : new Prisma.Decimal(input.descontoBoletoPercentual),
            acumulaPedidos: input.acumulaPedidos,
            diasAcumulo: input.diasAcumulo ?? null,
            prazoBoletoAcumuloDias: input.prazoBoletoAcumuloDias ?? null,
          },
          update: {
            observacoesGerais: input.observacoesGerais?.trim() || null,
            tipoVendaPadrao: input.tipoVendaPadrao ?? null,
            periodoEntrega: input.periodoEntrega ?? null,
            ...(diasEntregaJson !== undefined ? { diasEntrega: diasEntregaJson } : {}),
            horarioMaximoEntrega: input.horarioMaximoEntrega || null,
            cobraTaxaEntrega: input.cobraTaxaEntrega,
            valorTaxaEntrega:
              input.cobraTaxaEntrega && input.valorTaxaEntrega != null
                ? new Prisma.Decimal(input.valorTaxaEntrega)
                : null,
            prazoBoletoDias: input.prazoBoletoDias ?? null,
            descontoBoletoPercentual:
              input.descontoBoletoPercentual == null
                ? null
                : new Prisma.Decimal(input.descontoBoletoPercentual),
            acumulaPedidos: input.acumulaPedidos,
            diasAcumulo: input.diasAcumulo ?? null,
            prazoBoletoAcumuloDias: input.prazoBoletoAcumuloDias ?? null,
          },
        });
        await tx.precoEspecialCliente.deleteMany({
          where: { regraId: regra.id },
        });
        if (input.precosEspeciais.length > 0) {
          await tx.precoEspecialCliente.createMany({
            data: input.precosEspeciais.map(p => ({
              regraId: regra.id,
              produtoId: p.produtoId,
              preco: new Prisma.Decimal(p.preco),
            })),
          });
        }
        return tx.regraComercialCliente.findUnique({
          where: { id: regra.id },
          include: { precosEspeciais: { include: { produto: true } } },
        });
      });
    }),

  /**
   * Salva o padrão de pedido (template) por dia da semana na regra comercial.
   * Este é a "verdade" para a cópia semanal — alterações na emissão não o afetam.
   */
  salvarPadraoPedido: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        contaAzulCustomerId: z.string().min(1),
        padraoPedido: z.array(
          z.object({
            diaSemana: z.number().int().min(0).max(6),
            itens: z.array(
              z.object({
                produtoId: z.string().min(1),
                quantidade: z.number().positive(),
                observacoes: z.string().nullish(),
              })
            ),
          })
        ),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Usuário comercial não identificado" });

      const regra = await ctx.prisma!.regraComercialCliente.findUnique({
        where: { contaAzulCustomerId: input.contaAzulCustomerId },
      });
      if (!regra)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Regra comercial do cliente não encontrada. Salve a regra antes de definir o padrão.",
        });

      // Validate all produtoIds exist and are active
      const allProdutoIds = Array.from(
        new Set(input.padraoPedido.flatMap(d => d.itens.map(i => i.produtoId))),
      );
      if (allProdutoIds.length > 0) {
        const found = await ctx.prisma!.produtoComercial.count({
          where: { id: { in: allProdutoIds }, ativo: true, importadoOperacao: true },
        });
        if (found !== allProdutoIds.length)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Um ou mais produtos não existem ou não estão ativos na operação.",
          });
      }

      // Auto-add days to diasEntrega if padrão has items for days not yet in the rule
      const diasComItens = input.padraoPedido
        .filter(d => d.itens.length > 0)
        .map(d => d.diaSemana);
      const diasEntregaAtual = normalizarDiasEntregaRegra(regra.diasEntrega);
      const diasNovos = diasComItens.filter(d => !diasEntregaAtual.includes(d));
      if (diasNovos.length > 0) {
        const diasAtualizados = Array.from(new Set([...diasEntregaAtual, ...diasNovos])).sort((a, b) => a - b);
        await ctx.prisma!.regraComercialCliente.update({
          where: { id: regra.id },
          data: { diasEntrega: diasAtualizados as Prisma.InputJsonValue },
        });
      }

      await ctx.prisma!.$transaction(async tx => {
        // Delete all existing days+items for this rule
        await tx.regraComercialPedidoDia.deleteMany({ where: { regraId: regra.id } });

        // Create days that have items
        for (const dia of input.padraoPedido) {
          if (dia.itens.length === 0) continue;
          const diaRecord = await tx.regraComercialPedidoDia.create({
            data: {
              regraId: regra.id,
              diaSemana: dia.diaSemana,
            },
          });
          await tx.regraComercialPedidoItem.createMany({
            data: dia.itens.map(item => ({
              diaId: diaRecord.id,
              produtoId: item.produtoId,
              quantidade: new Prisma.Decimal(item.quantidade),
              observacoes: item.observacoes?.trim() || null,
            })),
          });
        }
      });

      return { ok: true };
    }),

  /**
   * Importa o padrão de pedido a partir da emissão da semana atual (ou informada).
   * Para cada dia que o cliente tem pedido não-cancelado, cria o template correspondente.
   */
  importarPadraoDaEmissao: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        contaAzulCustomerId: z.string().min(1),
        /** Qualquer dia da semana de referência; default = hoje. */
        dia: z.coerce.date().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Usuário comercial não identificado" });

      const regra = await ctx.prisma!.regraComercialCliente.findUnique({
        where: { contaAzulCustomerId: input.contaAzulCustomerId },
      });
      if (!regra)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Regra comercial do cliente não encontrada.",
        });

      const refDate = input.dia ?? new Date();
      const semInicio = inicioSemana(refDate);
      const semFim = fimSemana(refDate);

      const pedidos = await ctx.prisma!.pedidoOperacional.findMany({
        where: {
          contaAzulCustomerId: input.contaAzulCustomerId,
          dataEntrega: { gte: semInicio, lte: semFim },
          status: { not: "CANCELADO" },
        },
        include: { itens: true },
        orderBy: { criadoEm: "asc" },
      });

      if (pedidos.length === 0)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Nenhum pedido não-cancelado encontrado na semana para este cliente.",
        });

      // Group by DOW, take first pedido per DOW
      const porDow = new Map<number, typeof pedidos[0]>();
      for (const p of pedidos) {
        const dow = diaSemana(p.dataEntrega);
        if (!porDow.has(dow)) porDow.set(dow, p);
      }

      await ctx.prisma!.$transaction(async tx => {
        await tx.regraComercialPedidoDia.deleteMany({ where: { regraId: regra.id } });

        for (const entry of Array.from(porDow.entries())) {
          const [dow, pedido] = entry;
          if (pedido.itens.length === 0) continue;
          const diaRecord = await tx.regraComercialPedidoDia.create({
            data: { regraId: regra.id, diaSemana: dow },
          });
          await tx.regraComercialPedidoItem.createMany({
            data: pedido.itens.map((item: typeof pedido.itens[number]) => ({
              diaId: diaRecord.id,
              produtoId: item.produtoId,
              quantidade: item.quantidade,
              observacoes: item.observacoes,
            })),
          });
        }
      });

      return { ok: true, diasImportados: Array.from(porDow.keys()).sort((a, b) => a - b) };
    }),

  agenda: comercialProcedure
    .input(
      z.object({
        dia: z.coerce.date().optional(),
        contaAzulCustomerId: z.string().optional(),
        busca: z.string().optional(),
      })
    )
    .query(async ({ ctx, input }) => {
      if (input.dia && antesDoCortePedidos(input.dia)) return [];
      const whereDia = input.dia
        ? {
            dataEntrega: {
              gte: inicioComCortePedidos(input.dia),
              lte: fimDia(input.dia),
            },
          }
        : { dataEntrega: { gte: CORTE_INICIO_PEDIDOS } };
      const busca = input.busca?.trim();
      const pedidos = await ctx.prisma!.pedidoOperacional.findMany({
        where: {
          ...whereDia,
          ...(input.contaAzulCustomerId
            ? { contaAzulCustomerId: input.contaAzulCustomerId }
            : {}),
          ...(busca
            ? {
                OR: [
                  { observacoes: { contains: busca } },
                  { cliente: { nome: { contains: busca } } },
                  { itens: { some: { produtoNome: { contains: busca } } } },
                  { itens: { some: { categoria: { contains: busca } } } },
                ],
              }
            : {}),
        },
        orderBy: [
          { dataEntrega: "asc" },
          { cliente: { nome: "asc" } },
          { criadoEm: "desc" },
        ],
        include: {
          cliente: { include: { regraComercial: true } },
          itens: { include: { produto: true } },
          avarias: {
            include: {
              produto: true,
              criadoPor: { select: { nome: true, email: true } },
            },
          },
          criadoPor: { select: { nome: true, email: true } },
          editadoPor: { select: { nome: true, email: true } },
        },
      });
      const pedidosOperacao = pedidos.filter(p =>
        pedidoSiteLiberadoNaOperacao({
          status: p.status,
          observacoes: p.observacoes,
        })
      );
      const alertas = await alertasAvariasDepoisPedidoOrigem(
        ctx.prisma!,
        pedidosOperacao
      );
      return pedidosOperacao.sort(compararEntregaPorRegra).map(pedido => {
        const base = deveOcultarValores(ctx)
          ? ocultarValoresPedido(pedido)
          : pedido;
        return {
          ...base,
          origemSite: pedidoDoSite(pedido.observacoes),
          precoSite: pedido.canalPreco === "SITE" || pedidoDoSite(pedido.observacoes),
          itens: base.itens.map(comNomeCatalogoProduto),
          avarias: base.avarias.map(comNomeCatalogoProduto),
          alertaAvariasPendentes: alertas.get(pedido.id) ?? null,
        };
      });
    }),

  /**
   * Lê texto do PDF (pdf-parse, sem OpenAI) e casa cliente/produtos do catálogo.
   * Não grava — o usuário confirma na tela split (PDF × rascunho).
   */
  analisarPedidoPdf: comercialProcedure
    .input(
      z.object({
        arquivoNome: z.string().min(1).max(240),
        pdfBase64: z.string().min(32).max(16_000_000),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (!ctx.comercialUsuario) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      }
      const [clientes, produtos] = await Promise.all([
        ctx.prisma!.cliente.findMany({
          where: { externalId: { not: null } },
          select: { externalId: true, nome: true, cnpjCpf: true },
          orderBy: { nome: "asc" },
          take: 800,
        }),
        ctx.prisma!.produtoComercial.findMany({
          where: {
            ativo: true,
            importadoOperacao: true,
            contaAzulProdutoId: { not: null },
          },
          select: { id: true, nome: true, sku: true },
          orderBy: { nome: "asc" },
          take: 800,
        }),
      ]);

      try {
        return await analisarPedidoPdf({
          pdfBase64: input.pdfBase64,
          arquivoNome: input.arquivoNome,
          clientes: clientes
            .filter((c): c is { externalId: string; nome: string; cnpjCpf: string | null } =>
              Boolean(c.externalId),
            )
            .map((c) => ({
              externalId: c.externalId,
              nome: c.nome,
              cnpjCpf: c.cnpjCpf,
            })),
          produtos,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Falha ao analisar PDF.";
        throw new TRPCError({ code: "BAD_REQUEST", message: msg });
      }
    }),

  salvarPedido: comercialProcedure
    .input(
      z.object({
        id: z.string().optional(),
        contaAzulCustomerId: z.string().min(1, "Cliente é obrigatório"),
        dataEntrega: z.coerce.date(),
        tipoVenda: tipoVendaSchema,
        observacoes: z.string().optional(),
        /** SITE = pedido que veio do site (fechado por fora, ex.: WhatsApp): preço avulso do site. */
        canalPreco: z.enum(["SISTEMA", "SITE"]).optional(),
        freteCortesia: z.boolean().optional(),
        itens: z.array(itemPedidoInput).default([]),
        avarias: z.array(avariaPedidoInput).default([]),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      if (antesDoCortePedidos(input.dataEntrega)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Pedidos operacionais começam em 01/06/2026.",
        });
      }
      const cliente = await ctx.prisma!.cliente.findUnique({
        where: { externalId: input.contaAzulCustomerId },
      });
      if (!cliente)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Cliente Conta Azul não encontrado",
        });
      // Gate de fechamento semanal desativado — criação liberada mesmo com semana anterior aberta.
      if (!input.id) {
        await assertSemanaAnteriorFechada(ctx.prisma!, input.dataEntrega);
      }
      if (input.itens.length === 0 && input.avarias.length === 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Informe pelo menos um produto ou uma avaria",
        });
      }
      const produtoIds = Array.from(
        new Set([
          ...input.itens.map(i => i.produtoId),
          ...input.avarias.map(a => a.produtoId),
        ])
      );
      const produtos = await ctx.prisma!.produtoComercial.findMany({
        where: {
          id: { in: produtoIds },
          ativo: true,
          importadoOperacao: true,
          contaAzulProdutoId: { not: null },
        },
      });
      if (produtos.length !== produtoIds.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Um ou mais produtos não existem, não estão ativos na operação ou não foram importados do Conta Azul.",
        });
      }
      const produtoMap = new Map(produtos.map(p => [p.id, p]));
      const regra = await ctx.prisma!.regraComercialCliente.findUnique({
        where: { contaAzulCustomerId: input.contaAzulCustomerId },
        include: { precosEspeciais: true },
      });
      const precoEspecial = new Map(
        (regra?.precosEspeciais ?? []).map(p => [p.produtoId, p.preco])
      );

      try {
        // Auditoria FORA da transação: se a tabela de log estiver cheia (1114),
        // a edição de itens/data não pode ser revertida — o dashboard precisa refletir o salvo.
        const antes = input.id
          ? await ctx.prisma!.pedidoOperacional.findUnique({
              where: { id: input.id },
              include: { itens: true, avarias: true },
            })
          : null;
        // Pedido do portal (marcador nas observações) é sempre site; manual escolhe pelo campo.
        const canalPreco: CanalVenda = canalDoPedido({
          marcadoPeloPortal: pedidoDoSite(antes?.observacoes) || pedidoDoSite(input.observacoes),
          escolhido: input.canalPreco,
          gravado: antes?.canalPreco,
        });
        const recorrente = clienteRecorrente(
          regra
            ? { tipoVendaPadrao: regra.tipoVendaPadrao, temPrecosEspeciais: precoEspecial.size > 0 }
            : null,
        );

        const salvo = await comRecuperacaoEspacoMysql(ctx.prisma!, () =>
          ctx.prisma!.$transaction(async tx => {
            const baseData = {
              clienteId: cliente.id,
              contaAzulCustomerId: input.contaAzulCustomerId,
              dataEntrega: inicioDia(input.dataEntrega),
              diaSemana: diaSemana(input.dataEntrega),
              tipoVenda: input.tipoVenda,
              observacoes: input.observacoes?.trim() || null,
              canalPreco: canalPreco === "site" ? ("SITE" as const) : ("SISTEMA" as const),
              freteCortesia: input.freteCortesia ?? false,
              editadoPorId: usuario.id,
            };
            const pedido = input.id
              ? await tx.pedidoOperacional.update({
                  where: { id: input.id },
                  data: baseData,
                })
              : await tx.pedidoOperacional.create({
                  data: { ...baseData, criadoPorId: usuario.id },
                });
            if (input.id) {
              await tx.pedidoOperacionalItem.deleteMany({
                where: { pedidoId: pedido.id },
              });
              await tx.pedidoOperacionalAvaria.deleteMany({
                where: { pedidoId: pedido.id },
              });
            }
            if (input.itens.length > 0) {
              const prontoPorProduto = new Map<string, number>();
              for (const i of antes?.itens ?? []) {
                const qtd = Number(i.quantidade);
                const pronta = i.pronto
                  ? qtd
                  : Math.min(qtd, Number(i.quantidadePronta ?? 0));
                if (pronta > 0) {
                  prontoPorProduto.set(
                    i.produtoId,
                    (prontoPorProduto.get(i.produtoId) ?? 0) + pronta,
                  );
                }
              }
              await tx.pedidoOperacionalItem.createMany({
                data: input.itens.map(item => {
                  const produto = produtoMap.get(item.produtoId)!;
                  const especial = precoEspecial.get(item.produtoId);
                  const preco = precoUnitarioVenda({
                    canal: canalPreco,
                    precoBase: produto.precoBase,
                    margemSite: produto.margemSite,
                    precoEspecial: especial,
                    recorrente,
                  }).preco;
                  const disponivel = prontoPorProduto.get(produto.id) ?? 0;
                  const quantidadePronta = Math.min(item.quantidade, disponivel);
                  prontoPorProduto.set(produto.id, disponivel - quantidadePronta);
                  const pronto =
                    item.quantidade > 0 &&
                    quantidadePronta >= item.quantidade - 1e-9;
                  return {
                    pedidoId: pedido.id,
                    produtoId: produto.id,
                    produtoNome: produto.nome,
                    categoria: produto.categoria,
                    quantidade: new Prisma.Decimal(item.quantidade),
                    precoUnit: preco ?? null,
                    precoEspecial: Boolean(especial),
                    pronto,
                    quantidadePronta: new Prisma.Decimal(quantidadePronta),
                    observacoes: item.observacoes?.trim() || null,
                  };
                }),
              });
            }
            if (input.avarias.length > 0) {
              await tx.pedidoOperacionalAvaria.createMany({
                data: input.avarias.map(avaria => {
                  const produto = produtoMap.get(avaria.produtoId)!;
                  return {
                    pedidoId: pedido.id,
                    clienteId: cliente.id,
                    contaAzulCustomerId: input.contaAzulCustomerId,
                    dataEntrega: inicioDia(input.dataEntrega),
                    produtoId: produto.id,
                    produtoNome: produto.nome,
                    categoria: produto.categoria,
                    quantidade: new Prisma.Decimal(avaria.quantidade),
                    observacoes: avaria.observacoes?.trim() || null,
                    criadoPorId: usuario.id,
                  };
                }),
              });
            }
            return tx.pedidoOperacional.findUnique({
              where: { id: pedido.id },
              include: { cliente: true, itens: true, avarias: true },
            });
          }),
        );

        if (salvo) {
          await registrarAuditoria(
            ctx.prisma!,
            salvo.id,
            { id: usuario.id, nome: usuario.nome },
            input.id ? "pedido_editado" : "pedido_criado",
            antes,
            { ...salvo, itens: input.itens, avarias: input.avarias },
          ).catch(err => {
            console.warn("[salvarPedido] auditoria ignorada:", err);
          });
          if (
            antes &&
            pedidoJaEnviadoAoContaAzul(antes.statusEnvioContaAzul) &&
            alteracaoAfetaContaAzul({ antes, depois: salvo })
          ) {
            await marcarAlteradoAposEnvioCa(ctx.prisma!, {
              pedidoId: salvo.id,
              pedidoContaAzulId: salvo.pedidoContaAzulId,
              usuario: { id: usuario.id, nome: usuario.nome },
              antes: antes.itens,
              depois: salvo.itens,
            });
          }
          const produtoIds = Array.from(
            new Set([
              ...input.itens.map(i => i.produtoId),
              ...((antes?.itens ?? []) as Array<{ produtoId: string }>).map(
                i => i.produtoId
              ),
            ])
          );
          await sincronizarEstoqueAposPedidos(ctx.prisma!, [
            { dataEntrega: input.dataEntrega, produtoIds },
            ...(antes &&
            inicioDia(antes.dataEntrega).getTime() !==
              inicioDia(input.dataEntrega).getTime()
              ? [{ dataEntrega: antes.dataEntrega, produtoIds }]
              : []),
          ]).catch(err =>
            console.warn("[salvarPedido] sync estoque semana", err)
          );
        }
        return salvo;
      } catch (err) {
        if (
          err instanceof Error &&
          (err.message.includes("1114") || /table ['`].+['`] is full/i.test(err.message))
        ) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message:
              "Banco comercial sem espaço em disco. Rode `npm run comercial:liberar-espaco -- --emergencia` no servidor e tente de novo.",
          });
        }
        throw err;
      }
    }),

  alterarDataPedido: comercialProcedure
    .input(
      z.object({
        pedidoId: z.string().min(1),
        dataEntrega: z.coerce.date(),
        moverClienteDia: z.boolean().optional().default(true),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      if (antesDoCortePedidos(input.dataEntrega)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Pedidos operacionais começam em 01/06/2026.",
        });
      }

      const novaData = inicioDia(input.dataEntrega);
      const pedido = await ctx.prisma!.pedidoOperacional.findUnique({
        where: { id: input.pedidoId },
        include: { avarias: true },
      });
      if (!pedido)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Pedido não encontrado",
        });
      if (pedido.status === "CANCELADO") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Não é possível alterar a data de pedido cancelado.",
        });
      }
      if (inicioDia(pedido.dataEntrega).getTime() === novaData.getTime()) {
        return { success: true, unchanged: true };
      }

      await assertSemanaAnteriorFechada(ctx.prisma!, novaData);

      const dataAtual = inicioDia(pedido.dataEntrega);
      const pedidosAlvo = input.moverClienteDia
        ? await ctx.prisma!.pedidoOperacional.findMany({
            where: {
              contaAzulCustomerId: pedido.contaAzulCustomerId,
              dataEntrega: { gte: dataAtual, lte: fimDia(dataAtual) },
              status: { not: "CANCELADO" },
            },
            select: {
              id: true,
              dataEntrega: true,
              diaSemana: true,
              statusEnvioContaAzul: true,
            },
          })
        : [
            {
              id: pedido.id,
              dataEntrega: pedido.dataEntrega,
              diaSemana: pedido.diaSemana,
              statusEnvioContaAzul: pedido.statusEnvioContaAzul,
            },
          ];
      const pedidosAlvoIds = pedidosAlvo.map(p => p.id);
      const mudouDeSemana =
        inicioSemana(dataAtual).getTime() !== inicioSemana(novaData).getTime();
      const idsEnvioReiniciado = mudouDeSemana
        ? pedidosAlvo
            .filter(p => p.statusEnvioContaAzul !== "NAO_ENVIADO")
            .map(p => p.id)
        : [];

      await ctx.prisma!.$transaction(async tx => {
        await tx.pedidoOperacional.updateMany({
          where: { id: { in: pedidosAlvoIds } },
          data: {
            dataEntrega: novaData,
            diaSemana: diaSemana(novaData),
            editadoPorId: usuario.id,
          },
        });
        if (idsEnvioReiniciado.length > 0) {
          await tx.pedidoOperacional.updateMany({
            where: { id: { in: idsEnvioReiniciado } },
            data: {
              statusEnvioContaAzul: "NAO_ENVIADO",
              contaAzulEnvioExternalId: null,
              enviadoContaAzulEm: null,
              ultimoErroEnvioCa: null,
              alteradoAposEnvioCaEm: null,
              pedidoContaAzulId: null,
              sugestaoPedidoContaAzulId: null,
              statusConciliacao: "PLANEJADO",
              snapshotConciliacao: Prisma.DbNull,
            },
          });
        }
        await tx.pedidoOperacionalAvaria.updateMany({
          where: { pedidoId: { in: pedidosAlvoIds } },
          data: { dataEntrega: novaData },
        });
      });

      for (const pedidoAlvo of pedidosAlvo) {
        await registrarAuditoria(
          ctx.prisma!,
          pedidoAlvo.id,
          { id: usuario.id, nome: usuario.nome },
          "data_pedido_alterada",
          {
            dataEntrega: pedidoAlvo.dataEntrega,
            diaSemana: pedidoAlvo.diaSemana,
            statusEnvioContaAzul: pedidoAlvo.statusEnvioContaAzul,
          },
          {
            dataEntrega: novaData,
            diaSemana: diaSemana(novaData),
            envioContaAzulReiniciado: idsEnvioReiniciado.includes(pedidoAlvo.id),
          }
        ).catch(err => {
          console.warn("[alterarDataPedido] auditoria ignorada:", err);
        });
      }

      return {
        success: true,
        unchanged: false,
        pedidosMovidos: pedidosAlvoIds.length,
        dataEntrega: novaData,
      };
    }),

  /** Copia um único pedido operacional para a data escolhida (mantém o original). */
  copiarPedidoParaDia: comercialProcedure
    .input(
      z.object({
        pedidoId: z.string().min(1),
        dataEntrega: z.coerce.date(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      if (antesDoCortePedidos(input.dataEntrega)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Pedidos operacionais começam em 01/06/2026.",
        });
      }

      const dataDestino = inicioDia(input.dataEntrega);
      const pedidoOrigem = await ctx.prisma!.pedidoOperacional.findUnique({
        where: { id: input.pedidoId },
        include: { itens: true, cliente: { select: { nome: true } } },
      });
      if (!pedidoOrigem)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Pedido não encontrado",
        });
      if (pedidoOrigem.status === "CANCELADO") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Não é possível copiar pedido cancelado.",
        });
      }
      if (pedidoOrigem.itens.length === 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Pedido sem itens para copiar.",
        });
      }

      try {
        const novoPedido = await comRecuperacaoEspacoMysql(ctx.prisma!, () =>
          ctx.prisma!.$transaction(async tx => {
            const criado = await tx.pedidoOperacional.create({
              data: {
                clienteId: pedidoOrigem.clienteId,
                contaAzulCustomerId: pedidoOrigem.contaAzulCustomerId,
                dataEntrega: dataDestino,
                diaSemana: diaSemana(dataDestino),
                tipoVenda: pedidoOrigem.tipoVenda,
                status: "PENDENTE",
                statusConciliacao: "PLANEJADO",
                observacoes: pedidoOrigem.observacoes,
                freteCortesia: pedidoOrigem.freteCortesia,
                prioridadeEntrega: pedidoOrigem.prioridadeEntrega,
                criadoPorId: usuario.id,
                editadoPorId: usuario.id,
              },
            });

            await tx.pedidoOperacionalItem.createMany({
              data: pedidoOrigem.itens.map(item => ({
                pedidoId: criado.id,
                produtoId: item.produtoId,
                produtoNome: item.produtoNome,
                categoria: item.categoria,
                quantidade: item.quantidade,
                precoUnit: item.precoUnit,
                precoEspecial: item.precoEspecial,
                observacoes: item.observacoes,
              })),
            });

            await registrarAuditoria(
              tx as any,
              criado.id,
              { id: usuario.id, nome: usuario.nome },
              "pedido_copiado_para_dia",
              null,
              {
                pedidoOrigemId: pedidoOrigem.id,
                dataOrigem: pedidoOrigem.dataEntrega.toISOString(),
                dataDestino: dataDestino.toISOString(),
                clienteNome: pedidoOrigem.cliente?.nome ?? null,
              },
            );

            return criado;
          }),
        );

        return {
          success: true,
          pedidoId: novoPedido.id,
          dataEntrega: dataDestino,
          clienteNome: pedidoOrigem.cliente?.nome ?? pedidoOrigem.contaAzulCustomerId,
        };
      } catch (err) {
        if (
          err instanceof Error &&
          (err.message.includes("1114") || /table ['`].+['`] is full/i.test(err.message))
        ) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message:
              "Banco comercial sem espaço em disco. Rode `npm run comercial:liberar-espaco -- --emergencia` no servidor e tente de novo.",
          });
        }
        throw err;
      }
    }),

  /**
   * Copia pedidos para a semana destino.
   * Regras COM padrão: cria pedido por DOW do template (a "verdade"), com preços recalculados.
   * Regras SEM padrão: copia a emissão da semana anterior, remapeando o dia pela regra comercial.
   */
  copiarSemanaAnterior: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(z.object({ dia: z.coerce.date() }))
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });

      const semanaDestinoInicio = inicioSemana(input.dia);
      const semanaDestinoFim = fimSemana(input.dia);
      const semanaOrigemInicio = semanaAnteriorInicio(semanaDestinoInicio);
      const semanaOrigemFim = fimSemana(semanaOrigemInicio);

      // Gate de fechamento desativado — cópia liberada mesmo com semana anterior aberta.
      await assertSemanaAnteriorFechada(ctx.prisma!, semanaDestinoInicio);

      const [regras, clientesDestino, pedidosOrigem] = await Promise.all([
        ctx.prisma!.regraComercialCliente.findMany({
          include: {
            precosEspeciais: true,
            cliente: { select: { id: true, externalId: true, nome: true } },
            padraoDias: {
              include: {
                itens: {
                  include: { produto: { select: { id: true, nome: true, precoBase: true, categoria: true, ativo: true, importadoOperacao: true, contaAzulProdutoId: true } } },
                },
              },
            },
          },
        }),
        ctx.prisma!.pedidoOperacional.findMany({
          where: {
            dataEntrega: { gte: semanaDestinoInicio, lte: semanaDestinoFim },
          },
          select: { contaAzulCustomerId: true, dataEntrega: true },
        }),
        ctx.prisma!.pedidoOperacional.findMany({
          where: {
            dataEntrega: { gte: semanaOrigemInicio, lte: semanaOrigemFim },
            status: { not: "CANCELADO" },
          },
          include: { itens: true },
          orderBy: [
            { dataEntrega: "asc" },
            { prioridadeEntrega: "asc" },
            { criadoEm: "asc" },
          ],
        }),
      ]);

      const clientesJaNoDestino = new Set(
        clientesDestino.map(p => chaveDestinoCopia(p.contaAzulCustomerId, p.dataEntrega))
      );
      const pedidosOrigemPorCliente = new Map<string, typeof pedidosOrigem>();
      for (const pedido of pedidosOrigem) {
        const lista = pedidosOrigemPorCliente.get(pedido.contaAzulCustomerId) ?? [];
        lista.push(pedido);
        pedidosOrigemPorCliente.set(pedido.contaAzulCustomerId, lista);
      }

      let criados = 0;
      let ignorados = 0;
      let semPadrao = 0;
      let semOrigem = 0;
      let copiadosDoPadrao = 0;
      let copiadosDaSemanaAnterior = 0;
      let falhasEspaco = 0;
      const clientesComRegra = new Set(regras.map(r => r.contaAzulCustomerId));

      const falhaEspacoDisco = (err: unknown) =>
        err instanceof Error &&
        (err.message.includes("1114") ||
          /table ['`].+['`] is full/i.test(err.message) ||
          err.message.includes("sem espaço em disco") ||
          err.message.includes("3019") ||
          /undo log/i.test(err.message));

      const criarPedidoCopiado = async (opts: {
        clienteId: string | null;
        contaAzulCustomerId: string;
        dataDestino: Date;
        tipoVenda: "RECORRENTE_SEMANAL" | "RECORRENTE_QUINZENAL" | "PLANO" | "AVULSO";
        observacoes?: string | null;
        freteCortesia?: boolean;
        prioridadeEntrega?: number | null;
        itens: Array<{
          produtoId: string;
          produtoNome: string;
          categoria: string | null;
          quantidade: Prisma.Decimal | number;
          precoUnit: Prisma.Decimal | number | null;
          precoEspecial: boolean;
          observacoes: string | null;
        }>;
      }) => {
        await ctx.prisma!.$transaction(async tx => {
          const novoPedido = await tx.pedidoOperacional.create({
            data: {
              clienteId: opts.clienteId,
              contaAzulCustomerId: opts.contaAzulCustomerId,
              dataEntrega: opts.dataDestino,
              diaSemana: diaSemana(opts.dataDestino),
              tipoVenda: opts.tipoVenda,
              status: "PENDENTE",
              statusConciliacao: "PLANEJADO",
              observacoes: opts.observacoes ?? undefined,
              freteCortesia: opts.freteCortesia ?? false,
              prioridadeEntrega: opts.prioridadeEntrega ?? undefined,
              criadoPorId: usuario.id,
              editadoPorId: usuario.id,
            },
          });
          await tx.pedidoOperacionalItem.createMany({
            data: opts.itens.map(item => ({
              pedidoId: novoPedido.id,
              produtoId: item.produtoId,
              produtoNome: item.produtoNome,
              categoria: item.categoria,
              quantidade: item.quantidade,
              precoUnit: item.precoUnit,
              precoEspecial: item.precoEspecial,
              observacoes: item.observacoes,
            })),
          });
        });
      };

      const copiarEmissaoAnterior = async (opts: {
        contaAzulCustomerId: string;
        clienteId: string | null;
        tipoVendaPadrao: "RECORRENTE_SEMANAL" | "RECORRENTE_QUINZENAL" | "PLANO" | "AVULSO" | null;
        diasEntrega: unknown;
      }) => {
        const origem = pedidosOrigemPorCliente.get(opts.contaAzulCustomerId) ?? [];
        if (origem.length === 0) {
          semOrigem++;
          return;
        }
        const diasRegra = normalizarDiasEntregaRegra(opts.diasEntrega);
        let indice = 0;
        for (const pedidoOrigem of origem) {
          const tipoVendaDestino = opts.tipoVendaPadrao ?? pedidoOrigem.tipoVenda;
          if (tipoVendaDestino === "AVULSO") {
            ignorados++;
            continue;
          }
          if (pedidoOrigem.itens.length === 0) {
            ignorados++;
            continue;
          }
          const dataDestino = dataDestinoFallbackSemanaAnterior({
            semanaDestinoInicio,
            dataOrigem: pedidoOrigem.dataEntrega,
            diasRegra,
            indicePedidoCliente: indice,
          });
          indice++;
          const keyDestino = chaveDestinoCopia(opts.contaAzulCustomerId, dataDestino);
          if (clientesJaNoDestino.has(keyDestino)) {
            ignorados++;
            continue;
          }
          try {
            await criarPedidoCopiado({
              clienteId: opts.clienteId ?? pedidoOrigem.clienteId,
              contaAzulCustomerId: opts.contaAzulCustomerId,
              dataDestino,
              tipoVenda: tipoVendaDestino,
              observacoes: pedidoOrigem.observacoes,
              freteCortesia: pedidoOrigem.freteCortesia,
              prioridadeEntrega: pedidoOrigem.prioridadeEntrega,
              itens: pedidoOrigem.itens.map(item => ({
                produtoId: item.produtoId,
                produtoNome: item.produtoNome,
                categoria: item.categoria,
                quantidade: item.quantidade,
                precoUnit: item.precoUnit,
                precoEspecial: item.precoEspecial,
                observacoes: item.observacoes,
              })),
            });
            clientesJaNoDestino.add(keyDestino);
            criados++;
            copiadosDaSemanaAnterior++;
          } catch (err) {
            if (falhaEspacoDisco(err)) {
              falhasEspaco++;
              await liberarEspacoComercial(ctx.prisma!, { emergencia: true, shrink: false }).catch(
                () => null,
              );
              continue;
            }
            throw err;
          }
        }
      };

      for (const regra of regras) {
        if (regra.tipoVendaPadrao === "AVULSO") { ignorados++; continue; }
        if (!regra.cliente) { ignorados++; continue; }

        const precoEspecial = new Map(
          regra.precosEspeciais.map(p => [p.produtoId, p.preco])
        );
        const diasComPadrao = regra.padraoDias.filter(d => d.itens.length > 0);

        if (fonteCopiaSemanal(diasComPadrao.length) === "semana_anterior") {
          semPadrao++;
          await copiarEmissaoAnterior({
            contaAzulCustomerId: regra.contaAzulCustomerId,
            clienteId: regra.cliente.id,
            tipoVendaPadrao: regra.tipoVendaPadrao,
            diasEntrega: regra.diasEntrega,
          });
          continue;
        }

        for (const diaPadrao of diasComPadrao) {
          const dataDestino = dataNaSemanaPorDow(semanaDestinoInicio, diaPadrao.diaSemana);
          const keyDestino = chaveDestinoCopia(regra.contaAzulCustomerId, dataDestino);
          if (clientesJaNoDestino.has(keyDestino)) {
            ignorados++;
            continue;
          }

          const itensValidos = diaPadrao.itens.filter(
            it => it.produto.ativo && it.produto.importadoOperacao && it.produto.contaAzulProdutoId
          );
          if (itensValidos.length === 0) { ignorados++; continue; }

          const tipoVenda = regra.tipoVendaPadrao ?? "RECORRENTE_SEMANAL";

          try {
            await criarPedidoCopiado({
              clienteId: regra.cliente.id,
              contaAzulCustomerId: regra.contaAzulCustomerId,
              dataDestino,
              tipoVenda,
              itens: itensValidos.map(item => {
                const especial = precoEspecial.get(item.produtoId);
                const preco = especial ?? item.produto.precoBase;
                return {
                  produtoId: item.produtoId,
                  produtoNome: item.produto.nome,
                  categoria: item.produto.categoria,
                  quantidade: item.quantidade,
                  precoUnit: preco ?? null,
                  precoEspecial: Boolean(especial),
                  observacoes: item.observacoes,
                };
              }),
            });
            clientesJaNoDestino.add(keyDestino);
            criados++;
            copiadosDoPadrao++;
          } catch (err) {
            if (falhaEspacoDisco(err)) {
              falhasEspaco++;
              await liberarEspacoComercial(ctx.prisma!, { emergencia: true, shrink: false }).catch(
                () => null,
              );
              continue;
            }
            throw err;
          }
        }
      }

      for (const [contaAzulCustomerId, origem] of Array.from(pedidosOrigemPorCliente.entries())) {
        if (clientesComRegra.has(contaAzulCustomerId)) continue;
        const primeiro = origem[0];
        if (!primeiro) continue;
        await copiarEmissaoAnterior({
          contaAzulCustomerId,
          clienteId: primeiro.clienteId,
          tipoVendaPadrao: primeiro.tipoVenda === "AVULSO" ? "AVULSO" : primeiro.tipoVenda,
          diasEntrega: [],
        });
      }

      if (criados === 0 && falhasEspaco > 0) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message:
            "Cópia da semana falhou: banco sem espaço em disco. Abra https://app.fazendasup.com.br/api/diagnostico/espaco/liberar e tente de novo. Se persistir, aumente o disco do MySQL no Railway.",
        });
      }

      return {
        criados,
        ignorados,
        semPadrao,
        semOrigem,
        copiadosDoPadrao,
        copiadosDaSemanaAnterior,
        falhasEspaco,
        origem: semanaOrigemInicio,
        destino: semanaDestinoInicio,
        mensagem: mensagemCopiaSemanal({
          criados,
          copiadosDoPadrao,
          copiadosDaSemanaAnterior,
          ignorados,
          semPadrao,
          semOrigem,
          falhasEspaco,
        }),
      };
    }),

  dashboard: comercialProcedure
    .input(
      z.object({
        dia: z.coerce.date(),
        /** dia = só a data; semana = seg–dom da data, só pedidos ainda abertos (PENDENTE/PRONTO). */
        escopo: z.enum(["dia", "semana"]).default("dia"),
      }),
    )
    .query(async ({ ctx, input }) => {
      if (antesDoCortePedidos(input.dia)) return [];
      const escopoSemana = input.escopo === "semana";
      const inicio = escopoSemana
        ? inicioSemana(input.dia)
        : inicioComCortePedidos(input.dia);
      const fim = escopoSemana ? fimSemana(input.dia) : fimDia(input.dia);
      const pedidos = await ctx.prisma!.pedidoOperacional.findMany({
        where: {
          dataEntrega: { gte: inicio, lte: fim },
          ...(escopoSemana
            ? { status: { in: ["PENDENTE", "PRONTO"] } }
            : {}),
        },
        include: {
          cliente: {
            include: {
              regraComercial: {
                include: { precosEspeciais: { include: { produto: true } } },
              },
            },
          },
          pedidoContaAzul: {
            select: {
              id: true,
              statusPedido: true,
              itens: {
                select: {
                  produto: true,
                  sku: true,
                  quantidade: true,
                },
              },
            },
          },
          itens: {
            include: {
              produto: { select: { id: true, nome: true, categoria: true } },
            },
          },
          avarias: {
            include: {
              criadoPor: { select: { nome: true, email: true } },
              produto: { select: { id: true, nome: true } },
            },
          },
        },
        orderBy: [
          { dataEntrega: "asc" },
          { cliente: { nome: "asc" } },
          { criadoEm: "asc" },
        ],
      });
      const pedidosOperacao = pedidos.filter(p =>
        pedidoSiteLiberadoNaOperacao({
          status: p.status,
          observacoes: p.observacoes,
        })
      );
      pedidosOperacao.sort((a, b) => {
        const da = inicioDia(a.dataEntrega).getTime();
        const db = inicioDia(b.dataEntrega).getTime();
        if (da !== db) return da - db;
        return compararEntregaPorRegra(a, b);
      });
      const alertas = await alertasAvariasDepoisPedidoOrigem(
        ctx.prisma!,
        pedidosOperacao
      );
      const grupos = new Map<
        string,
        {
          contaAzulCustomerId: string;
          cliente: unknown;
          regras: unknown;
          status: string;
          dataEntrega: Date;
          dataEntregaIso: string;
          prioridadeEntrega: number | null;
          prioridadeAutomatica: number;
          pedidos: typeof pedidosOperacao;
          itens: unknown[];
          avarias: unknown[];
          alertasAvariasPendentes: unknown[];
          avisosAcumulo: string[];
          volumeFaturamentoOculto: boolean;
          origemSite: boolean;
        }
      >();
      for (const p of pedidosOperacao) {
        const pedido = deveOcultarValores(ctx) ? ocultarValoresPedido(p) : p;
        const dataEntrega = inicioDia(p.dataEntrega);
        const dataEntregaIso = `${dataEntrega.getFullYear()}-${String(dataEntrega.getMonth() + 1).padStart(2, "0")}-${String(dataEntrega.getDate()).padStart(2, "0")}`;
        const key = escopoSemana
          ? `${p.contaAzulCustomerId}:${p.status}:${dataEntregaIso}`
          : `${p.contaAzulCustomerId}:${p.status}`;
        const prioridadeAutomatica = prioridadeEntregaAutomatica(
          p.cliente?.regraComercial
        );
        const atual = grupos.get(key) ?? {
          contaAzulCustomerId: p.contaAzulCustomerId,
          cliente: pedido.cliente,
          regras: pedido.cliente?.regraComercial ?? null,
          status: p.status,
          dataEntrega,
          dataEntregaIso,
          prioridadeEntrega: null as number | null,
          prioridadeAutomatica,
          pedidos: [],
          itens: [],
          avarias: [],
          alertasAvariasPendentes: [],
          avisosAcumulo: [],
          volumeFaturamentoOculto: false,
          origemSite: false,
        };
        if (
          p.prioridadeEntrega != null &&
          (atual.prioridadeEntrega == null ||
            p.prioridadeEntrega < atual.prioridadeEntrega)
        ) {
          atual.prioridadeEntrega = p.prioridadeEntrega;
        }
        if (pedidoDoSite(p.observacoes)) atual.origemSite = true;
        atual.pedidos.push(pedido);
        // Quantidades do pedido operacional; nome/categoria vêm do catálogo atual
        // ( Conta Azul → produtoComercial ), não do snapshot antigo em produto_nome.
        atual.itens.push(
          ...p.itens.map((i: any) => ({
            ...comNomeCatalogoProduto(i),
            quantidade: Number(i.quantidade ?? 0) || 0,
            quantidadePronta: Number(i.quantidadePronta ?? 0) || 0,
            pronto: Boolean(i.pronto),
            tipoVenda: p.tipoVenda,
          }))
        );
        atual.avarias.push(
          ...pedido.avarias.map((a: any) => ({
            ...comNomeCatalogoProduto(a),
            tipoVenda: p.tipoVenda,
          }))
        );
        const alerta = alertas.get(p.id);
        if (alerta) atual.alertasAvariasPendentes.push(alerta);
        grupos.set(key, atual);
      }
      return Array.from(grupos.values()).sort((a, b) => {
        if (escopoSemana) {
          const da = a.dataEntrega.getTime();
          const db = b.dataEntrega.getTime();
          if (da !== db) return da - db;
        }
        const pa = chaveOrdenacaoProducao(
          a.prioridadeEntrega,
          a.prioridadeAutomatica
        );
        const pb = chaveOrdenacaoProducao(
          b.prioridadeEntrega,
          b.prioridadeAutomatica
        );
        if (pa !== pb) return pa - pb;
        const nomeA = (a.cliente as { nome?: string } | null)?.nome ?? "";
        const nomeB = (b.cliente as { nome?: string } | null)?.nome ?? "";
        return nomeA.localeCompare(nomeB, "pt-BR");
      });
    }),

  atualizarStatusClienteDia: comercialProcedure
    .input(
      z.object({
        contaAzulCustomerId: z.string(),
        dia: z.coerce.date(),
        status: statusSchema,
        statusAtual: statusSchema.optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      if (antesDoCortePedidos(input.dia)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Pedidos operacionais começam em 01/06/2026.",
        });
      }
      const where = {
        contaAzulCustomerId: input.contaAzulCustomerId,
        dataEntrega: {
          gte: inicioComCortePedidos(input.dia),
          lte: fimDia(input.dia),
        },
        ...(input.statusAtual ? { status: input.statusAtual } : {}),
      };
      const pedidos = await ctx.prisma!.pedidoOperacional.findMany({
        where,
        select: { id: true, status: true },
      });
      const pedidoIds = pedidos.map(p => p.id);
      await ctx.prisma!.$transaction(async tx => {
        await tx.pedidoOperacional.updateMany({
          where,
          data: { status: input.status, editadoPorId: usuario.id },
        });
        if (pedidoIds.length > 0) {
          if (input.status === "PRONTO" || input.status === "ENTREGUE") {
            await tx.$executeRaw`
              UPDATE pedidos_operacionais_itens
              SET pronto = true, quantidade_pronta = quantidade
              WHERE pedido_id IN (${Prisma.join(pedidoIds)})
            `;
          } else if (input.status === "PENDENTE") {
            await tx.$executeRaw`
              UPDATE pedidos_operacionais_itens
              SET pronto = false, quantidade_pronta = 0
              WHERE pedido_id IN (${Prisma.join(pedidoIds)})
            `;
          }
        }
        for (const p of pedidos) {
          await registrarAuditoria(
            tx as any,
            p.id,
            { id: usuario.id, nome: usuario.nome },
            "status_cliente_dia",
            { status: p.status },
            { status: input.status }
          );
        }
      });
      return { success: true, count: pedidos.length };
    }),

  atualizarItemPronto: comercialProcedure
    .input(
      z.object({
        itemId: z.string().min(1),
        pronto: z.boolean(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const { ensureItemPedidoProntoColumn } = await import(
        "../ensure-item-pedido-pronto"
      );
      await ensureItemPedidoProntoColumn();

      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });

      const item = await ctx.prisma!.pedidoOperacionalItem.findUnique({
        where: { id: input.itemId },
        include: {
          pedido: {
            include: { itens: { select: { id: true, pronto: true } } },
          },
        },
      });
      if (!item)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Item do pedido não encontrado",
        });
      if (
        item.pedido.status === "CANCELADO" ||
        item.pedido.status === "ENTREGUE"
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Não é possível alterar linhas de um pedido cancelado ou já entregue.",
        });
      }

      const statusAnterior = item.pedido.status;
      let statusNovo = statusAnterior;

      await ctx.prisma!.$transaction(async tx => {
        await tx.pedidoOperacionalItem.update({
          where: { id: item.id },
          data: {
            pronto: input.pronto,
            quantidadePronta: input.pronto ? item.quantidade : new Prisma.Decimal(0),
          },
        });

        const itensAtualizados = item.pedido.itens.map(i =>
          i.id === item.id ? { ...i, pronto: input.pronto } : i
        );
        const todosProntos =
          itensAtualizados.length > 0 &&
          itensAtualizados.every(i => i.pronto);

        if (todosProntos && statusAnterior === "PENDENTE") {
          statusNovo = "PRONTO";
          await tx.pedidoOperacional.update({
            where: { id: item.pedidoId },
            data: { status: "PRONTO", editadoPorId: usuario.id },
          });
        } else if (!todosProntos && statusAnterior === "PRONTO") {
          statusNovo = "PENDENTE";
          await tx.pedidoOperacional.update({
            where: { id: item.pedidoId },
            data: { status: "PENDENTE", editadoPorId: usuario.id },
          });
        }

        if (statusNovo !== statusAnterior) {
          await registrarAuditoria(
            tx as any,
            item.pedidoId,
            { id: usuario.id, nome: usuario.nome },
            "status_por_itens",
            { status: statusAnterior, itemId: item.id, pronto: !input.pronto },
            { status: statusNovo, itemId: item.id, pronto: input.pronto }
          );
        }
      });

      return {
        success: true,
        status: statusNovo,
        statusMudou: statusNovo !== statusAnterior,
      };
    }),

  definirQuantidadeProntaVariedade: comercialProcedure
    .input(
      z.object({
        itemIds: z.array(z.string().min(1)).min(1).max(800),
        quantidade: z.number().finite().min(0),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { ensureItemPedidoProntoColumn } = await import(
        "../ensure-item-pedido-pronto"
      );
      await ensureItemPedidoProntoColumn();

      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });

      const vistos = new Set<string>();
      const ids: string[] = [];
      for (const id of input.itemIds) {
        if (vistos.has(id)) continue;
        vistos.add(id);
        ids.push(id);
      }

      const itens = await ctx.prisma!.pedidoOperacionalItem.findMany({
        where: { id: { in: ids } },
        include: {
          pedido: {
            select: {
              id: true,
              status: true,
              itens: { select: { id: true, pronto: true } },
            },
          },
        },
      });
      if (itens.length !== ids.length) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Uma ou mais linhas da variedade não foram encontradas.",
        });
      }

      const porId = new Map(itens.map(item => [item.id, item]));
      const abertos = ids
        .map(id => porId.get(id)!)
        .filter(
          item =>
            item.pedido.status === "PENDENTE" || item.pedido.status === "PRONTO",
        );
      if (abertos.length === 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Nenhuma linha aberta para lançar a quantidade pronta.",
        });
      }

      const alocacao = alocarQuantidadePronta(
        abertos.map(item => ({
          id: item.id,
          quantidade: Number(item.quantidade),
        })),
        input.quantidade,
      );
      const alocPorId = new Map(alocacao.map(linha => [linha.id, linha]));
      const pedidos = new Map<
        string,
        { status: string; itens: Array<{ id: string; pronto: boolean }> }
      >();
      for (const item of abertos) {
        if (!pedidos.has(item.pedido.id)) {
          pedidos.set(item.pedido.id, {
            status: item.pedido.status,
            itens: item.pedido.itens,
          });
        }
      }

      let statusMudou = false;
      let pedidosProntos = 0;

      await ctx.prisma!.$transaction(async tx => {
        for (const linha of alocacao) {
          await tx.pedidoOperacionalItem.update({
            where: { id: linha.id },
            data: {
              pronto: linha.pronto,
              quantidadePronta: new Prisma.Decimal(linha.quantidadePronta),
            },
          });
        }

        for (const [pedidoId, pedido] of pedidos) {
          const statusAnterior = pedido.status;
          const todosProntos =
            pedido.itens.length > 0 &&
            pedido.itens.every(item => alocPorId.get(item.id)?.pronto ?? item.pronto);
          let statusNovo = statusAnterior;
          if (todosProntos && statusAnterior === "PENDENTE") statusNovo = "PRONTO";
          else if (!todosProntos && statusAnterior === "PRONTO") statusNovo = "PENDENTE";
          if (statusNovo === statusAnterior) continue;

          statusMudou = true;
          if (statusNovo === "PRONTO") pedidosProntos += 1;
          await tx.pedidoOperacional.update({
            where: { id: pedidoId },
            data: { status: statusNovo, editadoPorId: usuario.id },
          });
          await registrarAuditoria(
            tx as any,
            pedidoId,
            { id: usuario.id, nome: usuario.nome },
            "quantidade_pronta_variedade",
            { status: statusAnterior },
            { status: statusNovo, quantidade: input.quantidade },
          );
        }
      });

      return { success: true, statusMudou, pedidosProntos };
    }),

  atualizarPrioridadeClienteDia: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        contaAzulCustomerId: z.string(),
        dia: z.coerce.date(),
        prioridadeEntrega: z.number().int().nullable(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      if (antesDoCortePedidos(input.dia)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Pedidos operacionais começam em 01/06/2026.",
        });
      }
      await ctx.prisma!.pedidoOperacional.updateMany({
        where: {
          contaAzulCustomerId: input.contaAzulCustomerId,
          dataEntrega: {
            gte: inicioComCortePedidos(input.dia),
            lte: fimDia(input.dia),
          },
        },
        data: {
          prioridadeEntrega: input.prioridadeEntrega,
          editadoPorId: usuario.id,
        },
      });
      return { success: true };
    }),

  cancelarPedido: comercialProcedure
    .input(z.object({ pedidoId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      const pedido = await ctx.prisma!.pedidoOperacional.findUnique({
        where: { id: input.pedidoId },
        include: { itens: true, avarias: true },
      });
      if (!pedido)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Pedido não encontrado",
        });
      if (pedido.status === "CANCELADO")
        return { success: true, alreadyCancelled: true };

      await ctx.prisma!.$transaction(async tx => {
        await tx.pedidoOperacional.update({
          where: { id: input.pedidoId },
          data: { status: "CANCELADO", editadoPorId: usuario.id },
        });
        await registrarAuditoria(
          tx as any,
          input.pedidoId,
          { id: usuario.id, nome: usuario.nome },
          "pedido_cancelado",
          {
            status: pedido.status,
            itens: pedido.itens,
            avarias: pedido.avarias,
          },
          { status: "CANCELADO" }
        );
      });

      await sincronizarEstoqueAposPedidos(ctx.prisma!, [
        {
          dataEntrega: pedido.dataEntrega,
          produtoIds: pedido.itens.map(i => i.produtoId),
        },
      ]).catch(err =>
        console.warn("[cancelarPedido] sync estoque semana", err)
      );

      return { success: true, alreadyCancelled: false };
    }),

  reativarPedidosCancelados: comercialProcedure
    .input(z.object({ pedidoIds: z.array(z.string().min(1)).min(1) }))
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      const pedidos = await ctx.prisma!.pedidoOperacional.findMany({
        where: { id: { in: input.pedidoIds } },
        select: { id: true, status: true },
      });
      const cancelados = pedidos.filter(p => p.status === "CANCELADO");
      if (cancelados.length === 0) return { success: true, count: 0 };

      await ctx.prisma!.$transaction(async tx => {
        await tx.pedidoOperacional.updateMany({
          where: { id: { in: cancelados.map(p => p.id) }, status: "CANCELADO" },
          data: { status: "PENDENTE", editadoPorId: usuario.id },
        });
        for (const pedido of cancelados) {
          await registrarAuditoria(
            tx as any,
            pedido.id,
            { id: usuario.id, nome: usuario.nome },
            "pedido_reativado",
            { status: pedido.status },
            { status: "PENDENTE" }
          );
        }
      });

      return { success: true, count: cancelados.length };
    }),

  auditoriaPedido: comercialProcedure
    .input(z.object({ pedidoId: z.string() }))
    .query(({ ctx, input }) =>
      ctx.prisma!.pedidoOperacionalAuditoria.findMany({
        where: { pedidoId: input.pedidoId },
        orderBy: { criadoEm: "desc" },
      })
    ),

  relatorioHistorico: comercialProcedure
    .input(
      z.object({
        inicio: z.coerce.date(),
        fim: z.coerce.date(),
        contaAzulCustomerId: z.string().optional(),
        status: statusSchema.optional(),
        /** supermercado | restaurante | outros (plano/avulso/outros). */
        canalCliente: canalClienteSchema.optional(),
        busca: z.string().optional(),
      })
    )
    .query(async ({ ctx, input }) => {
      const busca = input.busca?.trim();
      const filtroCanal = await wherePedidoPorCanal(
        ctx.prisma!,
        input.canalCliente,
      );
      const intervalo = intervaloComCortePedidos(input.inicio, input.fim);
      if (intervalo.vazio) {
        return {
          resumo: {
            pedidos: 0,
            clientes: 0,
            unidades: 0,
            produtos: 0,
            valorEstimado: 0,
            status: STATUS_PEDIDO.reduce<Record<string, number>>(
              (acc, s) => ({ ...acc, [s]: 0 }),
              {}
            ),
            contaAzulPedidos: 0,
            contaAzulUnidades: 0,
            contaAzulValor: 0,
            contaAzulValorGerencial: 0,
            descontoBoletoTotal: 0,
            diferencaValorContaAzul: 0,
            clientesDivergentesContaAzul: 0,
            ultimaSincronizacaoContaAzul: null,
          },
          produtos: [],
          pedidos: [],
          contaAzul: { vendas: [], conciliacao: [] },
        };
      }
      const whereBaseHistorico = {
        dataEntrega: { gte: intervalo.inicio, lte: intervalo.fim },
        ...(input.contaAzulCustomerId
          ? { contaAzulCustomerId: input.contaAzulCustomerId }
          : {}),
        ...filtroCanal,
        ...(busca
          ? {
              OR: [
                { observacoes: { contains: busca } },
                { cliente: { nome: { contains: busca } } },
                { itens: { some: { produtoNome: { contains: busca } } } },
                { itens: { some: { categoria: { contains: busca } } } },
              ],
            }
          : {}),
      } as const;

      // Cancelados não entram em totais/lista, salvo se o filtro de status for
      // explicitamente CANCELADO (para auditoria).
      const wherePedidos =
        input.status === "CANCELADO"
          ? { ...whereBaseHistorico, status: "CANCELADO" as const }
          : input.status
            ? { ...whereBaseHistorico, status: input.status }
            : { ...whereBaseHistorico, status: { not: "CANCELADO" as const } };

      const [pedidos, canceladosNoPeriodo] = await Promise.all([
        ctx.prisma!.pedidoOperacional.findMany({
          where: wherePedidos,
          include: {
            cliente: true,
            itens: { include: { produto: true } },
            avarias: {
              include: {
                produto: true,
                criadoPor: { select: { nome: true, email: true } },
              },
            },
            criadoPor: { select: { nome: true, email: true } },
            editadoPor: { select: { nome: true, email: true } },
            auditoria: { orderBy: { criadoEm: "desc" }, take: 5 },
            pedidoContaAzul: {
              select: {
                id: true,
                externalId: true,
                numeroVenda: true,
                dataPedido: true,
                statusPedido: true,
                valorLiquido: true,
                valorTotal: true,
              },
            },
          },
          orderBy: [
            { dataEntrega: "desc" },
            { cliente: { nome: "asc" } },
            { criadoEm: "desc" },
          ],
          take: 5000,
        }),
        !input.status
          ? ctx.prisma!.pedidoOperacional.count({
              where: { ...whereBaseHistorico, status: "CANCELADO" },
            })
          : Promise.resolve(0),
      ]);
      const tiposCanal = input.canalCliente
        ? tiposClienteDoCanal(input.canalCliente)
        : null;
      const vendasContaAzulRaw = await ctx.prisma!.pedido.findMany({
        where: {
          origemPedido: OrigemPedido.CONTA_AZUL,
          dataPedido: { gte: intervalo.inicio, lte: intervalo.fim },
          ...(input.contaAzulCustomerId || tiposCanal
            ? {
                cliente: {
                  ...(input.contaAzulCustomerId
                    ? { externalId: input.contaAzulCustomerId }
                    : {}),
                  ...(tiposCanal ? { tipo: { in: tiposCanal } } : {}),
                },
              }
            : {}),
          ...(busca
            ? {
                OR: [
                  { statusPedido: { contains: busca } },
                  { cliente: { nome: { contains: busca } } },
                  { itens: { some: { produto: { contains: busca } } } },
                  { itens: { some: { categoria: { contains: busca } } } },
                ],
              }
            : {}),
        },
        include: {
          cliente: {
            select: {
              id: true,
              externalId: true,
              nome: true,
              cnpjCpf: true,
              tipo: true,
            },
          },
          itens: true,
        },
        orderBy: [{ dataPedido: "desc" }, { cliente: { nome: "asc" } }],
        take: 5000,
      });
      const vendasContaAzul = vendasContaAzulRaw.filter(
        p => classificarStatusPedido(p.statusPedido) === "venda"
      );

      const statusResumo = STATUS_PEDIDO.reduce<Record<string, number>>(
        (acc, s) => ({ ...acc, [s]: 0 }),
        {}
      );
      const clientes = new Set<string>();
      const produtos = new Map<
        string,
        {
          nome: string;
          categoria: string | null;
          quantidade: number;
          pedidos: number;
        }
      >();
      let unidades = 0;
      let valorEstimado = 0;

      for (const pedido of pedidos) {
        statusResumo[pedido.status] = (statusResumo[pedido.status] ?? 0) + 1;
        if (pedido.status === "CANCELADO") continue;
        clientes.add(pedido.contaAzulCustomerId);
        for (const item of pedido.itens) {
          const quantidade = Number(item.quantidade);
          if (!Number.isFinite(quantidade) || quantidade === 0) continue;
          unidades += quantidade;
          const valorItem = quantidade * (money(item.precoUnit) ?? 0);
          valorEstimado += valorItem;
          const catalogado = comNomeCatalogoProduto(item);
          const key = item.produtoId || catalogado.produtoNome;
          const atual = produtos.get(key) ?? {
            nome: catalogado.produtoNome,
            categoria: catalogado.categoria ?? item.categoria ?? null,
            quantidade: 0,
            pedidos: 0,
          };
          atual.quantidade += quantidade;
          atual.pedidos += 1;
          if (!atual.categoria && catalogado.categoria) {
            atual.categoria = catalogado.categoria;
          }
          if (catalogado.produtoNome) atual.nome = catalogado.produtoNome;
          produtos.set(key, atual);
        }
      }
      if (!input.status) {
        statusResumo.CANCELADO = canceladosNoPeriodo;
      }
      const pedidosAtivos = pedidos.filter(p => p.status !== "CANCELADO").length;

      const conciliacao = await calcularConciliacaoSemanal(
        ctx.prisma!,
        intervalo.inicio,
        intervalo.fim
      );
      const ocultarValores = deveOcultarValores(ctx);
      const clientesDoCanal = input.canalCliente
        ? await ctx.prisma!.cliente.findMany({
            where: { tipo: { in: tiposClienteDoCanal(input.canalCliente) } },
            select: { externalId: true },
          })
        : [];
      const idsCanal = input.canalCliente
        ? new Set(
            [
              ...clientesDoCanal
                .map(c => c.externalId?.trim())
                .filter((id): id is string => Boolean(id)),
              ...pedidos.map(p => p.contaAzulCustomerId),
              ...vendasContaAzul
                .map(p => p.cliente?.externalId)
                .filter((id): id is string => Boolean(id)),
            ],
          )
        : null;
      const conciliacaoFiltrada = idsCanal
        ? conciliacao.clientes.filter(c =>
            idsCanal.has(String(c.contaAzulCustomerId ?? "")),
          )
        : conciliacao.clientes;
      const conciliacaoContaAzul = ocultarValores
        ? conciliacaoFiltrada.map(ocultarValoresConciliacaoCliente)
        : conciliacaoFiltrada;

      return {
        resumo: {
          /** Pedidos ativos (sem cancelados). Total por status fica em `status`. */
          pedidos: pedidosAtivos,
          pedidosTotal: pedidos.length,
          clientes: clientes.size,
          unidades,
          produtos: produtos.size,
          valorEstimado: ocultarValores ? null : valorEstimado,
          status: statusResumo,
          contaAzulPedidos: input.canalCliente
            ? vendasContaAzul.length
            : conciliacao.resumo.contaAzulPedidos,
          contaAzulUnidades: input.canalCliente
            ? vendasContaAzul.reduce(
                (s, p) =>
                  s +
                  p.itens.reduce((si, i) => si + Number(i.quantidade ?? 0), 0),
                0,
              )
            : conciliacao.resumo.contaAzulUnidades,
          contaAzulValor: ocultarValores
            ? null
            : input.canalCliente
              ? vendasContaAzul.reduce(
                  (s, p) => s + Number(p.valorLiquido ?? 0),
                  0,
                )
              : conciliacao.resumo.contaAzulValor,
          contaAzulValorGerencial: ocultarValores
            ? null
            : input.canalCliente
              ? conciliacaoFiltrada.reduce(
                  (s, c) =>
                    s + Number((c as { contaAzul?: { valorGerencial?: number } }).contaAzul?.valorGerencial
                      ?? (c as { contaAzul?: { valorLiquido?: number } }).contaAzul?.valorLiquido
                      ?? 0),
                  0,
                )
              : conciliacao.resumo.contaAzulValorGerencial,
          descontoBoletoTotal: ocultarValores
            ? null
            : input.canalCliente
              ? conciliacaoFiltrada.reduce(
                  (s, c) =>
                    s +
                    Number(
                      (c as { descontoBoleto?: number }).descontoBoleto ?? 0,
                    ),
                  0,
                )
              : conciliacao.resumo.descontoBoletoTotal,
          diferencaValorContaAzul: ocultarValores
            ? null
            : valorEstimado -
              (input.canalCliente
                ? vendasContaAzul.reduce(
                    (s, p) => s + Number(p.valorLiquido ?? 0),
                    0,
                  )
                : conciliacao.resumo.contaAzulValor),
          clientesDivergentesContaAzul: input.canalCliente
            ? conciliacaoFiltrada.filter(
                c => c.status === "divergente" || Boolean((c as { divergente?: boolean }).divergente),
              ).length
            : conciliacao.resumo.clientesDivergentes,
          clientesAguardandoVendaContaAzul: input.canalCliente
            ? conciliacaoFiltrada.filter(c => c.status === "aguardando_venda")
                .length
            : conciliacao.resumo.clientesAguardandoVenda,
          clientesVendaSemPedidoContaAzul: input.canalCliente
            ? conciliacaoFiltrada.filter(c => c.status === "venda_sem_pedido")
                .length
            : conciliacao.resumo.clientesVendaSemPedido,
          ultimaSincronizacaoContaAzul:
            conciliacao.ultimaSincronizacaoContaAzul,
        },
        produtos: Array.from(produtos.values()).sort(
          (a, b) =>
            b.quantidade - a.quantidade || a.nome.localeCompare(b.nome, "pt-BR")
        ),
        pedidos: ocultarValores ? pedidos.map(ocultarValoresPedido) : pedidos,
        contaAzul: {
          vendas: vendasContaAzul.map(p => ({
            ...p,
            valorTotal: ocultarValores ? null : p.valorTotal,
            valorLiquido: ocultarValores ? null : p.valorLiquido,
            valorFrete: ocultarValores ? null : p.valorFrete,
            valorDesconto: ocultarValores ? null : p.valorDesconto,
            valorLiquidoDashboard: ocultarValores
              ? null
              : composicaoDoPedidoParaDashboard(p).valorLiquido,
            itens: ocultarValores
              ? p.itens.map(i => ({ ...i, precoUnit: null, custoUnit: null }))
              : p.itens,
          })),
          conciliacao: conciliacaoContaAzul,
        },
      };
    }),

  relatorioAvarias: comercialProcedure
    .input(
      z.object({
        inicio: z.coerce.date(),
        fim: z.coerce.date(),
        contaAzulCustomerId: z.string().optional(),
        canalCliente: canalClienteSchema.optional(),
        busca: z.string().optional(),
      })
    )
    .query(async ({ ctx, input }) => {
      const busca = input.busca?.trim();
      const filtroCanal = await whereAvariaPorCanal(
        ctx.prisma!,
        input.canalCliente,
      );
      const intervalo = intervaloComCortePedidos(input.inicio, input.fim);
      if (intervalo.vazio) {
        return {
          resumo: { registros: 0, quantidade: 0, clientes: 0, produtos: 0 },
          produtos: [],
          avarias: [],
        };
      }
      const avarias = await ctx.prisma!.pedidoOperacionalAvaria.findMany({
        where: {
          dataEntrega: { gte: intervalo.inicio, lte: intervalo.fim },
          ...(input.contaAzulCustomerId
            ? { contaAzulCustomerId: input.contaAzulCustomerId }
            : {}),
          ...filtroCanal,
          ...(busca
            ? {
                OR: [
                  { observacoes: { contains: busca } },
                  { cliente: { nome: { contains: busca } } },
                  { produtoNome: { contains: busca } },
                  { categoria: { contains: busca } },
                ],
              }
            : {}),
        },
        include: {
          cliente: true,
          produto: true,
          pedido: {
            select: {
              id: true,
              status: true,
              tipoVenda: true,
              observacoes: true,
            },
          },
          criadoPor: { select: { nome: true, email: true } },
        },
        orderBy: [
          { dataEntrega: "desc" },
          { cliente: { nome: "asc" } },
          { produtoNome: "asc" },
        ],
        take: 1000,
      });

      const clientes = new Set<string>();
      const produtos = new Map<
        string,
        {
          nome: string;
          categoria: string | null;
          quantidade: number;
          linhas: number;
        }
      >();
      let quantidadeTotal = 0;

      for (const avaria of avarias) {
        clientes.add(avaria.contaAzulCustomerId);
        const quantidade = Number(avaria.quantidade);
        quantidadeTotal += quantidade;
        const atual = produtos.get(avaria.produtoNome) ?? {
          nome: avaria.produtoNome,
          categoria: avaria.categoria,
          quantidade: 0,
          linhas: 0,
        };
        atual.quantidade += quantidade;
        atual.linhas += 1;
        produtos.set(avaria.produtoNome, atual);
      }

      return {
        resumo: {
          registros: avarias.length,
          quantidade: quantidadeTotal,
          clientes: clientes.size,
          produtos: produtos.size,
        },
        produtos: Array.from(produtos.values()).sort(
          (a, b) =>
            b.quantidade - a.quantidade || a.nome.localeCompare(b.nome, "pt-BR")
        ),
        avarias,
      };
    }),

  compras: comercialProcedure
    .input(
      z.object({
        dia: z.coerce.date(),
        incluirOcultos: z.boolean().default(false),
      })
    )
    .query(async ({ ctx, input }) => {
      if (antesDoCortePedidos(input.dia)) {
        return {
          linhas: [],
          desativados: [],
          totais: { sumNec: 0, sumUn: 0, sumKg: 0 },
          cfgMix: {
            ...ESTOQUE_MIX_FOLHA_PADRAO,
            qtdReferencia: 0,
            partePorVariedade: 0,
          },
        };
      }
      const [pedidosDb, produtosDb, cfgRow] = await Promise.all([
        ctx.prisma!.pedidoOperacional.findMany({
          where: {
            dataEntrega: {
              gte: inicioComCortePedidos(input.dia),
              lte: fimDia(input.dia),
            },
            status: { not: "CANCELADO" },
          },
          include: {
            itens: { include: { produto: true } },
            cliente: { include: { regraComercial: true } },
          },
        }),
        ctx.prisma!.produtoComercial.findMany({
          where: {
            contaAzulProdutoId: { not: null },
            importadoOperacao: true,
            ativo: true,
          },
          orderBy: { nome: "asc" },
        }),
        ctx.prisma!.estoqueVivoConfig.findUnique({ where: { id: "default" } }),
      ]);

      const pedidosLinhas: LinhaPedidoEstoque[] = [];
      for (const pedido of pedidosDb) {
        for (const item of pedido.itens) {
          pedidosLinhas.push({
            nome: item.produtoNome,
            quantidade: Number(item.quantidade ?? 0) || 0,
          });
        }
      }

      const cfgMix = normalizeEstoqueMixFolhaLeve(
        cfgRow
          ? {
              referenciaProduto: cfgRow.mixReferenciaNome,
              variedades: cfgRow.mixVariedades,
            }
          : ESTOQUE_MIX_FOLHA_PADRAO
      );

      const produtosCfg: ConfigProdutoEstoque[] = produtosDb.map(p => {
        const fatorN = money(p.fatorCompraUnidade);
        const rendN = money(p.rendimentoPorKg);
        return {
          produtoId: p.id,
          nome: p.nome,
          modoCompra: p.modoCompra === "KG" ? "kilo" : "unidade",
          fator: fatorN != null && fatorN > 0 ? fatorN : null,
          rendimento: rendN != null && rendN > 0 ? rendN : 0,
          mixAtivo: p.mixAtivo,
          oculto: p.ocultoListaCompra,
        };
      });

      const resultado = buildEstoqueVivoDia(
        pedidosLinhas,
        produtosCfg,
        cfgMix,
        {
          incluirOcultos: input.incluirOcultos,
        }
      );

      const produtoPorId = new Map(produtosDb.map(p => [p.id, p]));

      return {
        ...resultado,
        linhas: resultado.linhas
          .map(linha => ({
            ...linha,
            produto: linha.produtoId
              ? (produtoPorId.get(linha.produtoId) ?? null)
              : null,
          }))
          .sort(
            (a, b) =>
              b.quantidadePedido - a.quantidadePedido ||
              a.nome.localeCompare(b.nome, "pt-BR")
          ),
      };
    }),

  listarMixesEstoqueVivo: comercialProcedure.query(async ({ ctx }) => {
    const rows = await ctx.prisma!.estoqueVivoMix.findMany({
      include: mixEstoqueInclude,
      orderBy: { nome: "asc" },
    });
    return rows.map(mapMixEstoqueDbParaCfg);
  }),

  /**
   * Kg a processar por ingrediente a partir dos pedidos + receitas de mix.
   * escopo=dia → só a data; escopo=semana → seg–dom da data (mesma lógica do dashboard).
   */
  processamentoEstoqueVivoDia: comercialProcedure
    .input(
      z.object({
        dia: z.coerce.date(),
        escopo: z.enum(["dia", "semana"]).default("dia"),
      }),
    )
    .query(async ({ ctx, input }) => {
      if (antesDoCortePedidos(input.dia)) {
        return {
          mixesUsados: [],
          ingredientes: [],
          pedidosSemMix: [],
          totais: { mixes: 0, ingredientes: 0, kgTotal: 0 },
          escopo: input.escopo,
          periodo: { inicio: null as string | null, fim: null as string | null },
        };
      }
      const escopoSemana = input.escopo === "semana";
      const inicio = escopoSemana
        ? inicioSemana(input.dia)
        : inicioComCortePedidos(input.dia);
      const fim = escopoSemana ? fimSemana(input.dia) : fimDia(input.dia);
      const [pedidosDb, mixesDb] = await Promise.all([
        ctx.prisma!.pedidoOperacional.findMany({
          where: {
            dataEntrega: { gte: inicio, lte: fim },
            // ENTREGUE/CANCELADO não entram; PRONTO/parcial descontam via item.pronto.
            status: { notIn: ["CANCELADO", "ENTREGUE"] },
          },
          include: {
            itens: {
              include: { produto: { select: { id: true, nome: true } } },
            },
          },
        }),
        ctx.prisma!.estoqueVivoMix.findMany({
          where: { ativo: true },
          include: mixEstoqueInclude,
          orderBy: { nome: "asc" },
        }),
      ]);

      const pedidosLinhas: PedidoItemProcessamento[] = [];
      for (const pedido of pedidosDb) {
        for (const item of pedido.itens) {
          const quantidade = quantidadePendenteProcessar({
            quantidade: item.quantidade,
            pronto: item.pronto,
            quantidadePronta: item.quantidadePronta,
          });
          if (quantidade <= 0) continue;
          pedidosLinhas.push({
            produtoId: item.produtoId,
            nome: item.produto?.nome ?? item.produtoNome,
            quantidade,
          });
        }
      }

      const mixes = mixesDb.map(mapMixEstoqueDbParaCfg);
      const out = calcularProcessamentoDoDia(pedidosLinhas, mixes);
      const kgTotal = out.ingredientes.reduce((s, i) => s + i.kgProcessar, 0);
      const iso = (d: Date) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const day = String(d.getDate()).padStart(2, "0");
        return `${y}-${m}-${day}`;
      };
      return {
        ...out,
        totais: {
          mixes: out.mixesUsados.length,
          ingredientes: out.ingredientes.length,
          kgTotal: Math.ceil(kgTotal * 1000) / 1000,
        },
        escopo: input.escopo,
        periodo: { inicio: iso(inicio), fim: iso(fim) },
      };
    }),

  previewMixEstoqueVivo: comercialProcedure
    .input(
      z.object({
        mixId: z.string().optional(),
        mix: salvarMixEstoqueSchema.optional(),
        unidadesReferencia: z.number().positive(),
      })
    )
    .query(async ({ ctx, input }) => {
      let mixCfg: EstoqueVivoMixCfg | null = null;
      if (input.mixId) {
        const row = await ctx.prisma!.estoqueVivoMix.findUnique({
          where: { id: input.mixId },
          include: mixEstoqueInclude,
        });
        if (!row) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Mix não encontrado." });
        }
        mixCfg = mapMixEstoqueDbParaCfg(row);
      } else if (input.mix) {
        const compIds = Array.from(
          new Set(input.mix.componentes.map(c => c.produtoId))
        );
        const compDb = await ctx.prisma!.produtoComercial.findMany({
          where: { id: { in: compIds } },
          select: { id: true, nome: true },
        });
        const compPorId = new Map(compDb.map(c => [c.id, c]));
        mixCfg = {
          id: input.mix.id ?? "preview",
          nome: input.mix.nome,
          produtoReferenciaId: input.mix.produtoReferenciaId ?? null,
          produtoReferenciaNome: null,
          perdaPercentual: input.mix.perdaPercentual,
          ativo: input.mix.ativo,
          componentes: input.mix.componentes.map(c => {
            const prod = compPorId.get(c.produtoId);
            if (!prod) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: "Ingrediente do mix não encontrado no catálogo.",
              });
            }
            return {
              produtoId: prod.id,
              produtoNome: prod.nome,
              quantidade: c.quantidade,
            };
          }),
        };
      } else {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Informe mixId ou mix para simular.",
        });
      }

      return {
        mix: mixCfg,
        unidadesReferencia: input.unidadesReferencia,
        linhas: previewMixEstoqueVivo(input.unidadesReferencia, mixCfg),
      };
    }),

  salvarMixEstoqueVivo: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(salvarMixEstoqueSchema)
    .mutation(async ({ ctx, input }) => {
      const { ensureEstoqueVivoMixesTables } = await import(
        "../ensure-estoque-vivo-mixes"
      );
      await ensureEstoqueVivoMixesTables();

      const compIds = Array.from(
        new Set(input.componentes.map(c => c.produtoId))
      );
      const comps = await ctx.prisma!.produtoComercial.findMany({
        where: { id: { in: compIds } },
        select: { id: true },
      });
      if (comps.length !== compIds.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Um ou mais ingredientes não existem no catálogo.",
        });
      }

      const dataMix = {
        nome: input.nome.trim(),
        produtoReferenciaId: input.produtoReferenciaId ?? null,
        perdaPercentual: new Prisma.Decimal(input.perdaPercentual),
        ativo: input.ativo,
      };

      let mixId = input.id ?? null;
      if (!mixId && input.produtoReferenciaId) {
        // Uma receita por produto vendido: Custos e kg a processar leem a mesma.
        const doProduto = await ctx.prisma!.estoqueVivoMix.findFirst({
          where: { produtoReferenciaId: input.produtoReferenciaId },
          orderBy: { atualizadoEm: "desc" },
          select: { id: true },
        });
        mixId = doProduto?.id ?? null;
      }

      if (mixId) {
        const existente = await ctx.prisma!.estoqueVivoMix.findUnique({
          where: { id: mixId },
          select: { id: true },
        });
        if (!existente) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Mix não encontrado." });
        }
        const out = await ctx.prisma!.$transaction(async tx => {
          await tx.estoqueVivoMixComponente.deleteMany({ where: { mixId: mixId! } });
          return tx.estoqueVivoMix.update({
            where: { id: mixId! },
            data: {
              ...dataMix,
              componentes: {
                create: input.componentes.map(c => ({
                  produtoId: c.produtoId,
                  quantidade: new Prisma.Decimal(c.quantidade),
                })),
              },
            },
            include: mixEstoqueInclude,
          });
        });
        const { invalidarCacheReceitasMix } = await import("../../custosMixReceitaDb");
        invalidarCacheReceitasMix();
        return mapMixEstoqueDbParaCfg(out);
      }

      const out = await ctx.prisma!.estoqueVivoMix.create({
        data: {
          ...dataMix,
          componentes: {
            create: input.componentes.map(c => ({
              produtoId: c.produtoId,
              quantidade: new Prisma.Decimal(c.quantidade),
            })),
          },
        },
        include: mixEstoqueInclude,
      });
      const { invalidarCacheReceitasMix } = await import("../../custosMixReceitaDb");
      invalidarCacheReceitasMix();
      return mapMixEstoqueDbParaCfg(out);
    }),

  excluirMixEstoqueVivo: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      try {
        await ctx.prisma!.estoqueVivoMix.delete({ where: { id: input.id } });
        const { invalidarCacheReceitasMix } = await import("../../custosMixReceitaDb");
        invalidarCacheReceitasMix();
        return { ok: true as const };
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2025"
        ) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Mix não encontrado." });
        }
        throw err;
      }
    }),

  salvarConfigMixFolhaLeve: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        referenciaProduto: z.string().min(1),
        variedades: z.array(z.string().min(1)).min(1),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const cfg = normalizeEstoqueMixFolhaLeve({
        referenciaProduto: input.referenciaProduto,
        variedades: input.variedades,
      });
      return ctx.prisma!.estoqueVivoConfig.upsert({
        where: { id: "default" },
        create: {
          id: "default",
          mixReferenciaNome: cfg.referenciaProduto,
          mixVariedades: cfg.variedades,
        },
        update: {
          mixReferenciaNome: cfg.referenciaProduto,
          mixVariedades: cfg.variedades,
        },
      });
    }),

  atualizarCompraProduto: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        produtoId: z.string().optional(),
        produtoNome: z.string().min(1).optional(),
        modoCompra: modoCompraSchema.optional(),
        fatorCompraUnidade: nullablePositiveNumber,
        rendimentoPorKg: nullablePositiveNumber,
        ocultoListaCompra: z.boolean().optional(),
        mixAtivo: z.boolean().optional(),
        mixFolhaLeve: z.boolean().optional(),
        mixProdutoReferenciaId: z.string().nullable().optional(),
        mixVariedades: nullableStringArray,
      })
    )
    .mutation(({ ctx, input }) => {
      const data = {
        modoCompra: input.modoCompra,
        fatorCompraUnidade:
          input.fatorCompraUnidade === undefined
            ? undefined
            : input.fatorCompraUnidade == null
              ? null
              : new Prisma.Decimal(input.fatorCompraUnidade),
        rendimentoPorKg:
          input.rendimentoPorKg === undefined
            ? undefined
            : input.rendimentoPorKg == null
              ? null
              : new Prisma.Decimal(input.rendimentoPorKg),
        ocultoListaCompra: input.ocultoListaCompra,
        mixAtivo: input.mixAtivo,
        mixFolhaLeve: input.mixFolhaLeve,
        mixProdutoReferenciaId: input.mixProdutoReferenciaId,
        mixVariedades:
          input.mixVariedades === undefined
            ? undefined
            : input.mixVariedades == null
              ? Prisma.JsonNull
              : (input.mixVariedades as Prisma.InputJsonValue),
      };
      if (input.produtoId) {
        return ctx.prisma!.produtoComercial.update({
          where: { id: input.produtoId },
          data,
        });
      }
      if (!input.produtoNome?.trim()) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Informe o produto para configurar o estoque vivo.",
        });
      }
      const nome = input.produtoNome.trim();
      return ctx.prisma!.produtoComercial.upsert({
        where: { nome },
        create: { nome, ...data },
        update: data,
      });
    }),

  // ===================== Fechamento semanal =====================

  /** Status da semana do dia informado + a primeira semana anterior que bloqueia novos pedidos. */
  statusSemana: comercialProcedure
    .input(z.object({ dia: z.coerce.date() }))
    .query(async ({ ctx, input }) => {
      const semanaInicio = inicioSemana(input.dia);
      const semanaFim = fimSemana(input.dia);
      const [semanaAtual, bloqueioResult] = await Promise.all([
        calcularStatusSemana(ctx.prisma!, input.dia),
        obterBloqueioSemanaComReparo(
          ctx.prisma!,
          semanaInicio,
          usuarioReparo(ctx),
        ),
      ]);
      const bloqueio = bloqueioResult.bloqueio;
      const [conciliacaoAtual, conciliacaoBloqueio] = await Promise.all([
        calcularConciliacaoSemanal(ctx.prisma!, semanaInicio, semanaFim),
        bloqueio
          ? calcularConciliacaoSemanal(
              ctx.prisma!,
              bloqueio.inicio,
              bloqueio.fim
            )
          : Promise.resolve(null),
      ]);
      const podeFecharOperacional =
        semanaAtual.totalPedidos > 0 &&
        semanaAtual.pendentes === 0 &&
        !semanaAtual.fechada;
      const ignoraConciliacaoAtual = semanaIgnoraConciliacaoFechamento(semanaInicio);
      const ignoraConciliacaoBloqueio =
        bloqueio != null && semanaIgnoraConciliacaoFechamento(bloqueio.inicio);
      const conciliacaoBloqueioPendente = conciliacaoBloqueio?.conciliado === false;
      return {
        semanaAtual,
        bloqueio,
        conciliacaoContaAzul: conciliacaoAtual,
        conciliacaoBloqueio,
        podeCriarPedidos: true,
        podeFecharSemanaAtual:
          podeFecharOperacional &&
          (conciliacaoAtual.conciliado || ignoraConciliacaoAtual),
        podeFecharBloqueio:
          bloqueio != null &&
          bloqueio.pendentes === 0 &&
          (conciliacaoBloqueio?.conciliado !== false || ignoraConciliacaoBloqueio),
        podeFecharSemConciliacaoBloqueio:
          bloqueio != null &&
          bloqueio.pendentes === 0 &&
          conciliacaoBloqueioPendente &&
          !ignoraConciliacaoBloqueio,
        bloqueioIgnoraConciliacao: ignoraConciliacaoBloqueio,
        semanaAtualIgnoraConciliacao: ignoraConciliacaoAtual,
      };
    }),

  /** Fecha (ou refecha) a semana do dia informado. Exige que não haja pedidos pendentes. */
  fecharSemana: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        dia: z.coerce.date(),
        ignorarConciliacao: z.boolean().optional().default(false),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });

      const semanaInicio = inicioSemana(input.dia);
      const semanaFim = fimSemana(input.dia);

      if (semanaInicio.getTime() > inicioSemana(new Date()).getTime()) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Não é possível fechar uma semana futura.",
        });
      }

      const pedidos = await ctx.prisma!.pedidoOperacional.findMany({
        where: { dataEntrega: { gte: semanaInicio, lte: semanaFim } },
        include: { itens: true },
      });

      const pendentes = pedidos.filter(
        p => p.status !== "ENTREGUE" && p.status !== "CANCELADO"
      );
      if (pendentes.length > 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Ainda há ${pendentes.length} pedido(s) sem definição de entregue/cancelado. Revise antes de fechar a semana.`,
        });
      }

      await repararConciliacaoSemana(
        ctx.prisma!,
        semanaInicio,
        semanaFim,
        usuarioReparo(ctx),
      );
      const conciliacao = await calcularConciliacaoSemanal(
        ctx.prisma!,
        semanaInicio,
        semanaFim
      );
      const ignoraConciliacao =
        input.ignorarConciliacao ||
        semanaIgnoraConciliacaoFechamento(semanaInicio);
      if (!conciliacao.conciliado && !ignoraConciliacao) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Há ${conciliacao.resumo.clientesDivergentes} cliente(s) com divergência real entre Pedidos e Conta Azul. Corrija os lançamentos e sincronize novamente antes de fechar.`,
        });
      }

      let totalEntregues = 0;
      let totalCancelados = 0;
      let valorEntregue = new Prisma.Decimal(0);
      for (const p of pedidos) {
        if (p.status === "ENTREGUE") {
          totalEntregues++;
          for (const item of p.itens) {
            if (item.precoUnit != null) {
              valorEntregue = valorEntregue.plus(
                new Prisma.Decimal(item.quantidade).times(item.precoUnit)
              );
            }
          }
        } else if (p.status === "CANCELADO") {
          totalCancelados++;
        }
      }

      const dadosFechamento = {
        semanaFim,
        fechadoPorId: usuario.id,
        fechadoPorNome: usuario.nome,
        fechadoEm: new Date(),
        totalPedidos: pedidos.length,
        totalEntregues,
        totalCancelados,
        valorEntregue,
        reabertoEm: null,
        reabertoPorId: null,
        reabertoPorNome: null,
        snapshot: {
          operacional: {
            totalPedidos: pedidos.length,
            totalEntregues,
            totalCancelados,
            valorEntregue: Number(valorEntregue),
          },
          conciliacaoContaAzul: conciliacao,
          conciliacaoIgnoradaNoFechamento: ignoraConciliacao && !conciliacao.conciliado,
          fechadoEm: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      };

      const fechamento = await ctx.prisma!.fechamentoSemanal.upsert({
        where: { semanaInicio },
        create: { semanaInicio, ...dadosFechamento },
        update: dadosFechamento,
      });

      return { success: true, fechamento };
    }),

  /** Reabre uma semana já fechada (volta a bloquear até novo fechamento). */
  reabrirSemana: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(z.object({ dia: z.coerce.date() }))
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });

      const semanaInicio = inicioSemana(input.dia);
      const existente = await ctx.prisma!.fechamentoSemanal.findUnique({
        where: { semanaInicio },
      });
      if (!existente) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Essa semana não está fechada.",
        });
      }

      const fechamento = await ctx.prisma!.fechamentoSemanal.update({
        where: { semanaInicio },
        data: {
          reabertoEm: new Date(),
          reabertoPorId: usuario.id,
          reabertoPorNome: usuario.nome,
        },
      });

      return { success: true, fechamento };
    }),

  conciliacaoPainel: comercialProcedure
    .input(z.object({ inicio: z.coerce.date(), fim: z.coerce.date() }))
    .query(async ({ ctx, input }) => {
      const intervalo = intervaloComCortePedidos(input.inicio, input.fim);
      if (intervalo.vazio) {
        return {
          automacao: {
            ligada: conciliacaoAutomaticaLigada(),
            ultimaRotina: null,
            alteradosAposEnvio: [],
          },
          resumo: {
            semVenda: 0,
            vendasSemPedido: 0,
            sugestoes: 0,
            conciliados: 0,
            divergentes: 0,
            clientesSemanaPendentes: 0,
          },
          semana: null,
          clientesSemana: [],
          semVenda: [],
          vendasSemPedido: [],
          sugestoes: [],
          conciliados: [],
          divergentes: [],
          eventos: [],
        };
      }
      const inicio = intervalo.inicio;
      const fim = intervalo.fim;
      const prisma = ctx.prisma!;
      const semanaInicio = inicioSemana(inicio);
      const semanaFim = fimSemana(inicio);

      await desligarAcumuloForaAllowlist(prisma);
      await repararConciliacaoSemana(prisma, semanaInicio, semanaFim, usuarioReparo(ctx));

      const [operacionais, vendas, eventos] = await Promise.all([
        prisma.pedidoOperacional.findMany({
          where: { dataEntrega: { gte: inicio, lte: fim } },
          include: {
            cliente: {
              select: {
                nome: true,
                externalId: true,
                regraComercial: { select: { acumulaPedidos: true, diasAcumulo: true } },
              },
            },
            itens: true,
            pedidoContaAzul: {
              include: {
                itens: true,
                cliente: {
                  select: {
                    externalId: true,
                    nome: true,
                    regraComercial: {
                      select: {
                        acumulaPedidos: true,
                        diasAcumulo: true,
                        ...REGRA_ENTREGA_CONCILIACAO_SELECT,
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: [{ dataEntrega: "desc" }, { criadoEm: "desc" }],
          take: 300,
        }),
        prisma.pedido.findMany({
          where: {
            origemPedido: OrigemPedido.CONTA_AZUL,
            dataPedido: { gte: inicio, lte: fim },
          },
          include: {
            cliente: {
              select: {
                id: true,
                externalId: true,
                nome: true,
                regraComercial: {
                  select: {
                    acumulaPedidos: true,
                    diasAcumulo: true,
                    ...REGRA_ENTREGA_CONCILIACAO_SELECT,
                  },
                },
              },
            },
            itens: true,
            pedidosOperacionaisVinculo: {
              select: { id: true, statusConciliacao: true, dataEntrega: true },
            },
          },
          orderBy: { dataPedido: "desc" },
          take: 300,
        }),
        prisma.pedidoConciliacaoEvento.findMany({
          where: { criadoEm: { gte: inicio, lte: fim } },
          orderBy: { criadoEm: "desc" },
          take: 40,
        }),
      ]);

      const documentosConciliaveis = vendas.filter(v =>
        documentoContaAzulConciliavel(v)
      );
      const produtosConciliacao = await prisma.produtoComercial.findMany({
        where: { contaAzulProdutoId: { not: null } },
        select: {
          id: true,
          nome: true,
          sku: true,
          contaAzulProdutoId: true,
          ativo: true,
          importadoOperacao: true,
          categoria: true,
        },
      });
      const resolverChaveConciliacao =
        criarResolverChaveItemConciliacao(produtosConciliacao);
      const limparVenda = (v: any) =>
        deveOcultarValores(ctx)
          ? {
              ...v,
              valorTotal: null,
              valorLiquido: null,
              valorFrete: null,
              valorDesconto: null,
              itens: (v.itens ?? []).map((i: any) => ({
                ...i,
                precoUnit: null,
                custoUnit: null,
              })),
            }
          : v;
      await reconciliarDivergenciasAcumuloEsperadas(
        prisma,
        operacionais,
        resolverChaveConciliacao,
      );
      const sugestoes = operacionais
        .filter(
          op =>
            op.statusConciliacao === "VINCULO_SUGERIDO" &&
            op.sugestaoPedidoContaAzulId
        )
        .map(op => {
          const venda = documentosConciliaveis.find(
            v => v.id === op.sugestaoPedidoContaAzulId
          );
          const score = venda
            ? scoreSugestaoVinculo(op, venda, resolverChaveConciliacao)
            : 0;
          const divergencias = venda
            ? calcularDivergencias(
                op,
                venda,
                resolverChaveConciliacao,
                opcoesCalcularDivergenciasParaPar(op, venda),
              )
            : [];
          return {
            operacional: op,
            venda,
            divergencias,
            score,
          };
        })
        .filter(s => s.venda && s.score >= 70);
      const vendasComSugestaoValida = new Set(sugestoes.map(s => s.venda!.id));

      const semVenda = operacionais.filter(
        op => !op.pedidoContaAzulId && op.statusConciliacao !== "VENDA_ERRADA"
      );
      const vendasSemPedido = documentosConciliaveis.filter(
        v =>
          (v.pedidosOperacionaisVinculo?.length ?? 0) === 0 &&
          v.statusConciliacao !== "IGNORADA" &&
          v.statusConciliacao !== "VENDA_ERRADA" &&
          v.statusConciliacao !== "CONCILIADA" &&
          (v.statusConciliacao !== "SUGERIDA" ||
            !vendasComSugestaoValida.has(v.id))
      );
      const conciliados = operacionais.filter(
        op => op.statusConciliacao === "CONCILIADO" && op.pedidoContaAzul
      );
      const divergentesRaw = operacionais.filter(
        op => op.statusConciliacao === "DIVERGENTE" && op.pedidoContaAzul
      );
      const divergentesPorVenda = new Map<string, typeof divergentesRaw>();
      for (const op of divergentesRaw) {
        const caId = op.pedidoContaAzulId!;
        const lista = divergentesPorVenda.get(caId) ?? [];
        lista.push(op);
        divergentesPorVenda.set(caId, lista);
      }

      const divergentes: Array<Record<string, unknown>> = [];
      for (const [, ops] of Array.from(divergentesPorVenda.entries())) {
        const venda = ops[0]!.pedidoContaAzul!;
        const acumula =
          clienteAcumulaFaturamento(ops[0]!.cliente?.regraComercial) ||
          clienteAcumulaFaturamento(venda.cliente?.regraComercial);
        const divergencias =
          acumula && ops.length >= 1
            ? calcularDivergenciasAgregadas(ops, venda, resolverChaveConciliacao)
            : calcularDivergencias(
                ops[0]!,
                venda,
                resolverChaveConciliacao,
                opcoesCalcularDivergenciasParaPar(
                  ops[0]!,
                  venda,
                  ops[0]!.cliente?.regraComercial,
                ),
              );
        if (divergencias.length === 0) continue;

        if (acumula && ops.length > 1) {
          divergentes.push({
            agregado: true,
            pedidoContaAzulId: venda.id,
            pedidoContaAzul: deveOcultarValores(ctx) ? limparVenda(venda) : venda,
            operacionais: deveOcultarValores(ctx)
              ? ops.map(ocultarValoresPedido)
              : ops,
            divergencias,
          });
        } else {
          for (const op of ops) {
            divergentes.push({
              ...(deveOcultarValores(ctx) ? ocultarValoresPedido(op) : op),
              divergencias,
            });
          }
        }
      }

      const conciliacaoSemanal = await calcularConciliacaoSemanal(
        prisma,
        semanaInicio,
        semanaFim,
      );
      const clientesSemana = conciliacaoSemanal.clientes
        .filter(
          c =>
            c.status === "divergente" ||
            c.status === "venda_sem_pedido" ||
            c.status === "aguardando_venda",
        )
        .map(c => {
          const base = deveOcultarValores(ctx)
            ? ocultarValoresConciliacaoCliente(c)
            : c;
          // Sem acúmulo: listar só dias com problema (não misturar 07/07 ok com 10/07).
          // Ainda assim inclui OP vinculado à venda do dia-problema (mesmo se a entrega for noutra data).
          const diasProblemaSet =
            c.acumulaPedidos !== true &&
            Array.isArray(c.diasProblema) &&
            c.diasProblema.length > 0
              ? new Set(
                  (c.diasProblema as Array<{ dia: string }>).map((d) => d.dia),
                )
              : null;
          const noDiaProblema = (d: Date) =>
            !diasProblemaSet || diasProblemaSet.has(d.toISOString().slice(0, 10));
          const vendasCliente = documentosConciliaveis.filter(
            (v) =>
              (v.cliente.externalId ?? v.cliente.id) === c.contaAzulCustomerId &&
              v.dataPedido.getTime() >= semanaInicio.getTime() &&
              v.dataPedido.getTime() <= semanaFim.getTime() &&
              noDiaProblema(v.dataPedido),
          );
          const opIdsVinculadosVendasProblema = new Set(
            vendasCliente.flatMap((v) =>
              (v.pedidosOperacionaisVinculo ?? []).map((op: { id: string }) => op.id),
            ),
          );
          const opsCliente = operacionais.filter((op) => {
            if (op.contaAzulCustomerId !== c.contaAzulCustomerId) return false;
            if (
              op.dataEntrega.getTime() < semanaInicio.getTime() ||
              op.dataEntrega.getTime() > semanaFim.getTime()
            ) {
              // OP fora da semana visual, mas vinculado à venda do dia-problema
              return opIdsVinculadosVendasProblema.has(op.id);
            }
            return noDiaProblema(op.dataEntrega) || opIdsVinculadosVendasProblema.has(op.id);
          });
          const acumulaPedidos =
            typeof c.acumulaPedidos === "boolean"
              ? c.acumulaPedidos
              : clienteAcumulaFaturamento(
                  opsCliente[0]?.cliente?.regraComercial ??
                    vendasCliente[0]?.cliente?.regraComercial,
                  c.clienteNome ??
                    opsCliente[0]?.cliente?.nome ??
                    vendasCliente[0]?.cliente?.nome,
                );
          const diasAcumulo =
            opsCliente[0]?.cliente?.regraComercial?.diasAcumulo ??
            vendasCliente[0]?.cliente?.regraComercial?.diasAcumulo ??
            null;
          return {
            ...base,
            acumulaPedidos,
            diasAcumulo,
            operacionais: opsCliente.map(op =>
              deveOcultarValores(ctx) ? ocultarValoresPedido(op) : op,
            ),
            vendas: vendasCliente.map(limparVenda),
          };
        });

      const [alteradosAposEnvio, ultimaRotina] = await Promise.all([
        prisma.pedidoOperacional.findMany({
          where: { alteradoAposEnvioCaEm: { not: null }, status: { not: "CANCELADO" } },
          select: {
            id: true,
            dataEntrega: true,
            statusEnvioContaAzul: true,
            alteradoAposEnvioCaEm: true,
            cliente: { select: { nome: true } },
            pedidoContaAzul: { select: { numeroVenda: true } },
          },
          orderBy: { alteradoAposEnvioCaEm: "desc" },
          take: 50,
        }),
        prisma.pedidoConciliacaoEvento.findFirst({
          where: { tipo: "ROTINA_AUTOMATICA" },
          orderBy: { criadoEm: "desc" },
          select: { criadoEm: true, depois: true, observacoes: true },
        }),
      ]);

      return {
        automacao: {
          ligada: conciliacaoAutomaticaLigada(),
          ultimaRotina,
          alteradosAposEnvio: alteradosAposEnvio.map(op => ({
            id: op.id,
            cliente: op.cliente?.nome ?? "—",
            dataEntrega: op.dataEntrega,
            modo: op.statusEnvioContaAzul,
            numeroVenda: op.pedidoContaAzul?.numeroVenda ?? null,
            alteradoEm: op.alteradoAposEnvioCaEm,
          })),
        },
        resumo: {
          semVenda: semVenda.length,
          vendasSemPedido: vendasSemPedido.length,
          sugestoes: sugestoes.length,
          conciliados: conciliados.length,
          divergentes: divergentes.length,
          clientesSemanaPendentes: clientesSemana.length,
        },
        semana: {
          inicio: semanaInicio,
          fim: semanaFim,
          rotulo: `${String(semanaInicio.getDate()).padStart(2, "0")}/${String(semanaInicio.getMonth() + 1).padStart(2, "0")}–${String(semanaFim.getDate()).padStart(2, "0")}/${String(semanaFim.getMonth() + 1).padStart(2, "0")}`,
          conciliado: conciliacaoSemanal.conciliado,
        },
        clientesSemana,
        semVenda: deveOcultarValores(ctx)
          ? semVenda.map(ocultarValoresPedido)
          : semVenda,
        vendasSemPedido: vendasSemPedido.map(limparVenda),
        sugestoes,
        conciliados: deveOcultarValores(ctx)
          ? conciliados.map(ocultarValoresPedido)
          : conciliados,
        divergentes,
        eventos,
      };
    }),

  /** Roda a conciliação automática agora (sync → vínculos → criar pedidos de vendas só no CA; envio opcional). */
  executarConciliacaoAutomatica: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(z.object({ enviar: z.boolean().default(false) }))
    .mutation(async ({ ctx, input }) => {
      try {
        return await executarConciliacaoAutomatica(ctx.prisma!, ctx.comercialEnv!, {
          enviar: input.enviar,
        });
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message:
            error instanceof Error ? error.message : "Falha na conciliação automática.",
        });
      }
    }),

  /** Alteração após envio já tratada no CA (ajustada à mão): tira o aviso. */
  ignorarAlteracaoAposEnvio: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(z.object({ pedidoOperacionalId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      const pedido = await ctx.prisma!.pedidoOperacional.update({
        where: { id: input.pedidoOperacionalId },
        data: { alteradoAposEnvioCaEm: null },
        select: { id: true, pedidoContaAzulId: true },
      });
      await ctx.prisma!.pedidoConciliacaoEvento
        .create({
          data: {
            pedidoOperacionalId: pedido.id,
            pedidoContaAzulId: pedido.pedidoContaAzulId ?? undefined,
            tipo: "ALTERACAO_APOS_ENVIO_RESOLVIDA",
            usuarioId: usuario?.id,
            usuarioNome: usuario?.nome,
            observacoes: "Ajustado manualmente no Conta Azul.",
          },
        })
        .catch(err => console.warn("[ignorarAlteracaoAposEnvio] evento ignorado:", err));
      return { ok: true };
    }),

  conciliacaoReferenciasAvaria: comercialProcedure
    .input(z.object({ clienteId: z.string(), dataEntrega: z.coerce.date() }))
    .query(async ({ ctx, input }) => {
      if (antesDoCortePedidos(input.dataEntrega)) {
        return { operacionais: [], vendas: [] };
      }
      const cliente = await ctx.prisma!.cliente.findUnique({
        where: { id: input.clienteId },
      });
      if (!cliente?.externalId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Unidade sem vínculo Conta Azul.",
        });
      }
      const diaIni = inicioDia(input.dataEntrega);
      const diaFim = fimDia(input.dataEntrega);
      const [operacionais, vendas] = await Promise.all([
        ctx.prisma!.pedidoOperacional.findMany({
          where: {
            contaAzulCustomerId: cliente.externalId,
            dataEntrega: { gte: diaIni, lte: diaFim },
            status: { not: "CANCELADO" },
          },
          include: {
            itens: { select: { produtoNome: true, quantidade: true } },
            pedidoContaAzul: {
              select: { id: true, numeroVenda: true, externalId: true },
            },
          },
          orderBy: { criadoEm: "asc" },
        }),
        ctx.prisma!.pedido.findMany({
          where: {
            origemPedido: OrigemPedido.CONTA_AZUL,
            clienteId: cliente.id,
            dataPedido: { gte: diaIni, lte: diaFim },
          },
          include: { itens: { select: { produto: true, quantidade: true } } },
          orderBy: { dataPedido: "asc" },
        }),
      ]);
      const vendasFiltradas = vendas.filter(
        v => classificarStatusPedido(v.statusPedido) === "venda"
      );
      return {
        operacionais: operacionais.map(op => ({
          id: op.id,
          status: op.status,
          statusConciliacao: op.statusConciliacao,
          observacoes: op.observacoes,
          itens: op.itens,
          numeroVenda: op.pedidoContaAzul?.numeroVenda ?? null,
          pedidoContaAzulId: op.pedidoContaAzulId,
        })),
        vendas: vendasFiltradas.map(v => ({
          id: v.id,
          numeroVenda: v.numeroVenda,
          externalId: v.externalId,
          statusConciliacao: v.statusConciliacao,
          valorLiquido: v.valorLiquido ?? v.valorTotal,
          itens: v.itens,
        })),
      };
    }),

  conciliacaoCandidatosVenda: comercialProcedure
    .input(
      z.object({
        pedidoContaAzulId: z.string(),
        janelaDias: z.number().int().min(0).max(30).default(14),
      })
    )
    .query(async ({ ctx, input }) => {
      const venda = await ctx.prisma!.pedido.findUnique({
        where: { id: input.pedidoContaAzulId },
        include: {
          itens: true,
          cliente: {
            select: {
              id: true,
              externalId: true,
              nome: true,
              regraComercial: {
                select: {
                  acumulaPedidos: true,
                  diasAcumulo: true,
                  ...REGRA_ENTREGA_CONCILIACAO_SELECT,
                },
              },
            },
          },
        },
      });
      if (!venda?.cliente.externalId) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Venda Conta Azul não encontrada ou sem cliente vinculado.",
        });
      }
      if (antesDoCortePedidos(venda.dataPedido)) {
        return { venda, candidatos: [] };
      }

      const acumula = clienteAcumulaFaturamento(
        venda.cliente.regraComercial,
        venda.cliente.nome,
      );
      const diasAcumulo = venda.cliente.regraComercial?.diasAcumulo ?? 15;
      const { inicio: inicioJanela, fim: fimJanela } = janelaCandidatosVinculo({
        dataPedido: venda.dataPedido,
        acumula,
        diasAcumulo,
        janelaDias: input.janelaDias,
      });
      const candidatos = await ctx.prisma!.pedidoOperacional.findMany({
        where: {
          contaAzulCustomerId: venda.cliente.externalId,
          status: { not: "CANCELADO" },
          dataEntrega: {
            gte: inicioJanela,
            lte: fimJanela,
          },
        },
        include: {
          cliente: { select: { nome: true, externalId: true } },
          itens: true,
          pedidoContaAzul: {
            select: { id: true, numeroVenda: true, externalId: true },
          },
        },
        orderBy: [{ dataEntrega: "asc" }, { criadoEm: "asc" }],
        take: 80,
      });

      const produtosConciliacao = await ctx.prisma!.produtoComercial.findMany({
        where: { contaAzulProdutoId: { not: null } },
        select: {
          id: true,
          nome: true,
          sku: true,
          contaAzulProdutoId: true,
          ativo: true,
          importadoOperacao: true,
          categoria: true,
        },
      });
      const resolverChave =
        criarResolverChaveItemConciliacao(produtosConciliacao);

      const candidatosMapeados = candidatos
        .map(op => {
          const score = scoreCandidatoVinculoManual(op, venda, resolverChave);
          const vinculadoNestaVenda = op.pedidoContaAzulId === venda.id;
          const vinculadoOutraVenda = Boolean(
            op.pedidoContaAzulId && op.pedidoContaAzulId !== venda.id,
          );
          return {
            pedido: op,
            score,
            diasDistancia: diasEntrePedidos(op, venda),
            divergencias: calcularDivergencias(
              op,
              venda,
              resolverChave,
              opcoesCalcularDivergenciasParaPar(op, venda),
            ),
            vinculadoNestaVenda,
            vinculadoOutraVenda,
          };
        })
        .filter(c => c.score > 0)
        .sort(
          (a, b) =>
            a.pedido.dataEntrega.getTime() - b.pedido.dataEntrega.getTime() ||
            b.score - a.score ||
            a.diasDistancia - b.diasDistancia
        );

      const selecionadosPadrao = candidatosMapeados
        .filter(c => c.vinculadoNestaVenda || !c.pedido.pedidoContaAzulId)
        .map(c => c.pedido.id);
      const opsAgregacao = candidatos.filter(c =>
        selecionadosPadrao.includes(c.id)
      );
      const divergenciasAgregadas =
        acumula && opsAgregacao.length > 0
          ? calcularDivergenciasAgregadas(opsAgregacao, venda, resolverChave)
          : [];

      return {
        venda,
        acumulaPedidos: acumula,
        diasAcumulo: acumula ? diasAcumulo : null,
        selecionadosPadrao,
        divergenciasAgregadas,
        candidatos: candidatosMapeados,
      };
    }),

  conciliacaoProdutosFaltantesVenda: comercialProcedure
    .input(z.object({ pedidoContaAzulId: z.string() }))
    .query(async ({ ctx, input }) => {
      const venda = await ctx.prisma!.pedido.findUnique({
        where: { id: input.pedidoContaAzulId },
        include: { itens: true },
      });
      if (!venda)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Venda não encontrada.",
        });

      const [ativos, catalogo] = await Promise.all([
        ctx.prisma!.produtoComercial.findMany({
          where: {
            contaAzulProdutoId: { not: null },
            ativo: true,
            importadoOperacao: true,
          },
          select: {
            id: true,
            nome: true,
            sku: true,
            contaAzulProdutoId: true,
            ativo: true,
            importadoOperacao: true,
            categoria: true,
          },
        }),
        ctx.prisma!.produtoComercial.findMany({
          where: { contaAzulProdutoId: { not: null } },
          select: {
            id: true,
            nome: true,
            sku: true,
            contaAzulProdutoId: true,
            ativo: true,
            importadoOperacao: true,
            categoria: true,
          },
        }),
      ]);

      const indice = criarIndiceProdutosOperacionais(ativos);
      const faltantes = listarProdutosFaltantesVenda(
        indice,
        venda.itens.map(i => ({ produto: i.produto, sku: i.sku })),
        catalogo
      );
      return { faltantes };
    }),

  conciliacaoConfirmarVinculo: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        pedidoOperacionalId: z.string(),
        pedidoContaAzulId: z.string(),
        observacoes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      return confirmarVinculoConciliacao(ctx.prisma!, {
        ...input,
        usuario: { id: usuario.id, nome: usuario.nome },
      });
    }),

  conciliacaoConfirmarVinculoMultiplo: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        pedidoOperacionalIds: z.array(z.string()).min(1),
        pedidoContaAzulId: z.string(),
        observacoes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      return confirmarVinculoMultiploConciliacao(ctx.prisma!, {
        ...input,
        usuario: { id: usuario.id, nome: usuario.nome },
      });
    }),

  conciliacaoMarcarVendaErrada: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        pedidoContaAzulId: z.string(),
        pedidoOperacionalId: z.string().optional(),
        observacoes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      await marcarVendaErrada(ctx.prisma!, {
        ...input,
        usuario: { id: usuario.id, nome: usuario.nome },
      });
      return { success: true };
    }),

  conciliacaoIgnorarVenda: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        pedidoContaAzulId: z.string(),
        observacoes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      await ignorarVendaContaAzul(ctx.prisma!, {
        ...input,
        usuario: { id: usuario.id, nome: usuario.nome },
      });
      return { success: true };
    }),

  conciliacaoManterOperacional: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        pedidoOperacionalId: z.string(),
        observacoes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      await manterOperacionalComoVerdade(ctx.prisma!, {
        ...input,
        usuario: { id: usuario.id, nome: usuario.nome },
      });
      return { success: true };
    }),

  conciliacaoCriarOperacionalDeVenda: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        pedidoContaAzulId: z.string(),
        tipoVenda: tipoVendaSchema,
        observacoes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      return criarOperacionalDeVenda(ctx.prisma!, {
        ...input,
        usuario: { id: usuario.id, nome: usuario.nome },
      });
    }),

  conciliacaoDesvincular: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        pedidoOperacionalId: z.string(),
        observacoes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      await desvincularConciliacao(ctx.prisma!, {
        ...input,
        usuario: { id: usuario.id, nome: usuario.nome },
      });
      return { success: true };
    }),

  conciliacaoAplicarCorrecao: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        pedidoOperacionalId: z.string(),
        pedidoContaAzulId: z.string(),
        campos: z.array(z.string()).optional(),
        observacoes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      try {
        return await aplicarCorrecaoConciliacao(ctx.prisma!, {
          ...input,
          usuario: { id: usuario.id, nome: usuario.nome },
        });
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Não foi possível aplicar a correção.",
        });
      }
    }),

  conciliacaoAplicarCorrecaoAgregada: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        pedidoOperacionalIds: z.array(z.string()).min(1),
        pedidoContaAzulId: z.string(),
        campos: z.array(z.string()).optional(),
        observacoes: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const usuario = ctx.comercialUsuario;
      if (!usuario)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Usuário comercial não identificado",
        });
      try {
        return await aplicarCorrecaoAgregadaConciliacao(ctx.prisma!, {
          ...input,
          usuario: { id: usuario.id, nome: usuario.nome },
        });
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Não foi possível aplicar a correção agregada.",
        });
      }
    }),

  /** Pré-checagem antes de enviar pedido ao Conta Azul. */
  validarEnvioContaAzul: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(z.object({ pedidoOperacionalId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const { validarEnvioOperacionalContaAzul } = await import(
        "../integrations/conta-azul/venda-outbound.service.js"
      );
      return validarEnvioOperacionalContaAzul(
        ctx.prisma!,
        input.pedidoOperacionalId,
      );
    }),

  /** Resumo de inadimplência Conta Azul para os clientes do dashboard. */
  inadimplenciaResumo: comercialProcedure
    .input(
      z.object({
        contaAzulCustomerIds: z.array(z.string().min(1)).max(200),
      }),
    )
    .query(async ({ input }) => {
      const { resumoInadimplenciaPorClientes } = await import(
        "../lib/cliente-inadimplencia-ca.js"
      );
      try {
        return await resumoInadimplenciaPorClientes(input.contaAzulCustomerIds);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Falha ao consultar inadimplência no Conta Azul.",
        });
      }
    }),

  /** Títulos em atraso de um cliente (Conta Azul). */
  inadimplenciaDetalhe: comercialProcedure
    .input(z.object({ contaAzulCustomerId: z.string().min(1) }))
    .query(async ({ input }) => {
      const { detalheInadimplenciaCliente } = await import(
        "../lib/cliente-inadimplencia-ca.js"
      );
      try {
        return await detalheInadimplenciaCliente(input.contaAzulCustomerId);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Falha ao consultar títulos em atraso.",
        });
      }
    }),

  /**
   * Página de inadimplentes: clientes com título vencido há mais de 2 dias úteis (Conta Azul),
   * cruzados com os pedidos da semana que contém `dia` (para cobrar antes de entregar).
   */
  inadimplentesLista: comercialProcedure
    .input(
      z.object({
        dia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        forcarAtualizacao: z.boolean().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { listarClientesInadimplentesCa } = await import(
        "../lib/cliente-inadimplencia-ca.js"
      );
      let inadimplentes;
      try {
        inadimplentes = await listarClientesInadimplentesCa({
          forceRefresh: input.forcarAtualizacao,
        });
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Falha ao consultar inadimplência no Conta Azul.",
        });
      }

      const ref = new Date(`${input.dia}T12:00:00`);
      const inicio = inicioSemana(ref);
      const fim = fimSemana(ref);
      const ids = inadimplentes.map(c => c.contaAzulCustomerId);
      const ocultarValores = deveOcultarValores(ctx);

      const [clientesDb, pedidos] = ids.length
        ? await Promise.all([
            ctx.prisma!.cliente.findMany({
              where: { externalId: { in: ids } },
              select: { externalId: true, nome: true, telefoneWhatsapp: true },
            }),
            ctx.prisma!.pedidoOperacional.findMany({
              where: {
                contaAzulCustomerId: { in: ids },
                dataEntrega: { gte: inicio, lte: fim },
                status: { not: "CANCELADO" },
              },
              select: {
                contaAzulCustomerId: true,
                dataEntrega: true,
                itens: { select: { quantidade: true, precoUnit: true } },
              },
              orderBy: { dataEntrega: "asc" },
            }),
          ])
        : [[], []];

      const clientePorId = new Map(
        clientesDb.map(c => [c.externalId as string, c]),
      );
      const pedidosPorCliente = new Map<
        string,
        { quantidade: number; proximaEntrega: Date; valor: number }
      >();
      for (const p of pedidos) {
        const valor = p.itens.reduce(
          (soma, i) => soma + Number(i.quantidade) * Number(i.precoUnit ?? 0),
          0,
        );
        const atual = pedidosPorCliente.get(p.contaAzulCustomerId);
        if (atual) {
          atual.quantidade += 1;
          atual.valor += valor;
        } else {
          pedidosPorCliente.set(p.contaAzulCustomerId, {
            quantidade: 1,
            proximaEntrega: p.dataEntrega,
            valor,
          });
        }
      }

      const clientes = inadimplentes
        .map(c => {
          const db = clientePorId.get(c.contaAzulCustomerId);
          const semana = pedidosPorCliente.get(c.contaAzulCustomerId);
          return {
            ...c,
            clienteNome: db?.nome ?? c.clienteNome,
            telefoneWhatsapp: db?.telefoneWhatsapp?.trim() || null,
            pedidosSemana: semana
              ? {
                  quantidade: semana.quantidade,
                  proximaEntrega: semana.proximaEntrega,
                  valor: ocultarValores
                    ? null
                    : Math.round(semana.valor * 100) / 100,
                }
              : null,
          };
        })
        .sort(
          (a, b) =>
            Number(Boolean(b.pedidosSemana)) - Number(Boolean(a.pedidosSemana)) ||
            b.valorEmAberto - a.valorEmAberto,
        );

      return {
        semana: { inicio, fim },
        carenciaDiasUteis: CARENCIA_INADIMPLENCIA_DIAS_UTEIS,
        clientes,
      };
    }),

  /** Extrato a receber Conta Azul só deste cliente (para PDF). */
  extratoClienteContaAzul: comercialProcedure
    .input(
      z.object({
        contaAzulCustomerId: z.string().min(1),
        dataInicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        dataFim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }),
    )
    .query(async ({ input }) => {
      const { extratoReceberClienteCa } = await import(
        "../lib/cliente-inadimplencia-ca.js"
      );
      const { addDaysYmd, CA_MAX_INTERVALO_DIAS } = await import(
        "../integrations/conta-azul/conta-azul-date-window.js"
      );
      const { diaIsoAmericaSp } = await import(
        "@shared/comercial/periodo-america-sp"
      );
      const fim = input.dataFim ?? diaIsoAmericaSp();
      const inicio = input.dataInicio ?? addDaysYmd(fim, -CA_MAX_INTERVALO_DIAS);
      try {
        return await extratoReceberClienteCa({
          contaAzulCustomerId: input.contaAzulCustomerId,
          dataInicio: inicio,
          dataFim: fim,
        });
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Falha ao gerar extrato do cliente no Conta Azul.",
        });
      }
    }),

  /**
   * Envia pedido operacional → Conta Azul.
   * Sem acúmulo: venda. Com acúmulo: orçamento (venda só no fechamento do período).
   */
  enviarOperacionalContaAzul: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        pedidoOperacionalId: z.string().min(1),
        forcarModo: z.enum(["ORCAMENTO", "VENDA"]).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { enviarOperacionalContaAzul } = await import(
        "../integrations/conta-azul/venda-outbound.service.js"
      );
      try {
        return await enviarOperacionalContaAzul(
          ctx.prisma!,
          ctx.comercialEnv!,
          input.pedidoOperacionalId,
          { forcarModo: input.forcarModo },
        );
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Falha ao enviar ao Conta Azul.",
        });
      }
    }),

  /**
   * Limpa marca «venda enviada» / vínculo antigo para permitir criar venda nova no Conta Azul
   * (ex.: venda da semana passada puxada pelo sync).
   */
  liberarReenvioVendaContaAzul: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(z.object({ pedidoOperacionalId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const { liberarReenvioVendaContaAzul } = await import(
        "../integrations/conta-azul/venda-outbound.service.js"
      );
      try {
        return await liberarReenvioVendaContaAzul(
          ctx.prisma!,
          input.pedidoOperacionalId,
        );
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Falha ao liberar reenvio da venda.",
        });
      }
    }),

  /** Prévia do período de acúmulo (histórico) antes de fechar → venda. */
  previewPeriodoAcumuloContaAzul: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        contaAzulCustomerId: z.string().min(1),
        dataReferencia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        pedidoOperacionalIds: z.array(z.string()).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { previewPeriodoAcumuloContaAzul } = await import(
        "../integrations/conta-azul/venda-outbound.service.js"
      );
      const [y, m, d] = input.dataReferencia.split("-").map(Number);
      const dataReferencia = new Date(y!, m! - 1, d!, 12, 0, 0, 0);
      return previewPeriodoAcumuloContaAzul(ctx.prisma!, {
        contaAzulCustomerId: input.contaAzulCustomerId,
        dataReferencia,
        pedidoOperacionalIds: input.pedidoOperacionalIds,
      });
    }),

  /** Fecha período de acúmulo e cria uma venda consolidada na Conta Azul. */
  fecharPeriodoAcumuloContaAzul: comercialProcedure
    .use(podeConfigurarEstoqueVivo)
    .input(
      z.object({
        contaAzulCustomerId: z.string().min(1),
        dataReferencia: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        pedidoOperacionalIds: z.array(z.string()).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { fecharPeriodoAcumuloContaAzul } = await import(
        "../integrations/conta-azul/venda-outbound.service.js"
      );
      const [y, m, d] = input.dataReferencia.split("-").map(Number);
      const dataReferencia = new Date(y!, m! - 1, d!, 12, 0, 0, 0);
      try {
        return await fecharPeriodoAcumuloContaAzul(ctx.prisma!, ctx.comercialEnv!, {
          contaAzulCustomerId: input.contaAzulCustomerId,
          dataReferencia,
          pedidoOperacionalIds: input.pedidoOperacionalIds,
        });
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Falha ao fechar período no Conta Azul.",
        });
      }
    }),
});
