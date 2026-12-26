import { describe, expect, it, vi, afterEach } from "vitest";
import { confirmarContextoGravacao, confirmarExclusaoForte } from "./confirmarProducao";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("confirmação de produção", () => {
  it("mostra projeto, local e ação antes de gravar", () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal("window", { confirm, prompt: vi.fn() });
    expect(
      confirmarContextoGravacao({
        projeto: "Fazenda Vertical Principal",
        local: "Caixa Maturação Principal",
        acao: "Registrar medição de EC e pH",
      }),
    ).toBe(true);
    expect(confirm.mock.calls[0]?.[0]).toContain("Fazenda Vertical Principal");
    expect(confirm.mock.calls[0]?.[0]).toContain("Caixa Maturação Principal");
  });

  it("exclusão só segue com a frase exata", () => {
    const prompt = vi.fn(() => "excluir");
    vi.stubGlobal("window", { confirm: vi.fn(), prompt });
    const pedido = {
      tipo: "ciclo",
      nome: "Cercobin",
      data: "26/12/2026",
      consequencia: "O cadastro some. O histórico de aplicação permanece.",
      frase: "EXCLUIR CICLO",
    };
    expect(confirmarExclusaoForte(pedido)).toBe(false);
    prompt.mockReturnValue("EXCLUIR CICLO");
    expect(confirmarExclusaoForte(pedido)).toBe(true);
    expect(prompt.mock.calls[0]?.[0]).toContain("Cercobin");
    expect(prompt.mock.calls[0]?.[0]).toContain("26/12/2026");
  });
});
