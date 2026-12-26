import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { precoPorMetaCentavos } from "@shared/custosPrecoContaAzul";
import { getComercialPrisma } from "./comercial/db";
import { getComercialEnv } from "./comercial/env";
import { getComercialOwnerProjetoId } from "./comercial/owner-projeto";
import { contaAzulGet, contaAzulPatch, createContaAzulHttp } from "./comercial/integrations/conta-azul/conta-azul.client";
import { mapProdutoContaAzulItem } from "./comercial/integrations/conta-azul/mappers";
import { ensureValidAccessToken } from "./comercial/integrations/conta-azul/sync.service";
import { getCustoProdutoFichaById } from "./custosProdutoDb";
import { calcularFichaCompleta } from "./custosProdutoResolver";

export const produtoPrecoInput = z.object({
  fichaId: z.number().int().positive(),
  produtoId: z.string().min(1).max(64),
  contaAzulId: z.string().min(1).max(64),
});

export const publicarPrecoInput = produtoPrecoInput.extend({
  margemPct: z.number().min(0).lt(100).multipleOf(0.01),
  personalizada: z.boolean(),
  anterior: z.number().int().nonnegative().lt(1e14),
  novo: z.number().int().positive().lt(1e14),
});

type Produto = z.infer<typeof produtoPrecoInput>;
type Publicacao = z.infer<typeof publicarPrecoInput>;
const emAndamento = new Set<string>();

export async function exigirProjetoComercial(projetoId: number, comercialAtivo?: boolean) {
  if (!comercialAtivo || projetoId !== await getComercialOwnerProjetoId()) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Atualize preços somente no projeto comercial principal." });
  }
}

function conflito(message: string): never {
  throw new TRPCError({ code: "CONFLICT", message });
}

async function obterFicha(projetoId: number, item: Produto) {
  const ficha = await getCustoProdutoFichaById(projetoId, item.fichaId);
  if (!ficha?.ativo || ficha.produtoComercialId !== item.produtoId) {
    return conflito("Ficha inativa ou vínculo alterado. Recarregue a lista.");
  }
  const produto = await getComercialPrisma().produtoComercial.findFirst({
    where: { id: item.produtoId, contaAzulProdutoId: item.contaAzulId, ativo: true, importadoOperacao: true },
    select: { sku: true },
  });
  if (!produto) return conflito("Produto fora da operação ou vínculo com o Conta Azul alterado.");
  return { ficha, sku: produto.sku };
}

async function abrirCatalogo(item: Produto, sku: string | null) {
  const env = getComercialEnv();
  const cred = await ensureValidAccessToken(getComercialPrisma(), env);
  if (!cred?.accessToken) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Reconecte o Conta Azul." });
  const http = createContaAzulHttp(env, cred.accessToken);
  const path = `/v1/produtos/${encodeURIComponent(item.contaAzulId)}`;
  async function consultar() {
    const raw = await contaAzulGet<Record<string, unknown>>(http, path);
    const p = mapProdutoContaAzulItem(raw);
    const status = typeof raw?.status === "string" ? raw.status.trim().toUpperCase() : "";
    if (!p || p.id !== item.contaAzulId || (sku && p.codigo !== sku) ||
        raw.ativo === false || (status ? status !== "ATIVO" : raw.ativo !== true) ||
        raw.formato === "VARIACAO") {
      return conflito("Verifique o código, o status e a apresentação no Conta Azul.");
    }
    if (p.valorVenda == null || p.valorVenda < 0) return conflito("Preço atual indisponível no Conta Azul.");
    const centavos = Math.round(p.valorVenda * 100);
    if (Math.abs(p.valorVenda * 100 - centavos) > 1e-6) return conflito("O preço atual tem mais de duas casas decimais.");
    return centavos;
  }
  return {
    consultar,
    // Não repetir um PATCH incerto: primeiro é preciso reler o preço remoto.
    publicar: (centavos: number) => contaAzulPatch(http, path, { valor_venda: centavos / 100 }, 1),
  };
}

export async function consultarPrecoContaAzul(projetoId: number, item: Produto) {
  const { sku } = await obterFicha(projetoId, item);
  return (await abrirCatalogo(item, sku)).consultar();
}

let historicoPronto = false;
async function historico() {
  const db = getComercialPrisma();
  if (!historicoPronto) {
    await db.$executeRaw`CREATE TABLE IF NOT EXISTS custos_precos_conta_azul (
      id VARCHAR(36) NOT NULL PRIMARY KEY, projeto_id INT NOT NULL, usuario_id INT NOT NULL,
      ficha_id INT NOT NULL, produto_id VARCHAR(64) NOT NULL, conta_azul_id VARCHAR(64) NOT NULL,
      margem_pct DECIMAL(5,2) NOT NULL, personalizada TINYINT NOT NULL,
      anterior_centavos BIGINT NOT NULL, novo_centavos BIGINT NOT NULL,
      estado VARCHAR(24) NOT NULL, criado_em DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      INDEX idx_precos_ca (projeto_id, estado, criado_em)
    )`;
    historicoPronto = true;
  }
  return db;
}

/** Só a última escolha confirmada de cada produto vale para a próxima tabela. */
export async function margensPublicadas(projetoId: number) {
  const db = await historico();
  const rows = await db.$queryRaw<Array<{ produtoId: string; margem: string }>>`
    SELECT produto_id AS produtoId, CAST(margem_pct AS CHAR) AS margem FROM (
      SELECT produto_id, margem_pct, personalizada,
        ROW_NUMBER() OVER (PARTITION BY produto_id ORDER BY criado_em DESC, id DESC) AS ordem
      FROM custos_precos_conta_azul WHERE projeto_id=${projetoId} AND estado='confirmado'
    ) ultimas WHERE ordem=1 AND personalizada=1`;
  return Object.fromEntries(rows.map(r => [r.produtoId, Number(r.margem)])) as Record<string, number>;
}

export async function publicarPrecoContaAzul(projetoId: number, usuarioId: number, item: Publicacao) {
  if (emAndamento.has(item.contaAzulId)) return conflito("Já existe uma atualização em andamento para este produto.");
  emAndamento.add(item.contaAzulId);
  try {
    const { ficha, sku } = await obterFicha(projetoId, item);
    const calculo = await calcularFichaCompleta(projetoId, ficha);
    if (precoPorMetaCentavos(calculo, item.margemPct) !== item.novo) {
      return conflito("O custo mudou ou está incompleto. Atualize a ficha e revise o preço.");
    }
    const ca = await abrirCatalogo(item, sku);
    const db = await historico();
    const atual = await ca.consultar();
    if (atual !== item.anterior) return conflito("O preço no Conta Azul mudou. Revise novamente.");
    const id = randomUUID();
    await db.$executeRaw`INSERT INTO custos_precos_conta_azul
      (id, projeto_id, usuario_id, ficha_id, produto_id, conta_azul_id, margem_pct, personalizada,
       anterior_centavos, novo_centavos, estado)
      VALUES (${id}, ${projetoId}, ${usuarioId}, ${ficha.id}, ${item.produtoId}, ${item.contaAzulId},
        ${item.margemPct}, ${Number(item.personalizada)}, ${atual}, ${item.novo}, 'pendente')`;
    if (atual !== item.novo) {
      let erroEnvio: unknown;
      try {
        await ca.publicar(item.novo);
      } catch (err) {
        erroEnvio = err;
      }
      const verificado = await ca.consultar().catch(() => null);
      if (verificado !== item.novo) {
        await db.$executeRaw`UPDATE custos_precos_conta_azul SET estado='nao_confirmado' WHERE id=${id}`;
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: erroEnvio instanceof Error
            ? `Envio não confirmado. ${erroEnvio.message}`
            : "Não foi possível confirmar o preço. Confira o Conta Azul antes de tentar novamente.",
        });
      }
    }
    try {
      await db.$transaction(async tx => {
        const sync = await tx.produtoComercial.updateMany({
          where: { id: item.produtoId, contaAzulProdutoId: item.contaAzulId },
          data: { precoBase: item.novo / 100 },
        });
        if (sync.count !== 1) throw new Error("Vínculo alterado");
        await tx.$executeRaw`UPDATE custos_precos_conta_azul SET estado='confirmado' WHERE id=${id}`;
      });
    } catch {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Preço confirmado no Conta Azul. Sincronize o catálogo para atualizar o ERP." });
    }
    return { alterado: atual !== item.novo };
  } finally {
    emAndamento.delete(item.contaAzulId);
  }
}
