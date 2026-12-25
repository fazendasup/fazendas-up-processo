import { TooltipInfo } from "@/components/ui/TooltipInfo";
import { toast } from "sonner";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../server/routers";
import { trpc } from "@/lib/trpc";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Saidas = inferRouterOutputs<AppRouter>["custosProducao"]["insumos"];
export type ReceitaMixLinha = Saidas["receitasMix"][number];
type InsumoOpcao = Pick<Saidas["listar"][number], "id" | "nome" | "preco" | "modoCompra">;

const fmtMoney = (n: number | null | undefined) =>
  n == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);
const fmtG = (n: number) => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(n);

const AUTO = "__auto__";
const NENHUM = "__nenhum__";

/**
 * Custo da receita do mix: insumo (preço) de cada ingrediente. Ingredientes e
 * gramas são editados no cadastro do produto (`/comercial/produtos`).
 */
export function ReceitaMixInsumos({
  receita,
  insumos,
}: {
  receita: ReceitaMixLinha | null;
  insumos: InsumoOpcao[];
}) {
  const utils = trpc.useUtils();

  const definir = trpc.custosProducao.insumos.definirInsumoComponente.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.custosProducao.insumos.receitasMix.invalidate(),
        utils.custosProducao.produtos.listarFichas.invalidate(),
      ]);
    },
    onError: (e) => toast.error(e.message),
  });

  if (!receita) return null;

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item da receita</TableHead>
              <TableHead className="text-right w-20">Gramas</TableHead>
              <TableHead className="w-[17rem]">
                Insumo (preço)
                <TooltipInfo label="Insumo (preço)">
                  A escolha do insumo de cada ingrediente vale para todos os mixes que usam esse item. Insumo comprado por unidade precisa do kg por unidade preenchido na aba Insumos.
                </TooltipInfo>
              </TableHead>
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
    </div>
  );
}
