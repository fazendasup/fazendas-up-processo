import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Percent } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

const fmtMoney = (n: number | null | undefined, casas = 2) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
        minimumFractionDigits: casas,
        maximumFractionDigits: casas,
      }).format(n);

function parseNum(v: string): number | null {
  const s = v.trim().replace(/\./g, "").replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const fmtInput = (n: number) => String(n).replace(".", ",");

/** Imposto e taxa de cobrança: entram na margem líquida de cada ficha, não no custo de produção. */
export function CustosDeducoesVendaCard() {
  const utils = trpc.useUtils();
  const query = trpc.custosProducao.produtos.deducoesVenda.useQuery(undefined, { staleTime: 30_000 });
  const salvar = trpc.custosProducao.produtos.salvarDeducoesVenda.useMutation({
    onSuccess: async () => {
      toast.success("Imposto e taxa de cobrança salvos — fichas recalculadas.");
      await Promise.all([
        utils.custosProducao.produtos.deducoesVenda.invalidate(),
        utils.custosProducao.produtos.listarFichas.invalidate(),
      ]);
    },
    onError: (e) => toast.error(e.message),
  });

  const [imposto, setImposto] = useState("6");
  const [taxa, setTaxa] = useState("2,19");
  const [pctBoleto, setPctBoleto] = useState("100");
  const [automatico, setAutomatico] = useState(true);
  const [unidadesManual, setUnidadesManual] = useState("");

  const dados = query.data;
  useEffect(() => {
    if (!dados) return;
    setImposto(fmtInput(dados.config.impostoPct));
    setTaxa(fmtInput(dados.config.taxaBoletoReais));
    setPctBoleto(fmtInput(dados.config.pctVendasBoleto));
    setAutomatico(dados.config.unidadesModo === "auto");
    setUnidadesManual(dados.config.unidadesPorVendaManual != null ? fmtInput(dados.config.unidadesPorVendaManual) : "");
  }, [dados]);

  const impostoNum = parseNum(imposto);
  const taxaNum = parseNum(taxa);
  const pctNum = parseNum(pctBoleto);
  const manualNum = parseNum(unidadesManual);
  const valido =
    impostoNum != null && impostoNum >= 0 && impostoNum <= 60 &&
    taxaNum != null && taxaNum >= 0 &&
    pctNum != null && pctNum >= 0 && pctNum <= 100 &&
    (automatico || (manualNum != null && manualNum > 0));

  const unidadesEfetivas = automatico
    ? (dados?.media.unidadesPorVenda ?? dados?.unidadesPorVenda ?? null)
    : manualNum;
  const taxaPorUn =
    taxaNum != null && pctNum != null && unidadesEfetivas != null && unidadesEfetivas > 0
      ? (taxaNum * (pctNum / 100)) / unidadesEfetivas
      : null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Percent className="h-4 w-4" />
          Imposto e taxa de cobrança
        </CardTitle>
        <CardDescription>
          Entram na <strong>margem líquida</strong> de cada ficha e no preço sugerido. O imposto é um percentual
          do preço de venda; o boleto é rateado pelas unidades de cada venda.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="ded-imposto">Imposto sobre a venda (%)</Label>
            <Input id="ded-imposto" inputMode="decimal" value={imposto} onChange={(e) => setImposto(e.target.value)} />
            <p className="text-[11px] text-muted-foreground">Simples Nacional.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ded-taxa">Taxa por boleto (R$)</Label>
            <Input id="ded-taxa" inputMode="decimal" value={taxa} onChange={(e) => setTaxa(e.target.value)} />
            <p className="text-[11px] text-muted-foreground">Cobrada uma vez por venda.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ded-pct">Vendas pagas em boleto (%)</Label>
            <Input id="ded-pct" inputMode="decimal" value={pctBoleto} onChange={(e) => setPctBoleto(e.target.value)} />
            <p className="text-[11px] text-muted-foreground">100 = toda venda gera boleto.</p>
          </div>
        </div>

        <div className="rounded-lg border p-3 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Unidades por venda (rateio do boleto)</p>
              <p className="text-xs text-muted-foreground">
                {automatico
                  ? dados?.media.unidadesPorVenda != null
                    ? `Média real dos últimos ${dados.media.dias} dias: ${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(dados.media.unidadesPorVenda)} unidades por venda (${dados.media.vendas} vendas).`
                    : "Sem vendas suficientes no período; usando valor padrão."
                  : "Valor fixo informado por você."}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Switch checked={automatico} onCheckedChange={setAutomatico} />
              <Label className="font-normal text-sm">{automatico ? "Média automática" : "Manual"}</Label>
            </div>
          </div>
          {!automatico && (
            <div className="max-w-[12rem] space-y-1">
              <Label htmlFor="ded-un">Unidades por venda</Label>
              <Input id="ded-un" inputMode="decimal" value={unidadesManual} onChange={(e) => setUnidadesManual(e.target.value)} />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Cada unidade vendida carrega{" "}
            <strong className="text-foreground">{fmtMoney(taxaPorUn, 3)}</strong> de taxa de cobrança e{" "}
            <strong className="text-foreground">{impostoNum != null ? `${fmtInput(impostoNum)}%` : "—"}</strong> do
            preço em imposto.
          </p>
          <Button
            size="sm"
            disabled={!valido || salvar.isPending}
            onClick={() =>
              salvar.mutate({
                impostoPct: impostoNum!,
                taxaBoletoReais: taxaNum!,
                pctVendasBoleto: pctNum!,
                unidadesModo: automatico ? "auto" : "manual",
                unidadesPorVendaManual: automatico ? null : manualNum,
              })
            }
          >
            {salvar.isPending ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
