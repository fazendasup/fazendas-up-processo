import { chaveInsumo, type InsumoCalculoInput } from "./custosInsumo";
import { fatorAproveitamento } from "./custosProduto";

/** Receita do mix (Pedidos › Estoque vivo): gramas de cada produto por 1 unidade do mix. */
export type ReceitaMix = {
  mixId: string;
  nome: string;
  produtoReferenciaId: string;
  /** Perda da receita (%). Quando > 0 substitui as perdas padrão dos insumos. */
  perdaPct: number;
  componentes: Array<{ produtoId: string; produtoNome: string; gramas: number }>;
};

export type InsumoParaReceita = InsumoCalculoInput & { id: number; nome: string };

/** Ligação explícita produto do componente → insumo (null = «nenhum», sem auto). */
export type MapaInsumoComponente = Map<string, number | null>;

export type OrigemInsumoComponente = "manual" | "auto" | "nenhum";

export type ComponenteReceitaResolvido = {
  produtoId: string;
  produtoNome: string;
  gramas: number;
  insumoId: number | null;
  insumoNome: string | null;
  origem: OrigemInsumoComponente;
  /** Ligação escolhida pelo usuário (inclusive «nenhum»); false = sugestão pelo nome. */
  explicito: boolean;
  /** R$/kg do insumo (unidade → preço ÷ kg/un). */
  custoKg: number | null;
  /** Kg comprado (bruto) por unidade do mix, já com perdas. */
  kgBruto: number;
  custo: number | null;
  alerta: string | null;
};

/** Receita entra no custo só quando combina 2+ produtos; 1 item é só porcionamento. */
export const MIN_COMPONENTES_RECEITA_CUSTO = 2;

export function receitaEntraNoCusto(r: ReceitaMix | null | undefined): r is ReceitaMix {
  return r != null && r.componentes.filter((c) => c.gramas > 0).length >= MIN_COMPONENTES_RECEITA_CUSTO;
}

/**
 * Sugere o insumo de um produto pelo nome: chave igual, senão a chave mais longa que seja prefixo
 * (palavra inteira) de uma da outra. Ex.: «Repolho Roxo Kg (REPOL7)» → «Repolho roxo».
 */
export function insumoAutoParaProduto<T extends { id: number; nome: string }>(
  nomeProduto: string,
  insumos: T[],
): T | null {
  const chave = chaveInsumo(nomeProduto);
  if (!chave) return null;
  const exato = insumos.find((i) => chaveInsumo(i.nome) === chave);
  if (exato) return exato;
  let melhor: T | null = null;
  let melhorLen = 0;
  let empate = false;
  for (const i of insumos) {
    const ci = chaveInsumo(i.nome);
    if (!ci) continue;
    const [curta, longa] = ci.length <= chave.length ? [ci, chave] : [chave, ci];
    if (!longa.startsWith(`${curta} `)) continue;
    if (curta.length > melhorLen) {
      melhor = i;
      melhorLen = curta.length;
      empate = false;
    } else if (curta.length === melhorLen) {
      empate = true;
    }
  }
  return empate ? null : melhor;
}

export function custoKgDoInsumo(insumo: InsumoCalculoInput): number | null {
  const preco = insumo.preco;
  if (preco == null || !(preco > 0)) return null;
  if (insumo.modoCompra === "unidade") {
    const kgUn = insumo.kgPorUnidadeCompra;
    return kgUn != null && kgUn > 0 ? preco / kgUn : null;
  }
  return preco;
}

export function resolverComponentesReceita(
  receita: ReceitaMix,
  insumos: InsumoParaReceita[],
  mapa: MapaInsumoComponente,
): ComponenteReceitaResolvido[] {
  const porId = new Map(insumos.map((i) => [i.id, i]));
  return receita.componentes
    .filter((c) => c.gramas > 0)
    .map((c) => {
      let insumo: InsumoParaReceita | null = null;
      let origem: OrigemInsumoComponente = "nenhum";
      if (mapa.has(c.produtoId)) {
        const id = mapa.get(c.produtoId);
        insumo = id != null ? (porId.get(id) ?? null) : null;
        origem = insumo ? "manual" : "nenhum";
      } else {
        insumo = insumoAutoParaProduto(c.produtoNome, insumos);
        origem = insumo ? "auto" : "nenhum";
      }
      const kgLiquido = c.gramas / 1000;
      const perdas =
        receita.perdaPct > 0
          ? [receita.perdaPct]
          : insumo
            ? [insumo.perdaLavagemPct ?? 0, insumo.perdaDescasquePct ?? 0, insumo.perdaSelecaoPct ?? 0]
            : [];
      const f = fatorAproveitamento(perdas);
      const kgBruto = f > 0 ? kgLiquido / f : kgLiquido;
      const custoKg = insumo ? custoKgDoInsumo(insumo) : null;
      let alerta: string | null = null;
      if (!insumo) alerta = "sem insumo ligado";
      else if (custoKg == null) {
        alerta =
          insumo.modoCompra === "unidade" && insumo.preco != null && insumo.preco > 0
            ? "insumo por unidade sem kg/un"
            : "insumo sem preço";
      }
      return {
        produtoId: c.produtoId,
        produtoNome: c.produtoNome,
        gramas: c.gramas,
        insumoId: insumo?.id ?? null,
        insumoNome: insumo?.nome ?? null,
        origem,
        explicito: mapa.has(c.produtoId),
        custoKg,
        kgBruto,
        custo: custoKg != null ? custoKg * kgBruto : null,
        alerta,
      };
    });
}

export function gramasTotaisReceita(receita: ReceitaMix): number {
  return receita.componentes.reduce((s, c) => s + (c.gramas > 0 ? c.gramas : 0), 0);
}
