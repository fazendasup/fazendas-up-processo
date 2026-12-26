import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Save, Trash2, X } from "lucide-react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../../server/routers";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type MixEstoqueVivo =
  inferRouterOutputs<AppRouter>["comercial"]["pedidos"]["listarMixesEstoqueVivo"][number];

type ProdutoOpcao = { id: string; nome: string };
type LinhaEdit = { produtoId: string; gramas: string };

const fmtG = (n: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(n);

function parseNumPt(raw: string): number {
  const n = Number(raw.trim().replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function linhasDoMix(mix: MixEstoqueVivo | null | undefined): LinhaEdit[] {
  if (!mix || mix.componentes.length === 0) {
    return [
      { produtoId: "", gramas: "" },
      { produtoId: "", gramas: "" },
    ];
  }
  return mix.componentes.map((c) => ({ produtoId: c.produtoId, gramas: String(c.quantidade) }));
}

/**
 * Receita do mix (ingredientes + gramas por unidade). Fonte única para
 * Estoque vivo (kg a processar) e Custos (matéria-prima do mix).
 */
export function ReceitaMixEditor({
  mix,
  produtoReferenciaId,
  permitirTrocarProduto = false,
  produtoNomePadrao,
  produtosOpcoes,
  canEdit,
  exigeMix = false,
  iniciarEditando = false,
  onSalvo,
}: {
  mix: MixEstoqueVivo | null;
  /** Produto vendido ao qual a receita pertence. */
  produtoReferenciaId: string | null;
  /** Mostra o seletor de produto (receitas sem vínculo). */
  permitirTrocarProduto?: boolean;
  produtoNomePadrao?: string;
  produtosOpcoes: ProdutoOpcao[];
  canEdit: boolean;
  exigeMix?: boolean;
  iniciarEditando?: boolean;
  onSalvo?: (mixId: string | null) => void;
}) {
  const utils = trpc.useUtils();
  const [editando, setEditando] = useState(iniciarEditando && canEdit);
  const [nome, setNome] = useState(mix?.nome ?? produtoNomePadrao ?? "");
  const [perdaPct, setPerdaPct] = useState(String(mix?.perdaPercentual ?? 0));
  const [refId, setRefId] = useState(produtoReferenciaId ?? "");
  const [linhas, setLinhas] = useState<LinhaEdit[]>(() => linhasDoMix(mix));

  useEffect(() => {
    setNome(mix?.nome ?? produtoNomePadrao ?? "");
    setPerdaPct(String(mix?.perdaPercentual ?? 0));
    setRefId(produtoReferenciaId ?? "");
    setLinhas(linhasDoMix(mix));
    setEditando(iniciarEditando && canEdit);
  }, [mix?.id, produtoReferenciaId]);

  const invalidar = async () => {
    await Promise.all([
      utils.comercial.pedidos.listarMixesEstoqueVivo.invalidate(),
      utils.comercial.pedidos.processamentoEstoqueVivoDia.invalidate(),
      utils.custosProducao.insumos.receitasMix.invalidate(),
      utils.custosProducao.produtos.listarFichas.invalidate(),
    ]);
  };

  const salvar = trpc.comercial.pedidos.salvarMixEstoqueVivo.useMutation({
    onSuccess: async (data) => {
      toast.success(`Receita «${data.nome}» salva — vale no Estoque vivo e em Custos.`);
      setEditando(false);
      await invalidar();
      onSalvo?.(data.id);
    },
    onError: (e) => toast.error(e.message),
  });

  const excluir = trpc.comercial.pedidos.excluirMixEstoqueVivo.useMutation({
    onSuccess: async () => {
      toast.success("Receita removida.");
      await invalidar();
      onSalvo?.(null);
    },
    onError: (e) => toast.error(e.message),
  });

  const opcoes = useMemo(() => {
    const ids = new Set(produtosOpcoes.map((p) => p.id));
    const extras = (mix?.componentes ?? [])
      .filter((c) => !ids.has(c.produtoId))
      .map((c) => ({ id: c.produtoId, nome: `${c.produtoNome} (fora da operação)` }));
    return [...produtosOpcoes, ...extras];
  }, [produtosOpcoes, mix?.componentes]);

  const somaG = useMemo(
    () => linhas.reduce((s, l) => s + Math.max(0, parseNumPt(l.gramas)), 0),
    [linhas],
  );

  const submeter = () => {
    const validas = linhas
      .map((l) => ({ produtoId: l.produtoId, quantidade: parseNumPt(l.gramas) }))
      .filter((l) => l.produtoId && l.quantidade > 0);
    if (validas.length < (exigeMix ? 2 : 1)) {
      toast.error(exigeMix
        ? "Informe pelo menos dois ingredientes com gramaturas positivas para o mix."
        : "Informe ao menos 1 ingrediente com gramas maiores que zero.");
      return;
    }
    if (new Set(validas.map((v) => v.produtoId)).size !== validas.length) {
      toast.error("Não repita o mesmo ingrediente na receita.");
      return;
    }
    const perda = parseNumPt(perdaPct);
    if (perda < 0 || perda >= 100) {
      toast.error("Perda deve ficar entre 0 e 99,99%.");
      return;
    }
    salvar.mutate({
      id: mix?.id,
      nome: nome.trim() || produtoNomePadrao || "Mix",
      produtoReferenciaId: refId || null,
      perdaPercentual: perda,
      ativo: true,
      componentes: validas,
    });
  };

  if (!editando) {
    if (!mix) {
      return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-3 text-sm text-muted-foreground">
          <span>Sem receita cadastrada. Mixes precisam dos ingredientes e gramas por unidade.</span>
          {canEdit && (
            <Button size="sm" variant="outline" className="h-8" onClick={() => setEditando(true)}>
              <Plus className="mr-1 h-3.5 w-3.5" /> Cadastrar receita
            </Button>
          )}
        </div>
      );
    }
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            Receita <strong className="text-foreground">{mix.nome}</strong>
            {mix.perdaPercentual > 0 ? ` · perda ${fmtG(mix.perdaPercentual)}%` : ""}
            {!mix.ativo ? " · inativa" : ""}
          </p>
          {canEdit && (
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setEditando(true)}>
              <Pencil className="mr-1 h-3 w-3" /> Editar ingredientes / gramas
            </Button>
          )}
        </div>
        <div className="overflow-hidden rounded-md border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                <th className="px-3 py-1.5">Ingrediente</th>
                <th className="w-28 px-3 py-1.5 text-right">g / unidade</th>
              </tr>
            </thead>
            <tbody>
              {mix.componentes.map((c) => (
                <tr key={c.produtoId} className="border-b last:border-0">
                  <td className="px-3 py-1.5">{c.produtoNome}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtG(c.quantidade)} g</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-muted/30 text-xs font-semibold">
                <td className="px-3 py-1.5">Total</td>
                <td className="px-3 py-1.5 text-right tabular-nums">
                  {fmtG(mix.componentes.reduce((s, c) => s + c.quantidade, 0))} g
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        {mix.componentes.length < 2 && (
          <p className="text-[11px] text-amber-700 dark:text-amber-300">
            {exigeMix
              ? "Adicione outro ingrediente para calcular o custo do mix."
              : "Com um ingrediente, o produto é tratado como porcionamento."}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-md border bg-muted/20 p-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1 sm:col-span-2">
          <Label className="text-xs">Nome da receita</Label>
          <Input
            className="h-8 text-sm"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Mix Clássico 150g"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Perda no processamento (%)</Label>
          <Input
            className="h-8 text-sm tabular-nums"
            inputMode="decimal"
            value={perdaPct}
            onChange={(e) => setPerdaPct(e.target.value)}
            placeholder="0"
          />
        </div>
        {permitirTrocarProduto && (
          <div className="space-y-1 sm:col-span-3">
            <Label className="text-xs">Produto vendido (referência nos pedidos)</Label>
            <select
              className="h-8 w-full rounded-md border bg-background px-2 text-sm"
              value={refId}
              onChange={(e) => setRefId(e.target.value)}
            >
              <option value="">Sem vínculo (casa só pelo nome da receita)</option>
              {produtosOpcoes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <Label className="text-xs">Ingredientes por 1 unidade (gramas)</Label>
        {linhas.map((linha, idx) => (
          <div key={idx} className="flex flex-wrap items-center gap-2">
            <select
              className="h-8 min-w-[14rem] flex-1 rounded-md border bg-background px-2 text-sm"
              value={linha.produtoId}
              onChange={(e) =>
                setLinhas((prev) =>
                  prev.map((item, i) => (i === idx ? { ...item, produtoId: e.target.value } : item)),
                )
              }
            >
              <option value="">Escolher ingrediente…</option>
              {opcoes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1">
              <Input
                className="h-8 w-24 text-right text-sm tabular-nums"
                inputMode="decimal"
                placeholder="Gramas"
                value={linha.gramas}
                onChange={(e) =>
                  setLinhas((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, gramas: e.target.value } : item)),
                  )
                }
              />
              <span className="text-xs text-muted-foreground">g</span>
            </div>
            {linhas.length > 1 && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-8 w-8 text-destructive"
                onClick={() => setLinhas((prev) => prev.filter((_, i) => i !== idx))}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 text-xs"
          onClick={() => setLinhas((prev) => [...prev, { produtoId: "", gramas: "" }])}
        >
          <Plus className="mr-1 h-3 w-3" /> Adicionar ingrediente
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
        <span className="text-xs text-muted-foreground">
          Total: <strong>{fmtG(somaG)} g</strong> por unidade
        </span>
        <div className="flex flex-wrap gap-2">
          {mix && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 text-xs text-destructive"
              disabled={excluir.isPending}
              onClick={() => {
                if (!window.confirm(`Excluir a receita «${mix.nome}»?`)) return;
                excluir.mutate({ id: mix.id });
              }}
            >
              <Trash2 className="mr-1 h-3.5 w-3.5" /> Excluir
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 text-xs"
            onClick={() => {
              setNome(mix?.nome ?? produtoNomePadrao ?? "");
              setPerdaPct(String(mix?.perdaPercentual ?? 0));
              setRefId(produtoReferenciaId ?? "");
              setLinhas(linhasDoMix(mix));
              setEditando(false);
            }}
          >
            Cancelar
          </Button>
          <Button type="button" size="sm" className="h-8 text-xs" disabled={salvar.isPending} onClick={submeter}>
            <Save className="mr-1 h-3.5 w-3.5" /> Salvar receita
          </Button>
        </div>
      </div>
    </div>
  );
}
