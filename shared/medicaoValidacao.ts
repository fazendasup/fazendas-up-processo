/** Faixas plausíveis de medição. Fora do ideal ainda pode salvar; valor impossível não. */

export const PH_MIN_PLAUSIVEL = 3;
export const PH_MAX_PLAUSIVEL = 9;
export const EC_MIN_PLAUSIVEL = 0;
export const EC_MAX_PLAUSIVEL = 8;
export const TEMP_MIN_PLAUSIVEL = 0;
export const TEMP_MAX_PLAUSIVEL = 45;

export function erroMedicao(input: {
  ec: number;
  ph: number;
  temperaturaAgua?: number | null;
}): string | null {
  if (!Number.isFinite(input.ec) || !Number.isFinite(input.ph)) {
    return "Informe EC e pH com números válidos.";
  }
  if (input.ph <= 0) return "pH zero não pode ser salvo. Confira a leitura.";
  if (input.ph < PH_MIN_PLAUSIVEL || input.ph > PH_MAX_PLAUSIVEL) {
    return `pH fora da faixa possível (${String(PH_MIN_PLAUSIVEL).replace(".", ",")} a ${String(PH_MAX_PLAUSIVEL).replace(".", ",")}). Confira a leitura.`;
  }
  if (input.ec < EC_MIN_PLAUSIVEL) return "EC negativa não pode ser salva.";
  if (input.ec > EC_MAX_PLAUSIVEL) {
    return `EC acima de ${String(EC_MAX_PLAUSIVEL).replace(".", ",")} mS/cm não é plausível. Confira a leitura.`;
  }
  if (input.temperaturaAgua != null) {
    if (!Number.isFinite(input.temperaturaAgua)) return "Informe a temperatura da água.";
    if (input.temperaturaAgua < TEMP_MIN_PLAUSIVEL || input.temperaturaAgua > TEMP_MAX_PLAUSIVEL) {
      return `Temperatura da água fora da faixa possível (${TEMP_MIN_PLAUSIVEL} °C a ${TEMP_MAX_PLAUSIVEL} °C).`;
    }
  }
  return null;
}

export function idadeMedicaoTexto(dataHora: string | Date, agora = Date.now()): { texto: string; recente: boolean } {
  const ts = new Date(dataHora).getTime();
  if (!Number.isFinite(ts)) return { texto: "Sem horário da medição", recente: false };
  const horas = Math.max(0, Math.round((agora - ts) / 3_600_000));
  if (horas < 1) return { texto: "Medida há menos de 1 hora", recente: true };
  if (horas < 36) return { texto: horas === 1 ? "Medida há 1 hora" : `Medida há ${horas} horas`, recente: true };
  const dias = Math.max(1, Math.round(horas / 24));
  return { texto: dias === 1 ? "Medida há 1 dia" : `Medida há ${dias} dias`, recente: false };
}
