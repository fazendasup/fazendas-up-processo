import { useEffect, useRef, useState } from "react";
import { Copy, Download, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../server/routers";
import { margemDigitada, margemLiquidaNoPreco, precoComMargemIndividual } from "@shared/custosPrecoContaAzul";
import { baixarPdfTabelaClientes, linhasSelecionadasParaExportacao, montarExportacaoTabelaClientes, textoTabelaClientes } from "@/lib/tabelaValoresClientes";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { TooltipInfo } from "@/components/ui/TooltipInfo";

type Fichas = inferRouterOutputs<AppRouter>["custosProducao"]["produtos"]["listarFichas"];
type Proposta = {
  fichaId: number;
  produtoId: string;
  contaAzulId: string;
  produto: string;
  margemPct: number;
  personalizada: boolean;
  novo: number;
};
type Revisao = Proposta & { anterior?: number; erro?: string; resultado?: string };
const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const moeda = (centavos: number) => reais.format(centavos / 100);
const percentual = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const percentualAtual = (n: number) =>
  `${n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const mensagem = (e: unknown) => e instanceof Error ? e.message : "Falha ao acessar o Conta Azul.";

function CampoMargem({ valor, rotulo, placeholder, alterar, invalido }: {
  valor: string; rotulo: string; placeholder?: string; alterar: (v: string) => void; invalido: boolean;
}) {
  return (
    <span className="relative block w-24">
      <Input aria-label={rotulo} inputMode="decimal" value={valor} placeholder={placeholder}
        onChange={e => alterar(e.target.value)} aria-invalid={invalido}
        className={`h-8 pr-7 text-right tabular-nums ${valor && placeholder != null ? "border-primary bg-primary/5 font-medium" : ""}`} />
      <span className="pointer-events-none absolute right-2 top-1.5 text-sm text-muted-foreground">%</span>
    </span>
  );
}

export function TabelaPrecosContaAzul({ fichas, individualId }: {
  fichas: Fichas; individualId: number | null;
}) {
  const utils = trpc.useUtils();
  const api = trpc.custosProducao.produtos;
  const margens = api.margensContaAzul.useQuery(undefined, { retry: false });
  const permitido = margens.data != null && !margens.isError;
  const consultar = api.consultarPrecoContaAzul.useMutation({ retry: false });
  const atualizar = api.atualizarPrecoContaAzul.useMutation({ retry: false });
  const [geral, setGeral] = useState("20");
  const [individuais, setIndividuais] = useState<Record<number, string>>({});
  const [selecao, setSelecao] = useState<number[]>([]);
  const [revisao, setRevisao] = useState<Revisao[]>([]);
  const [fase, setFase] = useState<"consulta" | "revisao" | "envio" | "fim">("revisao");
  const rodada = useRef(0);
  const enviando = useRef(false);
  useEffect(() => () => { rodada.current++; }, []);

  const unico = individualId != null;
  const linhas = fichas.filter(({ ficha }) => ficha.ativo && (!unico || ficha.id === individualId))
    .map(({ ficha, produtoComercial: produto, resultado }) => {
      const salva = produto && margens.data?.[produto.id];
      const valor = individuais[ficha.id] ?? (salva == null ? "" : percentual(salva));
      const { margemPct, personalizada, centavos } = precoComMargemIndividual(resultado, geral, valor);
      const incompleto = !resultado.custoPorUnidade || !resultado.deducoesVenda || resultado.alertas.length > 0;
      const margemAtualPct = margemLiquidaNoPreco(resultado, produto?.precoBase)
        ?? resultado.margemLiquidaPct
        ?? resultado.margemPct;
      const proposta: Proposta | null = produto?.contaAzulProdutoId && produto.ativo && produto.importadoOperacao &&
        margemPct != null && centavos != null ? {
          fichaId: ficha.id, produtoId: produto.id, contaAzulId: produto.contaAzulProdutoId,
          produto: ficha.nome, novo: centavos, personalizada, margemPct,
        } : null;
      return { ficha, produto, valor, centavos, proposta, incompleto, margemAtualPct };
    });
  const propostas = linhas.flatMap(l => l.proposta ? [l.proposta] : []);
  const escolhidas = propostas.filter(p => selecao.includes(p.fichaId));
  const exportaveis = linhas.filter(l => l.centavos != null);
  const exportacao = montarExportacaoTabelaClientes(
    linhasSelecionadasParaExportacao(
      linhas.map(l => ({ id: l.ficha.id, item: l.ficha.nome, centavos: l.centavos })),
      selecao,
    ),
  );
  const podeExportar = !margens.isLoading && selecao.length > 0 && exportacao.rows.length > 0;
  const prontos = revisao.filter(r => r.anterior != null && !r.erro);
  const emEnvio = fase === "envio";

  function alterarLinha(id: number, patch: Partial<Revisao>) {
    setRevisao(lista => lista.map(r => r.fichaId === id ? { ...r, ...patch } : r));
  }

  async function revisar(itens: Proposta[]) {
    if (!permitido || !itens.length || enviando.current) return;
    const execucao = ++rodada.current;
    setFase("consulta");
    setRevisao(itens);
    for (const item of itens) {
      if (execucao !== rodada.current) return;
      try {
        const { fichaId, produtoId, contaAzulId } = item;
        const anterior = await consultar.mutateAsync({ fichaId, produtoId, contaAzulId });
        if (execucao === rodada.current) alterarLinha(fichaId, { anterior });
      } catch (e) {
        if (execucao === rodada.current) alterarLinha(item.fichaId, { erro: mensagem(e) });
      }
    }
    if (execucao === rodada.current) setFase("revisao");
  }

  async function confirmar() {
    if (fase !== "revisao" || enviando.current || !prontos.length || !permitido) return;
    const execucao = rodada.current;
    enviando.current = true;
    setFase("envio");
    try {
      for (const item of prontos) {
        if (execucao !== rodada.current) break;
        try {
          const { fichaId, produtoId, contaAzulId, margemPct, personalizada, novo } = item;
          const res = await atualizar.mutateAsync({
            fichaId, produtoId, contaAzulId, margemPct, personalizada, novo, anterior: item.anterior!,
          });
          alterarLinha(fichaId, { resultado: res.alterado ? "Atualizado" : "Preço mantido" });
          setSelecao(ids => ids.filter(id => id !== fichaId));
        } catch (e) {
          alterarLinha(item.fichaId, { erro: mensagem(e) });
        }
      }
    } finally {
      enviando.current = false;
      setFase("fim");
      void Promise.all([
        utils.custosProducao.produtos.listarFichas.invalidate(),
        utils.custosProducao.produtos.listarProdutosComercial.invalidate(),
        utils.custosProducao.produtos.margensContaAzul.invalidate(),
        utils.comercial.pedidos.produtos.invalidate(),
      ]);
    }
  }

  if (unico && (!permitido || !linhas.length)) return null;
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3 pb-2">
        <CardTitle className="text-base">
          {unico ? "Preço no Conta Azul" : "Tabela de valores para clientes"}
          <TooltipInfo label="Margem líquida" text="Margem atual é a margem líquida do preço-base de hoje, depois de imposto e taxa. A margem individual substitui a geral na meta usada para o valor cliente. Apague o campo para voltar à geral. O preço é arredondado para cima no centavo. A margem individual fica salva após a confirmação. Marque os produtos do cliente e exporte: o PDF leva só o nome do item e o valor final, sem a margem. Nas alfaces, o 100g não vai no arquivo." />
        </CardTitle>
        {!unico && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm font-medium">
              Margem geral
              <CampoMargem valor={geral} rotulo="Margem geral" alterar={setGeral} invalido={margemDigitada(geral) == null} />
            </label>
            <Button size="sm" variant="outline" disabled={!podeExportar} onClick={async () => {
              try {
                await navigator.clipboard.writeText(textoTabelaClientes(exportacao));
                toast.success(`Tabela copiada com ${exportacao.rows.length} ${exportacao.rows.length === 1 ? "item" : "itens"}.`);
              } catch { toast.error("Não foi possível copiar a tabela."); }
            }}>
              <Copy className="size-4" /> Copiar{selecao.length ? ` (${exportacao.rows.length})` : ""}
            </Button>
            <Button size="sm" variant="outline" disabled={!podeExportar} onClick={() => {
              try {
                baixarPdfTabelaClientes(exportacao);
                toast.success(exportacao.omitidas
                  ? `Arquivo exportado. ${exportacao.omitidas} ${exportacao.omitidas === 1 ? "item ficou" : "itens ficaram"} de fora por falta de valor final.`
                  : `Arquivo exportado com ${exportacao.rows.length} ${exportacao.rows.length === 1 ? "item" : "itens"}.`);
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Não foi possível exportar o arquivo.");
              }
            }}>
              <Download className="size-4" /> Exportar{selecao.length ? ` (${exportacao.rows.length})` : ""}
            </Button>
            {permitido && (
              <Button size="sm" disabled={!escolhidas.length || escolhidas.length !== selecao.length}
                onClick={() => void revisar(escolhidas)}>
                Atualizar no Conta Azul ({escolhidas.length})
              </Button>
            )}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-2">
        {unico && <p className="text-xs text-muted-foreground">Cálculo pela ficha salva. Salve as alterações da simulação antes de publicar.</p>}
        {margens.isError && <Button size="sm" variant="outline" onClick={() => void margens.refetch()}>Tentar carregar margens do Conta Azul</Button>}
        {!unico && (
          <p className="text-xs text-muted-foreground">
            Marque os produtos deste cliente. Exportar e copiar levam só os selecionados.
          </p>
        )}
        {!unico && permitido && escolhidas.length !== selecao.length && (
          <p role="alert" className="text-sm text-destructive">
            Há produtos selecionados sem vínculo válido no Conta Azul. A exportação continua disponível.{" "}
            <button type="button" className="underline" onClick={() => setSelecao(escolhidas.map(p => p.fichaId))}>
              Manter só os do Conta Azul
            </button>
          </p>
        )}
        {!linhas.length ? <p className="py-4 text-sm text-muted-foreground">Nenhuma ficha ativa.</p> : (
          <div className="divide-y">
            <div className="flex items-center gap-3 py-2 text-xs font-medium text-muted-foreground">
              {!unico && (
                <Checkbox aria-label="Selecionar todos os produtos com valor" disabled={!exportaveis.length && !selecao.length}
                  checked={exportaveis.length > 0 && exportaveis.every(l => selecao.includes(l.ficha.id))}
                  onCheckedChange={v => setSelecao(v ? exportaveis.map(l => l.ficha.id) : [])} />
              )}
              <span className="flex-1">Produto</span>
              <span className="hidden w-24 text-right md:block">Preço-base</span>
              <span className="hidden w-24 text-right md:block">Margem atual</span>
              <span className="hidden w-28 text-right md:block">Meta</span>
              <span className="hidden w-24 text-right md:block">Valor cliente</span>
              {permitido && <span className="hidden w-28 text-right md:block">Conta Azul</span>}
            </div>
            {linhas.map(({ ficha, produto, centavos, valor, proposta, incompleto, margemAtualPct }) => {
              const selecionado = selecao.includes(ficha.id);
              const alterar = (v: string) => setIndividuais(m => ({ ...m, [ficha.id]: v }));
              return (
                <div key={ficha.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 text-sm tabular-nums">
                  {!unico && (
                    <Checkbox aria-label={`Selecionar ${ficha.nome}`} checked={selecionado}
                      disabled={centavos == null && !selecionado}
                      onCheckedChange={v => setSelecao(ids => v ? [...ids, ficha.id] : ids.filter(id => id !== ficha.id))} />
                  )}
                  <div className="min-w-0 flex-1 basis-4/5 md:basis-0">
                    <span className="font-medium">{ficha.nome}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{ficha.unidadeVenda}</span>
                    {incompleto ? <p className="text-xs text-muted-foreground">Complete a ficha de custo.</p>
                      : centavos == null ? <p className="text-xs text-destructive">Margem inválida ou inviável com o imposto atual.</p>
                      : permitido && !proposta && <p className="text-xs text-muted-foreground">Sem vínculo ativo com o Conta Azul.</p>}
                  </div>
                  <div className="w-24 md:text-right">
                    <span className="block text-xs text-muted-foreground md:hidden">Base</span>
                    {produto?.precoBase == null ? "—" : reais.format(produto.precoBase)}
                  </div>
                  <div className="w-24 md:text-right">
                    <span className="block text-xs text-muted-foreground md:hidden">Margem atual</span>
                    {margemAtualPct == null ? "—" : (
                      <span className={margemAtualPct < 0 ? "text-destructive" : ""}>{percentualAtual(margemAtualPct)}</span>
                    )}
                  </div>
                  <div className="flex w-28 flex-col items-end gap-0.5">
                    <span className="block text-xs text-muted-foreground md:hidden">Meta</span>
                    <div className="flex items-center justify-end gap-1">
                      {valor && <button type="button" aria-label={`Usar margem geral em ${ficha.nome}`}
                        title="Usar margem geral" className="rounded text-muted-foreground hover:text-foreground" onClick={() => alterar("")}>
                        <RotateCcw className="size-3.5" />
                      </button>}
                      <CampoMargem rotulo={`Margem meta de ${ficha.nome}`} valor={valor} placeholder={geral}
                        alterar={alterar} invalido={!incompleto && centavos == null} />
                    </div>
                  </div>
                  <div className="ml-auto w-24 text-right font-semibold">
                    <span className="block text-xs font-normal text-muted-foreground md:hidden">Novo preço</span>
                    {centavos == null ? "—" : moeda(centavos)}
                  </div>
                  {permitido && <Button variant={unico ? "default" : "outline"} size="sm" className="ml-auto w-28"
                    aria-label={`Atualizar preço de ${ficha.nome} no Conta Azul`} disabled={!proposta}
                    onClick={() => proposta && void revisar([proposta])}>Atualizar preço</Button>}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
      <Dialog open={revisao.length > 0} onOpenChange={aberto => {
        if (!aberto && !enviando.current) { rodada.current++; setRevisao([]); }
      }}>
        <DialogContent className="max-h-[90dvh] sm:max-w-2xl" showCloseButton={!emEnvio}>
          <DialogHeader>
            <DialogTitle>{fase === "fim" ? "Resultado da atualização" : "Revisar preços no Conta Azul"}</DialogTitle>
            <DialogDescription>
              Altera o preço-base de venda e pode afetar a loja. Preços especiais de clientes e pedidos anteriores são preservados.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[50dvh] divide-y overflow-y-auto">
            {revisao.map(r => (
              <div key={r.fichaId} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-44">
                  <p className="font-medium">{r.produto}</p>
                  <p className="text-xs text-muted-foreground">Margem {r.personalizada ? "individual" : "geral"}: {percentual(r.margemPct)}%</p>
                </div>
                {r.anterior != null && <span className="tabular-nums">
                  {moeda(r.anterior)} → <strong>{moeda(r.novo)}</strong>
                  {r.novo < r.anterior && <span className="ml-2 text-amber-700 dark:text-amber-400">Redução</span>}
                </span>}
                {r.erro ? <p role="alert" className="w-full text-xs text-destructive">{r.erro}</p>
                  : r.resultado && <span className="text-xs text-emerald-700 dark:text-emerald-400">{r.resultado}</span>}
              </div>
            ))}
          </div>
          <DialogFooter>
            <span role="status" className="mr-auto self-center text-sm text-muted-foreground">
              {fase === "consulta" && `Consultando preços… ${revisao.filter(r => r.anterior != null || r.erro).length}/${revisao.length}`}
              {emEnvio && `Atualizando… ${revisao.filter(r => r.resultado || r.erro).length}/${revisao.length}`}
              {fase === "fim" && `${revisao.filter(r => r.resultado).length} de ${revisao.length} confirmados`}
              {fase === "revisao" && revisao.length > prontos.length && "Itens com erro não serão enviados."}
            </span>
            {emEnvio ? <Button variant="outline" onClick={() => { rodada.current++; }}>Parar após este produto</Button> :
              <Button variant="outline" onClick={() => { rodada.current++; setRevisao([]); }}>
                {fase === "fim" ? "Fechar" : "Cancelar"}
              </Button>}
            {fase === "revisao" && <Button disabled={!prontos.length} onClick={() => void confirmar()}>
              Confirmar atualização ({prontos.length})
            </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
