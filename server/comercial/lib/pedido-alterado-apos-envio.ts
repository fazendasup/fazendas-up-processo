import type { PrismaClient } from "../generated/prisma/index.js";

type ItemComparavel = { produtoId: string; quantidade: unknown; precoUnit?: unknown };
type ItemAuditavel = ItemComparavel & { produtoNome?: string };

function num(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function resumoItens(itens: ItemComparavel[]): Map<string, { quantidade: number; valor: number }> {
  const out = new Map<string, { quantidade: number; valor: number }>();
  for (const item of itens) {
    const atual = out.get(item.produtoId) ?? { quantidade: 0, valor: 0 };
    const qtd = num(item.quantidade);
    atual.quantidade += qtd;
    atual.valor += qtd * num(item.precoUnit);
    out.set(item.produtoId, atual);
  }
  return out;
}

export function pedidoJaEnviadoAoContaAzul(statusEnvio: string | null | undefined): boolean {
  return statusEnvio === "ENVIADO_VENDA" || statusEnvio === "ENVIADO_ORCAMENTO";
}

/** O que vai para o CA mudou (itens, quantidades, preços ou frete cortesia)? Observação/status não contam. */
export function alteracaoAfetaContaAzul(input: {
  antes: { itens: ItemComparavel[]; freteCortesia: boolean };
  depois: { itens: ItemComparavel[]; freteCortesia: boolean };
}): boolean {
  if (input.antes.freteCortesia !== input.depois.freteCortesia) return true;
  const a = resumoItens(input.antes.itens);
  const b = resumoItens(input.depois.itens);
  const ids = new Set([...Array.from(a.keys()), ...Array.from(b.keys())]);
  for (const id of Array.from(ids)) {
    const x = a.get(id) ?? { quantidade: 0, valor: 0 };
    const y = b.get(id) ?? { quantidade: 0, valor: 0 };
    if (Math.abs(x.quantidade - y.quantidade) > 0.0001) return true;
    if (Math.abs(x.valor - y.valor) > 0.005) return true;
  }
  return false;
}

function itensParaEvento(itens: ItemAuditavel[]) {
  return itens.map((i) => ({
    produtoNome: i.produtoNome ?? i.produtoId,
    quantidade: num(i.quantidade),
    precoUnit: i.precoUnit == null ? null : num(i.precoUnit),
  }));
}

/** Marca o pedido como desatualizado no CA (até reenviar) e registra o antes/depois. Nunca derruba o salvamento. */
export async function marcarAlteradoAposEnvioCa(
  prisma: PrismaClient,
  input: {
    pedidoId: string;
    pedidoContaAzulId: string | null;
    usuario: { id: string; nome: string };
    antes: ItemAuditavel[];
    depois: ItemAuditavel[];
  },
): Promise<void> {
  try {
    await prisma.pedidoOperacional.update({
      where: { id: input.pedidoId },
      data: { alteradoAposEnvioCaEm: new Date() },
    });
    await prisma.pedidoConciliacaoEvento.create({
      data: {
        pedidoOperacionalId: input.pedidoId,
        pedidoContaAzulId: input.pedidoContaAzulId ?? undefined,
        tipo: "ALTERADO_APOS_ENVIO",
        antes: { itens: itensParaEvento(input.antes) },
        depois: { itens: itensParaEvento(input.depois) },
        usuarioId: input.usuario.id,
        usuarioNome: input.usuario.nome,
      },
    });
  } catch (err) {
    console.warn("[pedido-alterado-apos-envio] marcação ignorada:", err);
  }
}
