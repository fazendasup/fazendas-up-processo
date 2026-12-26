import type { ResultadoCustoProduto } from "@shared/custosProduto";
import { centavosParaManterMargem } from "@shared/custosPrecoContaAzul";
import { TooltipInfo } from "@/components/ui/TooltipInfo";

type Resultado = Pick<ResultadoCustoProduto,
  "precosVendaPorMargem" | "referenciaCompra" | "precoVendaReferencia" | "unidadeVenda"
>;

const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const vendaSugerida = (preco: number) => reais.format(centavosParaManterMargem(preco) / 100);

export function MargensProduto({ resultado, compacto = false }: { resultado: Resultado; compacto?: boolean }) {
  const { precosVendaPorMargem: metas, referenciaCompra: compra, precoVendaReferencia: venda } = resultado;
  if (!metas?.length) return compacto ? <span className="text-muted-foreground">—</span> : null;

  const material = compra?.base === "material";
  const unidade = material ? (resultado.unidadeVenda === "kg" ? "kg" : "un") : compra?.base === "kg" ? "kg" : "un";
  const rotulo = material ? "MP total" : "Compra";
  const temVenda = venda != null && venda > 0;
  const teto = (valor: number | null) => {
    if (valor == null) return "—";
    if (valor === 0) return <span className="text-destructive">Inviável</span>;
    return reais.format(valor);
  };

  if (compacto) {
    return (
      <table className="w-full text-right text-xs tabular-nums">
        <thead className="text-muted-foreground">
          <tr>
            <th scope="col" className="text-left font-normal">Meta</th>
            <th scope="col" className="font-normal">Venda</th>
            <th scope="col" className="font-normal">{rotulo} máx.{compra && `/${unidade}`}</th>
          </tr>
        </thead>
        <tbody>
          {metas.map((p) => (
            <tr key={p.margemPct}>
              <th scope="row" className="text-left font-medium">{p.margemPct}%</th>
              <td>{vendaSugerida(p.precoVenda)}</td>
              <td className="font-medium">{teto(p.precoCompraMaximo)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  return (
    <section className="rounded-lg border bg-background/60 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="flex items-center gap-1 text-sm font-medium">
          Preços por margem líquida
          <TooltipInfo label="Preços por margem líquida">
            A venda sugerida mantém o custo atual. O limite de compra mantém o preço de venda de referência,
            considerando perdas, processamento, logística, imposto e taxa de cobrança.
            {material && " O limite é do conjunto de matérias-primas por unidade vendida, não de cada ingrediente."}
            {" "}Inviável indica que nem uma compra de R$ 0,01 atinge a meta.
          </TooltipInfo>
        </h3>
        <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums">
          {temVenda && <span>Venda de referência: {reais.format(venda)}</span>}
          {compra && <span>{rotulo} atual: {reais.format(compra.precoAtual)}/{unidade}</span>}
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {metas.map((p) => (
          <div key={p.margemPct} className="rounded-md bg-muted/40 px-3 py-2 tabular-nums">
            <p className="mb-1 font-semibold">Margem {p.margemPct}%</p>
            <dl className="space-y-1 text-xs">
              <div className="flex flex-wrap justify-between gap-x-2">
                <dt className="text-muted-foreground">Venda sugerida</dt>
                <dd className="font-medium">{vendaSugerida(p.precoVenda)}</dd>
              </div>
              {p.precoCompraMaximo != null && (
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <dt>{material ? "MP total até" : "Comprar até"}</dt>
                  <dd className="font-semibold text-emerald-800 dark:text-emerald-300">
                    {teto(p.precoCompraMaximo)}{p.precoCompraMaximo > 0 && `/${unidade}`}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        ))}
      </div>
      {(!temVenda || !compra) && (
        <p className="mt-2 text-xs text-muted-foreground">
          {!temVenda ? "Informe a venda de referência para calcular o limite de compra."
            : "Complete os dados da matéria-prima e do peso para calcular o limite de compra."}
        </p>
      )}
    </section>
  );
}
