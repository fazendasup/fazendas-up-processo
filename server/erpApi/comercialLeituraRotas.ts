/**
 * API de leitura do grupo comercial do ERP (Pedidos, Produtos, Entregas, Painel comercial,
 * Acompanhamento de avarias). Cada rota chama a mesma consulta tRPC usada pela tela,
 * então valem as mesmas regras e consultas MySQL (Prisma comercial).
 */

export type ParametrosRota = {
  query: Record<string, unknown>;
  params: Record<string, string>;
};

export type RotaLeitura = {
  /** Caminho Express relativo a /api/erp/v1. */
  caminho: string;
  /** Procedimento tRPC (sempre query). */
  procedimento: string;
  pagina: string;
  descricao: string;
  parametros: string[];
  entrada: (p: ParametrosRota) => unknown;
  /** Ajuste do retorno (ex.: remover e-mail). */
  pos?: (dados: unknown) => unknown;
};

export class ParametroInvalido extends Error {}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function texto(q: Record<string, unknown>, nome: string): string | undefined {
  const v = q[nome];
  const s = Array.isArray(v) ? v[0] : v;
  if (typeof s !== "string") return undefined;
  const t = s.trim();
  return t === "" ? undefined : t;
}

function obrigatorio(valor: string | undefined, nome: string): string {
  if (!valor) throw new ParametroInvalido(`Parâmetro obrigatório: ${nome}`);
  return valor;
}

function inteiro(q: Record<string, unknown>, nome: string): number | undefined {
  const s = texto(q, nome);
  if (s == null) return undefined;
  const n = Number(s);
  if (!Number.isInteger(n)) throw new ParametroInvalido(`${nome} deve ser inteiro`);
  return n;
}

function booleano(q: Record<string, unknown>, nome: string): boolean | undefined {
  const s = texto(q, nome)?.toLowerCase();
  if (s == null) return undefined;
  if (["1", "true", "sim", "s"].includes(s)) return true;
  if (["0", "false", "nao", "não", "n"].includes(s)) return false;
  throw new ParametroInvalido(`${nome} deve ser true ou false`);
}

function lista(q: Record<string, unknown>, nome: string): string[] {
  const v = q[nome];
  const partes = (Array.isArray(v) ? v : [v])
    .filter((x): x is string => typeof x === "string")
    .flatMap((x) => x.split(","))
    .map((x) => x.trim())
    .filter(Boolean);
  return Array.from(new Set(partes));
}

/** Hoje (YYYY-MM-DD) em America/Manaus. */
export function hojeYmd(agora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Manaus",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

function ymd(q: Record<string, unknown>, nome: string, padrao?: string): string {
  const s = texto(q, nome) ?? padrao;
  if (!s) throw new ParametroInvalido(`Parâmetro obrigatório: ${nome} (AAAA-MM-DD)`);
  if (!YMD.test(s)) throw new ParametroInvalido(`${nome} deve estar no formato AAAA-MM-DD`);
  return s;
}

/** Dia civil como a tela de Pedidos envia: meio-dia local (America/Manaus). */
export function diaMeioDia(ymdValor: string): Date {
  return new Date(`${ymdValor}T12:00:00-04:00`);
}

/** Início/fim do dia como Painel, KPIs, Relatórios e Avarias enviam (America/Sao_Paulo). */
export function inicioDiaSp(ymdValor: string): Date {
  return new Date(`${ymdValor}T00:00:00-03:00`);
}
export function fimDiaSp(ymdValor: string): Date {
  return new Date(`${ymdValor}T23:59:59.999-03:00`);
}

function primeiroDiaMes(ymdValor: string): string {
  return `${ymdValor.slice(0, 7)}-01`;
}

function dia(q: Record<string, unknown>): Date {
  return diaMeioDia(ymd(q, "dia", hojeYmd()));
}

/** Período do Painel/KPIs/Relatórios/Avarias (padrão: mês atual até hoje). */
function periodoSp(q: Record<string, unknown>) {
  const hoje = hojeYmd();
  const inicio = ymd(q, "inicio", primeiroDiaMes(hoje));
  const fim = ymd(q, "fim", hoje);
  if (inicio > fim) throw new ParametroInvalido("inicio deve ser menor ou igual a fim");
  return { inicio: inicioDiaSp(inicio), fim: fimDiaSp(fim) };
}

/** Período do histórico de Pedidos (meio-dia local, como a tela). */
function periodoPedidos(q: Record<string, unknown>) {
  const hoje = hojeYmd();
  const inicio = ymd(q, "inicio", primeiroDiaMes(hoje));
  const fim = ymd(q, "fim", hoje);
  if (inicio > fim) throw new ParametroInvalido("inicio deve ser menor ou igual a fim");
  return { inicio: diaMeioDia(inicio), fim: diaMeioDia(fim) };
}

function semUndefined<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

const filtrosHistorico = (q: Record<string, unknown>) =>
  semUndefined({
    contaAzulCustomerId: texto(q, "cliente"),
    canalCliente: texto(q, "canal"),
    busca: texto(q, "busca"),
  });

export const ROTAS_LEITURA_COMERCIAL: RotaLeitura[] = [
  // ---------- Pedidos ----------
  {
    caminho: "/pedidos/agenda",
    procedimento: "comercial.pedidos.agenda",
    pagina: "Pedidos · Operacional",
    descricao: "Pedidos do dia por cliente (itens, status, valores, envio Conta Azul).",
    parametros: ["dia", "cliente", "busca"],
    entrada: ({ query: q }) =>
      semUndefined({ dia: dia(q), contaAzulCustomerId: texto(q, "cliente"), busca: texto(q, "busca") }),
  },
  {
    caminho: "/pedidos/dashboard",
    procedimento: "comercial.pedidos.dashboard",
    pagina: "Pedidos · Resumo do dia/semana",
    descricao: "Totais por produto e cliente do dia ou da semana.",
    parametros: ["dia", "escopo=dia|semana"],
    entrada: ({ query: q }) => semUndefined({ dia: dia(q), escopo: texto(q, "escopo") }),
  },
  {
    caminho: "/pedidos/compras",
    procedimento: "comercial.pedidos.compras",
    pagina: "Pedidos · Compras",
    descricao: "Lista de compras/colheita necessária para os pedidos do dia.",
    parametros: ["dia", "incluirOcultos"],
    entrada: ({ query: q }) => semUndefined({ dia: dia(q), incluirOcultos: booleano(q, "incluirOcultos") }),
  },
  {
    caminho: "/pedidos/estoque-semanal",
    procedimento: "comercial.pedidos.estoqueSemanal",
    pagina: "Pedidos · Estoque da semana",
    descricao: "Estoque semanal liberado para venda (portal/site).",
    parametros: ["dia"],
    entrada: ({ query: q }) => ({ dia: dia(q) }),
  },
  {
    caminho: "/pedidos/site-aprovacao",
    procedimento: "comercial.pedidos.pedidosSiteAprovacao",
    pagina: "Pedidos · Pedidos do site",
    descricao: "Pedidos do site aguardando aprovação da fazenda.",
    parametros: [],
    entrada: () => undefined,
  },
  {
    caminho: "/pedidos/clientes",
    procedimento: "comercial.pedidos.clientes",
    pagina: "Pedidos · Clientes",
    descricao: "Clientes para emissão de pedido (busca ou clientes com pedido no dia).",
    parametros: ["busca", "dia", "limite"],
    entrada: ({ query: q }) =>
      semUndefined({
        busca: texto(q, "busca"),
        dia: texto(q, "dia") ? dia(q) : undefined,
        limite: inteiro(q, "limite"),
      }),
  },
  {
    caminho: "/pedidos/clientes/:contaAzulCustomerId/contexto",
    procedimento: "comercial.pedidos.contextoCliente",
    pagina: "Pedidos · Regras do cliente",
    descricao: "Regras comerciais, preços e histórico recente do cliente.",
    parametros: [":contaAzulCustomerId"],
    entrada: ({ params }) => ({ contaAzulCustomerId: params.contaAzulCustomerId }),
  },
  {
    caminho: "/pedidos/clientes/:contaAzulCustomerId/aviso-avarias",
    procedimento: "comercial.pedidos.avisoAvariasCliente",
    pagina: "Pedidos · Aviso de avarias",
    descricao: "Avarias recentes do cliente (janela em dias).",
    parametros: [":contaAzulCustomerId", "dia", "janelaDias"],
    entrada: ({ query: q, params }) =>
      semUndefined({
        contaAzulCustomerId: params.contaAzulCustomerId,
        dia: dia(q),
        janelaDias: inteiro(q, "janelaDias"),
      }),
  },
  {
    caminho: "/pedidos/:pedidoId/auditoria",
    procedimento: "comercial.pedidos.auditoriaPedido",
    pagina: "Pedidos · Auditoria",
    descricao: "Histórico de alterações de um pedido.",
    parametros: [":pedidoId"],
    entrada: ({ params }) => ({ pedidoId: params.pedidoId }),
  },
  {
    caminho: "/pedidos/historico",
    procedimento: "comercial.pedidos.relatorioHistorico",
    pagina: "Pedidos · Histórico",
    descricao: "Relatório de pedidos no período.",
    parametros: ["inicio", "fim", "cliente", "status=PENDENTE|PRONTO|ENTREGUE|CANCELADO", "canal=supermercado|restaurante|outros", "busca"],
    entrada: ({ query: q }) =>
      semUndefined({ ...periodoPedidos(q), ...filtrosHistorico(q), status: texto(q, "status") }),
  },
  {
    caminho: "/pedidos/historico/avarias",
    procedimento: "comercial.pedidos.relatorioAvarias",
    pagina: "Pedidos · Histórico de avarias",
    descricao: "Avarias registradas nos pedidos do período.",
    parametros: ["inicio", "fim", "cliente", "canal", "busca"],
    entrada: ({ query: q }) => semUndefined({ ...periodoPedidos(q), ...filtrosHistorico(q) }),
  },
  {
    caminho: "/pedidos/inadimplentes",
    procedimento: "comercial.pedidos.inadimplentesLista",
    pagina: "Pedidos · Inadimplentes",
    descricao: "Clientes com título vencido há mais de 2 dias úteis (Conta Azul, com cache) e pedidos da semana.",
    parametros: ["dia"],
    entrada: ({ query: q }) => ({ dia: ymd(q, "dia", hojeYmd()) }),
  },
  {
    caminho: "/pedidos/inadimplentes/:contaAzulCustomerId",
    procedimento: "comercial.pedidos.inadimplenciaDetalhe",
    pagina: "Pedidos · Inadimplentes",
    descricao: "Títulos em atraso de um cliente (Conta Azul).",
    parametros: [":contaAzulCustomerId"],
    entrada: ({ params }) => ({ contaAzulCustomerId: params.contaAzulCustomerId }),
  },
  {
    caminho: "/pedidos/inadimplencia/resumo",
    procedimento: "comercial.pedidos.inadimplenciaResumo",
    pagina: "Pedidos · Selo de inadimplência",
    descricao: "Resumo de inadimplência para uma lista de clientes (até 200).",
    parametros: ["clientes=id1,id2"],
    entrada: ({ query: q }) => {
      const ids = lista(q, "clientes");
      if (ids.length === 0) throw new ParametroInvalido("Parâmetro obrigatório: clientes (ids separados por vírgula)");
      return { contaAzulCustomerIds: ids };
    },
  },
  {
    caminho: "/pedidos/conciliacao/referencias-avaria",
    procedimento: "comercial.pedidos.conciliacaoReferenciasAvaria",
    pagina: "Pedidos · Conciliação",
    descricao: "Referências de avaria do cliente para uma data de entrega.",
    parametros: ["clienteId", "dataEntrega"],
    entrada: ({ query: q }) => ({
      clienteId: obrigatorio(texto(q, "clienteId"), "clienteId"),
      dataEntrega: diaMeioDia(ymd(q, "dataEntrega")),
    }),
  },
  {
    caminho: "/pedidos/conciliacao/vendas/:pedidoContaAzulId/candidatos",
    procedimento: "comercial.pedidos.conciliacaoCandidatosVenda",
    pagina: "Pedidos · Conciliação",
    descricao: "Pedidos operacionais candidatos a vincular a uma venda Conta Azul.",
    parametros: [":pedidoContaAzulId", "janelaDias"],
    entrada: ({ query: q, params }) =>
      semUndefined({ pedidoContaAzulId: params.pedidoContaAzulId, janelaDias: inteiro(q, "janelaDias") }),
  },
  {
    caminho: "/pedidos/conciliacao/vendas/:pedidoContaAzulId/produtos-faltantes",
    procedimento: "comercial.pedidos.conciliacaoProdutosFaltantesVenda",
    pagina: "Pedidos · Conciliação",
    descricao: "Produtos da venda Conta Azul sem cadastro no ERP.",
    parametros: [":pedidoContaAzulId"],
    entrada: ({ params }) => ({ pedidoContaAzulId: params.pedidoContaAzulId }),
  },

  // ---------- Produtos ----------
  {
    caminho: "/produtos",
    procedimento: "comercial.pedidos.produtos",
    pagina: "Produtos",
    descricao: "Catálogo de produtos (preços, unidades, canais, status).",
    parametros: ["incluirInativos", "apenasOperacao", "busca"],
    entrada: ({ query: q }) =>
      semUndefined({
        incluirInativos: booleano(q, "incluirInativos"),
        apenasOperacao: booleano(q, "apenasOperacao"),
        busca: texto(q, "busca"),
      }),
  },
  {
    caminho: "/produtos/mixes",
    procedimento: "comercial.pedidos.listarMixesEstoqueVivo",
    pagina: "Produtos · Mixes / Estoque vivo",
    descricao: "Mixes cadastrados e seus componentes.",
    parametros: [],
    entrada: () => undefined,
  },
  {
    caminho: "/produtos/estoque-vivo/processamento",
    procedimento: "comercial.pedidos.processamentoEstoqueVivoDia",
    pagina: "Produtos · Estoque vivo",
    descricao: "Processamento necessário do estoque vivo para o dia ou a semana.",
    parametros: ["dia", "escopo=dia|semana"],
    entrada: ({ query: q }) => semUndefined({ dia: dia(q), escopo: texto(q, "escopo") }),
  },

  // ---------- Entregas ----------
  {
    caminho: "/entregas/roteiro",
    procedimento: "comercial.entregas.roteiro",
    pagina: "Entregas",
    descricao: "Rotas do dia (paradas, status, entregador) e clientes planejados sem rota.",
    parametros: ["dia", "rotaId"],
    entrada: ({ query: q }) => semUndefined({ dia: dia(q), rotaId: texto(q, "rotaId") }),
  },
  {
    caminho: "/entregas/entregadores",
    procedimento: "comercial.entregas.listarEntregadores",
    pagina: "Entregas",
    descricao: "Usuários que podem receber rotas (id, nome, perfil).",
    parametros: [],
    entrada: () => undefined,
    pos: (dados) =>
      Array.isArray(dados)
        ? dados.map((u: { id: string; nome: string; perfil: string }) => ({ id: u.id, nome: u.nome, perfil: u.perfil }))
        : dados,
  },

  // ---------- Painel comercial ----------
  {
    caminho: "/painel/resumo",
    procedimento: "comercial.dashboard.resumo",
    pagina: "Painel comercial · Painel",
    descricao: "Faturamento, pedidos, ticket e indicadores do período.",
    parametros: ["inicio", "fim"],
    entrada: ({ query: q }) => periodoSp(q),
  },
  {
    caminho: "/painel/serie-faturamento",
    procedimento: "comercial.dashboard.serieFaturamento",
    pagina: "Painel comercial · Painel",
    descricao: "Série de faturamento por dia ou semana.",
    parametros: ["inicio", "fim", "bucket=day|week"],
    entrada: ({ query: q }) => semUndefined({ ...periodoSp(q), bucket: texto(q, "bucket") }),
  },
  {
    caminho: "/painel/projecao-pedidos",
    procedimento: "comercial.dashboard.projecaoPedidos",
    pagina: "Painel comercial · Painel",
    descricao: "Projeção de pedidos da semana.",
    parametros: ["dia"],
    entrada: ({ query: q }) => (texto(q, "dia") ? { dia: dia(q) } : {}),
  },
  {
    caminho: "/painel/carteira",
    procedimento: "comercial.clientes.listarCarteira",
    pagina: "Painel comercial · Carteira",
    descricao: "Carteira de clientes com classificação e métricas.",
    parametros: ["busca", "tipo", "statusRelacionamento", "limite"],
    entrada: ({ query: q }) =>
      semUndefined({
        busca: texto(q, "busca"),
        tipo: texto(q, "tipo"),
        statusRelacionamento: texto(q, "statusRelacionamento"),
        limite: inteiro(q, "limite"),
      }),
  },
  {
    caminho: "/painel/clientes",
    procedimento: "comercial.clientes.listar",
    pagina: "Painel comercial · Carteira",
    descricao: "Lista simples de clientes.",
    parametros: ["busca", "tipo", "statusRelacionamento", "limite"],
    entrada: ({ query: q }) =>
      semUndefined({
        busca: texto(q, "busca"),
        tipo: texto(q, "tipo"),
        statusRelacionamento: texto(q, "statusRelacionamento"),
        limite: inteiro(q, "limite"),
      }),
  },
  {
    caminho: "/painel/clientes/:id",
    procedimento: "comercial.clientes.obter360",
    pagina: "Painel comercial · Cliente 360",
    descricao: "Visão 360 do cliente (pedidos, métricas, insights).",
    parametros: [":id"],
    entrada: ({ params }) => ({ id: params.id }),
  },
  {
    caminho: "/painel/oportunidades",
    procedimento: "comercial.oportunidades.listar",
    pagina: "Painel comercial · Oportunidades",
    descricao: "Oportunidades comerciais.",
    parametros: ["status", "prioridade", "clienteStatus"],
    entrada: ({ query: q }) =>
      semUndefined({
        status: texto(q, "status"),
        prioridade: texto(q, "prioridade"),
        clienteStatus: texto(q, "clienteStatus"),
      }),
  },
  {
    caminho: "/painel/oportunidades/:id",
    procedimento: "comercial.oportunidades.detalheAnalitico",
    pagina: "Painel comercial · Oportunidades",
    descricao: "Detalhe analítico de uma oportunidade.",
    parametros: [":id"],
    entrada: ({ params }) => ({ oportunidadeId: params.id }),
  },
  {
    caminho: "/painel/mensagens",
    procedimento: "comercial.mensagens.fila",
    pagina: "Painel comercial · Mensagens",
    descricao: "Fila de mensagens (pendentes, rascunhos, histórico).",
    parametros: ["aba=pendentes|rascunhos|historico", "status"],
    entrada: ({ query: q }) => semUndefined({ aba: texto(q, "aba"), status: texto(q, "status") }),
  },
  {
    caminho: "/painel/kpis",
    procedimento: "comercial.kpis.resumoCalculado",
    pagina: "Painel comercial · KPIs",
    descricao: "KPIs calculados no período.",
    parametros: ["inicio", "fim"],
    entrada: ({ query: q }) => periodoSp(q),
  },
  {
    caminho: "/painel/kpis/snapshots",
    procedimento: "comercial.kpis.snapshots",
    pagina: "Painel comercial · KPIs",
    descricao: "Snapshots históricos de KPIs.",
    parametros: ["periodo=DIARIO|SEMANAL|MENSAL", "limite"],
    entrada: ({ query: q }) => semUndefined({ periodo: texto(q, "periodo"), limite: inteiro(q, "limite") }),
  },
  {
    caminho: "/painel/relatorios",
    procedimento: "comercial.relatorios.resumo",
    pagina: "Painel comercial · Relatórios",
    descricao: "Relatório comercial completo do período.",
    parametros: ["inicio", "fim", "clienteSituacao=TODOS|ATIVOS|INATIVOS"],
    entrada: ({ query: q }) => semUndefined({ ...periodoSp(q), clienteSituacao: texto(q, "clienteSituacao") }),
  },
  {
    caminho: "/painel/relatorios/mapa-vendas-por-classe",
    procedimento: "comercial.relatorios.mapaVendasPorClasse",
    pagina: "Painel comercial · Relatórios",
    descricao: "Mapa de vendas por classe de cliente.",
    parametros: [],
    entrada: () => undefined,
  },

  // ---------- Acompanhamento de avarias ----------
  {
    caminho: "/avarias/redes",
    procedimento: "comercial.varejo.listarRedes",
    pagina: "Acompanhamento de avarias",
    descricao: "Redes/grupos de clientes e suas unidades.",
    parametros: ["apenasSupermercado"],
    entrada: ({ query: q }) => semUndefined({ apenasSupermercado: booleano(q, "apenasSupermercado") }),
  },
  {
    caminho: "/avarias/clientes-supermercado",
    procedimento: "comercial.varejo.clientesSupermercado",
    pagina: "Acompanhamento de avarias",
    descricao: "Clientes do canal supermercado.",
    parametros: [],
    entrada: () => undefined,
  },
  {
    caminho: "/avarias/relatorio",
    procedimento: "comercial.varejo.relatorio",
    pagina: "Acompanhamento de avarias",
    descricao: "Relatório de avarias por rede/unidade no período.",
    parametros: ["inicio", "fim", "grupoId", "unidadeClienteId"],
    entrada: ({ query: q }) =>
      semUndefined({ ...periodoSp(q), grupoId: texto(q, "grupoId"), unidadeClienteId: texto(q, "unidadeClienteId") }),
  },
];

/** Decimal do Prisma (decimal.js) que perdeu o protótipo: { s: sinal, e: expoente, d: dígitos base 1e7 }. */
function decimalInterno(obj: Record<string, unknown>): number | null | undefined {
  const chaves = Object.keys(obj).filter((k) => k !== "constructor");
  if (chaves.length !== 3 || !("s" in obj) || !("e" in obj) || !("d" in obj)) return undefined;
  const { s, e, d } = obj as { s: unknown; e: unknown; d: unknown };
  if (typeof s !== "number" || typeof e !== "number") return undefined;
  if (d == null) return null;
  if (!Array.isArray(d) || d.length === 0 || !d.every((x) => typeof x === "number")) return undefined;
  const digitos = String(d[0]) + d.slice(1).map((x) => String(x).padStart(7, "0")).join("");
  const n = Number(`${s < 0 ? "-" : ""}${digitos[0]}.${digitos.slice(1) || "0"}e${e}`);
  return Number.isFinite(n) ? n : undefined;
}

const CHAVE_SENSIVEL = /senha|password|passwd|hash|token|secret|api_?key|credencial|credential/i;

/**
 * Converte o retorno para JSON simples e remove campos sensíveis (senha, hash, token, secret, chave).
 * Date → ISO, Decimal → número, BigInt → número/texto.
 */
export function serializarSeguro(valor: unknown, profundidade = 0): unknown {
  if (profundidade > 40) return null;
  if (valor == null) return valor;
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor.toISOString();
  if (typeof valor === "bigint") {
    const n = Number(valor);
    return Number.isSafeInteger(n) ? n : valor.toString();
  }
  if (typeof valor !== "object") return typeof valor === "function" ? undefined : valor;
  const obj = valor as Record<string, unknown> & { toNumber?: () => number; toFixed?: unknown };
  if (typeof obj.toNumber === "function" && typeof obj.toFixed === "function") return obj.toNumber();
  const decimal = decimalInterno(obj);
  if (decimal !== undefined) return decimal;
  if (Array.isArray(valor)) return valor.map((v) => serializarSeguro(v, profundidade + 1));
  if (valor instanceof Map) return serializarSeguro(Object.fromEntries(valor), profundidade + 1);
  if (valor instanceof Set) return serializarSeguro(Array.from(valor), profundidade + 1);
  const saida: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (CHAVE_SENSIVEL.test(k)) continue;
    const s = serializarSeguro(v, profundidade + 1);
    if (s !== undefined) saida[k] = s;
  }
  return saida;
}
