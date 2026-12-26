/** Rótulo de agenda: data vencida nunca se chama Próxima. */

export function diasEntreYmd(inicio: string, fim: string): number {
  const a = Date.parse(`${inicio}T12:00:00-04:00`);
  const b = Date.parse(`${fim}T12:00:00-04:00`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function dataBrDeYmd(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(ymd)) return ymd;
  return ymd.slice(0, 10).split("-").reverse().join("/");
}

export function rotuloAgendaCiclo(
  ymd: string | null | undefined,
  hojeYmd: string,
): { texto: string; atrasada: boolean; hoje: boolean; dias: number } {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) {
    return { texto: "Sem data prevista", atrasada: false, hoje: false, dias: 0 };
  }
  const dia = ymd.slice(0, 10);
  const dias = diasEntreYmd(dia, hojeYmd);
  if (dias > 0) {
    return {
      texto: dias === 1 ? "Atrasada há 1 dia" : `Atrasada há ${dias} dias`,
      atrasada: true,
      hoje: false,
      dias,
    };
  }
  if (dias === 0) {
    return { texto: "Hoje", atrasada: false, hoje: true, dias: 0 };
  }
  return { texto: `Próxima: ${dataBrDeYmd(dia)}`, atrasada: false, hoje: false, dias };
}
