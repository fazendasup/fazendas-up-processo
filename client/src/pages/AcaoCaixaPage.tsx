import { Link } from "wouter";
import Header from "@/components/Header";
import { useFazenda } from "@/contexts/FazendaContext";
import { useProjeto } from "@/contexts/ProjetoContext";
import { hrefAcaoCaixa, ymdManaus } from "@/lib/hojeProducao";
import { torreEstaAtivaNoDashboard } from "@/lib/types";
import { ultimaMedicaoPorData } from "@/lib/utils-farm";
import { idadeMedicaoTexto } from "@shared/medicaoValidacao";
import { caixaSlugParaQuimica } from "@shared/maturacaoCaixaPrincipal";
import { trpc } from "@/lib/trpc";

export default function AcaoCaixaPage({ acao }: { acao: "medir" | "aplicar" }) {
  const { data, loading } = useFazenda();
  const { activeProjeto, ready } = useProjeto();
  const hidro = data.projetoTipo === "hidroponia";
  const bancadasQuery = trpc.bancadas.list.useQuery(undefined, { enabled: hidro });
  const hoje = ymdManaus();
  const titulo = acao === "medir" ? "Medir" : "Aplicar";
  const cicloId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("ciclo") : null;
  const ciclo = cicloId ? data.ciclos.find((c) => c.id === cicloId) : undefined;

  const caixas = (() => {
    const ativas = data.torres.filter(torreEstaAtivaNoDashboard);
    const vistas = new Set<string>();
    const lista = [];
    for (const caixa of data.caixasAgua) {
      const ligada = ativas.some((t) => t.caixaAguaId === caixa.id || caixa.torreIds.includes(t.id));
      if (!ligada) continue;
      const slug = caixaSlugParaQuimica(caixa);
      if (vistas.has(slug)) continue;
      vistas.add(slug);
      const efetiva = data.caixasAgua.find((c) => c.id === slug) ?? caixa;
      const ultima = ultimaMedicaoPorData(efetiva.medicoes ?? []);
      const dia = ultima ? ymdManaus(ultima.dataHora) : "";
      lista.push({
        caixa: efetiva,
        href: (() => {
          const base = hrefAcaoCaixa(data, efetiva, acao);
          if (acao === "aplicar" && cicloId && base.startsWith("/torre/")) {
            return `${base}&ciclo=${encodeURIComponent(cicloId)}`;
          }
          if (acao === "aplicar" && cicloId && base.startsWith("/bancada/")) {
            return `${base}&ciclo=${encodeURIComponent(cicloId)}`;
          }
          return base;
        })(),
        pendente: acao === "medir" ? !ultima || !idadeMedicaoTexto(ultima.dataHora).recente : true,
        recente: ultima ? idadeMedicaoTexto(ultima.dataHora).recente : false,
        detalhe:
          acao === "medir"
            ? ultima
              ? idadeMedicaoTexto(ultima.dataHora).texto
              : "Sem medição recente"
            : "Abrir aplicação",
      });
    }
    return lista.sort((a, b) => Number(b.pendente) - Number(a.pendente) || a.caixa.nome.localeCompare(b.caixa.nome, "pt-BR"));
  })();

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="container max-w-lg space-y-3 py-4 pb-24 md:pb-6">
        <div>
          <h1 className="font-display text-2xl font-bold">{titulo}</h1>
          <p className="text-sm text-muted-foreground">
            {activeProjeto?.nome ?? "Projeto ativo"} · escolha a caixa. O registro abre já no local certo.
          </p>
          {ciclo ? (
            <p className="mt-2 rounded-lg border bg-card px-3 py-2 text-sm">
              Aplicação: <span className="font-semibold">{ciclo.nome}</span>
              {ciclo.produto ? ` · ${ciclo.produto}` : ""}
            </p>
          ) : null}
        </div>
        {!ready || loading ? (
          <p className="text-sm text-muted-foreground">Carregando caixas…</p>
        ) : hidro ? (
          <ul className="space-y-2">
            {(bancadasQuery.data ?? []).map((b: { id: number; nome?: string | null }) => (
              <li key={b.id}>
                <Link
                  href={`/bancada/${b.id}?acao=${acao}`}
                  className="block rounded-xl border bg-card px-3 py-3 no-underline"
                >
                  <span className="block text-sm font-semibold text-foreground">{b.nome || `Bancada ${b.id}`}</span>
                  <span className="text-xs text-muted-foreground">{acao === "medir" ? "Abrir medição" : "Abrir aplicação"}</span>
                </Link>
              </li>
            ))}
            {bancadasQuery.isSuccess && (bancadasQuery.data ?? []).length === 0 ? (
              <li className="text-sm text-muted-foreground">Este projeto não tem bancadas cadastradas.</li>
            ) : null}
          </ul>
        ) : caixas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Este projeto não tem caixa ligada a torre ativa.</p>
        ) : (
          <ul className="space-y-2">
            {caixas.map((item) => (
              <li key={item.caixa.id}>
                <Link href={item.href} className={`block rounded-xl border px-3 py-3 no-underline ${acao === "medir" && !item.recente ? "border-amber-300 bg-amber-50" : "bg-card"}`}>
                  <span className="block text-sm font-semibold text-foreground">{item.caixa.nome}</span>
                  <span className={`text-xs ${acao === "medir" && !item.recente ? "font-medium text-amber-900" : "text-muted-foreground"}`}>{item.detalhe}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
