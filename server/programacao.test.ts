import { describe, expect, it, vi } from "vitest";
import { grupoDaFuncao, handleProgramacao, nomeCurto, type ProgramacaoData, type ProgramacaoStore } from "./programacao-handler.js";

const data: ProgramacaoData = {
  eventos: [{ id: "e1", data: "2026-12-10", tipo: "coleta", status: "previsto", dealId: null, cliente: "Maria", caminhaoId: "c1", terceiro: false, local: "BH", equipe: ["p1"], freelancers: [] }],
  caminhoes: [{ id: "c1", nome: "KAH3812", modelo: "VW", ativo: true }],
  pessoas: [{ id: "p1", nome: "João", grupo: "motorista", ativo: true }],
  fechadas: [{ id: "d1", nome: "Rosa", origem: "BH", destino: "SP", dataMudanca: "2026-12-28", terceiro: false }],
};

const store = (): ProgramacaoStore => ({ listForProgramacao: vi.fn(async () => data) });
const req = (headers: Record<string, string> = {}) => new Request("https://crm.test/api/whatsapp/assign?op=programacao", { method: "POST", headers });

describe("handleProgramacao", () => {
  it("sem login: 401 e não lê o banco", async () => {
    const s = store();
    const res = await handleProgramacao(req(), { authenticate: async () => ({ id: "u", role: "vendedor" }), store: s });
    expect(res.status).toBe(401);
    expect(s.listForProgramacao).not.toHaveBeenCalled();
  });

  it("sessão inválida: 401", async () => {
    const s = store();
    const res = await handleProgramacao(req({ authorization: "Bearer x" }), { authenticate: async () => null, store: s });
    expect(res.status).toBe(401);
    expect(s.listForProgramacao).not.toHaveBeenCalled();
  });

  it("vendedor logado vê a programação inteira, sem campos sensíveis", async () => {
    const res = await handleProgramacao(req({ authorization: "Bearer jwt" }), { authenticate: async () => ({ id: "u", role: "vendedor" }), store: store() });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true, ...data });
    const all = JSON.stringify(body);
    for (const forbidden of ["salario", "plano_saude", "alimentacao", "vale_transporte", "cbo", "obs", "parceiro", "placa"]) expect(all).not.toContain(forbidden);
  });
});

describe("regras de nome e função", () => {
  it("só motorista e ajudante entram na escala (ignora acento e caixa)", () => {
    expect(grupoDaFuncao("Motorista")).toBe("motorista");
    expect(grupoDaFuncao("AJUDANTE de carga")).toBe("ajudante");
    expect(grupoDaFuncao("Administrativo")).toBe("outro");
    expect(grupoDaFuncao(null)).toBe("outro");
  });

  it("nome curto: apelido ou primeiro nome, nunca o nome completo", () => {
    expect(nomeCurto("João da Silva Santos", null)).toBe("João");
    expect(nomeCurto("Ana Maria", " Aninha ")).toBe("Aninha");
    expect(nomeCurto(null, null)).toBe("");
  });
});
