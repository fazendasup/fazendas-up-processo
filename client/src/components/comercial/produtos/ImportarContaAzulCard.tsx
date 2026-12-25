import { TooltipInfo } from "@/components/ui/TooltipInfo";
import { useState } from "react";
import { toast } from "sonner";
import { Package, RefreshCw } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { labelProdutoComPeso } from "@shared/produtoPeso";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const fmtMoney = (n: number | null | undefined) =>
  n == null
    ? "—"
    : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

/** Sincroniza o catálogo do Conta Azul e ativa SKUs na operação (Pedidos, Estoque vivo e Custos). */
export function ImportarContaAzulCard({
  canEdit,
  onImportados,
}: {
  canEdit: boolean;
  onImportados?: () => void;
}) {
  const utils = trpc.useUtils();
  const [busca, setBusca] = useState("");
  const [somenteAtivosContaAzul, setSomenteAtivosContaAzul] = useState(true);
  const [selecionados, setSelecionados] = useState<string[]>([]);

  const catalogo = trpc.comercial.pedidos.catalogoContaAzul.useQuery(
    { busca: busca || undefined, apenasDisponiveis: true, somenteAtivosContaAzul },
    { enabled: canEdit },
  );

  const invalidar = async () => {
    await Promise.all([
      utils.comercial.pedidos.catalogoContaAzul.invalidate(),
      utils.comercial.pedidos.produtos.invalidate(),
      utils.custosProducao.produtos.listarFichas.invalidate(),
      utils.custosProducao.produtos.listarProdutosComercial.invalidate(),
    ]);
  };

  const sincronizar = trpc.comercial.pedidos.sincronizarCatalogoContaAzul.useMutation({
    onSuccess: async (r) => {
      if (r.recebidos === 0) {
        toast.error(
          r.busca ? `Conta Azul não retornou “${r.busca}”.` : "Conta Azul não retornou produtos.",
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
          r.amostraNomes?.length ? { description: r.amostraNomes.slice(0, 5).join(" · ") } : undefined,
        );
      }
      await invalidar();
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
        n > 0 && r.reparo.nomes.length
          ? {
              description:
                r.reparo.nomes.slice(0, 8).join(", ") + (r.reparo.nomes.length > 8 ? "…" : ""),
            }
          : undefined,
      );
      await invalidar();
    },
    onError: (e) => toast.error(e.message),
  });

  const importar = trpc.comercial.pedidos.importarProdutosContaAzul.useMutation({
    onSuccess: async (r) => {
      const extra =
        r.ignoradosInativosCa > 0
          ? ` (${r.ignoradosInativosCa} ignorado(s) por estarem inativos no Conta Azul)`
          : "";
      toast.success(`${r.importados} produto(s) ativado(s) na operação.${extra}`);
      setSelecionados([]);
      await invalidar();
      onImportados?.();
    },
    onError: (e) => toast.error(e.message),
  });

  const itens = catalogo.data ?? [];
  const todosSelecionados = itens.length > 0 && selecionados.length === itens.length;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Package className="h-4 w-4" /> Disponíveis no Conta Azul
            <TooltipInfo label="Disponíveis no Conta Azul" text="Ative os SKUs que entram na operação. Nome, SKU e status vêm do Conta Azul." />
          </CardTitle>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!canEdit || sincronizar.isPending}
            onClick={() => sincronizar.mutate({ busca: busca.trim() || undefined })}
          >
            <RefreshCw className={`mr-1 h-3.5 w-3.5 ${sincronizar.isPending ? "animate-spin" : ""}`} />
            {sincronizar.isPending ? "Sincronizando…" : "Sincronizar catálogo"}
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
            {repararInativos.isPending ? "Reparando…" : "Desativar inativos do CA"}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {!canEdit && (
          <p className="rounded-lg bg-muted p-2 text-xs text-muted-foreground">
            Seu perfil pode visualizar, mas não importar produtos.
          </p>
        )}
        <Input placeholder="Buscar por nome ou SKU…" value={busca} onChange={(e) => setBusca(e.target.value)} />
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
        {canEdit && itens.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelecionados(todosSelecionados ? [] : itens.map((i) => i.id))}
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
        <div className="max-h-[520px] space-y-2 overflow-y-auto pr-1">
          {catalogo.isLoading ? (
            <p className="text-sm text-muted-foreground">Carregando catálogo…</p>
          ) : itens.length === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground">
              Nenhum SKU pendente para ativar com o filtro atual. Busque pelo nome/SKU, desmarque “somente ativos
              no Conta Azul” ou clique em “Sincronizar catálogo”.
            </p>
          ) : (
            itens.map((prod) => (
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
                      e.target.checked ? [...prev, prod.id] : prev.filter((id) => id !== prod.id),
                    )
                  }
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {labelProdutoComPeso(prod.nome, prod.modoCompra, itens)}
                    {prod.importadoOperacao && !prod.ativo ? (
                      <span className="ml-1 text-xs font-normal text-amber-700 dark:text-amber-300">
                        (desativado — marque para reativar)
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {prod.sku ? `SKU ${prod.sku} · ` : ""}
                    {fmtMoney(prod.precoBase != null ? Number(prod.precoBase) : 0)}
                    {prod.statusContaAzul ? ` · ${prod.statusContaAzul}` : ""}
                  </p>
                </div>
              </label>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
