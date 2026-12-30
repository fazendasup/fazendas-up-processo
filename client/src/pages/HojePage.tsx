import { useMemo, useState } from "react";
import { Link } from "wouter";
import Header from "@/components/Header";
import { useProjeto } from "@/contexts/ProjetoContext";
import { trpc } from "@/lib/trpc";
import { transformFazendaLoadAllResponse } from "@/lib/fazendaTransform";
import {
  montarGruposHoje,
  rotuloSecaoHoje,
  ymdManaus,
  type GrupoHoje,
  type SecaoHoje,
} from "@/lib/hojeProducao";
import { Button } from "@/components/ui/button";
import { ChevronDown, ClipboardList } from "lucide-react";

const ORDEM: SecaoHoje[] = [
  "medicao",
  "faixa",
  "aplicacao",
  "ciclo",
  "plantio",
  "transplantio",
  "colheita",
  "manutencao",
  "estoque",
];

export default function HojePage() {
  const { activeProjeto, activeProjetoId, ready } = useProjeto();
  const hojeQ = trpc.fazenda.hoje.useQuery(undefined, { enabled: Boolean(ready && activeProjetoId) });
  const qualidadeQ = trpc.fazenda.qualidade.useQuery(undefined, { enabled: Boolean(ready && activeProjetoId) });
  const data = useMemo(
    () => (hojeQ.data ? transformFazendaLoadAllResponse(hojeQ.data) : null),
    [hojeQ.data],
  );
  const grupos = useMemo(() => {
    if (!data || !hojeQ.data) return [];
    const base = montarGruposHoje({ data, planos: (hojeQ.data.planosPlantio ?? []) as never[] });
    const prontos = hojeQ.data.andaresProntos ?? [];
    if (prontos.length === 0) return base;
    const extra: GrupoHoje = {
      id: "colheita-leve",
      secao: "colheita",
      causa: "Andares de maturação com plantas",
      itens: prontos.map((a) => ({
        id: `colheita-${a.andarId}`,
        titulo: `${a.torreNome} · andar ${a.andarNumero}`,
        detalhe: "Há plantas neste andar. Abra a torre para confirmar a colheita.",
        href: a.torreSlug ? `/torre/${a.torreSlug}?andar=${encodeURIComponent(String(a.andarId))}` : "/ciclos",
      })),
    };
    return [...base, extra];
  }, [data, hojeQ.data]);
  const hoje = ymdManaus().split("-").reverse().join("/");
  const loading = !ready || hojeQ.isLoading;

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="container max-w-lg space-y-4 py-4 pb-24 md:pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Hoje · {hoje}</p>
          <h1 className="font-display text-2xl font-bold">Produção</h1>
          <p className="text-sm text-muted-foreground">
            {activeProjeto?.nome ?? "Projeto ativo"} · o que precisa ser feito, na ordem da fazenda.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button asChild className="h-12 text-base">
            <Link href="/medir">Medir</Link>
          </Button>
          <Button asChild variant="outline" className="h-12 text-base">
            <Link href="/aplicar">Aplicar</Link>
          </Button>
        </div>

        {loading ? (
          <p className="text-sm text-muted-foreground">Carregando o trabalho de hoje…</p>
        ) : hojeQ.isError ? (
          <p className="text-sm text-destructive">Não foi possível carregar o resumo de hoje.</p>
        ) : grupos.length === 0 ? (
          <div className="rounded-xl border bg-card px-4 py-8 text-center">
            <ClipboardList className="mx-auto mb-2 h-8 w-8 text-muted-foreground/40" />
            <p className="text-sm font-medium">Nada pendente agora.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Medições, aplicações, plantio, manutenção e estoque deste projeto estão em dia.
            </p>
          </div>
        ) : (
          ORDEM.map((secao) => {
            const daSecao = grupos.filter((g) => g.secao === secao);
            if (daSecao.length === 0) return null;
            return (
              <section key={secao} className="space-y-2">
                <h2 className="font-display text-base font-bold">{rotuloSecaoHoje(secao)}</h2>
                {daSecao.map((grupo) => (
                  <GrupoCard key={grupo.id} grupo={grupo} />
                ))}
              </section>
            );
          })
        )}

        {qualidadeQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando pendências de cadastro…</p>
        ) : (qualidadeQ.data?.length ?? 0) > 0 ? (
          <section className="space-y-2">
            <h2 className="font-display text-base font-bold">Pendências de cadastro</h2>
            <p className="text-xs text-muted-foreground">Nada foi corrigido automaticamente.</p>
            {(qualidadeQ.data ?? []).slice(0, 8).map((p) => (
              <Link key={p.id} href={p.href} className="block rounded-xl border bg-card px-3 py-3 no-underline">
                <p className="text-sm font-semibold text-foreground">{p.titulo}</p>
                <p className="text-xs text-muted-foreground">{p.detalhe}</p>
              </Link>
            ))}
          </section>
        ) : null}
      </main>
    </div>
  );
}

function GrupoCard({ grupo }: { grupo: GrupoHoje }) {
  const [aberto, setAberto] = useState(grupo.secao === "medicao" || grupo.secao === "plantio" || grupo.itens.length <= 2);
  const unico = grupo.itens.length === 1 ? grupo.itens[0] : null;
  if (unico) {
    return (
      <Link href={unico.href} className="block rounded-xl border bg-card px-3 py-3 no-underline">
        <p className="text-sm font-semibold text-foreground">{grupo.causa}</p>
        <p className="text-sm text-foreground">{unico.titulo}</p>
        <p className="text-xs text-muted-foreground">{unico.detalhe}</p>
      </Link>
    );
  }
  return (
    <div className="rounded-xl border bg-card">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 px-3 py-3 text-left"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
      >
        <span>
          <span className="block text-sm font-semibold">{grupo.causa}</span>
          <span className="text-xs text-muted-foreground">{grupo.itens.length} {grupo.secao === "plantio" ? "variedades" : "afetados"}</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${aberto ? "rotate-180" : ""}`} />
      </button>
      {aberto ? (
        <ul className="space-y-1 border-t px-2 py-2">
          {grupo.itens.map((item) => (
            <li key={item.id}>
              <Link href={item.href} className="block rounded-lg px-2 py-2 no-underline hover:bg-muted/60">
                <span className="block text-sm font-medium text-foreground">{item.titulo}</span>
                <span className="block text-xs text-muted-foreground">{item.detalhe}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
