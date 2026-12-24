import { eq, sql } from "drizzle-orm";
import {
  DEDUCOES_VENDA_PADRAO,
  taxaPagamentoPorUnidade,
  type DeducoesVendaCalculo,
  type DeducoesVendaConfig,
} from "@shared/custosDeducoesVenda";
import { custosDeducoesVendaConfig } from "../drizzle/schema";
import { getComercialPrisma } from "./comercial/db";
import { getDb } from "./db";

let tabelaGarantida = false;

export async function ensureCustosDeducoesVendaTable(): Promise<void> {
  if (tabelaGarantida) return;
  const db = await getDb();
  if (!db) return;
  await db.execute(
    sql.raw(`
CREATE TABLE IF NOT EXISTS \`custos_deducoes_venda_config\` (
  \`projetoId\` int NOT NULL,
  \`impostoPct\` decimal(6,3) NOT NULL DEFAULT 6,
  \`taxaBoletoReais\` decimal(10,2) NOT NULL DEFAULT 2.19,
  \`pctVendasBoleto\` decimal(6,2) NOT NULL DEFAULT 100,
  \`unidadesModo\` enum('auto','manual') NOT NULL DEFAULT 'auto',
  \`unidadesPorVendaManual\` decimal(10,2) NULL,
  \`updatedAt\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`projetoId\`)
)`),
  );
  tabelaGarantida = true;
}

function num(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

type CacheConfig = { em: number; valor: DeducoesVendaConfig };
const cacheConfig = new Map<number, CacheConfig>();
const CACHE_CONFIG_MS = 60_000;

export async function getDeducoesVendaConfig(projetoId: number): Promise<DeducoesVendaConfig> {
  const cached = cacheConfig.get(projetoId);
  if (cached && Date.now() - cached.em < CACHE_CONFIG_MS) return cached.valor;

  let valor: DeducoesVendaConfig = {
    impostoPct: DEDUCOES_VENDA_PADRAO.impostoPct,
    taxaBoletoReais: DEDUCOES_VENDA_PADRAO.taxaBoletoReais,
    pctVendasBoleto: DEDUCOES_VENDA_PADRAO.pctVendasBoleto,
    unidadesModo: "auto",
    unidadesPorVendaManual: null,
  };
  try {
    await ensureCustosDeducoesVendaTable();
    const db = await getDb();
    if (db) {
      const rows = await db
        .select()
        .from(custosDeducoesVendaConfig)
        .where(eq(custosDeducoesVendaConfig.projetoId, projetoId))
        .limit(1);
      const r = rows[0];
      if (r) {
        valor = {
          impostoPct: num(r.impostoPct, valor.impostoPct),
          taxaBoletoReais: num(r.taxaBoletoReais, valor.taxaBoletoReais),
          pctVendasBoleto: num(r.pctVendasBoleto, valor.pctVendasBoleto),
          unidadesModo: r.unidadesModo === "manual" ? "manual" : "auto",
          unidadesPorVendaManual: r.unidadesPorVendaManual != null ? num(r.unidadesPorVendaManual, 0) : null,
        };
      }
    }
  } catch (err) {
    // Sem a tabela/banco o cálculo segue com os padrões, nunca derruba a ficha.
    console.error("[custosDeducoesVenda] falha ao ler configuração:", err);
  }
  cacheConfig.set(projetoId, { em: Date.now(), valor });
  return valor;
}

export async function salvarDeducoesVendaConfig(
  projetoId: number,
  input: DeducoesVendaConfig,
): Promise<void> {
  await ensureCustosDeducoesVendaTable();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const values = {
    impostoPct: String(input.impostoPct),
    taxaBoletoReais: String(input.taxaBoletoReais),
    pctVendasBoleto: String(input.pctVendasBoleto),
    unidadesModo: input.unidadesModo,
    unidadesPorVendaManual: input.unidadesPorVendaManual != null ? String(input.unidadesPorVendaManual) : null,
  };
  await db
    .insert(custosDeducoesVendaConfig)
    .values({ projetoId, ...values })
    .onDuplicateKeyUpdate({ set: values });
  cacheConfig.delete(projetoId);
}

export type MediaUnidadesPorVenda = {
  vendas: number;
  unidades: number;
  unidadesPorVenda: number | null;
  dias: number;
};

const cacheMedia = new Map<string, { em: number; valor: MediaUnidadesPorVenda }>();
const CACHE_MEDIA_MS = 30 * 60_000;

/** Média real de unidades por venda (pedidos Conta Azul não cancelados) na janela recente. */
export function mediaUnidadesPorVenda(
  dias: number = DEDUCOES_VENDA_PADRAO.janelaDias,
): Promise<MediaUnidadesPorVenda> {
  const chave = String(dias);
  const cached = cacheMedia.get(chave);
  if (cached && Date.now() - cached.em < CACHE_MEDIA_MS) return Promise.resolve(cached.valor);
  const emAndamento = mediaEmAndamento.get(chave);
  if (emAndamento) return emAndamento;
  const p = calcularMediaUnidadesPorVenda(dias, chave).finally(() => mediaEmAndamento.delete(chave));
  mediaEmAndamento.set(chave, p);
  return p;
}

const mediaEmAndamento = new Map<string, Promise<MediaUnidadesPorVenda>>();

async function calcularMediaUnidadesPorVenda(dias: number, chave: string): Promise<MediaUnidadesPorVenda> {
  let valor: MediaUnidadesPorVenda = { vendas: 0, unidades: 0, unidadesPorVenda: null, dias };
  try {
    const prisma = getComercialPrisma();
    const desde = new Date(Date.now() - dias * 86_400_000);
    const where = {
      dataPedido: { gte: desde },
      NOT: { statusPedido: { contains: "CANCEL" } },
      itens: { some: {} },
    };
    const [vendas, soma] = await Promise.all([
      prisma.pedido.count({ where }),
      prisma.itemPedido.aggregate({ _sum: { quantidade: true }, where: { pedido: where } }),
    ]);
    const unidades = Number(soma._sum.quantidade ?? 0);
    valor = {
      vendas,
      unidades,
      unidadesPorVenda: vendas > 0 && unidades > 0 ? unidades / vendas : null,
      dias,
    };
  } catch (err) {
    console.error("[custosDeducoesVenda] falha ao calcular média de unidades por venda:", err);
    return valor;
  }
  cacheMedia.set(chave, { em: Date.now(), valor });
  return valor;
}

export type DeducoesVendaResolvidas = {
  config: DeducoesVendaConfig;
  media: MediaUnidadesPorVenda;
  /** Unidades por venda efetivamente usadas no rateio. */
  unidadesPorVenda: number;
  calculo: DeducoesVendaCalculo;
};

export async function resolverDeducoesVenda(projetoId: number): Promise<DeducoesVendaResolvidas> {
  const config = await getDeducoesVendaConfig(projetoId);
  const media = await mediaUnidadesPorVenda();
  const unidadesPorVenda =
    config.unidadesModo === "manual" && (config.unidadesPorVendaManual ?? 0) > 0
      ? (config.unidadesPorVendaManual as number)
      : (media.unidadesPorVenda ?? DEDUCOES_VENDA_PADRAO.unidadesPorVendaFallback);
  return {
    config,
    media,
    unidadesPorVenda,
    calculo: {
      impostoPct: config.impostoPct,
      taxaPagamentoPorUnidade: taxaPagamentoPorUnidade(
        config.taxaBoletoReais,
        config.pctVendasBoleto,
        unidadesPorVenda,
      ),
    },
  };
}
