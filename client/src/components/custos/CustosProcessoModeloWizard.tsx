/**
 * Assistente passo a passo: modelos de processo (folhosas, legumes…)
 * MO (CLT/PJ via equipes) + máquina (energia, deprec., consumíveis).
 */

import { TooltipInfo } from "@/components/ui/TooltipInfo";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DecimalInput } from "@/components/custos/DecimalInput";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseOptDecimal } from "@/lib/decimalInput";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  kgLiquidoPorUnidadeDeRendimentoKg,
  rendimentoUnidadesPorKg,
  type CategoriaProdutoCusto,
  type ModoCompraMp,
} from "@shared/custosProduto";
import {
  calcularLinhaProcessoIndustrial,
  depreciacaoReaisKgDeEquipamento,
  etapasLinhaComMoVisiveis,
  familiaUsaRotaColheitaEmbalagem,
  FAMILIAS_PROCESSO_MODELO,
  LABEL_FAMILIA_PROCESSO_MODELO,
  resumoCustoProcesso,
  LINHA_ETAPA_CAMPO_OPERADOR,
  LINHA_PROCESSO_INDUSTRIAL_PADRAO,
  LINHA_PROCESSO_FLORES_PADRAO,
  LINHA_PROCESSO_MICROVERDES_PADRAO,
  modeloComumDeLinhaProcesso,
  normalizarLinhaProcessoInput,
  type CustoMaquinaInput,
  type FamiliaProcessoModelo,
  type LinhaProcessoIndustrialInput,
  type LinhaProcessoIndustrialResult,
  type OperadorLinhaProcesso,
  type ProcessoModeloRecord,
} from "@shared/custosLinhaProcessoIndustrial";
import {
  LABEL_PERFIL_PROCESSO_PRODUTO,
  mesmoVinculoDeCusto,
  type MapeamentoProdutoComercial,
  PERFIS_PROCESSO_PRODUTO,
  type PerfilProcessoProduto,
} from "@shared/custosProdutoProcessoPadrao";
import {
  LABEL_REGIME_MO_ETAPA,
  LABEL_REGIME_MO_EQUIPE,
  REGIMES_MO_ETAPA,
  type CustoHoraPorRegime,
  type RegimeMoEtapa,
} from "@shared/custosMoEquipe";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Cog,
  Download,
  Factory,
  Plus,
  Save,
  Trash2,
} from "lucide-react";

const AUDITORIA_SCHEMA = "fazendas-up-processo-modelo-auditoria" as const;
const AUDITORIA_VERSION = 1;

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function slugArquivo(nome: string): string {
  return (
    nome
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "modelo"
  );
}
const fmtMoney = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

const STEPS = [
  { id: "modelo", title: "Modelo", desc: "Escolha ou crie um modelo de linha" },
  { id: "base", title: "Base", desc: "Equipes MO, tarifa kWh e volume de referência" },
  { id: "mo", title: "Mão de obra", desc: "Operadores, tempos e consumíveis por etapa" },
  { id: "maquina", title: "Máquinas", desc: "Energia, depreciação e consumíveis" },
  { id: "insumos", title: "Insumos", desc: "Embalagem, etiqueta e regime padrão" },
  { id: "resultado", title: "Resultado", desc: "Custo do processamento com embalagem e etiqueta" },
  { id: "produtos", title: "Produtos", desc: "Vincular SKUs e gerar fichas" },
] as const;

type StepId = (typeof STEPS)[number]["id"];

type LinhaMap = {
  original: MapeamentoProdutoComercial;
  fichaAtiva: boolean;
  etapasDivergentes: boolean | null;
  produtoComercialId: string;
  nome: string;
  semFicha: boolean;
  categoriaCusto: CategoriaProdutoCusto;
  perfilProcesso: PerfilProcessoProduto;
  kgPorUnidade: string;
  modoCompraMp: ModoCompraMp;
  processoModeloId: string;
  perfilSugerido: PerfilProcessoProduto;
};

function vinculoDaLinha(l: LinhaMap): MapeamentoProdutoComercial {
  return {
    produtoComercialId: l.produtoComercialId,
    categoriaCusto: l.categoriaCusto,
    perfilProcesso: l.perfilProcesso,
    kgPorUnidade: parseOptDecimal(l.kgPorUnidade),
    modoCompraMp: l.modoCompraMp,
    processoModeloId: l.processoModeloId ? Number(l.processoModeloId) : null,
  };
}

function linhaInicial(familia: FamiliaProcessoModelo): LinhaProcessoIndustrialInput {
  if (familia === "microverdes") {
    return { ...LINHA_PROCESSO_MICROVERDES_PADRAO, colheitaMinPorUn: 4, embalagemMinPorUn: 0 };
  }
  if (familia === "flores") {
    return { ...LINHA_PROCESSO_FLORES_PADRAO, colheitaMinPorUn: 5, embalagemMinPorUn: 0 };
  }
  return { ...LINHA_PROCESSO_INDUSTRIAL_PADRAO, rotuloEtapaCorte: familia === "legumes" ? "Descasque" : undefined };
}

type ModeloDraft = {
  id?: number;
  nome: string;
  descricao: string;
  familia: FamiliaProcessoModelo;
  isDefault: boolean;
  kgReferenciaMes: string;
  embalagemMicroverdeUn: string;
  embalagemOutrosUn: string;
  adesivoCustoUn: string;
  regimeMoPadrao: RegimeMoEtapa;
  incluirAdesivo: boolean;
  linha: LinhaProcessoIndustrialInput;
};

function OperadoresEtapaPicker({
  operadores,
  selecionados,
  onChange,
}: {
  operadores: OperadorLinhaProcesso[];
  selecionados: string[];
  onChange: (ids: string[]) => void;
}) {
  const label =
    selecionados.length === 0
      ? "Selecione…"
      : selecionados.length === 1
        ? (operadores.find((o) => o.id === selecionados[0])?.nome ?? selecionados[0])
        : selecionados
            .map((id) => operadores.find((o) => o.id === id)?.nome ?? id)
            .join(" + ");

  function toggle(id: string) {
    const has = selecionados.includes(id);
    if (has) {
      if (selecionados.length <= 1) return;
      onChange(selecionados.filter((x) => x !== id));
    } else {
      onChange([...selecionados, id]);
    }
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 min-w-[9rem] max-w-[12rem] justify-between gap-1 font-normal px-2"
        >
          <span className="truncate text-left">{label}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-2" align="start">
        <p className="text-[11px] text-muted-foreground px-1 pb-2">
          Marque um ou mais — trabalho em paralelo (MO soma).
        </p>
        <div className="space-y-1">
          {operadores.map((op) => (
            <label
              key={op.id}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60 cursor-pointer"
            >
              <Checkbox
                checked={selecionados.includes(op.id)}
                onCheckedChange={() => toggle(op.id)}
              />
              <span className="truncate">{op.nome}</span>
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function EtapaMoSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border p-3 space-y-3">
      <p className="text-sm font-medium">
        {title}
        {hint && <TooltipInfo label={title} text={hint} />}
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </div>
  );
}

function modeloToDraft(m: ProcessoModeloRecord): ModeloDraft {
  return {
    id: m.id,
    nome: m.nome,
    descricao: m.descricao ?? "",
    familia: m.familia,
    isDefault: m.isDefault,
    kgReferenciaMes: m.kgReferenciaMes != null ? String(m.kgReferenciaMes) : "",
    embalagemMicroverdeUn: String(m.embalagemMicroverdeUn),
    embalagemOutrosUn: String(m.embalagemOutrosUn),
    adesivoCustoUn: m.adesivoCustoUn != null ? String(m.adesivoCustoUn) : "",
    regimeMoPadrao: m.regimeMoPadrao,
    incluirAdesivo: m.incluirAdesivo,
    linha: m.linhaProcesso,
  };
}

function draftVazio(nome = "", familia: FamiliaProcessoModelo = "folhosas"): ModeloDraft {
  const simples = familiaUsaRotaColheitaEmbalagem(familia);
  return {
    nome,
    descricao: "",
    familia,
    isDefault: false,
    kgReferenciaMes: "",
    embalagemMicroverdeUn: "0.69",
    embalagemOutrosUn: "0.60",
    adesivoCustoUn: simples ? "0.10" : "",
    regimeMoPadrao: "qualquer",
    incluirAdesivo: true,
    linha: linhaInicial(familia),
  };
}

function draftToPayload(d: ModeloDraft) {
  return {
    id: d.id,
    nome: d.nome.trim(),
    descricao: d.descricao.trim() || null,
    familia: d.familia,
    isDefault: d.isDefault,
    kgReferenciaMes: parseOptDecimal(d.kgReferenciaMes),
    embalagemMicroverdeUn: parseOptDecimal(d.embalagemMicroverdeUn) ?? 0.69,
    embalagemOutrosUn: parseOptDecimal(d.embalagemOutrosUn) ?? 0.6,
    adesivoCustoUn: parseOptDecimal(d.adesivoCustoUn),
    regimeMoPadrao: d.regimeMoPadrao,
    incluirAdesivo: d.incluirAdesivo,
    linhaProcesso: normalizarLinhaProcessoInput(d.linha),
  };
}

/** Snapshot para colar no chat e auditar preenchimento da linha / CMV. */
function montarExportAuditoriaModelo(opts: {
  draft: ModeloDraft;
  mapaHora: CustoHoraPorRegime | null;
  calc: LinhaProcessoIndustrialResult;
  produtos: LinhaMap[];
}) {
  const payload = draftToPayload(opts.draft);
  const comum = modeloComumDeLinhaProcesso(opts.calc);
  return {
    schema: AUDITORIA_SCHEMA,
    version: AUDITORIA_VERSION,
    exportedAt: new Date().toISOString(),
    mapaHora: opts.mapaHora,
    modelo: {
      ...payload,
      lavagemReaisKg: comum.lavagemReaisKg,
      corteMinutosUn: comum.corteMinutosUn,
      embalagemMinutosUn: comum.embalagemMinutosUn,
    },
    calculo: {
      processamentoLinhaMolhadaReaisKg: opts.calc.processamentoLinhaMolhadaReaisKg,
      processamentoReaisKg: opts.calc.processamentoReaisKg,
      processamentoMoReaisKg: opts.calc.processamentoMoReaisKg,
      processamentoMoReaisUn: opts.calc.processamentoMoReaisUn,
      processamentoReaisUn: opts.calc.processamentoReaisUn,
      processamentoMaquinaReaisKg: opts.calc.processamentoMaquinaReaisKg,
      processamentoConsumiveisReaisKg: opts.calc.processamentoConsumiveisReaisKg,
      desfolhagemMinPorUn: opts.calc.desfolhagemMinPorUn,
      selagemMinPorUn: opts.calc.selagemMinPorUn,
      embalagemSelagemMinPorUn: opts.calc.embalagemSelagemMinPorUn,
      resumoCapacidade: opts.calc.resumoCapacidade,
      alertas: opts.calc.alertas,
      etapas: opts.calc.etapas,
    },
    produtos: opts.produtos.map((l) => ({
      produtoComercialId: l.produtoComercialId,
      nome: l.nome,
      semFicha: l.semFicha,
      categoriaCusto: l.categoriaCusto,
      perfilProcesso: l.perfilProcesso,
      perfilSugerido: l.perfilSugerido,
      kgPorUnidade: parseOptDecimal(l.kgPorUnidade),
      modoCompraMp: l.modoCompraMp,
      processoModeloId: l.processoModeloId ? Number(l.processoModeloId) : null,
    })),
  };
}

function MaquinaFields({
  label,
  help,
  maquina,
  onChange,
  showContinuo,
  kgHoraHint,
}: {
  label: string;
  help?: string;
  maquina: CustoMaquinaInput;
  onChange: (m: CustoMaquinaInput) => void;
  showContinuo?: boolean;
  kgHoraHint?: string;
}) {
  return (
    <div className="rounded-lg border p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">
          {label}
          {help && <TooltipInfo label={label} text={help} />}
        </p>
        <Switch checked={maquina.ativo} onCheckedChange={(v) => onChange({ ...maquina, ativo: v })} />
      </div>
      {maquina.ativo ? (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <Label className="text-xs">Potência (kW)</Label>
            <DecimalInput
              value={maquina.potenciaKw}
              onChange={(v) => onChange({ ...maquina, potenciaKw: v })}
            />
          </div>
          {showContinuo ? (
            <div className="space-y-1 sm:col-span-2">
              <Label
                className="text-xs"
                help={kgHoraHint ?? "Usa kg/h efetivo da lavagem"}
              >
                Modo contínuo (vazão kg/h da etapa)
              </Label>
              <Switch
                checked={maquina.modoContinuo}
                onCheckedChange={(v) => onChange({ ...maquina, modoContinuo: v })}
              />
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <Label className="text-xs">Ciclo (min)</Label>
                <DecimalInput
                  value={maquina.minutosCiclo}
                  onChange={(v) => onChange({ ...maquina, minutosCiclo: v })}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Kg por carga</Label>
                <DecimalInput
                  value={maquina.kgPorCiclo}
                  fallback={1}
                  onChange={(v) => onChange({ ...maquina, kgPorCiclo: v })}
                />
              </div>
            </>
          )}
          <div className="space-y-1">
            <Label className="text-xs">Depreciação (R$/kg)</Label>
            <DecimalInput
              value={maquina.depreciacaoReaisKg}
              onChange={(v) => onChange({ ...maquina, depreciacaoReaisKg: v })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Consumíveis (R$/kg)</Label>
            <DecimalInput
              value={maquina.consumiveisReaisKg}
              onChange={(v) => onChange({ ...maquina, consumiveisReaisKg: v })}
            />
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Sem custo de máquina nesta etapa.</p>
      )}
    </div>
  );
}

export function CustosProcessoModeloWizard() {
  const utils = trpc.useUtils();
  const modelosQuery = trpc.custosProducao.produtos.listarProcessoModelos.useQuery();
  const produtosQuery = trpc.custosProducao.produtos.listarProdutosComercial.useQuery();

  const [stepIdx, setStepIdx] = useState(0);
  const [draft, setDraft] = useState<ModeloDraft>(() => draftVazio());
  const [novoModelo, setNovoModelo] = useState(false);
  const [edicoes, setEdicoes] = useState<Record<string, LinhaMap>>({});
  const [filtro, setFiltro] = useState("modelo");
  const [busca, setBusca] = useState("");

  const mapaHora = modelosQuery.data?.mapaHora ?? null;
  const modelos = modelosQuery.data?.modelos ?? [];

  const padrao = modelos.find((m) => m.isDefault) ?? modelos[0];
  useEffect(() => {
    if (padrao && !novoModelo && draft.id == null) setDraft(modeloToDraft(padrao));
  }, [padrao, novoModelo, draft.id]);

  const linhas = useMemo<LinhaMap[]>(() =>
      (produtosQuery.data ?? []).map((p) => edicoes[p.id] ?? ({
        original: p.mapeamento,
        fichaAtiva: p.fichaAtiva,
        etapasDivergentes: p.etapasDivergentes,
        produtoComercialId: p.id,
        nome: p.nome,
        semFicha: p.semFicha,
        categoriaCusto: p.mapeamento.categoriaCusto,
        perfilProcesso: p.mapeamento.perfilProcesso,
        kgPorUnidade: p.mapeamento.kgPorUnidade != null ? String(p.mapeamento.kgPorUnidade) : "",
        modoCompraMp: p.mapeamento.modoCompraMp ?? "kg",
        processoModeloId:
          p.mapeamento.processoModeloId != null ? String(p.mapeamento.processoModeloId) : "",
        perfilSugerido: p.perfilSugerido,
      })), [produtosQuery.data, edicoes]);

  function editar(l: LinhaMap, patch: Partial<LinhaMap>) {
    const atual = { ...l, ...patch };
    setEdicoes((prev) => ({ ...prev, [l.produtoComercialId]: atual }));
  }

  const linhaCalc = useMemo(
    () => calcularLinhaProcessoIndustrial(normalizarLinhaProcessoInput(draft.linha), mapaHora),
    [draft.linha, mapaHora],
  );

  const isMicroverdes = draft.familia === "microverdes";
  const isFlores = draft.familia === "flores";
  const isLegumes = draft.familia === "legumes";
  const lavagemContinua = !draft.linha.lavagemUsaMo && draft.linha.lavagemMaquina.ativo && draft.linha.lavagemMaquina.modoContinuo;
  const vazaoLavagem = linhaCalc.vazaoLavagemKgHora?.toLocaleString("pt-BR") ?? "—";
  const capacidadeLavagem = linhaCalc.capacidadeLavagemKgHora?.toLocaleString("pt-BR") ?? "—";
  const isRotaColheitaEmbalagem = familiaUsaRotaColheitaEmbalagem(draft.familia);
  const integrada = isRotaColheitaEmbalagem && draft.linha.embalagemMinPorUn === 0;
  const embalagem = parseOptDecimal(isMicroverdes ? draft.embalagemMicroverdeUn : draft.embalagemOutrosUn);
  const etiqueta = draft.incluirAdesivo ? parseOptDecimal(draft.adesivoCustoUn) : 0;
  const insumosValidos = embalagem != null && embalagem >= 0 && etiqueta != null && etiqueta >= 0;
  const steps = useMemo(
    () => (isRotaColheitaEmbalagem ? STEPS.filter((s) => s.id !== "maquina") : [...STEPS]),
    [isRotaColheitaEmbalagem],
  );
  const etapasMoVisiveis = etapasLinhaComMoVisiveis(draft.familia);

  const salvarModelo = trpc.custosProducao.produtos.salvarProcessoModelo.useMutation({
    onSuccess: (data) => {
      const n = data.fichasSync?.atualizadas ?? 0;
      toast.success(
        n > 0
          ? `Modelo «${data.modelo.nome}» salvo — ${n} ficha(s) atualizada(s)`
          : `Modelo «${data.modelo.nome}» salvo`,
      );
      setDraft(modeloToDraft(data.modelo));
      setNovoModelo(false);
      void utils.custosProducao.produtos.listarProcessoModelos.invalidate();
      void utils.custosProducao.produtos.listarProdutosComercial.invalidate();
      void utils.custosProducao.produtos.processoConfig.invalidate();
      void utils.custosProducao.produtos.listarFichas.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const excluirModelo = trpc.custosProducao.produtos.excluirProcessoModelo.useMutation({
    onSuccess: () => {
      toast.success("Modelo excluído");
      setDraft(draftVazio());
      setNovoModelo(false);
      void utils.custosProducao.produtos.listarProcessoModelos.invalidate();
      void utils.custosProducao.produtos.listarProdutosComercial.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  const salvarMap = trpc.custosProducao.produtos.salvarMapeamentos.useMutation({
    onSuccess: async (d) => {
      const n = d.fichasSync?.atualizadas ?? 0;
      toast.success(
        n > 0
          ? `Classificação salva (${d.total} produto(s)) — ${n} ficha(s) atualizada(s)`
          : `Classificação salva (${d.total} produto(s))`,
      );
      await utils.custosProducao.produtos.listarProdutosComercial.invalidate();
      setEdicoes({});
      await utils.custosProducao.produtos.listarFichas.invalidate(undefined, { refetchType: "none" });
    },
    onError: (e) => toast.error(e.message),
  });

  const gerar = trpc.custosProducao.produtos.gerarFichasContaAzul.useMutation({
    onSuccess: async (data) => {
      toast.success(`Fichas: ${data.inseridos} nova(s), ${data.atualizados} atualizada(s)`);
      await utils.custosProducao.produtos.listarFichas.invalidate();
      await utils.custosProducao.produtos.listarProdutosComercial.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });

  function patchLinha(patch: Partial<LinhaProcessoIndustrialInput>) {
    setDraft((d) => ({ ...d, linha: { ...d.linha, ...patch } }));
  }

  function atualizarOperador(idx: number, patch: Partial<OperadorLinhaProcesso>) {
    patchLinha({
      operadores: draft.linha.operadores.map((o, i) => (i === idx ? { ...o, ...patch } : o)),
    });
  }

  function adicionarOperador() {
    const nums = draft.linha.operadores
      .map((o) => Number.parseInt(o.id, 10))
      .filter((n) => Number.isFinite(n));
    const next = String(Math.max(0, ...nums, draft.linha.operadores.length) + 1);
    patchLinha({
      operadores: [
        ...draft.linha.operadores,
        { id: next, nome: `Operador ${next}`, regimeMo: "qualquer" },
      ],
    });
  }

  function remapOperadorIds(ids: string[], removedId: string, fallback: string): string[] {
    const next = ids.filter((id) => id !== removedId);
    return next.length ? next : [fallback];
  }

  function removerOperador(id: string) {
    if (draft.linha.operadores.length <= 1) return;
    const fallback = draft.linha.operadores.find((o) => o.id !== id)?.id ?? "1";
    patchLinha({
      operadores: draft.linha.operadores.filter((o) => o.id !== id),
      colheitaOperadorIds: remapOperadorIds(draft.linha.colheitaOperadorIds, id, fallback),
      desfolhagemOperadorIds: remapOperadorIds(draft.linha.desfolhagemOperadorIds, id, fallback),
      preLavagemOperadorIds: remapOperadorIds(draft.linha.preLavagemOperadorIds, id, fallback),
      lavagemOperadorIds: remapOperadorIds(draft.linha.lavagemOperadorIds, id, fallback),
      enxagueOperadorIds: remapOperadorIds(draft.linha.enxagueOperadorIds, id, fallback),
      secagemOperadorIds: remapOperadorIds(draft.linha.secagemOperadorIds, id, fallback),
      embalagemOperadorIds: remapOperadorIds(draft.linha.embalagemOperadorIds, id, fallback),
      selagemOperadorIds: remapOperadorIds(draft.linha.selagemOperadorIds, id, fallback),
    });
  }

  function aplicarDepreciacaoLavagem(valor: number, meses: number) {
    const kg = parseOptDecimal(draft.kgReferenciaMes);
    if (kg == null) {
      toast.error("Informe kg/mês de referência no passo Base");
      return;
    }
    const dep = depreciacaoReaisKgDeEquipamento(valor, meses, kg);
    patchLinha({
      lavagemMaquina: { ...draft.linha.lavagemMaquina, depreciacaoReaisKg: dep },
    });
    toast.success(`Depreciação lavagem: ${fmtMoney(dep)}/kg`);
  }

  const step = steps[stepIdx] ?? steps[0]!;
  const progress = ((stepIdx + 1) / steps.length) * 100;

  const vinculada = (l: LinhaMap) =>
    draft.id != null && (l.original.processoModeloId ?? padrao?.id) === draft.id;
  const pesoIncorreto = (l: LinhaMap) => !!l.kgPorUnidade.trim() && !(Number(parseOptDecimal(l.kgPorUnidade)) > 0);
  const alteradas = linhas.filter((l) => pesoIncorreto(l) || !mesmoVinculoDeCusto(l.original, vinculoDaLinha(l)));
  const pesoInvalido = alteradas.some(pesoIncorreto);
  const linhasVisiveis = linhas.filter((l) => {
    if (filtro === "modelo" && !vinculada(l)) return false;
    if (filtro === "sem" && !l.semFicha) return false;
    if (filtro === "diferentes" && (!vinculada(l) || !l.etapasDivergentes)) return false;
    if (filtro === "editadas" && !alteradas.includes(l)) return false;
    return l.nome.toLocaleLowerCase("pt-BR").includes(busca.trim().toLocaleLowerCase("pt-BR"));
  });
  const semFichaVisiveis = linhasVisiveis.filter((l) => l.semFicha);
  const ocultas = alteradas.filter((l) => !linhasVisiveis.includes(l)).length;

  function snapshotAuditoria() {
    return montarExportAuditoriaModelo({
      draft,
      mapaHora,
      calc: linhaCalc,
      produtos: linhas.filter(vinculada),
    });
  }

  function exportarJsonAuditoria() {
    const data = snapshotAuditoria();
    const stamp = new Date().toISOString().slice(0, 10);
    downloadJson(`auditoria-processo-${slugArquivo(draft.nome)}-${stamp}.json`, data);
    toast.success("JSON exportado — envie o arquivo no chat para análise");
  }

  async function copiarJsonAuditoria() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(snapshotAuditoria(), null, 2));
      toast.success("JSON copiado — cole no chat para análise");
    } catch {
      toast.error("Não foi possível copiar. Use Exportar JSON.");
    }
  }

  if (modelosQuery.isLoading) return <p className="text-sm">Carregando processos…</p>;
  if (modelosQuery.isError) return (
    <p role="alert">Não foi possível carregar os processos. <Button variant="link" onClick={() => void modelosQuery.refetch()}>Tentar novamente</Button></p>
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Factory className="h-4 w-4" />
                Passo {stepIdx + 1} de {steps.length}: {step.title}
                <TooltipInfo label="Etapa do processo">
                  {step.desc}
                </TooltipInfo>
              </CardTitle>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{draft.nome || "Sem nome"}</Badge>
              <Button type="button" variant="outline" size="sm" onClick={() => void copiarJsonAuditoria()}>
                <Copy className="h-3.5 w-3.5 mr-1" />
                Copiar JSON
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={exportarJsonAuditoria}>
                <Download className="h-3.5 w-3.5 mr-1" />
                Exportar JSON
              </Button>
            </div>
          </div>
          <Progress value={progress} className="h-1.5 mt-3" />
          <div className="flex flex-wrap gap-1 mt-2">
            {steps.map((s, i) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStepIdx(i)}
                aria-current={i === stepIdx ? "step" : undefined}
                className={`text-xs px-2.5 py-1.5 rounded-md border hover:border-primary ${
                  i === stepIdx ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {i + 1}. {s.title}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {step.id === "modelo" ? (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {modelos.map((m) => (
                  <Button
                    key={m.id}
                    variant={draft.id === m.id ? "default" : "outline"}
                    size="sm"
                    onClick={() => { setNovoModelo(false); setDraft(modeloToDraft(m)); setFiltro("modelo"); setBusca(""); }}
                  >
                    {m.nome.replace(/\s*\(padrão\)$/i, "")}
                    {m.isDefault ? " · padrão" : ""}
                  </Button>
                ))}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => { setNovoModelo(true); setDraft(draftVazio()); }}
                >
                  <Plus className="h-3 w-3 mr-1" /> Novo processo
                </Button>
              </div>
              {draft.id && produtosQuery.data ? (
                <Button variant="link" className="h-auto p-0 text-sm" onClick={() => {
                  setFiltro("modelo");
                  setBusca("");
                  setStepIdx(steps.findIndex((s) => s.id === "produtos"));
                }}>
                  Ver produtos deste processo ({linhas.filter(vinculada).length})
                </Button>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Nome do modelo</Label>
                  <Input value={draft.nome} onChange={(e) => setDraft({ ...draft, nome: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>Família</Label>
                  <Select
                    value={draft.familia}
                    disabled={draft.id != null}
                    onValueChange={(v) => {
                      const familia = v as FamiliaProcessoModelo;
                      if (familia === draft.familia) return;
                      setDraft((d) => ({
                        ...draftVazio(d.nome, familia),
                        id: d.id, descricao: d.descricao, isDefault: d.isDefault,
                        kgReferenciaMes: d.kgReferenciaMes,
                      }));
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FAMILIAS_PROCESSO_MODELO.map((f) => (
                        <SelectItem key={f} value={f}>
                          {LABEL_FAMILIA_PROCESSO_MODELO[f]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>Descrição (opcional)</Label>
                  <Input
                    value={draft.descricao}
                    onChange={(e) => setDraft({ ...draft, descricao: e.target.value })}
                    placeholder="Ex.: linha folhosas 300 kg/h, lavagem automática"
                  />
                </div>
                <div className="flex items-center gap-2 sm:col-span-2">
                  <Switch
                    checked={draft.isDefault}
                    disabled={draft.id != null && draft.id === padrao?.id && padrao.isDefault}
                    onCheckedChange={(v) => setDraft({ ...draft, isDefault: v })}
                  />
                  <Label className="font-normal">Usar como padrão para produtos sem modelo fixo</Label>
                </div>
              </div>
              {isMicroverdes ? (
                <Alert className="border-emerald-200 bg-emerald-50/50">
                  <AlertTitle className="line-clamp-none text-sm">
                    Rota microverdes
                    <TooltipInfo label="Rota microverdes">
                      Só <strong>colheita + embalagem</strong> (sem lavagem, selagem nem máquinas). Custo de{" "}
                      <strong>cultivo</strong> (sementes, substrato, energia) cadastre em{" "}
                      <strong>Custos → Por cultura</strong> ou em ficha <strong>Produção própria</strong>.
                    </TooltipInfo>
                  </AlertTitle>
                </Alert>
              ) : null}
              {isFlores ? (
                <Alert className="border-pink-200 bg-pink-50/50 dark:border-pink-900 dark:bg-pink-950/20">
                  <AlertTitle className="line-clamp-none text-sm">
                    Rota flores comestíveis
                    <TooltipInfo label="Rota flores comestíveis">
                      Só <strong>seleção + embalagem</strong> — MO, insumo de embalagem, desperdício na seleção e frete
                      (logística %). Sem lavagem, secagem nem desfolhagem. Classifique SKUs como{" "}
                      <strong>Flores comestíveis</strong> no mapeamento abaixo.
                    </TooltipInfo>
                  </AlertTitle>
                </Alert>
              ) : null}
            </div>
          ) : null}

          {step.id === "base" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border p-3 space-y-2 sm:col-span-2">
                <p className="text-sm font-medium">
                  R$/h das equipes (processamento)
                  <TooltipInfo label="R$/h das equipes (processamento)" text="Cadastre em Equipes MO. Sem equipe, usa R$/h manual abaixo." />
                </p>
                <div className="grid grid-cols-3 gap-2 text-sm">
                  <div>
                    <p className="text-xs text-muted-foreground">CLT</p>
                    <p className="font-semibold tabular-nums">
                      {mapaHora?.clt != null ? fmtMoney(mapaHora.clt) : "—"}/h
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">PJ</p>
                    <p className="font-semibold tabular-nums">
                      {mapaHora?.pj != null ? fmtMoney(mapaHora.pj) : "—"}/h
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Misto</p>
                    <p className="font-semibold tabular-nums">
                      {mapaHora?.misto != null ? fmtMoney(mapaHora.misto) : "—"}/h
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 sm:col-span-2">
                <Switch
                  checked={draft.linha.usarEquipesMo}
                  onCheckedChange={(v) => patchLinha({ usarEquipesMo: v })}
                />
                <Label className="font-normal">Usar R$/h das equipes MO (recomendado)</Label>
              </div>
              <div className="space-y-1">
                <Label>R$/h manual (fallback)</Label>
                <DecimalInput
                  value={draft.linha.custoHoraMo}
                  fractionDigits={2}
                  onChange={(v) => patchLinha({ custoHoraMo: v })}
                />
              </div>
              {!isRotaColheitaEmbalagem ? (
                <>
                  <div className="space-y-1">
                    <Label>Tarifa energia (R$/kWh)</Label>
                    <DecimalInput
                      value={draft.linha.tarifaKwh}
                      fallback={0.75}
                      fractionDigits={4}
                      onChange={(v) => patchLinha({ tarifaKwh: v })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Kg processados / mês (referência depreciação)</Label>
                    <Input
                      inputMode="decimal"
                      value={draft.kgReferenciaMes}
                      onChange={(e) => setDraft({ ...draft, kgReferenciaMes: e.target.value })}
                      placeholder="Ex.: 30000"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label
                      help={
                        <>
                          Pacote 100 g → <strong>0,10</strong> · 240 g → <strong>0,24</strong>. Só para unificar o
                          total no Resultado; o kg real de cada SKU fica no passo Produtos / ficha.
                        </>
                      }
                    >
                      Kg por unidade vendida (ref. do resumo)
                    </Label>
                    <DecimalInput
                      value={draft.linha.kgPorUnidadeRef}
                      fallback={0}
                      fractionDigits={4}
                      onChange={(v) => patchLinha({ kgPorUnidadeRef: v })}
                    />
                  </div>
                  {!isLegumes && <div className="space-y-1">
                    <Label>Pés/un vendida (ref. desfolhagem)</Label>
                    <DecimalInput
                      value={draft.linha.pesPorUnidadeRef}
                      fallback={1}
                      onChange={(v) => patchLinha({ pesPorUnidadeRef: v })}
                    />
                  </div>}
                </>
              ) : (
                <>
                  {isFlores ? (
                    <>
                      <div className="space-y-1">
                        <Label
                          help={
                            <>
                              Ex.: com <strong>1 kg</strong> você monta <strong>17 potes</strong> — informe{" "}
                              <strong>17</strong>. O rendimento exato de cada SKU fica na ficha do produto.
                              <br />
                              Flores: compra em kg, vende em pote — só MO de seleção e embalagem nos passos seguintes.
                            </>
                          }
                        >
                          Rendimento (potes por kg) — referência do modelo
                        </Label>
                        <DecimalInput
                          value={
                            draft.linha.kgPorUnidadeRef > 0
                              ? rendimentoUnidadesPorKg(draft.linha.kgPorUnidadeRef) ?? 17
                              : 17
                          }
                          fallback={17}
                          fractionDigits={1}
                          onChange={(v) => {
                            const kg = v > 0 ? kgLiquidoPorUnidadeDeRendimentoKg(v) : null;
                            patchLinha({ kgPorUnidadeRef: kg ?? 0 });
                          }}
                        />
                      </div>
                      {draft.linha.kgPorUnidadeRef > 0 ? (
                        <p className="text-[11px] text-muted-foreground sm:col-span-2">
                          ≈{" "}
                          {new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 }).format(
                            draft.linha.kgPorUnidadeRef,
                          )}{" "}
                          kg/pote — usado só para estimar R$/kg de MO no resumo (custo principal é por pote).
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <div className="space-y-1">
                        <Label
                          help={
                            <>
                              Pote 30g → <strong>0,03</strong> · clamshell 100g → <strong>0,10</strong>
                              <br />
                              Microverdes não usam máquinas nem desfolhagem — só MO de colheita e embalagem nos passos
                              seguintes.
                            </>
                          }
                        >
                          Kg por unidade vendida (ref. R$/kg)
                        </Label>
                        <DecimalInput
                          value={draft.linha.kgPorUnidadeRef}
                          fallback={0.03}
                          fractionDigits={4}
                          onChange={(v) => patchLinha({ kgPorUnidadeRef: v })}
                        />
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          ) : null}

          {step.id === "mo" ? (
            <div className="space-y-4">
              <div className="rounded-lg border p-3 space-y-3 bg-muted/30">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">
                      Operadores do modelo
                      <TooltipInfo label="Operadores do modelo">
                        Cadastre os operadores e, na tabela abaixo, marque quem faz cada etapa. Pode escolher mais de um na mesma etapa (paralelo — o custo MO soma).
                      </TooltipInfo>
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={adicionarOperador}>
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    Operador
                  </Button>
                </div>
                <div className="space-y-2">
                  {draft.linha.operadores.map((op, idx) => (
                    <div
                      key={op.id}
                      className="grid gap-2 sm:grid-cols-[1fr_140px_auto] items-end rounded-md border bg-background p-2"
                    >
                      <div className="space-y-1">
                        <Label className="text-xs">Nome</Label>
                        <Input
                          value={op.nome}
                          onChange={(e) => atualizarOperador(idx, { nome: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Regime MO</Label>
                        <Select
                          value={op.regimeMo}
                          onValueChange={(v) =>
                            atualizarOperador(idx, { regimeMo: v as RegimeMoEtapa })
                          }
                        >
                          <SelectTrigger className="h-9">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {REGIMES_MO_ETAPA.map((r) => (
                              <SelectItem key={r} value={r}>
                                {LABEL_REGIME_MO_ETAPA[r]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      {draft.linha.operadores.length > 1 ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="shrink-0"
                          onClick={() => removerOperador(op.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      ) : (
                        <span className="w-9" />
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {isRotaColheitaEmbalagem ? (
                <>
                  <EtapaMoSection
                    title={`${isFlores ? "Seleção" : "Colheita"}${integrada ? " e embalagem" : ""}`}
                    hint={
                      isFlores
                        ? "Triagem e montagem do mix — minutos por unidade vendida (pote, maço ou pacote)."
                        : "Corte da bandeja e pesagem — minutos por unidade vendida (tray/clamshell)."
                    }
                  >
                    <div className="space-y-1">
                      <Label className="text-xs">{integrada ? "Tempo total (min/un)" : "Tempo inicial (min/un)"}</Label>
                      <DecimalInput
                        value={draft.linha.colheitaMinPorUn}
                        fallback={isFlores ? 5 : 4}
                        onChange={(v) =>
                          patchLinha({
                            colheitaMinPorUn: v,
                            ...(isFlores ? { rotuloEtapaColheita: "Seleção" } : {}),
                          })
                        }
                      />
                    </div>
                  </EtapaMoSection>
                  {!integrada && <EtapaMoSection
                    title="Embalagem separada"
                    hint={
                      isFlores
                        ? "Montagem do pote ou pacote — minutos por unidade vendida."
                        : "Montagem do tray/clamshell — minutos por unidade vendida."
                    }
                  >
                    <div className="space-y-1">
                      <Label className="text-xs">Embalagem (min/un)</Label>
                      <DecimalInput
                        value={draft.linha.embalagemMinPorUn}
                        fallback={0}
                        onChange={(v) => patchLinha({ embalagemMinPorUn: v })}
                      />
                    </div>
                  </EtapaMoSection>}
                </>
              ) : (
                <>
              <EtapaMoSection
                title={draft.familia === "legumes" ? "Descasque" : "Desfolhagem"}
                hint={
                  draft.familia === "legumes"
                    ? "Só descasque por unidade vendida. No alho descascado a ficha usa 5 min por kg. Corte e fatiamento devem ser medidos à parte."
                    : "Antes da linha kg — custo por unidade vendida."
                }
              >
                <div className="space-y-1">
                  <Label className="text-xs">{draft.familia === "legumes" ? "Tempo (s/un)" : "Tempo (s/pé)"}</Label>
                  <DecimalInput
                    value={draft.linha.desfolhagemSegPorPe}
                    onChange={(v) => patchLinha({ desfolhagemSegPorPe: v })}
                  />
                </div>
              </EtapaMoSection>

              <EtapaMoSection
                title="Pré-lavagem"
                hint="Vazão por pessoa × operadores × eficiência. A capacidade das máquinas é independente."
              >
                <div className="space-y-1">
                  <Label className="text-xs">Vazão por pessoa (kg/h)</Label>
                  <DecimalInput
                    value={draft.linha.preLavagemKgHora}
                    fallback={300}
                    onChange={(v) => patchLinha({ preLavagemKgHora: v })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Eficiência (%)</Label>
                  <DecimalInput
                    value={draft.linha.preLavagemEficienciaPct}
                    fallback={70}
                    onChange={(v) => patchLinha({ preLavagemEficienciaPct: v })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Consumíveis (R$/kg)</Label>
                  <DecimalInput
                    value={draft.linha.preLavagemConsumiveisReaisKg}
                    fractionDigits={4}
                    onChange={(v) => patchLinha({ preLavagemConsumiveisReaisKg: v })}
                    placeholder="Sanitizante, detergente…"
                  />
                </div>
              </EtapaMoSection>

              <EtapaMoSection
                title="Lavagem"
                hint="Automática = MO zero (máquina no passo Máquinas). Consumíveis da lavadora também lá."
              >
                <div className="space-y-1">
                  <Label className="text-xs">Capacidade nominal (kg/h)</Label>
                  <DecimalInput
                    value={draft.linha.lavagemKgHora}
                    fallback={300}
                    onChange={(v) => patchLinha({ lavagemKgHora: v })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Eficiência (%)</Label>
                  <DecimalInput
                    value={draft.linha.lavagemEficienciaPct}
                    fallback={70}
                    onChange={(v) => patchLinha({ lavagemEficienciaPct: v })}
                  />
                </div>
                <div className="space-y-1 flex items-end gap-2 pb-1 sm:col-span-2">
                  <Switch
                    checked={draft.linha.lavagemUsaMo}
                    onCheckedChange={(v) =>
                      patchLinha({
                        lavagemUsaMo: v,
                        lavagemMaquina: { ...draft.linha.lavagemMaquina, ativo: !v },
                      })
                    }
                  />
                  <Label className="text-xs">Com operador na máquina</Label>
                </div>
                {lavagemContinua && (
                  <div className="space-y-2 sm:col-span-2 lg:col-span-3">
                    <div className="flex items-center gap-2">
                      <Switch id="lavagem-acompanha-pre" checked={!!draft.linha.lavagemAcompanhaPreLavagem}
                        onCheckedChange={(v) => patchLinha({ lavagemAcompanhaPreLavagem: v })} />
                      <Label htmlFor="lavagem-acompanha-pre">Lavadora ligada no ritmo da pré-lavagem</Label>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Capacidade após eficiência: {capacidadeLavagem} kg/h. Vazão usada no custo de energia: {vazaoLavagem} kg/h.
                    </p>
                  </div>
                )}
              </EtapaMoSection>

              <EtapaMoSection
                title="Enxague"
                hint="Tempo do operador por lote: segundos ÷ kg do lote de referência."
              >
                <div className="space-y-1">
                  <Label className="text-xs">Tempo operador (s / kg ref.)</Label>
                  <div className="flex gap-1">
                    <DecimalInput
                      className="w-20"
                      value={draft.linha.enxagueSeg}
                      onChange={(v) => patchLinha({ enxagueSeg: v })}
                    />
                    <span className="self-center text-xs text-muted-foreground shrink-0">s /</span>
                    <DecimalInput
                      className="flex-1"
                      value={draft.linha.enxagueKg}
                      fallback={1}
                      onChange={(v) => patchLinha({ enxagueKg: v })}
                    />
                    <span className="self-center text-xs text-muted-foreground shrink-0">kg</span>
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Consumíveis (R$/kg)</Label>
                  <DecimalInput
                    value={draft.linha.enxagueConsumiveisReaisKg}
                    fractionDigits={4}
                    onChange={(v) => patchLinha({ enxagueConsumiveisReaisKg: v })}
                    placeholder="Ácido, cloro…"
                  />
                </div>
              </EtapaMoSection>

              <EtapaMoSection
                title="Secagem (abastecimento centrífuga)"
                hint="Só o tempo do operador alimentando a centrífuga — ciclo da máquina no passo Máquinas."
              >
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs">Tempo operador (s / kg ref.)</Label>
                  <div className="flex gap-1 max-w-xs">
                    <DecimalInput
                      className="w-20"
                      value={draft.linha.secagemSegOperador}
                      fallback={30}
                      onChange={(v) => patchLinha({ secagemSegOperador: v })}
                    />
                    <span className="self-center text-xs text-muted-foreground shrink-0">s /</span>
                    <DecimalInput
                      className="flex-1"
                      value={draft.linha.secagemKg}
                      fallback={1}
                      onChange={(v) => patchLinha({ secagemKg: v })}
                    />
                    <span className="self-center text-xs text-muted-foreground shrink-0">kg</span>
                  </div>
                </div>
              </EtapaMoSection>

              <EtapaMoSection title="Embalagem e selagem" hint="Pós-lavagem — minutos por unidade vendida.">
                <div className="space-y-1">
                  <Label className="text-xs">Embalagem (min/un)</Label>
                  <DecimalInput
                    value={draft.linha.embalagemMinPorUn}
                    onChange={(v) => patchLinha({ embalagemMinPorUn: v })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Selagem (min / N un)</Label>
                  <div className="flex gap-1">
                    <DecimalInput
                      className="w-20"
                      value={draft.linha.selagemMinPorCiclo}
                      onChange={(v) => patchLinha({ selagemMinPorCiclo: v })}
                    />
                    <span className="self-center text-xs text-muted-foreground shrink-0">min /</span>
                    <DecimalInput
                      className="flex-1"
                      value={draft.linha.selagemUnPorCiclo}
                      fallback={1}
                      onChange={(v) => patchLinha({ selagemUnPorCiclo: v })}
                    />
                    <span className="self-center text-xs text-muted-foreground shrink-0">un</span>
                  </div>
                </div>
              </EtapaMoSection>
                </>
              )}
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Etapa</TableHead>
                      <TableHead>Operador</TableHead>
                      <TableHead>R$/h usado</TableHead>
                      <TableHead>MO</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {linhaCalc.etapas
                      .filter((e) => e.temMo)
                      .filter((e) => !etapasMoVisiveis || etapasMoVisiveis.has(e.nome))
                      .map((e) => {
                        const co = LINHA_ETAPA_CAMPO_OPERADOR[e.nome];
                        return (
                          <TableRow key={e.nome}>
                            <TableCell className="text-sm">{e.nome}</TableCell>
                            <TableCell>
                              {co ? (
                                <OperadoresEtapaPicker
                                  operadores={draft.linha.operadores}
                                  selecionados={draft.linha[co]}
                                  onChange={(ids) => patchLinha({ [co]: ids } as never)}
                                />
                              ) : (
                                "—"
                              )}
                            </TableCell>
                            <TableCell className="text-xs tabular-nums">
                              {e.custoHoraUsado != null ? fmtMoney(e.custoHoraUsado) : "—"}
                            </TableCell>
                            <TableCell className="text-xs tabular-nums">
                              {e.moReaisPorUn != null
                                ? `${fmtMoney(e.moReaisPorUn)}/un`
                                : e.moReaisPorKg != null
                                  ? `${fmtMoney(e.moReaisPorKg)}/kg`
                                  : "—"}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                  </TableBody>
                </Table>
              </div>
            </div>
          ) : null}

          {step.id === "maquina" ? (
            <div className="space-y-4">
              <MaquinaFields
                label="Pré-lavagem (bomba/tanque — energia contínua)"
                maquina={draft.linha.preLavagemMaquina}
                showContinuo
                kgHoraHint={`${(draft.linha.preLavagemKgHora * draft.linha.preLavagemOperadorIds.length * draft.linha.preLavagemEficienciaPct / 100).toLocaleString("pt-BR")} kg/h efetivos na pré-lavagem`}
                onChange={(m) =>
                  patchLinha({
                    preLavagemMaquina: { ...m, modoContinuo: true },
                  })
                }
              />
              <MaquinaFields
                label="Lavagem industrial (automática ou complemento)"
                maquina={draft.linha.lavagemMaquina}
                showContinuo
                kgHoraHint={`${vazaoLavagem} kg/h para energia · capacidade de ${capacidadeLavagem} kg/h após eficiência`}
                onChange={(m) => patchLinha({ lavagemMaquina: m })}
              />
              <div className="flex flex-wrap gap-2 items-end">
                <div className="space-y-1">
                  <Label className="text-xs">Valor equip. lavagem (R$)</Label>
                  <Input id="val-lav" inputMode="decimal" placeholder="80000" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Vida útil (meses)</Label>
                  <Input id="mes-lav" inputMode="decimal" placeholder="120" />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const v = parseOptDecimal((document.getElementById("val-lav") as HTMLInputElement)?.value ?? "");
                    const m = parseOptDecimal((document.getElementById("mes-lav") as HTMLInputElement)?.value ?? "");
                    if (v != null && m != null) aplicarDepreciacaoLavagem(v, m);
                  }}
                >
                  Calcular deprec. R$/kg
                </Button>
              </div>
              <MaquinaFields
                label="Centrífuga (ciclo de secagem — energia + fixos)"
                maquina={draft.linha.secagemMaquina}
                onChange={(m) => patchLinha({ secagemMaquina: m })}
              />
              <MaquinaFields
                label="Seladora (energia por unidade)"
                help="Ative e informe a potência em kW. O tempo vem de min/ciclo ÷ un/ciclo no passo MO. Depreciação e consumíveis entram em R$/un."
                maquina={draft.linha.selagemMaquina}
                onChange={(m) =>
                  patchLinha({
                    selagemMaquina: { ...m, modoContinuo: false },
                  })
                }
              />
            </div>
          ) : null}

          {step.id === "insumos" ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label help={isMicroverdes ? "Tray/clamshell — principal insumo de processo nesta rota." : undefined}>
                  {isMicroverdes ? "Pote de microverdes" : isFlores ? "Embalagem de flores" : "Embalagem"} (R$/un)
                </Label>
                <Input
                  inputMode="decimal"
                  value={isMicroverdes ? draft.embalagemMicroverdeUn : draft.embalagemOutrosUn}
                  onChange={(e) => setDraft({ ...draft, [isMicroverdes ? "embalagemMicroverdeUn" : "embalagemOutrosUn"]: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="custo-etiqueta">Etiqueta (R$/un)</Label>
                <Input id="custo-etiqueta" inputMode="decimal" disabled={!draft.incluirAdesivo}
                  value={draft.adesivoCustoUn}
                  onChange={(e) => setDraft({ ...draft, adesivoCustoUn: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Regime MO padrão (fichas)</Label>
                <Select
                  value={draft.regimeMoPadrao}
                  onValueChange={(v) => setDraft({ ...draft, regimeMoPadrao: v as RegimeMoEtapa })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REGIMES_MO_ETAPA.map((r) => (
                      <SelectItem key={r} value={r}>
                        {LABEL_REGIME_MO_ETAPA[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="incluir-etiqueta"
                    checked={draft.incluirAdesivo}
                    onCheckedChange={(v) => setDraft({ ...draft, incluirAdesivo: v })}
                  />
                  <Label htmlFor="incluir-etiqueta" className="font-normal text-sm">Incluir etiqueta</Label>
                </div>
              {!insumosValidos && <p role="alert" className="col-span-full text-sm text-destructive">Informe os custos dos materiais habilitados. Use zero se não houver custo.</p>}
            </div>
          ) : null}

          {step.id === "resultado" ? (
            <div className="space-y-4">
              {(() => {
                const kg = draft.linha.kgPorUnidadeRef;
                const resumo = resumoCustoProcesso(linhaCalc, kg, embalagem ?? 0, etiqueta ?? 0);
                if (!insumosValidos) {
                  return <p className="text-sm text-destructive">Confira os valores de embalagem e etiqueta em Insumos.</p>;
                }
                if (!resumo) {
                  return (
                    <Alert>
                      <AlertTitle>Falta o peso de referência para calcular o total</AlertTitle>
                      <AlertDescription>
                        Lavagem: {fmtMoney(linhaCalc.processamentoLinhaMolhadaReaisKg)}/kg.
                        Demais etapas e materiais: {fmtMoney(linhaCalc.processamentoReaisUn + (embalagem ?? 0) + (etiqueta ?? 0))}/un.
                        Informe kg por unidade em Base para somar os valores.
                      </AlertDescription>
                    </Alert>
                  );
                }
                const itens = [
                  ["Mão de obra", resumo.maoDeObra],
                  ["Máquinas", resumo.maquinas],
                  ["Consumíveis", resumo.consumiveis],
                  ["Embalagem", resumo.embalagem],
                  ["Etiqueta", resumo.etiqueta],
                ] as const;
                return (
                  <section className="space-y-4 rounded-lg border bg-muted/20 p-4">
                    <div>
                      <p className="text-sm font-medium">
                        Processo completo por unidade{kg > 0 ? " · " + (kg * 1000).toLocaleString("pt-BR") + " g" : ""}
                        <TooltipInfo label="Processo completo por unidade">
                          Referência do modelo, sem matéria-prima, logística ou deduções de venda. A ficha considera o peso, o perfil e os ajustes de cada produto.
                        </TooltipInfo>
                      </p>
                      <p className="text-2xl font-semibold tabular-nums text-emerald-800 dark:text-emerald-300">{fmtMoney(resumo.total)}</p>
                      {linhaCalc.processamentoLinhaMolhadaReaisKg > 0 && (
                        <p className="text-xs text-muted-foreground">Inclui lavagem a {fmtMoney(linhaCalc.processamentoLinhaMolhadaReaisKg)}/kg.</p>
                      )}
                    </div>
                    <dl className="flex flex-wrap gap-x-8 gap-y-3 border-t pt-3">
                      {itens.map(([nome, valor]) => (
                        (!isRotaColheitaEmbalagem || valor > 0) &&
                        <div key={nome}>
                          <dt className="text-xs text-muted-foreground">{nome}</dt>
                          <dd className="text-sm font-semibold tabular-nums">{fmtMoney(valor)}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                );
              })()}
              {linhaCalc.resumoCapacidade.kgHoraMaxMo != null ? (
                <div className="rounded-lg border p-3 bg-muted/20 space-y-2">
                  <p className="text-sm font-medium">Capacidade da linha (MO em série)</p>
                  <div className="grid gap-3 sm:grid-cols-3 text-xs">
                    <div>
                      <p className="text-muted-foreground">Tempo MO total na sequência</p>
                      <p className="font-semibold tabular-nums">
                        {linhaCalc.resumoCapacidade.minMoPorKgLinha} min/kg
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Operador mais carregado</p>
                      <p className="font-semibold">{linhaCalc.resumoCapacidade.operadorGargalo ?? "—"}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Capacidade máx. da equipe</p>
                      <p className="font-semibold tabular-nums">
                        ~{linhaCalc.resumoCapacidade.kgHoraMaxMo} kg/h
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}
              {!isRotaColheitaEmbalagem && <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Etapa</TableHead>
                      <TableHead>MO</TableHead>
                      <TableHead>Máquina</TableHead>
                      <TableHead>Consum.</TableHead>
                      <TableHead>Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {linhaCalc.etapas
                      .filter((e) => !etapasMoVisiveis || etapasMoVisiveis.has(e.nome))
                      .map((e) => (
                      <TableRow key={e.nome}>
                        <TableCell className="text-sm">
                          {e.nome}
                          {e.nota ? (
                            <p className="text-[10px] text-muted-foreground">{e.nota}</p>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {e.moReaisPorUn != null
                            ? `${fmtMoney(e.moReaisPorUn)}/un`
                            : e.moReaisPorKg != null
                              ? `${fmtMoney(e.moReaisPorKg)}/kg`
                              : "—"}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {e.maquinaReaisPorUn != null
                            ? `${fmtMoney(e.maquinaReaisPorUn)}/un`
                            : e.maquinaReaisPorKg != null
                              ? `${fmtMoney(e.maquinaReaisPorKg)}/kg`
                              : "—"}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {e.consumiveisReaisPorKg != null && e.consumiveisReaisPorKg > 0
                            ? `${fmtMoney(e.consumiveisReaisPorKg)}/kg`
                            : "—"}
                        </TableCell>
                        <TableCell className="text-xs tabular-nums font-medium">
                          {e.reaisPorUn != null
                            ? `${fmtMoney(e.reaisPorUn)}/un`
                            : e.reaisPorKg != null
                              ? `${fmtMoney(e.reaisPorKg)}/kg`
                              : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>}
              <div className="grid gap-2 sm:grid-cols-3 text-sm">
                {isRotaColheitaEmbalagem ? (
                  <>
                    <div>
                      <p className="text-muted-foreground text-xs">
                        {isFlores ? "Seleção" : "Colheita"}{integrada ? " e embalagem" : ""} (min/un)
                      </p>
                      <p className="font-semibold">{draft.linha.colheitaMinPorUn}</p>
                    </div>
                    {!integrada && <div>
                      <p className="text-muted-foreground text-xs">Embalagem min/un</p>
                      <p className="font-semibold">{draft.linha.embalagemMinPorUn}</p>
                    </div>}
                  </>
                ) : (
                  <>
                    <div>
                      <p className="text-muted-foreground text-xs">
                        {draft.familia === "legumes" ? "Descasque" : "Desfolhagem"} min/un
                      </p>
                      <p className="font-semibold">{linhaCalc.desfolhagemMinPorUn}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground text-xs">Embalagem+selagem min/un</p>
                      <p className="font-semibold">{linhaCalc.embalagemSelagemMinPorUn}</p>
                    </div>
                  </>
                )}
              </div>
              {linhaCalc.alertas.length > 0 ? (
                <ul className="text-xs text-amber-700 list-disc pl-4">
                  {linhaCalc.alertas.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {step.id === "produtos" ? (
            <fieldset disabled={salvarMap.isPending || gerar.isPending} className="min-w-0 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <Select value={filtro} onValueChange={setFiltro}>
                  <SelectTrigger className="w-full sm:w-64" aria-label="Filtrar vínculos"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="modelo">Deste processo ({linhas.filter(vinculada).length})</SelectItem>
                    <SelectItem value="diferentes">Etapas diferentes neste processo</SelectItem>
                    <SelectItem value="todos">Todos os produtos ({linhas.length})</SelectItem>
                    <SelectItem value="sem">Sem ficha no catálogo</SelectItem>
                    <SelectItem value="editadas">Alterações pendentes ({alteradas.length})</SelectItem>
                  </SelectContent>
                </Select>
                <Input value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar produto"
                  placeholder="Buscar produto" className="sm:max-w-xs" />
              </div>
              {produtosQuery.isLoading ? <p>Carregando produtos…</p> : produtosQuery.isError ? (
                <p role="alert">Não foi possível carregar os produtos. <Button variant="link" onClick={() => void produtosQuery.refetch()}>Tentar novamente</Button></p>
              ) : !linhasVisiveis.length ? (
                <p className="text-sm text-muted-foreground">Nenhum produto neste filtro.</p>
              ) : (
                <div className="overflow-auto rounded-lg border max-h-[420px]">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>
                          Produto e ficha
                          <TooltipInfo label="Status da ficha" text="O status compara as etapas salvas com o modelo atual. Diferenças podem ser ajustes manuais." />
                        </TableHead>
                        <TableHead>Modelo</TableHead>
                        <TableHead>Perfil</TableHead>
                        <TableHead>
                          kg/un
                          <TooltipInfo label="Peso do vínculo" text="Vale para novas fichas e não altera o peso de fichas existentes." />
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {linhasVisiveis.map((l) => {
                        const modelo = l.processoModeloId ? modelos.find((m) => m.id === Number(l.processoModeloId)) : padrao;
                        const simples = modelo && familiaUsaRotaColheitaEmbalagem(modelo.familia);
                        const kg = parseOptDecimal(l.kgPorUnidade);
                        return (
                          <TableRow key={l.produtoComercialId}>
                            <TableCell className="whitespace-normal min-w-[180px]">
                              <p className="font-medium">{l.nome}</p>
                              <p className="text-xs text-muted-foreground">
                                {l.semFicha ? "Sem ficha" : l.fichaAtiva ? "Ficha ativa" : "Ficha inativa"}
                                {!l.semFicha && (l.etapasDivergentes == null ? " · Sem modelo" : l.etapasDivergentes ? " · Etapas diferentes" : " · Segue o modelo")}
                              </p>
                              {alteradas.includes(l) && <Badge variant="outline">Alterado</Badge>}
                            </TableCell>
                            <TableCell>
                              <Select value={l.processoModeloId || "__padrao__"} onValueChange={(v) => {
                                const id = v === "__padrao__" ? "" : v;
                                const alvo = id ? modelos.find((m) => m.id === Number(id)) : padrao;
                                const patch: Partial<LinhaMap> = { processoModeloId: id };
                                if (alvo?.familia === "flores") {
                                  patch.categoriaCusto = "flores";
                                  patch.perfilProcesso = "colheita_embalagem";
                                  patch.modoCompraMp = "kg";
                                } else if (alvo?.familia === "microverdes") {
                                  patch.categoriaCusto = l.categoriaCusto === "mix" ? "mix" : "microverde";
                                  patch.perfilProcesso = "microverde_embalagem";
                                } else {
                                  if (l.categoriaCusto === "flores" || l.categoriaCusto === "microverde") patch.categoriaCusto = "outros";
                                  if (l.perfilProcesso === "microverde_embalagem") patch.perfilProcesso = "colheita_embalagem";
                                }
                                editar(l, patch);
                              }}>
                                <SelectTrigger className="h-9 min-w-40 text-xs" aria-label={"Modelo de " + l.nome}><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__padrao__">Seguir padrão do projeto</SelectItem>
                                  {modelos.map((m) => (
                                    <SelectItem key={m.id} value={String(m.id)}>{m.nome.replace(/\s*\(padrão\)$/i, "")}{m.isDefault ? " · fixo" : ""}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </TableCell>
                            <TableCell>
                              {simples ? (
                                <span className="text-xs">{modelo.familia === "flores" ? "Seleção e embalagem" : "Colheita e embalagem"}</span>
                              ) : (
                                <Select value={l.perfilProcesso} onValueChange={(v) => editar(l, { perfilProcesso: v as PerfilProcessoProduto })}>
                                  <SelectTrigger className="h-9 min-w-48 text-xs" aria-label={"Perfil de " + l.nome}><SelectValue /></SelectTrigger>
                                  <SelectContent>
                                    {PERFIS_PROCESSO_PRODUTO.filter((p) => p !== "microverde_embalagem" || p === l.perfilProcesso).map((p) => (
                                      <SelectItem key={p} value={p}>{LABEL_PERFIL_PROCESSO_PRODUTO[p]}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              )}
                            </TableCell>
                            <TableCell>
                              <Input className="h-9 w-24" inputMode="decimal" aria-label={"kg/un de " + l.nome}
                                value={l.kgPorUnidade} onChange={(e) => editar(l, { kgPorUnidade: e.target.value })}
                                aria-invalid={pesoIncorreto(l)} />
                              {modelo?.familia === "flores" && kg != null && kg > 0 && (
                                <span className="text-xs text-muted-foreground">{(1 / kg).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} potes/kg</span>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
              {pesoInvalido && <p role="alert" className="text-sm text-destructive">Informe um peso positivo ou deixe o campo vazio.</p>}
              {ocultas > 0 && <Button variant="link" onClick={() => { setFiltro("editadas"); setBusca(""); }}>
                Revisar alterações ocultas pelo filtro ({ocultas})
              </Button>}
            </fieldset>
          ) : null}

          <div className="flex flex-wrap justify-between gap-2 pt-2 border-t">
            <Button
              variant="outline"
              disabled={stepIdx === 0}
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            >
              <ChevronLeft className="h-4 w-4 mr-1" /> Anterior
            </Button>
            <div className="flex flex-wrap gap-2">
              {step.id === "modelo" && draft.id && !draft.isDefault ? (
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={excluirModelo.isPending || salvarModelo.isPending || !!alteradas.length}
                  onClick={() => {
                    if (window.confirm(`Excluir «${draft.nome}»?`)) {
                      excluirModelo.mutate({ id: draft.id! });
                    }
                  }}
                >
                  <Trash2 className="h-3 w-3 mr-1" /> Excluir
                </Button>
              ) : null}
              {step.id !== "produtos" && <Button
                variant="secondary"
                onClick={() => {
                  if (draft.isDefault && padrao && padrao.id !== draft.id &&
                    !window.confirm(`Trocar o padrão de ${padrao.nome} para ${draft.nome}? Isso afeta os produtos sem modelo fixo.`)) return;
                  salvarModelo.mutate(draftToPayload(draft));
                }}
                disabled={salvarModelo.isPending || excluirModelo.isPending || !draft.nome.trim() || !insumosValidos || !!alteradas.length}
              >
                <Save className="h-4 w-4 mr-1" />
                Salvar modelo
              </Button>}
              {step.id === "produtos" ? (
                <>
                  {Object.keys(edicoes).length > 0 && (
                    <Button variant="ghost" disabled={salvarMap.isPending} onClick={() => setEdicoes({})}>Descartar edições</Button>
                  )}
                  <Button
                    disabled={!alteradas.length || !!ocultas || pesoInvalido || salvarMap.isPending || gerar.isPending || !produtosQuery.isSuccess}
                    onClick={() => salvarMap.mutate({
                      itens: alteradas.map((l) => ({ anterior: l.original, novo: vinculoDaLinha(l) })),
                    })}
                  >
                    {salvarMap.isPending ? "Salvando…" : "Salvar vínculos (" + alteradas.length + ")"}
                  </Button>
                  {semFichaVisiveis.length > 0 && (
                    <Button variant="outline" disabled={gerar.isPending || salvarMap.isPending || !!alteradas.length || pesoInvalido}
                      onClick={() => gerar.mutate({ somenteAusentes: true, produtoIds: semFichaVisiveis.map((l) => l.produtoComercialId) })}>
                      <Cog className="h-4 w-4 mr-1" /> Gerar fichas ausentes ({semFichaVisiveis.length})
                    </Button>
                  )}
                </>
              ) : stepIdx < steps.length - 1 ? (
                <Button onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}>
                  Próximo <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
