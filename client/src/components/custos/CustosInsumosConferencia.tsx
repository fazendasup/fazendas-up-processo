import { useMemo, useState } from "react";
import { toast } from "sonner";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../server/routers";
import { trpc } from "@/lib/trpc";
import { ehMixReceita } from "@shared/custosInsumo";
import { insumoAutoParaProduto } from "@shared/custosMixReceita";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReceitaMixInsumos, type ReceitaMixLinha } from "./ReceitaMixInsumos";

type Saidas = inferRouterOutputs<AppRouter>["custosProducao"];
type FichaLinha = Saidas["produtos"]["listarFichas"][number];
type InsumoLinha = Saidas["insumos"]["listar"][number];

const fmtMoney = (n: number | null | undefined) =>
  n == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

const SEM_INSUMO = "__nenhum__";

function fichaAtiva(r: FichaLinha): boolean {
  return r.ficha.ativo !== false && (r.ficha.ativo as unknown) !== 0;
}

function precoDaFicha(r: FichaLinha): number | null {
  const v = r.ficha.modoCompraMp === "unidade" ? r.ficha.custoCompraUn : r.ficha.precoCompraKg;
  const n = v != null ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

type Filtro = "todos" | "sem_insumo" | "conferir" | "com_insumo";

/** Todos os produtos de revenda com o insumo ligado — para conferir e corrigir ligações. */
export function ConferenciaProdutos({
  fichas,
  insumos,
  produtosComReceita,
}: {
  fichas: FichaLinha[];
  insumos: InsumoLinha[];
  produtosComReceita: Set<string>;
}) {
  const utils = trpc.useUtils();
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const insumoPorId = useMemo(() => new Map(insumos.map((i) => [i.id, i])), [insumos]);

  const vincular = trpc.custosProducao.insumos.vincularFichas.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.custosProducao.insumos.listar.invalidate(),
        utils.custosProducao.produtos.listarFichas.invalidate(),
      ]);
    },
    onError: (e) => toast.error(e.message),
  });

  const linhas = useMemo(() => {
    return fichas
      .filter(
        (r) =>
          (r.ficha.tipo === "revenda_processada" || r.ficha.tipo === "manual") &&
          !(r.ficha.produtoComercialId && produtosComReceita.has(r.ficha.produtoComercialId)) &&
          !ehMixReceita(r.ficha),
      )
      .map((r) => {
        const insumo = r.ficha.insumoId != null ? (insumoPorId.get(r.ficha.insumoId) ?? null) : null;
        const sugerido = insumoAutoParaProduto(r.ficha.nome, insumos);
        const divergente = insumo != null && sugerido != null && sugerido.id !== insumo.id;
        return { r, insumo, sugerido, divergente };
      })
      .sort((a, b) => {
        const ia = a.insumo?.nome ?? "\uffff";
        const ib = b.insumo?.nome ?? "\uffff";
        return ia.localeCompare(ib, "pt-BR") || a.r.ficha.nome.localeCompare(b.r.ficha.nome, "pt-BR");
      });
  }, [fichas, insumos, insumoPorId, produtosComReceita]);

  const contagem = useMemo(
    () => ({
      todos: linhas.length,
      sem_insumo: linhas.filter((l) => !l.insumo).length,
      conferir: linhas.filter((l) => l.divergente).length,
      com_insumo: linhas.filter((l) => l.insumo).length,
    }),
    [linhas],
  );

  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return linhas.filter((l) => {
      if (q && !l.r.ficha.nome.toLowerCase().includes(q) && !(l.insumo?.nome ?? "").toLowerCase().includes(q)) {
        return false;
      }
      if (filtro === "sem_insumo") return !l.insumo;
      if (filtro === "conferir") return l.divergente;
      if (filtro === "com_insumo") return !!l.insumo;
      return true;
    });
  }, [linhas, busca, filtro]);

  const ligar = (fichaId: number, nome: string, insumoId: number | null) =>
    vincular.mutate(
      { insumoId, fichaIds: [fichaId] },
      { onSuccess: () => toast.success(insumoId ? `«${nome}» ligado.` : `«${nome}» desligado do insumo.`) },
    );

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Cada produto de revenda e o insumo que dá o preço dele. A lista vem ordenada por insumo, para você ver
        juntos os produtos que usam o mesmo insumo. Mixes com receita ficam na visão «Mixes».
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="h-8 w-56"
          placeholder="Buscar produto ou insumo…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        {(
          [
            ["todos", `Todos (${contagem.todos})`],
            ["sem_insumo", `Sem insumo (${contagem.sem_insumo})`],
            ["conferir", `Conferir (${contagem.conferir})`],
            ["com_insumo", `Com insumo (${contagem.com_insumo})`],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            variant={filtro === id ? "default" : "outline"}
            className="h-8 text-xs"
            onClick={() => setFiltro(id)}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Produto</TableHead>
              <TableHead className="w-[17rem]">Insumo ligado</TableHead>
              <TableHead className="text-right">Preço usado</TableHead>
              <TableHead className="text-right">Custo/un</TableHead>
              <TableHead className="text-right">Margem</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visiveis.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                  Nenhum produto neste filtro.
                </TableCell>
              </TableRow>
            ) : (
              visiveis.map(({ r, insumo, sugerido, divergente }) => {
                const ativa = fichaAtiva(r);
                const precoFicha = precoDaFicha(r);
                const margem = r.resultado.margemPct;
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
                    <TableCell>
                      <Select
                        value={insumo ? String(insumo.id) : SEM_INSUMO}
                        disabled={vincular.isPending}
                        onValueChange={(v) => ligar(r.ficha.id, r.ficha.nome, v === SEM_INSUMO ? null : Number(v))}
                      >
                        <SelectTrigger className="h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={SEM_INSUMO}>Sem insumo — preço da ficha</SelectItem>
                          {insumos.map((i) => (
                            <SelectItem key={i.id} value={String(i.id)}>
                              {i.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {(divergente || (!insumo && sugerido)) && sugerido && (
                        <button
                          type="button"
                          className="mt-1 text-left text-[10px] text-amber-700 underline-offset-2 hover:underline dark:text-amber-400"
                          onClick={() => ligar(r.ficha.id, r.ficha.nome, sugerido.id)}
                        >
                          {divergente ? "Confira — pelo nome seria" : "Sugestão:"} «{sugerido.nome}» (usar)
                        </button>
                      )}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {insumo ? (
                        insumo.preco != null ? (
                          `${fmtMoney(insumo.preco)}/${insumo.modoCompra === "unidade" ? "un" : "kg"}`
                        ) : (
                          <span className="text-destructive">insumo sem preço</span>
                        )
                      ) : precoFicha != null ? (
                        <span className="text-muted-foreground">
                          {fmtMoney(precoFicha)}/{r.ficha.modoCompraMp === "unidade" ? "un" : "kg"} (ficha)
                        </span>
                      ) : (
                        <span className="text-destructive">sem preço</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{fmtMoney(r.resultado.custoPorUnidade)}</TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${
                        margem == null
                          ? "text-muted-foreground"
                          : margem < 10
                            ? "text-red-600"
                            : margem < 20
                              ? "text-amber-600"
                              : ""
                      }`}
                    >
                      {margem == null ? "—" : `${margem.toFixed(0)}%`}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** Receitas de mix com o insumo de cada item + mixes que ainda não têm receita. */
export function ReceitasMixLista({
  receitas,
  insumos,
  fichas,
  carregando,
}: {
  receitas: ReceitaMixLinha[];
  insumos: InsumoLinha[];
  fichas: FichaLinha[];
  carregando: boolean;
}) {
  const produtosComercialQuery = trpc.custosProducao.produtos.listarProdutosComercial.useQuery(undefined, {
    staleTime: 60_000,
  });
  const produtosCatalogo = useMemo(
    () => (produtosComercialQuery.data ?? []).map((p) => ({ id: p.id, nome: p.nome })),
    [produtosComercialQuery.data],
  );
  const [criandoParaProdutoId, setCriandoParaProdutoId] = useState<string | null>(null);
  const produtosComReceita = useMemo(() => new Set(receitas.map((r) => r.produtoReferenciaId)), [receitas]);
  const mixesSemReceita = useMemo(
    () =>
      fichas.filter(
        (r) =>
          ehMixReceita(r.ficha) &&
          !(r.ficha.produtoComercialId && produtosComReceita.has(r.ficha.produtoComercialId)),
      ),
    [fichas, produtosComReceita],
  );

  if (carregando) return <p className="text-sm text-muted-foreground">Carregando receitas…</p>;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Receitas de mixes compartilhadas com <strong>Pedidos › Kg a processar</strong>. Edite os ingredientes,
        gramas e o insumo de cada item aqui mesmo — vale automaticamente nos dois lugares.
      </p>
      {receitas.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma receita com 2+ itens.</p>}
      {receitas.map((r) => (
        <details key={r.mixId} className="rounded-md border p-3" open={r.pendencias > 0}>
          <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">{r.nome}</span>
            <span className="text-xs text-muted-foreground">
              {r.fichas.length > 0 ? `→ ${r.fichas.map((f) => f.nome).join(", ")}` : "→ sem ficha de custo"}
            </span>
            <span className="ml-auto tabular-nums">
              MP {r.custoMateriaPrima != null ? fmtMoney(r.custoMateriaPrima) : "incompleta"}
            </span>
            {r.pendencias > 0 && (
              <Badge variant="destructive" className="text-[10px]">
                {r.pendencias} pendência(s)
              </Badge>
            )}
          </summary>
          <div className="mt-3">
            <ReceitaMixInsumos
              receita={r}
              insumos={insumos}
              produtoReferenciaId={r.produtoReferenciaId}
              produtoNomePadrao={r.nome}
              produtosCatalogo={produtosCatalogo}
            />
          </div>
        </details>
      ))}
      {mixesSemReceita.length > 0 && (
        <div className="rounded-md border border-dashed p-3 text-sm space-y-2">
          <div>
            <p className="font-medium">Mixes ainda sem receita ({mixesSemReceita.length})</p>
            <p className="text-xs text-muted-foreground">
              Cadastre os ingredientes e gramas aqui mesmo — já fica salvo tanto para Custos quanto para Kg a processar.
            </p>
          </div>
          <div className="space-y-2">
            {mixesSemReceita.map((r) => {
              const aberto = r.ficha.produtoComercialId != null && criandoParaProdutoId === r.ficha.produtoComercialId;
              return (
                <div key={r.ficha.id} className="rounded-md border bg-background p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium">{r.ficha.nome}</span>
                    {r.ficha.produtoComercialId ? (
                      <Button
                        size="sm"
                        variant={aberto ? "ghost" : "outline"}
                        className="h-7 text-xs"
                        onClick={() =>
                          setCriandoParaProdutoId(aberto ? null : r.ficha.produtoComercialId!)
                        }
                      >
                        {aberto ? "Fechar" : "Criar receita agora"}
                      </Button>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">Vincule ao SKU Conta Azul primeiro</span>
                    )}
                  </div>
                  {aberto && r.ficha.produtoComercialId && (
                    <ReceitaMixInsumos
                      receita={null}
                      insumos={insumos}
                      produtoReferenciaId={r.ficha.produtoComercialId}
                      produtoNomePadrao={r.ficha.nome}
                      produtosCatalogo={produtosCatalogo}
                      onReceitaSalva={() => setCriandoParaProdutoId(null)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
