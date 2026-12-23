import { useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, Loader2, RefreshCw, Search } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { InadimplenciaClienteBadge } from "@/components/comercial/InadimplenciaClienteBadge";

type Filtro = "todos" | "com_pedidos_semana";

function fmtMoney(v: number | null | undefined) {
  if (v == null) return "—";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtDataBr(iso: string | Date | null | undefined) {
  if (!iso) return "—";
  const d = typeof iso === "string" ? new Date(`${iso.slice(0, 10)}T12:00:00`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR");
}

function fmtDiaSemana(data: string | Date) {
  const d = new Date(data);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
}

/** Clientes inadimplentes (Conta Azul, após 2 dias úteis de carência) cruzados com os pedidos da semana. */
export function PedidosInadimplentesPanel({
  dia,
  semanaRotulo,
  podeVerValores,
}: {
  /** YYYY-MM-DD: a semana (seg–dom) que contém este dia é a usada no filtro. */
  dia: string;
  semanaRotulo: string;
  podeVerValores: boolean;
}) {
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [busca, setBusca] = useState("");

  const query = trpc.comercial.pedidos.inadimplentesLista.useQuery(
    { dia },
    { staleTime: 60_000, retry: false },
  );
  const utils = trpc.useUtils();
  const [atualizando, setAtualizando] = useState(false);

  async function forcarAtualizacao() {
    setAtualizando(true);
    try {
      await utils.comercial.pedidos.inadimplentesLista.fetch({ dia, forcarAtualizacao: true });
      await query.refetch();
    } finally {
      setAtualizando(false);
    }
  }

  const clientes = query.data?.clientes ?? [];
  const carencia = query.data?.carenciaDiasUteis ?? 2;
  const comPedidos = useMemo(() => clientes.filter((c) => c.pedidosSemana), [clientes]);

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (filtro === "com_pedidos_semana" ? comPedidos : clientes).filter(
      (c) => !termo || (c.clienteNome ?? "").toLowerCase().includes(termo),
    );
  }, [filtro, clientes, comPedidos, busca]);

  const totalAberto = useMemo(
    () => visiveis.reduce((soma, c) => soma + c.valorEmAberto, 0),
    [visiveis],
  );

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              Inadimplentes
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              Só entram títulos vencidos há mais de {carencia} dias úteis (a baixa no Conta Azul pode levar 1 dia útil
              após o pagamento). Semana dos pedidos: {semanaRotulo} — mude o dia no topo da página.
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={query.isFetching || atualizando}
            onClick={() => void forcarAtualizacao()}
          >
            {query.isFetching || atualizando ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            )}
            Atualizar do Conta Azul
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
            <Button
              type="button"
              size="sm"
              variant={filtro === "todos" ? "default" : "ghost"}
              className="h-8 px-3 text-xs"
              onClick={() => setFiltro("todos")}
            >
              Todos ({clientes.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filtro === "com_pedidos_semana" ? "default" : "ghost"}
              className="h-8 px-3 text-xs"
              onClick={() => setFiltro("com_pedidos_semana")}
            >
              Com pedidos na semana ({comPedidos.length})
            </Button>
          </div>
          <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar cliente…"
              className="h-9 pl-8 text-sm"
            />
          </div>
          {podeVerValores && visiveis.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              {visiveis.length} cliente(s) · em aberto <strong className="text-foreground">{fmtMoney(totalAberto)}</strong>
            </p>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-2">
        {query.isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Consultando Conta Azul…
          </p>
        ) : query.error ? (
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{query.error.message}</p>
        ) : visiveis.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {filtro === "com_pedidos_semana"
              ? "Nenhum cliente inadimplente com pedido nesta semana."
              : "Nenhum cliente inadimplente no momento."}
          </p>
        ) : (
          visiveis.map((c) => (
            <div
              key={c.contaAzulCustomerId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="truncate text-sm font-semibold">{c.clienteNome ?? c.contaAzulCustomerId}</p>
                <p className="text-xs text-muted-foreground">
                  {c.quantidadeTitulos} título(s)
                  {podeVerValores ? ` · ${fmtMoney(c.valorEmAberto)} em aberto` : ""}
                  {c.vencimentoMaisAntigo
                    ? ` · venc. mais antigo ${fmtDataBr(c.vencimentoMaisAntigo)} (${c.diasAtraso} dias)`
                    : ""}
                </p>
                {c.pedidosSemana ? (
                  <p className="flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-200">
                    <CalendarClock className="h-3.5 w-3.5" />
                    {c.pedidosSemana.quantidade} pedido(s) na semana · próxima entrega{" "}
                    {fmtDiaSemana(c.pedidosSemana.proximaEntrega)}
                    {podeVerValores && c.pedidosSemana.valor != null ? ` · ${fmtMoney(c.pedidosSemana.valor)}` : ""}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">Sem pedidos nesta semana.</p>
                )}
              </div>
              <InadimplenciaClienteBadge
                contaAzulCustomerId={c.contaAzulCustomerId}
                clienteNome={c.clienteNome}
                telefoneWhatsapp={c.telefoneWhatsapp}
                resumo={{
                  inadimplente: true,
                  quantidadeTitulos: c.quantidadeTitulos,
                  valorEmAberto: c.valorEmAberto,
                }}
              />
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
