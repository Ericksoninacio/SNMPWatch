import { describe, expect, it } from "vitest";
import { normalizeTicket, observerIds } from "./glpiTickets";

describe("observerIds", () => {
  it("aceita número, string com vírgulas e array", () => {
    expect(observerIds(7)).toEqual([7]);
    expect(observerIds("7, 8,9")).toEqual([7, 8, 9]);
    expect(observerIds([7, "8"])).toEqual([7, 8]);
    expect(observerIds({ id: 5 })).toEqual([5]);
  });

  it("ignora valores vazios ou inválidos", () => {
    expect(observerIds(null)).toEqual([]);
    expect(observerIds(undefined)).toEqual([]);
    expect(observerIds("")).toEqual([]);
    expect(observerIds("abc")).toEqual([]);
  });
});

describe("normalizeTicket", () => {
  it("mapeia status, prioridade e tipo para rótulos legíveis", () => {
    const ticket = normalizeTicket(
      {
        id: 42,
        name: "Impressora sem papel",
        status: 3,
        priority: 4,
        urgency: 2,
        type: 1,
      },
      null
    );
    expect(ticket.id).toBe(42);
    expect(ticket.title).toBe("Impressora sem papel");
    expect(ticket.status).toBe(3);
    expect(ticket.statusLabel).toBe("Pendente");
    expect(ticket.priorityLabel).toBe("Alta");
    expect(ticket.urgencyLabel).toBe("Baixa");
    expect(ticket.typeLabel).toBe("Incidente");
  });

  it("marca como observado quando o usuário GLPI está na lista de observadores", () => {
    const observado = normalizeTicket(
      { id: 1, name: "A", status: 1, users_id_observer: [5, 9] },
      9
    );
    const naoObservado = normalizeTicket(
      { id: 2, name: "B", status: 1, users_id_observer: [5, 9] },
      10
    );
    const semUsuario = normalizeTicket({ id: 3, name: "C" }, null);
    expect(observado.observedByGlpiUser).toBe(true);
    expect(naoObservado.observedByGlpiUser).toBe(false);
    expect(semUsuario.observedByGlpiUser).toBe(false);
  });

  it("resolve requerente e técnico a partir de ids ou objetos expandidos", () => {
    const ticket = normalizeTicket(
      {
        id: 8,
        name: "Chamado X",
        users_id_requester: { id: 3, name: "Maria" },
        users_id_assign: "João",
        itilcategories_id: { id: 1, name: "Hardware" },
        date: "2026-12-25 08:00:00",
        date_mod: "2026-12-25 09:30:00",
      },
      null
    );
    expect(ticket.requester).toBe("Maria");
    expect(ticket.technician).toBe("João");
    expect(ticket.category).toBe("Hardware");
    expect(ticket.openedAt).toBe("2026-12-25 08:00:00");
    expect(ticket.updatedAt).toBe("2026-12-25 09:30:00");
  });

  it("usa fallbacks quando faltam campos", () => {
    const ticket = normalizeTicket({ id: 99 }, 4);
    expect(ticket.title).toBe("Chamado #99");
    expect(ticket.statusLabel).toBe("—");
    expect(ticket.requester).toBeNull();
    expect(ticket.technician).toBeNull();
    expect(ticket.category).toBeNull();
  });
});
