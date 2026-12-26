import { TooltipInfo } from "@/components/ui/TooltipInfo";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { toast } from "sonner";
import { AlertTriangle, Calculator, ExternalLink, Plus, Save, Search } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { ocultarValoresComerciais } from "@/lib/accessPolicy";
import { labelProdutoComPeso, pesoDoProdutoComCatalogo } from "@shared/produtoPeso";
import {
  CATEGORIA_OPERACAO_OUTROS,
  CATEGORIAS_OPERACAO,
  categoriaOperacaoDoProduto,
} from "@shared/produtoCategoriaOperacao";
import { ehMixReceita } from "@shared/custosInsumo";
import { margemAvulsoPct, precoAvulsoSite } from "@shared/precoCanal";
import { PageHeader } from "@/components/comercial/ui/PageHeader";
import { ImportarContaAzulCard } from "@/components/comercial/produtos/ImportarContaAzulCard";
import {
  ReceitaMixEditor,
  type MixEstoqueVivo,
} from "@/components/comercial/produtos/ReceitaMixEditor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Aba = "produtos" | "receitas" | "importar";
type FiltroPendencia = "todos" | "mix_sem_receita" | "sem_custo" | "sem_preco";

type ProdutoOperacao = {
  id: string;
  nome: string;
  sku: string | null;
  categoria: string | null;
  precoBase: unknown;
  margemSite?: unknown;
  ativo: boolean;
  statusContaAzul: string | null;
  modoCompra: "UNIDADE" | "KG";
  fatorCompraUnidade: unknown;
  rendimentoPorKg: unknown;
  mixAtivo?: boolean;
  usoPedidos?: number;
};

type CustoResumo = {
  fichaId: number;
  custoUn: number | null;
  margemPct: number | null;
  fichaAtiva: boolean;
};

const fmtMoney = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

function numOuNull(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseCampo(raw: string): number | null {
  const t = raw.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function ehProdutoMix(p: { nome: string; categoria: string | null }): boolean {
  return (
    ehMixReceita({ nome: p.nome, categoria: p.categoria }) ||
    categoriaOperacaoDoProduto(p.nome, p.categoria) === "Saladas (mix)"
  );
}

function temReceitaAtiva(mix?: MixEstoqueVivo): boolean {
  return !!mix?.ativo && mix.componentes.filter(c => Number(c.quantidade) > 0).length >= 2;
}

const ABAS: Aba[] = ["produtos", "receitas", "importar"];

export function Produtos() {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const abaUrl = params.get("aba");
  const aba: Aba = ABAS.includes(abaUrl as Aba) ? (abaUrl as Aba) : "produtos";
  const produtoSelecionadoId = params.get("produto");

  const irPara = (proximo: { aba?: Aba; produto?: string | null }) => {
    const q = new URLSearchParams();
    const a = proximo.aba ?? aba;
    if (a !== "produtos") q.set("aba", a);
    const pid = proximo.produto === undefined ? produtoSelecionadoId : proximo.produto;
    if (pid && a === "produtos") q.set("produto", pid);
    const qs = q.toString();
    setLocation(`/comercial/produtos${qs ? `?${qs}` : ""}`, { replace: true });
  };

  const me = trpc.comercial.pedidos.me.useQuery(undefined, { staleTime: 60_000 });
  const perfil = me.data?.perfil;
  const canEdit =
    perfil === "ADMIN" ||
    perfil === "GERENTE_COMERCIAL" ||
    perfil === "COMERCIAL" ||
    perfil === "OPERACOES";
  const podeVerValores = !ocultarValoresComerciais(perfil);

  const produtosQuery = trpc.comercial.pedidos.produtos.useQuery(
    { incluirInativos: false, apenasOperacao: true },
    { staleTime: 30_000 },
  );
  const produtos = (produtosQuery.data ?? []) as unknown as ProdutoOperacao[];

  const mixesQuery = trpc.comercial.pedidos.listarMixesEstoqueVivo.useQuery(undefined, {
    staleTime: 30_000,
  });
  const mixes = mixesQuery.data ?? [];

  const fichasQuery = trpc.custosProducao.produtos.listarFichas.useQuery(undefined, {
    staleTime: 60_000,
    retry: false,
    enabled: podeVerValores,
  });

  const custoPorProduto = useMemo(() => {
    const m = new Map<string, CustoResumo>();
    for (const row of fichasQuery.data ?? []) {
      const pid = row.ficha.produtoComercialId;
      if (!pid || m.has(pid)) continue;
      m.set(pid, {
        fichaId: row.ficha.id,
        custoUn: row.resultado.custoPorUnidade,
        margemPct: row.resultado.margemLiquidaPct ?? row.resultado.margemPct,
        fichaAtiva: row.ficha.ativo !== false,
      });
    }
    return m;
  }, [fichasQuery.data]);

  const mixPorProduto = useMemo(() => {
    const m = new Map<string, MixEstoqueVivo>();
    for (const mix of mixes) {
      if (!mix.produtoReferenciaId) continue;
      const atual = m.get(mix.produtoReferenciaId);
      if (!atual || (mix.ativo && !atual.ativo) ||
          (mix.ativo === atual.ativo && mix.componentes.length > atual.componentes.length)) {
        m.set(mix.produtoReferenciaId, mix);
      }
    }
    return m;
  }, [mixes]);

  const receitasQueUsam = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const mix of mixes) {
      for (const c of mix.componentes) {
        const lista = m.get(c.produtoId) ?? [];
        lista.push(mix.nome);
        m.set(c.produtoId, lista);
      }
    }
    return m;
  }, [mixes]);

  const opcoesIngrediente = useMemo(
    () =>
      produtos.map((p) => ({
        id: p.id,
        nome: p.sku?.trim() ? `${p.nome} (${p.sku.trim()})` : p.nome,
      })),
    [produtos],
  );

  const pendencias = useMemo(() => {
    let mixSemReceita = 0;
    let semCusto = 0;
    let semPreco = 0;
    for (const p of produtos) {
      if (ehProdutoMix(p) && !temReceitaAtiva(mixPorProduto.get(p.id))) mixSemReceita++;
      if (podeVerValores && fichasQuery.data && custoPorProduto.get(p.id)?.custoUn == null) semCusto++;
      if (numOuNull(p.precoBase) == null) semPreco++;
    }
    return { mixSemReceita, semCusto, semPreco };
  }, [produtos, mixPorProduto, custoPorProduto, fichasQuery.data, podeVerValores]);

  const mixesSemVinculo = useMemo(
    () => mixes.filter((m) => !m.produtoReferenciaId),
    [mixes],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        kicker="Comercial"
        title="Produtos"
        help={
          <>
            Cadastro único dos produtos da operação: classe, preço base, compra e receita dos mixes.{" "}
            <strong>Pedidos</strong> e <strong>Custos de produção</strong> apenas usam estes dados.
          </>
        }
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link href="/comercial/pedidos">Pedidos</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/custos-producao?tab=produtos">
                <Calculator className="mr-1 h-3.5 w-3.5" /> Custos de produção
              </Link>
            </Button>
          </>
        }
      />

      <Tabs value={aba} onValueChange={(v) => irPara({ aba: v as Aba })} className="space-y-4">
        <TabsList className="flex h-auto flex-wrap">
          <TabsTrigger value="produtos">
            Produtos da operação
            <Badge variant="secondary" className="ml-2 text-[10px]">
              {produtos.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="receitas">
            Receitas de mix
            {pendencias.mixSemReceita + mixesSemVinculo.length > 0 ? (
              <Badge variant="destructive" className="ml-2 text-[10px]">
                {pendencias.mixSemReceita + mixesSemVinculo.length}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="importar">Importar do Conta Azul</TabsTrigger>
        </TabsList>

        <TabsContent value="produtos">
          <ProdutosOperacaoTab
            produtos={produtos}
            carregando={produtosQuery.isLoading}
            selecionadoId={produtoSelecionadoId}
            onSelecionar={(id) => irPara({ produto: id })}
            mixPorProduto={mixPorProduto}
            custoPorProduto={custoPorProduto}
            custosDisponiveis={podeVerValores && !!fichasQuery.data}
            receitasQueUsam={receitasQueUsam}
            opcoesIngrediente={opcoesIngrediente}
            pendencias={pendencias}
            canEdit={canEdit}
            podeVerValores={podeVerValores}
            onIrImportar={() => irPara({ aba: "importar" })}
          />
        </TabsContent>

        <TabsContent value="receitas">
          <ReceitasTab
            produtos={produtos}
            mixes={mixes}
            carregando={mixesQuery.isLoading}
            mixPorProduto={mixPorProduto}
            opcoesIngrediente={opcoesIngrediente}
            canEdit={canEdit}
            onAbrirProduto={(id) => irPara({ aba: "produtos", produto: id })}
          />
        </TabsContent>

        <TabsContent value="importar">
          <ImportarContaAzulCard canEdit={canEdit} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ProdutosOperacaoTab({
  produtos,
  carregando,
  selecionadoId,
  onSelecionar,
  mixPorProduto,
  custoPorProduto,
  custosDisponiveis,
  receitasQueUsam,
  opcoesIngrediente,
  pendencias,
  canEdit,
  podeVerValores,
  onIrImportar,
}: {
  produtos: ProdutoOperacao[];
  carregando: boolean;
  selecionadoId: string | null;
  onSelecionar: (id: string | null) => void;
  mixPorProduto: Map<string, MixEstoqueVivo>;
  custoPorProduto: Map<string, CustoResumo>;
  custosDisponiveis: boolean;
  receitasQueUsam: Map<string, string[]>;
  opcoesIngrediente: Array<{ id: string; nome: string }>;
  pendencias: { mixSemReceita: number; semCusto: number; semPreco: number };
  canEdit: boolean;
  podeVerValores: boolean;
  onIrImportar: () => void;
}) {
  const [busca, setBusca] = useState("");
  const [classe, setClasse] = useState("todas");
  const [filtro, setFiltro] = useState<FiltroPendencia>("todos");

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return produtos.filter((p) => {
      if (
        q &&
        !p.nome.toLowerCase().includes(q) &&
        !(p.sku ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      if (classe !== "todas" && categoriaOperacaoDoProduto(p.nome, p.categoria) !== classe) return false;
      if (filtro === "mix_sem_receita") return ehProdutoMix(p) && !temReceitaAtiva(mixPorProduto.get(p.id));
      if (filtro === "sem_custo") return custosDisponiveis && custoPorProduto.get(p.id)?.custoUn == null;
      if (filtro === "sem_preco") return numOuNull(p.precoBase) == null;
      return true;
    });
  }, [produtos, busca, classe, filtro, mixPorProduto, custoPorProduto, custosDisponiveis]);

  const selecionado = selecionadoId ? produtos.find((p) => p.id === selecionadoId) ?? null : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(18rem,26rem)_1fr]">
      <Card className="self-start">
        <CardHeader className="space-y-3 pb-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-9 pl-8"
              placeholder="Buscar nome ou SKU…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              className="h-8 rounded-md border bg-background px-2 text-xs"
              value={classe}
              onChange={(e) => setClasse(e.target.value)}
            >
              <option value="todas">Todas as classes</option>
              {CATEGORIAS_OPERACAO.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              <option value={CATEGORIA_OPERACAO_OUTROS}>{CATEGORIA_OPERACAO_OUTROS}</option>
            </select>
            <select
              className="h-8 rounded-md border bg-background px-2 text-xs"
              value={filtro}
              onChange={(e) => setFiltro(e.target.value as FiltroPendencia)}
            >
              <option value="todos">Sem filtro</option>
              <option value="mix_sem_receita">Mix sem receita ({pendencias.mixSemReceita})</option>
              {custosDisponiveis && <option value="sem_custo">Sem custo ({pendencias.semCusto})</option>}
              <option value="sem_preco">Sem preço base ({pendencias.semPreco})</option>
            </select>
          </div>
        </CardHeader>
        <CardContent className="max-h-[70vh] space-y-1.5 overflow-y-auto p-3 pt-0">
          {carregando ? (
            <p className="text-sm text-muted-foreground">Carregando produtos…</p>
          ) : produtos.length === 0 ? (
            <div className="space-y-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              <p>Nenhum produto ativo na operação.</p>
              <Button size="sm" variant="outline" onClick={onIrImportar}>
                Importar do Conta Azul
              </Button>
            </div>
          ) : filtrados.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum produto com esses filtros.</p>
          ) : (
            filtrados.map((p) => {
              const mix = ehProdutoMix(p);
              const temReceita = mix ? temReceitaAtiva(mixPorProduto.get(p.id)) : mixPorProduto.has(p.id);
              const custo = custoPorProduto.get(p.id);
              const ativo = p.id === selecionadoId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelecionar(p.id)}
                  className={`w-full rounded-lg border px-3 py-2 text-left transition-colors hover:bg-muted/40 ${
                    ativo ? "border-primary bg-primary/5" : ""
                  }`}
                >
                  <p className="text-sm font-medium leading-snug">
                    {labelProdutoComPeso(p.nome, p.modoCompra, produtos)}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                    <span>{categoriaOperacaoDoProduto(p.nome, p.categoria)}</span>
                    {podeVerValores && <span>· {fmtMoney(numOuNull(p.precoBase))}</span>}
                    {mix && temReceita && (
                      <Badge variant="secondary" className="h-4 px-1 text-[10px] font-normal">
                        receita
                      </Badge>
                    )}
                    {mix && !temReceita && (
                      <Badge variant="destructive" className="h-4 px-1 text-[10px] font-normal">
                        sem receita
                      </Badge>
                    )}
                    {custosDisponiveis && custo?.custoUn != null && (
                      <Badge variant="outline" className="h-4 px-1 text-[10px] font-normal">
                        custo {fmtMoney(custo.custoUn)}
                      </Badge>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </CardContent>
      </Card>

      {selecionado ? (
        <ProdutoDetalhe
          key={selecionado.id}
          produto={selecionado}
          produtos={produtos}
          mix={mixPorProduto.get(selecionado.id) ?? null}
          custo={custoPorProduto.get(selecionado.id) ?? null}
          custosDisponiveis={custosDisponiveis}
          receitasQueUsam={receitasQueUsam.get(selecionado.id) ?? []}
          opcoesIngrediente={opcoesIngrediente}
          canEdit={canEdit}
          podeVerValores={podeVerValores}
          onDesativado={() => onSelecionar(null)}
        />
      ) : (
        <Card className="self-start">
          <CardContent className="p-6 text-sm text-muted-foreground">
            Selecione um produto na lista para ver e editar o cadastro. Tudo que for alterado aqui vale
            automaticamente em Pedidos, Estoque vivo e Custos de produção.
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ProdutoDetalhe({
  produto,
  produtos,
  mix,
  custo,
  custosDisponiveis,
  receitasQueUsam,
  opcoesIngrediente,
  canEdit,
  podeVerValores,
  onDesativado,
}: {
  produto: ProdutoOperacao;
  produtos: ProdutoOperacao[];
  mix: MixEstoqueVivo | null;
  custo: CustoResumo | null;
  custosDisponiveis: boolean;
  receitasQueUsam: string[];
  opcoesIngrediente: Array<{ id: string; nome: string }>;
  canEdit: boolean;
  podeVerValores: boolean;
  onDesativado: () => void;
}) {
  const utils = trpc.useUtils();
  const precoAtual = numOuNull(produto.precoBase);
  const fatorAtual = numOuNull(produto.fatorCompraUnidade);
  const rendAtual = numOuNull(produto.rendimentoPorKg);

  const margemSite = margemAvulsoPct(produto.margemSite);
  const precoSite = precoAvulsoSite(produto.precoBase, produto.margemSite);

  const [categoria, setCategoria] = useState(produto.categoria ?? "");
  const [modoCompra, setModoCompra] = useState<"UNIDADE" | "KG">(produto.modoCompra ?? "UNIDADE");
  const [fator, setFator] = useState(fatorAtual == null ? "" : String(fatorAtual));
  const [rendimento, setRendimento] = useState(rendAtual == null ? "" : String(rendAtual));
  const mixAtivoAtual = produto.mixAtivo === true;
  const [mixAtivo, setMixAtivo] = useState(mixAtivoAtual);

  useEffect(() => {
    setCategoria(produto.categoria ?? "");
    setModoCompra(produto.modoCompra ?? "UNIDADE");
    setFator(fatorAtual == null ? "" : String(fatorAtual));
    setRendimento(rendAtual == null ? "" : String(rendAtual));
    setMixAtivo(mixAtivoAtual);
  }, [produto.categoria, produto.modoCompra, fatorAtual, rendAtual, mixAtivoAtual]);

  const alterado =
    categoria !== (produto.categoria ?? "") ||
    modoCompra !== produto.modoCompra ||
    parseCampo(fator) !== fatorAtual ||
    parseCampo(rendimento) !== rendAtual ||
    mixAtivo !== mixAtivoAtual;

  const invalidar = async () => {
    await Promise.all([
      utils.comercial.pedidos.produtos.invalidate(),
      utils.comercial.pedidos.compras.invalidate(),
      utils.comercial.pedidos.catalogoContaAzul.invalidate(),
      utils.custosProducao.produtos.listarFichas.invalidate(),
      utils.custosProducao.produtos.listarProdutosComercial.invalidate(),
    ]);
  };

  const atualizar = trpc.comercial.pedidos.atualizarCadastroProduto.useMutation({
    onSuccess: async () => {
      toast.success("Cadastro salvo — vale em Pedidos, Estoque vivo e Custos.");
      await invalidar();
    },
    onError: (e) => toast.error(e.message),
  });

  const desativar = trpc.comercial.pedidos.excluirProduto.useMutation({
    onSuccess: async () => {
      toast.success("Produto desativado. Pode reativar em “Importar do Conta Azul”.");
      await invalidar();
      onDesativado();
    },
    onError: (e) => toast.error(e.message),
  });

  const salvar = () => {
    const fatorNum = parseCampo(fator);
    if (fator.trim() && (fatorNum == null || fatorNum <= 0)) {
      toast.error("Fator de compra deve ser maior que zero.");
      return;
    }
    const rendNum = parseCampo(rendimento);
    if (rendimento.trim() && (rendNum == null || rendNum <= 0)) {
      toast.error("Rendimento por kg deve ser maior que zero.");
      return;
    }
    atualizar.mutate({
      id: produto.id,
      categoria: categoria || null,
      modoCompra,
      fatorCompraUnidade: fatorNum,
      rendimentoPorKg: rendNum,
      mixAtivo,
    });
  };

  const classeEfetiva = categoriaOperacaoDoProduto(produto.nome, categoria || null);
  const peso = pesoDoProdutoComCatalogo(produto.nome, produto.modoCompra, produtos);
  const abrirReceita = new URLSearchParams(useSearch()).get("receita") === "1";
  const exigeMix = abrirReceita || ehProdutoMix({ nome: produto.nome, categoria: categoria || null });
  const mostrarReceita = exigeMix || !!mix;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="text-lg leading-snug">
                {labelProdutoComPeso(produto.nome, produto.modoCompra, produtos)}
                <TooltipInfo label="Cadastro do produto" text="Nome e SKU vêm do Conta Azul (sincronização). Os campos abaixo são da operação." />
              </CardTitle>
              <CardDescription className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                {produto.sku ? <span>SKU {produto.sku}</span> : null}
                {produto.statusContaAzul ? <span>Conta Azul: {produto.statusContaAzul}</span> : null}
                {peso ? <span>Peso: {peso}</span> : null}
                <span>Usado em {produto.usoPedidos ?? 0} item(ns) de pedido</span>
              </CardDescription>
            </div>
            {canEdit && (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                disabled={desativar.isPending}
                onClick={() => {
                  if (!window.confirm(`Desativar «${produto.nome}» na operação?`)) return;
                  desativar.mutate({ id: produto.id });
                }}
              >
                Desativar
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">Classe operacional</Label>
              <select
                disabled={!canEdit}
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
              >
                <option value="">Automática pelo nome ({categoriaOperacaoDoProduto(produto.nome, null)})</option>
                {CATEGORIAS_OPERACAO.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {categoria && classeEfetiva !== categoria ? (
                <p className="text-[11px] text-muted-foreground">Efetiva: {classeEfetiva}</p>
              ) : null}
            </div>
            {podeVerValores && (
              <div className="space-y-1">
                <Label
                  className="text-xs"
                  help="Para mudar, altere o valor de venda no Conta Azul e sincronize. Preço especial por cliente fica em Regras comerciais."
                >
                  Preço de venda (vem do Conta Azul)
                </Label>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-md border bg-muted/40 px-2 py-1.5">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Sistema / recorrente</p>
                    <p className="font-semibold tabular-nums">{fmtMoney(precoAtual)}</p>
                  </div>
                  <div className="rounded-md border bg-muted/40 px-2 py-1.5">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      Site avulso (margem {margemSite.toLocaleString("pt-BR")}%)
                    </p>
                    <p className="font-semibold tabular-nums">{fmtMoney(precoSite)}</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-lg border p-3">
            <p className="text-xs font-semibold">Compra (lista do Estoque vivo)</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs">Unidade de compra</Label>
                <select
                  disabled={!canEdit}
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={modoCompra}
                  onChange={(e) => setModoCompra(e.target.value as "UNIDADE" | "KG")}
                >
                  <option value="UNIDADE">Unidade</option>
                  <option value="KG">Kg</option>
                </select>
              </div>
              {modoCompra === "UNIDADE" ? (
                <div className="space-y-1">
                  <Label className="text-xs">Fator (un. compradas por un. vendida)</Label>
                  <Input
                    disabled={!canEdit}
                    inputMode="decimal"
                    className="h-9 tabular-nums"
                    placeholder="1"
                    value={fator}
                    onChange={(e) => setFator(e.target.value)}
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <Label className="text-xs">Rendimento (produtos por 1 kg)</Label>
                  <Input
                    disabled={!canEdit}
                    inputMode="decimal"
                    className="h-9 tabular-nums"
                    placeholder="8"
                    value={rendimento}
                    onChange={(e) => setRendimento(e.target.value)}
                  />
                </div>
              )}
              <div className="flex items-center gap-1 self-end pb-2 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={mixAtivo}
                    onChange={(e) => setMixAtivo(e.target.checked)}
                  />
                  Mix na compra
                </label>
                <TooltipInfo label="Mix na compra">
                  Cada variedade do mix folha leve soma sua parte do produto de referência.
                  Nos demais produtos, a compra recebe mais 34%.
                </TooltipInfo>
              </div>
            </div>
          </div>

          {canEdit && (
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={!alterado}
                onClick={() => {
                  setCategoria(produto.categoria ?? "");
                  setModoCompra(produto.modoCompra ?? "UNIDADE");
                  setFator(fatorAtual == null ? "" : String(fatorAtual));
                  setRendimento(rendAtual == null ? "" : String(rendAtual));
                  setMixAtivo(mixAtivoAtual);
                }}
              >
                Descartar
              </Button>
              <Button size="sm" disabled={!alterado || atualizar.isPending} onClick={salvar}>
                <Save className="mr-1 h-3.5 w-3.5" /> Salvar cadastro
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {mostrarReceita && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">
              Receita do mix
              <TooltipInfo label="Receita do mix">
                Informe os ingredientes e as gramas por unidade para calcular a quantidade a processar e o custo do mix pronto.
              </TooltipInfo>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ReceitaMixEditor
              mix={mix}
              exigeMix={exigeMix}
              iniciarEditando={abrirReceita}
              produtoReferenciaId={produto.id}
              produtoNomePadrao={produto.nome}
              produtosOpcoes={opcoesIngrediente.filter((o) => o.id !== produto.id)}
              canEdit={canEdit}
            />
          </CardContent>
        </Card>
      )}

      {receitasQueUsam.length > 0 && (
        <Card>
          <CardContent className="p-4 text-xs text-muted-foreground">
            Ingrediente em {receitasQueUsam.length} receita(s): {receitasQueUsam.join(", ")}.
          </CardContent>
        </Card>
      )}

      {podeVerValores && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-2">
            <div>
              <CardTitle className="text-sm">
                Custo e margem
                <TooltipInfo label="Custo e margem" text="Calculado em Custos de produção (insumos, processo e mão de obra). Somente leitura aqui." />
              </CardTitle>
            </div>
            <Button size="sm" variant="outline" asChild>
              <Link href={`/custos-producao?tab=produtos&produto=${produto.id}`}>
                <ExternalLink className="mr-1 h-3.5 w-3.5" /> Abrir em Custos
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="text-sm">
            {!custosDisponiveis ? (
              <p className="text-xs text-muted-foreground">Custos indisponíveis para o seu perfil/projeto.</p>
            ) : custo ? (
              <div className="flex flex-wrap gap-2">
                <span className="rounded-lg border px-3 py-1.5">
                  <span className="text-muted-foreground">Custo/un · </span>
                  <strong>{fmtMoney(custo.custoUn)}</strong>
                </span>
                <span className="rounded-lg border px-3 py-1.5">
                  <span className="text-muted-foreground">Venda · </span>
                  <strong>{fmtMoney(precoAtual)}</strong>
                </span>
                <span className="rounded-lg border px-3 py-1.5">
                  <span className="text-muted-foreground">Margem líquida · </span>
                  <strong>{custo.margemPct != null ? `${custo.margemPct.toFixed(1)}%` : "—"}</strong>
                </span>
                {!custo.fichaAtiva && (
                  <Badge variant="outline" className="self-center">
                    ficha inativa
                  </Badge>
                )}
              </div>
            ) : (
              <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" /> Ainda sem ficha de custo para este produto.
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ReceitasTab({
  produtos,
  mixes,
  carregando,
  mixPorProduto,
  opcoesIngrediente,
  canEdit,
  onAbrirProduto,
}: {
  produtos: ProdutoOperacao[];
  mixes: MixEstoqueVivo[];
  carregando: boolean;
  mixPorProduto: Map<string, MixEstoqueVivo>;
  opcoesIngrediente: Array<{ id: string; nome: string }>;
  canEdit: boolean;
  onAbrirProduto: (id: string) => void;
}) {
  const [novaAberta, setNovaAberta] = useState(false);
  const [expandida, setExpandida] = useState<string | null>(null);

  const mixesSemReceita = useMemo(
    () => produtos.filter((p) => ehProdutoMix(p) && !temReceitaAtiva(mixPorProduto.get(p.id))),
    [produtos, mixPorProduto],
  );
  const semVinculo = mixes.filter((m) => !m.produtoReferenciaId);
  const vinculadas = mixes.filter((m) => m.produtoReferenciaId);

  return (
    <div className="space-y-4">
      {mixesSemReceita.length > 0 && (
        <Card className="border-amber-300 dark:border-amber-800">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <AlertTriangle className="h-4 w-4 text-amber-600" /> Mixes sem receita ({mixesSemReceita.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Sem receita, o Estoque vivo não calcula os kg a processar e Custos não sabe a matéria-prima.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {mixesSemReceita.map((p) => (
              <Button key={p.id} size="sm" variant="outline" className="h-7 text-xs" onClick={() => onAbrirProduto(p.id)}>
                {p.nome}
              </Button>
            ))}
          </CardContent>
        </Card>
      )}

      {semVinculo.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">
              Receitas sem produto vinculado ({semVinculo.length})
              <TooltipInfo label="Receitas sem produto vinculado" text="Casam com o pedido só pelo nome. Vincule ao produto vendido para entrarem no custo." />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {semVinculo.map((m) => (
              <div key={m.id} className="rounded-lg border p-3">
                <ReceitaMixEditor
                  mix={m}
                  produtoReferenciaId={null}
                  permitirTrocarProduto
                  produtosOpcoes={opcoesIngrediente}
                  canEdit={canEdit}
                />
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-2">
          <CardTitle className="text-sm">Receitas por produto ({vinculadas.length})</CardTitle>
          {canEdit && !novaAberta && (
            <Button size="sm" variant="outline" onClick={() => setNovaAberta(true)}>
              <Plus className="mr-1 h-3.5 w-3.5" /> Nova receita
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-2">
          {novaAberta && (
            <div className="rounded-lg border border-primary/40 p-3">
              <ReceitaMixEditor
                mix={null}
                produtoReferenciaId={null}
                permitirTrocarProduto
                produtosOpcoes={opcoesIngrediente}
                canEdit={canEdit}
                iniciarEditando
                onSalvo={() => setNovaAberta(false)}
              />
              <Button size="sm" variant="ghost" className="mt-2 h-7 text-xs" onClick={() => setNovaAberta(false)}>
                Fechar
              </Button>
            </div>
          )}
          {carregando ? (
            <p className="text-sm text-muted-foreground">Carregando receitas…</p>
          ) : vinculadas.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma receita vinculada a produto.</p>
          ) : (
            vinculadas.map((m) => {
              const aberta = expandida === m.id;
              const total = m.componentes.reduce((s, c) => s + c.quantidade, 0);
              return (
                <div key={m.id} className={`rounded-lg border ${aberta ? "border-primary/40" : ""}`}>
                  <button
                    type="button"
                    className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left hover:bg-muted/30"
                    onClick={() => setExpandida(aberta ? null : m.id)}
                  >
                    <span className="text-sm font-medium">{m.nome}</span>
                    <span className="text-xs text-muted-foreground">
                      {m.produtoReferenciaNome ?? "—"} · {m.componentes.length} ingrediente(s) ·{" "}
                      {total.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} g
                      {m.perdaPercentual > 0 ? ` · perda ${m.perdaPercentual}%` : ""}
                    </span>
                  </button>
                  {aberta && (
                    <div className="space-y-2 border-t p-3">
                      <ReceitaMixEditor
                        mix={m}
                        produtoReferenciaId={m.produtoReferenciaId}
                        permitirTrocarProduto
                        produtosOpcoes={opcoesIngrediente}
                        canEdit={canEdit}
                      />
                      {m.produtoReferenciaId && (
                        <Button
                          size="sm"
                          variant="link"
                          className="h-auto p-0 text-xs"
                          onClick={() => onAbrirProduto(m.produtoReferenciaId!)}
                        >
                          Abrir cadastro do produto
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default Produtos;
