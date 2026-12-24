import { chaveInsumo, ehMixReceita } from "@shared/custosInsumo";
import { gramasTotaisReceita, insumoAutoParaProduto } from "@shared/custosMixReceita";
import { mapaCustoHoraProcessamento } from "@shared/custosMoEquipe";
import type { TipoEtapaProcesso } from "@shared/custosProduto";
import {
  etapasProcessoDeModelo,
  etapasProcessoPadraoParaPerfil,
  produtoIndicaProcessamentoIndustrial,
  type EtapaProcessoPadrao,
} from "@shared/custosProdutoProcessoPadrao";
import type { InsertCustoProdutoEtapa } from "../drizzle/schema";
import { getComercialPrisma } from "./comercial/db";
import * as insumosDb from "./custosInsumosDb";
import { receitasMixPorProduto } from "./custosMixReceitaDb";
import * as moEquipeDb from "./custosMoEquipeDb";
import * as mapDb from "./custosProdutoComercialMapDb";
import * as custosProdutoDb from "./custosProdutoDb";
import { resolverMapeamentoEfetivo } from "./custosProdutoModeloSync";
import * as modelosDb from "./custosProdutoProcessoModelosDb";
import { calcularFichaCompleta } from "./custosProdutoResolver";
import { mapMoEquipeRowToInput } from "./moEquipeMapper";

export type ProdutoComercialUnificado = {
  id: string;
  nome: string;
  sku: string | null;
  categoria: string | null;
  precoBase: number | null;
  ativo: boolean;
  importadoOperacao: boolean;
  statusContaAzul: string | null;
  contaAzulProdutoId: string | null;
};

function limparCodigoParenteses(nome: string): string {
  return nome.replace(/\([A-Za-z0-9._-]{2,20}\)/g, " ").replace(/\s+/g, " ").trim();
}

function extrairKgDoNome(nome: string): number | null {
  const mG = nome.match(/(\d+(?:[.,]\d+)?)\s*(?:g|gr)\b/i);
  if (mG) {
    const g = Number(mG[1]!.replace(",", "."));
    if (Number.isFinite(g) && g > 0) return g / 1000;
  }
  const mKg = nome.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i);
  if (mKg) {
    const kg = Number(mKg[1]!.replace(",", "."));
    if (Number.isFinite(kg) && kg > 0) return kg;
  }
  return null;
}

function etapasPadraoParaDb(etapas: EtapaProcessoPadrao[]): Omit<InsertCustoProdutoEtapa, "fichaId">[] {
  return etapas.map((e, idx) => ({
    tipo: e.tipo as TipoEtapaProcesso,
    nome: e.nome,
    custoPorUnidade: String(e.custoPorUnidade ?? 0),
    custoPorKgProcessado: e.custoPorKgProcessado != null ? String(e.custoPorKgProcessado) : null,
    custoPercentual: e.custoPercentual != null ? String(e.custoPercentual) : null,
    minutosPorUnidade: e.minutosPorUnidade != null ? String(e.minutosPorUnidade) : null,
    regimeMo: e.regimeMo ?? "qualquer",
    ordem: idx,
  }));
}

/**
 * Garante base única entre Pedidos (produtos_comerciais do Conta Azul) e Custos (fichas):
 * todo produto ativo na operação possui ficha vinculada (adota órfã compatível ou cria com defaults inteligentes).
 */
type ResultadoSincronizacaoCatalogo = { adotadas: number; criadas: number; nomesAtualizados: number };

/** Chamadas simultâneas (várias telas abertas) criavam a mesma ficha duas vezes. */
const sincronizacaoEmAndamento = new Map<number, Promise<ResultadoSincronizacaoCatalogo>>();

export function sincronizarCatalogoComFichasCusto(projetoId: number): Promise<ResultadoSincronizacaoCatalogo> {
  const atual = sincronizacaoEmAndamento.get(projetoId);
  if (atual) return atual;
  const execucao = sincronizarCatalogoComFichasCustoUnico(projetoId).finally(() => {
    sincronizacaoEmAndamento.delete(projetoId);
  });
  sincronizacaoEmAndamento.set(projetoId, execucao);
  return execucao;
}

async function sincronizarCatalogoComFichasCustoUnico(
  projetoId: number,
): Promise<ResultadoSincronizacaoCatalogo> {
  let produtos: ProdutoComercialUnificado[] = [];
  try {
    const prisma = getComercialPrisma();
    const rows = await prisma.produtoComercial.findMany({
      where: { ativo: true, importadoOperacao: true },
      select: {
        id: true,
        nome: true,
        sku: true,
        categoria: true,
        precoBase: true,
        ativo: true,
        importadoOperacao: true,
        statusContaAzul: true,
        contaAzulProdutoId: true,
      },
      orderBy: { nome: "asc" },
    });
    produtos = rows.map((r) => ({
      ...r,
      precoBase: r.precoBase != null ? Number(r.precoBase) : null,
    }));
  } catch {
    return { adotadas: 0, criadas: 0, nomesAtualizados: 0 };
  }

  if (produtos.length === 0) return { adotadas: 0, criadas: 0, nomesAtualizados: 0 };

  const [fichas, insumos, mapRows, receitas] = await Promise.all([
    custosProdutoDb.listCustosProdutoFichas(projetoId),
    insumosDb.listInsumos(projetoId),
    mapDb.listComercialMap(projetoId),
    receitasMixPorProduto(),
  ]);

  const map = new Map(mapRows.map((m) => [m.produtoComercialId, m]));
  const fichaPorProduto = new Map<string, (typeof fichas)[number]>();
  for (const f of fichas) {
    if (f.produtoComercialId && !fichaPorProduto.has(f.produtoComercialId)) {
      fichaPorProduto.set(f.produtoComercialId, f);
    }
  }
  const orfas = fichas.filter((f) => !f.produtoComercialId);
  const orfasUsadas = new Set<number>();

  let adotadas = 0;
  let criadas = 0;
  let nomesAtualizados = 0;

  const faltantes = produtos.filter((p) => !fichaPorProduto.has(p.id));
  if (faltantes.length > 0) {
    const [equipesRows, modoMo] = await Promise.all([
      moEquipeDb.listMoEquipes(projetoId),
      moEquipeDb.getModoCustoMoEquipe(projetoId),
    ]);
    const mapaHora = mapaCustoHoraProcessamento(equipesRows.map(mapMoEquipeRowToInput), modoMo);

    for (const p of faltantes) {
      const nomeLimpo = limparCodigoParenteses(p.nome);
      const temGramasNoNome = /\d+\s*(?:g|gr)\b/i.test(nomeLimpo);

      // 1) Tenta adotar ficha órfã criada manualmente antes da importação do Conta Azul
      if (!temGramasNoNome) {
        const chaveProd = chaveInsumo(nomeLimpo, p.categoria);
        const procProd = produtoIndicaProcessamentoIndustrial(nomeLimpo);
        const candidata = orfas.find((f) => {
          if (orfasUsadas.has(f.id)) return false;
          if (/\d+\s*(?:g|gr)\b/i.test(f.nome)) return false;
          return (
            chaveInsumo(f.nome, f.categoria) === chaveProd &&
            produtoIndicaProcessamentoIndustrial(f.nome) === procProd
          );
        });
        if (candidata) {
          orfasUsadas.add(candidata.id);
          await custosProdutoDb.updateCustoProdutoFicha(projetoId, candidata.id, {
            produtoComercialId: p.id,
            nome: p.nome.trim(),
            ...(candidata.precoVendaReferencia == null && p.precoBase != null
              ? { precoVendaReferencia: String(p.precoBase) }
              : {}),
          });
          adotadas += 1;
          continue;
        }
      }

      // 2) Cria ficha automática já integrada ao catálogo, insumo e receita
      const m = resolverMapeamentoEfetivo(p.id, p.nome, p.categoria, map);
      const config = await modelosDb.resolveProcessoConfigForModelo(
        projetoId,
        m.processoModeloId,
        mapaHora,
      );
      const modeloRecord =
        m.processoModeloId != null
          ? await modelosDb.getProcessoModeloById(projetoId, m.processoModeloId)
          : await modelosDb.getDefaultProcessoModelo(projetoId);
      const etapasPadrao = modeloRecord
        ? etapasProcessoDeModelo(m.perfilProcesso, m.categoriaCusto, modeloRecord, mapaHora)
        : etapasProcessoPadraoParaPerfil(m.perfilProcesso, m.categoriaCusto, config);

      const receita = receitas.get(p.id);
      const ehMix =
        (receita != null && receita.componentes.length >= 2) ||
        ehMixReceita({ nome: p.nome, categoria: m.categoriaCusto });
      const insumoSugerido = !ehMix ? insumoAutoParaProduto(nomeLimpo, insumos) : null;

      const kgExtraido = extrairKgDoNome(nomeLimpo);
      const vendePorKg =
        !temGramasNoNome && /\bkg\b/i.test(nomeLimpo) && !/\b\d+(?:[.,]\d+)?\s*kg\b/i.test(nomeLimpo);
      const kgReceita = receita ? gramasTotaisReceita(receita) / 1000 : null;
      const kgModelo =
        modeloRecord?.linhaProcesso.kgPorUnidadeRef != null &&
        modeloRecord.linhaProcesso.kgPorUnidadeRef > 0
          ? modeloRecord.linhaProcesso.kgPorUnidadeRef
          : null;
      const kgFinal =
        m.kgPorUnidade ??
        kgExtraido ??
        (kgReceita != null && kgReceita > 0 ? kgReceita : null) ??
        (m.categoriaCusto === "flores" ? kgModelo : null) ??
        (vendePorKg ? 1 : null);

      const modoMp =
        insumoSugerido?.modoCompra === "unidade"
          ? "unidade"
          : m.categoriaCusto === "flores"
            ? "kg"
            : (m.modoCompraMp ?? "kg");

      await mapDb.upsertComercialMap(projetoId, [
        {
          produtoComercialId: p.id,
          categoriaCusto: m.categoriaCusto,
          perfilProcesso: m.perfilProcesso,
          kgPorUnidade: kgFinal,
          modoCompraMp: modoMp,
          processoModeloId: m.processoModeloId ?? null,
        },
      ]);

      const fichaId = await custosProdutoDb.insertCustoProdutoFicha({
        projetoId,
        tipo: ehMix && receita && receita.componentes.length >= 2 ? "mix" : "revenda_processada",
        categoria: m.categoriaCusto,
        nome: p.nome.trim(),
        produtoComercialId: p.id,
        unidadeVenda: vendePorKg ? "kg" : "unidade",
        precoVendaReferencia: p.precoBase != null ? String(p.precoBase) : null,
        precoVendaReferenciaModo: p.precoBase != null ? "manual" : "automatico",
        kgBrutoPorUnidade: kgFinal != null ? String(kgFinal) : null,
        modoCompraMp: modoMp,
        insumoId: insumoSugerido?.id ?? null,
        perdaLavagemPct: "0",
        perdaDescasquePct: "0",
        perdaSelecaoPct: "0",
        ordem: 0,
        ativo: false,
      });
      await custosProdutoDb.replaceComponentesEtapas(fichaId, [], etapasPadraoParaDb(etapasPadrao));

      const criada = await custosProdutoDb.getCustoProdutoFichaById(projetoId, fichaId);
      if (criada) {
        const calc = await calcularFichaCompleta(projetoId, criada);
        if ((calc.alertas?.length ?? 0) === 0 && calc.custoPorUnidade != null && calc.custoPorUnidade > 0) {
          await custosProdutoDb.updateCustoProdutoFicha(projetoId, fichaId, { ativo: true });
        }
      }
      criadas += 1;
    }
  }

  return { adotadas, criadas, nomesAtualizados };
}

export async function mapaProdutosComerciaisPorIds(
  ids: string[],
): Promise<Map<string, ProdutoComercialUnificado>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  const out = new Map<string, ProdutoComercialUnificado>();
  if (unique.length === 0) return out;
  try {
    const prisma = getComercialPrisma();
    const rows = await prisma.produtoComercial.findMany({
      where: { id: { in: unique } },
      select: {
        id: true,
        nome: true,
        sku: true,
        categoria: true,
        precoBase: true,
        ativo: true,
        importadoOperacao: true,
        statusContaAzul: true,
        contaAzulProdutoId: true,
      },
    });
    for (const r of rows) {
      out.set(r.id, {
        ...r,
        precoBase: r.precoBase != null ? Number(r.precoBase) : null,
      });
    }
  } catch {
    /* comercial opcional */
  }
  return out;
}
