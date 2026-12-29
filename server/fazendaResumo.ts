import { and, eq, inArray, sql } from "drizzle-orm";
import {
  andares,
  caixasAgua,
  ciclos,
  estoqueItens,
  fasesConfig,
  furos,
  germinacao,
  manutencoes,
  medicoesCaixa,
  planosPlantio,
  receitasCrescimento,
  torres,
  variedades,
} from "../drizzle/schema";
import { caixaEmUsoParaPendencia, checarQualidadeDados, type PendenciaQualidade } from "../shared/qualidadeDados";
import { idadeMedicaoTexto } from "../shared/medicaoValidacao";
import { getDb, getProjetoRow } from "./db";

type MedicaoLeve = {
  id: number;
  caixaAguaId: number;
  ec: number;
  ph: number;
  temperaturaAgua: number | null;
  dataHora: Date;
  executadoPorNome: string | null;
};

async function ultimasMedicoes(projetoId: number): Promise<MedicaoLeve[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({
      id: medicoesCaixa.id,
      caixaAguaId: medicoesCaixa.caixaAguaId,
      ec: medicoesCaixa.ec,
      ph: medicoesCaixa.ph,
      temperaturaAgua: medicoesCaixa.temperaturaAgua,
      dataHora: medicoesCaixa.dataHora,
      executadoPorNome: medicoesCaixa.executadoPorNome,
    })
    .from(medicoesCaixa)
    .where(eq(medicoesCaixa.projetoId, projetoId));
  const latest = new Map<number, MedicaoLeve>();
  for (const row of rows) {
    const atual = latest.get(row.caixaAguaId);
    if (!atual || row.id > atual.id) latest.set(row.caixaAguaId, row);
  }
  return Array.from(latest.values());
}

export async function loadFazendaResumo(projetoId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const [torresRows, andaresRows, caixasRows, furosCount, germRows, manutRows, estoqueRows, medicoes] = await Promise.all([
    db.select({ id: torres.id, ativa: torres.ativa, fase: torres.fase, caixaAguaId: torres.caixaAguaId }).from(torres).where(eq(torres.projetoId, projetoId)),
    db.select({ id: andares.id, torreId: andares.torreId }).from(andares).where(eq(andares.projetoId, projetoId)),
    db
      .select({
        id: caixasAgua.id,
        nome: caixasAgua.nome,
        slug: caixasAgua.slug,
        volumeLitros: caixasAgua.volumeLitros,
        caixaPrincipalId: caixasAgua.caixaPrincipalId,
      })
      .from(caixasAgua)
      .where(eq(caixasAgua.projetoId, projetoId)),
    db
      .select({
        andarId: furos.andarId,
        status: furos.status,
        total: sql<number>`count(*)`.mapWith(Number),
      })
      .from(furos)
      .where(eq(furos.projetoId, projetoId))
      .groupBy(furos.andarId, furos.status),
    db
      .select({ quantidade: germinacao.quantidade, germinadas: germinacao.germinadas })
      .from(germinacao)
      .where(eq(germinacao.projetoId, projetoId)),
    db
      .select({ id: manutencoes.id, status: manutencoes.status })
      .from(manutencoes)
      .where(eq(manutencoes.projetoId, projetoId)),
    db
      .select({
        id: estoqueItens.id,
        quantidadeTotal: estoqueItens.quantidadeTotal,
        nivelMinimo: estoqueItens.nivelMinimo,
      })
      .from(estoqueItens)
      .where(eq(estoqueItens.projetoId, projetoId)),
    ultimasMedicoes(projetoId),
  ]);

  const torresAtivas = torresRows.filter((t) => t.ativa !== false);
  const idsAtivas = new Set(torresAtivas.map((t) => t.id));
  const somaStatus = (status: string, andarIds?: Set<number>) =>
    furosCount
      .filter((r) => r.status === status && (andarIds == null || andarIds.has(r.andarId)))
      .reduce((s, r) => s + (r.total || 0), 0);
  const plantadas = somaStatus("plantado");
  const colhidas = somaStatus("colhido");
  const vazias = somaStatus("vazio");
  const capacidade = plantadas + colhidas + vazias;
  const torresMat = new Set(torresAtivas.filter((t) => t.fase === "maturacao").map((t) => t.id));
  const andaresMat = new Set(andaresRows.filter((a) => torresMat.has(a.torreId)).map((a) => a.id));
  const prontasColheita = somaStatus("plantado", andaresMat);
  const germQtd = germRows.reduce((s, g) => s + (g.quantidade || 0), 0);
  const germOk = germRows.reduce((s, g) => s + (g.germinadas || 0), 0);
  const porCaixa = new Map(medicoes.map((m) => [m.caixaAguaId, m]));
  const idsLigadosATorre = new Set(torresRows.map((t) => t.caixaAguaId).filter((id): id is number => id != null));
  const caixasSemMedicaoRecente = caixasRows.filter((c) => {
    const med = porCaixa.get(c.id);
    if (!med) return true;
    return !idadeMedicaoTexto(med.dataHora).recente;
  }).length;

  return {
    totalTorres: torresAtivas.length,
    totalAndares: andaresRows.filter((a) => idsAtivas.has(a.torreId)).length,
    totalPlantas: plantadas,
    plantasColhidas: colhidas,
    taxaOcupacao: capacidade > 0 ? Math.round((plantadas / capacidade) * 100) : 0,
    plantasProntasColheita: prontasColheita,
    taxaGerminacao: germQtd > 0 ? Math.round((germOk / germQtd) * 100) : 0,
    caixas: caixasRows.length,
    caixasSemVolume: caixasRows.filter(
      (c) => caixaEmUsoParaPendencia(c, idsLigadosATorre, caixasRows) && (c.volumeLitros == null || c.volumeLitros <= 0),
    ).length,
    caixasSemMedicaoRecente,
    manutencoesAbertas: manutRows.filter((m) => m.status !== "concluida").length,
    estoqueCritico: estoqueRows.filter((e) => e.nivelMinimo != null && e.nivelMinimo > 0 && e.quantidadeTotal <= e.nivelMinimo).length,
  };
}

export async function loadQualidadeDados(projetoId: number): Promise<PendenciaQualidade[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [receitas, vars, caixas, torresRows, planos, estoque, medicoes] = await Promise.all([
    db.select({ id: receitasCrescimento.id, nome: receitasCrescimento.nome }).from(receitasCrescimento).where(eq(receitasCrescimento.projetoId, projetoId)),
    db.select({ id: variedades.id, nome: variedades.nome }).from(variedades).where(eq(variedades.projetoId, projetoId)),
    db
      .select({
        id: caixasAgua.id,
        nome: caixasAgua.nome,
        slug: caixasAgua.slug,
        volumeLitros: caixasAgua.volumeLitros,
        caixaPrincipalId: caixasAgua.caixaPrincipalId,
      })
      .from(caixasAgua)
      .where(eq(caixasAgua.projetoId, projetoId)),
    db.select({ caixaAguaId: torres.caixaAguaId }).from(torres).where(eq(torres.projetoId, projetoId)),
    db
      .select({
        id: planosPlantio.id,
        variedadeNome: planosPlantio.variedadeNome,
        receitaNome: planosPlantio.receitaNome,
        status: planosPlantio.status,
        torreDestinoId: planosPlantio.torreDestinoId,
        andarDestinoId: planosPlantio.andarDestinoId,
      })
      .from(planosPlantio)
      .where(eq(planosPlantio.projetoId, projetoId)),
    db
      .select({
        id: estoqueItens.id,
        nome: estoqueItens.nome,
        fornecedor: estoqueItens.fornecedor,
        precoUnitario: estoqueItens.precoUnitario,
        nivelMinimo: estoqueItens.nivelMinimo,
      })
      .from(estoqueItens)
      .where(eq(estoqueItens.projetoId, projetoId)),
    ultimasMedicoes(projetoId),
  ]);
  const nomeCaixa = new Map(caixas.map((c) => [c.id, c.nome]));
  const idsLigadosATorre = new Set(torresRows.map((t) => t.caixaAguaId).filter((id): id is number => id != null));
  return checarQualidadeDados({
    receitas,
    variedades: vars,
    caixas: caixas.map((c) => ({
      ...c,
      emUso: caixaEmUsoParaPendencia(c, idsLigadosATorre, caixas),
    })),
    planos,
    medicoes: medicoes.map((m) => ({
      id: m.id,
      caixaNome: nomeCaixa.get(m.caixaAguaId) || `Caixa ${m.caixaAguaId}`,
      ec: m.ec,
      ph: m.ph,
      temperaturaAgua: m.temperaturaAgua,
    })),
    estoque,
  });
}

export async function loadHojeLeve(projetoId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [torresRows, caixasRows, ciclosRows, manutRows, estoqueRows, fasesRows, planosRows, medicoes, andaresRows] =
    await Promise.all([
      db.select().from(torres).where(eq(torres.projetoId, projetoId)),
      db.select().from(caixasAgua).where(eq(caixasAgua.projetoId, projetoId)),
      db.select().from(ciclos).where(eq(ciclos.projetoId, projetoId)),
      db.select().from(manutencoes).where(eq(manutencoes.projetoId, projetoId)),
      db.select().from(estoqueItens).where(eq(estoqueItens.projetoId, projetoId)),
      db.select().from(fasesConfig).where(eq(fasesConfig.projetoId, projetoId)),
      db.select().from(planosPlantio).where(eq(planosPlantio.projetoId, projetoId)),
      ultimasMedicoes(projetoId),
      db.select().from(andares).where(eq(andares.projetoId, projetoId)),
    ]);

  const projeto = await getProjetoRow(projetoId);
  const maturacaoIds = torresRows.filter((t) => t.fase === "maturacao" && t.ativa !== false).map((t) => t.id);
  const andaresMat = andaresRows.filter((a) => maturacaoIds.includes(a.torreId));
  const andarIds = andaresMat.map((a) => a.id);
  const ocupados =
    andarIds.length === 0
      ? []
      : await db
          .select({ andarId: furos.andarId })
          .from(furos)
          .where(and(eq(furos.projetoId, projetoId), eq(furos.status, "plantado"), inArray(furos.andarId, andarIds)))
          .groupBy(furos.andarId);
  const ocupadoSet = new Set(ocupados.map((o) => o.andarId));
  const torrePorId = new Map(torresRows.map((t) => [t.id, t]));

  return {
    projetoTipo: projeto?.tipo ?? null,
    torres: torresRows,
    caixasAgua: caixasRows,
    andares: [],
    perfis: [],
    furos: [],
    medicoesCaixa: medicoes,
    aplicacoesCaixa: [],
    aplicacoesAndar: [],
    variedades: [],
    fasesConfig: fasesRows,
    germinacao: [],
    transplantios: [],
    manutencoes: manutRows,
    ciclos: ciclosRows,
    cicloCaixaExecucoes: [],
    receitas: [],
    tarefas: [],
    registrosColheita: [],
    planosPlantio: planosRows,
    estoqueItens: estoqueRows,
    andaresProntos: andaresMat
      .filter((a) => ocupadoSet.has(a.id))
      .map((a) => ({
        andarId: a.id,
        torreSlug: torrePorId.get(a.torreId)?.slug ?? "",
        torreNome: torrePorId.get(a.torreId)?.nome ?? "Torre",
        andarNumero: a.numero,
      })),
  };
}
