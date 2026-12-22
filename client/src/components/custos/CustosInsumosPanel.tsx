import { Fragment, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Pencil, Plus, Save, Sparkles, Trash2, X } from "lucide-react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../server/routers";
import { trpc } from "@/lib/trpc";
import {
  categoriaOperacaoDoProduto,
  ordemCategoriaOperacao,
  type CategoriaOperacaoOuOutros,
} from "@shared/produtoCategoriaOperacao";
import { diasDesde, INSUMO_DIAS_PRECO_DESATUALIZADO } from "@shared/custosInsumo";
import { LABEL_MODO_COMPRA_MP, MODOS_COMPRA_MP, type ModoCompraMp } from "@shared/custosProduto";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

const fmtMoney = (n: number | null | undefined) =>
  n == null
    ? "—"
    : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

function fmtInput(n: number | null | undefined, digits = 2): string {
  if (n == null) return "";
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

function parseNum(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : null;
}

type Situacao = "todos" | "desatualizados" | "sem_preco";

type InsumoForm = {
  id?: number;
  nome: string;
  modoCompra: ModoCompraMp;
  preco: string;
  kgPorUnidadeCompra: string;
  perdaLavagemPct: string;
  perdaDescasquePct: string;
  perdaSelecaoPct: string;
  fornecedor: string;
  observacoes: string;
};

const FORM_VAZIO: InsumoForm = {
  nome: "",
  modoCompra: "kg",
  preco: "",
  kgPorUnidadeCompra: "",
  perdaLavagemPct: "",
  perdaDescasquePct: "",
  perdaSelecaoPct: "",
  fornecedor: "",
  observacoes: "",
};

type InsumoLinha = inferRouterOutputs<AppRouter>["custosProducao"]["insumos"]["listar"][number];

export function CustosInsumosTab() {
  const utils = trpc.useUtils();
  const insumosQuery = trpc.custosProducao.insumos.listar.useQuery();
  const sugestoesQuery = trpc.custosProducao.insumos.sugestoes.useQuery();
  const fichasQuery = trpc.custosProducao.produtos.listarFichas.useQuery(undefined, {
    staleTime: 60_000,
  });

  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState<Situacao>("todos");
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [sugestoesExcluidas, setSugestoesExcluidas] = useState<Record<string, boolean>>({});
  const [nomesSugestao, setNomesSugestao] = useState<Record<string, string>>({});
  const [form, setForm] = useState<InsumoForm | null>(null);

  const insumos = insumosQuery.data ?? [];
  const sugestoes = sugestoesQuery.data ?? [];

  const invalidar = async () => {
    await Promise.all([
      utils.custosProducao.insumos.listar.invalidate(),
      utils.custosProducao.insumos.sugestoes.invalidate(),
      utils.custosProducao.produtos.listarFichas.invalidate(),
    ]);
  };

  const atualizarPrecos = trpc.custosProducao.insumos.atualizarPrecos.useMutation({
    onSuccess: async (r) => {
      await invalidar();
      toast.success(
        r.alterados === 0
          ? "Nenhum preço mudou."
          : `${r.alterados} preço(s) atualizado(s) · ${r.fichasAfetadas} produto(s) recalculado(s).`,
      );
    },
    onError: (e) => toast.error(e.message),
  });

  const salvar = trpc.custosProducao.insumos.salvar.useMutation({
    onSuccess: async () => {
      await invalidar();
      toast.success("Insumo salvo.");
      setForm(null);
    },
    onError: (e) => toast.error(e.message),
  });

  const excluir = trpc.custosProducao.insumos.excluir.useMutation({
    onSuccess: async () => {
      await invalidar();
      toast.success("Insumo excluído. As fichas voltam a usar o preço próprio.");
      setForm(null);
    },
    onError: (e) => toast.error(e.message),
  });

  const vincular = trpc.custosProducao.insumos.vincularFichas.useMutation({
    onSuccess: invalidar,
    onError: (e) => toast.error(e.message),
  });

  const criarSugeridos = trpc.custosProducao.insumos.criarSugeridos.useMutation({
    onSuccess: async (r) => {
      await invalidar();
      toast.success(`${r.criados} insumo(s) criado(s) · ${r.fichasLigadas} ficha(s) ligada(s).`);
    },
    onError: (e) => toast.error(e.message),
  });

  /** Margens das fichas ativas ligadas a cada insumo (vem do cálculo ao vivo). */
  const margemPorInsumo = useMemo(() => {
    const m = new Map<number, { pior: number | null; ativas: number }>();
    for (const row of fichasQuery.data ?? []) {
      const insumoId = row.ficha.insumoId;
      if (insumoId == null) continue;
      const ativa = row.ficha.ativo !== false && (row.ficha.ativo as unknown) !== 0;
      if (!ativa) continue;
      const atual = m.get(insumoId) ?? { pior: null, ativas: 0 };
      atual.ativas += 1;
      const mg = row.resultado.margemPct;
      if (mg != null && (atual.pior == null || mg < atual.pior)) atual.pior = mg;
      m.set(insumoId, atual);
    }
    return m;
  }, [fichasQuery.data]);

  const fichasSemInsumo = useMemo(
    () =>
      (fichasQuery.data ?? []).filter(
        (r) => r.ficha.insumoId == null && (r.ficha.tipo === "revenda_processada" || r.ficha.tipo === "manual"),
      ),
    [fichasQuery.data],
  );

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return insumos.filter((i) => {
      if (q && !i.nome.toLowerCase().includes(q)) return false;
      if (situacao === "sem_preco") return i.preco == null;
      if (situacao === "desatualizados") {
        const d = diasDesde(i.precoAtualizadoEm);
        return i.preco != null && (d == null || d > INSUMO_DIAS_PRECO_DESATUALIZADO);
      }
      return true;
    });
  }, [insumos, busca, situacao]);

  const grupos = useMemo(() => {
    const map = new Map<CategoriaOperacaoOuOutros, InsumoLinha[]>();
    for (const i of filtrados) {
      const c = categoriaOperacaoDoProduto(i.nome);
      const arr = map.get(c) ?? [];
      arr.push(i);
      map.set(c, arr);
    }
    return Array.from(map.entries()).sort(
      (a, b) => ordemCategoriaOperacao(a[0]) - ordemCategoriaOperacao(b[0]),
    );
  }, [filtrados]);

  const contagem = useMemo(() => {
    let desatualizados = 0;
    let semPreco = 0;
    for (const i of insumos) {
      if (i.preco == null) semPreco += 1;
      else {
        const d = diasDesde(i.precoAtualizadoEm);
        if (d == null || d > INSUMO_DIAS_PRECO_DESATUALIZADO) desatualizados += 1;
      }
    }
    return { desatualizados, semPreco };
  }, [insumos]);

  const draftsValidos = useMemo(() => {
    const itens: Array<{ id: number; preco: number }> = [];
    let invalidos = 0;
    for (const [idStr, raw] of Object.entries(drafts)) {
      const id = Number(idStr);
      const insumo = insumos.find((i) => i.id === id);
      const preco = parseNum(raw);
      if (preco == null || preco <= 0) {
        invalidos += 1;
        continue;
      }
      if (insumo && insumo.preco != null && Math.abs(insumo.preco - preco) < 1e-9) continue;
      itens.push({ id, preco });
    }
    return { itens, invalidos };
  }, [drafts, insumos]);

  const salvarDrafts = (apenasId?: number) => {
    const itens = apenasId
      ? draftsValidos.itens.filter((i) => i.id === apenasId)
      : draftsValidos.itens;
    if (itens.length === 0) return;
    atualizarPrecos.mutate(
      { itens },
      {
        onSuccess: () => {
          setDrafts((d) => {
            const next = { ...d };
            for (const i of itens) delete next[i.id];
            return next;
          });
        },
      },
    );
  };

  const sugestoesSelecionadas = sugestoes.filter((s) => !sugestoesExcluidas[s.chave]);

  const abrirEdicao = (i: InsumoLinha) =>
    setForm({
      id: i.id,
      nome: i.nome,
      modoCompra: i.modoCompra,
      preco: fmtInput(i.preco, 4),
      kgPorUnidadeCompra: fmtInput(i.kgPorUnidadeCompra, 4),
      perdaLavagemPct: fmtInput(i.perdaLavagemPct),
      perdaDescasquePct: fmtInput(i.perdaDescasquePct),
      perdaSelecaoPct: fmtInput(i.perdaSelecaoPct),
      fornecedor: i.fornecedor ?? "",
      observacoes: i.observacoes ?? "",
    });

  const enviarForm = () => {
    if (!form) return;
    const nome = form.nome.trim();
    if (!nome) return toast.error("Informe o nome do insumo.");
    const preco = parseNum(form.preco);
    if (form.preco.trim() && (preco == null || preco <= 0)) {
      return toast.error("Preço inválido.");
    }
    salvar.mutate({
      id: form.id,
      nome,
      modoCompra: form.modoCompra,
      preco,
      kgPorUnidadeCompra: parseNum(form.kgPorUnidadeCompra),
      perdaLavagemPct: parseNum(form.perdaLavagemPct),
      perdaDescasquePct: parseNum(form.perdaDescasquePct),
      perdaSelecaoPct: parseNum(form.perdaSelecaoPct),
      fornecedor: form.fornecedor.trim() || null,
      observacoes: form.observacoes.trim() || null,
    });
  };

  const insumoEmEdicao = form?.id ? insumos.find((i) => i.id === form.id) : undefined;
  const historicoQuery = trpc.custosProducao.insumos.historico.useQuery(
    { id: form?.id ?? 0 },
    { enabled: !!form?.id },
  );

  return (
    <div className="space-y-4 mt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground max-w-3xl">
          Cada insumo (batata, alho, alface…) tem <strong>um preço de compra só</strong>. Atualize aqui e todos
          os produtos ligados a ele recalculam o custo e a margem.
        </p>
        <Button onClick={() => setForm({ ...FORM_VAZIO })}>
          <Plus className="h-4 w-4 mr-1" /> Novo insumo
        </Button>
      </div>

      {sugestoes.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/40 dark:border-amber-900 dark:bg-amber-950/20">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-amber-600" />
                  Insumos sugeridos a partir das fichas ({sugestoes.length})
                </CardTitle>
                <CardDescription>
                  Agrupei as fichas por nome-base (ex.: «Batata Portuguesa», «… descascada», «… 500g») e modo de
                  compra (kg ou unidade). Mixes ficam de fora — o custo deles vem da receita. Ajuste o nome se
                  quiser; o preço usado é o da ficha editada mais recentemente.
                </CardDescription>
              </div>
              <Button
                size="sm"
                disabled={criarSugeridos.isPending || sugestoesSelecionadas.length === 0}
                onClick={() =>
                  criarSugeridos.mutate({
                    itens: sugestoesSelecionadas.map((s) => ({
                      nome: (nomesSugestao[s.chave] ?? s.nome).trim() || s.nome,
                      modoCompra: s.modoCompra,
                      preco: s.preco,
                      kgPorUnidadeCompra: s.kgPorUnidadeCompra,
                      fichaIds: s.fichaIds,
                    })),
                  })
                }
              >
                Criar {sugestoesSelecionadas.length} insumo(s) e ligar fichas
              </Button>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead>Insumo</TableHead>
                  <TableHead className="text-right">Preço</TableHead>
                  <TableHead>Fichas que vão usar</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sugestoes.map((s) => (
                  <TableRow key={s.chave}>
                    <TableCell>
                      <Checkbox
                        checked={!sugestoesExcluidas[s.chave]}
                        onCheckedChange={(v) =>
                          setSugestoesExcluidas((e) => ({ ...e, [s.chave]: v === false }))
                        }
                      />
                    </TableCell>
                    <TableCell className="font-medium">
                      <Input
                        className="h-8 min-w-[12rem]"
                        value={nomesSugestao[s.chave] ?? s.nome}
                        onChange={(e) => setNomesSugestao((n) => ({ ...n, [s.chave]: e.target.value }))}
                      />
                      {s.existente && (
                        <Badge variant="outline" className="mt-1 text-[10px]">
                          Liga ao insumo existente
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">
                      {s.preco == null ? (
                        <Badge variant="destructive" className="text-[10px]">
                          Sem preço
                        </Badge>
                      ) : (
                        `${fmtMoney(s.preco)}/${s.modoCompra === "unidade" ? "un" : "kg"}`
                      )}
                      {s.divergente && s.precoMin != null && s.precoMax != null && (
                        <Badge variant="outline" className="ml-2 text-[10px]">
                          <AlertTriangle className="h-3 w-3 mr-1 text-amber-600" />
                          {fmtMoney(s.precoMin)} – {fmtMoney(s.precoMax)}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-normal">
                      {s.fichaNomes.join(" · ")}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="h-8 w-56"
          placeholder="Buscar insumo…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        {(
          [
            ["todos", `Todos (${insumos.length})`],
            ["desatualizados", `Desatualizados (${contagem.desatualizados})`],
            ["sem_preco", `Sem preço (${contagem.semPreco})`],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            variant={situacao === id ? "default" : "outline"}
            className="h-8 text-xs"
            onClick={() => setSituacao(id)}
          >
            {label}
          </Button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          {draftsValidos.invalidos > 0 && (
            <span className="text-xs text-destructive">{draftsValidos.invalidos} valor(es) inválido(s)</span>
          )}
          <Button
            size="sm"
            disabled={draftsValidos.itens.length === 0 || atualizarPrecos.isPending}
            onClick={() => salvarDrafts()}
          >
            <Save className="h-4 w-4 mr-1" />
            Salvar alterações ({draftsValidos.itens.length})
          </Button>
        </div>
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[30%]">Insumo</TableHead>
              <TableHead className="w-[18%]">Preço de compra</TableHead>
              <TableHead className="w-[12%]">Variação</TableHead>
              <TableHead className="w-[14%]">Atualizado</TableHead>
              <TableHead className="w-[18%]">Produtos</TableHead>
              <TableHead className="w-[8%]" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {insumosQuery.isLoading ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                  Carregando…
                </TableCell>
              </TableRow>
            ) : insumos.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                  Nenhum insumo cadastrado. Use as sugestões acima ou «Novo insumo».
                </TableCell>
              </TableRow>
            ) : grupos.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                  Nenhum insumo corresponde aos filtros.
                </TableCell>
              </TableRow>
            ) : (
              grupos.map(([classe, itens]) => (
                <Fragment key={classe}>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableCell colSpan={6} className="py-2 text-sm font-semibold">
                      {classe}{" "}
                      <span className="text-xs font-normal text-muted-foreground">({itens.length})</span>
                    </TableCell>
                  </TableRow>
                  {itens.map((i) => {
                    const dias = diasDesde(i.precoAtualizadoEm);
                    const velho = i.preco != null && (dias == null || dias > INSUMO_DIAS_PRECO_DESATUALIZADO);
                    const mg = margemPorInsumo.get(i.id);
                    const draft = drafts[i.id];
                    const unidade = i.modoCompra === "unidade" ? "R$/un" : "R$/kg";
                    return (
                      <TableRow key={i.id} className={!i.ativo ? "opacity-60" : undefined}>
                        <TableCell className="align-top whitespace-normal">
                          <p className="font-medium leading-snug break-words">{i.nome}</p>
                          {i.fornecedor ? (
                            <p className="text-[11px] text-muted-foreground">{i.fornecedor}</p>
                          ) : null}
                          {i.preco == null && (
                            <Badge variant="destructive" className="mt-1 text-[10px]">
                              Sem preço
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="align-top">
                          <div className="flex items-center gap-1.5">
                            <Input
                              className="h-8 w-28 px-2 text-sm tabular-nums"
                              inputMode="decimal"
                              placeholder={unidade}
                              value={draft ?? fmtInput(i.preco, 4)}
                              onChange={(e) => setDrafts((d) => ({ ...d, [i.id]: e.target.value }))}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") salvarDrafts(i.id);
                                if (e.key === "Escape")
                                  setDrafts((d) => {
                                    const next = { ...d };
                                    delete next[i.id];
                                    return next;
                                  });
                              }}
                            />
                            <span className="text-[10px] text-muted-foreground">{unidade}</span>
                          </div>
                        </TableCell>
                        <TableCell className="align-top text-sm tabular-nums">
                          {i.variacaoPct == null ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <span
                              className={
                                i.variacaoPct > 0.05
                                  ? "text-red-600"
                                  : i.variacaoPct < -0.05
                                    ? "text-emerald-600"
                                    : "text-muted-foreground"
                              }
                            >
                              {i.variacaoPct > 0 ? "+" : ""}
                              {i.variacaoPct.toFixed(1)}%
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="align-top text-xs">
                          {dias == null ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <span className={velho ? "text-amber-600 font-medium" : "text-muted-foreground"}>
                              {dias === 0 ? "hoje" : `há ${dias} d`}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="align-top text-xs">
                          {mg ? (
                            <>
                              <span className="font-medium">{mg.ativas} ativo(s)</span>
                              {mg.pior != null && (
                                <span
                                  className={
                                    mg.pior < 10
                                      ? " text-red-600"
                                      : mg.pior < 20
                                        ? " text-amber-600"
                                        : " text-muted-foreground"
                                  }
                                >
                                  {" "}
                                  · pior margem {mg.pior.toFixed(0)}%
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-muted-foreground">
                              {i.fichas.length > 0 ? `${i.fichas.length} inativo(s)` : "nenhum"}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="align-top text-right">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            title="Detalhes do insumo"
                            onClick={() => abrirEdicao(i)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </Fragment>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {fichasSemInsumo.length > 0 && insumos.length > 0 && (
        <details className="rounded-md border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            Produtos ainda sem insumo ({fichasSemInsumo.length}) — usam o preço da própria ficha
          </summary>
          <div className="mt-3 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Produto</TableHead>
                  <TableHead>Compra atual na ficha</TableHead>
                  <TableHead className="w-[18rem]">Ligar a um insumo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fichasSemInsumo.map((r) => {
                  const unidade = r.ficha.modoCompraMp === "unidade";
                  const precoFicha = unidade ? r.ficha.custoCompraUn : r.ficha.precoCompraKg;
                  const ativa = r.ficha.ativo !== false && (r.ficha.ativo as unknown) !== 0;
                  return (
                    <TableRow key={r.ficha.id} className={!ativa ? "opacity-60" : undefined}>
                      <TableCell className="whitespace-normal">
                        <span className="font-medium">{r.ficha.nome}</span>
                        {!ativa && (
                          <Badge variant="outline" className="ml-2 text-[10px]">
                            Inativo
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums">
                        {precoFicha != null && Number(precoFicha) > 0
                          ? `${fmtMoney(Number(precoFicha))}/${unidade ? "un" : "kg"}`
                          : "sem preço"}
                      </TableCell>
                      <TableCell>
                        <Select
                          value=""
                          onValueChange={(v) =>
                            vincular.mutate(
                              { insumoId: Number(v), fichaIds: [r.ficha.id] },
                              { onSuccess: () => toast.success(`«${r.ficha.nome}» ligado.`) },
                            )
                          }
                        >
                          <SelectTrigger className="h-8">
                            <SelectValue placeholder="Escolher insumo…" />
                          </SelectTrigger>
                          <SelectContent>
                            {insumos.map((i) => (
                              <SelectItem key={i.id} value={String(i.id)}>
                                {i.nome}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </details>
      )}

      <Dialog open={form != null} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form?.id ? "Editar insumo" : "Novo insumo"}</DialogTitle>
            <DialogDescription>
              Preço e perdas padrão valem para todas as fichas ligadas. A perda preenchida (&gt; 0) na ficha
              tem prioridade; com 0 vale a deste insumo.
            </DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1 md:col-span-2">
                <Label>Nome</Label>
                <Input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Como compra</Label>
                <Select
                  value={form.modoCompra}
                  onValueChange={(v) => setForm({ ...form, modoCompra: v as ModoCompraMp })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MODOS_COMPRA_MP.map((m) => (
                      <SelectItem key={m} value={m}>
                        {LABEL_MODO_COMPRA_MP[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Preço ({form.modoCompra === "unidade" ? "R$/un" : "R$/kg"})</Label>
                <Input
                  inputMode="decimal"
                  value={form.preco}
                  onChange={(e) => setForm({ ...form, preco: e.target.value })}
                />
              </div>
              {form.modoCompra === "unidade" && (
                <div className="space-y-1">
                  <Label>Peso médio de 1 unidade de compra (kg)</Label>
                  <Input
                    inputMode="decimal"
                    value={form.kgPorUnidadeCompra}
                    onChange={(e) => setForm({ ...form, kgPorUnidadeCompra: e.target.value })}
                  />
                </div>
              )}
              <div className="space-y-1">
                <Label>Fornecedor</Label>
                <Input
                  value={form.fornecedor}
                  onChange={(e) => setForm({ ...form, fornecedor: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Perda lavagem (%)</Label>
                <Input
                  inputMode="decimal"
                  value={form.perdaLavagemPct}
                  onChange={(e) => setForm({ ...form, perdaLavagemPct: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Perda descasque/corte (%)</Label>
                <Input
                  inputMode="decimal"
                  value={form.perdaDescasquePct}
                  onChange={(e) => setForm({ ...form, perdaDescasquePct: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Perda seleção (%)</Label>
                <Input
                  inputMode="decimal"
                  value={form.perdaSelecaoPct}
                  onChange={(e) => setForm({ ...form, perdaSelecaoPct: e.target.value })}
                />
              </div>
              <div className="space-y-1 md:col-span-2">
                <Label>Observações</Label>
                <Textarea
                  rows={2}
                  value={form.observacoes}
                  onChange={(e) => setForm({ ...form, observacoes: e.target.value })}
                />
              </div>

              {insumoEmEdicao && (
                <>
                  <div className="space-y-2 md:col-span-2">
                    <Label>Produtos ligados ({insumoEmEdicao.fichas.length})</Label>
                    {insumoEmEdicao.fichas.length === 0 ? (
                      <p className="text-xs text-muted-foreground">Nenhum produto ligado ainda.</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {insumoEmEdicao.fichas.map((f) => (
                          <Badge key={f.id} variant={f.ativo ? "secondary" : "outline"} className="gap-1 font-normal">
                            {f.nome}
                            <button
                              type="button"
                              className="rounded-sm hover:bg-muted"
                              title="Desligar deste insumo"
                              onClick={() => vincular.mutate({ insumoId: null, fichaIds: [f.id] })}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </Badge>
                        ))}
                      </div>
                    )}
                    {fichasSemInsumo.length > 0 && (
                      <Select
                        value=""
                        onValueChange={(v) =>
                          vincular.mutate({ insumoId: insumoEmEdicao.id, fichaIds: [Number(v)] })
                        }
                      >
                        <SelectTrigger className="max-w-md">
                          <SelectValue placeholder="Ligar outro produto a este insumo…" />
                        </SelectTrigger>
                        <SelectContent>
                          {fichasSemInsumo.map((r) => (
                            <SelectItem key={r.ficha.id} value={String(r.ficha.id)}>
                              {r.ficha.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>

                  <div className="space-y-1 md:col-span-2">
                    <Label>Histórico de preços</Label>
                    {(historicoQuery.data ?? []).length === 0 ? (
                      <p className="text-xs text-muted-foreground">Sem histórico ainda.</p>
                    ) : (
                      <ul className="max-h-40 overflow-y-auto rounded-md border text-xs divide-y">
                        {(historicoQuery.data ?? []).map((h) => (
                          <li key={h.id} className="flex items-center justify-between gap-2 px-2 py-1">
                            <span className="tabular-nums font-medium">{fmtMoney(h.preco)}</span>
                            <span className="text-muted-foreground">
                              {new Date(h.createdAt).toLocaleDateString("pt-BR")}
                              {h.fornecedor ? ` · ${h.fornecedor}` : ""}
                              {h.criadoPorNome ? ` · ${h.criadoPorNome}` : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            {form?.id ? (
              <Button
                variant="outline"
                className="text-destructive"
                disabled={excluir.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      "Excluir este insumo? Os produtos ligados voltam a usar o preço da própria ficha.",
                    )
                  ) {
                    excluir.mutate({ id: form.id! });
                  }
                }}
              >
                <Trash2 className="h-4 w-4 mr-1" /> Excluir
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setForm(null)}>
                Cancelar
              </Button>
              <Button disabled={salvar.isPending} onClick={enviarForm}>
                Salvar
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
