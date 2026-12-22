import { useMemo, useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Calculator, Package, RefreshCw } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { labelProdutoComPeso, pesoDoProdutoComCatalogo } from "@shared/produtoPeso";
import { CATEGORIAS_OPERACAO } from "@shared/produtoCategoriaOperacao";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const fmtMoney = (n: number | null | undefined) =>
  n == null
    ? "—"
    : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

export type CatalogoContaAzulSharedPanelProps = {
  canEdit?: boolean;
  /** Em Custos: abre o editor único daquele produto direto na página atual. */
  onAbrirCustoProduto?: (produtoComercialId: string) => void;
};

/**
 * Painel único do Catálogo Conta Azul — compartilhado entre `Pedidos › Produtos`
 * e `Custos › Produtos & Mixes`. Qualquer ativação, categoria ou preço base
 * atualiza automaticamente os dois lados (base única `produtos_comerciais`).
 */
export function CatalogoContaAzulSharedPanel({
  canEdit = true,
  onAbrirCustoProduto,
}: CatalogoContaAzulSharedPanelProps) {
  const utils = trpc.useUtils();
  const [buscaCatalogo, setBuscaCatalogo] = useState("");
  const [buscaOperacao, setBuscaOperacao] = useState("");
  const [somenteAtivosContaAzul, setSomenteAtivosContaAzul] = useState(true);
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [edit, setEdit] = useState<any | null>(null);

  const produtosQuery = trpc.comercial.pedidos.produtos.useQuery();
  const produtosOperacao = produtosQuery.data ?? [];

  const fichasQuery = trpc.custosProducao.produtos.listarFichas.useQuery(undefined, {
    staleTime: 30_000,
    retry: false,
  });

  const custoPorProdutoId = useMemo(() => {
    const m = new Map<string, { custoUn: number | null; margemPct: number | null; fichaId: number }>();
    for (const row of fichasQuery.data ?? []) {
      const pid = row.ficha.produtoComercialId;
      if (!pid || m.has(pid)) continue;
      m.set(pid, {
        custoUn: row.resultado.custoPorUnidade,
        margemPct: row.resultado.margemPct,
        fichaId: row.ficha.id,
      });
    }
    return m;
  }, [fichasQuery.data]);

  const catalogo = trpc.comercial.pedidos.catalogoContaAzul.useQuery(
    {
      busca: buscaCatalogo || undefined,
      apenasDisponiveis: true,
      somenteAtivosContaAzul,
    },
    { enabled: canEdit },
  );

  const invalidarTudo = async () => {
    await Promise.all([
      utils.comercial.pedidos.catalogoContaAzul.invalidate(),
      utils.comercial.pedidos.produtos.invalidate(),
      utils.custosProducao.produtos.listarFichas.invalidate(),
      utils.custosProducao.produtos.listarProdutosComercial.invalidate(),
      utils.custosProducao.insumos.receitasMix.invalidate(),
    ]);
  };

  const sincronizar = trpc.comercial.pedidos.sincronizarCatalogoContaAzul.useMutation({
    onSuccess: async (r) => {
      if (r.recebidos === 0) {
        toast.error(
          r.busca
            ? `Conta Azul não retornou “${r.busca}”.`
            : "Conta Azul não retornou produtos.",
          {
            description:
              (r.avisos?.length ? r.avisos.slice(0, 2).join(" · ") : "") ||
              "Confira se o produto existe na conta conectada e tente o SKU exato.",
            duration: 10_000,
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
      await invalidarTudo();
    },
    onError: (e) => toast.error(e.message),
  });

  const repararInativos = trpc.comercial.pedidos.repararProdutosInativosContaAzul.useMutation({
    onSuccess: async (r) => {
      const n = r.reparo.desativados;
      toast.success(
        n === 0
          ? "Nenhum produto inativo do Conta Azul estava ativo na operação."
          : `${n} produto(s) inativo(s) no Conta Azul foram desativados na operação.`,
      );
      await invalidarTudo();
    },
    onError: (e) => toast.error(e.message),
  });

  const importar = trpc.comercial.pedidos.importarProdutosContaAzul.useMutation({
    onSuccess: async (res: any) => {
      toast.success(
        `${res?.importados ?? selecionados.length} produto(s) ativado(s) na operação e sincronizado(s) com Custos.`,
      );
      setSelecionados([]);
      await invalidarTudo();
    },
    onError: (e) => toast.error(e.message),
  });

  const salvarProduto = trpc.comercial.pedidos.salvarProduto.useMutation({
    onSuccess: async () => {
      toast.success("Cadastro comercial atualizado (Pedidos + Custos).");
      setEdit(null);
      await invalidarTudo();
    },
    onError: (e) => toast.error(e.message),
  });

  const excluirProduto = trpc.comercial.pedidos.excluirProduto.useMutation({
    onSuccess: async () => {
      toast.success("Produto desativado na operação.");
      await invalidarTudo();
    },
    onError: (e) => toast.error(e.message),
  });

  const itensCatalogo = catalogo.data ?? [];
  const todosSelecionados =
    itensCatalogo.length > 0 && selecionados.length === itensCatalogo.length;

  const operacaoFiltrados = useMemo(() => {
    const q = buscaOperacao.trim().toLowerCase();
    if (!q) return produtosOperacao;
    return produtosOperacao.filter(
      (p: any) =>
        (p.nome ?? "").toLowerCase().includes(q) ||
        (p.sku ?? "").toLowerCase().includes(q) ||
        (p.categoria ?? "").toLowerCase().includes(q),
    );
  }, [produtosOperacao, buscaOperacao]);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
        <strong>Base única Conta Azul:</strong> ativar, desativar ou ajustar categoria/preço base aqui
        vale imediatamente tanto para <strong>Pedidos</strong> quanto para <strong>Custos &amp; Mixes</strong>
        (a ficha de custo é vinculada automaticamente).
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Package className="h-4 w-4" /> Disponíveis no Conta Azul
              </CardTitle>
              <CardDescription className="text-xs">
                Sincronize e ative os SKUs que entram em pedidos e custos.
              </CardDescription>
            </div>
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
                <RefreshCw className={`mr-1 h-3.5 w-3.5 ${sincronizar.isPending ? "animate-spin" : ""}`} />
                {sincronizar.isPending ? "Sincronizando…" : "Sincronizar CA"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!canEdit || repararInativos.isPending}
                onClick={() => {
                  if (
                    !window.confirm(
                      "Desativar na operação todos os produtos que estão INATIVOS no Conta Azul?",
                    )
                  ) {
                    return;
                  }
                  repararInativos.mutate({ sincronizarAntes: true });
                }}
              >
                {repararInativos.isPending ? "Reparando…" : "Limpar inativos CA"}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input
              placeholder="Buscar no Conta Azul por nome ou SKU…"
              value={buscaCatalogo}
              onChange={(e) => setBuscaCatalogo(e.target.value)}
            />
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={somenteAtivosContaAzul}
                onChange={(e) => {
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
                    setSelecionados(todosSelecionados ? [] : itensCatalogo.map((i: any) => i.id))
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
            <div className="max-h-[400px] space-y-2 overflow-y-auto pr-1">
              {catalogo.isLoading ? (
                <p className="text-sm text-muted-foreground">Carregando catálogo…</p>
              ) : itensCatalogo.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground">
                  Nenhum SKU pendente para ativar com o filtro atual. Busque pelo nome/SKU ou clique em
                  «Sincronizar CA».
                </p>
              ) : (
                itensCatalogo.map((prod: any) => (
                  <label
                    key={prod.id}
                    className="flex cursor-pointer items-start gap-3 rounded-lg border p-2.5 hover:bg-muted/30"
                  >
                    <input
                      type="checkbox"
                      className="mt-1"
                      disabled={!canEdit}
                      checked={selecionados.includes(prod.id)}
                      onChange={(e) =>
                        setSelecionados((prev) =>
                          e.target.checked
                            ? [...prev, prod.id]
                            : prev.filter((id) => id !== prod.id),
                        )
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {labelProdutoComPeso(prod.nome, prod.modoCompra, itensCatalogo)}
                        {prod.importadoOperacao && prod.ativo ? (
                          <span className="ml-1 text-xs font-normal text-emerald-700 dark:text-emerald-300">
                            (já na operação)
                          </span>
                        ) : null}
                        {prod.importadoOperacao && !prod.ativo ? (
                          <span className="ml-1 text-xs font-normal text-amber-700 dark:text-amber-300">
                            (desativado — marque para reativar)
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {prod.sku ? `SKU ${prod.sku} · ` : ""}
                        {fmtMoney(prod.precoBase != null ? Number(prod.precoBase) : 0)}
                      </p>
                    </div>
                  </label>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          {edit && (
            <Card className="border-primary/40">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">
                  Editar cadastro comercial — {edit.nome}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs">Categoria (Pedidos + Custos)</Label>
                    <select
                      disabled={!canEdit}
                      className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                      value={edit.categoria ?? ""}
                      onChange={(e) => setEdit({ ...edit, categoria: e.target.value })}
                    >
                      <option value="">Automática pelo nome</option>
                      {CATEGORIAS_OPERACAO.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Preço base venda (R$)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      disabled={!canEdit}
                      value={edit.precoBase}
                      onChange={(e) => setEdit({ ...edit, precoBase: e.target.value })}
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={!canEdit || salvarProduto.isPending}
                    onClick={() =>
                      salvarProduto.mutate({
                        ...edit,
                        precoBase: edit.precoBase === "" ? null : Number(edit.precoBase),
                        ativo: edit.ativo ?? true,
                      })
                    }
                  >
                    Salvar ajustes
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>
                    Cancelar
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">
                  Ativos na operação ({produtosOperacao.length})
                </CardTitle>
                <Input
                  className="h-8 w-52 text-xs"
                  placeholder="Filtrar ativos…"
                  value={buscaOperacao}
                  onChange={(e) => setBuscaOperacao(e.target.value)}
                />
              </div>
            </CardHeader>
            <CardContent className="max-h-[400px] space-y-2 overflow-y-auto p-3">
              {operacaoFiltrados.map((prod: any) => {
                const custo = custoPorProdutoId.get(prod.id);
                const peso = pesoDoProdutoComCatalogo(prod.nome, prod.modoCompra, produtosOperacao);
                return (
                  <div
                    key={prod.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">
                        {labelProdutoComPeso(prod.nome, prod.modoCompra, produtosOperacao)}
                        {!prod.ativo && (
                          <span className="ml-1 text-xs font-normal text-muted-foreground">
                            (inativo)
                          </span>
                        )}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        <span>{prod.categoria || "classe automática"}</span>
                        {peso ? <span>· {peso}</span> : null}
                        <span>· Venda {fmtMoney(prod.precoBase != null ? Number(prod.precoBase) : 0)}</span>
                        {prod.sku ? <span>· SKU {prod.sku}</span> : null}
                        {custo?.custoUn != null ? (
                          <Badge variant="secondary" className="text-[10px] font-normal">
                            Custo {fmtMoney(custo.custoUn)}
                            {custo.margemPct != null ? ` · Mg ${custo.margemPct.toFixed(0)}%` : ""}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onAbrirCustoProduto ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 text-xs"
                          onClick={() => onAbrirCustoProduto(prod.id)}
                        >
                          <Calculator className="mr-1 h-3 w-3" />
                          Custo / receita
                        </Button>
                      ) : (
                        <Button size="sm" variant="secondary" className="h-7 text-xs" asChild>
                          <Link href={`/custos-producao?tab=produtos&produto=${prod.id}`}>
                            <Calculator className="mr-1 h-3 w-3" />
                            Custo / receita
                          </Link>
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        disabled={!canEdit}
                        onClick={() =>
                          setEdit({
                            ...prod,
                            precoBase: prod.precoBase == null ? "" : String(Number(prod.precoBase)),
                          })
                        }
                      >
                        Editar
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-destructive"
                        disabled={!canEdit}
                        onClick={() => {
                          if (!window.confirm(`Desativar «${prod.nome}» na operação?`)) return;
                          excluirProduto.mutate({ id: prod.id });
                        }}
                      >
                        Desativar
                      </Button>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
