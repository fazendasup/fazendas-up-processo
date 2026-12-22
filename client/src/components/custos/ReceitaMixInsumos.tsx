import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Save, Trash2, X } from "lucide-react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../server/routers";
import { trpc } from "@/lib/trpc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Saidas = inferRouterOutputs<AppRouter>["custosProducao"]["insumos"];
export type ReceitaMixLinha = Saidas["receitasMix"][number];
type InsumoOpcao = Pick<Saidas["listar"][number], "id" | "nome" | "preco" | "modoCompra">;
type ProdutoCatalogoOpcao = { id: string; nome: string };

const fmtMoney = (n: number | null | undefined) =>
  n == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);
const fmtG = (n: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(n);

const AUTO = "__auto__";
const NENHUM = "__nenhum__";

function parseNumPt(raw: string): number {
  const n = Number(raw.trim().replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Itens da receita do mix + edição direta das gramas/ingredientes (grava na mesma
 * tabela `EstoqueVivoMix` usada em Pedidos › Kg a processar).
 */
export function ReceitaMixInsumos({
  receita,
  insumos,
  produtoReferenciaId,
  produtoNomePadrao,
  produtosCatalogo,
  onReceitaSalva,
}: {
  receita: ReceitaMixLinha | null;
  insumos: InsumoOpcao[];
  /** Passado no editor do produto para permitir criar/editar os ingredientes e gramas ali mesmo. */
  produtoReferenciaId?: string | null;
  produtoNomePadrao?: string;
  produtosCatalogo?: ProdutoCatalogoOpcao[];
  onReceitaSalva?: () => void;
}) {
  const utils = trpc.useUtils();
  const podeEditarGramas = Boolean(produtoReferenciaId && produtosCatalogo && produtosCatalogo.length > 0);
  const [editandoGramas, setEditandoGramas] = useState(!receita && podeEditarGramas);
  const [nomeReceita, setNomeReceita] = useState(receita?.nome ?? produtoNomePadrao ?? "");
  const [perdaPct, setPerdaPct] = useState(receita ? String(receita.perdaPct ?? 0) : "0");
  const [linhasEdit, setLinhasEdit] = useState<Array<{ produtoId: string; gramas: string }>>([]);

  useEffect(() => {
    if (receita) {
      setNomeReceita(receita.nome);
      setPerdaPct(String(receita.perdaPct ?? 0));
      setLinhasEdit(
        receita.componentes.map((c) => ({
          produtoId: c.produtoId,
          gramas: String(c.gramas),
        })),
      );
      setEditandoGramas(false);
    } else if (podeEditarGramas) {
      setNomeReceita(produtoNomePadrao ?? "");
      setPerdaPct("0");
      setLinhasEdit([
        { produtoId: "", gramas: "" },
        { produtoId: "", gramas: "" },
      ]);
      setEditandoGramas(true);
    }
  }, [receita?.mixId, produtoReferenciaId]);

  const invalidar = async () => {
    await Promise.all([
      utils.custosProducao.insumos.receitasMix.invalidate(),
      utils.custosProducao.produtos.listarFichas.invalidate(),
      utils.comercial.pedidos.listarMixesEstoqueVivo.invalidate(),
    ]);
  };

  const definir = trpc.custosProducao.insumos.definirInsumoComponente.useMutation({
    onSuccess: invalidar,
    onError: (e) => toast.error(e.message),
  });

  const salvarReceita = trpc.custosProducao.insumos.salvarReceitaMix.useMutation({
    onSuccess: async () => {
      toast.success("Receita do mix salva (vale em Custos e em Kg a processar).");
      setEditandoGramas(false);
      await invalidar();
      onReceitaSalva?.();
    },
    onError: (e) => toast.error(e.message),
  });

  const excluirReceita = trpc.custosProducao.insumos.excluirReceitaMix.useMutation({
    onSuccess: async () => {
      toast.success("Receita removida.");
      await invalidar();
      onReceitaSalva?.();
    },
    onError: (e) => toast.error(e.message),
  });

  const submeterReceita = () => {
    if (!produtoReferenciaId) return;
    const validas = linhasEdit
      .map((l) => ({ produtoId: l.produtoId, quantidade: parseNumPt(l.gramas) }))
      .filter((l) => l.produtoId && l.quantidade > 0);
    if (validas.length < 2) {
      toast.error("Informe pelo menos 2 ingredientes com gramas maiores que zero.");
      return;
    }
    const idsUnicos = new Set(validas.map((v) => v.produtoId));
    if (idsUnicos.size !== validas.length) {
      toast.error("Não repita o mesmo ingrediente na receita.");
      return;
    }
    salvarReceita.mutate({
      id: receita?.mixId ?? null,
      nome: nomeReceita.trim() || produtoNomePadrao || "Mix",
      produtoReferenciaId,
      perdaPercentual: Math.max(0, Math.min(99, parseNumPt(perdaPct))),
      ativo: true,
      componentes: validas,
    });
  };

  if (editandoGramas && podeEditarGramas) {
    const somaG = linhasEdit.reduce((s, l) => s + Math.max(0, parseNumPt(l.gramas)), 0);
    return (
      <div className="space-y-3 rounded-md border bg-muted/20 p-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1 sm:col-span-2">
            <Label className="text-xs">Nome da receita</Label>
            <Input
              className="h-8 text-sm"
              value={nomeReceita}
              onChange={(e) => setNomeReceita(e.target.value)}
              placeholder="Ex.: Mix Clássico 150g"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Perda geral da receita (%)</Label>
            <Input
              className="h-8 text-sm tabular-nums"
              inputMode="decimal"
              value={perdaPct}
              onChange={(e) => setPerdaPct(e.target.value)}
              placeholder="0 = usa perda dos insumos"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label className="text-xs">Ingredientes por 1 unidade do mix (gramas)</Label>
          {linhasEdit.map((linha, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-2">
              <div className="min-w-[14rem] flex-1">
                <Select
                  value={linha.produtoId || "__vazio__"}
                  onValueChange={(v) =>
                    setLinhasEdit((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, produtoId: v === "__vazio__" ? "" : v } : item,
                      ),
                    )
                  }
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Escolher produto ingrediente…" />
                  </SelectTrigger>
                  <SelectContent className="max-h-64">
                    <SelectItem value="__vazio__">Escolher ingrediente…</SelectItem>
                    {(produtosCatalogo ?? []).map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-1">
                <Input
                  className="h-8 w-24 text-right text-sm tabular-nums"
                  inputMode="decimal"
                  placeholder="Gramas"
                  value={linha.gramas}
                  onChange={(e) =>
                    setLinhasEdit((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, gramas: e.target.value } : item)),
                    )
                  }
                />
                <span className="text-xs text-muted-foreground">g</span>
              </div>
              {linhasEdit.length > 2 && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-destructive"
                  onClick={() => setLinhasEdit((prev) => prev.filter((_, i) => i !== idx))}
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
            onClick={() => setLinhasEdit((prev) => [...prev, { produtoId: "", gramas: "" }])}
          >
            <Plus className="mr-1 h-3 w-3" /> Adicionar ingrediente
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
          <span className="text-xs text-muted-foreground">
            Total da receita: <strong>{fmtG(somaG)} g</strong> · alimenta Custos e Kg a processar (Pedidos).
          </span>
          <div className="flex flex-wrap gap-2">
            {receita && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-8 text-xs text-destructive"
                  disabled={excluirReceita.isPending}
                  onClick={() => {
                    if (!window.confirm(`Excluir a receita «${receita.nome}»?`)) return;
                    excluirReceita.mutate({ id: receita.mixId });
                  }}
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" /> Excluir receita
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-8 text-xs"
                  onClick={() => setEditandoGramas(false)}
                >
                  Cancelar
                </Button>
              </>
            )}
            <Button
              type="button"
              size="sm"
              className="h-8 text-xs"
              disabled={salvarReceita.isPending}
              onClick={submeterReceita}
            >
              <Save className="mr-1 h-3.5 w-3.5" /> Salvar receita
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!receita) return null;

  return (
    <div className="space-y-2">
      {podeEditarGramas && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            Receita: <strong>{receita.nome}</strong> (sincronizada com Pedidos › Kg a processar)
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            onClick={() => {
              setNomeReceita(receita.nome);
              setPerdaPct(String(receita.perdaPct ?? 0));
              setLinhasEdit(
                receita.componentes.map((c) => ({
                  produtoId: c.produtoId,
                  gramas: String(c.gramas),
                })),
              );
              setEditandoGramas(true);
            }}
          >
            <Pencil className="mr-1 h-3 w-3" /> Editar ingredientes / gramas
          </Button>
        </div>
      )}
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item da receita</TableHead>
              <TableHead className="text-right w-20">Gramas</TableHead>
              <TableHead className="w-[17rem]">Insumo (preço)</TableHead>
              <TableHead className="text-right w-24">R$/kg</TableHead>
              <TableHead className="text-right w-24">Custo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {receita.componentes.map((c) => {
              const valor = c.explicito ? (c.insumoId != null ? String(c.insumoId) : NENHUM) : AUTO;
              return (
                <TableRow key={c.produtoId}>
                  <TableCell className="whitespace-normal text-sm">{c.produtoNome}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtG(c.gramas)} g</TableCell>
                  <TableCell>
                    <Select
                      value={valor}
                      disabled={definir.isPending}
                      onValueChange={(v) =>
                        definir.mutate({
                          produtoComercialId: c.produtoId,
                          insumoId: v === AUTO ? "auto" : v === NENHUM ? null : Number(v),
                        })
                      }
                    >
                      <SelectTrigger className="h-8">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={AUTO}>
                          {c.origem === "auto" && c.insumoNome
                            ? `Automático: ${c.insumoNome}`
                            : "Automático (nenhum pelo nome)"}
                        </SelectItem>
                        <SelectItem value={NENHUM}>Nenhum insumo</SelectItem>
                        {insumos.map((i) => (
                          <SelectItem key={i.id} value={String(i.id)}>
                            {i.nome}
                            {i.preco != null
                              ? ` — ${fmtMoney(i.preco)}/${i.modoCompra === "unidade" ? "un" : "kg"}`
                              : " — sem preço"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {c.alerta && (
                      <Badge variant="destructive" className="mt-1 text-[10px]">
                        {c.alerta}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-xs">{fmtMoney(c.custoKg)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtMoney(c.custo)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="font-medium">Matéria-prima do mix</TableCell>
              <TableCell className="text-right tabular-nums">{fmtG(receita.gramasTotais)} g</TableCell>
              <TableCell colSpan={2} className="text-xs text-muted-foreground">
                {receita.perdaPct > 0
                  ? `Perda da receita: ${fmtG(receita.perdaPct)}% (substitui as perdas dos insumos)`
                  : "Perdas: as padrão de cada insumo"}
              </TableCell>
              <TableCell className="text-right tabular-nums font-semibold">
                {receita.custoMateriaPrima != null ? fmtMoney(receita.custoMateriaPrima) : "incompleto"}
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
      <p className="text-[10px] text-muted-foreground">
        A escolha do insumo de cada ingrediente vale para todos os mixes que usam esse item. Insumo comprado por
        unidade precisa do kg por unidade preenchido na aba Insumos.
      </p>
    </div>
  );
}
