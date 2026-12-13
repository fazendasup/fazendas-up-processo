import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  FileUp,
  MessageSquareText,
  Package,
  PackageCheck,
  Plus,
  RefreshCcw,
  Save,
  Search,
  Settings2,
  ShoppingBasket,
  Sprout,
  Users,
} from "lucide-react";
import { Link, useLocation, useSearch } from "wouter";
import { fmtDataEntrega, isoDataEntrega } from "@/lib/dataEntrega";
import { trpc } from "@/lib/trpc";
import {
  isLiderColheitaPerfil,
  isPromoterPerfil,
  ocultarValoresComerciais,
} from "@/lib/accessPolicy";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConciliacaoContaAzulPanel } from "@/components/comercial/ConciliacaoContaAzulPanel";
import { PedidosSiteAprovacaoPanel } from "@/components/comercial/PedidosSiteAprovacaoPanel";
import { EstoqueSemanalPortalPanel } from "@/components/comercial/EstoqueSemanalPortalPanel";
import { ImportarPedidoPdfDialog } from "@/components/comercial/ImportarPedidoPdfDialog";
import { AcoesPedidoConciliacao } from "@/components/comercial/ConciliacaoResolucaoDialogs";
import {
  InadimplenciaClienteBadge,
  useInadimplenciaResumo,
} from "@/components/comercial/InadimplenciaClienteBadge";
import { useSyncContaAzul } from "@/hooks/useSyncContaAzul";
import { SearchMultiSelect, SearchSelect } from "@/components/ui/search-select";
import {
  labelProdutoComPeso,
  partesProdutoComPeso,
  pesoDoProduto,
  pesoDoProdutoComCatalogo,
} from "@shared/produtoPeso";
import {
  CATEGORIA_OPERACAO_OUTROS,
  CATEGORIAS_OPERACAO,
  categoriaOperacaoDoProduto,
  ordemCategoriaOperacao,
  type CategoriaOperacaoOuOutros,
} from "@shared/produtoCategoriaOperacao";
import type { DraftComandoPedidoTexto } from "@shared/comandoPedidoTexto";

type ProdutoRotulo = {
  nome?: string | null;
  modoCompra?: string | null;
};

/** Nome do produto com peso visível (do cadastro, modo KG ou catálogo). */
function rotuloProduto(
  nome: string | null | undefined,
  modoCompra?: string | null,
  catalogo?: ProdutoRotulo[] | null,
): string {
  return labelProdutoComPeso(
    nome?.trim() || "Produto sem nome",
    modoCompra,
    catalogo,
  );
}

function rotuloProdutoCadastro(
  p: ProdutoRotulo,
  catalogo?: ProdutoRotulo[] | null,
): string {
  return rotuloProduto(p.nome, p.modoCompra, catalogo);
}

/** Badge de peso — formato de pill como o preço, cor distinta (azul) para não confundir. */
function BadgePesoProduto({
  nome,
  modoCompra,
  catalogo,
  className = "",
}: {
  nome: string | null | undefined;
  modoCompra?: string | null;
  catalogo?: ProdutoRotulo[] | null;
  className?: string;
}) {
  const { peso } = partesProdutoComPeso(
    nome?.trim() || "",
    modoCompra,
    catalogo,
  );
  if (!peso) return null;
  return (
    <span
      className={`shrink-0 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-sky-800 ring-1 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:ring-sky-800 ${className}`}
      title="Peso da embalagem"
    >
      {peso}
    </span>
  );
}

function NomeProdutoComPeso({
  nome,
  modoCompra,
  catalogo,
  className = "",
  title,
  wrap = false,
}: {
  nome: string | null | undefined;
  modoCompra?: string | null;
  catalogo?: ProdutoRotulo[] | null;
  className?: string;
  title?: string;
  /** Mostra o nome completo (quebra linha) em vez de truncar. */
  wrap?: boolean;
}) {
  const partes = partesProdutoComPeso(
    nome?.trim() || "Produto sem nome",
    modoCompra,
    catalogo,
  );
  return (
    <span
      className={`inline-flex min-w-0 max-w-full gap-1.5 ${
        wrap ? "flex-wrap items-baseline" : "items-center"
      } ${className}`}
      title={title ?? partes.label}
    >
      <span
        className={`font-extrabold leading-snug ${
          wrap ? "whitespace-normal break-words" : "truncate"
        }`}
      >
        {partes.nome}
      </span>
      {partes.peso ? (
        <BadgePesoProduto nome={nome} modoCompra={modoCompra} catalogo={catalogo} />
      ) : null}
    </span>
  );
}

const DIAS = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
];
/** Labels curtos para toggles de dia de entrega (índice = getDay()). */
const DIAS_ENTREGA_OPCOES = [
  { value: 0, label: "Dom" },
  { value: 1, label: "Seg" },
  { value: 2, label: "Ter" },
  { value: 3, label: "Qua" },
  { value: 4, label: "Qui" },
  { value: 5, label: "Sex" },
  { value: 6, label: "Sáb" },
] as const;

function normalizarDiasEntrega(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .map(Number)
        .filter(d => Number.isInteger(d) && d >= 0 && d <= 6)
    ),
  ].sort((a, b) => a - b);
}

function rotuloDiasEntrega(dias: number[]): string {
  if (!dias.length) return "Dias não definidos";
  const freq = dias.length === 1 ? "1×/sem" : `${dias.length}×/sem`;
  return `${dias.map(d => DIAS_ENTREGA_OPCOES[d]?.label ?? DIAS[d]).join(" · ")} (${freq})`;
}
const STATUS = ["PENDENTE", "PRONTO", "ENTREGUE", "CANCELADO"] as const;
const STATUS_ATIVOS = ["PRONTO", "PENDENTE", "ENTREGUE"] as const;
const STATUS_BLOCOS: Record<
  (typeof STATUS_ATIVOS)[number],
  { titulo: string; descricao: string }
> = {
  PENDENTE: {
    titulo: "Pendentes",
    descricao: "Ainda precisam ser preparados ou revisados.",
  },
  PRONTO: { titulo: "Prontos", descricao: "Separados para entrega." },
  ENTREGUE: {
    titulo: "Entregues",
    descricao: "Já finalizados no dia operacional.",
  },
};
const TIPOS = [
  ["RECORRENTE_SEMANAL", "Recorrente Semanal"],
  ["RECORRENTE_QUINZENAL", "Recorrente Quinzenal"],
  ["PLANO", "Plano"],
  ["AVULSO", "Avulso"],
] as const;
const CATEGORIAS = [...CATEGORIAS_OPERACAO];

function isoLocal(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function hojeIso() {
  return isoLocal(new Date());
}

function diaOperacionalInicial() {
  const date = new Date();
  if (date.getDay() === 0) {
    date.setDate(date.getDate() + 1);
  }
  return isoLocal(date);
}

function fmtMoney(v: unknown) {
  const n = Number(v ?? 0);
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtQtd(v: unknown) {
  const n = Number(v ?? 0);
  return Number.isInteger(n)
    ? String(n)
    : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

function observacaoOperacional(obs: unknown) {
  const texto = String(obs ?? "").trim();
  if (!texto) return null;
  if (/^Criado a partir da venda Conta Azul\.?$/i.test(texto)) return null;
  return texto;
}

function observacoesPedidoUnicas(pedidos: { observacoes?: unknown }[]) {
  return Array.from(
    new Set(
      (pedidos ?? [])
        .map(p => observacaoOperacional(p.observacoes))
        .filter((t): t is string => Boolean(t))
    )
  );
}

function DestaqueObservacaoPedido({
  pedidos,
  className = "",
}: {
  pedidos: { observacoes?: unknown }[];
  className?: string;
}) {
  const textos = observacoesPedidoUnicas(pedidos);
  if (textos.length === 0) return null;
  return (
    <div
      className={`rounded-lg border border-indigo-200 bg-indigo-50/80 px-3 py-2.5 dark:border-indigo-900/60 dark:bg-indigo-950/25 ${className}`}
    >
      <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-800 dark:text-indigo-200">
        Observação do pedido
      </p>
      {textos.map((texto, idx) => (
        <p
          key={idx}
          className="mt-1 text-sm font-medium leading-snug text-indigo-950 dark:text-indigo-100"
        >
          {texto}
        </p>
      ))}
    </div>
  );
}

function fmtDate(v: string | Date) {
  return fmtDataEntrega(v);
}

function labelStatus(s: string) {
  return s.toLowerCase().replace("_", " ");
}

function statusAccentClass(status: string) {
  const classes: Record<string, string> = {
    PENDENTE: "border-l-amber-500",
    PRONTO: "border-l-blue-500",
    ENTREGUE: "border-l-emerald-500",
    CANCELADO: "border-l-rose-500",
  };
  return classes[status] ?? "border-l-slate-400";
}

function statusSelectClass(status: string) {
  const classes: Record<string, string> = {
    PENDENTE:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200",
    PRONTO:
      "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200",
    ENTREGUE:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200",
    CANCELADO:
      "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200",
  };
  return classes[status] ?? "border-border bg-background";
}

type ProdutoLinha = {
  produtoId: string;
  quantidade: string;
  observacoes: string;
};
type AvariaLinha = {
  produtoId: string;
  quantidade: string;
  observacoes: string;
};

type PedidosTab =
  | "operacional"
  | "agenda"
  | "estoqueSemana"
  | "conciliacao"
  | "regras"
  | "produtos"
  | "compras";

export function Pedidos({
  abaInicial = "operacional",
  somenteCompras = false,
  diaInicial,
}: {
  abaInicial?: PedidosTab;
  somenteCompras?: boolean;
  /** Quando embutido no Estoque vivo, alinha o dia com a URL. */
  diaInicial?: string;
} = {}) {
  const utils = trpc.useUtils();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const diaDaUrl = useMemo(() => {
    const raw = new URLSearchParams(search).get("dia");
    return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
  }, [search]);
  const [aba, setAba] = useState<PedidosTab>(somenteCompras ? "compras" : abaInicial);
  const [dia, setDia] = useState(
    () =>
      (diaInicial && /^\d{4}-\d{2}-\d{2}$/.test(diaInicial) ? diaInicial : null) ??
      diaDaUrl ??
      diaOperacionalInicial(),
  );
  useEffect(() => {
    if (diaInicial && /^\d{4}-\d{2}-\d{2}$/.test(diaInicial) && diaInicial !== dia) {
      setDia(diaInicial);
      return;
    }
    if (!diaInicial && diaDaUrl && diaDaUrl !== dia) {
      setDia(diaDaUrl);
    }
  }, [diaInicial, diaDaUrl]);
  const [escopoDashboard, setEscopoDashboard] = useState<"dia" | "semana">(
    "dia",
  );
  const [busca, setBusca] = useState("");
  const [agendaClienteFiltro, setAgendaClienteFiltro] = useState("");
  const [dashboardClienteFiltro, setDashboardClienteFiltro] = useState<string[]>(
    []
  );
  /** Filtro por canal (tipo do cliente): atualiza indicadores + lista juntos. */
  const [dashboardCanalFiltro, setDashboardCanalFiltro] = useState<
    "todos" | CanalPedidoCliente
  >("todos");
  const [avisoSemanaMinimizado, setAvisoSemanaMinimizado] = useState(() => {
    try {
      return localStorage.getItem("pedidos.avisoSemanaMinimizado") === "1";
    } catch {
      return false;
    }
  });
  const [clienteBusca, setClienteBusca] = useState("");
  const [clienteId, setClienteId] = useState("");
  const [pedidoEditId, setPedidoEditId] = useState<string | null>(null);
  const [pedidoAuditoriaId, setPedidoAuditoriaId] = useState<string | null>(
    null
  );
  const [datasPedidos, setDatasPedidos] = useState<Record<string, string>>({});
  const [tipoVenda, setTipoVenda] = useState("");
  const [obsPedido, setObsPedido] = useState("");
  const [freteCortesia, setFreteCortesia] = useState(false);
  const [linhas, setLinhas] = useState<ProdutoLinha[]>([
    { produtoId: "", quantidade: "1", observacoes: "" },
  ]);
  const [avarias, setAvarias] = useState<AvariaLinha[]>([]);
  const [clienteRegrasId, setClienteRegrasId] = useState("");
  const [produtoEdit, setProdutoEdit] = useState<any>(null);
  const [importarPdfAberto, setImportarPdfAberto] = useState(false);
  const [frasePedido, setFrasePedido] = useState("");
  const [draftFrase, setDraftFrase] = useState<DraftComandoPedidoTexto | null>(
    null,
  );
  const aplicarDraftFraseNoForm = (draft: DraftComandoPedidoTexto) => {
    if (draft.dataEntregaSugerida) setDia(draft.dataEntregaSugerida);
    if (draft.cliente.contaAzulCustomerId) {
      setClienteId(draft.cliente.contaAzulCustomerId);
      setClienteBusca(
        draft.cliente.nomeResolvido || draft.cliente.nomeTexto || "",
      );
    }
    if (draft.itens.length) {
      setLinhas(
        draft.itens.map(i => ({
          produtoId: i.produtoId ?? "",
          quantidade: String(i.quantidade).replace(".", ","),
          observacoes: "",
        })),
      );
    }
    setTipoVenda(prev => prev || "AVULSO");
    setObsPedido(prev =>
      prev.trim() ? prev : `Via texto: ${draft.fraseOriginal}`.slice(0, 500),
    );
  };
  const analisarTexto = trpc.comercial.pedidos.analisarPedidoTexto.useMutation({
    onSuccess: draft => {
      setDraftFrase(draft);
      aplicarDraftFraseNoForm(draft);
      const duvida =
        draft.cliente.status !== "ok" ||
        draft.itens.some(i => i.status !== "ok");
      if (duvida) {
        toast.message(
          "Interpretação parcial — escolha a opção mais próxima abaixo.",
        );
      } else if (draft.avisos.length) {
        toast.message(draft.avisos.join(" · "));
      } else {
        toast.success("Frase interpretada — confira e salve o pedido.");
      }
    },
    onError: err =>
      toast.error(err.message || "Não foi possível interpretar a frase."),
  });

  const diaDate = useMemo(() => new Date(`${dia}T12:00:00`), [dia]);
  const [clienteConciliacaoFoco, setClienteConciliacaoFoco] = useState<
    string | null
  >(null);
  const me = trpc.comercial.pedidos.me.useQuery();
  const canEditarComercial =
    me.data?.perfil === "ADMIN" ||
    me.data?.perfil === "GERENTE_COMERCIAL" ||
    me.data?.perfil === "COMERCIAL" ||
    me.data?.perfil === "OPERACOES";
  const podeSyncClientesCa =
    me.data?.perfil === "ADMIN" || me.data?.perfil === "GERENTE_COMERCIAL";
  const { iniciar: iniciarSyncClientesCa, busy: syncClientesCaBusy } =
    useSyncContaAzul({ escopo: "clientes" });
  const isPromoter = isPromoterPerfil(me.data?.perfil);
  const isLiderColheita = isLiderColheitaPerfil(me.data?.perfil);
  const perfilOperacionalRestrito = isPromoter || isLiderColheita;
  /** Operação (Adria / LIDER_COLHEITA) pode ver e editar estoque da semana. */
  const podeVerEstoqueSemana = !isPromoter;
  const canEditarEstoqueSemana = canEditarComercial || isLiderColheita;
  const podeVerValores = !ocultarValoresComerciais(me.data?.perfil);
  useEffect(() => {
    if (!perfilOperacionalRestrito) return;
    const bloqueada =
      aba === "conciliacao" ||
      aba === "regras" ||
      aba === "produtos" ||
      aba === "compras" ||
      (aba === "estoqueSemana" && !podeVerEstoqueSemana);
    if (bloqueada) setAba("operacional");
  }, [aba, perfilOperacionalRestrito, podeVerEstoqueSemana]);
  const clientes = trpc.comercial.pedidos.clientes.useQuery({
    busca: clienteBusca || undefined,
    limite: 80,
  });
  const clientesDoDia = trpc.comercial.pedidos.clientes.useQuery({
    dia: diaDate,
    limite: 100,
  });
  const produtos = trpc.comercial.pedidos.produtos.useQuery({
    incluirInativos: true,
    apenasOperacao: true,
  });
  const contextoCliente = trpc.comercial.pedidos.contextoCliente.useQuery(
    { contaAzulCustomerId: clienteId },
    { enabled: Boolean(clienteId) }
  );
  const avisoAvariasCliente =
    trpc.comercial.pedidos.avisoAvariasCliente.useQuery(
      { contaAzulCustomerId: clienteId, dia: diaDate, janelaDias: 14 },
      { enabled: Boolean(clienteId) }
    );
  const contextoRegras = trpc.comercial.pedidos.contextoCliente.useQuery(
    { contaAzulCustomerId: clienteRegrasId },
    { enabled: Boolean(clienteRegrasId) }
  );
  const agenda = trpc.comercial.pedidos.agenda.useQuery(
    {
      dia: diaDate,
      contaAzulCustomerId: agendaClienteFiltro || undefined,
      busca: busca || undefined,
    },
    { staleTime: 0 },
  );
  const auditoriaPedido = trpc.comercial.pedidos.auditoriaPedido.useQuery(
    { pedidoId: pedidoAuditoriaId! },
    { enabled: Boolean(pedidoAuditoriaId) }
  );
  const dashboard = trpc.comercial.pedidos.dashboard.useQuery(
    { dia: diaDate, escopo: escopoDashboard },
    { staleTime: 0 },
  );
  const compras = trpc.comercial.pedidos.compras.useQuery(
    { dia: diaDate, incluirOcultos: false },
    { enabled: !isPromoter, staleTime: 0 },
  );
  const statusSemana = trpc.comercial.pedidos.statusSemana.useQuery({
    dia: diaDate,
  });

  async function invalidarVisaoOperacionalDia() {
    await Promise.all([
      utils.comercial.pedidos.agenda.invalidate(undefined, { refetchType: "all" }),
      utils.comercial.pedidos.dashboard.invalidate(undefined, { refetchType: "all" }),
      utils.comercial.pedidos.compras.invalidate(undefined, { refetchType: "all" }),
      utils.comercial.pedidos.statusSemana.invalidate(undefined, {
        refetchType: "all",
      }),
      utils.comercial.pedidos.pedidosSiteAprovacao.invalidate(),
      utils.comercial.pedidos.estoqueSemanal.invalidate(),
      utils.comercial.pedidos.avisoAvariasCliente.invalidate(),
      utils.comercial.pedidos.relatorioHistorico.invalidate(),
      utils.comercial.entregas.roteiro.invalidate(),
    ]);
  }
  const bloqueioSemana = statusSemana.data?.bloqueio ?? null;
  /** Conciliação sempre foca na semana a fechar (bloqueio) ou na semana passada — não na semana corrente. */
  const conciliacaoIntervalo = useMemo(() => {
    if (bloqueioSemana?.inicio && bloqueioSemana?.fim) {
      return {
        inicio: new Date(bloqueioSemana.inicio),
        fim: new Date(bloqueioSemana.fim),
      };
    }
    const ref = new Date();
    ref.setHours(12, 0, 0, 0);
    const diaSemana = ref.getDay();
    const diff = (diaSemana + 6) % 7;
    const inicioSemanaAtual = new Date(ref);
    inicioSemanaAtual.setDate(inicioSemanaAtual.getDate() - diff);
    inicioSemanaAtual.setHours(0, 0, 0, 0);
    const inicio = new Date(inicioSemanaAtual);
    inicio.setDate(inicio.getDate() - 7);
    const fim = new Date(inicio);
    fim.setDate(fim.getDate() + 6);
    fim.setHours(23, 59, 59, 999);
    return { inicio, fim };
  }, [bloqueioSemana]);

  const salvarPedido = trpc.comercial.pedidos.salvarPedido.useMutation({
    onSuccess: async () => {
      toast.success("Pedido salvo.");
      setPedidoEditId(null);
      setTipoVenda("");
      setObsPedido("");
      setFreteCortesia(false);
      setLinhas([{ produtoId: "", quantidade: "1", observacoes: "" }]);
      setAvarias([]);
      await invalidarVisaoOperacionalDia();
    },
    onError: err =>
      toast.error(err.message || "Não foi possível salvar o pedido."),
  });
  const mudarStatus =
    trpc.comercial.pedidos.atualizarStatusClienteDia.useMutation({
      onSuccess: () => {
        void invalidarVisaoOperacionalDia();
      },
      onError: err => toast.error(err.message),
    });
  function abrirDiaEntregaSite(dataEntregaIso: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataEntregaIso)) return;
    setDia(dataEntregaIso);
    setEscopoDashboard("dia");
    setAba("operacional");
    setDashboardClienteFiltro([]);
    setAgendaClienteFiltro("");
    setBusca("");
    setLocation(`/comercial/pedidos?dia=${dataEntregaIso}`);
  }

  const mudarPrioridade =
    trpc.comercial.pedidos.atualizarPrioridadeClienteDia.useMutation({
      onSuccess: () => {
        void invalidarVisaoOperacionalDia();
      },
      onError: err => toast.error(err.message),
    });
  const marcarItemPronto =
    trpc.comercial.pedidos.atualizarItemPronto.useMutation({
      onSuccess: result => {
        if (result.statusMudou) {
          toast.success(
            result.status === "PRONTO"
              ? "Todos os itens prontos — pedido marcado como pronto."
              : "Pedido voltou para pendente."
          );
        }
        void invalidarVisaoOperacionalDia();
      },
      onError: err => toast.error(err.message),
    });
  const definirQuantidadePronta =
    trpc.comercial.pedidos.definirQuantidadeProntaVariedade.useMutation({
      onSuccess: result => {
        toast.success(
          result.statusMudou && result.pedidosProntos > 0
            ? "Quantidade lançada. Pedidos completos foram marcados como prontos."
            : "Quantidade pronta atualizada.",
        );
        void invalidarVisaoOperacionalDia();
      },
      onError: err => toast.error(err.message),
    });
  const reativarPedidos =
    trpc.comercial.pedidos.reativarPedidosCancelados.useMutation({
      onSuccess: result => {
        toast.success(
          result.count > 1
            ? `${result.count} pedidos reativados como pendentes.`
            : "Pedido reativado como pendente."
        );
        void invalidarVisaoOperacionalDia();
      },
      onError: err => toast.error(err.message),
    });
  const copiarSemanaAnterior =
    trpc.comercial.pedidos.copiarSemanaAnterior.useMutation({
      onSuccess: async result => {
        const descParts: string[] = [];
        if (result.ignorados) descParts.push(`${result.ignorados} ignorado(s) (já existem)`);
        if (result.semPadrao) descParts.push(`${result.semPadrao} sem padrão definido (defina na aba Regras)`);
        const description = descParts.length ? descParts.join(". ") : undefined;
        if (result.criados === 0) {
          toast.message(result.mensagem ?? "Nenhum pedido novo foi copiado.", { description });
        } else {
          toast.success(
            `${result.criados} pedido(s) criado(s) a partir do padrão da regra comercial.`,
            { description: result.mensagem || description },
          );
        }
        await invalidarVisaoOperacionalDia();
        void utils.comercial.pedidos.clientes.invalidate();
      },
      onError: err => {
        const msg = err.message || "";
        if (/abort/i.test(msg)) {
          toast.error(
            "A cópia demorou demais e a conexão caiu. Atualize a página e tente de novo — pedidos já copiados permanecem.",
          );
          return;
        }
        toast.error(msg || "Não foi possível trazer a semana anterior.");
      },
    });
  const fecharSemana = trpc.comercial.pedidos.fecharSemana.useMutation({
    onSuccess: async () => {
      toast.success(
        "Semana fechada. Histórico validado e próxima semana liberada."
      );
      await invalidarVisaoOperacionalDia();
    },
    onError: err =>
      toast.error(err.message || "Não foi possível fechar a semana."),
  });
  const cancelarPedido = trpc.comercial.pedidos.cancelarPedido.useMutation({
    onSuccess: async result => {
      toast.success(
        result.alreadyCancelled
          ? "Pedido já estava cancelado."
          : "Pedido cancelado e mantido no histórico."
      );
      await invalidarVisaoOperacionalDia();
    },
    onError: err =>
      toast.error(err.message || "Não foi possível cancelar o pedido."),
  });
  const alterarDataPedido =
    trpc.comercial.pedidos.alterarDataPedido.useMutation({
      onSuccess: async result => {
        // Mantém a data da página; só o pedido muda de dia.
        toast.success(
          result.unchanged
            ? "Pedido já estava nesta data."
            : result.pedidosMovidos && result.pedidosMovidos > 1
              ? `${result.pedidosMovidos} pedidos do cliente foram movidos para a nova data.`
              : "Data do pedido alterada."
        );
        await invalidarVisaoOperacionalDia();
        void utils.comercial.pedidos.clientes.invalidate();
      },
      onError: err =>
        toast.error(
          err.message || "Não foi possível alterar a data do pedido."
        ),
    });
  const copiarPedidoParaDia =
    trpc.comercial.pedidos.copiarPedidoParaDia.useMutation({
      onSuccess: async result => {
        // Mantém a data da página; a cópia vai para o destino sem navegar.
        toast.success(
          `Pedido de ${result.clienteNome} copiado para ${fmtDate(result.dataEntrega)}. O original permanece no dia de origem.`
        );
        await invalidarVisaoOperacionalDia();
        void utils.comercial.pedidos.clientes.invalidate();
      },
      onError: err =>
        toast.error(err.message || "Não foi possível copiar o pedido."),
    });
  const salvarProduto = trpc.comercial.pedidos.salvarProduto.useMutation({
    onSuccess: () => {
      toast.success("Produto salvo.");
      setProdutoEdit(null);
      void utils.comercial.pedidos.produtos.invalidate();
    },
    onError: err => toast.error(err.message),
  });
  const excluirProduto = trpc.comercial.pedidos.excluirProduto.useMutation({
    onSuccess: () => {
      toast.success("Produto desativado. Pode reativar na lista do Conta Azul.");
      void utils.comercial.pedidos.produtos.invalidate();
      void utils.comercial.pedidos.catalogoContaAzul.invalidate();
    },
    onError: err => toast.error(err.message),
  });
  const salvarRegra = trpc.comercial.pedidos.salvarRegraCliente.useMutation({
    onSuccess: () => {
      toast.success("Regras comerciais salvas.");
      void utils.comercial.pedidos.contextoCliente.invalidate();
    },
    onError: err => toast.error(err.message),
  });
  const atualizarCompra =
    trpc.comercial.pedidos.atualizarCompraProduto.useMutation({
      onSuccess: () => {
        void utils.comercial.pedidos.compras.invalidate();
        void utils.comercial.pedidos.produtos.invalidate();
      },
      onError: err => toast.error(err.message),
    });
  const salvarMixFolha =
    trpc.comercial.pedidos.salvarConfigMixFolhaLeve.useMutation({
      onSuccess: () => {
        void utils.comercial.pedidos.compras.invalidate();
        toast.success("Mix folha leve salvo.");
      },
      onError: err => toast.error(err.message),
    });
  const clienteSelecionado = contextoCliente.data?.cliente;
  const regra = contextoCliente.data?.regra;
  const precosEspeciais = new Map(
    (regra?.precosEspeciais ?? []).map((p: any) => [p.produtoId, p.preco])
  );
  useEffect(() => {
    if (!pedidoEditId && regra?.tipoVendaPadrao) {
      setTipoVenda(regra.tipoVendaPadrao);
    }
  }, [pedidoEditId, regra?.tipoVendaPadrao]);
  const gruposDashboardAll = (dashboard.data ?? []) as any[];
  const clientesDashboardFiltro = useMemo(() => {
    const map = new Map<
      string,
      { value: string; label: string; description?: string }
    >();
    for (const grupo of gruposDashboardAll) {
      // Só clientes com pedido ativo no período (não cancelados).
      if (grupo.status === "CANCELADO") continue;
      const id = String(grupo.contaAzulCustomerId ?? "");
      if (!id || map.has(id)) continue;
      map.set(id, {
        value: id,
        label: grupo.cliente?.nome ?? id,
        description: grupo.cliente?.cnpjCpf || undefined,
      });
    }
    return Array.from(map.values()).sort((a, b) =>
      a.label.localeCompare(b.label, "pt-BR")
    );
  }, [gruposDashboardAll]);

  // Remove do filtro clientes que saíram do dia/semana atual.
  useEffect(() => {
    if (dashboardClienteFiltro.length === 0) return;
    const validos = new Set(clientesDashboardFiltro.map(c => c.value));
    const next = dashboardClienteFiltro.filter(id => validos.has(id));
    if (next.length !== dashboardClienteFiltro.length) {
      setDashboardClienteFiltro(next);
    }
  }, [clientesDashboardFiltro, dashboardClienteFiltro]);

  const gruposDashboard = useMemo(() => {
    let grupos = gruposDashboardAll;
    if (dashboardClienteFiltro.length > 0) {
      const selected = new Set(dashboardClienteFiltro);
      grupos = grupos.filter((g: any) => selected.has(g.contaAzulCustomerId));
    }
    if (dashboardCanalFiltro !== "todos") {
      grupos = grupos.filter(
        (g: any) =>
          canalPedidoDoTipoCliente(g.cliente?.tipo) === dashboardCanalFiltro,
      );
    }
    return grupos;
  }, [gruposDashboardAll, dashboardClienteFiltro, dashboardCanalFiltro]);

  const dashboardKpis = useMemo(() => {
    const grupos = gruposDashboard;
    const status = STATUS.reduce<Record<string, number>>(
      (acc, s) => ({ ...acc, [s]: 0 }),
      {}
    );
    const produtosMap = new Map<
      string,
      {
        nome: string;
        categoria: string;
        quantidade: number;
        pendente: number;
        pronto: number;
        entregue: number;
        linhas: number;
        supermercado: number;
        restaurante: number;
        outrosCanal: number;
        clientes: Map<
          string,
          { nome: string; quantidade: number; canal: CanalPedidoCliente }
        >;
        linhasAbertas: Array<{ id: string; quantidade: number }>;
      }
    >();
    const categoriasMap = new Map<
      string,
      {
        quantidade: number;
        pendente: number;
        pronto: number;
        entregue: number;
        supermercado: number;
        restaurante: number;
        outrosCanal: number;
      }
    >();
    let pedidos = 0;
    let unidades = 0;
    let unidadesPendente = 0;
    let unidadesPronto = 0;
    let unidadesEntregue = 0;
    const canalTotais: Record<CanalPedidoCliente, number> = {
      supermercado: 0,
      restaurante: 0,
      outros: 0,
    };
    const canalFalta: Record<CanalPedidoCliente, number> = {
      supermercado: 0,
      restaurante: 0,
      outros: 0,
    };
    let clientesSemTipo = 0;
    let linhas = 0;
    let observacoes = 0;
    let clientesSemRegras = 0;
    let clientesComTaxa = 0;
    const pedidosComObs = new Set<string>();
    const clientesTipoVistos = new Set<string>();

    for (const grupo of grupos as any[]) {
      const cancelado = grupo.status === "CANCELADO";
      status[grupo.status] = (status[grupo.status] ?? 0) + 1;
      if (cancelado) continue;

      const canal = canalPedidoDoTipoCliente(grupo.cliente?.tipo);
      const clienteId = String(grupo.contaAzulCustomerId ?? "");
      if (clienteId && !clientesTipoVistos.has(clienteId)) {
        clientesTipoVistos.add(clienteId);
        if (!grupo.cliente?.tipo) clientesSemTipo += 1;
      }

      pedidos += grupo.pedidos?.length ?? 0;
      if (!grupo.regras) clientesSemRegras++;
      if (grupo.regras?.cobraTaxaEntrega) clientesComTaxa++;
      for (const pedido of grupo.pedidos ?? []) {
        if (observacaoOperacional(pedido.observacoes)) {
          pedidosComObs.add(pedido.id);
        }
      }

      for (const item of grupo.itens ?? []) {
        const quantidade = Number(item.quantidade ?? 0) || 0;
        const nome = item.produtoNome || "Produto sem nome";
        const categoria = item.categoria || "Sem categoria";
        const prontaLinha = quantidadeProntaDaLinha(
          item,
          grupo.status,
          quantidade,
        );
        const faltaLinha =
          grupo.status === "ENTREGUE"
            ? 0
            : Math.max(0, quantidade - prontaLinha);
        const atual = produtosMap.get(nome) ?? {
          nome,
          categoria,
          quantidade: 0,
          pendente: 0,
          pronto: 0,
          entregue: 0,
          linhas: 0,
          supermercado: 0,
          restaurante: 0,
          outrosCanal: 0,
          clientes: new Map<
            string,
            { nome: string; quantidade: number; canal: CanalPedidoCliente }
          >(),
          linhasAbertas: [] as Array<{ id: string; quantidade: number }>,
        };
        atual.quantidade += quantidade;
        if (canal === "supermercado") atual.supermercado += quantidade;
        else if (canal === "restaurante") atual.restaurante += quantidade;
        else atual.outrosCanal += quantidade;
        if (grupo.status === "ENTREGUE") atual.entregue += quantidade;
        else {
          atual.pronto += prontaLinha;
          atual.pendente += faltaLinha;
          if (item.id) {
            atual.linhasAbertas.push({ id: String(item.id), quantidade });
          }
        }
        atual.linhas += 1;
        const destino = atual.clientes.get(clienteId) ?? {
          nome: grupo.cliente?.nome ?? clienteId,
          quantidade: 0,
          canal,
        };
        destino.quantidade += quantidade;
        atual.clientes.set(clienteId, destino);
        produtosMap.set(nome, atual);
        const cat = categoriasMap.get(categoria) ?? {
          quantidade: 0,
          pendente: 0,
          pronto: 0,
          entregue: 0,
          supermercado: 0,
          restaurante: 0,
          outrosCanal: 0,
        };
        cat.quantidade += quantidade;
        if (canal === "supermercado") cat.supermercado += quantidade;
        else if (canal === "restaurante") cat.restaurante += quantidade;
        else cat.outrosCanal += quantidade;
        if (grupo.status === "ENTREGUE") cat.entregue += quantidade;
        else {
          cat.pronto += prontaLinha;
          cat.pendente += faltaLinha;
        }
        categoriasMap.set(categoria, cat);
        unidades += quantidade;
        canalTotais[canal] += quantidade;
        canalFalta[canal] += faltaLinha;
        if (grupo.status === "ENTREGUE") unidadesEntregue += quantidade;
        else {
          unidadesPronto += prontaLinha;
          unidadesPendente += faltaLinha;
        }
        linhas += 1;
      }
    }
    observacoes = pedidosComObs.size;

    const produtos = Array.from(produtosMap.values())
      .map(p => ({
        ...p,
        clientes: p.clientes.size,
        linhasAbertas: p.linhasAbertas,
        destinos: Array.from(p.clientes.entries())
          .map(([id, c]) => ({
            id,
            nome: c.nome,
            quantidade: c.quantidade,
            canal: c.canal,
          }))
          .sort(
            (a, b) =>
              b.quantidade - a.quantidade ||
              a.nome.localeCompare(b.nome, "pt-BR")
          ),
        falta: Math.max(0, p.quantidade - p.pronto - p.entregue),
      }))
      .sort(
        (a, b) =>
          b.falta - a.falta ||
          b.quantidade - a.quantidade ||
          a.nome.localeCompare(b.nome, "pt-BR")
      );
    const categorias = Array.from(categoriasMap.entries())
      .map(([nome, c]) => ({
        nome,
        ...c,
        falta: Math.max(0, c.quantidade - c.pronto - c.entregue),
      }))
      .sort(
        (a, b) =>
          b.falta - a.falta ||
          b.quantidade - a.quantidade ||
          a.nome.localeCompare(b.nome, "pt-BR")
      );

    return {
      pedidos,
      unidades,
      unidadesPendente,
      unidadesPronto,
      unidadesEntregue,
      unidadesFalta: Math.max(0, unidades - unidadesPronto - unidadesEntregue),
      canalTotais,
      canalFalta,
      clientesSemTipo,
      clientes: (grupos as any[]).filter(grupo => grupo.status !== "CANCELADO")
        .length,
      cancelados: (grupos as any[])
        .filter(grupo => grupo.status === "CANCELADO")
        .reduce((sum, grupo) => sum + (grupo.pedidos?.length ?? 0), 0),
      produtosDistintos: produtos.length,
      linhas,
      observacoes,
      clientesSemRegras,
      clientesComTaxa,
      status,
      produtos,
      categorias,
      filtradoPorCliente: dashboardClienteFiltro.length > 0,
      filtradoPorCanal: dashboardCanalFiltro !== "todos",
      canalFiltro: dashboardCanalFiltro,
    };
  }, [gruposDashboard, dashboardClienteFiltro, dashboardCanalFiltro]);
  const gruposAtivosDashboard = gruposDashboard.filter(
    grupo => grupo.status !== "CANCELADO"
  );
  const gruposCanceladosDashboard = gruposDashboard.filter(
    grupo => grupo.status === "CANCELADO"
  );
  const pedidosAgenda = (agenda.data ?? []) as any[];
  const pedidosAtivosAgenda = pedidosAgenda.filter(
    pedido => pedido.status !== "CANCELADO"
  );
  const pedidosCanceladosAgenda = pedidosAgenda.filter(
    pedido => pedido.status === "CANCELADO"
  );

  const idsClientesDashboard = useMemo(() => {
    const ids = new Set<string>();
    for (const g of gruposDashboardAll) {
      const id = String(g.contaAzulCustomerId ?? "").trim();
      if (id) ids.add(id);
    }
    for (const p of pedidosAgenda) {
      const id = String(p.contaAzulCustomerId ?? "").trim();
      if (id) ids.add(id);
    }
    return Array.from(ids);
  }, [gruposDashboardAll, pedidosAgenda]);

  const { mapa: mapaInadimplencia } = useInadimplenciaResumo(idsClientesDashboard);

  const gruposAtivosPorStatus = STATUS_ATIVOS.map(status => ({
    status,
    ...STATUS_BLOCOS[status],
    grupos: gruposAtivosDashboard.filter(grupo => grupo.status === status),
  }));
  const pedidosAtivosPorStatus = STATUS_ATIVOS.map(status => ({
    status,
    ...STATUS_BLOCOS[status],
    pedidos: pedidosAtivosAgenda.filter(pedido => pedido.status === status),
  }));

  const semanaRotulo = useMemo(() => {
    const inicio = new Date(diaDate);
    inicio.setHours(0, 0, 0, 0);
    const diff = (inicio.getDay() + 6) % 7;
    inicio.setDate(inicio.getDate() - diff);
    const fim = new Date(inicio);
    fim.setDate(fim.getDate() + 6);
    const fmt = (d: Date) =>
      `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
    return `${fmt(inicio)}–${fmt(fim)}`;
  }, [diaDate]);

  const pendentesSemanaPorDia = useMemo(() => {
    if (escopoDashboard !== "semana") return [];
    const inicio = new Date(diaDate);
    inicio.setHours(0, 0, 0, 0);
    const diff = (inicio.getDay() + 6) % 7;
    inicio.setDate(inicio.getDate() - diff);
    const dias: Array<{
      iso: string;
      label: string;
      grupos: any[];
      pedidos: number;
    }> = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(inicio);
      d.setDate(inicio.getDate() + i);
      const iso = isoLocal(d);
      const grupos = gruposDashboard.filter(
        (g: any) =>
          (g.dataEntregaIso ?? isoDataEntrega(g.dataEntrega ?? dia)) === iso,
      );
      dias.push({
        iso,
        label: `${DIAS[d.getDay()]} · ${fmtDate(`${iso}T12:00:00`)}`,
        grupos,
        pedidos: grupos.reduce(
          (sum: number, g: any) => sum + (g.pedidos?.length ?? 0),
          0,
        ),
      });
    }
    return dias;
  }, [escopoDashboard, diaDate, gruposDashboard, dia]);

  function diaDoGrupoDashboard(grupo: any): Date {
    if (grupo?.dataEntregaIso) {
      return new Date(`${grupo.dataEntregaIso}T12:00:00`);
    }
    if (grupo?.dataEntrega) return new Date(grupo.dataEntrega);
    return diaDate;
  }

  function renderGrupoDashboardCard(grupo: any) {
    const diaGrupo = diaDoGrupoDashboard(grupo);
    const itens = [...((grupo.itens ?? []) as any[])].sort((a, b) => {
      const ca = ordemCategoriaOperacao(
        categoriaOperacaoDoProduto(a.produtoNome, a.categoria),
      );
      const cb = ordemCategoriaOperacao(
        categoriaOperacaoDoProduto(b.produtoNome, b.categoria),
      );
      if (ca !== cb) return ca - cb;
      return String(a.produtoNome ?? "").localeCompare(
        String(b.produtoNome ?? ""),
        "pt-BR",
      );
    });
    const itensProntos = itens.filter(
      (i: any) =>
        Boolean(i.pronto) ||
        grupo.status === "PRONTO" ||
        grupo.status === "ENTREGUE",
    ).length;
    const podeMarcarLinha =
      canEditarComercial &&
      grupo.status !== "CANCELADO" &&
      grupo.status !== "ENTREGUE";
    return (
      <Card
        key={`${grupo.contaAzulCustomerId}-${grupo.status}-${grupo.dataEntregaIso ?? ""}`}
        className={`border-l-4 ${statusAccentClass(grupo.status)}`}
      >
        <CardContent className="space-y-1.5 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {canEditarComercial &&
              grupo.status !== "CANCELADO" &&
              (grupo.pedidos?.length ?? 0) > 0 ? (
                <button
                  type="button"
                  className="truncate text-left text-sm font-bold leading-tight text-primary underline-offset-2 hover:underline"
                  title="Abrir edição do pedido"
                  onClick={() => abrirEdicaoPedido((grupo.pedidos as any[])[0])}
                >
                  {grupo.cliente?.nome ?? grupo.contaAzulCustomerId}
                </button>
              ) : (
                <p className="truncate text-sm font-bold leading-tight">
                  {grupo.cliente?.nome ?? grupo.contaAzulCustomerId}
                </p>
              )}
              <InadimplenciaClienteBadge
                contaAzulCustomerId={String(grupo.contaAzulCustomerId)}
                clienteNome={grupo.cliente?.nome}
                telefoneWhatsapp={grupo.cliente?.telefoneWhatsapp}
                resumo={mapaInadimplencia.get(
                  String(grupo.contaAzulCustomerId),
                )}
              />
              {grupo.origemSite ? (
                <span className="rounded border border-sky-300 bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100">
                  Site
                </span>
              ) : null}
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {itens.length > 0
                  ? `${itensProntos}/${itens.length}`
                  : "—"}
                {escopoDashboard === "semana" && grupo.dataEntregaIso
                  ? ` · ${fmtDate(`${grupo.dataEntregaIso}T12:00:00`)}`
                  : ""}
              </span>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1">
              <Input
                type="number"
                min={1}
                step={1}
                className="h-7 w-12 px-1 text-center text-[11px] tabular-nums"
                placeholder="#"
                title="Ordem de produção (1 = primeiro)"
                disabled={!canEditarComercial || mudarPrioridade.isPending}
                defaultValue={
                  grupo.prioridadeEntrega != null
                    ? String(grupo.prioridadeEntrega)
                    : ""
                }
                key={`prio-${grupo.contaAzulCustomerId}-${grupo.dataEntregaIso ?? dia}-${grupo.prioridadeEntrega ?? "x"}`}
                onBlur={e => {
                  const raw = e.target.value.trim();
                  const next =
                    raw === ""
                      ? null
                      : Math.max(1, Math.floor(Number(raw)) || 1);
                  const atual =
                    grupo.prioridadeEntrega != null
                      ? Number(grupo.prioridadeEntrega)
                      : null;
                  if (next === atual) return;
                  mudarPrioridade.mutate({
                    contaAzulCustomerId: grupo.contaAzulCustomerId,
                    dia: diaGrupo,
                    prioridadeEntrega: next,
                  });
                }}
              />
              <select
                className={`h-7 rounded-md border px-1.5 text-[11px] font-semibold ${statusSelectClass(grupo.status)}`}
                value={grupo.status}
                onChange={e =>
                  mudarStatus.mutate({
                    contaAzulCustomerId: grupo.contaAzulCustomerId,
                    dia: diaGrupo,
                    statusAtual: grupo.status as any,
                    status: e.target.value as any,
                  })
                }
              >
                {STATUS.map(s => (
                  <option key={s} value={s}>
                    {labelStatus(s)}
                  </option>
                ))}
              </select>
              {escopoDashboard === "semana" && grupo.dataEntregaIso ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => {
                    setDia(grupo.dataEntregaIso);
                    setEscopoDashboard("dia");
                  }}
                >
                  Dia
                </Button>
              ) : null}
            </div>
          </div>
          <RegrasResumo compact regra={grupo.regras} />
          <AlertaAcumuloFaturamento avisos={grupo.avisosAcumulo ?? []} />
          <AlertaAvariasPedidoCopiado alertas={grupo.alertasAvariasPendentes} />
          <DestaqueObservacaoPedido
            pedidos={grupo.pedidos ?? []}
            className="px-2 py-1.5 [&_p:first-child]:text-[10px] [&_p:not(:first-child)]:mt-0.5 [&_p:not(:first-child)]:text-xs"
          />
          <ul className="divide-y divide-border/60 overflow-hidden rounded-md border bg-card/40">
            {itens.map((item: any) => {
              const obsItem = observacaoOperacional(item.observacoes);
              const linhaPronta =
                Boolean(item.pronto) ||
                grupo.status === "PRONTO" ||
                grupo.status === "ENTREGUE";
              const parcial =
                !linhaPronta && Number(item.quantidadePronta ?? 0) > 0;
              return (
                <li
                  key={item.id}
                  className={`grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-start gap-1.5 px-2 py-1.5 text-xs ${
                    linhaPronta
                      ? "bg-emerald-50/70 dark:bg-emerald-950/20"
                      : "bg-transparent"
                  }`}
                >
                  <span
                    className={`pt-0.5 text-center text-sm font-extrabold tabular-nums leading-none ${
                      linhaPronta
                        ? "text-emerald-800 dark:text-emerald-200"
                        : "text-foreground"
                    }`}
                    title="Quantidade"
                  >
                    {fmtQtd(item.quantidade)}
                  </span>
                  <div className="min-w-0">
                    <div
                      className={
                        linhaPronta ? "line-through opacity-60" : undefined
                      }
                    >
                      <NomeProdutoComPeso
                        wrap
                        nome={item.produtoNome}
                        className="text-[12px] [&_span:first-child]:font-semibold"
                      />
                    </div>
                    {(parcial || obsItem || (podeVerValores && item.precoUnit != null)) ? (
                      <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                        {parcial
                          ? `parcial ${fmtQtd(item.quantidadePronta)}`
                          : null}
                        {parcial &&
                        (obsItem || (podeVerValores && item.precoUnit != null))
                          ? " · "
                          : null}
                        {podeVerValores && item.precoUnit != null
                          ? `${fmtMoney(item.precoUnit)}${item.precoEspecial ? " esp." : ""}`
                          : null}
                        {podeVerValores &&
                        item.precoUnit != null &&
                        obsItem
                          ? " · "
                          : null}
                        {obsItem ? obsItem : null}
                      </p>
                    ) : null}
                  </div>
                  {podeMarcarLinha ? (
                    <Button
                      type="button"
                      size="sm"
                      variant={linhaPronta ? "secondary" : "outline"}
                      className={`h-7 shrink-0 gap-0.5 px-2 text-[11px] ${
                        linhaPronta
                          ? "border-emerald-300 text-emerald-800 dark:border-emerald-700 dark:text-emerald-200"
                          : ""
                      }`}
                      disabled={marcarItemPronto.isPending}
                      title={linhaPronta ? "Desfazer pronto" : "Marcar pronto"}
                      onClick={() =>
                        marcarItemPronto.mutate({
                          itemId: item.id,
                          pronto: !linhaPronta,
                        })
                      }
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {linhaPronta ? null : "Pronto"}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {canEditarComercial &&
          grupo.status !== "CANCELADO" &&
          (grupo.pedidos?.length ?? 0) > 0 ? (
            <div className="flex flex-wrap items-center gap-1">
              {(grupo.pedidos as any[]).map(pedido => (
                <AcoesPedidoConciliacao
                  key={pedido.id}
                  pedido={pedido}
                  somenteEnvio
                  onEditar={() => abrirEdicaoPedido(pedido)}
                  onEnviadoContaAzul={() => {
                    void invalidarVisaoOperacionalDia();
                  }}
                />
              ))}
            </div>
          ) : null}
          {grupo.avarias?.length ? (
            <div className="rounded-md border border-amber-200/80 bg-amber-50/40 px-2 py-1 dark:border-amber-900/50 dark:bg-amber-950/15">
              <p className="text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-200">
                Avarias
              </p>
              <div className="mt-0.5 flex flex-wrap gap-1">
                {grupo.avarias.map((a: any) => (
                  <span
                    key={a.id}
                    className="rounded bg-background/80 px-1.5 py-0.5 text-[11px]"
                    title={
                      [
                        a.observacoes,
                        a.criadoPor?.nome || a.criadoPor?.email
                          ? `por ${a.criadoPor?.nome ?? a.criadoPor?.email}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || undefined
                    }
                  >
                    {Number(a.quantidade)}× {rotuloProduto(a.produtoNome)}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  function toggleAvisoSemanaMinimizado() {
    setAvisoSemanaMinimizado(prev => {
      const next = !prev;
      try {
        localStorage.setItem(
          "pedidos.avisoSemanaMinimizado",
          next ? "1" : "0"
        );
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  function salvarPedidoAtual() {
    if (!clienteId) return toast.error("Selecione um cliente Conta Azul.");
    if (!tipoVenda) return toast.error("Tipo de venda é obrigatório.");
    const itens = linhas
      .map(l => ({ ...l, quantidadeNum: Number(l.quantidade) }))
      .filter(
        l =>
          l.produtoId && Number.isFinite(l.quantidadeNum) && l.quantidadeNum > 0
      );
    const avariasValidas = avarias
      .map(l => ({ ...l, quantidadeNum: Number(l.quantidade) }))
      .filter(
        l =>
          l.produtoId && Number.isFinite(l.quantidadeNum) && l.quantidadeNum > 0
      );
    if (itens.length === 0 && avariasValidas.length === 0) {
      return toast.error(
        "Informe pelo menos um produto ou uma avaria com quantidade maior que zero."
      );
    }
    salvarPedido.mutate({
      contaAzulCustomerId: clienteId,
      ...(pedidoEditId ? { id: pedidoEditId } : {}),
      dataEntrega: diaDate,
      tipoVenda: tipoVenda as any,
      observacoes: obsPedido,
      freteCortesia,
      itens: itens.map(i => ({
        produtoId: i.produtoId,
        quantidade: i.quantidadeNum,
        observacoes: i.observacoes,
      })),
      avarias: avariasValidas.map(i => ({
        produtoId: i.produtoId,
        quantidade: i.quantidadeNum,
        observacoes: i.observacoes,
      })),
    });
  }

  function irParaSemanaPendente() {
    if (!bloqueioSemana) return;
    setDia(isoLocal(new Date(bloqueioSemana.inicio)));
    setEscopoDashboard("semana");
    setAba("operacional");
  }

  function fecharSemanaBloqueante(ignorarConciliacao = false) {
    if (!bloqueioSemana) return;
    const ok = window.confirm(
      ignorarConciliacao
        ? `Fechar a semana de ${bloqueioSemana.rotulo} mesmo com divergências na conciliação?\n\nUse se os pedidos já foram revisados e as diferenças com o Conta Azul são esperadas (ex.: semana piloto).`
        : `Fechar a semana de ${bloqueioSemana.rotulo}?\n\nTodos os pedidos estão revisados. Isso valida o histórico da semana.`,
    );
    if (!ok) return;
    fecharSemana.mutate({
      dia: new Date(bloqueioSemana.inicio),
      ignorarConciliacao,
    });
  }

  function trazerSemanaAnterior() {
    const origem = new Date(diaDate);
    origem.setDate(origem.getDate() - 7);
    const origemLabel = origem.toLocaleDateString("pt-BR");
    const destinoLabel = diaDate.toLocaleDateString("pt-BR");
    const ok = window.confirm(
      `Trazer pedidos de ${origemLabel} para ${destinoLabel}?\n\nO histórico da semana anterior será mantido. O dia de entrega segue a regra comercial do cliente (não o dia excepcional da semana passada). Clientes que já têm pedido no dia de destino serão ignorados.`
    );
    if (!ok) return;
    copiarSemanaAnterior.mutate({ dia: diaDate });
  }

  /** Preenche o formulário de emissão e abre a aba Agenda. */
  function abrirEdicaoPedido(pedido: any) {
    if (!pedido?.id) return;
    setPedidoEditId(pedido.id);
    setClienteId(String(pedido.contaAzulCustomerId ?? ""));
    setClienteBusca(String(pedido.cliente?.nome ?? ""));
    setTipoVenda(pedido.tipoVenda ?? "");
    setObsPedido(pedido.observacoes ?? "");
    setFreteCortesia(Boolean(pedido.freteCortesia));
    setLinhas(
      (pedido.itens ?? []).length > 0
        ? pedido.itens.map((i: any) => ({
            produtoId: i.produtoId,
            quantidade: String(Number(i.quantidade)),
            observacoes: i.observacoes ?? "",
          }))
        : [{ produtoId: "", quantidade: "1", observacoes: "" }],
    );
    setAvarias(
      (pedido.avarias ?? []).map((a: any) => ({
        produtoId: a.produtoId,
        quantidade: String(Number(a.quantidade)),
        observacoes: a.observacoes ?? "",
      })),
    );
    setAba("agenda");
    requestAnimationFrame(() => {
      document.getElementById("form-emissao-pedido")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }

  function confirmarCancelamentoPedido(pedido: any) {
    const nome = pedido.cliente?.nome ?? pedido.contaAzulCustomerId;
    const ok = window.confirm(
      `Cancelar o pedido de ${nome}?\n\nEle não será apagado: ficará como cancelado e continuará disponível no histórico e na rastreabilidade.`
    );
    if (!ok) return;
    cancelarPedido.mutate({ pedidoId: pedido.id });
  }

  function confirmarReativacaoPedidos(pedidos: any[]) {
    const ids = pedidos.map(pedido => pedido.id).filter(Boolean);
    if (ids.length === 0) return;
    const nome =
      pedidos[0]?.cliente?.nome ?? pedidos[0]?.contaAzulCustomerId ?? "cliente";
    const ok = window.confirm(
      ids.length > 1
        ? `Reativar ${ids.length} pedidos cancelados de ${nome}?\n\nEles voltarão como pendentes e entrarão novamente nos totais de produção.`
        : `Reativar o pedido cancelado de ${nome}?\n\nEle voltará como pendente e entrará novamente nos totais de produção.`
    );
    if (!ok) return;
    reativarPedidos.mutate({ pedidoIds: ids });
  }

  function alterarDataPedidoAgenda(pedido: any) {
    const dataAtual = isoDataEntrega(pedido.dataEntrega);
    const novaData = datasPedidos[pedido.id] || dataAtual;
    if (!novaData) return toast.error("Informe a nova data do pedido.");
    if (novaData === dataAtual)
      return toast.message("Pedido já está nesta data.");
    const segunda = (iso: string) => {
      const d = new Date(`${iso}T12:00:00`);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      return d.toISOString().slice(0, 10);
    };
    const outraSemana = segunda(dataAtual) !== segunda(novaData);
    const jaEnviado =
      pedido.statusEnvioContaAzul === "ENVIADO_VENDA" ||
      pedido.statusEnvioContaAzul === "ENVIADO_ORCAMENTO";
    const ok = window.confirm(
      `Mover todos os pedidos de ${pedido.cliente?.nome ?? pedido.contaAzulCustomerId} neste dia de ${fmtDate(pedido.dataEntrega)} para ${fmtDate(`${novaData}T12:00:00`)}?${
        outraSemana && jaEnviado
          ? "\n\nO envio ao Conta Azul da semana anterior não acompanha. Este dia fica livre para emitir uma venda nova."
          : ""
      }`
    );
    if (!ok) return;
    alterarDataPedido.mutate({
      pedidoId: pedido.id,
      dataEntrega: new Date(`${novaData}T12:00:00`),
      moverClienteDia: true,
    });
  }

  function copiarPedidoAgenda(pedido: any) {
    const dataAtual = isoDataEntrega(pedido.dataEntrega);
    const novaData = datasPedidos[pedido.id] || dataAtual;
    if (!novaData) return toast.error("Informe a data de destino.");
    const nome =
      pedido.cliente?.nome ?? pedido.contaAzulCustomerId ?? "cliente";
    const ok = window.confirm(
      novaData === dataAtual
        ? `Copiar o pedido de ${nome} para o mesmo dia (${fmtDate(`${novaData}T12:00:00`)})?\n\nSerá criado um novo pedido; o original permanece.`
        : `Copiar o pedido de ${nome} de ${fmtDate(pedido.dataEntrega)} para ${fmtDate(`${novaData}T12:00:00`)}?\n\nSerá criado um novo pedido na data escolhida; o original permanece.`
    );
    if (!ok) return;
    copiarPedidoParaDia.mutate({
      pedidoId: pedido.id,
      dataEntrega: new Date(`${novaData}T12:00:00`),
    });
  }

  return (
    <div className="space-y-5">
      {somenteCompras ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <Label className="text-xs">Dia operacional</Label>
              <Input
                type="date"
                value={dia}
                onChange={e => setDia(e.target.value)}
                className="h-9"
              />
            </div>
            <Button variant="outline" onClick={() => setDia(hojeIso())}>
              Hoje
            </Button>
          </div>
          <ComprasArea
            dia={dia}
            estoque={compras.data}
            produtos={produtos.data ?? []}
            isLoading={compras.isLoading}
            isAdmin={canEditarComercial}
            onUpdate={(payload: any) => atualizarCompra.mutate(payload)}
            onSalvarMixFolha={(payload: any) => salvarMixFolha.mutate(payload)}
          />
        </div>
      ) : (
      <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Pedidos
          </p>
          <h1 className="text-2xl font-bold">
            Operação comercial e agenda de pedidos
          </h1>
          <p className="text-sm text-muted-foreground">
            Clientes vêm da Conta Azul; aqui ficam somente regras Fazendas Up,
            pedidos e rastreabilidade.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <Label className="text-xs">Dia operacional</Label>
            <Input
              type="date"
              value={dia}
              onChange={e => setDia(e.target.value)}
              className="h-9"
            />
          </div>
          <div>
            <Label className="text-xs">Visão do dashboard</Label>
            <div className="inline-flex h-9 rounded-md border bg-muted/40 p-0.5">
              <Button
                type="button"
                size="sm"
                variant={escopoDashboard === "dia" ? "default" : "ghost"}
                className="h-8 px-3 text-xs"
                onClick={() => {
                  setEscopoDashboard("dia");
                  setAba("operacional");
                }}
              >
                Dia
              </Button>
              <Button
                type="button"
                size="sm"
                variant={escopoDashboard === "semana" ? "default" : "ghost"}
                className="h-8 px-3 text-xs"
                onClick={() => {
                  setEscopoDashboard("semana");
                  setAba("operacional");
                }}
              >
                Semana (pendentes)
              </Button>
            </div>
          </div>
          <Button variant="outline" onClick={() => setDia(hojeIso())}>
            Hoje
          </Button>
          {!somenteCompras && !perfilOperacionalRestrito ? (
            <Button variant="default" asChild>
              <Link
                href={`/comercial/estoque-vivo?dia=${dia}${
                  escopoDashboard === "semana" ? "&escopo=semana" : ""
                }`}
              >
                <Sprout className="mr-1.5 h-4 w-4" />
                Kg a processar
              </Link>
            </Button>
          ) : null}
          <Button
            variant="outline"
            disabled={copiarSemanaAnterior.isPending}
            onClick={trazerSemanaAnterior}
          >
            {copiarSemanaAnterior.isPending
              ? "Copiando..."
              : "Trazer planos/recorrentes da semana anterior"}
          </Button>
          <Button variant="outline" asChild>
            <Link href="/comercial/pedidos-historico">Histórico</Link>
          </Button>
        </div>
      </div>

      <PedidosSiteAprovacaoPanel
        canEdit={canEditarComercial}
        onAprovado={abrirDiaEntregaSite}
      />

      <Tabs
        value={aba === "compras" ? "operacional" : aba}
        onValueChange={value => setAba(value as PedidosTab)}
        className="space-y-4"
      >
        <TabsList className="flex h-auto flex-wrap">
          <TabsTrigger value="operacional">Dashboard operacional</TabsTrigger>
          <TabsTrigger value="agenda">Emissão / Agenda</TabsTrigger>
          {podeVerEstoqueSemana && (
            <TabsTrigger value="estoqueSemana">Estoque semana</TabsTrigger>
          )}
          {!perfilOperacionalRestrito && (
            <TabsTrigger value="conciliacao">
              Conciliação Conta Azul
            </TabsTrigger>
          )}
          {!perfilOperacionalRestrito && (
            <TabsTrigger value="regras">Regras comerciais</TabsTrigger>
          )}
          {!perfilOperacionalRestrito && (
            <TabsTrigger value="produtos">Produtos</TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="operacional" className="space-y-3">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarDays className="h-4 w-4" />
                  {escopoDashboard === "semana"
                    ? `Semana ${semanaRotulo} · abertos`
                    : `${DIAS[diaDate.getDay()]} · ${dia}`}
                </CardTitle>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
                    <Button
                      type="button"
                      size="sm"
                      variant={escopoDashboard === "dia" ? "default" : "ghost"}
                      className="h-8 px-3 text-xs"
                      onClick={() => setEscopoDashboard("dia")}
                    >
                      Dia
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={escopoDashboard === "semana" ? "default" : "ghost"}
                      className="h-8 px-3 text-xs"
                      onClick={() => setEscopoDashboard("semana")}
                    >
                      Semana (pendentes)
                    </Button>
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <PedidosKpiDashboard
                kpis={dashboardKpis}
                podeEditar={canEditarComercial}
                salvandoPronto={definirQuantidadePronta.isPending}
                canalFiltroAtivo={dashboardCanalFiltro}
                onFiltrarCanal={setDashboardCanalFiltro}
                onDefinirPronto={(itemIds, quantidade) =>
                  definirQuantidadePronta.mutate({ itemIds, quantidade })
                }
              />
              <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                    Canal
                  </span>
                  {(
                    [
                      ["todos", "Todos"],
                      ["supermercado", "Supermercado"],
                      ["restaurante", "Restaurante"],
                      ["outros", "Outros / sem tipo"],
                    ] as const
                  ).map(([value, label]) => (
                    <Button
                      key={value}
                      type="button"
                      size="sm"
                      variant={
                        dashboardCanalFiltro === value ? "default" : "outline"
                      }
                      className="h-8 rounded-full px-3 text-xs"
                      onClick={() => setDashboardCanalFiltro(value)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1 sm:max-w-md">
                    <SearchMultiSelect
                      values={dashboardClienteFiltro}
                      onValuesChange={setDashboardClienteFiltro}
                      options={clientesDashboardFiltro}
                      placeholder="Filtrar clientes com pedido no dia..."
                      searchPlaceholder="Buscar cliente..."
                      emptyText="Nenhum cliente com pedido neste período."
                      clearLabel="Limpar filtro de clientes"
                    />
                  </div>
                  {dashboardClienteFiltro.length > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 text-xs"
                      onClick={() => setDashboardClienteFiltro([])}
                    >
                      Limpar ({dashboardClienteFiltro.length})
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {clientesDashboardFiltro.length} cliente(s) com pedido
                      {escopoDashboard === "semana" ? " na semana" : " no dia"}
                    </span>
                  )}
                </div>
              </div>
              {dashboardClienteFiltro.length > 0 ||
              dashboardCanalFiltro !== "todos" ? (
                <p className="text-xs font-medium text-cyan-800 dark:text-cyan-200">
                  Filtro ativo: indicadores e lista abaixo refletem{" "}
                  {dashboardCanalFiltro !== "todos"
                    ? `só ${labelCanalPedido(dashboardCanalFiltro).toLowerCase()}`
                    : null}
                  {dashboardCanalFiltro !== "todos" &&
                  dashboardClienteFiltro.length > 0
                    ? " · "
                    : null}
                  {dashboardClienteFiltro.length > 0
                    ? dashboardClienteFiltro.length === 1
                      ? "o cliente selecionado"
                      : `os ${dashboardClienteFiltro.length} clientes selecionados`
                    : null}
                  .
                </p>
              ) : null}
              {escopoDashboard === "semana" ? (
                gruposDashboard.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                    Nenhum pedido pendente/pronto nesta semana.
                  </p>
                ) : (
                  <div className="space-y-5">
                    {pendentesSemanaPorDia.map(diaBloco => (
                      <section key={diaBloco.iso} className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold">{diaBloco.label}</p>
                            <p className="text-xs text-muted-foreground">
                              {diaBloco.pedidos} pedido(s) aberto(s) ·{" "}
                              {diaBloco.grupos.length} cliente(s)
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs"
                            onClick={() => {
                              setDia(diaBloco.iso);
                              setEscopoDashboard("dia");
                            }}
                          >
                            Ver dia
                          </Button>
                        </div>
                        {diaBloco.grupos.length === 0 ? (
                          <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                            Sem pendências neste dia.
                          </p>
                        ) : (
                          <div className="grid gap-2 lg:grid-cols-2 2xl:grid-cols-3">
                            {diaBloco.grupos.map((grupo: any) =>
                              renderGrupoDashboardCard(grupo),
                            )}
                          </div>
                        )}
                      </section>
                    ))}
                  </div>
                )
              ) : gruposAtivosDashboard.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  Nenhum pedido ativo para o dia selecionado.
                </p>
              ) : (
                <div className="space-y-4">
                  {gruposAtivosPorStatus.map(bloco => (
                    <section key={bloco.status} className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-bold">{bloco.titulo}</p>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${statusSelectClass(bloco.status)}`}
                        >
                          {bloco.grupos.length}
                        </span>
                      </div>
                      {bloco.grupos.length === 0 ? (
                        <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                          Nenhum pedido {labelStatus(bloco.status)}.
                        </p>
                      ) : (
                        <div className="grid gap-2 lg:grid-cols-2 2xl:grid-cols-3">
                          {bloco.grupos.map((grupo: any) =>
                            renderGrupoDashboardCard(grupo),
                          )}
                        </div>
                      )}
                    </section>
                  ))}
                </div>
              )}
              {escopoDashboard === "dia" &&
              gruposCanceladosDashboard.length > 0 ? (
                <div className="rounded-xl border border-dashed bg-muted/20 p-3">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold">Pedidos cancelados</p>
                      <p className="text-xs text-muted-foreground">
                        Separados no histórico. Não entram no total de produtos
                        do dia nem na referência da produção.
                      </p>
                    </div>
                    <span className="rounded-full bg-background px-2 py-1 text-xs font-bold text-muted-foreground">
                      {dashboardKpis.cancelados} pedido(s)
                    </span>
                  </div>
                  <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                    {gruposCanceladosDashboard.map((grupo: any) => (
                      <div
                        key={`${grupo.contaAzulCustomerId}-cancelado`}
                        className="rounded-lg border bg-background/70 p-3 opacity-80"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">
                              {grupo.cliente?.nome ?? grupo.contaAzulCustomerId}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {grupo.pedidos.length} pedido(s) cancelado(s)
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full border px-2 py-1 text-[11px] font-semibold ${statusSelectClass("CANCELADO")}`}
                            >
                              Cancelado
                            </span>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={reativarPedidos.isPending}
                              onClick={() =>
                                confirmarReativacaoPedidos(grupo.pedidos)
                              }
                            >
                              Reativar
                            </Button>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {grupo.itens.map((item: any) => (
                            <span
                              key={item.id}
                              className="rounded-full bg-muted px-2 py-1 text-[11px] line-through"
                            >
                              {fmtQtd(item.quantidade)} ×{" "}
                              {rotuloProduto(item.produtoNome)}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>

        {podeVerEstoqueSemana && (
          <TabsContent value="estoqueSemana" className="space-y-3">
            <EstoqueSemanalPortalPanel
              dia={diaDate}
              canEdit={canEditarEstoqueSemana}
            />
          </TabsContent>
        )}

        {!isPromoter && (
          <TabsContent value="conciliacao" className="space-y-3">
            <ConciliacaoContaAzulPanel
              inicio={conciliacaoIntervalo.inicio}
              fim={conciliacaoIntervalo.fim}
              clienteFoco={clienteConciliacaoFoco}
              onLimparClienteFoco={() => setClienteConciliacaoFoco(null)}
              diaFechamento={
                bloqueioSemana
                  ? new Date(bloqueioSemana.inicio)
                  : conciliacaoIntervalo.inicio
              }
              podeFecharSemConciliacao={
                statusSemana.data?.podeFecharSemConciliacaoBloqueio
              }
              rotuloSemanaFechamento={bloqueioSemana?.rotulo}
              canEditarComercial={canEditarComercial}
            />
          </TabsContent>
        )}

        <TabsContent
          value="agenda"
          className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]"
        >
          <Card id="form-emissao-pedido" className="min-w-0 overflow-hidden">
            <CardHeader className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Plus className="h-4 w-4" /> Emitir / agendar pedido
                </CardTitle>
                <div className="flex flex-wrap items-center gap-1.5">
                  {canEditarComercial ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 text-xs"
                      onClick={() => setImportarPdfAberto(true)}
                      title="Ler PDF do cliente, comparar e lançar na agenda"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      Importar PDF
                    </Button>
                  ) : null}
                  {podeSyncClientesCa ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 text-xs"
                      disabled={syncClientesCaBusy}
                      onClick={() => iniciarSyncClientesCa({ escopo: "clientes" })}
                      title="Busca no Conta Azul os clientes ativos e atualiza a lista da emissão"
                    >
                      <RefreshCcw
                        className={`h-3.5 w-3.5 ${syncClientesCaBusy ? "animate-spin" : ""}`}
                      />
                      {syncClientesCaBusy
                        ? "Sincronizando clientes…"
                        : "Sincronizar clientes CA"}
                    </Button>
                  ) : null}
                </div>
              </div>
              {pedidoEditId && (
                <p className="text-xs text-muted-foreground">
                  Editando pedido existente. Salvar criará registro de
                  auditoria.
                </p>
              )}
            </CardHeader>
            <CardContent className="min-w-0 space-y-3 overflow-x-hidden">
              {canEditarComercial ? (
                <div className="rounded-lg border border-dashed bg-muted/20 p-3 space-y-2">
                  <Label className="text-xs flex items-center gap-1.5">
                    <MessageSquareText className="h-3.5 w-3.5" />
                    Pedido em texto (sem OpenAI)
                  </Label>
                  <Textarea
                    rows={2}
                    className="text-sm"
                    placeholder='Ex.: coloque para quarta 10 manjericões para o Spoleto'
                    value={frasePedido}
                    onChange={e => setFrasePedido(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-8 text-xs"
                      disabled={
                        analisarTexto.isPending || frasePedido.trim().length < 4
                      }
                      onClick={() =>
                        analisarTexto.mutate({
                          frase: frasePedido.trim(),
                          dataReferencia: hojeIso(),
                        })
                      }
                    >
                      {analisarTexto.isPending
                        ? "Interpretando…"
                        : "Interpretar e preencher"}
                    </Button>
                    <p className="text-[11px] text-muted-foreground self-center">
                      Preenche cliente, dia e itens — você confere e salva.
                    </p>
                  </div>
                  {draftFrase &&
                  ((draftFrase.cliente.status !== "ok" &&
                    draftFrase.cliente.status !== "manual") ||
                    draftFrase.itens.some(
                      i => i.status !== "ok" && i.status !== "manual",
                    )) ? (
                    <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 space-y-3">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-800 dark:text-amber-200" />
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-medium text-amber-950 dark:text-amber-50">
                            Escolha a interpretação mais próxima
                          </p>
                          <p className="text-[11px] text-amber-900/80 dark:text-amber-100/80">
                            Clique na opção correta. O formulário abaixo
                            atualiza na hora.
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 shrink-0 text-[11px]"
                          onClick={() => setDraftFrase(null)}
                        >
                          Fechar
                        </Button>
                      </div>

                      {draftFrase.cliente.status !== "ok" ? (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-medium">
                            Cliente
                            {draftFrase.cliente.nomeTexto
                              ? ` · texto: “${draftFrase.cliente.nomeTexto}”`
                              : ""}
                          </p>
                          {draftFrase.cliente.candidatos.length ? (
                            <div className="flex flex-wrap gap-1.5">
                              {draftFrase.cliente.candidatos.map(c => (
                                <Button
                                  key={c.id}
                                  type="button"
                                  size="sm"
                                  variant={
                                    clienteId === c.id ? "default" : "outline"
                                  }
                                  className="h-8 text-xs"
                                  onClick={() => {
                                    setClienteId(c.id);
                                    setClienteBusca(c.nome);
                                    setDraftFrase(prev =>
                                      prev
                                        ? {
                                            ...prev,
                                            cliente: {
                                              ...prev.cliente,
                                              contaAzulCustomerId: c.id,
                                              nomeResolvido: c.nome,
                                              status: "manual",
                                            },
                                          }
                                        : prev,
                                    );
                                  }}
                                >
                                  {c.nome}
                                  {c.detalhe ? ` (${c.detalhe})` : ""}
                                </Button>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[11px] text-muted-foreground">
                              Sem candidatos próximos — use o seletor de
                              cliente abaixo.
                            </p>
                          )}
                        </div>
                      ) : null}

                      {draftFrase.itens
                        .filter(i => i.status !== "ok" && i.status !== "manual")
                        .map(item => (
                          <div key={item.chave} className="space-y-1.5">
                            <p className="text-[11px] font-medium">
                              Produto · texto: “{item.nomeTexto}” · qtd{" "}
                              {item.quantidade}
                            </p>
                            {item.candidatos.length ? (
                              <div className="flex flex-wrap gap-1.5">
                                {item.candidatos.map(p => (
                                  <Button
                                    key={p.id}
                                    type="button"
                                    size="sm"
                                    variant={
                                      linhas.some(
                                        l =>
                                          l.produtoId === p.id &&
                                          Number(
                                            l.quantidade.replace(",", "."),
                                          ) === item.quantidade,
                                      )
                                        ? "default"
                                        : "outline"
                                    }
                                    className="h-8 text-xs"
                                    onClick={() => {
                                      setLinhas(prev => {
                                        const idx = prev.findIndex(
                                          l =>
                                            !l.produtoId &&
                                            Number(
                                              l.quantidade.replace(",", "."),
                                            ) === item.quantidade,
                                        );
                                        const qtd = String(
                                          item.quantidade,
                                        ).replace(".", ",");
                                        if (idx >= 0) {
                                          const next = [...prev];
                                          next[idx] = {
                                            ...next[idx]!,
                                            produtoId: p.id,
                                            quantidade: qtd,
                                          };
                                          return next;
                                        }
                                        const byNome = prev.findIndex(
                                          l =>
                                            Number(
                                              l.quantidade.replace(",", "."),
                                            ) === item.quantidade &&
                                            !l.produtoId,
                                        );
                                        if (byNome >= 0) {
                                          const next = [...prev];
                                          next[byNome] = {
                                            ...next[byNome]!,
                                            produtoId: p.id,
                                          };
                                          return next;
                                        }
                                        // substitui linha do mesmo item do draft ou acrescenta
                                        const fromDraftIdx =
                                          draftFrase.itens.findIndex(
                                            x => x.chave === item.chave,
                                          );
                                        if (
                                          fromDraftIdx >= 0 &&
                                          fromDraftIdx < prev.length
                                        ) {
                                          const next = [...prev];
                                          next[fromDraftIdx] = {
                                            produtoId: p.id,
                                            quantidade: qtd,
                                            observacoes: "",
                                          };
                                          return next;
                                        }
                                        return [
                                          ...prev.filter(l => l.produtoId),
                                          {
                                            produtoId: p.id,
                                            quantidade: qtd,
                                            observacoes: "",
                                          },
                                        ];
                                      });
                                      setDraftFrase(prev => {
                                        if (!prev) return prev;
                                        return {
                                          ...prev,
                                          itens: prev.itens.map(i =>
                                            i.chave === item.chave
                                              ? {
                                                  ...i,
                                                  produtoId: p.id,
                                                  nomeResolvido: p.nome,
                                                  status: "manual" as const,
                                                }
                                              : i,
                                          ),
                                        };
                                      });
                                    }}
                                  >
                                    {p.nome}
                                    {p.detalhe ? ` (${p.detalhe})` : ""}
                                  </Button>
                                ))}
                              </div>
                            ) : (
                              <p className="text-[11px] text-muted-foreground">
                                Sem candidatos — escolha o produto na linha do
                                pedido.
                              </p>
                            )}
                          </div>
                        ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
              <ClientePicker
                busca={clienteBusca}
                setBusca={setClienteBusca}
                clientes={clientes.data ?? []}
                value={clienteId}
                onChange={(v: string) => {
                  setClienteId(v);
                  setTipoVenda("");
                }}
              />
              {clienteSelecionado && (
                <div className="rounded-lg border bg-muted/25 p-3">
                  <p className="font-semibold">{clienteSelecionado.nome}</p>
                  <p className="text-xs text-muted-foreground">
                    {clienteSelecionado.cnpjCpf || "Sem documento"}
                  </p>
                </div>
              )}
              {clienteId && (
                <AvisoAvariasPedido
                  aviso={avisoAvariasCliente.data}
                  isLoading={avisoAvariasCliente.isLoading}
                />
              )}
              <PainelRegrasVenda
                regra={regra}
                precos={regra?.precosEspeciais ?? []}
              />
              <div>
                <Label className="text-xs">Tipo de venda *</Label>
                <select
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={tipoVenda}
                  required
                  onChange={e => setTipoVenda(e.target.value)}
                >
                  <option value="" disabled>
                    Selecione o tipo da venda...
                  </option>
                  {TIPOS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 dark:border-indigo-900/60 dark:bg-indigo-950/15">
                <Label className="text-xs font-semibold text-indigo-900 dark:text-indigo-100">
                  Observação do pedido (dia)
                </Label>
                <p className="mb-2 text-xs text-muted-foreground">
                  Vale para a entrega inteira. Aparece uma vez no painel
                  operacional — não repete em cada produto.
                </p>
                <Textarea
                  value={obsPedido}
                  onChange={e => setObsPedido(e.target.value)}
                  placeholder="Ex.: entregar pela porta dos fundos, cliente pediu folha maior..."
                  rows={2}
                  className="bg-background"
                />
              </div>
              <label className="flex items-start gap-2 rounded-md border bg-muted/30 p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={freteCortesia}
                  onChange={e => setFreteCortesia(e.target.checked)}
                />
                <span>
                  <span className="font-medium">Frete cortesia neste pedido</span>
                  <span className="block text-xs text-muted-foreground">
                    Use quando o cliente normalmente cobra frete, mas esta entrega específica foi sem cobrança.
                    A regra do cliente não muda.
                  </span>
                </span>
              </label>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Produtos vendidos</Label>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setLinhas(p => [
                        ...p,
                        { produtoId: "", quantidade: "1", observacoes: "" },
                      ])
                    }
                  >
                    + Linha
                  </Button>
                </div>
                {linhas.map((linha, idx) => {
                  const produto = produtos.data?.find(
                    (p: any) => p.id === linha.produtoId
                  ) as any;
                  const especial = linha.produtoId
                    ? precosEspeciais.get(linha.produtoId)
                    : null;
                  return (
                    <div
                      key={idx}
                      className="grid min-w-0 gap-2 rounded-lg border p-2 sm:grid-cols-[minmax(0,1fr)_6.5rem_auto]"
                    >
                      <select
                        className="h-9 min-w-0 w-full rounded-md border bg-background px-2 text-sm"
                        value={linha.produtoId}
                        onChange={e =>
                          setLinhas(prev =>
                            prev.map((l, i) =>
                              i === idx
                                ? { ...l, produtoId: e.target.value }
                                : l
                            )
                          )
                        }
                      >
                        <option value="">Produto...</option>
                        {(produtos.data ?? [])
                          .filter((p: any) => p.ativo)
                          .map((p: any) => (
                            <option key={p.id} value={p.id}>
                              {rotuloProdutoCadastro(p, produtos.data)}
                              {p.categoria ? ` · ${p.categoria}` : ""}
                            </option>
                          ))}
                      </select>
                      <Input
                        type="number"
                        min="0.001"
                        step="0.001"
                        className="min-w-0"
                        value={linha.quantidade}
                        onChange={e =>
                          setLinhas(prev =>
                            prev.map((l, i) =>
                              i === idx
                                ? { ...l, quantidade: e.target.value }
                                : l
                            )
                          )
                        }
                      />
                      <Button
                        variant="ghost"
                        className="shrink-0"
                        onClick={() =>
                          setLinhas(prev => prev.filter((_, i) => i !== idx))
                        }
                      >
                        Remover
                      </Button>
                      <Input
                        className="min-w-0 sm:col-span-3"
                        value={linha.observacoes}
                        onChange={e =>
                          setLinhas(prev =>
                            prev.map((l, i) =>
                              i === idx
                                ? { ...l, observacoes: e.target.value }
                                : l
                            )
                          )
                        }
                        placeholder="Obs. deste item (preço acordado, corte, substituição...)"
                        aria-label="Observação do item"
                      />
                      {produto && (
                        <p className="text-xs text-muted-foreground sm:col-span-3">
                          {(() => {
                            const peso = pesoDoProdutoComCatalogo(
                              produto.nome,
                              produto.modoCompra,
                              produtos.data,
                            );
                            return peso ? `Peso: ${peso} · ` : "";
                          })()}
                          Categoria: {produto.categoria || "sem categoria"}
                          {podeVerValores
                            ? ` · preço usado: ${fmtMoney(especial ?? produto.precoBase ?? 0)}`
                            : ""}
                          {podeVerValores && especial
                            ? " (especial do cliente)"
                            : ""}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/40 p-3 dark:border-amber-900/60 dark:bg-amber-950/10">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <Label className="text-xs">Avarias</Label>
                    <p className="text-xs text-muted-foreground">
                      Registre perdas/devoluções por variedade. Não entram no
                      volume normal do pedido.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setAvarias(p => [
                        ...p,
                        { produtoId: "", quantidade: "1", observacoes: "" },
                      ])
                    }
                  >
                    + Avaria
                  </Button>
                </div>
                {avarias.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Nenhuma avaria lançada neste pedido.
                  </p>
                ) : (
                  avarias.map((linha, idx) => (
                    <div
                      key={idx}
                      className="grid min-w-0 gap-2 rounded-lg border bg-background/70 p-2 sm:grid-cols-[minmax(0,1fr)_6.5rem_auto]"
                    >
                      <select
                        className="h-9 min-w-0 w-full rounded-md border bg-background px-2 text-sm"
                        value={linha.produtoId}
                        onChange={e =>
                          setAvarias(prev =>
                            prev.map((l, i) =>
                              i === idx
                                ? { ...l, produtoId: e.target.value }
                                : l
                            )
                          )
                        }
                      >
                        <option value="">Variedade...</option>
                        {(produtos.data ?? [])
                          .filter((p: any) => p.ativo)
                          .map((p: any) => (
                            <option key={p.id} value={p.id}>
                              {rotuloProdutoCadastro(p, produtos.data)}
                              {p.categoria ? ` · ${p.categoria}` : ""}
                            </option>
                          ))}
                      </select>
                      <Input
                        type="number"
                        min="0.001"
                        step="0.001"
                        className="min-w-0"
                        value={linha.quantidade}
                        onChange={e =>
                          setAvarias(prev =>
                            prev.map((l, i) =>
                              i === idx
                                ? { ...l, quantidade: e.target.value }
                                : l
                            )
                          )
                        }
                      />
                      <Button
                        variant="ghost"
                        className="shrink-0"
                        onClick={() =>
                          setAvarias(prev => prev.filter((_, i) => i !== idx))
                        }
                      >
                        Remover
                      </Button>
                      <Input
                        className="min-w-0 sm:col-span-3"
                        value={linha.observacoes}
                        onChange={e =>
                          setAvarias(prev =>
                            prev.map((l, i) =>
                              i === idx
                                ? { ...l, observacoes: e.target.value }
                                : l
                            )
                          )
                        }
                        placeholder="Observação da avaria (opcional)"
                        aria-label="Motivo ou observação da avaria"
                      />
                    </div>
                  ))
                )}
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={salvarPedidoAtual}
                  disabled={salvarPedido.isPending}
                  className="flex-1"
                >
                  <Save className="mr-2 h-4 w-4" />{" "}
                  {pedidoEditId ? "Salvar edição" : "Salvar pedido"}
                </Button>
                {pedidoEditId && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setPedidoEditId(null);
                      setObsPedido("");
                      setLinhas([
                        { produtoId: "", quantidade: "1", observacoes: "" },
                      ]);
                      setAvarias([]);
                    }}
                  >
                    Cancelar edição
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="min-w-0 overflow-hidden">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Search className="h-4 w-4" /> Agenda
              </CardTitle>
            </CardHeader>
            <CardContent className="min-w-0 space-y-3">
              <div className="grid min-w-0 gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <Input
                  placeholder="Buscar cliente/produto/observação"
                  value={busca}
                  onChange={e => setBusca(e.target.value)}
                />
                <SearchSelect
                  value={agendaClienteFiltro}
                  onValueChange={setAgendaClienteFiltro}
                  options={(clientesDoDia.data ?? []).map((c: any) => ({
                    value: c.externalId,
                    label: c.nome,
                    description: c.cnpjCpf || undefined,
                  }))}
                  placeholder="Clientes com pedido no dia..."
                  searchPlaceholder="Filtrar cliente..."
                  emptyText="Nenhum cliente com pedido neste dia."
                />
              </div>
              <div className="space-y-2">
                {pedidosAtivosPorStatus.map(bloco => (
                  <section
                    key={bloco.status}
                    className="space-y-2 rounded-xl border bg-muted/10 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold">{bloco.titulo}</p>
                        <p className="text-xs text-muted-foreground">
                          {bloco.descricao}
                        </p>
                      </div>
                      <span
                        className={`rounded-full border px-2 py-1 text-xs font-semibold ${statusSelectClass(bloco.status)}`}
                      >
                        {bloco.pedidos.length} pedido(s)
                      </span>
                    </div>
                    {bloco.pedidos.length === 0 ? (
                      <p className="rounded-lg border border-dashed bg-background/60 p-3 text-xs text-muted-foreground">
                        Nenhum pedido {labelStatus(bloco.status)}.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {bloco.pedidos.map((p: any) => (
                          <div
                            key={p.id}
                            className="rounded-lg border bg-background p-3"
                          >
                            <div className="flex flex-wrap justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="font-semibold">
                                    {p.cliente?.nome ?? p.contaAzulCustomerId}
                                  </p>
                                  <InadimplenciaClienteBadge
                                    contaAzulCustomerId={String(p.contaAzulCustomerId)}
                                    clienteNome={p.cliente?.nome}
                                    telefoneWhatsapp={p.cliente?.telefoneWhatsapp}
                                    resumo={mapaInadimplencia.get(
                                      String(p.contaAzulCustomerId),
                                    )}
                                  />
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  {TIPOS.find(([v]) => v === p.tipoVenda)?.[1]}{" "}
                                  · {labelStatus(p.status)}
                                </p>
                              </div>
                              <p className="text-xs text-muted-foreground">
                                Criado por {p.criadoPor?.nome ?? "n/d"} ·
                                editado por {p.editadoPor?.nome ?? "n/d"}
                              </p>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {p.freteCortesia ? (
                                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                                  Frete cortesia
                                </span>
                              ) : null}
                              {p.itens.map((i: any) => (
                                <span
                                  key={i.id}
                                  className="rounded-full bg-muted px-2 py-1 text-xs"
                                >
                                  {Number(i.quantidade)} ×{" "}
                                  {rotuloProduto(i.produtoNome)}
                                  {i.categoria ? ` · ${i.categoria}` : ""}
                                  {i.observacoes
                                    ? ` · ${i.observacoes}`
                                    : ""}
                                </span>
                              ))}
                            </div>
                            <AlertaAvariasPedidoCopiado
                              alertas={
                                p.alertaAvariasPendentes
                                  ? [p.alertaAvariasPendentes]
                                  : []
                              }
                              className="mt-2"
                            />
                            <DestaqueObservacaoPedido
                              pedidos={[p]}
                              className="mt-2"
                            />
                            {p.avarias?.length ? (
                              <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/50 p-2 dark:border-amber-900/60 dark:bg-amber-950/10">
                                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-200">
                                  Avarias
                                </p>
                                <div className="flex flex-wrap gap-2">
                                  {p.avarias.map((a: any) => (
                                    <span
                                      key={a.id}
                                      className="rounded-lg bg-background px-2 py-1 text-xs"
                                    >
                                      <span className="font-medium">
                                        {Number(a.quantidade)} ×{" "}
                                        {rotuloProduto(a.produtoNome)}
                                        {a.categoria ? ` · ${a.categoria}` : ""}
                                      </span>
                                      {a.observacoes ? (
                                        <span className="block text-muted-foreground">
                                          {a.observacoes}
                                        </span>
                                      ) : null}
                                      {a.criadoPor?.nome ||
                                      a.criadoPor?.email ? (
                                        <span className="block text-[10px] text-muted-foreground">
                                          Lançado por{" "}
                                          {a.criadoPor?.nome ??
                                            a.criadoPor?.email}
                                        </span>
                                      ) : null}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            ) : null}
                            <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border bg-muted/20 p-2">
                              <div>
                                <Label className="text-xs">
                                  Data no calendário
                                </Label>
                                <Input
                                  type="date"
                                  className="h-9 w-40"
                                  value={
                                    datasPedidos[p.id] ??
                                    isoDataEntrega(p.dataEntrega)
                                  }
                                  onChange={e =>
                                    setDatasPedidos(prev => ({
                                      ...prev,
                                      [p.id]: e.target.value,
                                    }))
                                  }
                                  disabled={
                                    p.status === "CANCELADO" ||
                                    alterarDataPedido.isPending ||
                                    copiarPedidoParaDia.isPending
                                  }
                                />
                              </div>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={
                                  p.status === "CANCELADO" ||
                                  alterarDataPedido.isPending ||
                                  (datasPedidos[p.id] ??
                                    isoDataEntrega(p.dataEntrega)) ===
                                    isoDataEntrega(p.dataEntrega)
                                }
                                onClick={() => alterarDataPedidoAgenda(p)}
                              >
                                <CalendarDays className="mr-2 h-4 w-4" />
                                Mudar data
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={
                                  p.status === "CANCELADO" ||
                                  copiarPedidoParaDia.isPending ||
                                  (p.itens?.length ?? 0) === 0
                                }
                                onClick={() => copiarPedidoAgenda(p)}
                              >
                                <Copy className="mr-2 h-4 w-4" />
                                {copiarPedidoParaDia.isPending
                                  ? "Copiando..."
                                  : "Copiar para este dia"}
                              </Button>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => abrirEdicaoPedido(p)}
                              >
                                Editar pedido
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setPedidoAuditoriaId(p.id)}
                              >
                                Rastreabilidade
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                disabled={
                                  p.status === "CANCELADO" ||
                                  cancelarPedido.isPending
                                }
                                onClick={() => confirmarCancelamentoPedido(p)}
                              >
                                {p.status === "CANCELADO"
                                  ? "Cancelado"
                                  : "Excluir pedido"}
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                ))}
                {pedidosCanceladosAgenda.length > 0 ? (
                  <div className="mt-4 rounded-xl border border-dashed bg-muted/20 p-3">
                    <div className="mb-2">
                      <p className="text-sm font-bold">Pedidos cancelados</p>
                      <p className="text-xs text-muted-foreground">
                        Mantidos no histórico e fora dos totais de produção.
                      </p>
                    </div>
                    <div className="space-y-2">
                      {pedidosCanceladosAgenda.map((p: any) => (
                        <div
                          key={p.id}
                          className="rounded-lg border bg-background/70 p-3 opacity-80"
                        >
                          <div className="flex flex-wrap justify-between gap-2">
                            <div>
                              <p className="font-semibold">
                                {p.cliente?.nome ?? p.contaAzulCustomerId}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {TIPOS.find(([v]) => v === p.tipoVenda)?.[1]} ·
                                Cancelado
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={reativarPedidos.isPending}
                                onClick={() => confirmarReativacaoPedidos([p])}
                              >
                                Reativar
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setPedidoAuditoriaId(p.id)}
                              >
                                Rastreabilidade
                              </Button>
                            </div>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {p.itens.map((i: any) => (
                              <span
                                key={i.id}
                                className="rounded-full bg-muted px-2 py-1 text-xs line-through"
                              >
                                {Number(i.quantidade)} ×{" "}
                                {rotuloProduto(i.produtoNome)}
                                {i.categoria ? ` · ${i.categoria}` : ""}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
              {pedidoAuditoriaId && (
                <div className="rounded-lg border bg-muted/20 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold">Rastreabilidade do pedido</p>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setPedidoAuditoriaId(null)}
                    >
                      Fechar
                    </Button>
                  </div>
                  {(auditoriaPedido.data ?? []).length === 0 ? (
                    <p className="mt-2 text-sm text-muted-foreground">
                      Sem eventos de auditoria.
                    </p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      {auditoriaPedido.data?.map((a: any) => (
                        <div
                          key={a.id}
                          className="rounded-md bg-background p-2 text-xs"
                        >
                          <p className="font-medium">
                            {a.acao} ·{" "}
                            {new Date(a.criadoEm).toLocaleString("pt-BR")}
                          </p>
                          <p className="text-muted-foreground">
                            Usuário: {a.usuarioNome ?? "n/d"}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="regras">
          <RegrasClienteArea
            clientes={clientes.data ?? []}
            busca={clienteBusca}
            setBusca={setClienteBusca}
            clienteId={clienteRegrasId}
            setClienteId={setClienteRegrasId}
            contexto={contextoRegras.data}
            produtos={produtos.data ?? []}
            onSalvar={(payload: any) => salvarRegra.mutate(payload)}
            disabled={!canEditarComercial || salvarRegra.isPending}
            canEdit={canEditarComercial}
          />
        </TabsContent>

        <TabsContent value="produtos">
          <ProdutosArea
            produtosOperacao={produtos.data ?? []}
            edit={produtoEdit}
            setEdit={setProdutoEdit}
            onSalvar={(payload: any) => salvarProduto.mutate(payload)}
            onExcluir={(id: string) => excluirProduto.mutate({ id })}
            canEdit={canEditarComercial}
          />
        </TabsContent>
      </Tabs>

      {/* Semana anterior ainda aberta — aviso no fim da página */}
      {bloqueioSemana ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40">
          <div className="flex flex-wrap items-start justify-between gap-3 p-4">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold text-amber-900 dark:text-amber-100">
                  {bloqueioSemana.fechada &&
                  (bloqueioSemana.conciliacaoPendente ||
                    statusSemana.data?.conciliacaoBloqueio?.conciliado === false)
                    ? `Semana de ${bloqueioSemana.rotulo} fechada com conciliação pendente`
                    : `Semana de ${bloqueioSemana.rotulo} ainda não foi fechada`}
                </p>
                {avisoSemanaMinimizado ? (
                  <p className="text-xs text-amber-800 dark:text-amber-200">
                    {bloqueioSemana.pendentes > 0
                      ? `${bloqueioSemana.pendentes} pedido(s) pendente(s)`
                      : "Pedidos revisados"}
                    {statusSemana.data?.conciliacaoBloqueio?.conciliado === false
                      ? ` · ${
                          statusSemana.data.conciliacaoBloqueio.resumo
                            ?.divergentes ??
                          (
                            statusSemana.data.conciliacaoBloqueio.clientes ?? []
                          ).filter(
                            (c: any) =>
                              c.status === "divergente" || c.divergente
                          ).length
                        } divergência(s)`
                      : ""}
                  </p>
                ) : (
                  <>
                    <p className="text-sm text-amber-800 dark:text-amber-200">
                      {bloqueioSemana.pendentes > 0
                        ? `Há ${bloqueioSemana.pendentes} pedido(s) sem definição de entregue/cancelado. Revise e feche a semana quando puder — a criação de novos pedidos continua liberada.`
                        : bloqueioSemana.conciliacaoPendente ||
                            statusSemana.data?.conciliacaoBloqueio?.conciliado ===
                              false
                          ? statusSemana.data?.bloqueioIgnoraConciliacao
                            ? "Semana piloto (go-live): pode fechar sem conciliar o Conta Azul — os pedidos operacionais já foram revisados."
                            : bloqueioSemana.fechada
                              ? "A conciliação com o Conta Azul ainda tem divergências. Corrija abaixo ou use «Fechar sem conciliar» para validar a semana mesmo assim."
                              : "Há conciliações pendentes com a Conta Azul. Corrija as divergências ou use «Fechar sem conciliar» se for seguro."
                          : "Os pedidos já estão revisados, mas a semana ainda não foi fechada. Finalize o fechamento quando puder — a criação de novos pedidos continua liberada."}
                    </p>
                    {!canEditarComercial && (
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        Apenas usuários comerciais completos podem fechar a
                        semana.
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 gap-1 text-amber-900 dark:text-amber-100"
                onClick={toggleAvisoSemanaMinimizado}
              >
                {avisoSemanaMinimizado ? (
                  <>
                    <ChevronDown className="h-4 w-4" /> Expandir
                  </>
                ) : (
                  <>
                    <ChevronUp className="h-4 w-4" /> Minimizar
                  </>
                )}
              </Button>
              {!avisoSemanaMinimizado ? (
                <>
                  <Button variant="outline" onClick={irParaSemanaPendente}>
                    Revisar semana de {bloqueioSemana.rotulo}
                  </Button>
                  {!perfilOperacionalRestrito &&
                    (bloqueioSemana.conciliacaoPendente ||
                      statusSemana.data?.conciliacaoBloqueio?.conciliado ===
                        false) && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setAba("conciliacao");
                        }}
                      >
                        Ver conciliação
                      </Button>
                    )}
                  {canEditarComercial && bloqueioSemana.pendentes === 0 && (
                    <>
                      {statusSemana.data?.podeFecharBloqueio ? (
                        <Button
                          className="bg-amber-600 hover:bg-amber-700"
                          disabled={fecharSemana.isPending}
                          onClick={() => fecharSemanaBloqueante(false)}
                        >
                          {fecharSemana.isPending
                            ? "Fechando..."
                            : `Fechar semana ${bloqueioSemana.rotulo}`}
                        </Button>
                      ) : null}
                      {statusSemana.data?.podeFecharSemConciliacaoBloqueio ? (
                        <Button
                          variant="outline"
                          className="border-amber-400 text-amber-900 dark:text-amber-100"
                          disabled={fecharSemana.isPending}
                          onClick={() => fecharSemanaBloqueante(true)}
                        >
                          {fecharSemana.isPending
                            ? "Fechando..."
                            : bloqueioSemana.fechada
                              ? "Validar sem conciliar"
                              : "Fechar sem conciliar"}
                        </Button>
                      ) : !statusSemana.data?.podeFecharBloqueio &&
                        !bloqueioSemana.fechada ? (
                        <Button
                          className="bg-amber-600 hover:bg-amber-700"
                          disabled={fecharSemana.isPending}
                          onClick={() => fecharSemanaBloqueante(false)}
                        >
                          {fecharSemana.isPending
                            ? "Fechando..."
                            : `Fechar semana ${bloqueioSemana.rotulo}`}
                        </Button>
                      ) : null}
                    </>
                  )}
                </>
              ) : null}
            </div>
          </div>
          {!avisoSemanaMinimizado &&
            !isLiderColheita &&
            statusSemana.data?.conciliacaoBloqueio && (
              <div className="border-t border-amber-200 px-4 pb-4 dark:border-amber-900/60">
                <PainelConciliacaoFechamento
                  conciliacao={statusSemana.data.conciliacaoBloqueio}
                  className="mt-3"
                  onIrConciliacao={contaAzulCustomerId => {
                    setClienteConciliacaoFoco(contaAzulCustomerId ?? null);
                    setAba("conciliacao");
                  }}
                  onConfigurarRegras={contaAzulCustomerId => {
                    setClienteRegrasId(contaAzulCustomerId);
                    setAba("regras");
                  }}
                />
              </div>
            )}
        </div>
      ) : null}
      </>
      )}

      <ImportarPedidoPdfDialog
        open={importarPdfAberto}
        onOpenChange={setImportarPdfAberto}
        diaPadrao={dia}
        onPedidoSalvo={(diaLancado) => {
          setDia(diaLancado);
          setAba("agenda");
          void invalidarVisaoOperacionalDia();
        }}
      />
    </div>
  );
}

function ClientePicker({
  busca,
  setBusca,
  clientes,
  value,
  onChange,
  disabled,
}: any) {
  const options = useMemo(
    () =>
      clientes.map((c: any) => ({
        value: c.externalId,
        label: c.nome,
        description: c.cnpjCpf || undefined,
      })),
    [clientes]
  );

  return (
    <div className="space-y-2">
      <Label className="text-xs">Cliente Conta Azul *</Label>
      <SearchSelect
        value={value}
        onValueChange={onChange}
        options={options}
        placeholder="Selecione cliente..."
        searchPlaceholder="Buscar cliente Conta Azul..."
        emptyText="Nenhum cliente encontrado."
        searchValue={busca}
        onSearchChange={setBusca}
        disabled={disabled}
      />
    </div>
  );
}

function AvisoAvariasPedido({
  aviso,
  isLoading,
}: {
  aviso: any;
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <div className="rounded-lg border bg-muted/20 p-3 text-sm text-muted-foreground">
        Verificando avarias recentes da unidade...
      </div>
    );
  }

  if (!aviso) return null;

  const usaPedidoBase =
    aviso.criterio === "APOS_PEDIDO_SEMANA_ANTERIOR" && aviso.pedidoBase;
  const periodoTexto = usaPedidoBase
    ? `depois do pedido-base de ${fmtDate(aviso.pedidoBase.dataEntrega)}`
    : `nos últimos ${aviso.janelaDias} dias`;

  if (!aviso.possuiAvarias) {
    return (
      <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-100">
        <div className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">
              Sem avarias recentes para esta unidade.
            </p>
            <p className="text-xs opacity-80">
              Nenhuma avaria lançada {periodoTexto}. Pode seguir com o pedido
              normal.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const produtos = (aviso.produtos ?? []).slice(0, 3);
  const lancamentos = (aviso.lancamentos ?? []).slice(0, 3);

  return (
    <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-100">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-semibold">
            Atenção: esta unidade teve avarias recentes.
          </p>
          <p className="text-xs opacity-80">
            {fmtQtd(aviso.quantidadeTotal)} un em{" "}
            {aviso.lancamentos?.length ?? 0} lançamento(s) {periodoTexto}.
            Considere isso antes de confirmar as quantidades.
          </p>
        </div>
      </div>
      {produtos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {produtos.map((p: any) => (
            <span
              key={p.produtoId}
              className="rounded-full bg-background/70 px-2 py-1 text-xs"
            >
              {rotuloProduto(p.produtoNome)}: {fmtQtd(p.quantidade)} un
            </span>
          ))}
        </div>
      )}
      {lancamentos.length > 0 && (
        <div className="space-y-1 text-xs opacity-90">
          {lancamentos.map((l: any) => (
            <p key={l.id}>
              {fmtDate(l.dataEntrega)}: {fmtQtd(l.quantidade)} un de{" "}
              {rotuloProduto(l.produtoNome)}
              {l.observacoes ? ` - ${l.observacoes}` : ""}
            </p>
          ))}
        </div>
      )}
      <Link
        href="/comercial/acompanhamento-avarias"
        className="inline-flex text-xs font-semibold underline-offset-4 hover:underline"
      >
        Ver sugestão de pedido no Acompanhamento avarias
      </Link>
    </div>
  );
}

function AlertaAcumuloFaturamento({ avisos }: { avisos: string[] }) {
  const unicos = Array.from(new Set((avisos ?? []).filter(Boolean)));
  if (unicos.length === 0) return null;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-2 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-100">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="space-y-1">
          {unicos.map(aviso => (
            <p key={aviso} className="text-xs leading-relaxed">
              {aviso}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}

function AlertaAvariasPedidoCopiado({
  alertas,
  className = "",
}: {
  alertas: any[];
  className?: string;
}) {
  const ativos = (alertas ?? []).filter(Boolean);
  if (ativos.length === 0) return null;

  const quantidadeTotal = ativos.reduce(
    (sum, alerta) => sum + (Number(alerta.quantidadeTotal ?? 0) || 0),
    0
  );
  const lancamentos = ativos
    .flatMap(alerta => alerta.lancamentos ?? [])
    .slice(0, 4);
  const primeiraBase = ativos[0]?.dataPedidoBase;

  return (
    <div
      className={`rounded-lg border border-amber-200 bg-amber-50/60 p-2 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-100 ${className}`}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-semibold">
            Pedido copiado sem avarias, mas há avarias lançadas depois do
            pedido-base.
          </p>
          <p className="text-xs opacity-85">
            {fmtQtd(quantidadeTotal)} un lançada(s) pelo campo
            {primeiraBase ? ` após o pedido de ${fmtDate(primeiraBase)}` : ""}.
            Revise as quantidades antes de finalizar.
          </p>
        </div>
      </div>
      {lancamentos.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {lancamentos.map((l: any) => (
            <span
              key={l.id}
              className="rounded-full bg-background/70 px-2 py-1 text-xs"
            >
              {fmtDate(l.dataEntrega)} · {fmtQtd(l.quantidade)} un{" "}
              {rotuloProduto(l.produtoNome)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function quantidadeProntaDaLinha(
  item: { pronto?: boolean; quantidadePronta?: unknown },
  status: string,
  quantidade: number,
) {
  if (status === "ENTREGUE" || status === "CANCELADO") return 0;
  if (status === "PRONTO" || item.pronto) return quantidade;
  const parcial = Number(item.quantidadePronta ?? 0);
  if (!Number.isFinite(parcial) || parcial <= 0) return 0;
  return Math.min(quantidade, parcial);
}

function textoQuantidade(valor: number) {
  return valor.toLocaleString("pt-BR", {
    maximumFractionDigits: 3,
    useGrouping: false,
  });
}

function CampoProntoVariedade({
  valor,
  max,
  disabled,
  onSalvar,
  compact = false,
}: {
  valor: number;
  max: number;
  disabled: boolean;
  onSalvar: (quantidade: number) => void;
  compact?: boolean;
}) {
  const [texto, setTexto] = useState(() => textoQuantidade(valor));
  const focado = useRef(false);

  useEffect(() => {
    if (!focado.current) setTexto(textoQuantidade(valor));
  }, [valor]);

  function confirmar() {
    const bruto = texto.trim();
    const parsed = bruto.includes(",")
      ? Number(bruto.replace(/\./g, "").replace(",", "."))
      : Number(bruto);
    if (!Number.isFinite(parsed)) {
      setTexto(textoQuantidade(valor));
      return;
    }
    const clamped = Math.min(max, Math.max(0, Math.round(parsed * 1000) / 1000));
    setTexto(textoQuantidade(clamped));
    if (Math.abs(clamped - valor) < 0.0005) return;
    onSalvar(clamped);
  }

  return (
    <label
      className={`flex items-center ${compact ? "gap-1" : "mt-2 gap-2"}`}
    >
      {compact ? null : (
        <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
          Pronto
        </span>
      )}
      <Input
        type="text"
        inputMode="decimal"
        value={texto}
        disabled={disabled}
        aria-label="Quantidade pronta"
        className={
          compact
            ? "h-7 w-14 px-1.5 text-right text-xs font-semibold tabular-nums"
            : "h-8 w-20 px-2 text-right text-sm font-semibold tabular-nums"
        }
        onFocus={() => {
          focado.current = true;
        }}
        onBlur={() => {
          focado.current = false;
          confirmar();
        }}
        onChange={event => setTexto(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter") {
            event.preventDefault();
            (event.target as HTMLInputElement).blur();
          }
        }}
      />
      <span className="text-[10px] tabular-nums text-muted-foreground">
        /{textoQuantidade(max)}
      </span>
    </label>
  );
}

/** Cor de coluna fixa por categoria — facilita achar sem reler o título. */
const ESTILO_COLUNA_CATEGORIA: Record<
  CategoriaOperacaoOuOutros,
  { shell: string; head: string; rowAlt: string }
> = {
  Folhas: {
    shell:
      "border-emerald-200/80 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/25",
    head: "text-emerald-900 dark:text-emerald-100",
    rowAlt: "bg-emerald-100/40 dark:bg-emerald-900/20",
  },
  Microverdes: {
    shell:
      "border-teal-200/80 bg-teal-50/50 dark:border-teal-900/50 dark:bg-teal-950/25",
    head: "text-teal-900 dark:text-teal-100",
    rowAlt: "bg-teal-100/40 dark:bg-teal-900/20",
  },
  Flores: {
    shell:
      "border-rose-200/80 bg-rose-50/45 dark:border-rose-900/50 dark:bg-rose-950/25",
    head: "text-rose-900 dark:text-rose-100",
    rowAlt: "bg-rose-100/40 dark:bg-rose-900/20",
  },
  "Minimamente processados": {
    shell:
      "border-amber-200/80 bg-amber-50/50 dark:border-amber-900/50 dark:bg-amber-950/25",
    head: "text-amber-950 dark:text-amber-100",
    rowAlt: "bg-amber-100/45 dark:bg-amber-900/20",
  },
  "In natura": {
    shell:
      "border-lime-200/80 bg-lime-50/50 dark:border-lime-900/50 dark:bg-lime-950/25",
    head: "text-lime-950 dark:text-lime-100",
    rowAlt: "bg-lime-100/40 dark:bg-lime-900/20",
  },
  Ervas: {
    shell:
      "border-violet-200/80 bg-violet-50/45 dark:border-violet-900/50 dark:bg-violet-950/25",
    head: "text-violet-950 dark:text-violet-100",
    rowAlt: "bg-violet-100/40 dark:bg-violet-900/20",
  },
  "Saladas (mix)": {
    shell:
      "border-sky-200/80 bg-sky-50/50 dark:border-sky-900/50 dark:bg-sky-950/25",
    head: "text-sky-950 dark:text-sky-100",
    rowAlt: "bg-sky-100/40 dark:bg-sky-900/20",
  },
  [CATEGORIA_OPERACAO_OUTROS]: {
    shell:
      "border-slate-200/80 bg-slate-50/60 dark:border-slate-700/50 dark:bg-slate-900/30",
    head: "text-slate-800 dark:text-slate-100",
    rowAlt: "bg-slate-100/50 dark:bg-slate-800/30",
  },
};

type CanalPedidoCliente = "supermercado" | "restaurante" | "outros";

function canalPedidoDoTipoCliente(tipo: unknown): CanalPedidoCliente {
  const t = String(tipo ?? "")
    .trim()
    .toUpperCase();
  if (t === "SUPERMERCADO") return "supermercado";
  if (t === "RESTAURANTE") return "restaurante";
  return "outros";
}

function labelCanalPedido(canal: CanalPedidoCliente): string {
  if (canal === "supermercado") return "Supermercado";
  if (canal === "restaurante") return "Restaurante";
  return "Outros";
}

/** Resumo compacto Super / Rest / Outros para item ou categoria. */
function CanalQtdLinha({
  supermercado = 0,
  restaurante = 0,
  outros = 0,
  className = "",
}: {
  supermercado?: number;
  restaurante?: number;
  outros?: number;
  className?: string;
}) {
  const s = Number(supermercado) || 0;
  const r = Number(restaurante) || 0;
  const o = Number(outros) || 0;
  if (s <= 0 && r <= 0 && o <= 0) return null;
  return (
    <p
      className={`flex flex-wrap gap-x-1.5 gap-y-0.5 text-[10px] tabular-nums leading-tight ${className}`}
    >
      {s > 0 ? (
        <span className="text-violet-700 dark:text-violet-300">
          Super {formatQuantidade(s)}
        </span>
      ) : null}
      {r > 0 ? (
        <span className="text-orange-700 dark:text-orange-300">
          Rest {formatQuantidade(r)}
        </span>
      ) : null}
      {o > 0 ? (
        <span className="text-muted-foreground">
          Outros {formatQuantidade(o)}
        </span>
      ) : null}
    </p>
  );
}

function PedidosKpiDashboard({
  kpis,
  podeEditar,
  salvandoPronto,
  canalFiltroAtivo = "todos",
  onFiltrarCanal,
  onDefinirPronto,
}: {
  kpis: any;
  podeEditar: boolean;
  salvandoPronto: boolean;
  canalFiltroAtivo?: "todos" | CanalPedidoCliente;
  onFiltrarCanal?: (canal: "todos" | CanalPedidoCliente) => void;
  onDefinirPronto: (itemIds: string[], quantidade: number) => void;
}) {
  type ProdutoPainel = {
    nome: string;
    categoria?: string;
    clientes?: number;
    quantidade: number;
    pronto: number;
    entregue: number;
    falta: number;
    supermercado?: number;
    restaurante?: number;
    outrosCanal?: number;
    destinos?: Array<{
      id: string;
      nome: string;
      quantidade: number;
      canal?: CanalPedidoCliente;
    }>;
    linhasAbertas?: Array<{ id: string; quantidade: number }>;
  };
  const produtosPorVariedade = (kpis.produtos ?? []) as ProdutoPainel[];
  const [mostrarFeitos, setMostrarFeitos] = useState(false);
  const [filtroCategoria, setFiltroCategoria] = useState<
    "todas" | CategoriaOperacaoOuOutros
  >("todas");

  const comCategoria = useMemo(
    () =>
      produtosPorVariedade.map(p => ({
        ...p,
        categoriaOperacao: categoriaOperacaoDoProduto(p.nome, p.categoria),
      })),
    [produtosPorVariedade],
  );

  const categoriasComProduto = useMemo(() => {
    const set = new Set<CategoriaOperacaoOuOutros>();
    for (const p of comCategoria) set.add(p.categoriaOperacao);
    return [...set].sort(
      (a, b) => ordemCategoriaOperacao(a) - ordemCategoriaOperacao(b),
    );
  }, [comCategoria]);

  const filtrados = useMemo(() => {
    if (filtroCategoria === "todas") return comCategoria;
    return comCategoria.filter(p => p.categoriaOperacao === filtroCategoria);
  }, [comCategoria, filtroCategoria]);

  const pendentes = filtrados.filter(p => Number(p.falta ?? 0) > 0);
  const feitos = filtrados.filter(p => Number(p.falta ?? 0) <= 0);

  const gruposPendentes = useMemo(() => {
    const map = new Map<
      CategoriaOperacaoOuOutros,
      Array<(typeof comCategoria)[number]>
    >();
    for (const p of pendentes) {
      const list = map.get(p.categoriaOperacao) ?? [];
      list.push(p);
      map.set(p.categoriaOperacao, list);
    }
    return [...map.entries()].sort(
      (a, b) => ordemCategoriaOperacao(a[0]) - ordemCategoriaOperacao(b[0]),
    );
  }, [pendentes]);

  const gruposFeitos = useMemo(() => {
    const map = new Map<
      CategoriaOperacaoOuOutros,
      Array<(typeof comCategoria)[number]>
    >();
    for (const p of feitos) {
      const list = map.get(p.categoriaOperacao) ?? [];
      list.push(p);
      map.set(p.categoriaOperacao, list);
    }
    return [...map.entries()].sort(
      (a, b) => ordemCategoriaOperacao(a[0]) - ordemCategoriaOperacao(b[0]),
    );
  }, [feitos]);

  const variasColunas =
    filtroCategoria === "todas" && gruposPendentes.length > 1;
  // No máx. 3 colunas: nomes legíveis; 5 colunas cortava demais.
  const colunasCategoriaClass = variasColunas
    ? "grid gap-3 items-start grid-cols-1 md:grid-cols-2 xl:grid-cols-3"
    : "grid gap-3 items-start grid-cols-1 max-w-3xl";

  return (
    <div className="space-y-2.5">
      <section>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-foreground">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/10 text-cyan-700 ring-1 ring-cyan-500/20 dark:text-cyan-300">
            <BarChart3 className="h-3.5 w-3.5" />
          </span>
          Indicadores do dia
        </h3>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <KpiResumoCard
            icon={
              <ClipboardList className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-300" />
            }
            label="Pedidos ativos"
            value={kpis.pedidos}
            hint={`${kpis.linhas} linha(s) de produto${kpis.cancelados ? ` · ${kpis.cancelados} cancelado(s) fora da produção` : ""}`}
            className="bg-cyan-500/[0.07] dark:bg-cyan-500/15"
          />
          <KpiResumoCard
            icon={
              <PackageCheck className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-300" />
            }
            label="Ainda falta"
            value={formatQuantidade(kpis.unidadesFalta ?? kpis.unidades)}
            hint={`Total ${formatQuantidade(kpis.unidades)} − pronto ${formatQuantidade(kpis.unidadesPronto ?? 0)} − entregue ${formatQuantidade(kpis.unidadesEntregue ?? 0)}`}
            className="bg-emerald-500/[0.07] dark:bg-emerald-500/15"
          />
          <KpiResumoCard
            icon={
              <Users className="h-3.5 w-3.5 text-blue-700 dark:text-blue-300" />
            }
            label="Clientes do dia"
            value={kpis.clientes}
            hint={`${kpis.clientesComTaxa} com taxa entrega${
              kpis.clientesSemTipo
                ? ` · ${kpis.clientesSemTipo} sem tipo no cadastro`
                : ""
            }`}
            className="bg-blue-500/[0.07] dark:bg-blue-500/15"
          />
          <KpiResumoCard
            icon={
              <Sprout className="h-3.5 w-3.5 text-lime-700 dark:text-lime-300" />
            }
            label="Produtos do dia"
            value={kpis.produtosDistintos}
            hint="Variedades distintas"
            className="bg-lime-500/[0.08] dark:bg-lime-500/15"
          />
        </div>
        {kpis.filtradoPorCanal ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-dashed bg-muted/20 px-3 py-2.5">
            <p className="text-[11px] text-muted-foreground">
              Totais e lista filtrados por{" "}
              <span className="font-medium text-foreground">
                {labelCanalPedido(
                  (kpis.canalFiltro ?? "outros") as CanalPedidoCliente,
                )}
              </span>
              .
            </p>
            {onFiltrarCanal ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => onFiltrarCanal("todos")}
              >
                Limpar filtro de canal
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(
              [
                {
                  canal: "supermercado" as const,
                  label: "Supermercado",
                  className:
                    "border-violet-200/80 bg-violet-500/[0.07] text-violet-800 dark:border-violet-900/50 dark:bg-violet-500/15 dark:text-violet-200",
                  hintExtra: "",
                },
                {
                  canal: "restaurante" as const,
                  label: "Restaurante",
                  className:
                    "border-orange-200/80 bg-orange-500/[0.07] text-orange-800 dark:border-orange-900/50 dark:bg-orange-500/15 dark:text-orange-200",
                  hintExtra: "",
                },
                {
                  canal: "outros" as const,
                  label: "Outros / sem tipo",
                  className: "bg-muted/30 text-muted-foreground",
                  hintExtra: kpis.clientesSemTipo
                    ? " · cadastre o tipo em Clientes"
                    : "",
                },
              ] as const
            ).map(card => {
              const ativo = canalFiltroAtivo === card.canal;
              return (
                <button
                  key={card.canal}
                  type="button"
                  className={`rounded-xl border p-2.5 text-left transition hover:ring-2 hover:ring-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${card.className} ${
                    ativo ? "ring-2 ring-primary" : ""
                  }`}
                  title={`Filtrar totais e lista por ${card.label}`}
                  onClick={() => onFiltrarCanal?.(card.canal)}
                >
                  <p className="text-[9px] font-bold uppercase tracking-wide">
                    {card.label}
                  </p>
                  <p className="mt-0.5 text-lg font-extrabold tabular-nums leading-none text-foreground">
                    {formatQuantidade(kpis.canalTotais?.[card.canal] ?? 0)}
                  </p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Falta{" "}
                    {formatQuantidade(kpis.canalFalta?.[card.canal] ?? 0)} un
                    {card.hintExtra}
                  </p>
                  <p className="mt-1 text-[9px] font-medium text-muted-foreground">
                    Toque para filtrar
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <Card className="border bg-card/80">
        <CardHeader className="px-3 py-2">
          <CardTitle className="flex items-center gap-1.5 text-sm">
            <ShoppingBasket className="h-3.5 w-3.5" /> Produção do dia
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 px-3 pb-3 pt-0">
          {produtosPorVariedade.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              <Button
                type="button"
                size="sm"
                variant={filtroCategoria === "todas" ? "default" : "outline"}
                className="h-7 rounded-full px-2.5 text-[11px]"
                onClick={() => setFiltroCategoria("todas")}
              >
                Todas
              </Button>
              {CATEGORIAS_OPERACAO.filter(cat =>
                categoriasComProduto.includes(cat),
              ).map(cat => {
                const daCat = comCategoria.filter(
                  p => p.categoriaOperacao === cat,
                );
                const qtd = daCat.filter(p => Number(p.falta ?? 0) > 0).length;
                const unCat = daCat.reduce(
                  (s, p) => s + (Number(p.quantidade) || 0),
                  0,
                );
                return (
                  <Button
                    key={cat}
                    type="button"
                    size="sm"
                    variant={filtroCategoria === cat ? "default" : "outline"}
                    className="h-7 rounded-full px-2.5 text-[11px]"
                    onClick={() => setFiltroCategoria(cat)}
                    title={`${cat}: ${formatQuantidade(unCat)} un`}
                  >
                    {cat}
                    {qtd > 0 ? (
                      <span className="ml-1 tabular-nums opacity-80">{qtd}</span>
                    ) : null}
                  </Button>
                );
              })}
              {categoriasComProduto.includes(CATEGORIA_OPERACAO_OUTROS) ? (
                <Button
                  type="button"
                  size="sm"
                  variant={
                    filtroCategoria === CATEGORIA_OPERACAO_OUTROS
                      ? "default"
                      : "outline"
                  }
                  className="h-7 rounded-full px-2.5 text-[11px]"
                  onClick={() => setFiltroCategoria(CATEGORIA_OPERACAO_OUTROS)}
                >
                  Outros
                </Button>
              ) : null}
            </div>
          ) : null}

          {produtosPorVariedade.length === 0 ? (
            <p className="rounded-lg border border-dashed p-2.5 text-xs text-muted-foreground">
              Sem produtos no dia.
            </p>
          ) : pendentes.length === 0 ? (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-100">
              {filtroCategoria === "todas"
                ? "Tudo pronto neste dia."
                : `Nada pendente em ${filtroCategoria}.`}
            </p>
          ) : (
            <div className={colunasCategoriaClass}>
              {gruposPendentes.map(([categoria, itens]) => {
                const estilo =
                  ESTILO_COLUNA_CATEGORIA[categoria] ??
                  ESTILO_COLUNA_CATEGORIA[CATEGORIA_OPERACAO_OUTROS];
                let indice = 1;
                const catSuper = itens.reduce(
                  (s, p) => s + (Number(p.supermercado) || 0),
                  0,
                );
                const catRest = itens.reduce(
                  (s, p) => s + (Number(p.restaurante) || 0),
                  0,
                );
                const catOutros = itens.reduce(
                  (s, p) => s + (Number(p.outrosCanal) || 0),
                  0,
                );
                const catTotal = itens.reduce(
                  (s, p) => s + (Number(p.quantidade) || 0),
                  0,
                );
                const catFalta = itens.reduce(
                  (s, p) => s + (Number(p.falta) || 0),
                  0,
                );
                return (
                  <section
                    key={categoria}
                    className={`min-w-0 overflow-hidden rounded-lg border ${estilo.shell}`}
                  >
                    <div
                      className={`space-y-1 border-b border-black/5 px-2 py-1.5 dark:border-white/10 ${estilo.head}`}
                    >
                      <div className="grid grid-cols-[minmax(0,1fr)_2.75rem_5.5rem] items-end gap-1.5">
                        <h4 className="text-[10px] font-bold uppercase leading-tight tracking-wide">
                          {categoria}
                          <span className="ml-1 font-normal tabular-nums opacity-60">
                            {itens.length} · {formatQuantidade(catTotal)} un
                          </span>
                        </h4>
                        <span className="text-center text-[9px] font-semibold uppercase tracking-wide opacity-60">
                          Falta
                        </span>
                        <span className="text-center text-[9px] font-semibold uppercase tracking-wide opacity-60">
                          Pronto
                        </span>
                      </div>
                      <div className="grid grid-cols-[minmax(0,1fr)_2.75rem_5.5rem] items-start gap-1.5">
                        <CanalQtdLinha
                          supermercado={catSuper}
                          restaurante={catRest}
                          outros={catOutros}
                          className="opacity-90"
                        />
                        <span className="text-center text-[11px] font-bold tabular-nums opacity-80">
                          {formatQuantidade(catFalta)}
                        </span>
                        <span />
                      </div>
                    </div>
                    <ul className="divide-y divide-black/5 dark:divide-white/10">
                      {itens.map((produto, rowIdx) => {
                        const index = indice++;
                        const total = Number(produto.quantidade ?? 0);
                        const falta = Number(produto.falta ?? 0);
                        const pronto = Number(produto.pronto ?? 0);
                        const entregue = Number(produto.entregue ?? 0);
                        const destinos = produto.destinos ?? [];
                        const linhasAbertas = produto.linhasAbertas ?? [];
                        const maxPronto = Math.max(0, total - entregue);
                        return (
                          <li
                            key={produto.nome}
                            className={`grid grid-cols-[minmax(0,1fr)_2.75rem_5.5rem] items-start gap-1.5 px-2 py-1.5 ${
                              rowIdx % 2 === 1 ? estilo.rowAlt : "bg-transparent"
                            }`}
                          >
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <div className="flex min-w-0 cursor-default items-start gap-1.5">
                                  <span className="mt-0.5 w-3.5 shrink-0 text-[10px] tabular-nums text-muted-foreground">
                                    {index}
                                  </span>
                                  <div className="min-w-0 space-y-0.5">
                                    <NomeProdutoComPeso
                                      wrap
                                      nome={produto.nome}
                                      className="min-w-0 text-[12px] [&_span:first-child]:font-semibold"
                                    />
                                    <CanalQtdLinha
                                      supermercado={produto.supermercado}
                                      restaurante={produto.restaurante}
                                      outros={produto.outrosCanal}
                                    />
                                    <p className="text-[10px] tabular-nums text-muted-foreground">
                                      Total {formatQuantidade(total)}
                                    </p>
                                  </div>
                                </div>
                              </TooltipTrigger>
                              <TooltipContent
                                side="top"
                                className="max-h-64 max-w-xs overflow-y-auto text-left text-xs"
                              >
                                <div className="mb-1">
                                  <NomeProdutoComPeso nome={produto.nome} />
                                </div>
                                <CanalQtdLinha
                                  supermercado={produto.supermercado}
                                  restaurante={produto.restaurante}
                                  outros={produto.outrosCanal}
                                  className="mb-1.5 text-[11px]"
                                />
                                {destinos.length === 0 ? (
                                  <p>Nenhum cliente neste produto.</p>
                                ) : (
                                  <ul className="space-y-0.5">
                                    {destinos.map(destino => (
                                      <li key={destino.id}>
                                        {destino.nome}
                                        {destino.canal
                                          ? ` · ${labelCanalPedido(destino.canal)}`
                                          : ""}{" "}
                                        · {formatQuantidade(destino.quantidade)}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </TooltipContent>
                            </Tooltip>

                            <span
                              className="pt-0.5 text-center text-[15px] font-extrabold tabular-nums leading-none text-amber-800 dark:text-amber-200"
                              title="Falta"
                            >
                              {formatQuantidade(falta)}
                            </span>
                            <div className="flex justify-end pt-0.5">
                              {podeEditar && linhasAbertas.length > 0 ? (
                                <CampoProntoVariedade
                                  compact
                                  valor={pronto}
                                  max={maxPronto}
                                  disabled={salvandoPronto}
                                  onSalvar={quantidade =>
                                    onDefinirPronto(
                                      linhasAbertas.map(linha => linha.id),
                                      quantidade,
                                    )
                                  }
                                />
                              ) : (
                                <p className="text-[10px] tabular-nums text-muted-foreground">
                                  {formatQuantidade(pronto)}/
                                  {formatQuantidade(maxPronto)}
                                </p>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}

          {feitos.length > 0 ? (
            <div className="space-y-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-[11px] text-muted-foreground"
                onClick={() => setMostrarFeitos(v => !v)}
              >
                {mostrarFeitos ? "Ocultar" : "Ver"} {feitos.length} já feito
                {feitos.length === 1 ? "" : "s"}
                {filtroCategoria !== "todas" ? ` em ${filtroCategoria}` : ""}
              </Button>
              {mostrarFeitos ? (
                <div
                  className={
                    filtroCategoria === "todas" && gruposFeitos.length > 1
                      ? "grid gap-3 items-start grid-cols-1 md:grid-cols-2 xl:grid-cols-3"
                      : "grid gap-3 items-start grid-cols-1 max-w-3xl"
                  }
                >
                  {gruposFeitos.map(([categoria, itens]) => {
                    const estilo =
                      ESTILO_COLUNA_CATEGORIA[categoria] ??
                      ESTILO_COLUNA_CATEGORIA[CATEGORIA_OPERACAO_OUTROS];
                    return (
                      <section
                        key={categoria}
                        className={`min-w-0 overflow-hidden rounded-lg border opacity-80 ${estilo.shell}`}
                      >
                        <div
                          className={`flex items-baseline justify-between gap-2 border-b border-black/5 px-2 py-1 dark:border-white/10 ${estilo.head}`}
                        >
                          <h4 className="text-[10px] font-bold uppercase tracking-wide">
                            {categoria}
                          </h4>
                          <span className="text-[10px] tabular-nums opacity-70">
                            {itens.length}
                          </span>
                        </div>
                        <ul className="divide-y divide-black/5 dark:divide-white/10">
                          {itens.map((produto, rowIdx) => (
                            <li
                              key={produto.nome}
                              className={`flex items-center justify-between gap-2 px-2 py-1 text-[11px] ${
                                rowIdx % 2 === 1
                                  ? estilo.rowAlt
                                  : "bg-transparent"
                              }`}
                            >
                              <NomeProdutoComPeso
                                wrap
                                nome={produto.nome}
                                className="min-w-0 text-muted-foreground [&_span:first-child]:font-medium"
                              />
                              <span className="shrink-0 font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                                {formatQuantidade(produto.quantidade)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

function KpiResumoCard({
  icon,
  label,
  value,
  hint,
  className,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  hint: string;
  className: string;
}) {
  return (
    <div className={`rounded-xl border p-2.5 shadow-sm ${className}`}>
      <div className="mb-1 flex items-center gap-1">
        {icon}
        <span className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
      </div>
      <p className="text-xl font-extrabold tracking-tight leading-none">
        {value}
      </p>
      <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}

function formatQuantidade(value: unknown) {
  const n = Number(value ?? 0);
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

function statusConciliacaoSemanalLabel(status: string) {
  switch (status) {
    case "aguardando_venda":
      return "aguardando venda";
    case "venda_sem_pedido":
      return "venda sem pedido";
    case "divergente":
      return "divergente";
    default:
      return "ok";
  }
}

function detalheConciliacaoSemanal(c: any) {
  if (typeof c.detalhe === "string" && c.detalhe.trim()) return c.detalhe;
  if (c.status === "aguardando_venda") {
    return `Há mais pedidos operacionais (${c.operacional?.pedidos ?? 0}) do que vendas CA (${c.contaAzul?.pedidos ?? 0}). Aguarde/sincronize a venda ou confira se o pedido deve ser cancelado.`;
  }
  if (c.status === "venda_sem_pedido") {
    return `Há mais vendas CA (${c.contaAzul?.pedidos ?? 0}) do que pedidos operacionais (${c.operacional?.pedidos ?? 0}). Vincule a um pedido existente ou crie o operacional do mesmo dia.`;
  }
  const problemas: string[] = [];
  if ((c.diffPedidos ?? 0) !== 0) {
    problemas.push(
      `pedidos ${c.operacional?.pedidos ?? 0}/${c.contaAzul?.pedidos ?? 0}`
    );
  }
  if (Math.abs(Number(c.diffUnidades ?? 0)) > 0.001) {
    problemas.push(
      `quantidade ${fmtQtd(c.operacional?.unidades ?? 0)}/${fmtQtd(c.contaAzul?.unidades ?? 0)}`
    );
  }
  if (Math.abs(Number(c.diffValor ?? 0)) > 0.05) {
    problemas.push(
      `valor ${fmtMoney(c.operacional?.valorEstimado ?? 0)}/${fmtMoney(c.contaAzul?.valorLiquido ?? 0)}`
    );
  }
  if (problemas.length === 0)
    return "Status antigo sem divergência recalculada. Sincronize novamente.";
  const sufixo = Boolean(c.acumulaPedidos)
    ? " Cliente com acúmulo: use o vínculo de todas as entregas do período."
    : " Compare só venda e pedido do mesmo dia.";
  return `Corrija ${problemas.join(", ")}.${sufixo}`;
}

function PainelConciliacaoFechamento({
  conciliacao,
  className = "",
  onIrConciliacao,
  onConfigurarRegras,
}: {
  conciliacao: any;
  className?: string;
  onIrConciliacao?: (contaAzulCustomerId?: string) => void;
  onConfigurarRegras?: (contaAzulCustomerId: string) => void;
}) {
  if (!conciliacao) return null;
  const clientes = conciliacao.clientes ?? [];
  const divergentes = clientes.filter(
    (c: any) => c.status === "divergente" || c.divergente
  );
  const aguardando = clientes.filter(
    (c: any) => c.status === "aguardando_venda"
  );
  const vendasSemPedido = clientes.filter(
    (c: any) => c.status === "venda_sem_pedido"
  );
  const resumo = conciliacao.resumo ?? {};

  return (
    <div
      className={`rounded-lg border bg-background/80 p-3 text-sm ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">Conciliação com Conta Azul</p>
          <p className="text-xs text-muted-foreground">
            Operacional: {fmtMoney(resumo.operacionalValor ?? 0)} · Conta Azul:{" "}
            {fmtMoney(resumo.contaAzulValor ?? 0)}
            {resumo.descontoBoletoTotal > 0
              ? ` · Desc. boleto KPI: ${fmtMoney(resumo.descontoBoletoTotal)}`
              : ""}
          </p>
          {conciliacao.ultimaSincronizacaoContaAzul && (
            <p className="text-[11px] text-muted-foreground">
              Última sync Conta Azul:{" "}
              {new Date(
                conciliacao.ultimaSincronizacaoContaAzul
              ).toLocaleString("pt-BR")}
            </p>
          )}
        </div>
        <span
          className={`rounded-full px-2 py-1 text-xs font-semibold ${
            conciliacao.conciliado
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
              : "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          }`}
        >
          {conciliacao.conciliado
            ? aguardando.length > 0 || vendasSemPedido.length > 0
              ? "Sem divergências bloqueantes"
              : "Conciliado"
            : `${divergentes.length} divergência(s)`}
        </span>
      </div>
      {(aguardando.length > 0 || vendasSemPedido.length > 0) && (
        <p className="mt-2 text-xs text-muted-foreground">
          {aguardando.length > 0
            ? `${aguardando.length} cliente(s) aguardando venda no Conta Azul. `
            : ""}
          {vendasSemPedido.length > 0
            ? `${vendasSemPedido.length} cliente(s) com venda sem pedido operacional.`
            : ""}
        </p>
      )}
      {!conciliacao.conciliado && (
        <>
          <p className="mt-2 text-xs text-amber-800 dark:text-amber-200">
            Corrija divergências reais no Conta Azul ou no pedido e sincronize
            novamente antes de fechar a semana.
          </p>
          <div className="mt-2 space-y-1">
            {divergentes.slice(0, 6).map((c: any) => (
              <div
                key={c.contaAzulCustomerId}
                className="rounded-md border bg-muted/30 px-2 py-1 text-xs"
              >
                <span className="font-medium">{c.clienteNome}</span>
                {" · "}
                {statusConciliacaoSemanalLabel(c.status)}
                {" · pedidos "}
                {c.operacional?.pedidos ?? 0}/{c.contaAzul?.pedidos ?? 0}
                {" · un "}
                {fmtQtd(c.operacional?.unidades ?? 0)}/
                {fmtQtd(c.contaAzul?.unidades ?? 0)}
                {" · valor "}
                {fmtMoney(c.operacional?.valorEstimado ?? 0)}/
                {fmtMoney(c.contaAzul?.valorLiquido ?? 0)}
                <span className="block text-muted-foreground">
                  {detalheConciliacaoSemanal(c)}
                </span>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {Math.abs(Number(c.diffValor ?? 0)) > 0.05 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-xs"
                      onClick={() =>
                        onConfigurarRegras?.(c.contaAzulCustomerId)
                      }
                    >
                      Ajustar frete/regras
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() => onIrConciliacao?.(c.contaAzulCustomerId)}
                  >
                    Abrir conciliação
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {conciliacao.conciliado && aguardando.length > 0 && (
        <div className="mt-2 space-y-1">
          {aguardando.slice(0, 4).map((c: any) => (
            <div
              key={c.contaAzulCustomerId}
              className="rounded-md border border-sky-200 bg-sky-50/60 px-2 py-1 text-xs dark:border-sky-900 dark:bg-sky-950/20"
            >
              <span className="font-medium">{c.clienteNome}</span>
              {" · aguardando venda · pedidos "}
              {c.operacional?.pedidos ?? 0}/{c.contaAzul?.pedidos ?? 0}
              <span className="block text-muted-foreground">
                {detalheConciliacaoSemanal(c)}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-1 h-7 px-2 text-xs"
                onClick={onIrConciliacao}
              >
                Abrir conciliação
              </Button>
            </div>
          ))}
        </div>
      )}
      {conciliacao.conciliado && vendasSemPedido.length > 0 && (
        <div className="mt-2 space-y-1">
          {vendasSemPedido.slice(0, 6).map((c: any) => (
            <div
              key={c.contaAzulCustomerId}
              className="rounded-md border border-violet-200 bg-violet-50/60 px-2 py-1 text-xs dark:border-violet-900 dark:bg-violet-950/20"
            >
              <span className="font-medium">{c.clienteNome}</span>
              {" · venda CA sem pedido · pedidos "}
              {c.operacional?.pedidos ?? 0}/{c.contaAzul?.pedidos ?? 0}
              <span className="block text-muted-foreground">
                {detalheConciliacaoSemanal(c)}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-1 h-7 px-2 text-xs"
                onClick={onIrConciliacao}
              >
                Criar/vincular pedido
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RegrasResumo({
  regra,
  compact = false,
}: {
  regra: any;
  compact?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  if (!regra) {
    if (compact) return null;
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs font-medium text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
        Sem regras comerciais definidas. Usando valores padrão.
      </p>
    );
  }
  const diasEntrega = normalizarDiasEntrega(regra.diasEntrega);
  const diasLabel = rotuloDiasEntrega(diasEntrega);
  const entrega = `${regra.periodoEntrega || "Sem período"}${regra.horarioMaximoEntrega ? ` até ${regra.horarioMaximoEntrega}` : ""}`;
  const tipoPadrao =
    TIPOS.find(([value]) => value === regra.tipoVendaPadrao)?.[1] ??
    "Definir no pedido";
  const boleto =
    regra.prazoBoletoDias == null ? "Padrão" : `${regra.prazoBoletoDias} dias`;
  const descontoBoleto =
    regra.descontoBoletoPercentual == null ||
    Number(regra.descontoBoletoPercentual) <= 0
      ? "Sem desconto"
      : `${Number(regra.descontoBoletoPercentual)}% no boleto`;
  const acumulacao = regra.acumulaPedidos
    ? `Acumula ${regra.diasAcumulo ?? "?"} dias`
    : "Não acumula";
  const entregaTaxa = regra.cobraTaxaEntrega
    ? regra.valorTaxaEntrega != null && Number(regra.valorTaxaEntrega) > 0
      ? `Cobra entrega (${fmtMoney(Number(regra.valorTaxaEntrega))})`
      : "Cobra entrega"
    : "Sem taxa entrega";

  return (
    <div
      className={
        compact
          ? "rounded-md border border-transparent bg-muted/30 px-1.5 py-0.5"
          : "rounded-xl border bg-card/80 p-2 shadow-sm"
      }
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 text-left"
        onClick={() => setAberto(v => !v)}
      >
        <p
          className={`min-w-0 ${
            compact
              ? "truncate text-[11px] text-muted-foreground"
              : "text-[10px] font-bold uppercase tracking-wide text-muted-foreground"
          }`}
        >
          {compact ? (
            <>
              <span className="font-medium text-foreground">{diasLabel}</span>
              <span className="opacity-70"> · {entrega}</span>
              <span className="opacity-70"> · {entregaTaxa}</span>
            </>
          ) : (
            <>
              Regras comerciais
              {!aberto ? (
                <span className="ml-2 font-semibold normal-case tracking-normal text-foreground">
                  · {diasLabel} · {entrega} · {entregaTaxa}
                </span>
              ) : null}
            </>
          )}
        </p>
        {aberto ? (
          <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
      </button>
      {aberto ? (
        <>
          <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
            <RegraChip
              label="Dias"
              value={diasLabel}
              className="border-cyan-200 bg-cyan-50 text-cyan-900 dark:border-cyan-900 dark:bg-cyan-950/30 dark:text-cyan-100"
            />
            <RegraChip
              label="Entrega"
              value={entrega}
              className="border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-100"
            />
            <RegraChip
              label="Tipo padrão"
              value={tipoPadrao}
              className="border-indigo-200 bg-indigo-50 text-indigo-900 dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-100"
            />
            <RegraChip
              label="Boleto"
              value={boleto}
              className="border-violet-200 bg-violet-50 text-violet-900 dark:border-violet-900 dark:bg-violet-950/30 dark:text-violet-100"
            />
            <RegraChip
              label="Desc. boleto"
              value={descontoBoleto}
              className="border-fuchsia-200 bg-fuchsia-50 text-fuchsia-900 dark:border-fuchsia-900 dark:bg-fuchsia-950/30 dark:text-fuchsia-100"
            />
            <RegraChip
              label="Faturamento"
              value={acumulacao}
              className="border-orange-200 bg-orange-50 text-orange-900 dark:border-orange-900 dark:bg-orange-950/30 dark:text-orange-100"
            />
            <RegraChip
              label="Taxa"
              value={entregaTaxa}
              className="border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100"
            />
          </div>
          {regra.observacoesGerais && (
            <p className="mt-2 rounded-lg bg-muted/50 px-2 py-1.5 text-xs text-foreground">
              <span className="font-semibold">Obs. comercial:</span>{" "}
              {regra.observacoesGerais}
            </p>
          )}
        </>
      ) : null}
    </div>
  );
}

function RegraChip({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className: string;
}) {
  return (
    <div className={`rounded-lg border px-2 py-1.5 ${className}`}>
      <p className="text-[10px] font-bold uppercase tracking-wide opacity-70">
        {label}
      </p>
      <p className="truncate text-xs font-semibold">{value}</p>
    </div>
  );
}

function PainelRegrasVenda({ regra, precos }: { regra: any; precos: any[] }) {
  return (
    <div className="rounded-lg border bg-blue-50/60 p-3 text-sm dark:bg-blue-950/20">
      <p className="font-semibold">Regras comerciais do cliente</p>
      <RegrasResumo regra={regra} />
      {precos.length > 0 && (
        <div className="mt-2">
          <p className="text-xs font-semibold">Preços especiais disponíveis</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {precos.map((p: any) => (
              <span
                key={p.id}
                className="rounded-full bg-background px-2 py-1 text-xs"
              >
                {rotuloProdutoCadastro(p.produto ?? { nome: "?" })}:{" "}
                {fmtMoney(p.preco)}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function RegrasClienteArea({
  clientes,
  busca,
  setBusca,
  clienteId,
  setClienteId,
  contexto,
  produtos,
  onSalvar,
  disabled,
  canEdit,
}: any) {
  const regra = contexto?.regra;
  const [form, setForm] = useState<any>({});
  const precos = new Map(
    (regra?.precosEspeciais ?? []).map((p: any) => [
      p.produtoId,
      String(Number(p.preco)),
    ])
  );
  const [precosForm, setPrecosForm] = useState<Record<string, string>>({});
  const merged = { ...regra, ...form };
  const diasEntregaSelecionados = normalizarDiasEntrega(
    form.diasEntrega !== undefined ? form.diasEntrega : regra?.diasEntrega
  );
  function toggleDiaEntrega(dia: number) {
    setForm((f: any) => {
      const atuais = normalizarDiasEntrega(
        f.diasEntrega !== undefined ? f.diasEntrega : regra?.diasEntrega
      );
      const next = atuais.includes(dia)
        ? atuais.filter(d => d !== dia)
        : [...atuais, dia].sort((a, b) => a - b);
      return { ...f, diasEntrega: next };
    });
  }

  // --- Padrão de pedido state ---
  type PadraoItem = { produtoId: string; quantidade: string; observacoes: string };
  type PadraoDia = { diaSemana: number; itens: PadraoItem[] };
  const [padraoForm, setPadraoForm] = useState<PadraoDia[] | null>(null);
  const [padraoTab, setPadraoTab] = useState<number | null>(null);

  // Seed padraoForm from server data when regra changes
  const padraoServer: PadraoDia[] = useMemo(() => {
    return (regra?.padraoPedido ?? []).map((d: any) => ({
      diaSemana: d.diaSemana,
      itens: d.itens.map((i: any) => ({
        produtoId: i.produtoId,
        quantidade: String(i.quantidade),
        observacoes: i.observacoes ?? "",
      })),
    }));
  }, [regra?.padraoPedido]);

  const padrao = padraoForm ?? padraoServer;

  function getPadraoDia(dow: number): PadraoDia {
    return padrao.find(d => d.diaSemana === dow) ?? { diaSemana: dow, itens: [] };
  }
  function setPadraoDia(dow: number, dia: PadraoDia) {
    setPadraoForm(prev => {
      const base = prev ?? padraoServer;
      const idx = base.findIndex(d => d.diaSemana === dow);
      if (idx >= 0) return base.map((d, i) => (i === idx ? dia : d));
      return [...base, dia].sort((a, b) => a.diaSemana - b.diaSemana);
    });
  }

  const utils = trpc.useUtils();
  const salvarPadrao = trpc.comercial.pedidos.salvarPadraoPedido.useMutation({
    onSuccess: () => {
      toast.success("Padrão de pedido salvo.");
      setPadraoForm(null);
      void utils.comercial.pedidos.contextoCliente.invalidate();
    },
    onError: (err: any) => toast.error(err.message),
  });
  const importarPadrao = trpc.comercial.pedidos.importarPadraoDaEmissao.useMutation({
    onSuccess: (result: any) => {
      const dias = (result.diasImportados ?? [])
        .map((d: number) => DIAS_ENTREGA_OPCOES[d]?.label ?? d)
        .join(", ");
      toast.success(`Padrão importado da emissão: ${dias}`);
      setPadraoForm(null);
      void utils.comercial.pedidos.contextoCliente.invalidate();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const produtosAtivos = useMemo(
    () => (produtos ?? []).filter((p: any) => p.ativo),
    [produtos]
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Settings2 className="h-4 w-4" /> Regras comerciais por cliente
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <ClientePicker
          busca={busca}
          setBusca={setBusca}
          clientes={clientes}
          value={clienteId}
          onChange={(v: string) => {
            setClienteId(v);
            setForm({});
            setPrecosForm({});
            setPadraoForm(null);
            setPadraoTab(null);
          }}
        />
        {contexto?.semRegras && (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            Sem regras comerciais definidas para este cliente.
          </p>
        )}
        {clienteId && (
          <>
            <div className="grid gap-3 md:grid-cols-3">
              <div className="md:col-span-3">
                <Label className="text-xs">Observações gerais</Label>
                <Input
                  value={merged.observacoesGerais ?? ""}
                  onChange={e =>
                    setForm((f: any) => ({
                      ...f,
                      observacoesGerais: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="md:col-span-3">
                <Label className="text-xs">Dias de entrega na semana</Label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {DIAS_ENTREGA_OPCOES.map(({ value, label }) => {
                    const ativo = diasEntregaSelecionados.includes(value);
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => toggleDiaEntrega(value)}
                        className={`min-w-[2.75rem] rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          ativo
                            ? "border-emerald-600 bg-emerald-600 text-white"
                            : "border-border bg-background text-muted-foreground hover:bg-muted"
                        }`}
                        aria-pressed={ativo}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Marque 1 dia (1×/semana) ou 2+ dias (ex.: Seg e Qui). Usado para saber em quais dias o cliente recebe.
                  {diasEntregaSelecionados.length
                    ? ` Selecionado: ${rotuloDiasEntrega(diasEntregaSelecionados)}.`
                    : " Nenhum dia selecionado."}
                </p>
              </div>
              <div>
                <Label className="text-xs">Tipo padrão de venda</Label>
                <select
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={merged.tipoVendaPadrao ?? ""}
                  onChange={e =>
                    setForm((f: any) => ({
                      ...f,
                      tipoVendaPadrao: e.target.value || null,
                    }))
                  }
                >
                  <option value="">Definir a cada pedido</option>
                  {TIPOS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Usado como padrão ao criar pedido e para decidir a cópia semanal. Avulso não copia.
                </p>
              </div>
              <div>
                <Label className="text-xs">Período de entrega</Label>
                <select
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={merged.periodoEntrega ?? ""}
                  onChange={e =>
                    setForm((f: any) => ({
                      ...f,
                      periodoEntrega: e.target.value || null,
                    }))
                  }
                >
                  <option value="">Vazio</option>
                  <option value="MANHA">Manhã</option>
                  <option value="TARDE">Tarde</option>
                </select>
              </div>
              <Field
                label="Horário máximo"
                value={merged.horarioMaximoEntrega ?? ""}
                onChange={(v: string) =>
                  setForm((f: any) => ({ ...f, horarioMaximoEntrega: v }))
                }
                type="time"
              />
              <Field
                label="Prazo boleto (dias)"
                value={merged.prazoBoletoDias ?? ""}
                onChange={(v: string) =>
                  setForm((f: any) => ({
                    ...f,
                    prazoBoletoDias: v ? Number(v) : null,
                  }))
                }
                type="number"
              />
              <div>
                <Label className="text-xs">Desconto em boleto (%)</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={
                    merged.descontoBoletoPercentual == null ||
                    merged.descontoBoletoPercentual === ""
                      ? ""
                      : String(merged.descontoBoletoPercentual)
                  }
                  onChange={(e) => {
                    const raw = e.target.value.trim().replace(",", ".");
                    setForm((f: any) => ({
                      ...f,
                      descontoBoletoPercentual:
                        raw === "" || Number.isNaN(Number(raw))
                          ? null
                          : Number(raw),
                    }));
                  }}
                />
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Só no boleto Conta Azul (antecipação até o vencimento). Não altera a NF.
                </p>
              </div>
              <Check
                label="Cobra taxa de entrega"
                checked={Boolean(merged.cobraTaxaEntrega)}
                onChange={(v: boolean) =>
                  setForm((f: any) => ({
                    ...f,
                    cobraTaxaEntrega: v,
                    ...(v ? {} : { valorTaxaEntrega: null }),
                  }))
                }
              />
              {merged.cobraTaxaEntrega && (
                <Field
                  label="Valor taxa de entrega (R$)"
                  value={merged.valorTaxaEntrega ?? ""}
                  onChange={(v: string) =>
                    setForm((f: any) => ({
                      ...f,
                      valorTaxaEntrega: v ? Number(v) : null,
                    }))
                  }
                  type="number"
                />
              )}
              <Check
                label="Acumula pedidos"
                checked={Boolean(merged.acumulaPedidos)}
                onChange={(v: boolean) =>
                  setForm((f: any) => ({ ...f, acumulaPedidos: v }))
                }
              />
              <Field
                label="Dias de acúmulo"
                value={merged.diasAcumulo ?? ""}
                onChange={(v: string) =>
                  setForm((f: any) => ({
                    ...f,
                    diasAcumulo: v ? Number(v) : null,
                  }))
                }
                type="number"
              />
              <Field
                label="Prazo boleto com acúmulo"
                value={merged.prazoBoletoAcumuloDias ?? ""}
                onChange={(v: string) =>
                  setForm((f: any) => ({
                    ...f,
                    prazoBoletoAcumuloDias: v ? Number(v) : null,
                  }))
                }
                type="number"
              />
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold">
                Preços especiais por produto
              </p>
              <div className="grid gap-2 md:grid-cols-3">
                {produtos
                  .filter((p: any) => p.ativo)
                  .map((p: any) => (
                    <div key={p.id}>
                      <Label className="text-xs">
                        {rotuloProdutoCadastro(p, produtos)}
                      </Label>
                      <Input
                        type="number"
                        step="0.01"
                        placeholder={fmtMoney(p.precoBase ?? 0)}
                        value={precosForm[p.id] ?? precos.get(p.id) ?? ""}
                        onChange={e =>
                          setPrecosForm(prev => ({
                            ...prev,
                            [p.id]: e.target.value,
                          }))
                        }
                      />
                    </div>
                  ))}
              </div>
            </div>
            <Button
              disabled={disabled}
              onClick={() =>
                onSalvar({
                  contaAzulCustomerId: clienteId,
                  observacoesGerais: merged.observacoesGerais ?? null,
                  tipoVendaPadrao: merged.tipoVendaPadrao ?? null,
                  periodoEntrega: merged.periodoEntrega ?? null,
                  diasEntrega: diasEntregaSelecionados,
                  horarioMaximoEntrega: merged.horarioMaximoEntrega ?? null,
                  cobraTaxaEntrega: Boolean(merged.cobraTaxaEntrega),
                  valorTaxaEntrega: merged.cobraTaxaEntrega
                    ? merged.valorTaxaEntrega != null && merged.valorTaxaEntrega !== ""
                      ? Number(String(merged.valorTaxaEntrega).replace(",", "."))
                      : null
                    : null,
                  prazoBoletoDias:
                    merged.prazoBoletoDias != null && merged.prazoBoletoDias !== ""
                      ? Number(merged.prazoBoletoDias)
                      : null,
                  descontoBoletoPercentual:
                    merged.descontoBoletoPercentual != null &&
                    merged.descontoBoletoPercentual !== ""
                      ? Number(String(merged.descontoBoletoPercentual).replace(",", "."))
                      : null,
                  acumulaPedidos: Boolean(merged.acumulaPedidos),
                  diasAcumulo:
                    merged.diasAcumulo != null && merged.diasAcumulo !== ""
                      ? Number(merged.diasAcumulo)
                      : null,
                  prazoBoletoAcumuloDias:
                    merged.prazoBoletoAcumuloDias != null &&
                    merged.prazoBoletoAcumuloDias !== ""
                      ? Number(merged.prazoBoletoAcumuloDias)
                      : null,
                  precosEspeciais: Object.entries(precosForm)
                    .filter(([, v]) => v !== "")
                    .map(([produtoId, preco]) => ({
                      produtoId,
                      preco: Number(preco),
                    })),
                })
              }
            >
              Salvar regras
            </Button>

            {/* ───── Padrão de pedido por dia ───── */}
            {regra && (
              <div className="mt-6 rounded-lg border border-blue-200 bg-blue-50/40 p-4 dark:border-blue-900 dark:bg-blue-950/20">
                <p className="mb-1 text-sm font-semibold text-blue-900 dark:text-blue-100">
                  Padrão do pedido (verdade para próximas semanas)
                </p>
                <p className="mb-3 text-[11px] text-blue-700 dark:text-blue-300">
                  Alterações na emissão de pedidos não mudam este padrão. Use "Trazer planos/recorrentes" para gerar pedidos a partir daqui.
                </p>

                {/* Day tabs */}
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {DIAS_ENTREGA_OPCOES.map(({ value, label }) => {
                    const diaData = getPadraoDia(value);
                    const temItens = diaData.itens.length > 0;
                    const selecionado = padraoTab === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setPadraoTab(selecionado ? null : value)}
                        className={`relative min-w-[2.75rem] rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          selecionado
                            ? "border-blue-600 bg-blue-600 text-white"
                            : temItens
                              ? "border-blue-400 bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200"
                              : "border-border bg-background text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {label}
                        {temItens && (
                          <span className="ml-1 inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-blue-700 px-1 text-[9px] text-white">
                            {diaData.itens.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {padraoTab != null && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-semibold">
                        {DIAS_ENTREGA_OPCOES[padraoTab]?.label ?? padraoTab} — Produtos do padrão
                      </p>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 text-[10px]"
                        onClick={() => {
                          const dia = getPadraoDia(padraoTab);
                          setPadraoDia(padraoTab, {
                            ...dia,
                            itens: [
                              ...dia.itens,
                              { produtoId: "", quantidade: "1", observacoes: "" },
                            ],
                          });
                        }}
                      >
                        <Plus className="mr-1 h-3 w-3" /> Produto
                      </Button>
                    </div>
                    {getPadraoDia(padraoTab).itens.length === 0 && (
                      <p className="text-xs text-muted-foreground">
                        Nenhum produto no padrão deste dia. Adicione acima.
                      </p>
                    )}
                    {getPadraoDia(padraoTab).itens.map((item, idx) => {
                      const dia = getPadraoDia(padraoTab);
                      return (
                        <div
                          key={idx}
                          className="flex flex-wrap items-end gap-2 rounded border bg-background p-2"
                        >
                          <div className="min-w-[180px] flex-1">
                            <Label className="text-[10px]">Produto</Label>
                            <select
                              className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                              value={item.produtoId}
                              onChange={e => {
                                const updated = [...dia.itens];
                                updated[idx] = { ...updated[idx], produtoId: e.target.value };
                                setPadraoDia(padraoTab, { ...dia, itens: updated });
                              }}
                            >
                              <option value="">Selecione...</option>
                              {produtosAtivos.map((p: any) => (
                                <option key={p.id} value={p.id}>
                                  {rotuloProdutoCadastro(p, produtos)}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="w-24">
                            <Label className="text-[10px]">Qtd</Label>
                            <Input
                              type="number"
                              step="0.001"
                              min="0"
                              className="h-8 text-xs"
                              value={item.quantidade}
                              onChange={e => {
                                const updated = [...dia.itens];
                                updated[idx] = { ...updated[idx], quantidade: e.target.value };
                                setPadraoDia(padraoTab, { ...dia, itens: updated });
                              }}
                            />
                          </div>
                          <div className="min-w-[120px] flex-1">
                            <Label className="text-[10px]">Obs</Label>
                            <Input
                              className="h-8 text-xs"
                              value={item.observacoes}
                              onChange={e => {
                                const updated = [...dia.itens];
                                updated[idx] = { ...updated[idx], observacoes: e.target.value };
                                setPadraoDia(padraoTab, { ...dia, itens: updated });
                              }}
                              placeholder="Opcional"
                            />
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 px-2 text-destructive"
                            onClick={() => {
                              const updated = dia.itens.filter((_, i) => i !== idx);
                              setPadraoDia(padraoTab, { ...dia, itens: updated });
                            }}
                          >
                            ✕
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={!canEdit || salvarPadrao.isPending}
                    onClick={() => {
                      salvarPadrao.mutate({
                        contaAzulCustomerId: clienteId,
                        padraoPedido: padrao
                          .filter(d => d.itens.some(i => i.produtoId && Number(i.quantidade) > 0))
                          .map(d => ({
                            diaSemana: d.diaSemana,
                            itens: d.itens
                              .filter(i => i.produtoId && Number(i.quantidade) > 0)
                              .map(i => ({
                                produtoId: i.produtoId,
                                quantidade: Number(i.quantidade),
                                observacoes: i.observacoes || null,
                              })),
                          })),
                      });
                    }}
                  >
                    {salvarPadrao.isPending ? "Salvando padrão…" : "Salvar padrão do pedido"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!canEdit || importarPadrao.isPending}
                    onClick={() => {
                      if (
                        !window.confirm(
                          "Importar da emissão desta semana? Isso substitui o padrão atual deste cliente."
                        )
                      )
                        return;
                      importarPadrao.mutate({ contaAzulCustomerId: clienteId });
                    }}
                  >
                    {importarPadrao.isPending
                      ? "Importando…"
                      : "Importar da emissão desta semana"}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ProdutosArea({
  produtosOperacao,
  edit,
  setEdit,
  onSalvar,
  onExcluir,
  canEdit,
}: any) {
  const utils = trpc.useUtils();
  const [buscaCatalogo, setBuscaCatalogo] = useState("");
  const [somenteAtivosContaAzul, setSomenteAtivosContaAzul] = useState(true);
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const catalogo = trpc.comercial.pedidos.catalogoContaAzul.useQuery(
    {
      busca: buscaCatalogo || undefined,
      apenasDisponiveis: true,
      somenteAtivosContaAzul,
    },
    { enabled: canEdit }
  );
  const sincronizar =
    trpc.comercial.pedidos.sincronizarCatalogoContaAzul.useMutation({
      onSuccess: r => {
        if (r.recebidos === 0) {
          toast.error(
            r.busca
              ? `Conta Azul não retornou “${r.busca}”.`
              : "Conta Azul não retornou produtos.",
            {
              description:
                (r.avisos?.length ? r.avisos.slice(0, 2).join(" · ") : "") ||
                "Confira se o produto existe na conta conectada e tente o SKU exato.",
              duration: 12_000,
            },
          );
        } else {
          toast.success(
            `Catálogo: ${r.recebidos} recebidos · ${r.novos} novos · ${r.atualizados} atualizados` +
              (r.ignorados > 0 ? ` · ${r.ignorados} ignorados` : ""),
            r.amostraNomes?.length
              ? { description: r.amostraNomes.slice(0, 5).join(" · ") }
              : undefined,
          );
        }
        void utils.comercial.pedidos.catalogoContaAzul.invalidate();
        void utils.comercial.pedidos.produtos.invalidate();
      },
      onError: e => toast.error(e.message),
    });
  const repararInativos =
    trpc.comercial.pedidos.repararProdutosInativosContaAzul.useMutation({
      onSuccess: r => {
        const n = r.reparo.desativados;
        toast.success(
          n === 0
            ? "Nenhum produto inativo do Conta Azul estava ativo na operação."
            : `${n} produto(s) inativo(s) no Conta Azul foram desativados na operação.`,
          n > 0 && r.reparo.nomes.length
            ? {
                description: r.reparo.nomes.slice(0, 8).join(", ") +
                  (r.reparo.nomes.length > 8 ? "…" : ""),
              }
            : undefined,
        );
        void utils.comercial.pedidos.catalogoContaAzul.invalidate();
        void utils.comercial.pedidos.produtos.invalidate();
      },
      onError: e => toast.error(e.message),
    });
  const importar = trpc.comercial.pedidos.importarProdutosContaAzul.useMutation(
    {
      onSuccess: r => {
        const extra =
          r.ignoradosInativosCa > 0
            ? ` (${r.ignoradosInativosCa} ignorado(s) por estarem inativos no Conta Azul)`
            : "";
        toast.success(
          `${r.importados} produto(s) ativado(s) na operação.${extra}`,
        );
        setSelecionados([]);
        void utils.comercial.pedidos.catalogoContaAzul.invalidate();
        void utils.comercial.pedidos.produtos.invalidate();
      },
      onError: e => toast.error(e.message),
    }
  );

  const p = edit ?? { nome: "", precoBase: "", categoria: "", ativo: true };
  const itensCatalogo = catalogo.data ?? [];
  const todosSelecionados =
    itensCatalogo.length > 0 && selecionados.length === itensCatalogo.length;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-cyan-200 bg-cyan-50/40 p-3 text-sm text-cyan-950 dark:border-cyan-900 dark:bg-cyan-950/20 dark:text-cyan-100">
        Produtos vêm do <strong>Conta Azul</strong>. Sincronize o catálogo
        completo e escolha quais itens entram na operação (pedidos, regras,
        compras e conciliação).
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <Package className="h-4 w-4" /> Disponíveis no Conta Azul
            </CardTitle>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!canEdit || sincronizar.isPending}
                onClick={() =>
                  sincronizar.mutate({
                    busca: buscaCatalogo.trim() || undefined,
                  })
                }
              >
                {sincronizar.isPending
                  ? "Sincronizando catálogo (pode levar alguns minutos)…"
                  : "Sincronizar catálogo"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!canEdit || repararInativos.isPending}
                onClick={() => {
                  if (
                    !window.confirm(
                      "Desativar na operação todos os produtos que estão INATIVOS no Conta Azul? (sincroniza o catálogo antes)",
                    )
                  ) {
                    return;
                  }
                  repararInativos.mutate({ sincronizarAntes: true });
                }}
              >
                {repararInativos.isPending
                  ? "Reparando…"
                  : "Desativar inativos do CA"}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {!canEdit && (
              <p className="rounded-lg bg-muted p-2 text-xs text-muted-foreground">
                Seu perfil pode visualizar, mas não importar produtos.
              </p>
            )}
            <Input
              placeholder="Buscar por nome ou SKU"
              value={buscaCatalogo}
              onChange={e => setBuscaCatalogo(e.target.value)}
            />
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={somenteAtivosContaAzul}
                onChange={e => {
                  setSomenteAtivosContaAzul(e.target.checked);
                  setSelecionados([]);
                }}
              />
              Mostrar somente produtos ativos no Conta Azul
            </label>
            {canEdit && itensCatalogo.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setSelecionados(
                      todosSelecionados
                        ? []
                        : itensCatalogo.map((i: any) => i.id)
                    )
                  }
                >
                  {todosSelecionados ? "Limpar seleção" : "Selecionar todos"}
                </Button>
                <Button
                  size="sm"
                  disabled={selecionados.length === 0 || importar.isPending}
                  onClick={() => importar.mutate({ produtoIds: selecionados })}
                >
                  Ativar selecionados ({selecionados.length})
                </Button>
              </div>
            )}
            <div className="max-h-[420px] space-y-2 overflow-y-auto">
              {catalogo.isLoading ? (
                <p className="text-sm text-muted-foreground">
                  Carregando catálogo…
                </p>
              ) : itensCatalogo.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  Nenhum produto disponível para ativar com o filtro atual. Busque
                  pelo nome, desmarque &quot;somente ativos no Conta Azul&quot; se
                  o item estiver inativo lá, ou sincronize o catálogo.
                </p>
              ) : (
                itensCatalogo.map((prod: any) => (
                  <label
                    key={prod.id}
                    className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 hover:bg-muted/30"
                  >
                    <input
                      type="checkbox"
                      className="mt-1"
                      disabled={!canEdit}
                      checked={selecionados.includes(prod.id)}
                      onChange={e =>
                        setSelecionados(prev =>
                          e.target.checked
                            ? [...prev, prod.id]
                            : prev.filter(id => id !== prod.id)
                        )
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        {rotuloProdutoCadastro(prod, itensCatalogo)}
                        {prod.importadoOperacao && prod.ativo ? (
                          <span className="ml-1 text-xs font-normal text-emerald-700 dark:text-emerald-300">
                            (já na operação)
                          </span>
                        ) : null}
                        {prod.importadoOperacao && !prod.ativo ? (
                          <span className="ml-1 text-xs font-normal text-amber-700 dark:text-amber-300">
                            (desativado — selecione para reativar)
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {prod.sku ? `SKU ${prod.sku} · ` : ""}
                        {fmtMoney(prod.precoBase ?? 0)}
                        {prod.statusContaAzul
                          ? ` · ${prod.statusContaAzul}`
                          : ""}
                      </p>
                    </div>
                  </label>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Configuração operacional
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {!edit ? (
                <p className="text-sm text-muted-foreground">
                  Selecione um produto ativo abaixo para ajustar categoria,
                  preço base e compras.
                </p>
              ) : (
                <>
                  <p className="text-sm font-medium">
                    {rotuloProdutoCadastro(p, produtosOperacao)}
                  </p>
                  {pesoDoProdutoComCatalogo(
                    p.nome,
                    p.modoCompra,
                    produtosOperacao,
                  ) ? (
                    <p className="text-xs text-muted-foreground">
                      Peso:{" "}
                      {pesoDoProdutoComCatalogo(
                        p.nome,
                        p.modoCompra,
                        produtosOperacao,
                      )}
                    </p>
                  ) : null}
                  {p.contaAzulProdutoId && (
                    <p className="text-xs text-muted-foreground">
                      Nome e preço vêm do Conta Azul na sincronização.
                    </p>
                  )}
                  {!p.contaAzulProdutoId && (
                    <Field
                      label="Nome"
                      value={p.nome}
                      onChange={(v: string) => setEdit({ ...p, nome: v })}
                      disabled={!canEdit}
                    />
                  )}
                  <Field
                    label="Preço base (override)"
                    value={p.precoBase ?? ""}
                    onChange={(v: string) => setEdit({ ...p, precoBase: v })}
                    type="number"
                    disabled={!canEdit}
                  />
                  <div>
                    <Label className="text-xs">Categoria</Label>
                    <select
                      disabled={!canEdit}
                      className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                      value={p.categoria ?? ""}
                      onChange={e =>
                        setEdit({ ...p, categoria: e.target.value })
                      }
                    >
                      <option value="">Sem categoria</option>
                      {CATEGORIAS.map(c => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      disabled={!canEdit}
                      onClick={() =>
                        onSalvar({
                          ...p,
                          precoBase:
                            p.precoBase === "" ? null : Number(p.precoBase),
                          ativo: p.ativo ?? true,
                        })
                      }
                    >
                      Salvar ajustes
                    </Button>
                    <Button variant="ghost" onClick={() => setEdit(null)}>
                      Cancelar
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Ativos na operação ({produtosOperacao.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="max-h-[360px] space-y-2 overflow-y-auto p-4">
              {produtosOperacao.map((prod: any) => (
                <div
                  key={prod.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
                >
                  <div>
                    <p className="font-semibold">
                      {rotuloProdutoCadastro(prod, produtosOperacao)}
                      {!prod.ativo && (
                        <span className="text-xs text-muted-foreground">
                          {" "}
                          (inativo)
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {prod.categoria || "sem categoria"}
                      {pesoDoProdutoComCatalogo(
                        prod.nome,
                        prod.modoCompra,
                        produtosOperacao,
                      )
                        ? ` · ${pesoDoProdutoComCatalogo(prod.nome, prod.modoCompra, produtosOperacao)}`
                        : ""}{" "}
                      · {fmtMoney(prod.precoBase ?? 0)}
                      {prod.sku ? ` · SKU ${prod.sku}` : ""}
                      {" · "}usado em {prod.usoPedidos ?? 0} item(ns)
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!canEdit}
                      onClick={() =>
                        setEdit({
                          ...prod,
                          precoBase:
                            prod.precoBase == null
                              ? ""
                              : String(Number(prod.precoBase)),
                        })
                      }
                    >
                      Editar
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!canEdit}
                      onClick={() => onExcluir(prod.id)}
                    >
                      Desativar
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function ComprasArea({
  dia,
  estoque,
  produtos,
  isLoading,
  isAdmin,
  onUpdate,
  onSalvarMixFolha,
}: any) {
  const cfg = estoque?.cfgMix;
  const linhas = estoque?.linhas ?? [];
  const desativados = estoque?.desativados ?? [];
  const totais = estoque?.totais;
  const [mixRef, setMixRef] = useState("");
  const [mixVars, setMixVars] = useState("");
  const produtoIdPorNome = useMemo(
    () => new Map(produtos.map((p: any) => [p.nome, p.id])),
    [produtos]
  );
  const produtoUpdatePayload = (row: any, pid: string | null | undefined) => ({
    produtoId: pid || undefined,
    produtoNome: row.nome,
  });

  useEffect(() => {
    if (!cfg) return;
    setMixRef(cfg.referenciaProduto ?? "");
    setMixVars((cfg.variedades ?? []).join("\n"));
  }, [cfg?.referenciaProduto, cfg?.variedades?.join("|")]);

  if (isLoading) {
    return (
      <p className="text-sm text-muted-foreground">Calculando estoque vivo…</p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2">
        <p className="text-sm text-muted-foreground">
          O volume em <strong>kg a processar</strong> por ingrediente fica em{" "}
          <strong>Produção / Mixes</strong> (ligado aos pedidos do dia).
        </p>
        <Button asChild size="sm" variant="default">
          <Link href={`/comercial/estoque-vivo?dia=${dia}`}>
            Ver kg a processar
          </Link>
        </Button>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShoppingBasket className="h-4 w-4" /> Estoque vivo — compras do dia
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {cfg && (
            <p className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
              Referência «{cfg.referenciaProduto}»:{" "}
              <strong>{cfg.qtdReferencia ?? 0}</strong> un. no dia
              {cfg.variedades?.length > 0
                ? ` → ${cfg.partePorVariedade?.toLocaleString("pt-BR", { maximumFractionDigits: 4 })} un./variedade (${cfg.variedades.length} partes)`
                : ""}
              {" · "}Demais linhas com mix: ×1,34
            </p>
          )}

          {isAdmin && (
            <details className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-semibold">
                Mix folha leve · referência
              </summary>
              <div className="mt-3 space-y-2">
                <Label className="text-xs">
                  Produto referência (nome nos pedidos)
                </Label>
                <Input
                  value={mixRef}
                  onChange={e => setMixRef(e.target.value)}
                />
                <Label className="text-xs">
                  Variedades do mix (1 por linha)
                </Label>
                <textarea
                  className="min-h-[88px] w-full rounded-md border bg-background px-3 py-2 text-sm"
                  value={mixVars}
                  onChange={e => setMixVars(e.target.value)}
                />
                <Button
                  size="sm"
                  onClick={() =>
                    onSalvarMixFolha({
                      referenciaProduto: mixRef.trim(),
                      variedades: mixVars
                        .split(/\r?\n/)
                        .map(l => l.trim())
                        .filter(Boolean),
                    })
                  }
                >
                  Salvar mix folha
                </Button>
                <p className="text-xs text-muted-foreground">
                  Nas variedades listadas, com Mix marcado soma 1/N do total do
                  referência. Demais produtos: Mix aplica +34% sobre a linha.
                </p>
              </div>
            </details>
          )}

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2">Produto</th>
                  <th className="px-3 py-2">Nec.</th>
                  <th className="px-3 py-2">U/K</th>
                  <th className="px-3 py-2" title="Modo unidade">
                    Fat.
                  </th>
                  <th className="px-3 py-2" title="Produtos por 1 kg">
                    Rend.
                  </th>
                  <th className="px-3 py-2">Mix</th>
                  <th className="px-3 py-2">Total</th>
                  {isAdmin ? <th className="px-3 py-2" /> : null}
                </tr>
              </thead>
              <tbody>
                {linhas.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isAdmin ? 8 : 7}
                      className="px-3 py-6 text-center text-muted-foreground"
                    >
                      Nenhum pedido para este dia (ou todos desativados).
                    </td>
                  </tr>
                ) : (
                  linhas.map((row: any) => {
                    const pid = row.produto?.id ?? row.produtoId;
                    const oculto = row.oculto;
                    return (
                      <tr
                        key={row.nome}
                        className={`border-b ${oculto ? "opacity-50" : ""}`}
                      >
                        <td className="px-3 py-2 font-medium">
                          {rotuloProduto(
                            row.nome,
                            row.modoCompra === "kilo" ? "KG" : row.modoCompra,
                          )}
                          {row.inMixFolha ? (
                            <span className="ml-1 rounded bg-lime-500/15 px-1 text-[10px] text-lime-800 dark:text-lime-200">
                              folha
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {row.quantidadePedido}
                        </td>
                        <td className="px-3 py-2">
                          {isAdmin ? (
                            <select
                              className="h-8 rounded-md border bg-background px-1 text-xs"
                              value={
                                row.modoCompra === "kilo" ? "KG" : "UNIDADE"
                              }
                              onChange={e =>
                                onUpdate({
                                  ...produtoUpdatePayload(row, pid),
                                  modoCompra: e.target.value,
                                })
                              }
                            >
                              <option value="UNIDADE">Un.</option>
                              <option value="KG">Kg</option>
                            </select>
                          ) : row.modoCompra === "kilo" ? (
                            "Kg"
                          ) : (
                            "Un."
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {row.modoCompra === "kilo" ? (
                            "—"
                          ) : isAdmin ? (
                            <Input
                              type="number"
                              min={0.01}
                              step={0.01}
                              className="h-8 w-20 text-xs"
                              defaultValue={row.fator ?? ""}
                              placeholder="1"
                              onBlur={e => {
                                const raw = e.target.value.trim();
                                onUpdate({
                                  ...produtoUpdatePayload(row, pid),
                                  fatorCompraUnidade:
                                    raw === ""
                                      ? null
                                      : Number(raw.replace(",", ".")),
                                });
                              }}
                            />
                          ) : (
                            (row.fator ?? "—")
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {row.modoCompra === "unidade" ? (
                            "—"
                          ) : isAdmin ? (
                            <Input
                              type="number"
                              min={0.01}
                              step={0.01}
                              className="h-8 w-20 text-xs"
                              defaultValue={
                                row.rendimento > 0 ? row.rendimento : ""
                              }
                              placeholder="8"
                              onBlur={e => {
                                const raw = e.target.value.trim();
                                onUpdate({
                                  ...produtoUpdatePayload(row, pid),
                                  rendimentoPorKg:
                                    raw === ""
                                      ? null
                                      : Number(raw.replace(",", ".")),
                                });
                              }}
                            />
                          ) : row.rendimento > 0 ? (
                            row.rendimento
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {isAdmin ? (
                            <input
                              type="checkbox"
                              checked={row.mixAtivo}
                              onChange={e =>
                                onUpdate({
                                  ...produtoUpdatePayload(row, pid),
                                  mixAtivo: e.target.checked,
                                })
                              }
                            />
                          ) : row.mixAtivo ? (
                            "Sim"
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-2 font-semibold tabular-nums">
                          {row.comprarTexto}
                          {row.unidadesParaCompra !== row.quantidadePedido && (
                            <span className="ml-1 block text-[10px] font-normal text-muted-foreground">
                              pós-mix:{" "}
                              {row.unidadesParaCompra.toLocaleString("pt-BR", {
                                maximumFractionDigits: 4,
                              })}
                            </span>
                          )}
                        </td>
                        {isAdmin ? (
                          <td className="px-3 py-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 px-2"
                              onClick={() =>
                                onUpdate({
                                  ...produtoUpdatePayload(row, pid),
                                  ocultoListaCompra: !oculto,
                                })
                              }
                            >
                              {oculto ? (
                                <RefreshCcw className="h-3 w-3" />
                              ) : (
                                "−"
                              )}
                            </Button>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })
                )}
              </tbody>
              {linhas.length > 0 && totais && (
                <tfoot>
                  <tr className="bg-muted/30 text-xs font-semibold">
                    <td className="px-3 py-2" colSpan={2}>
                      Totais pedidos: {totais.sumNec}
                    </td>
                    <td colSpan={4} />
                    <td className="px-3 py-2">
                      {totais.sumUn > 0 ? `${totais.sumUn} un.` : ""}
                      {totais.sumUn > 0 && totais.sumKg > 0 ? " · " : ""}
                      {totais.sumKg > 0
                        ? `${totais.sumKg.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg`
                        : ""}
                    </td>
                    {isAdmin ? <td /> : null}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {desativados.length > 0 && (
            <div className="rounded-lg border border-dashed p-3">
              <p className="mb-2 text-xs font-bold uppercase text-muted-foreground">
                Desativados na lista
              </p>
              <ul className="flex flex-wrap gap-2">
                {desativados.map((nome: string) => {
                  const pid = produtoIdPorNome.get(nome);
                  return (
                    <li
                      key={nome}
                      className="flex items-center gap-2 rounded-full border px-2 py-1 text-xs"
                    >
                      <span>{nome}</span>
                      {isAdmin && pid ? (
                        <button
                          type="button"
                          className="text-primary underline"
                          onClick={() =>
                            onUpdate({
                              produtoId: pid,
                              ocultoListaCompra: false,
                            })
                          }
                        >
                          Reativar
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  disabled = false,
}: any) {
  return (
    <div>
      <Label className="text-xs">{label}</Label>
      <Input
        type={type}
        value={value}
        disabled={disabled}
        onChange={e => onChange(e.target.value)}
      />
    </div>
  );
}

function Check({ label, checked, onChange, disabled }: any) {
  return (
    <label
      className={`flex items-center gap-2 rounded-md border p-2 text-sm ${
        disabled ? "cursor-not-allowed opacity-60" : ""
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={e => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}
