import { describe, expect, it } from "vitest";
import { acumulaPedidosEfetivo } from "./clientes-acumulo-cleanup";

describe("acumulaPedidosEfetivo", () => {
  it("segue a flag da regra para qualquer cliente", () => {
    expect(acumulaPedidosEfetivo(true, "Banzeiro Cozinha Amazônica")).toBe(true);
    expect(acumulaPedidosEfetivo(true, "UNA VITTA")).toBe(true);
    expect(acumulaPedidosEfetivo(true, "Licco Casa Gourmet")).toBe(true);
    expect(acumulaPedidosEfetivo(true, "Spoleto")).toBe(true);
    expect(acumulaPedidosEfetivo(false, "Spoleto")).toBe(false);
    expect(acumulaPedidosEfetivo(false, "Banzeiro")).toBe(false);
  });
});
