/**
 * Regras da cópia semanal de pedidos operacionais.
 *
 * Fonte preferida: padrão da regra comercial (não propaga edição mid-week).
 * Sem padrão: fallback para a emissão da semana anterior, para o botão
 * "Trazer planos/recorrentes" continuar útil enquanto o template não foi preenchido.
 */

export type FonteCopiaSemanal = "padrao" | "semana_anterior";

export function inicioDiaCopia(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

/** Data na semana operacional (seg→dom) para um getDay() 0=Dom … 6=Sáb. */
export function dataNaSemanaPorDowCopia(semanaInicio: Date, dow: number): Date {
  const offset = (dow + 6) % 7;
  const out = new Date(semanaInicio);
  out.setDate(out.getDate() + offset);
  return inicioDiaCopia(out);
}

export function adicionarDiasCopia(d: Date, dias: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + dias);
  return out;
}

export function chaveDestinoCopia(contaAzulCustomerId: string, data: Date): string {
  const local = inicioDiaCopia(data);
  const y = local.getFullYear();
  const m = String(local.getMonth() + 1).padStart(2, "0");
  const day = String(local.getDate()).padStart(2, "0");
  return `${contaAzulCustomerId}:${y}-${m}-${day}`;
}

export function fonteCopiaSemanal(diasComPadrao: number): FonteCopiaSemanal {
  return diasComPadrao > 0 ? "padrao" : "semana_anterior";
}

/**
 * Dia de destino ao copiar a emissão anterior.
 * Com dias na regra: 1º pedido → 1º dia, 2º → 2º, etc.
 * Sem dias: mesmo dia da semana, +7.
 */
export function dataDestinoFallbackSemanaAnterior(opts: {
  semanaDestinoInicio: Date;
  dataOrigem: Date;
  diasRegra: number[];
  indicePedidoCliente: number;
}): Date {
  if (opts.diasRegra.length > 0) {
    const dow =
      opts.diasRegra[Math.min(opts.indicePedidoCliente, opts.diasRegra.length - 1)]!;
    return dataNaSemanaPorDowCopia(opts.semanaDestinoInicio, dow);
  }
  return inicioDiaCopia(adicionarDiasCopia(opts.dataOrigem, 7));
}

export function mensagemCopiaSemanal(opts: {
  criados: number;
  copiadosDoPadrao: number;
  copiadosDaSemanaAnterior: number;
  ignorados: number;
  semPadrao: number;
  semOrigem: number;
  falhasEspaco: number;
}): string | undefined {
  const partes: string[] = [];
  if (opts.copiadosDoPadrao > 0) {
    partes.push(`${opts.copiadosDoPadrao} a partir do padrão da regra`);
  }
  if (opts.copiadosDaSemanaAnterior > 0) {
    partes.push(
      `${opts.copiadosDaSemanaAnterior} a partir da emissão da semana anterior (cliente sem padrão)`,
    );
  }
  if (opts.ignorados > 0) {
    partes.push(`${opts.ignorados} ignorado(s)`);
  }
  if (opts.semOrigem > 0) {
    partes.push(`${opts.semOrigem} cliente(s) sem pedido na semana anterior`);
  }
  if (opts.falhasEspaco > 0) {
    partes.push(
      `${opts.falhasEspaco} falharam por falta de espaço (rode /api/diagnostico/espaco/liberar e copie de novo)`,
    );
  }
  if (partes.length === 0) return undefined;
  if (opts.criados === 0) {
    return `Nenhum pedido novo foi copiado. ${partes.join(". ")}.`;
  }
  return `Copiados ${opts.criados}. ${partes.join(". ")}.`;
}
