import { describe, expect, it } from "vitest";
import { rotuloAgendaCiclo } from "./ciclosRotuloAgenda";

describe("rótulo da agenda de ciclos", () => {
  it("chama data vencida de atrasada e não de próxima", () => {
    const r = rotuloAgendaCiclo("2026-12-20", "2026-12-26");
    expect(r.atrasada).toBe(true);
    expect(r.texto).toBe("Atrasada há 6 dias");
    expect(r.texto.toLowerCase()).not.toContain("próxima");
  });

  it("mantém próxima só para data futura", () => {
    expect(rotuloAgendaCiclo("2026-12-28", "2026-12-26").texto).toBe("Próxima: 28/12/2026");
    expect(rotuloAgendaCiclo("2026-12-26", "2026-12-26").texto).toBe("Hoje");
  });
});
