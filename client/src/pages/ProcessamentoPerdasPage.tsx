import Header from "@/components/Header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import {
  LABEL_CAUSA,
  LABEL_ETAPA,
  LABEL_TIPO,
  PROCESSAMENTO_CAUSAS_AVARIA,
  PROCESSAMENTO_ETAPAS,
  calcKgPerdaNatural,
  calcPctPerda,
  type ProcessamentoCausaAvaria,
  type ProcessamentoEtapa,
  type ProcessamentoPerdaTipo,
} from "@shared/processamentoPerdas";
import { isOperationalAdminRole } from "@shared/const";
import { Scale, Plus, Trash2, Leaf, AlertTriangle } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

function hojeIsoLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function fmtKg(n: number) {
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

function fmtPct(n: number | null | undefined) {
  if (n == null || Number.isNaN(n)) return "—";
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

export default function ProcessamentoPerdasPage() {
  const { user } = useAuth();
  const isAdmin = isOperationalAdminRole(user?.role);
  const utils = trpc.useUtils();

  const variedadesQ = trpc.variedades.list.useQuery();
  const padroesQ = trpc.processamentoPerdas.listPadroes.useQuery();
  const resumoQ = trpc.processamentoPerdas.resumoPorVariedade.useQuery();
  const [filtroTipo, setFiltroTipo] = useState<"todos" | ProcessamentoPerdaTipo>("todos");
  const [filtroVar, setFiltroVar] = useState<string>("todos");

  const lancQ = trpc.processamentoPerdas.listLancamentos.useQuery({
    tipo: filtroTipo === "todos" ? undefined : filtroTipo,
    variedadeId: filtroVar === "todos" ? undefined : Number(filtroVar),
    limit: 150,
  });

  const createMut = trpc.processamentoPerdas.createLancamento.useMutation({
    onSuccess: async () => {
      toast.success("Lançamento registrado");
      await Promise.all([
        utils.processamentoPerdas.listLancamentos.invalidate(),
        utils.processamentoPerdas.resumoPorVariedade.invalidate(),
      ]);
      setShowForm(false);
      resetForm();
    },
    onError: (e) => toast.error(e.message),
  });

  const upsertPadrao = trpc.processamentoPerdas.upsertPadrao.useMutation({
    onSuccess: async () => {
      toast.success("Padrão salvo");
      await Promise.all([
        utils.processamentoPerdas.listPadroes.invalidate(),
        utils.processamentoPerdas.resumoPorVariedade.invalidate(),
      ]);
    },
    onError: (e) => toast.error(e.message),
  });

  const deleteMut = trpc.processamentoPerdas.deleteLancamento.useMutation({
    onSuccess: async () => {
      toast.success("Lançamento removido");
      await Promise.all([
        utils.processamentoPerdas.listLancamentos.invalidate(),
        utils.processamentoPerdas.resumoPorVariedade.invalidate(),
      ]);
    },
    onError: (e) => toast.error(e.message),
  });

  const variedades = useMemo(
    () => [...(variedadesQ.data || [])].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [variedadesQ.data],
  );
  const padraoByVar = useMemo(() => {
    const m = new Map<number, number>();
    for (const p of padroesQ.data || []) m.set(p.variedadeId, p.perdaNaturalPct);
    return m;
  }, [padroesQ.data]);

  const [showForm, setShowForm] = useState(false);
  const [tipo, setTipo] = useState<ProcessamentoPerdaTipo>("natural");
  const [variedadeId, setVariedadeId] = useState("");
  const [dataProcesso, setDataProcesso] = useState(hojeIsoLocal());
  const [kgEntrada, setKgEntrada] = useState("");
  const [kgSaida, setKgSaida] = useState("");
  const [kgAvaria, setKgAvaria] = useState("");
  const [etapa, setEtapa] = useState<ProcessamentoEtapa | "">("");
  const [causa, setCausa] = useState<ProcessamentoCausaAvaria | "">("");
  const [obs, setObs] = useState("");
  const [padraoDraft, setPadraoDraft] = useState<Record<number, string>>({});

  function resetForm() {
    setTipo("natural");
    setVariedadeId("");
    setDataProcesso(hojeIsoLocal());
    setKgEntrada("");
    setKgSaida("");
    setKgAvaria("");
    setEtapa("");
    setCausa("");
    setObs("");
  }

  const previewNatural = useMemo(() => {
    const e = Number(kgEntrada.replace(",", "."));
    const s = Number(kgSaida.replace(",", "."));
    if (!(e > 0) || Number.isNaN(s)) return null;
    const perda = calcKgPerdaNatural(e, s);
    return { perda, pct: calcPctPerda(e, perda) };
  }, [kgEntrada, kgSaida]);

  function submitLancamento(e: React.FormEvent) {
    e.preventDefault();
    if (!variedadeId) {
      toast.error("Selecione a variedade");
      return;
    }
    const entrada = Number(kgEntrada.replace(",", "."));
    if (tipo === "natural") {
      const saida = Number(kgSaida.replace(",", "."));
      createMut.mutate({
        variedadeId: Number(variedadeId),
        tipo: "natural",
        dataProcesso: new Date(`${dataProcesso}T12:00:00`),
        kgEntrada: entrada,
        kgSaidaBoa: saida,
        etapa: etapa || null,
        observacoes: obs || null,
      });
      return;
    }
    createMut.mutate({
      variedadeId: Number(variedadeId),
      tipo: "avaria",
      dataProcesso: new Date(`${dataProcesso}T12:00:00`),
      kgEntrada: Number.isFinite(entrada) ? entrada : 0,
      kgPerda: Number(kgAvaria.replace(",", ".")),
      etapa: (etapa || null) as ProcessamentoEtapa | null,
      causa: (causa || null) as ProcessamentoCausaAvaria | null,
      observacoes: obs || null,
    });
  }

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="container max-w-6xl mx-auto px-4 py-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl flex items-center gap-2">
              <Scale className="w-6 h-6 text-primary" />
              Perdas de processamento
            </h1>
            <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
              Separe o <strong>desperdício natural</strong> (rendimento do processo: casca, pontas)
              da <strong>avaria de processo</strong> (lavagem, sanitizante, tempo, refrigeração).
              Padrão e lançamentos por variedade.
            </p>
          </div>
          <Button onClick={() => setShowForm(true)} className="gap-1.5">
            <Plus className="w-4 h-4" />
            Novo lançamento
          </Button>
        </div>

        <Tabs defaultValue="resumo">
          <TabsList>
            <TabsTrigger value="resumo">Resumo por variedade</TabsTrigger>
            <TabsTrigger value="lancamentos">Lançamentos</TabsTrigger>
            <TabsTrigger value="padroes">Padrões (yield)</TabsTrigger>
          </TabsList>

          <TabsContent value="resumo" className="space-y-3 mt-4">
            <div className="rounded-lg border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Variedade</TableHead>
                    <TableHead className="text-right">Padrão natural</TableHead>
                    <TableHead className="text-right">Perda natural</TableHead>
                    <TableHead className="text-right">Rendimento</TableHead>
                    <TableHead className="text-right">vs padrão</TableHead>
                    <TableHead className="text-right">Avaria (kg)</TableHead>
                    <TableHead className="text-right">% avaria</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(resumoQ.data || []).map((r) => (
                    <TableRow key={r.variedadeId}>
                      <TableCell className="font-medium">{r.variedadeNome}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {fmtPct(r.padraoPerdaNaturalPct)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {fmtKg(r.kgPerdaNatural)} kg · {fmtPct(r.pctPerdaNatural)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {fmtPct(r.rendimentoPct)}
                      </TableCell>
                      <TableCell className="text-right">
                        <span
                          className={cn(
                            "text-xs font-medium",
                            r.statusVsPadrao === "acima" && "text-amber-700 dark:text-amber-300",
                            r.statusVsPadrao === "ok" && "text-emerald-700 dark:text-emerald-300",
                            r.statusVsPadrao === "abaixo" && "text-sky-700 dark:text-sky-300",
                          )}
                        >
                          {r.statusVsPadrao === "sem_padrao"
                            ? "—"
                            : r.statusVsPadrao === "acima"
                              ? "Acima"
                              : r.statusVsPadrao === "abaixo"
                                ? "Abaixo"
                                : "OK"}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{fmtKg(r.kgAvaria)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtPct(r.pctAvaria)}</TableCell>
                    </TableRow>
                  ))}
                  {(resumoQ.data || []).length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                        Nenhuma variedade cadastrada.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </TabsContent>

          <TabsContent value="lancamentos" className="space-y-3 mt-4">
            <div className="flex flex-wrap gap-3">
              <Select value={filtroTipo} onValueChange={(v) => setFiltroTipo(v as typeof filtroTipo)}>
                <SelectTrigger className="w-[200px]">
                  <SelectValue placeholder="Tipo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os tipos</SelectItem>
                  <SelectItem value="natural">Natural</SelectItem>
                  <SelectItem value="avaria">Avaria</SelectItem>
                </SelectContent>
              </Select>
              <Select value={filtroVar} onValueChange={setFiltroVar}>
                <SelectTrigger className="w-[240px]">
                  <SelectValue placeholder="Variedade" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todas as variedades</SelectItem>
                  {variedades.map((v) => (
                    <SelectItem key={v.id} value={String(v.id)}>
                      {v.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="rounded-lg border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Variedade</TableHead>
                    <TableHead className="text-right">Entrada</TableHead>
                    <TableHead className="text-right">Saída / perda</TableHead>
                    <TableHead>Etapa / causa</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(lancQ.data || []).map((l) => {
                    const dataStr =
                      typeof l.dataProcesso === "string"
                        ? l.dataProcesso.slice(0, 10)
                        : l.dataProcesso
                          ? new Date(l.dataProcesso).toISOString().slice(0, 10)
                          : "—";
                    return (
                      <TableRow key={l.id}>
                        <TableCell className="tabular-nums text-sm">
                          {dataStr.split("-").reverse().join("/")}
                        </TableCell>
                        <TableCell>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded",
                              l.tipo === "natural"
                                ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
                                : "bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
                            )}
                          >
                            {l.tipo === "natural" ? (
                              <Leaf className="w-3 h-3" />
                            ) : (
                              <AlertTriangle className="w-3 h-3" />
                            )}
                            {LABEL_TIPO[l.tipo as ProcessamentoPerdaTipo] || l.tipo}
                          </span>
                        </TableCell>
                        <TableCell>{l.variedadeNome}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmtKg(l.kgEntrada)} kg</TableCell>
                        <TableCell className="text-right tabular-nums text-sm">
                          {l.tipo === "natural" ? (
                            <>
                              saída {fmtKg(l.kgSaidaBoa)} · perda {fmtKg(l.kgPerda)} (
                              {fmtPct(calcPctPerda(l.kgEntrada, l.kgPerda))})
                            </>
                          ) : (
                            <>avaria {fmtKg(l.kgPerda)} kg</>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {l.etapa ? LABEL_ETAPA[l.etapa as ProcessamentoEtapa] || l.etapa : "—"}
                          {l.causa
                            ? ` · ${LABEL_CAUSA[l.causa as ProcessamentoCausaAvaria] || l.causa}`
                            : ""}
                        </TableCell>
                        <TableCell>
                          {isAdmin && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive"
                              onClick={() => {
                                if (confirm("Remover este lançamento?")) {
                                  deleteMut.mutate({ id: l.id });
                                }
                              }}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {(lancQ.data || []).length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                        Nenhum lançamento ainda.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </TabsContent>

          <TabsContent value="padroes" className="space-y-3 mt-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Padrão de desperdício natural por variedade</CardTitle>
                <CardDescription>
                  Ex.: cenoura descascada 20–25%. Só admin altera. Usado para comparar o rendimento
                  real dos lançamentos.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {!isAdmin && (
                  <p className="text-xs text-muted-foreground mb-2">
                    Somente admin pode editar os padrões.
                  </p>
                )}
                <div className="rounded-lg border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Variedade</TableHead>
                        <TableHead className="w-40">Perda natural esperada (%)</TableHead>
                        <TableHead className="w-28" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {variedades.map((v) => {
                        const atual = padraoByVar.get(v.id);
                        const draft =
                          padraoDraft[v.id] ??
                          (atual != null ? String(atual) : "");
                        return (
                          <TableRow key={v.id}>
                            <TableCell>{v.nome}</TableCell>
                            <TableCell>
                              <Input
                                type="number"
                                min={0}
                                max={100}
                                step={0.1}
                                disabled={!isAdmin}
                                value={draft}
                                onChange={(e) =>
                                  setPadraoDraft((prev) => ({ ...prev, [v.id]: e.target.value }))
                                }
                                placeholder="ex. 22"
                              />
                            </TableCell>
                            <TableCell>
                              {isAdmin && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={upsertPadrao.isPending || draft === ""}
                                  onClick={() => {
                                    const n = Number(String(draft).replace(",", "."));
                                    if (!Number.isFinite(n) || n < 0 || n > 100) {
                                      toast.error("Informe um % entre 0 e 100");
                                      return;
                                    }
                                    upsertPadrao.mutate({
                                      variedadeId: v.id,
                                      perdaNaturalPct: n,
                                    });
                                  }}
                                >
                                  Salvar
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {showForm && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-4">
            <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto">
              <CardHeader>
                <CardTitle>Novo lançamento</CardTitle>
                <CardDescription>
                  Natural = entrada vs saída boa. Avaria = kg perdido com causa e etapa.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form className="space-y-3" onSubmit={submitLancamento}>
                  <div className="space-y-1.5">
                    <Label>Tipo</Label>
                    <Select
                      value={tipo}
                      onValueChange={(v) => setTipo(v as ProcessamentoPerdaTipo)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="natural">Desperdício natural</SelectItem>
                        <SelectItem value="avaria">Avaria de processo</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Variedade</Label>
                    <Select value={variedadeId} onValueChange={setVariedadeId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione" />
                      </SelectTrigger>
                      <SelectContent>
                        {variedades.map((v) => (
                          <SelectItem key={v.id} value={String(v.id)}>
                            {v.nome}
                            {padraoByVar.has(v.id)
                              ? ` (padrão ${padraoByVar.get(v.id)}%)`
                              : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Data do processo</Label>
                    <Input
                      type="date"
                      value={dataProcesso}
                      onChange={(e) => setDataProcesso(e.target.value)}
                      required
                    />
                  </div>
                  {tipo === "natural" ? (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label>Kg entrada</Label>
                          <Input
                            inputMode="decimal"
                            value={kgEntrada}
                            onChange={(e) => setKgEntrada(e.target.value)}
                            required
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label>Kg saída boa</Label>
                          <Input
                            inputMode="decimal"
                            value={kgSaida}
                            onChange={(e) => setKgSaida(e.target.value)}
                            required
                          />
                        </div>
                      </div>
                      {previewNatural && (
                        <p className="text-xs text-muted-foreground">
                          Perda natural: <strong>{fmtKg(previewNatural.perda)} kg</strong> (
                          {fmtPct(previewNatural.pct)})
                          {variedadeId && padraoByVar.has(Number(variedadeId))
                            ? ` · padrão ${padraoByVar.get(Number(variedadeId))}%`
                            : ""}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label>Kg avariado</Label>
                          <Input
                            inputMode="decimal"
                            value={kgAvaria}
                            onChange={(e) => setKgAvaria(e.target.value)}
                            required
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label>Kg do lote (opcional)</Label>
                          <Input
                            inputMode="decimal"
                            value={kgEntrada}
                            onChange={(e) => setKgEntrada(e.target.value)}
                            placeholder="para % avaria"
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label>Etapa</Label>
                        <Select
                          value={etapa}
                          onValueChange={(v) => setEtapa(v as ProcessamentoEtapa)}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione" />
                          </SelectTrigger>
                          <SelectContent>
                            {PROCESSAMENTO_ETAPAS.map((e) => (
                              <SelectItem key={e} value={e}>
                                {LABEL_ETAPA[e]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label>Causa</Label>
                        <Select
                          value={causa}
                          onValueChange={(v) => setCausa(v as ProcessamentoCausaAvaria)}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione" />
                          </SelectTrigger>
                          <SelectContent>
                            {PROCESSAMENTO_CAUSAS_AVARIA.map((c) => (
                              <SelectItem key={c} value={c}>
                                {LABEL_CAUSA[c]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </>
                  )}
                  {tipo === "natural" && (
                    <div className="space-y-1.5">
                      <Label>Etapa (opcional)</Label>
                      <Select
                        value={etapa || "__none__"}
                        onValueChange={(v) => setEtapa(v === "__none__" ? "" : (v as ProcessamentoEtapa))}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Opcional" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">—</SelectItem>
                          {PROCESSAMENTO_ETAPAS.map((e) => (
                            <SelectItem key={e} value={e}>
                              {LABEL_ETAPA[e]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label>Observações</Label>
                    <Textarea value={obs} onChange={(e) => setObs(e.target.value)} rows={2} />
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
                      Cancelar
                    </Button>
                    <Button type="submit" disabled={createMut.isPending}>
                      {createMut.isPending ? "Salvando…" : "Registrar"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
