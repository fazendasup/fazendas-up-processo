import { describe, expect, it } from "vitest";
import { rotuloAgendaCiclo } from "./ciclosRotuloAgenda";

describe("rótulo da agenda de ciclos", () => {
  it("data anterior a hoje entra como hoje", () => {
    const r = rotuloAgendaCiclo("2026-12-20", "2026-12-26");
    expect(r.atrasada).toBe(false);
    expect(r.hoje).toBe(true);
    expect(r.texto).toBe("Hoje");
  });

  it("mantém próxima só para data futura", () => {
    expect(rotuloAgendaCiclo("2026-12-28", "2026-12-26").texto).toBe("Próxima: 28/12/2026");
    expect(rotuloAgendaCiclo("2026-12-26", "2026-12-26").texto).toBe("Hoje");
  });
});
