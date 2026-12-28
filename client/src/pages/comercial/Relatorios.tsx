import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Check,
  ChevronDown,
  Download,
  Info,
  Phone,
  Search,
  Target,
} from "lucide-react";
import {
  AbcChart,
  AbcParetoChart,
  ChartCard,
  ClienteLink,
  DeltaBadge,
  DrillBanner,
  EmptyChart,
  fmtMoney,
  fmtNumber,
  fmtPct,
  fmtVariacao,
  MargemChart,
  MixChart,
  RiscoChart,
  shortLabel,
} from "./RelatoriosSections";
import {
  clearColumnFilterListScroll,
  columnFilterListScrollTop,
  rememberColumnFilterListScroll,
} from "@/lib/columnTableFilters";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PageHeader } from "@/components/comercial/ui/PageHeader";
import { PeriodoFiltro } from "@/components/comercial/ui/PeriodoFiltro";
import {
  hojeIsoLocal,
  intervaloDoPreset,
  labelPreset,
  primeiroDiaMesIso,
  type PeriodoPreset,
} from "@/lib/comercial/periodo";
import {
  diaIsoAmericaSp,
  labelMesYmCurto,
  listarMesesProjecaoAFrente,
  mesIsoAmericaSp,
} from "@shared/comercial/periodo-america-sp";
import { trpc } from "@/lib/trpc";
import { isTrpcAbortError } from "@/lib/trpc-fetch";
import { ExportMenu } from "@/components/ui/export-menu";
import { exportObjectRows } from "@/lib/exportTableDocument";
import { toast } from "sonner";
import { CLASSES_VENDA_RELATORIO } from "@shared/relatoriosVendasPorClasse";

const REPORTS = [
  { id: "levantamento", label: "Levantamento por unidade" },
  { id: "vendas-cliente", label: "Vendas por cliente" },
  { id: "cmv", label: "CMV" },
  { id: "lucro-margem", label: "Lucro e margem" },
  { id: "abc-clientes", label: "ABC clientes" },
  { id: "abc-produtos", label: "ABC produtos" },
  { id: "margem", label: "Margem por cliente" },
  { id: "clientes", label: "Relação de clientes" },
  { id: "vendas-detalhadas", label: "Vendas detalhadas" },
  { id: "produtos-vendidos", label: "Produtos vendidos" },
  { id: "vendas-por-classe", label: "Vendas por classe" },
  { id: "orcamentos", label: "Orçamentos" },
  { id: "vendas-mes", label: "Vendas por mês" },
  { id: "projecao-volume", label: "Projeção de volume" },
] as const;

type ReportId = "prioridades" | (typeof REPORTS)[number]["id"];

type ClienteSituacaoFiltro = "TODOS" | "ATIVOS" | "INATIVOS";

const CLIENTE_SITUACAO_OPTIONS: Array<{
  value: ClienteSituacaoFiltro;
  label: string;
}> = [
  { value: "TODOS", label: "Todos" },
  { value: "ATIVOS", label: "Ativos" },
  { value: "INATIVOS", label: "Inativos" },
];

const ACTION_REPORTS: Array<{ id: ReportId; label: string }> = [
  { id: "prioridades", label: "Prioridades" },
  { id: "levantamento", label: "Levantamento por unidade" },
  { id: "margem", label: "Margem" },
  { id: "vendas-mes", label: "Mês a mês" },
  { id: "projecao-volume", label: "Projeção volume" },
];

const CHART_COLORS = [
  "#059669",
  "#0ea5e9",
  "#f59e0b",
  "#8b5cf6",
  "#ef4444",
  "#14b8a6",
  "#6366f1",
  "#84cc16",
] as const;

function fmtDate(d: Date | string | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
  });
}

function diasCivis(inicio: Date | string, fim: Date | string): number {
  const a = new Date(`${diaIsoAmericaSp(new Date(inicio))}T12:00:00-03:00`);
  const b = new Date(`${diaIsoAmericaSp(new Date(fim))}T12:00:00-03:00`);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1;
}

function roundMoney(v: number) {
  return Math.round(v * 100) / 100;
}

function roundUnits(v: number) {
  return Math.round(v);
}

function slugFilename(title: string) {
  return title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function exportCsv(
  filename: string,
  rows: Record<string, unknown>[],
  subtitle?: string,
  footers?: Record<string, unknown>[],
  kpis?: { label: string; value: string }[],
) {
  if (!rows.length) return;
  exportObjectRows(rows, {
    title: filename.replace(/\.csv$/i, ""),
    subtitle,
    filename,
    format: "csv",
    footers,
    kpis,
  });
}

function exportPdf(
  title: string,
  filename: string,
  rows: Record<string, unknown>[],
  subtitle?: string,
  footers?: Record<string, unknown>[],
  kpis?: { label: string; value: string }[],
) {
  if (!rows.length) return;
  exportObjectRows(rows, {
    title,
    subtitle,
    filename: filename.replace(/\.csv$/i, ""),
    format: "pdf",
    orientation: Object.keys(rows[0] ?? {}).length > 6 ? "landscape" : "portrait",
    footers,
    kpis,
  });
}

function rowToSearchText(value: unknown): string {
  if (value == null) return "";
  if (Array.isArray(value)) return value.map(rowToSearchText).join(" ");
  if (typeof value === "object") {
    return Object.values(value as Record<string, unknown>)
      .map(rowToSearchText)
      .join(" ");
  }
  return String(value);
}

function TableFilter({
  value,
  onChange,
  total,
  filtered,
  placeholder = "Filtrar planilha...",
}: {
  value: string;
  onChange: (value: string) => void;
  total: number;
  filtered: number;
  placeholder?: string;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <label className="relative min-w-64 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
        />
      </label>
      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
        {filtered === total
          ? `${fmtNumber(total)} linhas`
          : `${fmtNumber(filtered)} de ${fmtNumber(total)} linhas`}
      </span>
    </div>
  );
}

type ColumnFilterState = {
  selected?: string[];
};

type SortState = {
  reportId: string;
  columnKey: string;
  direction: "asc" | "desc";
} | null;

type ColumnOption = {
  label: string;
  value: string;
};

function ColumnHeaderFilter({
  label,
  filterKey,
  options,
  selected,
  sortDirection,
  isOpen,
  onOpenChange,
  onSort,
  onToggleValue,
  onSelectAll,
  onClearAll,
  align = "left",
}: {
  label: string;
  filterKey: string;
  options: ColumnOption[];
  selected?: string[];
  sortDirection?: "asc" | "desc";
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSort: (direction: "asc" | "desc") => void;
  onToggleValue: (value: string) => void;
  onSelectAll: () => void;
  onClearAll: () => void;
  align?: "left" | "right" | "center";
}) {
  const [search, setSearch] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const restoringScroll = useRef(false);
  const selectedSet = new Set(selected ?? []);
  const hasActiveFilter = selected != null && selected.length > 0;
  const pickingMode = selected != null && selected.length === 0;
  const visibleOptions = options.filter(option =>
    option.label.toLowerCase().includes(search.trim().toLowerCase())
  );

  const rememberScroll = () => {
    rememberColumnFilterListScroll(filterKey, listRef.current?.scrollTop ?? 0);
  };

  useLayoutEffect(() => {
    if (!isOpen) {
      clearColumnFilterListScroll(filterKey);
      return;
    }
    const list = listRef.current;
    if (!list) return;
    const saved = columnFilterListScrollTop(filterKey);
    restoringScroll.current = true;
    list.scrollTop = saved;
    const frame = requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = saved;
      restoringScroll.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [filterKey, isOpen, selected, visibleOptions.length]);

  return (
    <div
      className={[
        "relative min-w-28",
        align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left",
      ].join(" ")}
    >
      <button
        type="button"
        onClick={e => {
          e.stopPropagation();
          onOpenChange(!isOpen);
        }}
        className={[
          "inline-flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-xs font-bold transition",
          hasActiveFilter || sortDirection || pickingMode
            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
            : "bg-transparent text-slate-900 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-white/10",
        ].join(" ")}
      >
        <span>{label}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" />
      </button>
      {isOpen ? (
        <div
          className="absolute left-0 top-full z-50 mt-1 w-72 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-xl dark:border-white/10 dark:bg-slate-950"
          onClick={e => e.stopPropagation()}
        >
          <div className="mb-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onSort("asc")}
              className={[
                "inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-bold",
                sortDirection === "asc"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 text-slate-700 hover:bg-slate-50",
              ].join(" ")}
            >
              <ArrowDownAZ className="h-3.5 w-3.5" />
              A-Z / menor
            </button>
            <button
              type="button"
              onClick={() => onSort("desc")}
              className={[
                "inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-bold",
                sortDirection === "desc"
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 text-slate-700 hover:bg-slate-50",
              ].join(" ")}
            >
              <ArrowUpAZ className="h-3.5 w-3.5" />
              Z-A / maior
            </button>
          </div>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={`Buscar ${label.toLowerCase()}`}
            className="mb-2 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-normal text-slate-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20 dark:border-white/10 dark:bg-slate-900 dark:text-slate-100"
          />
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  rememberScroll();
                  onSelectAll();
                }}
                className="text-xs font-bold text-emerald-700 hover:underline dark:text-emerald-300"
              >
                Selecionar todos
              </button>
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  rememberScroll();
                  onClearAll();
                }}
                className="text-xs font-bold text-red-700 hover:underline dark:text-red-300"
              >
                Limpar todos
              </button>
            </div>
            <span className="text-xs font-semibold text-slate-500">
              {hasActiveFilter
                ? `${selectedSet.size}/${options.length}`
                : pickingMode
                  ? "Marque o que ver"
                  : `Todos (${options.length})`}
            </span>
          </div>
          <div
            ref={listRef}
            onScroll={() => {
              if (restoringScroll.current) return;
              rememberScroll();
            }}
            className="max-h-56 space-y-1 overflow-y-auto pr-1"
          >
            {visibleOptions.length ? (
              visibleOptions.map(option => {
                const checked =
                  selected == null || selectedSet.has(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      rememberScroll();
                      onToggleValue(option.value);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/10"
                  >
                    <span
                      className={[
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                        checked
                          ? "border-emerald-500 bg-emerald-500 text-white"
                          : "border-slate-300 bg-white dark:border-white/20 dark:bg-slate-900",
                      ].join(" ")}
                    >
                      {checked ? <Check className="h-3 w-3" /> : null}
                    </span>
                    <span className="truncate">{option.label}</span>
                  </button>
                );
              })
            ) : (
              <div className="rounded-lg bg-slate-50 px-2 py-2 text-xs text-slate-500 dark:bg-white/5">
                Nenhum valor encontrado.
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function columnValueLabel(value: unknown): string {
  const text = rowToSearchText(value).trim();
  return text || "—";
}

function compareColumnValues(a: unknown, b: unknown): number {
  const an = Number(a);
  const bn = Number(b);
  if (Number.isFinite(an) && Number.isFinite(bn)) {
    return an - bn;
  }
  return columnValueLabel(a).localeCompare(columnValueLabel(b), "pt-BR", {
    numeric: true,
    sensitivity: "base",
  });
}

function uniqueColumnOptions<T>(
  rows: T[],
  column?: ColumnFilterDef<T>
): ColumnOption[] {
  if (!column) return [];
  const values = new Map<string, string>();
  for (const row of rows) {
    const label = columnValueLabel(column.value(row));
    values.set(label, label);
  }
  return Array.from(values.values())
    .sort((a, b) =>
      a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" })
    )
    .map(value => ({ label: value, value }));
}

type ColumnFilterDef<T> = {
  key: string;
  label: string;
  value: (row: T) => unknown;
};

type TotalDef<T> = {
  key: string;
  label: string;
  value: (row: T) => number | null | undefined;
  format?: (value: number) => string;
};

function repartirParticipacaoAbc<T extends { id: string; valor: number }>(rows: T[]) {
  const total = rows.reduce((soma, row) => soma + Number(row.valor ?? 0), 0);
  let acumulado = 0;
  const acumuladoPorId = new Map<string, number>();
  for (const row of [...rows].sort(
    (a, b) => Number(b.valor) - Number(a.valor) || String(a.id).localeCompare(String(b.id)),
  )) {
    acumulado += Number(row.valor ?? 0);
    acumuladoPorId.set(String(row.id), total > 0 ? acumulado / total : 0);
  }
  return rows.map(row => ({
    ...row,
    participacao: total > 0 ? Number(row.valor ?? 0) / total : 0,
    acumulado: acumuladoPorId.get(String(row.id)) ?? 0,
  }));
}

function TotalsBar<T>({
  rows,
  totals,
}: {
  rows: T[];
  totals: TotalDef<T>[];
}) {
  if (!totals.length) return null;

  return (
    <div className="mb-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {totals.map(total => {
        const value = rows.reduce((sum, row) => sum + Number(total.value(row) ?? 0), 0);
        return (
          <div
            key={total.key}
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-400/25 dark:bg-emerald-950/20"
          >
            <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
              Total {total.label}
            </div>
            <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
              {total.format ? total.format(value) : fmtNumber(value)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Section({
  title,
  description,
  children,
  rows,
  exportSubtitle,
  exportFilename,
  exportFooters,
  exportKpis,
}: {
  title: string;
  description: string;
  children: ReactNode;
  rows?: Record<string, unknown>[];
  exportSubtitle?: string;
  exportFilename?: string;
  exportFooters?: Record<string, unknown>[];
  exportKpis?: { label: string; value: string }[];
}) {
  const fileBase = exportFilename ?? slugFilename(title);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-white/5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-950 dark:text-slate-100">
            {title}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {description}
          </p>
          {exportSubtitle ? (
            <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              {exportSubtitle}
            </p>
          ) : null}
        </div>
        {rows?.length ? (
          <ExportMenu
            label="Exportar"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 h-auto"
            onExportCsv={() =>
              exportCsv(
                `${fileBase}.csv`,
                rows,
                exportSubtitle,
                exportFooters,
                exportKpis
              )
            }
            onExportPdf={() =>
              exportPdf(
                title,
                `${fileBase}.pdf`,
                rows,
                exportSubtitle,
                exportFooters,
                exportKpis
              )
            }
          />
        ) : null}
      </div>
      {children}
    </section>
  );
}

function TableCapNotice({
  total,
  cap,
  showingAll,
  onShowAll,
}: {
  total: number;
  cap: number;
  showingAll: boolean;
  onShowAll: () => void;
}) {
  if (showingAll || total <= cap) return null;
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950 dark:border-sky-400/30 dark:bg-sky-950/20 dark:text-sky-100">
      <p>
        Mostrando as <strong>{cap}</strong> linhas mais recentes de{" "}
        <strong>{total}</strong>. O exportar inclui o período inteiro.
      </p>
      <button
        type="button"
        className="rounded-lg bg-sky-600 px-3 py-1 text-xs font-bold text-white hover:bg-sky-700"
        onClick={onShowAll}
      >
        Mostrar todas
      </button>
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-400/30 dark:bg-amber-950/20 dark:text-amber-200">
      <Info className="mt-0.5 h-4 w-4 shrink-0" />
      <p>{children}</p>
    </div>
  );
}

type ComercialPriority = {
  id: string;
  tipo: string;
  titulo: string;
  detalhe: string;
  acao: string;
  valor?: string;
  report?: ReportId;
  drillValue?: string;
  tone: "red" | "amber" | "emerald" | "sky";
};

const priorityToneClass: Record<ComercialPriority["tone"], string> = {
  red: "border-red-200 bg-red-50 text-red-950 dark:border-red-400/25 dark:bg-red-950/20 dark:text-red-100",
  amber:
    "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-400/25 dark:bg-amber-950/20 dark:text-amber-100",
  emerald:
    "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-400/25 dark:bg-emerald-950/20 dark:text-emerald-100",
  sky: "border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-400/25 dark:bg-sky-950/20 dark:text-sky-100",
};

function isClienteAtivo(situacao: unknown) {
  return String(situacao ?? "").toUpperCase() !== "INATIVO";
}

function Table({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-[320px] overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10">
      {children}
    </div>
  );
}

const ReportExportContext = createContext({
  exportSubtitle: "",
  periodoIsoInicio: "",
  periodoIsoFim: "",
});

function ReportSection({
  title,
  description,
  children,
  rows,
  exportFooters,
  exportKpis,
  exportSubtitleExtra,
}: {
  title: string;
  description: string;
  children: ReactNode;
  rows?: Record<string, unknown>[];
  exportFooters?: Record<string, unknown>[];
  exportKpis?: { label: string; value: string }[];
  exportSubtitleExtra?: string;
}) {
  const { exportSubtitle, periodoIsoInicio, periodoIsoFim } =
    useContext(ReportExportContext);
  return (
    <Section
      title={title}
      description={description}
      rows={rows}
      exportSubtitle={
        exportSubtitleExtra
          ? `${exportSubtitle} ${exportSubtitleExtra}`
          : exportSubtitle
      }
      exportFilename={`${slugFilename(title)}_${periodoIsoInicio}_a_${periodoIsoFim}`}
      exportFooters={exportFooters}
      exportKpis={exportKpis}
    >
      {children}
    </Section>
  );
}

export function Relatorios() {
  const [preset, setPreset] = useState<PeriodoPreset>("mes_atual");
  const [customInicio, setCustomInicio] = useState(primeiroDiaMesIso);
  const [customFim, setCustomFim] = useState(hojeIsoLocal);
  const [active, setActive] = useState<ReportId>("prioridades");
  const [mostrarTodasLinhas, setMostrarTodasLinhas] = useState(false);
  const [metricaCliente, setMetricaCliente] = useState<
    "valorBruto" | "valorLiquido" | "totalVendido" | "ticketMedio"
  >("valorBruto");
  const [metricaMes, setMetricaMes] = useState<
    "valorBruto" | "valorLiquido" | "frete" | "desconto"
  >("valorLiquido");
  const [levantamentoMetrica, setLevantamentoMetrica] = useState<
    "volume" | "faturamento"
  >("volume");
  const [levantamentoFiltro, setLevantamentoFiltro] = useState("");
  const [clienteSituacao, setClienteSituacao] =
    useState<ClienteSituacaoFiltro>("TODOS");
  const [mesesProjecao, setMesesProjecao] = useState(3);
  const [tableFilters, setTableFilters] = useState<Record<string, string>>({});
  const [columnFilters, setColumnFilters] = useState<
    Record<string, Record<string, ColumnFilterState>>
  >({});
  const [openColumnFilter, setOpenColumnFilter] = useState<string | null>(null);
  const [sortState, setSortState] = useState<SortState>(null);
  const [drill, setDrill] = useState<{ report: ReportId; value: string } | null>(
    null
  );
  const [editandoClasses, setEditandoClasses] = useState(false);
  const [rascunhoProdutoClasse, setRascunhoProdutoClasse] = useState<
    Record<string, string>
  >({});
  const [classesExtras, setClassesExtras] = useState<string[]>([]);
  const [novaClasseNome, setNovaClasseNome] = useState("");
  const utils = trpc.useUtils();
  const { inicio, fim } = useMemo(
    () => intervaloDoPreset(preset, { inicio: customInicio, fim: customFim }),
    [preset, customInicio, customFim]
  );
  useEffect(() => {
    setMostrarTodasLinhas(false);
    setEditandoClasses(false);
    setRascunhoProdutoClasse({});
    setClassesExtras([]);
    setNovaClasseNome("");
  }, [active, inicio, fim, clienteSituacao]);
  const q = trpc.comercial.relatorios.resumo.useQuery(
    { inicio, fim, clienteSituacao },
    {
      staleTime: 30_000,
      retry: (failureCount, err) => {
        if (isTrpcAbortError(err)) return false;
        return failureCount < 1;
      },
    }
  );
  const data = q.data;
  const salvarMapaClasses =
    trpc.comercial.relatorios.salvarMapaVendasPorClasse.useMutation({
      onSuccess: async () => {
        toast.success("Classes do relatório salvas (cadastro do produto intacto).");
        setEditandoClasses(false);
        setRascunhoProdutoClasse({});
        setClassesExtras([]);
        setNovaClasseNome("");
        await utils.comercial.relatorios.resumo.invalidate();
      },
      onError: e => toast.error(e.message),
    });
  const levantamentoVista = useMemo(() => {
    const linhasBase = data?.levantamento?.linhas ?? [];
    const termo = levantamentoFiltro.trim().toLocaleLowerCase("pt-BR");
    const filtradas = linhasBase.filter(
      linha => !termo || linha.cliente.toLocaleLowerCase("pt-BR").includes(termo),
    );
    const porFaturamento = levantamentoMetrica === "faturamento";
    const linhas = [...filtradas].sort((a, b) =>
      porFaturamento
        ? b.faturamento - a.faturamento || a.cliente.localeCompare(b.cliente, "pt-BR")
        : b.totalUn - a.totalUn || a.cliente.localeCompare(b.cliente, "pt-BR"),
    );
    const volumeTotal = linhas.reduce((soma, linha) => soma + linha.totalUn, 0);
    const faturamentoTotal = linhas.reduce((soma, linha) => soma + linha.faturamento, 0);
    const volumeQ1 = linhas.reduce((soma, linha) => soma + linha.q1, 0);
    const volumeQ2 = linhas.reduce((soma, linha) => soma + linha.q2, 0);
    const faturamentoQ1 = linhas.reduce((soma, linha) => soma + linha.faturamentoQ1, 0);
    const faturamentoQ2 = linhas.reduce((soma, linha) => soma + linha.faturamentoQ2, 0);
    const base = porFaturamento ? faturamentoTotal : volumeTotal;
    const comShare = linhas.map(linha => ({
      ...linha,
      shareVista:
        base > 0 ? (porFaturamento ? linha.faturamento : linha.totalUn) / base : 0,
    }));
    const top = comShare.slice(0, 3);
    const topBase = top.reduce(
      (soma, linha) => soma + (porFaturamento ? linha.faturamento : linha.totalUn),
      0,
    );
    return {
      porFaturamento,
      linhas: comShare,
      volumeTotal,
      faturamentoTotal,
      volumeQ1,
      volumeQ2,
      faturamentoQ1,
      faturamentoQ2,
      vendas: linhas.reduce((soma, linha) => soma + linha.vendas, 0),
      unidades: linhas.length,
      precoMedio: volumeTotal > 0 ? faturamentoTotal / volumeTotal : 0,
      mediaPorUnidade: linhas.length > 0 ? volumeTotal / linhas.length : 0,
      faturamentoMedioPorUnidade: linhas.length > 0 ? faturamentoTotal / linhas.length : 0,
      variacaoQ2: porFaturamento
        ? faturamentoQ1 > 0
          ? (faturamentoQ2 - faturamentoQ1) / faturamentoQ1
          : faturamentoQ2 > 0
            ? 1
            : null
        : volumeQ1 > 0
          ? (volumeQ2 - volumeQ1) / volumeQ1
          : volumeQ2 > 0
            ? 1
            : null,
      top3: {
        nomes: top.map(linha => linha.cliente).join(" + "),
        volume: top.reduce((soma, linha) => soma + linha.totalUn, 0),
        faturamento: top.reduce((soma, linha) => soma + linha.faturamento, 0),
        share: base > 0 ? topBase / base : 0,
      },
    };
  }, [data?.levantamento, levantamentoFiltro, levantamentoMetrica]);

  const topClientesChart = useMemo(
    () =>
      (data?.maioresClientes ?? []).slice(0, 12).map((r: any) => ({
        cliente: shortLabel(r.cliente),
        valor: Number(r[metricaCliente] ?? 0),
      })),
    [data?.maioresClientes, metricaCliente]
  );
  const chartVendasCliente = useMemo(
    () =>
      (data?.vendasPorCliente ?? []).slice(0, 12).map((r: any) => ({
        cliente: shortLabel(r.cliente),
        nome: r.cliente,
        valorBruto: Number(r.valorBruto ?? 0),
        itens: Number(r.quantidadeItens ?? 0),
      })),
    [data?.vendasPorCliente]
  );
  const chartCmv = useMemo(
    () =>
      (data?.cmv.linhas ?? []).slice(0, 12).map((r: any) => ({
        produto: shortLabel(r.produto),
        receita: Number(r.valorBruto ?? 0),
        custo: Number(r.custoTotal ?? 0),
        margem: Number(r.margemLucro ?? 0),
      })),
    [data?.cmv.linhas]
  );
  const vistaVendasPorClasse = useMemo(() => {
    const baseProdutos = data?.produtosPorClasse ?? [];
    const produtos = editandoClasses
      ? baseProdutos.map((p: any) => {
          const classe =
            rascunhoProdutoClasse[p.produto] ?? p.classe ?? p.classeBase;
          return { ...p, classe, sobrescrito: classe !== p.classeBase };
        })
      : baseProdutos;
    const porClasse = new Map<
      string,
      {
        classe: string;
        quantidade: number;
        valorBruto: number;
        produtos: number;
        itens: number;
      }
    >();
    for (const p of produtos) {
      const agg = porClasse.get(p.classe) ?? {
        classe: p.classe,
        quantidade: 0,
        valorBruto: 0,
        produtos: 0,
        itens: 0,
      };
      agg.quantidade += Number(p.quantidade ?? 0);
      agg.valorBruto += Number(p.valorBruto ?? 0);
      agg.produtos += 1;
      porClasse.set(p.classe, agg);
    }
    const totalBruto = Array.from(porClasse.values()).reduce(
      (s, c) => s + c.valorBruto,
      0
    );
    const vendasPorClasse = Array.from(porClasse.values())
      .map(c => ({
        ...c,
        participacao: totalBruto > 0 ? c.valorBruto / totalBruto : 0,
      }))
      .sort((a, b) => b.valorBruto - a.valorBruto);
    for (const p of produtos) {
      const totalClasse = porClasse.get(p.classe)?.valorBruto ?? 0;
      p.participacaoClasse =
        totalClasse > 0 ? Number(p.valorBruto ?? 0) / totalClasse : 0;
    }
    const chart = vendasPorClasse.map(r => ({
      name: r.classe,
      value: Number(r.valorBruto ?? 0),
      quantidade: Number(r.quantidade ?? 0),
      participacao: Number(r.participacao ?? 0),
    }));
    const classesOpcoes = Array.from(
      new Set([
        ...CLASSES_VENDA_RELATORIO,
        ...(data?.classesDisponiveis ?? []),
        ...classesExtras,
        ...Object.values(rascunhoProdutoClasse),
        ...produtos.map((p: any) => p.classe),
      ])
    )
      .map(c => String(c).trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, "pt-BR"));
    return { produtos, vendasPorClasse, chart, classesOpcoes };
  }, [
    data?.produtosPorClasse,
    data?.classesDisponiveis,
    editandoClasses,
    rascunhoProdutoClasse,
    classesExtras,
  ]);
  const chartVendasPorClasse = vistaVendasPorClasse.chart;

  const nMesesProjecao = Math.min(Math.max(mesesProjecao, 1), 12);
  const projecaoVolumeView = useMemo(() => {
    const base = data?.projecaoVolume;
    if (!base) {
      return {
        mesesBase: [] as string[],
        mesesProjecao: [] as string[],
        labelsProjecao: [] as string[],
        nMesesBase: 0,
        produtos: [] as Array<{
          produto: string;
          quantidadeMediaMensal: number;
          valorMediaMensal: number;
          quantidadeProjetada: number;
          valorProjetado: number;
          quantidadeTotal: number;
          valorBrutoTotal: number;
        }>,
        totais: {
          quantidadeMediaMensal: 0,
          valorMediaMensal: 0,
          quantidadeProjetada: 0,
          valorProjetado: 0,
        },
      };
    }
    const ultimoBase =
      base.mesesBase[base.mesesBase.length - 1] ??
      mesIsoAmericaSp(inicio);
    const mesesProj = listarMesesProjecaoAFrente(ultimoBase, nMesesProjecao);
    const produtos = (base.produtos ?? []).map((p: any) => {
      const qtdMedia = roundUnits(Number(p.quantidadeMediaMensal ?? 0));
      const valorMedia = roundMoney(Number(p.valorMediaMensal ?? 0));
      return {
        produto: String(p.produto),
        quantidadeTotal: roundUnits(Number(p.quantidadeTotal ?? 0)),
        valorBrutoTotal: roundMoney(Number(p.valorBrutoTotal ?? 0)),
        quantidadeMediaMensal: qtdMedia,
        valorMediaMensal: valorMedia,
        quantidadeProjetada: roundUnits(qtdMedia * nMesesProjecao),
        valorProjetado: roundMoney(valorMedia * nMesesProjecao),
      };
    });
    const qtdMediaTotal = roundUnits(
      Number(base.totais?.quantidadeMediaMensal ?? 0)
    );
    const valorMediaTotal = roundMoney(
      Number(base.totais?.valorMediaMensal ?? 0)
    );
    return {
      mesesBase: base.mesesBase as string[],
      mesesProjecao: mesesProj,
      labelsProjecao: mesesProj.map(labelMesYmCurto),
      nMesesBase: Number(base.nMesesBase ?? base.mesesBase.length ?? 1),
      produtos,
      totais: {
        quantidadeMediaMensal: qtdMediaTotal,
        valorMediaMensal: valorMediaTotal,
        quantidadeProjetada: roundUnits(qtdMediaTotal * nMesesProjecao),
        valorProjetado: roundMoney(valorMediaTotal * nMesesProjecao),
      },
    };
  }, [data?.projecaoVolume, nMesesProjecao, inicio]);

  const chartProjecaoVolume = useMemo(
    () =>
      projecaoVolumeView.produtos.slice(0, 12).map(r => ({
        produto: shortLabel(r.produto),
        unidades: r.quantidadeProjetada,
        faturamento: r.valorProjetado,
      })),
    [projecaoVolumeView.produtos]
  );
  const chartClientesSemVenda = useMemo(
    () =>
      (data?.clientesSemVendas ?? [])
        .filter((r: any) => r.diasSemVenda != null)
        .slice(0, 15)
        .map((r: any) => ({
          cliente: shortLabel(r.cliente),
          dias: Number(r.diasSemVenda ?? 0),
        })),
    [data?.clientesSemVendas]
  );
  const chartClientesSituacao = useMemo(() => {
    const totals = new Map<string, number>();
    for (const cliente of data?.clientes ?? []) {
      const key = (cliente as any).situacao ?? "Sem situação";
      totals.set(key, (totals.get(key) ?? 0) + 1);
    }
    return Array.from(totals.entries()).map(([name, value]) => ({
      name,
      value,
    }));
  }, [data?.clientes]);
  const chartProdutosVendidos = useMemo(
    () =>
      (data?.produtosVendidosDetalhados ?? [])
        .reduce((acc: any[], item: any) => {
          const found = acc.find(row => row.produto === item.produto);
          if (found) {
            found.quantidade += Number(item.quantidade ?? 0);
            found.valorTotal += Number(item.valorTotal ?? 0);
            return acc;
          }
          acc.push({
            produto: item.produto,
            label: shortLabel(item.produto),
            quantidade: Number(item.quantidade ?? 0),
            valorTotal: Number(item.valorTotal ?? 0),
          });
          return acc;
        }, [])
        .sort((a: any, b: any) => b.valorTotal - a.valorTotal)
        .slice(0, 12),
    [data?.produtosVendidosDetalhados]
  );
  const chartVendasDetalhadas = useMemo(
    () =>
      (data?.vendasPorMes ?? []).map((r: any) => ({
        mes: r.mes,
        bruto: Number(r.valorBruto ?? 0),
        liquido: Number(r.valorLiquido ?? 0),
        pedidos: Number(r.vendas ?? 0),
      })),
    [data?.vendasPorMes]
  );
  const chartOrcamentos = useMemo(
    () =>
      (data?.orcamentos ?? [])
        .reduce((acc: any[], item: any) => {
          const status = item.status ?? "Sem status";
          const found = acc.find(row => row.status === status);
          if (found) {
            found.valorBruto += Number(item.valorBruto ?? 0);
            found.quantidade += 1;
            return acc;
          }
          acc.push({
            status,
            valorBruto: Number(item.valorBruto ?? 0),
            quantidade: 1,
          });
          return acc;
        }, [])
        .sort((a: any, b: any) => b.valorBruto - a.valorBruto),
    [data?.orcamentos]
  );
  const chartLucroMargem = useMemo(
    () =>
      (data?.lucroMargemMes ?? []).map((r: any) => ({
        ...r,
        receita: Number(r.valorLiquido ?? r.valorBruto ?? 0),
      })),
    [data?.lucroMargemMes]
  );
  const prioridades = useMemo<ComercialPriority[]>(() => {
    if (!data) return [];
    const items: ComercialPriority[] = [];

    for (const r of (data.clientesRisco ?? []).slice(0, 3)) {
      items.push({
        id: `risco-${r.clienteId}`,
        tipo: "Recuperar agora",
        titulo: r.cliente,
        detalhe: `${r.motivo}. Antes: ${fmtMoney(r.valorAnterior)} | agora: ${fmtMoney(r.valorAtual)}.`,
        acao: "O vendedor deve chamar hoje e perguntar se houve problema, falta de produto ou troca de fornecedor.",
        valor: fmtVariacao(r.variacaoValor),
        tone: "red",
      });
    }

    for (const r of (data.clientesSemVendas ?? [])
      .filter((row: any) => isClienteAtivo(row.situacao) && Number(row.diasSemVenda ?? 0) >= 30)
      .slice(0, 3)) {
      items.push({
        id: `sem-venda-${r.id}`,
        tipo: "Reativar",
        titulo: r.cliente,
        detalhe: `Sem compra há ${fmtNumber(r.diasSemVenda)} dias. Última venda: ${fmtDate(r.ultimaVenda)}.`,
        acao: "Enviar mensagem simples: conferir demanda da semana e oferecer o mix que ele costumava comprar.",
        tone: "amber",
      });
    }

    for (const r of (data.mixProdutosCliente ?? [])
      .filter((row: any) => (row.oportunidadesCrossSell?.length ?? 0) > 0)
      .slice(0, 3)) {
      const sugestoes = r.oportunidadesCrossSell.slice(0, 2).join(" + ");
      items.push({
        id: `cross-${r.clienteId}`,
        tipo: "Vender mais",
        titulo: r.cliente,
        detalhe: `Já compra: ${r.topProdutos || "mix não identificado"}.`,
        acao: `Na próxima conversa, oferecer ${sugestoes}.`,
        valor: fmtMoney(r.valorBruto),
        tone: "emerald",
      });
    }

    for (const r of (data.margemPorCliente ?? [])
      .filter((row: any) => row.margemLucro != null && row.valorLiquido >= 300 && row.margemLucro < 0.18)
      .slice(0, 2)) {
      items.push({
        id: `margem-${r.clienteId}`,
        tipo: "Proteger margem",
        titulo: r.cliente,
        detalhe: `Receita ${fmtMoney(r.valorLiquido)} com margem de ${fmtPct(r.margemLucro)}.`,
        acao: "Revisar preço, desconto ou custo antes de tentar vender mais para este cliente.",
        valor: fmtPct(r.margemLucro),
        report: "margem",
        drillValue: r.cliente,
        tone: "sky",
      });
    }

    return items.slice(0, 8);
  }, [data]);
  const focoComercial = useMemo(() => {
    if (!data) {
      return {
        contatosHoje: 0,
        crossSell: 0,
        clientesAtivos: 0,
        receita: 0,
      };
    }
    return {
      contatosHoje:
        (data.clientesRisco?.length ?? 0) +
        (data.clientesSemVendas ?? []).filter(
          (row: any) => isClienteAtivo(row.situacao) && Number(row.diasSemVenda ?? 0) >= 30
        ).length,
      crossSell: (data.mixProdutosCliente ?? []).filter(
        (row: any) => (row.oportunidadesCrossSell?.length ?? 0) > 0
      ).length,
      clientesAtivos: data.comparacaoPeriodo?.clientesAtivos?.atual ?? 0,
      receita: data.comparacaoPeriodo?.valorLiquido?.atual ?? 0,
    };
  }, [data]);

  const setTableFilter = (id: string, value: string) => {
    setTableFilters(current => ({ ...current, [id]: value }));
  };
  const clearColumnFilters = (id: string) => {
    setColumnFilters(current => ({ ...current, [id]: {} }));
  };
  const hasColumnFilters = (id: string) =>
    Object.values(columnFilters[id] ?? {}).some(
      filter => filter.selected != null && filter.selected.length > 0
    );
  const toggleColumnValue = (id: string, key: string, value: string) => {
    const column = columnsByReport[id]?.find(c => c.key === key);
    const allValues = uniqueColumnOptions(rawRowsByReport[id] ?? [], column).map(
      option => option.value
    );
    setColumnFilters(current => {
      const currentReport = current[id] ?? {};
      const currentFilter = currentReport[key] ?? {};
      const selected = new Set(currentFilter.selected ?? allValues);
      if (selected.has(value)) selected.delete(value);
      else selected.add(value);
      return {
        ...current,
        [id]: {
          ...currentReport,
          [key]: { selected: Array.from(selected) },
        },
      };
    });
  };
  const selectAllColumnValues = (id: string, key: string) => {
    const column = columnsByReport[id]?.find(c => c.key === key);
    const allValues = uniqueColumnOptions(rawRowsByReport[id] ?? [], column).map(
      option => option.value
    );
    setColumnFilters(current => ({
      ...current,
      [id]: {
        ...(current[id] ?? {}),
        [key]: { selected: allValues },
      },
    }));
  };
  const clearAllColumnValues = (id: string, key: string) => {
    setColumnFilters(current => ({
      ...current,
      [id]: {
        ...(current[id] ?? {}),
        [key]: { selected: [] },
      },
    }));
  };
  const setColumnSort = (
    id: string,
    key: string,
    direction: "asc" | "desc"
  ) => {
    setSortState(current =>
      current?.reportId === id &&
      current.columnKey === key &&
      current.direction === direction
        ? null
        : { reportId: id, columnKey: key, direction }
    );
  };
  const columnHeader = (
    id: string,
    key: string,
    label: string,
    align: "left" | "right" | "center" = "left"
  ) => (
    <ColumnHeaderFilter
      label={label}
      filterKey={`${id}:${key}`}
      align={align}
      options={uniqueColumnOptions(
        rawRowsByReport[id] ?? [],
        columnsByReport[id]?.find(column => column.key === key)
      )}
      selected={columnFilters[id]?.[key]?.selected}
      sortDirection={
        sortState?.reportId === id && sortState.columnKey === key
          ? sortState.direction
          : undefined
      }
      isOpen={openColumnFilter === `${id}:${key}`}
      onOpenChange={open =>
        setOpenColumnFilter(open ? `${id}:${key}` : null)
      }
      onSort={direction => setColumnSort(id, key, direction)}
      onToggleValue={value => toggleColumnValue(id, key, value)}
      onSelectAll={() => selectAllColumnValues(id, key)}
      onClearAll={() => clearAllColumnValues(id, key)}
    />
  );
  const filterRows = <T,>(id: string, rows: T[]): T[] => {
    const needle = (tableFilters[id] ?? "").trim().toLowerCase();
    const afterGlobal = needle
      ? rows.filter(row =>
          rowToSearchText(row).toLowerCase().includes(needle)
        )
      : rows;
    return sortRows(
      id,
      filterRowsColumns(
        id,
        afterGlobal,
        (columnsByReport[id] ?? []) as ColumnFilterDef<T>[]
      )
    );
  };
  const filterRowsColumns = <T,>(
    id: string,
    rows: T[],
    columns: ColumnFilterDef<T>[]
  ): T[] => {
    const current = columnFilters[id] ?? {};
    const activeColumns = columns
      .map(column => ({
        ...column,
        selected: current[column.key]?.selected,
      }))
      .filter(
        column => column.selected != null && column.selected.length > 0
      );

    if (!activeColumns.length) return rows;

    return rows.filter(row =>
      activeColumns.every(column =>
        column.selected!.includes(columnValueLabel(column.value(row)))
      )
    );
  };
  const sortRows = <T,>(id: string, rows: T[]): T[] => {
    if (!sortState || sortState.reportId !== id) return rows;
    const column = (columnsByReport[id] ?? []).find(
      c => c.key === sortState.columnKey
    ) as ColumnFilterDef<T> | undefined;
    if (!column) return rows;
    return [...rows].sort((a, b) => {
      const result = compareColumnValues(column.value(a), column.value(b));
      return sortState.direction === "asc" ? result : -result;
    });
  };
  const filterRowsDrill = <T,>(
    id: ReportId,
    rows: T[],
    match: (row: T) => string,
    columns: ColumnFilterDef<T>[] = []
  ): T[] => {
    let out = filterRows(id, rows);
    if (drill?.report === id && drill.value) {
      const v = drill.value.toLowerCase();
      out = out.filter(row => match(row).toLowerCase() === v);
    }
    return sortRows(id, out);
  };
  const setDrillFor = (report: ReportId, value: string) => {
    setDrill({ report, value });
    setActive(report);
  };
  const renderTableFilter = (id: string, total: number, filtered: number) => (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="min-w-64 flex-1">
          <TableFilter
            value={tableFilters[id] ?? ""}
            onChange={value => setTableFilter(id, value)}
            total={total}
            filtered={filtered}
          />
        </div>
        {hasColumnFilters(id) ? (
          <button
            type="button"
            onClick={() => clearColumnFilters(id)}
            className="mb-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-white/15 dark:bg-white/5 dark:text-slate-200"
          >
            Limpar filtros das colunas
          </button>
        ) : null}
      </div>
      <TotalsBar
        rows={totalRowsByReport[id] ?? []}
        totals={totalsByReport[id] ?? []}
      />
    </>
  );
  const vendasClienteColumns: ColumnFilterDef<any>[] = [
    { key: "cliente", label: "Cliente", value: r => r.cliente },
    { key: "produtos", label: "Produtos", value: r => r.produtos },
    { key: "vendas", label: "Vendas", value: r => r.vendas },
    { key: "itens", label: "Itens", value: r => r.quantidadeItens },
    { key: "valorBruto", label: "Valor bruto", value: r => r.valorBruto },
  ];
  const cmvColumns: ColumnFilterDef<any>[] = [
    { key: "produto", label: "Produto", value: r => r.produto },
    { key: "categoria", label: "Categoria", value: r => r.categoria },
    { key: "quantidade", label: "Qtd.", value: r => r.quantidade },
    { key: "custoMedio", label: "Custo médio", value: r => r.custoMedio },
    { key: "custoTotal", label: "Custo total", value: r => r.custoTotal },
    { key: "valorBruto", label: "Valor bruto", value: r => r.valorBruto },
    { key: "valorUnitarioMedio", label: "Valor unit. médio", value: r => r.valorUnitarioMedio },
    { key: "margem", label: "Margem", value: r => fmtPct(r.margemLucro) },
  ];
  const clientesSemVendasColumns: ColumnFilterDef<any>[] = [
    { key: "cliente", label: "Cliente", value: r => r.cliente },
    { key: "tipo", label: "Tipo", value: r => r.tipo },
    { key: "situacao", label: "Situação", value: r => r.situacao },
    { key: "ultimaVenda", label: "Última venda", value: r => fmtDate(r.ultimaVenda) },
    { key: "dias", label: "Dias", value: r => r.diasSemVenda },
  ];
  const lucroMargemColumns: ColumnFilterDef<any>[] = [
    { key: "mes", label: "Mês", value: r => r.mes },
    { key: "receita", label: "Receita", value: r => r.valorLiquido ?? r.valorBruto },
    { key: "cmv", label: "CMV", value: r => r.custoTotal },
    { key: "lucro", label: "Lucro", value: r => r.lucroBruto },
    { key: "margem", label: "Margem", value: r => fmtPct(r.margemLucro) },
  ];
  const maioresClientesColumns: ColumnFilterDef<any>[] = [
    { key: "cliente", label: "Cliente", value: r => r.cliente },
    { key: "tipo", label: "Tipo", value: r => r.tipoItem },
    { key: "vendas", label: "Vendas", value: r => r.vendas },
    { key: "valorBruto", label: "Valor bruto", value: r => r.valorBruto },
    { key: "valorLiquido", label: "Valor líquido", value: r => r.valorLiquido },
    { key: "itens", label: "Itens", value: r => r.totalVendido },
    { key: "ticketMedio", label: "Ticket médio", value: r => r.ticketMedio },
  ];
  const abcColumns: ColumnFilterDef<any>[] = [
    { key: "nome", label: "Nome", value: r => r.nome },
    { key: "classe", label: "Classe", value: r => r.classe },
    { key: "valor", label: "Valor", value: r => r.valor },
    { key: "participacao", label: "Participação", value: r => fmtPct(r.participacao) },
    { key: "acumulado", label: "Acumulado", value: r => fmtPct(r.acumulado) },
  ];
  const abcProdutosColumns: ColumnFilterDef<any>[] = [
    { key: "nome", label: "Nome", value: r => r.nome },
    { key: "quantidade", label: "Unidades vendidas", value: r => r.quantidade },
    { key: "classe", label: "Classe", value: r => r.classe },
    { key: "valor", label: "Valor", value: r => r.valor },
    { key: "participacao", label: "Participação", value: r => fmtPct(r.participacao) },
    { key: "acumulado", label: "Acumulado", value: r => fmtPct(r.acumulado) },
  ];
  const clientesRiscoColumns: ColumnFilterDef<any>[] = [
    { key: "cliente", label: "Cliente", value: r => r.cliente },
    { key: "motivo", label: "Motivo", value: r => r.motivo },
    { key: "score", label: "Score", value: r => r.score },
    { key: "valorAnterior", label: "Valor anterior", value: r => r.valorAnterior },
    { key: "valorAtual", label: "Valor atual", value: r => r.valorAtual },
    { key: "variacao", label: "Variação", value: r => fmtVariacao(r.variacaoValor) },
    { key: "acao", label: "Ação", value: r => r.acaoSugerida },
  ];
  const margemColumns: ColumnFilterDef<any>[] = [
    { key: "cliente", label: "Cliente", value: r => r.cliente },
    { key: "receita", label: "Receita", value: r => r.valorLiquido },
    { key: "custo", label: "Custo", value: r => r.custoTotal },
    { key: "lucro", label: "Lucro", value: r => r.lucroBruto },
    { key: "margem", label: "Margem", value: r => fmtPct(r.margemLucro) },
    { key: "ticket", label: "Ticket", value: r => r.ticketMedio },
  ];
  const mixColumns: ColumnFilterDef<any>[] = [
    { key: "cliente", label: "Cliente", value: r => r.cliente },
    { key: "faturamento", label: "Faturamento", value: r => r.valorBruto },
    { key: "topProdutos", label: "Já compra", value: r => r.topProdutos },
    {
      key: "oportunidades",
      label: "Cross-sell",
      value: r => r.oportunidadesCrossSell,
    },
  ];
  const clientesColumns: ColumnFilterDef<any>[] = [
    { key: "nome", label: "Nome", value: r => r.nome },
    { key: "tipo", label: "Tipo", value: r => r.tipo },
    { key: "situacao", label: "Situação", value: r => r.situacao },
    { key: "cnpjCpf", label: "CNPJ/CPF", value: r => r.cnpjCpf },
    { key: "contato", label: "Contato", value: r => r.email ?? r.telefone },
  ];
  const vendasDetalhadasColumns: ColumnFilterDef<any>[] = [
    { key: "data", label: "Data", value: r => fmtDate(r.dataVenda) },
    { key: "cliente", label: "Cliente", value: r => r.cliente },
    { key: "vendedor", label: "Vendedor", value: r => r.vendedor },
    { key: "status", label: "Status", value: r => r.status },
    { key: "bruto", label: "Bruto", value: r => r.valorBruto },
    { key: "liquido", label: "Líquido", value: r => r.valorLiquido },
    { key: "frete", label: "Frete", value: r => r.frete },
    { key: "desconto", label: "Desconto", value: r => r.desconto },
  ];
  const produtosVendidosColumns: ColumnFilterDef<any>[] = [
    { key: "data", label: "Data", value: r => fmtDate(r.dataVenda) },
    { key: "cliente", label: "Cliente", value: r => r.cliente },
    { key: "produto", label: "Produto", value: r => r.produto },
    { key: "tipo", label: "Tipo", value: r => r.tipoItem },
    { key: "quantidade", label: "Qtd.", value: r => r.quantidade },
    { key: "valorTotal", label: "Valor total", value: r => r.valorTotal },
    { key: "desconto", label: "Desconto", value: r => r.descontoAplicado },
  ];
  const vendasPorClasseColumns: ColumnFilterDef<any>[] = [
    { key: "classe", label: "Classe", value: r => r.classe },
    { key: "produtos", label: "Produtos", value: r => r.produtos },
    { key: "itens", label: "Itens", value: r => r.itens },
    { key: "quantidade", label: "Qtd.", value: r => r.quantidade },
    { key: "valorBruto", label: "Valor bruto", value: r => r.valorBruto },
    { key: "participacao", label: "Participação", value: r => fmtPct(r.participacao) },
  ];
  const produtosPorClasseColumns: ColumnFilterDef<any>[] = [
    { key: "classe", label: "Classe", value: r => r.classe },
    { key: "produto", label: "Produto", value: r => r.produto },
    { key: "categoria", label: "Categoria cadastro", value: r => r.categoriaCadastro ?? "" },
    { key: "quantidade", label: "Qtd.", value: r => r.quantidade },
    { key: "valorBruto", label: "Valor bruto", value: r => r.valorBruto },
    { key: "valorUnitario", label: "Valor unit. médio", value: r => r.valorUnitarioMedio },
    { key: "participacao", label: "% na classe", value: r => fmtPct(r.participacaoClasse) },
  ];
  const vendasMesColumns: ColumnFilterDef<any>[] = [
    { key: "mes", label: "Mês", value: r => r.mes },
    { key: "vendas", label: "Vendas", value: r => r.vendas },
    { key: "itens", label: "Itens", value: r => r.quantidadeItens },
    { key: "bruto", label: "Bruto", value: r => r.valorBruto },
    { key: "liquido", label: "Líquido", value: r => r.valorLiquido },
    { key: "frete", label: "Frete", value: r => r.frete },
    { key: "desconto", label: "Desconto", value: r => r.desconto },
  ];
  const projecaoVolumeColumns: ColumnFilterDef<any>[] = [
    { key: "produto", label: "Produto", value: r => r.produto },
    {
      key: "qtdMedia",
      label: "Média un./mês",
      value: r => r.quantidadeMediaMensal,
    },
    {
      key: "valorMedia",
      label: "Média R$/mês",
      value: r => r.valorMediaMensal,
    },
    {
      key: "qtdProj",
      label: "Projeção un.",
      value: r => r.quantidadeProjetada,
    },
    {
      key: "valorProj",
      label: "Projeção R$",
      value: r => r.valorProjetado,
    },
  ];
  const orcamentosColumns: ColumnFilterDef<any>[] = [
    { key: "numero", label: "Número", value: r => r.numero ?? "" },
    { key: "data", label: "Data", value: r => fmtDate(r.dataOrcamento) },
    { key: "cliente", label: "Cliente", value: r => r.cliente },
    { key: "status", label: "Status", value: r => r.status },
    { key: "valor", label: "Valor", value: r => r.valorBruto },
  ];
  const columnsByReport: Record<string, ColumnFilterDef<any>[]> = {
    "vendas-cliente": vendasClienteColumns,
    cmv: cmvColumns,
    "clientes-sem-vendas": clientesSemVendasColumns,
    "lucro-margem": lucroMargemColumns,
    "maiores-clientes": maioresClientesColumns,
    "abc-clientes": abcColumns,
    "abc-produtos": abcProdutosColumns,
    "clientes-risco": clientesRiscoColumns,
    margem: margemColumns,
    "mix-produtos": mixColumns,
    clientes: clientesColumns,
    "vendas-detalhadas": vendasDetalhadasColumns,
    "produtos-vendidos": produtosVendidosColumns,
    "vendas-por-classe": vendasPorClasseColumns,
    "produtos-por-classe": produtosPorClasseColumns,
    "vendas-mes": vendasMesColumns,
    "projecao-volume": projecaoVolumeColumns,
    orcamentos: orcamentosColumns,
  };
  const rawRowsByReport: Record<string, any[]> = data
    ? {
        "vendas-cliente": data.vendasPorCliente,
        cmv: data.cmv.linhas,
        "clientes-sem-vendas": data.clientesSemVendas,
        "lucro-margem": data.lucroMargemMes,
        "maiores-clientes": data.maioresClientes,
        "abc-clientes": data.abcClientes ?? [],
        "abc-produtos": data.abcProdutos ?? [],
        "clientes-risco": data.clientesRisco ?? [],
        margem: data.margemPorCliente ?? [],
        "mix-produtos": data.mixProdutosCliente ?? [],
        clientes: data.clientes,
        "vendas-detalhadas": data.vendasDetalhadas,
        "produtos-vendidos": data.produtosVendidosDetalhados,
        "vendas-por-classe": data.vendasPorClasse ?? [],
        "produtos-por-classe": data.produtosPorClasse ?? [],
        "vendas-mes": data.vendasPorMes,
        "projecao-volume": projecaoVolumeView.produtos,
        orcamentos: data.orcamentos,
      }
    : {};
  const totalRowsByReport: Record<string, any[]> = data
    ? {
        "vendas-cliente": filterRowsDrill(
          "vendas-cliente",
          data.vendasPorCliente,
          (r: any) => r.cliente
        ),
        cmv: filterRows("cmv", data.cmv.linhas),
        "clientes-sem-vendas": filterRows(
          "clientes-sem-vendas",
          data.clientesSemVendas
        ),
        "lucro-margem": filterRows("lucro-margem", data.lucroMargemMes),
        "maiores-clientes": filterRows("maiores-clientes", data.maioresClientes),
        "abc-clientes": repartirParticipacaoAbc(
          filterRowsDrill("abc-clientes", data.abcClientes ?? [], (r: any) => r.nome),
        ),
        "abc-produtos": repartirParticipacaoAbc(
          filterRowsDrill("abc-produtos", data.abcProdutos ?? [], (r: any) => r.nome),
        ),
        "clientes-risco": filterRowsDrill(
          "clientes-risco",
          data.clientesRisco ?? [],
          (r: any) => r.cliente
        ),
        margem: filterRowsDrill(
          "margem",
          data.margemPorCliente ?? [],
          (r: any) => r.cliente
        ),
        "mix-produtos": filterRowsDrill(
          "mix-produtos",
          data.mixProdutosCliente ?? [],
          (r: any) => r.cliente
        ),
        clientes: filterRows("clientes", data.clientes),
        "vendas-detalhadas": filterRows(
          "vendas-detalhadas",
          data.vendasDetalhadas
        ),
        "produtos-vendidos": filterRows(
          "produtos-vendidos",
          data.produtosVendidosDetalhados
        ),
        "vendas-por-classe": filterRowsDrill(
          "vendas-por-classe",
          data.vendasPorClasse ?? [],
          (r: any) => r.classe
        ),
        "produtos-por-classe": (() => {
          let rows = filterRows(
            "produtos-por-classe",
            data.produtosPorClasse ?? []
          );
          if (drill?.report === "vendas-por-classe" && drill.value) {
            const v = drill.value.toLowerCase();
            rows = rows.filter(
              (r: any) => String(r.classe ?? "").toLowerCase() === v
            );
          }
          return sortRows("produtos-por-classe", rows);
        })(),
        "vendas-mes": filterRows("vendas-mes", data.vendasPorMes),
        "projecao-volume": filterRows(
          "projecao-volume",
          projecaoVolumeView.produtos
        ),
        orcamentos: filterRows("orcamentos", data.orcamentos),
      }
    : {};
  const totalsByReport: Record<string, TotalDef<any>[]> = {
    "vendas-cliente": [
      { key: "vendas", label: "vendas", value: r => r.vendas },
      { key: "itens", label: "itens", value: r => r.quantidadeItens },
      {
        key: "valorBruto",
        label: "valor bruto",
        value: r => r.valorBruto,
        format: fmtMoney,
      },
    ],
    cmv: [
      { key: "quantidade", label: "quantidade", value: r => r.quantidade },
      {
        key: "custoTotal",
        label: "custo",
        value: r => r.custoTotal,
        format: fmtMoney,
      },
      {
        key: "valorBruto",
        label: "valor bruto",
        value: r => r.valorBruto,
        format: fmtMoney,
      },
    ],
    "clientes-sem-vendas": [
      { key: "clientes", label: "clientes", value: () => 1 },
      { key: "dias", label: "dias sem venda", value: r => r.diasSemVenda },
    ],
    "lucro-margem": [
      {
        key: "receita",
        label: "receita",
        value: r => r.valorLiquido ?? r.valorBruto,
        format: fmtMoney,
      },
      {
        key: "cmv",
        label: "CMV",
        value: r => r.custoTotal,
        format: fmtMoney,
      },
      {
        key: "lucro",
        label: "lucro bruto",
        value: r => r.lucroBruto,
        format: fmtMoney,
      },
    ],
    "maiores-clientes": [
      { key: "vendas", label: "vendas", value: r => r.vendas },
      {
        key: "bruto",
        label: "valor bruto",
        value: r => r.valorBruto,
        format: fmtMoney,
      },
      {
        key: "liquido",
        label: "valor líquido",
        value: r => r.valorLiquido,
        format: fmtMoney,
      },
      { key: "itens", label: "itens", value: r => r.totalVendido },
    ],
    "abc-clientes": [
      { key: "valor", label: "valor", value: r => r.valor, format: fmtMoney },
      { key: "participacao", label: "participação", value: r => r.participacao, format: fmtPct },
    ],
    "abc-produtos": [
      {
        key: "quantidade",
        label: "unidades vendidas",
        value: r => r.quantidade ?? 0,
        format: fmtNumber,
      },
      { key: "valor", label: "valor", value: r => r.valor, format: fmtMoney },
      { key: "participacao", label: "participação", value: r => r.participacao, format: fmtPct },
    ],
    "clientes-risco": [
      { key: "clientes", label: "clientes", value: () => 1 },
      {
        key: "anterior",
        label: "valor anterior",
        value: r => r.valorAnterior,
        format: fmtMoney,
      },
      {
        key: "atual",
        label: "valor atual",
        value: r => r.valorAtual,
        format: fmtMoney,
      },
    ],
    margem: [
      {
        key: "receita",
        label: "receita líquida",
        value: r => r.valorLiquido,
        format: fmtMoney,
      },
      { key: "custo", label: "custo", value: r => r.custoTotal, format: fmtMoney },
      { key: "lucro", label: "lucro", value: r => r.lucroBruto, format: fmtMoney },
    ],
    "mix-produtos": [
      { key: "clientes", label: "clientes", value: () => 1 },
      {
        key: "faturamento",
        label: "faturamento",
        value: r => r.valorBruto,
        format: fmtMoney,
      },
      {
        key: "oportunidades",
        label: "sugestões",
        value: r => r.oportunidadesCrossSell?.length ?? 0,
      },
    ],
    clientes: [{ key: "clientes", label: "clientes", value: () => 1 }],
    "vendas-detalhadas": [
      { key: "vendas", label: "vendas", value: () => 1 },
      {
        key: "bruto",
        label: "bruto",
        value: r => r.valorBruto,
        format: fmtMoney,
      },
      {
        key: "liquido",
        label: "líquido",
        value: r => r.valorLiquido,
        format: fmtMoney,
      },
      { key: "frete", label: "frete", value: r => r.frete, format: fmtMoney },
      {
        key: "desconto",
        label: "desconto",
        value: r => r.desconto,
        format: fmtMoney,
      },
    ],
    "produtos-vendidos": [
      { key: "itens", label: "itens", value: r => r.quantidade },
      {
        key: "valor",
        label: "valor total",
        value: r => r.valorTotal,
        format: fmtMoney,
      },
      {
        key: "desconto",
        label: "desconto",
        value: r => r.descontoAplicado,
        format: fmtMoney,
      },
    ],
    "vendas-por-classe": [
      { key: "produtos", label: "produtos", value: r => r.produtos },
      { key: "itens", label: "itens", value: r => r.itens },
      { key: "quantidade", label: "quantidade", value: r => r.quantidade },
      {
        key: "valorBruto",
        label: "valor bruto",
        value: r => r.valorBruto,
        format: fmtMoney,
      },
    ],
    "produtos-por-classe": [
      { key: "quantidade", label: "quantidade", value: r => r.quantidade },
      {
        key: "valorBruto",
        label: "valor bruto",
        value: r => r.valorBruto,
        format: fmtMoney,
      },
    ],
    "vendas-mes": [
      { key: "vendas", label: "vendas", value: r => r.vendas },
      { key: "itens", label: "itens", value: r => r.quantidadeItens },
      {
        key: "bruto",
        label: "bruto",
        value: r => r.valorBruto,
        format: fmtMoney,
      },
      {
        key: "liquido",
        label: "líquido",
        value: r => r.valorLiquido,
        format: fmtMoney,
      },
      { key: "frete", label: "frete", value: r => r.frete, format: fmtMoney },
      {
        key: "desconto",
        label: "desconto",
        value: r => r.desconto,
        format: fmtMoney,
      },
    ],
    "projecao-volume": [
      {
        key: "qtdMedia",
        label: "média un./mês",
        value: r => r.quantidadeMediaMensal,
        format: fmtNumber,
      },
      {
        key: "valorMedia",
        label: "média R$/mês",
        value: r => r.valorMediaMensal,
        format: fmtMoney,
      },
      {
        key: "qtdProj",
        label: "projeção un.",
        value: r => r.quantidadeProjetada,
        format: fmtNumber,
      },
      {
        key: "valorProj",
        label: "projeção R$",
        value: r => r.valorProjetado,
        format: fmtMoney,
      },
    ],
    orcamentos: [
      { key: "orcamentos", label: "orçamentos", value: () => 1 },
      {
        key: "valor",
        label: "valor bruto",
        value: r => r.valorBruto,
        format: fmtMoney,
      },
    ],
  };

  const periodoIsoInicio = diaIsoAmericaSp(inicio);
  const periodoIsoFim = diaIsoAmericaSp(fim);
  const periodoFiltroTexto = `${fmtDate(inicio)} a ${fmtDate(fim)}`;
  const cobertura = data?.cobertura;
  const coberturaTexto =
    cobertura?.primeiraVenda && cobertura?.ultimaVenda
      ? `Vendas no banco: ${fmtDate(cobertura.primeiraVenda)} a ${fmtDate(cobertura.ultimaVenda)} · ${fmtNumber(cobertura.vendas)} vendas · ${fmtNumber(cobertura.linhasProduto)} linhas de produto`
      : "Nenhuma venda encontrada neste intervalo";
  const exportSubtitle = `${labelPreset(preset, { inicio: customInicio, fim: customFim })} · filtro ${periodoFiltroTexto}. ${coberturaTexto}.`;
  const diasFiltro = diasCivis(inicio, fim);
  const diasCobertura =
    cobertura?.primeiraVenda && cobertura?.ultimaVenda
      ? diasCivis(cobertura.primeiraVenda, cobertura.ultimaVenda)
      : 0;
  const coberturaCurta = Boolean(data) && diasCobertura > 0 && diasFiltro - diasCobertura >= 7;

  const projecaoVolumeExport = useMemo(() => {
    const colQtdMedia = "Média un./mês";
    const colValorMedia = "Média R$/mês";
    const colQtdProj = `Projeção un. (${nMesesProjecao} ${nMesesProjecao === 1 ? "mês" : "meses"})`;
    const colValorProj = `Projeção R$ (${nMesesProjecao} ${nMesesProjecao === 1 ? "mês" : "meses"})`;
    const rows = filterRows("projecao-volume", projecaoVolumeView.produtos).map(
      r => ({
        Produto: r.produto,
        [colQtdMedia]: fmtNumber(r.quantidadeMediaMensal),
        [colValorMedia]: fmtMoney(r.valorMediaMensal),
        [colQtdProj]: fmtNumber(r.quantidadeProjetada),
        [colValorProj]: fmtMoney(r.valorProjetado),
      })
    );
    const t = projecaoVolumeView.totais;
    const footers =
      rows.length > 0
        ? [
            {
              Produto: "TOTAL",
              [colQtdMedia]: fmtNumber(t.quantidadeMediaMensal),
              [colValorMedia]: fmtMoney(t.valorMediaMensal),
              [colQtdProj]: fmtNumber(t.quantidadeProjetada),
              [colValorProj]: fmtMoney(t.valorProjetado),
            },
          ]
        : undefined;
    const mesesLabel =
      projecaoVolumeView.labelsProjecao.length > 0
        ? projecaoVolumeView.labelsProjecao.join(", ")
        : `${nMesesProjecao} mês${nMesesProjecao === 1 ? "" : "es"}`;
    const kpis = [
      {
        label: "Total média un./mês",
        value: fmtNumber(t.quantidadeMediaMensal),
      },
      {
        label: "Total média R$/mês",
        value: fmtMoney(t.valorMediaMensal),
      },
      {
        label: `Total projeção un. (${nMesesProjecao} ${nMesesProjecao === 1 ? "mês" : "meses"})`,
        value: fmtNumber(t.quantidadeProjetada),
      },
      {
        label: `Total projeção R$ (${nMesesProjecao} ${nMesesProjecao === 1 ? "mês" : "meses"})`,
        value: fmtMoney(t.valorProjetado),
      },
    ];
    return { rows, footers, kpis, mesesLabel };
  }, [
    projecaoVolumeView.produtos,
    projecaoVolumeView.totais,
    projecaoVolumeView.labelsProjecao,
    nMesesProjecao,
    tableFilters,
    columnFilters,
    sortState,
  ]);

  return (
    <ReportExportContext.Provider
      value={{ exportSubtitle, periodoIsoInicio, periodoIsoFim }}
    >
    <div className="space-y-6 p-4 lg:p-8">
      <PageHeader
        kicker="Relatórios"
        title="Prioridades comerciais"
        help="Uma visão curta para decidir quem o vendedor deve chamar, o que oferecer e onde proteger margem."
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-36 flex-col gap-1 text-xs font-bold text-slate-600 dark:text-slate-300">
              Status clientes
              <select
                value={clienteSituacao}
                onChange={e => setClienteSituacao(e.target.value as ClienteSituacaoFiltro)}
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
              >
                {CLIENTE_SITUACAO_OPTIONS.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <PeriodoFiltro
              preset={preset}
              onPresetChange={setPreset}
              customInicio={customInicio}
              customFim={customFim}
              onCustomInicio={setCustomInicio}
              onCustomFim={setCustomFim}
            />
          </div>
        }
      />

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/5">
        <div className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
          <Target className="h-4 w-4 text-emerald-600" />
          Atalhos para ação
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {ACTION_REPORTS.map(r => (
          <button
            key={r.id}
            type="button"
            className={[
              "rounded-full px-3 py-1.5 text-xs font-bold transition",
              active === r.id
                ? "bg-emerald-600 text-white shadow-sm"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-300",
            ].join(" ")}
            onClick={() => {
              setActive(r.id);
              setDrill(null);
            }}
          >
            {r.label}
          </button>
        ))}
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-bold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200">
            Planilhas detalhadas e exportações
          </summary>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {REPORTS.filter(r => !ACTION_REPORTS.some(a => a.id === r.id)).map(r => (
              <button
                key={r.id}
                type="button"
                className={[
                  "rounded-full px-3 py-1.5 text-xs font-bold transition",
                  active === r.id
                    ? "bg-slate-800 text-white shadow-sm dark:bg-slate-100 dark:text-slate-950"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/10 dark:text-slate-300",
                ].join(" ")}
                onClick={() => {
                  setActive(r.id);
                  setDrill(null);
                }}
              >
                {r.label}
              </button>
            ))}
          </div>
        </details>
      </div>

      {data?.comparacaoPeriodo ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-400/25 dark:bg-emerald-950/20">
            <div className="text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
              Receita líquida
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
              {fmtMoney(data.comparacaoPeriodo.valorLiquido.atual)}
            </div>
            <div className="mt-2">
              <DeltaBadge value={data.comparacaoPeriodo.valorLiquido.variacao} />
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Anterior: {fmtMoney(data.comparacaoPeriodo.valorLiquido.anterior)}
            </p>
          </div>
          <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-400/25 dark:bg-sky-950/20">
            <div className="text-xs font-bold uppercase tracking-wide text-sky-800 dark:text-sky-300">
              Valor bruto
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
              {fmtMoney(data.comparacaoPeriodo.valorBruto.atual)}
            </div>
            <div className="mt-2">
              <DeltaBadge value={data.comparacaoPeriodo.valorBruto.variacao} />
            </div>
          </div>
          <div className="rounded-2xl border border-violet-200 bg-violet-50 p-4 dark:border-violet-400/25 dark:bg-violet-950/20">
            <div className="text-xs font-bold uppercase tracking-wide text-violet-800 dark:text-violet-300">
              Pedidos (vendas)
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
              {fmtNumber(data.comparacaoPeriodo.vendas.atual)}
            </div>
            <div className="mt-2">
              <DeltaBadge value={data.comparacaoPeriodo.vendas.variacao} />
            </div>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-400/25 dark:bg-amber-950/20">
            <div className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
              Clientes ativos
            </div>
            <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
              {fmtNumber(data.comparacaoPeriodo.clientesAtivos.atual)}
            </div>
            <div className="mt-2">
              <DeltaBadge
                value={data.comparacaoPeriodo.clientesAtivos.variacao}
              />
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-400/25 dark:bg-emerald-950/20">
          <div className="text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
            Período
          </div>
          <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {labelPreset(preset, { inicio: customInicio, fim: customFim })}
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            {periodoFiltroTexto}
            {cobertura?.primeiraVenda && cobertura?.ultimaVenda
              ? ` · no banco ${fmtDate(cobertura.primeiraVenda)} a ${fmtDate(cobertura.ultimaVenda)}`
              : ""}
          </p>
        </div>
        <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-400/25 dark:bg-sky-950/20">
          <div className="text-xs font-bold uppercase tracking-wide text-sky-800 dark:text-sky-300">
            Contatos recomendados
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {data ? fmtNumber(focoComercial.contatosHoje) : "—"}
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            risco + clientes ativos sem compra
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-400/25 dark:bg-amber-950/20">
          <div className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
            Ofertas de cross-sell
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {data ? fmtNumber(focoComercial.crossSell) : "—"}
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            clientes com produto complementar
          </p>
        </div>
        <div className="rounded-2xl border border-violet-200 bg-violet-50 p-4 dark:border-violet-400/25 dark:bg-violet-950/20">
          <div className="text-xs font-bold uppercase tracking-wide text-violet-800 dark:text-violet-300">
            Receita líquida
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {data ? fmtMoney(focoComercial.receita) : "—"}
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            base para priorizar esforço
          </p>
        </div>
      </div>

      {q.isLoading ? (
        <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
          Carregando relatórios do período {periodoFiltroTexto}...
          {diasFiltro > 14 ? (
            <span className="mt-2 block text-xs">
              Períodos longos podem levar alguns minutos na primeira carga.
            </span>
          ) : null}
        </div>
      ) : q.isError ? (
        <Notice>
          {isTrpcAbortError(q.error)
            ? "A consulta deste período foi interrompida. Tente de novo — intervalos longos agora têm até 30 minutos para concluir."
            : q.error.message ||
              "Não foi possível carregar os relatórios comerciais."}
        </Notice>
      ) : !data ? (
        <Notice>Não foi possível carregar os relatórios comerciais.</Notice>
      ) : (
        <>
          {coberturaCurta ? (
            <Notice>
              Você filtrou {diasFiltro} dias ({periodoFiltroTexto}), mas as vendas
              no banco vão só de {fmtDate(cobertura?.primeiraVenda)} a{" "}
              {fmtDate(cobertura?.ultimaVenda)} ({diasCobertura} dias). Sincronize a
              Conta Azul de novo para puxar o histórico completo (mínimo 90 dias).
            </Notice>
          ) : null}
          {active === "prioridades" ? (
            <ReportSection
              title="O que fazer agora"
              description="Lista curta para uma operação pequena: priorize ligação, WhatsApp ou revisão de preço antes de abrir planilhas."
              rows={prioridades.map(item => ({
                tipo: item.tipo,
                cliente: item.titulo,
                detalhe: item.detalhe,
                acao: item.acao,
                valor: item.valor ?? "",
              }))}
            >
              <div className="grid gap-3 lg:grid-cols-2">
                {prioridades.length ? (
                  prioridades.map(item => (
                    <div
                      key={item.id}
                      className={[
                        "rounded-2xl border p-4 shadow-sm",
                        priorityToneClass[item.tone],
                      ].join(" ")}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-[11px] font-black uppercase tracking-wide opacity-80">
                            {item.tipo}
                          </div>
                          <h3 className="mt-1 text-base font-black">
                            {item.titulo}
                          </h3>
                        </div>
                        {item.valor ? (
                          <span className="rounded-full bg-white/70 px-2 py-1 text-xs font-black text-slate-900 dark:bg-white/10 dark:text-white">
                            {item.valor}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-3 text-sm opacity-85">{item.detalhe}</p>
                      <div className="mt-3 rounded-xl bg-white/70 p-3 text-sm font-semibold text-slate-900 dark:bg-white/10 dark:text-white">
                        <Phone className="mr-2 inline h-4 w-4" />
                        {item.acao}
                      </div>
                      {item.report ? (
                        <button
                          type="button"
                          className="mt-3 text-xs font-black underline underline-offset-4 opacity-80 transition hover:opacity-100"
                          onClick={() => {
                            setActive(item.report!);
                            setDrill(
                              item.drillValue
                                ? { report: item.report!, value: item.drillValue }
                                : null
                            );
                          }}
                        >
                          Ver dados que justificam esta ação
                        </button>
                      ) : null}
                    </div>
                  ))
                ) : (
                  <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-white/15 dark:text-slate-400 lg:col-span-2">
                    Nenhuma prioridade crítica encontrada neste período. Use os atalhos acima para revisar o levantamento, a margem e as vendas do mês.
                  </div>
                )}
              </div>
            </ReportSection>
          ) : null}

          {active === "levantamento" && data.levantamento ? (
            <ReportSection
              title="Levantamento por unidade"
              description={`Ordenado por ${levantamentoVista.porFaturamento ? "faturamento" : "volume"}. Preço médio ${fmtMoney(levantamentoVista.precoMedio)}. 1ª quinzena: dias 1 a 15. 2ª quinzena: dia 16 em diante.`}
              rows={levantamentoVista.linhas.map(r => ({
                Unidade: r.cliente,
                "1ª quinzena": levantamentoVista.porFaturamento ? fmtMoney(r.faturamentoQ1) : r.q1,
                "2ª quinzena": levantamentoVista.porFaturamento ? fmtMoney(r.faturamentoQ2) : r.q2,
                "Total un.": r.totalUn,
                Faturamento: fmtMoney(r.faturamento),
                Participação: fmtPct(r.shareVista),
              }))}
            >
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                  Filtrar unidade
                  <input
                    value={levantamentoFiltro}
                    onChange={event => setLevantamentoFiltro(event.target.value)}
                    placeholder="Nome do cliente"
                    className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                  />
                </label>
                <div className="flex rounded-full bg-slate-100 p-1 dark:bg-white/10">
                  <button
                    type="button"
                    onClick={() => setLevantamentoMetrica("volume")}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold ${levantamentoMetrica === "volume" ? "bg-white text-slate-900 shadow-sm dark:bg-slate-100" : "text-slate-600 dark:text-slate-300"}`}
                  >
                    Volume
                  </button>
                  <button
                    type="button"
                    onClick={() => setLevantamentoMetrica("faturamento")}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold ${levantamentoMetrica === "faturamento" ? "bg-white text-slate-900 shadow-sm dark:bg-slate-100" : "text-slate-600 dark:text-slate-300"}`}
                  >
                    Faturamento
                  </button>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-400/25 dark:bg-sky-950/20">
                  <div className="text-xs font-bold uppercase tracking-wide text-sky-800 dark:text-sky-300">Volume total</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">{fmtNumber(levantamentoVista.volumeTotal, 1)}</div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{fmtNumber(levantamentoVista.unidades)} clientes · {fmtNumber(levantamentoVista.vendas)} vendas</p>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-400/25 dark:bg-emerald-950/20">
                  <div className="text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">Faturamento total</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">{fmtMoney(levantamentoVista.faturamentoTotal)}</div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Preço médio {fmtMoney(levantamentoVista.precoMedio)}</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/5">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500">1ª quinzena</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">
                    {levantamentoVista.porFaturamento ? fmtMoney(levantamentoVista.faturamentoQ1) : fmtNumber(levantamentoVista.volumeQ1, 1)}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    {levantamentoVista.porFaturamento ? `${fmtNumber(levantamentoVista.volumeQ1, 1)} un.` : fmtMoney(levantamentoVista.faturamentoQ1)} · dias 1–15
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/5">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500">2ª quinzena</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">
                    {levantamentoVista.porFaturamento ? fmtMoney(levantamentoVista.faturamentoQ2) : fmtNumber(levantamentoVista.volumeQ2, 1)}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                    {levantamentoVista.porFaturamento ? `${fmtNumber(levantamentoVista.volumeQ2, 1)} un.` : fmtMoney(levantamentoVista.faturamentoQ2)} · {fmtVariacao(levantamentoVista.variacaoQ2)} vs 1ª
                  </p>
                </div>
              </div>
              <div className="grid gap-3 lg:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 p-4 dark:border-white/10">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Faturamento 1ª Q</div>
                  <div className="mt-1 text-lg font-bold">{fmtMoney(levantamentoVista.faturamentoQ1)}</div>
                  <p className="text-xs text-slate-500">{fmtNumber(levantamentoVista.volumeQ1, 1)} un.</p>
                </div>
                <div className="rounded-2xl border border-slate-200 p-4 dark:border-white/10">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Faturamento 2ª Q</div>
                  <div className="mt-1 text-lg font-bold">{fmtMoney(levantamentoVista.faturamentoQ2)}</div>
                  <p className="text-xs text-slate-500">{fmtNumber(levantamentoVista.volumeQ2, 1)} un.</p>
                </div>
                <div className="rounded-2xl border border-slate-200 p-4 dark:border-white/10">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Média por cliente</div>
                  <div className="mt-1 text-lg font-bold">{levantamentoVista.porFaturamento ? fmtMoney(levantamentoVista.faturamentoMedioPorUnidade) : `${fmtNumber(levantamentoVista.mediaPorUnidade, 1)} un.`}</div>
                  <p className="text-xs text-slate-500">{levantamentoVista.porFaturamento ? `${fmtNumber(levantamentoVista.mediaPorUnidade, 1)} un.` : fmtMoney(levantamentoVista.faturamentoMedioPorUnidade)} · média quinzenal {levantamentoVista.porFaturamento ? fmtMoney(levantamentoVista.faturamentoTotal / 2) : `${fmtNumber(levantamentoVista.volumeTotal / 2, 1)} un.`}</p>
                </div>
              </div>
              <ChartCard
                title="Quinzenas por cliente"
                description={levantamentoVista.porFaturamento ? "Faturamento em reais. Azul é a 1ª quinzena, roxo a 2ª." : "Volume em unidades. Azul é a 1ª quinzena, roxo a 2ª."}
              >
                {levantamentoVista.linhas.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={levantamentoVista.linhas.slice(0, 12)}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="cliente" tickFormatter={v => shortLabel(String(v), 14)} interval={0} height={48} />
                      <YAxis tickFormatter={v => levantamentoVista.porFaturamento ? fmtMoney(Number(v), 0) : fmtNumber(Number(v), 0)} />
                      <Tooltip formatter={(v: any) => levantamentoVista.porFaturamento ? fmtMoney(Number(v)) : fmtNumber(Number(v), 1)} />
                      <Legend />
                      <Bar dataKey={levantamentoVista.porFaturamento ? "faturamentoQ1" : "q1"} name="1ª quinzena" fill="#38bdf8" />
                      <Bar dataKey={levantamentoVista.porFaturamento ? "faturamentoQ2" : "q2"} name="2ª quinzena" fill="#8b5cf6" />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message={levantamentoFiltro.trim() ? "Nenhuma unidade com esse nome." : "Sem vendas no período."} />
                )}
              </ChartCard>
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.8fr)]">
                <Table>
                  <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                    <thead className="bg-slate-50 dark:bg-white/5">
                      <tr>
                        <th className="px-3 py-2 text-left">Unidade</th>
                        <th className="px-3 py-2 text-right">{levantamentoVista.porFaturamento ? "1ª Q R$" : "1ª Q"}</th>
                        <th className="px-3 py-2 text-right">{levantamentoVista.porFaturamento ? "2ª Q R$" : "2ª Q"}</th>
                        <th className="px-3 py-2 text-right">Total un.</th>
                        <th className="px-3 py-2 text-right">R$ total</th>
                        <th className="px-3 py-2 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                      {levantamentoVista.linhas.map((r, index) => (
                        <tr key={r.clienteId}>
                          <td className="px-3 py-2 font-semibold">{index + 1}. {r.cliente}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{levantamentoVista.porFaturamento ? fmtMoney(r.faturamentoQ1) : fmtNumber(r.q1, 1)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{levantamentoVista.porFaturamento ? fmtMoney(r.faturamentoQ2) : fmtNumber(r.q2, 1)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtNumber(r.totalUn, 1)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(r.faturamento)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtPct(r.shareVista)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Table>
                <div className="rounded-2xl border border-slate-200 p-4 dark:border-white/10">
                  <h3 className="text-sm font-bold">Participação</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {fmtNumber(levantamentoVista.volumeTotal, 1)} un. · {fmtMoney(levantamentoVista.faturamentoTotal)}
                  </p>
                  {levantamentoVista.linhas.length ? (
                    <div className="h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={levantamentoVista.linhas.slice(0, 8)}
                            dataKey={levantamentoVista.porFaturamento ? "faturamento" : "totalUn"}
                            nameKey="cliente"
                            innerRadius={58}
                            outerRadius={80}
                            paddingAngle={2}
                          >
                            {levantamentoVista.linhas.slice(0, 8).map((_, i) => (
                              <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip formatter={(v: any) => levantamentoVista.porFaturamento ? fmtMoney(Number(v)) : fmtNumber(Number(v), 1)} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p className="py-8 text-center text-sm text-slate-500">Sem vendas no período.</p>
                  )}
                  <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {levantamentoVista.linhas.slice(0, 8).map((r, i) => (
                      <li key={r.clienteId} className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
                          <span className="truncate">{r.cliente}</span>
                        </span>
                        <span className="tabular-nums">{fmtPct(r.shareVista)}</span>
                      </li>
                    ))}
                  </ul>
                  {levantamentoVista.top3.nomes ? (
                    <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">
                      Top 3 = {fmtPct(levantamentoVista.top3.share)} · {fmtMoney(levantamentoVista.top3.faturamento)}
                      <br />
                      {levantamentoVista.top3.nomes} = {levantamentoVista.porFaturamento ? fmtMoney(levantamentoVista.top3.faturamento) : `${fmtNumber(levantamentoVista.top3.volume, 1)} un.`}
                    </p>
                  ) : null}
                </div>
              </div>
            </ReportSection>
          ) : null}

          {active === "vendas-cliente" ? (
            <ReportSection
              title="Análise das vendas por cliente"
              description="Produtos mais comprados por cliente no período, com quantidade de itens e valor bruto."
              rows={filterRowsDrill(
                "vendas-cliente",
                data.vendasPorCliente,
                (r: any) => r.cliente
              ).map((r: any) => ({
                cliente: r.cliente,
                vendas: r.vendas,
                quantidadeItens: r.quantidadeItens,
                valorBruto: r.valorBruto,
                produtos: r.produtos
                  .map((p: any) => `${p.produto} (${fmtNumber(p.quantidade)})`)
                  .join(" | "),
              }))}
            >
              <ChartCard
                title="Top clientes por receita e volume"
                description="Clique em uma barra para filtrar a planilha abaixo (drill-down)."
              >
                {chartVendasCliente.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartVendasCliente}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="cliente" />
                      <YAxis yAxisId="left" tickFormatter={v => fmtMoney(Number(v), 0)} />
                      <YAxis yAxisId="right" orientation="right" />
                      <Tooltip
                        formatter={(v: any, name) =>
                          name === "itens" ? fmtNumber(v) : fmtMoney(v)
                        }
                      />
                      <Legend />
                      <Bar
                        yAxisId="left"
                        dataKey="valorBruto"
                        name="Valor bruto"
                        fill="#059669"
                        cursor="pointer"
                        onClick={d =>
                          setDrillFor(
                            "vendas-cliente",
                            (d as { payload?: { nome?: string } })?.payload
                              ?.nome ?? ""
                          )
                        }
                      />
                      <Line
                        yAxisId="right"
                        dataKey="itens"
                        name="Itens"
                        stroke="#0ea5e9"
                        strokeWidth={2}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="Sem vendas por cliente no período." />
                )}
              </ChartCard>
              {drill?.report === "vendas-cliente" ? (
                <DrillBanner
                  label={drill.value}
                  onClear={() => setDrill(null)}
                />
              ) : null}
              {renderTableFilter(
                "vendas-cliente",
                data.vendasPorCliente.length,
                filterRowsDrill(
                  "vendas-cliente",
                  data.vendasPorCliente,
                  (r: any) => r.cliente
                ).length
              )}
              <Table>
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("vendas-cliente", "cliente", "Cliente")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-cliente", "vendas", "Vendas", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-cliente", "itens", "Itens", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-cliente", "valorBruto", "Valor bruto", "right")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("vendas-cliente", "produtos", "Produtos mais comprados")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {filterRowsDrill(
                      "vendas-cliente",
                      data.vendasPorCliente,
                      (r: any) => r.cliente
                    )
                      .slice(0, 50)
                      .map((r: any) => (
                      <tr key={r.clienteId}>
                        <td className="px-3 py-2">
                          <ClienteLink id={r.clienteId} nome={r.cliente} />
                        </td>
                        <td className="px-3 py-2 text-right">{r.vendas}</td>
                        <td className="px-3 py-2 text-right">
                          {fmtNumber(r.quantidadeItens)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.valorBruto)}
                        </td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                          {r.produtos
                            .map(
                              (p: any) =>
                                `${p.produto} (${fmtNumber(p.quantidade)})`
                            )
                            .join(", ") || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Table>
            </ReportSection>
          ) : null}

          {active === "cmv" ? (
            <ReportSection
              title="Análise do custo da mercadoria vendida (CMV)"
              description="Custo médio, custo total, valor bruto e valor unitário médio por produto."
              rows={filterRows("cmv", data.cmv.linhas)}
            >
              {!data.disponibilidade.cmv ? (
                <Notice>
                  Os itens existem, mas custo unitário ainda não está preenchido
                  para calcular CMV real.
                </Notice>
              ) : null}
              <ChartCard
                title="Receita, custo e margem por produto"
                description="Prioriza produtos com maior receita para evidenciar margem e custo total."
              >
                {chartCmv.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartCmv}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="produto" />
                      <YAxis yAxisId="left" tickFormatter={v => fmtMoney(Number(v), 0)} />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        tickFormatter={v => `${Math.round(Number(v) * 100)}%`}
                      />
                      <Tooltip
                        formatter={(v: any, name) =>
                          name === "margem" ? fmtPct(v) : fmtMoney(v)
                        }
                      />
                      <Legend />
                      <Bar
                        yAxisId="left"
                        dataKey="receita"
                        name="Receita"
                        fill="#0ea5e9"
                      />
                      <Bar
                        yAxisId="left"
                        dataKey="custo"
                        name="Custo"
                        fill="#f59e0b"
                      />
                      <Line
                        yAxisId="right"
                        dataKey="margem"
                        name="Margem"
                        stroke="#059669"
                        strokeWidth={2}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="Sem itens para calcular CMV no período." />
                )}
              </ChartCard>
              {renderTableFilter(
                "cmv",
                data.cmv.linhas.length,
                filterRows("cmv", data.cmv.linhas).length
              )}
              <Table>
                <table className="mt-4 min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("cmv", "produto", "Produto")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("cmv", "categoria", "Categoria")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("cmv", "quantidade", "Qtd.", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("cmv", "custoMedio", "Custo médio", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("cmv", "custoTotal", "Custo total", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("cmv", "valorBruto", "Valor bruto", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("cmv", "valorUnitarioMedio", "Valor unit. médio", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("cmv", "margem", "Margem", "right")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {filterRows("cmv", data.cmv.linhas).slice(0, 80).map((r: any) => (
                      <tr key={r.produto}>
                        <td className="px-3 py-2 font-semibold">{r.produto}</td>
                        <td className="px-3 py-2">{r.categoria ?? "—"}</td>
                        <td className="px-3 py-2 text-right">
                          {fmtNumber(r.quantidade)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.custoMedio)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.custoTotal)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.valorBruto)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.valorUnitarioMedio)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtPct(r.margemLucro)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Table>
            </ReportSection>
          ) : null}


          {active === "lucro-margem" ? (
            <ReportSection
              title="Gráfico de lucro bruto e margem por mês"
              description="Lucro bruto e margem mês a mês, considerando CMV quando disponível."
              rows={filterRows("lucro-margem", data.lucroMargemMes)}
            >
              <ChartCard
                title="Receita, lucro bruto e margem"
                description="Combina valor vendido, lucro bruto e margem para enxergar qualidade da receita."
              >
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartLucroMargem}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="mes" />
                    <YAxis yAxisId="left" />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tickFormatter={v => `${Math.round(Number(v) * 100)}%`}
                    />
                    <Tooltip
                      formatter={(v: any, name) =>
                        String(name).includes("margem")
                          ? fmtPct(v)
                          : fmtMoney(v)
                      }
                    />
                    <Legend />
                    <Area
                      yAxisId="left"
                      type="monotone"
                      dataKey="receita"
                      name="Receita"
                      fill="#d1fae5"
                      stroke="#10b981"
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="lucroBruto"
                      name="Lucro bruto"
                      fill="#10b981"
                    />
                    <Line
                      yAxisId="right"
                      dataKey="margemLucro"
                      name="Margem"
                      stroke="#1d4ed8"
                      strokeWidth={2}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </ChartCard>
              {renderTableFilter(
                "lucro-margem",
                data.lucroMargemMes.length,
                filterRows("lucro-margem", data.lucroMargemMes).length
              )}
              <Table>
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("lucro-margem", "mes", "Mês")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("lucro-margem", "receita", "Receita", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("lucro-margem", "cmv", "CMV", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("lucro-margem", "lucro", "Lucro bruto", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("lucro-margem", "margem", "Margem", "right")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {filterRows("lucro-margem", data.lucroMargemMes).map((r: any) => (
                      <tr key={r.mes}>
                        <td className="px-3 py-2 font-semibold">{r.mes}</td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.valorLiquido ?? r.valorBruto)}
                        </td>
                        <td className="px-3 py-2 text-right">{fmtMoney(r.custoTotal)}</td>
                        <td className="px-3 py-2 text-right">{fmtMoney(r.lucroBruto)}</td>
                        <td className="px-3 py-2 text-right">{fmtPct(r.margemLucro)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Table>
            </ReportSection>
          ) : null}


          {active === "abc-clientes" ? (
            <ReportSection
              title="Curva ABC de clientes"
              description="Classificação A/B/C pela receita líquida acumulada. Clique no gráfico para filtrar."
              rows={(totalRowsByReport["abc-clientes"] ?? []).map((r: any) => ({
                cliente: r.nome,
                classe: r.classe,
                valor: r.valor,
                participacao: r.participacao,
                acumulado: r.acumulado,
              }))}
            >
              <ChartCard title="Ranking ABC" description="Barras por receita líquida.">
                <AbcChart
                  rows={data.abcClientes ?? []}
                  labelKey="Receita líquida"
                  onPick={nome => setDrillFor("abc-clientes", nome)}
                />
              </ChartCard>
              <ChartCard title="Pareto acumulado" description="Participação acumulada da carteira.">
                <AbcParetoChart rows={data.abcClientes ?? []} />
              </ChartCard>
              {drill?.report === "abc-clientes" ? (
                <DrillBanner label={drill.value} onClear={() => setDrill(null)} />
              ) : null}
              {renderTableFilter(
                "abc-clientes",
                (data.abcClientes ?? []).length,
                filterRowsDrill(
                  "abc-clientes",
                  data.abcClientes ?? [],
                  (r: any) => r.nome
                ).length
              )}
              <Table>
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("abc-clientes", "nome", "Cliente")}
                      </th>
                      <th className="px-3 py-2 text-center">
                        {columnHeader("abc-clientes", "classe", "Classe", "center")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("abc-clientes", "valor", "Valor", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("abc-clientes", "participacao", "Participação", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("abc-clientes", "acumulado", "Acumulado", "right")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {(totalRowsByReport["abc-clientes"] ?? [])
                      .slice(0, 100)
                      .map((r: any) => (
                        <tr key={r.id}>
                          <td className="px-3 py-2 font-semibold">{r.nome}</td>
                          <td className="px-3 py-2 text-center">
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                                r.classe === "A"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : r.classe === "B"
                                    ? "bg-sky-100 text-sky-800"
                                    : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {r.classe}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right">{fmtMoney(r.valor)}</td>
                          <td className="px-3 py-2 text-right">{fmtPct(r.participacao)}</td>
                          <td className="px-3 py-2 text-right">{fmtPct(r.acumulado)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </Table>
            </ReportSection>
          ) : null}

          {active === "abc-produtos" ? (
            <ReportSection
              title="Curva ABC de produtos"
              description="Produtos que mais contribuem para o faturamento bruto."
                  rows={(totalRowsByReport["abc-produtos"] ?? []).map(
                (r: any) => ({
                  produto: r.nome,
                  "unidades vendidas": r.quantidade ?? 0,
                  classe: r.classe,
                  valor: r.valor,
                  participacao: r.participacao,
                  acumulado: r.acumulado,
                })
              )}
            >
              <ChartCard title="Ranking ABC de produtos">
                <AbcChart
                  rows={data.abcProdutos ?? []}
                  labelKey="Receita bruta"
                  onPick={nome => setDrillFor("abc-produtos", nome)}
                />
              </ChartCard>
              {drill?.report === "abc-produtos" ? (
                <DrillBanner label={drill.value} onClear={() => setDrill(null)} />
              ) : null}
              {renderTableFilter(
                "abc-produtos",
                (data.abcProdutos ?? []).length,
                filterRowsDrill(
                  "abc-produtos",
                  data.abcProdutos ?? [],
                  (r: any) => r.nome
                ).length
              )}
              <Table>
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("abc-produtos", "nome", "Produto")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader(
                          "abc-produtos",
                          "quantidade",
                          "Unidades vendidas",
                          "right"
                        )}
                      </th>
                      <th className="px-3 py-2 text-center">
                        {columnHeader("abc-produtos", "classe", "Classe", "center")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("abc-produtos", "valor", "Valor", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("abc-produtos", "participacao", "Participação", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("abc-produtos", "acumulado", "Acumulado", "right")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {(totalRowsByReport["abc-produtos"] ?? []).map((r: any) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2 font-semibold">{r.nome}</td>
                        <td className="px-3 py-2 text-right">
                          {fmtNumber(r.quantidade ?? 0)}
                        </td>
                        <td className="px-3 py-2 text-center">{r.classe}</td>
                        <td className="px-3 py-2 text-right">{fmtMoney(r.valor)}</td>
                        <td className="px-3 py-2 text-right">{fmtPct(r.participacao)}</td>
                        <td className="px-3 py-2 text-right">{fmtPct(r.acumulado)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Table>
            </ReportSection>
          ) : null}


          {active === "margem" ? (
            <ReportSection
              title="Margem por cliente"
              description="Lucro bruto e margem quando custo unitário está preenchido nos itens."
              rows={filterRowsDrill(
                "margem",
                data.margemPorCliente ?? [],
                (r: any) => r.cliente
              )}
            >
              {!data.disponibilidade.cmv ? (
                <Notice>
                  Preencha custo unitário nos itens (sync Conta Azul) para ver margem real.
                </Notice>
              ) : null}
              <ChartCard title="Margem e lucro por cliente">
                <MargemChart
                  rows={data.margemPorCliente ?? []}
                  onPick={nome => setDrillFor("margem", nome)}
                />
              </ChartCard>
              {drill?.report === "margem" ? (
                <DrillBanner label={drill.value} onClear={() => setDrill(null)} />
              ) : null}
              {renderTableFilter(
                "margem",
                (data.margemPorCliente ?? []).length,
                filterRowsDrill(
                  "margem",
                  data.margemPorCliente ?? [],
                  (r: any) => r.cliente
                ).length
              )}
              <Table>
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("margem", "cliente", "Cliente")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("margem", "receita", "Receita líquida", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("margem", "custo", "Custo", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("margem", "lucro", "Lucro", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("margem", "margem", "Margem", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("margem", "ticket", "Ticket", "right")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {filterRowsDrill(
                      "margem",
                      data.margemPorCliente ?? [],
                      (r: any) => r.cliente
                    ).map((r: any) => (
                      <tr key={r.clienteId}>
                        <td className="px-3 py-2">
                          <ClienteLink id={r.clienteId} nome={r.cliente} />
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.valorLiquido)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.custoTotal)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.lucroBruto)}
                        </td>
                        <td className="px-3 py-2 text-right">{fmtPct(r.margemLucro)}</td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.ticketMedio)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Table>
            </ReportSection>
          ) : null}


          {active === "clientes" ? (
            <ReportSection
              title="Relação de clientes"
              description="Lista completa dos clientes cadastrados com dados básicos."
              rows={filterRows("clientes", data.clientes)}
            >
              <ChartCard
                title="Distribuição da carteira por situação"
                description="Mostra a composição da base cadastrada."
              >
                {chartClientesSituacao.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={chartClientesSituacao}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={70}
                        outerRadius={110}
                        label
                      >
                        {chartClientesSituacao.map((_, idx) => (
                          <Cell
                            key={`clientes-situacao-${idx}`}
                            fill={CHART_COLORS[idx % CHART_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip formatter={(v: any) => fmtNumber(v)} />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="Sem clientes cadastrados." />
                )}
              </ChartCard>
              {renderTableFilter(
                "clientes",
                data.clientes.length,
                filterRows("clientes", data.clientes).length
              )}
              <Table>
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("clientes", "nome", "Nome")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("clientes", "tipo", "Tipo")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("clientes", "situacao", "Situação")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("clientes", "cnpjCpf", "CNPJ/CPF")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("clientes", "contato", "Contato")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {filterRows("clientes", data.clientes).map((r: any) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2 font-semibold">{r.nome}</td>
                        <td className="px-3 py-2">{r.tipo}</td>
                        <td className="px-3 py-2">{r.situacao}</td>
                        <td className="px-3 py-2">{r.cnpjCpf ?? "—"}</td>
                        <td className="px-3 py-2">
                          {r.email ?? r.telefone ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Table>
            </ReportSection>
          ) : null}

          {active === "vendas-detalhadas" ? (
            <ReportSection
              title="Relação detalhada das vendas"
              description="Cliente, vendedor, data, valor bruto, líquido, frete e desconto aplicado."
              rows={filterRows("vendas-detalhadas", data.vendasDetalhadas)}
            >
              <ChartCard
                title="Evolução mensal de vendas"
                description="Compara valor bruto, líquido e quantidade de pedidos."
              >
                {chartVendasDetalhadas.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartVendasDetalhadas}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="mes" />
                      <YAxis yAxisId="left" tickFormatter={v => fmtMoney(Number(v), 0)} />
                      <YAxis yAxisId="right" orientation="right" />
                      <Tooltip
                        formatter={(v: any, name) =>
                          name === "pedidos" ? fmtNumber(v) : fmtMoney(v)
                        }
                      />
                      <Legend />
                      <Bar yAxisId="left" dataKey="bruto" name="Bruto" fill="#0ea5e9" />
                      <Bar yAxisId="left" dataKey="liquido" name="Líquido" fill="#059669" />
                      <Line
                        yAxisId="right"
                        dataKey="pedidos"
                        name="Pedidos"
                        stroke="#8b5cf6"
                        strokeWidth={2}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="Sem vendas no período." />
                )}
              </ChartCard>
              {renderTableFilter(
                "vendas-detalhadas",
                data.vendasDetalhadas.length,
                filterRows("vendas-detalhadas", data.vendasDetalhadas).length
              )}
              <TableCapNotice
                total={filterRows("vendas-detalhadas", data.vendasDetalhadas).length}
                cap={150}
                showingAll={mostrarTodasLinhas}
                onShowAll={() => setMostrarTodasLinhas(true)}
              />
              <Table>
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("vendas-detalhadas", "data", "Data")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("vendas-detalhadas", "cliente", "Cliente")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("vendas-detalhadas", "vendedor", "Vendedor")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-detalhadas", "bruto", "Bruto", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-detalhadas", "liquido", "Líquido", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-detalhadas", "frete", "Frete", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-detalhadas", "desconto", "Desconto", "right")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {(mostrarTodasLinhas
                      ? filterRows("vendas-detalhadas", data.vendasDetalhadas)
                      : filterRows("vendas-detalhadas", data.vendasDetalhadas).slice(0, 150)
                    ).map((r: any) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2">{fmtDate(r.dataVenda)}</td>
                        <td className="px-3 py-2 font-semibold">{r.cliente}</td>
                        <td className="px-3 py-2">{r.vendedor}</td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.valorBruto)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.valorLiquido)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.frete)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.desconto)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Table>
            </ReportSection>
          ) : null}

          {active === "produtos-vendidos" ? (
            <ReportSection
              title="Relação detalhada de produtos vendidos"
              description="Produto, quantidade, valor total, cliente, data, tipo de item e desconto aplicado."
              rows={filterRows("produtos-vendidos", data.produtosVendidosDetalhados)}
            >
              <ChartCard
                title="Produtos mais vendidos por valor"
                description="Ranking dos produtos com maior receita no período."
              >
                {chartProdutosVendidos.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartProdutosVendidos}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="label" />
                      <YAxis yAxisId="left" tickFormatter={v => fmtMoney(Number(v), 0)} />
                      <YAxis yAxisId="right" orientation="right" />
                      <Tooltip
                        formatter={(v: any, name) =>
                          name === "quantidade" ? fmtNumber(v) : fmtMoney(v)
                        }
                      />
                      <Legend />
                      <Bar
                        yAxisId="left"
                        dataKey="valorTotal"
                        name="Valor total"
                        fill="#059669"
                      />
                      <Line
                        yAxisId="right"
                        dataKey="quantidade"
                        name="Quantidade"
                        stroke="#f59e0b"
                        strokeWidth={2}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="Sem produtos vendidos no período." />
                )}
              </ChartCard>
              {renderTableFilter(
                "produtos-vendidos",
                data.produtosVendidosDetalhados.length,
                filterRows("produtos-vendidos", data.produtosVendidosDetalhados).length
              )}
              <TableCapNotice
                total={filterRows("produtos-vendidos", data.produtosVendidosDetalhados).length}
                cap={200}
                showingAll={mostrarTodasLinhas}
                onShowAll={() => setMostrarTodasLinhas(true)}
              />
              <Table>
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("produtos-vendidos", "data", "Data")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("produtos-vendidos", "cliente", "Cliente")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("produtos-vendidos", "produto", "Produto")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("produtos-vendidos", "tipo", "Tipo")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("produtos-vendidos", "quantidade", "Qtd.", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("produtos-vendidos", "valorTotal", "Valor total", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("produtos-vendidos", "desconto", "Desconto", "right")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {(mostrarTodasLinhas
                      ? filterRows("produtos-vendidos", data.produtosVendidosDetalhados)
                      : filterRows("produtos-vendidos", data.produtosVendidosDetalhados).slice(0, 200)
                    ).map((r: any, idx: number) => (
                        <tr key={`${r.pedidoId}-${r.produto}-${idx}`}>
                          <td className="px-3 py-2">{fmtDate(r.dataVenda)}</td>
                          <td className="px-3 py-2 font-semibold">
                            {r.cliente}
                          </td>
                          <td className="px-3 py-2">{r.produto}</td>
                          <td className="px-3 py-2">{r.tipoItem}</td>
                          <td className="px-3 py-2 text-right">
                            {fmtNumber(r.quantidade)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {fmtMoney(r.valorTotal)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {fmtMoney(r.descontoAplicado)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </Table>
            </ReportSection>
          ) : null}

          {active === "vendas-por-classe" ? (
            <ReportSection
              title="Vendas por classe"
              description="Ajuste manual só neste relatório — não altera Pedidos → Produtos. Clique na classe para filtrar."
              rows={vistaVendasPorClasse.vendasPorClasse.map((r: any) => ({
                classe: r.classe,
                produtos: r.produtos,
                quantidade: r.quantidade,
                valorBruto: r.valorBruto,
                participacao: r.participacao,
              }))}
            >
              <div className="mb-4 flex flex-wrap items-center gap-2">
                {!editandoClasses ? (
                  <button
                    type="button"
                    onClick={() => {
                      const draft: Record<string, string> = {};
                      for (const p of data.produtosPorClasse ?? []) {
                        draft[p.produto] = p.classe;
                      }
                      setRascunhoProdutoClasse(draft);
                      setEditandoClasses(true);
                    }}
                    className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-950/30 dark:text-emerald-200"
                  >
                    Editar classes
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={salvarMapaClasses.isPending}
                      onClick={() => {
                        const produtoParaClasse: Record<string, string> = {};
                        for (const p of data.produtosPorClasse ?? []) {
                          const escolhida =
                            rascunhoProdutoClasse[p.produto] ?? p.classe;
                          if (escolhida && escolhida !== p.classeBase) {
                            produtoParaClasse[p.produto] = escolhida;
                          }
                        }
                        salvarMapaClasses.mutate({
                          unificarClasse:
                            data.mapaVendasPorClasse?.unificarClasse ?? {},
                          produtoParaClasse,
                        });
                      }}
                      className="rounded-xl border border-emerald-600 bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                    >
                      {salvarMapaClasses.isPending ? "Salvando…" : "Salvar mapa"}
                    </button>
                    <button
                      type="button"
                      disabled={salvarMapaClasses.isPending}
                      onClick={() => {
                        setEditandoClasses(false);
                        setRascunhoProdutoClasse({});
                        setClassesExtras([]);
                        setNovaClasseNome("");
                      }}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-white/15 dark:bg-white/5 dark:text-slate-200"
                    >
                      Cancelar
                    </button>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={novaClasseNome}
                        onChange={e => setNovaClasseNome(e.target.value)}
                        placeholder="Nova classe…"
                        className="h-9 w-44 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-400 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const nome = novaClasseNome.trim();
                          if (!nome) return;
                          setClassesExtras(cur =>
                            cur.includes(nome) ? cur : [...cur, nome]
                          );
                          setNovaClasseNome("");
                        }}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-white/15 dark:bg-white/5 dark:text-slate-200"
                      >
                        Adicionar classe
                      </button>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Mude a classe de cada produto abaixo. Totais atualizam na hora.
                    </p>
                  </>
                )}
              </div>

              <div className="mb-4 grid gap-4 lg:grid-cols-2">
                <ChartCard
                  title="Participação por classe"
                  description="Receita bruta no período."
                >
                  {chartVendasPorClasse.length ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={chartVendasPorClasse}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={70}
                          outerRadius={110}
                          label={({ name, percent }: any) =>
                            `${name} ${Math.round((percent ?? 0) * 100)}%`
                          }
                          onClick={(entry: any) => {
                            if (entry?.name) setDrillFor("vendas-por-classe", entry.name);
                          }}
                          style={{ cursor: "pointer" }}
                        >
                          {chartVendasPorClasse.map((_, idx) => (
                            <Cell
                              key={`classe-${idx}`}
                              fill={CHART_COLORS[idx % CHART_COLORS.length]}
                            />
                          ))}
                        </Pie>
                        <Tooltip formatter={(v: any) => fmtMoney(Number(v))} />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <EmptyChart message="Sem vendas classificadas no período." />
                  )}
                </ChartCard>
                <ChartCard
                  title="Valor e quantidade por classe"
                  description="Barras de receita com linha de quantidade."
                >
                  {chartVendasPorClasse.length ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={chartVendasPorClasse}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" />
                        <YAxis
                          yAxisId="left"
                          tickFormatter={v => fmtMoney(Number(v), 0)}
                        />
                        <YAxis yAxisId="right" orientation="right" />
                        <Tooltip
                          formatter={(v: any, name) =>
                            String(name).includes("Qtd")
                              ? fmtNumber(v)
                              : fmtMoney(v)
                          }
                        />
                        <Legend />
                        <Bar
                          yAxisId="left"
                          dataKey="value"
                          name="Valor bruto"
                          fill="#059669"
                          cursor="pointer"
                          onClick={(entry: any) => {
                            if (entry?.name) setDrillFor("vendas-por-classe", entry.name);
                          }}
                        />
                        <Line
                          yAxisId="right"
                          dataKey="quantidade"
                          name="Qtd."
                          stroke="#f59e0b"
                          strokeWidth={2}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  ) : (
                    <EmptyChart message="Sem vendas classificadas no período." />
                  )}
                </ChartCard>
              </div>

              {drill?.report === "vendas-por-classe" ? (
                <DrillBanner
                  label={drill.value}
                  onClear={() => setDrill(null)}
                />
              ) : null}

              <TotalsBar
                rows={vistaVendasPorClasse.vendasPorClasse}
                totals={totalsByReport["vendas-por-classe"] ?? []}
              />
              <Table>
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">Classe</th>
                      <th className="px-3 py-2 text-right">Produtos</th>
                      <th className="px-3 py-2 text-right">Qtd.</th>
                      <th className="px-3 py-2 text-right">Valor bruto</th>
                      <th className="px-3 py-2 text-right">Participação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {vistaVendasPorClasse.vendasPorClasse.map((r: any) => (
                      <tr
                        key={r.classe}
                        className="cursor-pointer hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20"
                        onClick={() => setDrillFor("vendas-por-classe", r.classe)}
                      >
                        <td className="px-3 py-2 font-semibold">{r.classe}</td>
                        <td className="px-3 py-2 text-right">{fmtNumber(r.produtos)}</td>
                        <td className="px-3 py-2 text-right">{fmtNumber(r.quantidade)}</td>
                        <td className="px-3 py-2 text-right">{fmtMoney(r.valorBruto)}</td>
                        <td className="px-3 py-2 text-right">{fmtPct(r.participacao)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Table>

              <div className="mt-6">
                <h3 className="mb-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                  Produtos por classe
                  {drill?.report === "vendas-por-classe" && drill.value
                    ? ` — ${drill.value}`
                    : ""}
                </h3>
                <TableCapNotice
                  total={
                    (drill?.report === "vendas-por-classe" && drill.value
                      ? vistaVendasPorClasse.produtos.filter(
                          (p: any) => p.classe === drill.value
                        )
                      : vistaVendasPorClasse.produtos
                    ).length
                  }
                  cap={200}
                  showingAll={mostrarTodasLinhas}
                  onShowAll={() => setMostrarTodasLinhas(true)}
                />
                <Table>
                  <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                    <thead className="bg-slate-50 dark:bg-white/5">
                      <tr>
                        <th className="px-3 py-2 text-left">Classe</th>
                        <th className="px-3 py-2 text-left">Produto</th>
                        <th className="px-3 py-2 text-left">Base (cadastro)</th>
                        <th className="px-3 py-2 text-right">Qtd.</th>
                        <th className="px-3 py-2 text-right">Valor bruto</th>
                        <th className="px-3 py-2 text-right">% na classe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                      {(() => {
                        const filtrados =
                          drill?.report === "vendas-por-classe" && drill.value
                            ? vistaVendasPorClasse.produtos.filter(
                                (p: any) => p.classe === drill.value
                              )
                            : vistaVendasPorClasse.produtos;
                        const rows = mostrarTodasLinhas
                          ? filtrados
                          : filtrados.slice(0, 200);
                        return rows.map((r: any, idx: number) => (
                          <tr key={`${r.produto}-${idx}`}>
                            <td className="px-3 py-2">
                              {editandoClasses ? (
                                <select
                                  value={
                                    rascunhoProdutoClasse[r.produto] ?? r.classe
                                  }
                                  onChange={e => {
                                    const value = e.target.value;
                                    setRascunhoProdutoClasse(cur => ({
                                      ...cur,
                                      [r.produto]: value,
                                    }));
                                  }}
                                  className="h-9 max-w-[14rem] rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-900 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                                >
                                  {vistaVendasPorClasse.classesOpcoes.map(c => (
                                    <option key={c} value={c}>
                                      {c}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span
                                  className={
                                    r.sobrescrito
                                      ? "font-semibold text-emerald-700 dark:text-emerald-300"
                                      : undefined
                                  }
                                >
                                  {r.classe}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 font-semibold">{r.produto}</td>
                            <td className="px-3 py-2 text-slate-500">
                              {r.classeBase ?? r.categoriaCadastro ?? "—"}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {fmtNumber(r.quantidade)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {fmtMoney(r.valorBruto)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {fmtPct(r.participacaoClasse)}
                            </td>
                          </tr>
                        ));
                      })()}
                    </tbody>
                  </table>
                </Table>
              </div>
            </ReportSection>
          ) : null}

          {active === "projecao-volume" ? (
            <ReportSection
              title="Projeção de volume por produto"
              description={`Média mensal do período selecionado (${projecaoVolumeView.nMesesBase} mês${projecaoVolumeView.nMesesBase === 1 ? "" : "es"} base) × ${nMesesProjecao} mês${nMesesProjecao === 1 ? "" : "es"} à frente${
                projecaoVolumeView.labelsProjecao.length
                  ? `: ${projecaoVolumeView.labelsProjecao.join(", ")}`
                  : ""
              }. Unidades e faturamento bruto Conta Azul.`}
              rows={projecaoVolumeExport.rows}
              exportFooters={projecaoVolumeExport.footers}
              exportKpis={projecaoVolumeExport.kpis}
              exportSubtitleExtra={`Projeção ${nMesesProjecao} mês${nMesesProjecao === 1 ? "" : "es"}: ${projecaoVolumeExport.mesesLabel}.`}
            >
              <div className="mb-3 flex flex-wrap items-end gap-3">
                <label className="flex min-w-44 flex-col gap-1 text-xs font-bold text-slate-600 dark:text-slate-300">
                  Meses de projeção à frente
                  <select
                    value={nMesesProjecao}
                    onChange={e => setMesesProjecao(Number(e.target.value) || 3)}
                    className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map(n => (
                      <option key={n} value={n}>
                        {n} {n === 1 ? "mês" : "meses"}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="max-w-xl text-xs text-slate-500 dark:text-slate-400">
                  O período do filtro acima é a base histórica. A média = total do
                  período ÷ meses civis da base. A projeção multiplica essa média
                  pelos meses escolhidos
                  {projecaoVolumeView.labelsProjecao.length
                    ? ` (${projecaoVolumeView.labelsProjecao.join(", ")})`
                    : ""}
                  .
                </p>
              </div>
              <div className="mb-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-400/25 dark:bg-emerald-950/20">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                    Total média un./mês
                  </div>
                  <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                    {fmtNumber(projecaoVolumeView.totais.quantidadeMediaMensal)}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-400/25 dark:bg-emerald-950/20">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                    Total média R$/mês
                  </div>
                  <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                    {fmtMoney(projecaoVolumeView.totais.valorMediaMensal)}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-400/25 dark:bg-emerald-950/20">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                    Total projeção un. ({nMesesProjecao}{" "}
                    {nMesesProjecao === 1 ? "mês" : "meses"})
                  </div>
                  <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                    {fmtNumber(projecaoVolumeView.totais.quantidadeProjetada)}
                  </div>
                  {projecaoVolumeView.labelsProjecao.length ? (
                    <div className="mt-0.5 text-[10px] font-semibold text-emerald-700/80 dark:text-emerald-300/80">
                      {projecaoVolumeView.labelsProjecao.join(" · ")}
                    </div>
                  ) : null}
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-400/25 dark:bg-emerald-950/20">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                    Total projeção R$ ({nMesesProjecao}{" "}
                    {nMesesProjecao === 1 ? "mês" : "meses"})
                  </div>
                  <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                    {fmtMoney(projecaoVolumeView.totais.valorProjetado)}
                  </div>
                  {projecaoVolumeView.labelsProjecao.length ? (
                    <div className="mt-0.5 text-[10px] font-semibold text-emerald-700/80 dark:text-emerald-300/80">
                      {projecaoVolumeView.labelsProjecao.join(" · ")}
                    </div>
                  ) : null}
                </div>
              </div>
              <ChartCard
                title="Top produtos na projeção"
                description="Volume e faturamento projetados (média × meses)."
              >
                {chartProjecaoVolume.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartProjecaoVolume}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="produto" />
                      <YAxis
                        yAxisId="left"
                        tickFormatter={v => fmtMoney(Number(v), 0)}
                      />
                      <YAxis yAxisId="right" orientation="right" />
                      <Tooltip
                        formatter={(v: any, name) =>
                          name === "unidades" ? fmtNumber(v) : fmtMoney(v)
                        }
                      />
                      <Legend />
                      <Bar
                        yAxisId="left"
                        dataKey="faturamento"
                        name="Faturamento proj."
                        fill="#059669"
                      />
                      <Line
                        yAxisId="right"
                        dataKey="unidades"
                        name="Unidades proj."
                        stroke="#f59e0b"
                        strokeWidth={2}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="Sem vendas no período base para projetar." />
                )}
              </ChartCard>
              {renderTableFilter(
                "projecao-volume",
                projecaoVolumeView.produtos.length,
                filterRows("projecao-volume", projecaoVolumeView.produtos)
                  .length
              )}
              <Table>
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("projecao-volume", "produto", "Produto")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader(
                          "projecao-volume",
                          "qtdMedia",
                          "Média un./mês",
                          "right"
                        )}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader(
                          "projecao-volume",
                          "valorMedia",
                          "Média R$/mês",
                          "right"
                        )}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader(
                          "projecao-volume",
                          "qtdProj",
                          `Projeção un. (${nMesesProjecao} ${nMesesProjecao === 1 ? "mês" : "meses"})`,
                          "right"
                        )}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader(
                          "projecao-volume",
                          "valorProj",
                          `Projeção R$ (${nMesesProjecao} ${nMesesProjecao === 1 ? "mês" : "meses"})`,
                          "right"
                        )}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {filterRows(
                      "projecao-volume",
                      projecaoVolumeView.produtos
                    ).map(r => (
                      <tr key={r.produto}>
                        <td className="px-3 py-2 font-semibold">{r.produto}</td>
                        <td className="px-3 py-2 text-right">
                          {fmtNumber(r.quantidadeMediaMensal)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.valorMediaMensal)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtNumber(r.quantidadeProjetada)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.valorProjetado)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Table>
            </ReportSection>
          ) : null}

          {active === "vendas-mes" ? (
            <ReportSection
              title="Total de vendas por mês"
              description="Valor total vendido em cada mês, alternando entre bruto, líquido, frete e desconto."
              rows={filterRows("vendas-mes", data.vendasPorMes)}
            >
              <div className="mb-4 flex flex-wrap items-center gap-2">
                {(
                  ["valorBruto", "valorLiquido", "frete", "desconto"] as const
                ).map(m => (
                  <button
                    key={m}
                    type="button"
                    className={`rounded-full px-3 py-1.5 text-xs font-bold ${metricaMes === m ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-700"}`}
                    onClick={() => setMetricaMes(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <ChartCard
                title="Série mensal de vendas"
                description="Alterne a métrica para analisar receita, frete e descontos."
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.vendasPorMes}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="mes" />
                    <YAxis />
                    <Tooltip formatter={(v: any) => fmtMoney(v)} />
                    <Bar dataKey={metricaMes} fill="#10b981" />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
              {renderTableFilter(
                "vendas-mes",
                data.vendasPorMes.length,
                filterRows("vendas-mes", data.vendasPorMes).length
              )}
              <Table>
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("vendas-mes", "mes", "Mês")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-mes", "vendas", "Vendas", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-mes", "itens", "Itens", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-mes", "bruto", "Bruto", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-mes", "liquido", "Líquido", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-mes", "frete", "Frete", "right")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("vendas-mes", "desconto", "Desconto", "right")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {filterRows("vendas-mes", data.vendasPorMes).map((r: any) => (
                      <tr key={r.mes}>
                        <td className="px-3 py-2 font-semibold">{r.mes}</td>
                        <td className="px-3 py-2 text-right">{fmtNumber(r.vendas)}</td>
                        <td className="px-3 py-2 text-right">{fmtNumber(r.quantidadeItens)}</td>
                        <td className="px-3 py-2 text-right">{fmtMoney(r.valorBruto)}</td>
                        <td className="px-3 py-2 text-right">{fmtMoney(r.valorLiquido)}</td>
                        <td className="px-3 py-2 text-right">{fmtMoney(r.frete)}</td>
                        <td className="px-3 py-2 text-right">{fmtMoney(r.desconto)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Table>
            </ReportSection>
          ) : null}

          {active === "orcamentos" ? (
            <ReportSection
              title="Situação dos orçamentos"
              description="Orçamentos em andamento, cliente, data e valor bruto."
              rows={filterRows("orcamentos", data.orcamentos).map((r: any) => ({
                Número: String(r.numero ?? "").trim() || "—",
                Cliente: r.cliente ?? "",
                Data: fmtDate(r.dataOrcamento),
                Status: r.status ?? "",
                Valor: fmtMoney(Number(r.valorBruto ?? 0)),
              }))}
            >
              <ChartCard
                title="Orçamentos por status"
                description="Mostra quantidade e valor bruto em cada situação."
              >
                {chartOrcamentos.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartOrcamentos}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="status" />
                      <YAxis yAxisId="left" tickFormatter={v => fmtMoney(Number(v), 0)} />
                      <YAxis yAxisId="right" orientation="right" />
                      <Tooltip
                        formatter={(v: any, name) =>
                          name === "quantidade" ? fmtNumber(v) : fmtMoney(v)
                        }
                      />
                      <Legend />
                      <Bar
                        yAxisId="left"
                        dataKey="valorBruto"
                        name="Valor bruto"
                        fill="#8b5cf6"
                      />
                      <Line
                        yAxisId="right"
                        dataKey="quantidade"
                        name="Quantidade"
                        stroke="#059669"
                        strokeWidth={2}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyChart message="Sem orçamentos no período." />
                )}
              </ChartCard>
              {renderTableFilter(
                "orcamentos",
                data.orcamentos.length,
                filterRows("orcamentos", data.orcamentos).length
              )}
              <Table>
                <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-white/10">
                  <thead className="bg-slate-50 dark:bg-white/5">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("orcamentos", "numero", "Número")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("orcamentos", "data", "Data")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("orcamentos", "cliente", "Cliente")}
                      </th>
                      <th className="px-3 py-2 text-left">
                        {columnHeader("orcamentos", "status", "Status")}
                      </th>
                      <th className="px-3 py-2 text-right">
                        {columnHeader("orcamentos", "valor", "Valor bruto", "right")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {filterRows("orcamentos", data.orcamentos).map((r: any) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2 tabular-nums">
                          {String(r.numero ?? "").trim() || "—"}
                        </td>
                        <td className="px-3 py-2">
                          {fmtDate(r.dataOrcamento)}
                        </td>
                        <td className="px-3 py-2 font-semibold">{r.cliente}</td>
                        <td className="px-3 py-2">{r.status}</td>
                        <td className="px-3 py-2 text-right">
                          {fmtMoney(r.valorBruto)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Table>
            </ReportSection>
          ) : null}

        </>
      )}
    </div>
    </ReportExportContext.Provider>
  );
}
