import { useState } from "react";
import { toast } from "sonner";
import { Bot, ChevronDown, ChevronUp, PencilLine, RefreshCw } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";

type Pendencia = { pedidoId?: string; pedidoContaAzulId?: string; cliente: string; motivo: string; numeroVenda?: string | null };

type ResumoRotina = {
  dia?: string;
  enviados?: unknown[];
  reenviados?: unknown[];
  pedidosCriados?: unknown[];
  vinculados?: number;
  naoEnviados?: Pendencia[];
  vendasParaRevisar?: Pendencia[];
};

export type AutomacaoConciliacao = {
  ligada: boolean;
  ultimaRotina: { criadoEm: string | Date; depois: unknown; observacoes: string | null } | null;
  alteradosAposEnvio: Array<{
    id: string;
    cliente: string;
    dataEntrega: string | Date;
    modo: string;
    numeroVenda: string | null;
    alteradoEm: string | Date | null;
  }>;
};

function fmtData(d: string | Date) {
  return new Date(d).toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

function fmtDataHora(d: string | Date) {
  return new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export function ConciliacaoAutomacaoCard({
  automacao,
  canEditar,
  onAtualizado,
}: {
  automacao: AutomacaoConciliacao | undefined;
  canEditar: boolean;
  onAtualizado: () => void;
}) {
  const [verPendencias, setVerPendencias] = useState(false);
  const executar = trpc.comercial.pedidos.executarConciliacaoAutomatica.useMutation({
    onSuccess: (r) => {
      toast.success(
        `Conciliação automática: ${r.vinculados} vínculo(s), ${r.pedidosCriados.length} pedido(s) criado(s) de vendas do CA, ${r.vendasParaRevisar.length} para revisar.`,
      );
      onAtualizado();
    },
    onError: (e) => toast.error(e.message),
  });
  const ignorar = trpc.comercial.pedidos.ignorarAlteracaoAposEnvio.useMutation({
    onSuccess: () => {
      toast.success("Aviso removido.");
      onAtualizado();
    },
    onError: (e) => toast.error(e.message),
  });

  if (!automacao) return null;
  const resumo = (automacao.ultimaRotina?.depois ?? null) as ResumoRotina | null;
  const pendencias: Pendencia[] = [...(resumo?.naoEnviados ?? []), ...(resumo?.vendasParaRevisar ?? [])];
  const alterados = automacao.alteradosAposEnvio;

  return (
    <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 text-sm dark:border-emerald-900 dark:bg-emerald-950/20">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-medium">
            <Bot className="h-4 w-4 text-emerald-700" />
            Conciliação automática {automacao.ligada ? "ligada" : "desligada"}
          </div>
          <p className="text-xs text-muted-foreground">
            Todo dia às 20h (Manaus): sincroniza o Conta Azul, vincula vendas lançadas no CA aos pedidos (mesmos itens, até 7 dias de
            diferença), envia ao CA os pedidos do dia prontos/entregues (clientes sem acúmulo), reenvia orçamentos alterados e cria no
            sistema o pedido das vendas lançadas só no CA.
          </p>
          {automacao.ultimaRotina ? (
            <p className="text-xs">
              <strong>Última execução {fmtDataHora(automacao.ultimaRotina.criadoEm)}:</strong>{" "}
              {resumo?.enviados?.length ?? 0} enviado(s) · {resumo?.reenviados?.length ?? 0} reenviado(s) ·{" "}
              {resumo?.pedidosCriados?.length ?? 0} criado(s) · {resumo?.vinculados ?? 0} vinculado(s) · {pendencias.length} para revisar
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">Ainda não executou.</p>
          )}
        </div>
        {canEditar ? (
          <Button
            size="sm"
            variant="outline"
            disabled={executar.isPending}
            onClick={() => executar.mutate({ enviar: false })}
            title="Sincroniza, vincula e cria pedidos de vendas do CA. O envio dos pedidos do dia continua às 20h."
          >
            <RefreshCw className={`mr-1 h-3.5 w-3.5 ${executar.isPending ? "animate-spin" : ""}`} />
            {executar.isPending ? "Conciliando..." : "Conciliar agora"}
          </Button>
        ) : null}
      </div>

      {pendencias.length > 0 ? (
        <div>
          <button
            type="button"
            className="flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-200"
            onClick={() => setVerPendencias((v) => !v)}
          >
            {verPendencias ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {pendencias.length} item(ns) que a rotina não resolveu sozinha
          </button>
          {verPendencias ? (
            <ul className="mt-2 space-y-1 text-xs">
              {pendencias.map((p, i) => (
                <li key={`${p.pedidoId ?? p.pedidoContaAzulId}-${i}`} className="rounded border bg-background/70 px-2 py-1">
                  <strong>{p.cliente}</strong>
                  {p.numeroVenda ? ` · venda nº ${p.numeroVenda}` : ""} — {p.motivo}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {alterados.length > 0 ? (
        <div className="rounded-md border border-amber-300 bg-amber-50/70 p-2 dark:border-amber-800 dark:bg-amber-950/30">
          <div className="mb-1 flex items-center gap-1 text-xs font-medium text-amber-900 dark:text-amber-100">
            <PencilLine className="h-3.5 w-3.5" />
            {alterados.length} pedido(s) alterado(s) depois de enviados ao Conta Azul
          </div>
          <p className="mb-2 text-xs text-muted-foreground">
            Orçamentos são reenviados sozinhos às 20h. Vendas já têm boleto emitido e enviado ao cliente — ajuste a venda/boleto no Conta Azul
            (ou cancele e reenvie pelo pedido) e depois marque como ajustado.
          </p>
          <ul className="space-y-1 text-xs">
            {alterados.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded border bg-background/70 px-2 py-1">
                <span>
                  <strong>{a.cliente}</strong> · entrega {fmtData(a.dataEntrega)} ·{" "}
                  {a.modo === "ENVIADO_ORCAMENTO" ? "orçamento" : `venda${a.numeroVenda ? ` nº ${a.numeroVenda}` : ""}`}
                  {a.alteradoEm ? ` · alterado ${fmtDataHora(a.alteradoEm)}` : ""}
                </span>
                {canEditar && a.modo !== "ENVIADO_ORCAMENTO" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-xs"
                    disabled={ignorar.isPending}
                    onClick={() => ignorar.mutate({ pedidoOperacionalId: a.id })}
                  >
                    Já ajustei no CA
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
