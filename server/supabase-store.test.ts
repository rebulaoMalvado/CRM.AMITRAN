import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAssignStore, createOsStore, createProgramacaoStore, createPropostaStore, createSdrStore } from "./supabase-store.js";
import { crmBaseUrl, parseSellerPool } from "./company.js";

/**
 * Banco de mentira: cada consulta (`from(tabela)...`) devolve a próxima resposta da fila
 * daquela tabela e guarda o que foi pedido (filtros), para conferirmos as regras da Lixeira.
 */
interface Call {
  table: string;
  ops: Array<[string, unknown[]]>;
}

function fakeDb(responses: Record<string, Array<{ data: unknown; error?: { message: string } | null }>>) {
  const calls: Call[] = [];
  const db = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const answer = () => {
        const next = responses[table]?.shift() ?? { data: null };
        return { data: next.data, error: next.error ?? null };
      };
      const chain: Record<string, unknown> = {};
      for (const op of ["select", "update", "insert", "eq", "neq", "in", "not", "is", "or", "order", "limit", "gte"]) {
        chain[op] = (...args: unknown[]) => {
          call.ops.push([op, args]);
          return chain;
        };
      }
      chain.maybeSingle = async () => answer();
      chain.single = async () => answer();
      chain.then = (resolve: (v: unknown) => unknown) => resolve(answer());
      return chain;
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

const hasOp = (call: Call, name: string, ...args: unknown[]) =>
  call.ops.some(([op, a]) => op === name && args.every((x, i) => a[i] === x));

describe("getDealSeller (dono do negócio para o repasse da conversa)", () => {
  it("devolve o vendedor dono do negócio e ignora negócio na Lixeira", async () => {
    const a = fakeDb({ deals: [{ data: { seller_id: "u-gabriel" } }], profiles: [{ data: { role: "vendedor" } }] });
    expect(await createSdrStore(a.db).getDealSeller("d1")).toBe("u-gabriel");
    expect(hasOp(a.calls[0], "is", "deleted_at", null)).toBe(true);

    const gone = fakeDb({ deals: [{ data: null }] });
    expect(await createSdrStore(gone.db).getDealSeller("d1")).toBeNull();
  });

  it("negócio parado com o Head não conta como 'tem vendedor' (a menos que o Head esteja no revezamento)", async () => {
    const head = fakeDb({ deals: [{ data: { seller_id: "u-head" } }], profiles: [{ data: { role: "head" } }] });
    expect(await createSdrStore(head.db).getDealSeller("d1")).toBeNull();

    const headInPool = fakeDb({ deals: [{ data: { seller_id: "u-head" } }], profiles: [{ data: { role: "head" } }] });
    expect(await createSdrStore(headInPool.db, { sellerPoolIds: ["u-head", "u-raufle"] }).getDealSeller("d1")).toBe("u-head");
  });
});

describe("Lixeira (deals.deleted_at)", () => {
  it("findOpenDealByPhone só olha negócios que NÃO estão na Lixeira", async () => {
    const { db, calls } = fakeDb({ deals: [{ data: [{ id: "d1", telefone: "+55 31 98888-0001" }] }] });
    const id = await createSdrStore(db).findOpenDealByPhone("5531988880001");
    expect(id).toBe("d1");
    expect(hasOp(calls[0], "is", "deleted_at", null)).toBe(true);
    expect(calls[0].table).toBe("deals");
  });

  it("getConversation: negócio ligado que foi para a Lixeira conta como 'sem negócio'", async () => {
    const conv = { id: "c1", deal_id: "d1", status: "ai" };
    const trashed = fakeDb({ crm_conversations: [{ data: conv }], deals: [{ data: { deleted_at: "2026-10-01T00:00:00Z" } }] });
    expect((await createSdrStore(trashed.db).getConversation("c1"))?.deal_id).toBeNull();

    const alive = fakeDb({ crm_conversations: [{ data: conv }], deals: [{ data: { deleted_at: null } }] });
    expect((await createSdrStore(alive.db).getConversation("c1"))?.deal_id).toBe("d1");

    const missing = fakeDb({ crm_conversations: [{ data: conv }], deals: [{ data: null }] });
    expect((await createSdrStore(missing.db).getConversation("c1"))?.deal_id).toBeNull();
  });

  it("getConversation sem negócio ligado não consulta a tabela deals", async () => {
    const { db, calls } = fakeDb({ crm_conversations: [{ data: { id: "c1", deal_id: null } }] });
    await createSdrStore(db).getConversation("c1");
    expect(calls.map((c) => c.table)).toEqual(["crm_conversations"]);
  });

  it("fillDealGaps, getDealAccess e markProposalSent ignoram negócio da Lixeira", async () => {
    const a = fakeDb({ deals: [{ data: null }] });
    await createSdrStore(a.db).fillDealGaps("d1", { origem: "A", destino: "B", dataMudancaIso: "2026-12-01" });
    expect(hasOp(a.calls[0], "is", "deleted_at", null)).toBe(true);
    expect(a.calls).toHaveLength(1); // não tentou atualizar

    const b = fakeDb({ deals: [{ data: null }] });
    expect(await createPropostaStore(b.db).getDealAccess("d1")).toBeNull();
    expect(hasOp(b.calls[0], "is", "deleted_at", null)).toBe(true);

    const c = fakeDb({ deals: [{ data: null }] });
    await createPropostaStore(c.db).markProposalSent("d1");
    expect(hasOp(c.calls[0], "is", "deleted_at", null)).toBe(true);
  });

  it("trocar o responsável da conversa não mexe em negócio da Lixeira", async () => {
    const { db, calls } = fakeDb({
      crm_conversations: [{ data: null }, { data: { assigned_seller_id: "s1", deal_id: "d1" } }],
      deals: [{ data: null }],
    });
    await createAssignStore(db).setAssignedSeller("c1", "s1");
    const dealUpdate = calls.find((c) => c.table === "deals");
    expect(dealUpdate).toBeTruthy();
    expect(hasOp(dealUpdate as Call, "is", "deleted_at", null)).toBe(true);
  });
});

describe("revezamento só entre os vendedores da lista", () => {
  const sellers = (ids: string[]) => ({ data: ids.map((id) => ({ id })) });

  it("sem lista: ninguém é escolhido (o lead fica com o Head)", async () => {
    const { db, calls } = fakeDb({});
    expect(await createSdrStore(db).pickNextSeller()).toBeNull();
    expect(await createSdrStore(db, { sellerPoolIds: [] }).pickNextSeller()).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("primeiro lead vai para o primeiro da lista; depois alterna", async () => {
    const pool = ["raufle", "gabriel"];
    const first = fakeDb({ profiles: [sellers(pool)], deals: [{ data: [] }] });
    expect(await createSdrStore(first.db, { sellerPoolIds: pool }).pickNextSeller()).toBe("raufle");

    const afterRaufle = fakeDb({
      profiles: [sellers(pool)],
      deals: [{ data: [{ seller_id: "raufle" }] }],
    });
    expect(await createSdrStore(afterRaufle.db, { sellerPoolIds: pool }).pickNextSeller()).toBe("gabriel");

    const afterGabriel = fakeDb({
      profiles: [sellers(pool)],
      deals: [{ data: [{ seller_id: "gabriel" }] }],
    });
    expect(await createSdrStore(afterGabriel.db, { sellerPoolIds: pool }).pickNextSeller()).toBe("raufle");
  });

  it("olha o negócio MAIS RECENTE direto (sem recorte de 200 conversas sem ordem) — bug do fim de semana de 14–15/11", async () => {
    const pool = ["raufle", "gabriel"];
    const { db, calls } = fakeDb({ profiles: [sellers(pool)], deals: [{ data: [{ seller_id: "raufle" }] }] });
    expect(await createSdrStore(db, { sellerPoolIds: pool }).pickNextSeller()).toBe("gabriel");
    const dealsCall = calls.find((c) => c.table === "deals") as Call;
    expect(calls.some((c) => c.table === "crm_conversations")).toBe(false);
    expect(hasOp(dealsCall, "order", "created_at")).toBe(true);
    expect(dealsCall.ops.find(([op]) => op === "order")?.[1][1]).toEqual({ ascending: false });
    expect(hasOp(dealsCall, "limit", 1)).toBe(true);
    expect(dealsCall.ops.find(([op]) => op === "select")?.[1][0]).toContain("crm_conversations!inner");
  });

  it("só considera quem é da lista E tem perfil de vendedor ou Head (o banco filtra por role e ids)", async () => {
    const { db, calls } = fakeDb({ profiles: [sellers(["gabriel"])] });
    const next = await createSdrStore(db, { sellerPoolIds: ["raufle", "gabriel"] }).pickNextSeller();
    expect(next).toBe("gabriel"); // raufle não voltou como vendedor válido
    const roleOp = calls[0].ops.find(([op, a]) => op === "in" && a[0] === "role");
    expect(roleOp?.[1][1]).toEqual(["vendedor", "head"]);
    expect(hasOp(calls[0], "in", "id")).toBe(true);
  });
});

describe("revezamento com o Head cobrindo um vendedor", () => {
  it("o Head da lista entra no revezamento e alterna com o vendedor", async () => {
    const pool = ["lucas-head", "gabriel"];
    const sellers = { data: pool.map((id) => ({ id })) };
    const afterLucas = fakeDb({
      profiles: [sellers],
      deals: [{ data: [{ seller_id: "lucas-head" }] }],
    });
    expect(await createSdrStore(afterLucas.db, { sellerPoolIds: pool }).pickNextSeller()).toBe("gabriel");
    const afterGabriel = fakeDb({
      profiles: [sellers],
      deals: [{ data: [{ seller_id: "gabriel" }] }],
    });
    expect(await createSdrStore(afterGabriel.db, { sellerPoolIds: pool }).pickNextSeller()).toBe("lucas-head");
  });
});

describe("company.ts", () => {
  it("parseSellerPool separa ids por vírgula e ignora vazios", () => {
    expect(parseSellerPool(" a , b,,c ")).toEqual(["a", "b", "c"]);
    expect(parseSellerPool(undefined)).toEqual([]);
    expect(parseSellerPool("")).toEqual([]);
  });

  it("crmBaseUrl usa CRM_PUBLIC_URL e, sem ela, o domínio da requisição", () => {
    expect(crmBaseUrl("https://crm.amitran.test/api/x", { CRM_PUBLIC_URL: "https://crm.exemplo.com/" } as NodeJS.ProcessEnv)).toBe("https://crm.exemplo.com");
    expect(crmBaseUrl("https://crm.amitran.test/api/x", {} as NodeJS.ProcessEnv)).toBe("https://crm.amitran.test");
  });
});

describe("createProgramacaoStore (tela Programação, só leitura)", () => {
  const NOW = () => new Date("2026-12-09T15:00:00Z");
  const answers = () => ({
    programacao: [{ data: [{ id: "e1", data: "2026-12-10", tipo: "coleta", status: "previsto", deal_id: "d9", cliente: "Maria", caminhao_id: "c1", terceiro: false, local: "BH", equipe: ["p1", null], freelancers: ["Zé"] }] }],
    caminhoes: [{ data: [{ id: "c1", placa: "KAH3812", apelido: null, modelo: "VW", ativo: true }, { id: "c2", placa: "GKM0C87", apelido: "Grande", modelo: null, ativo: true }] }],
    colaboradores: [{ data: [{ id: "p1", nome: "João da Silva Santos", apelido: null, funcao: "Motorista", ativo: true }, { id: "p2", nome: "Ana Maria", apelido: "Aninha", funcao: "Ajudante de carga", ativo: true }, { id: "p3", nome: "Carlos Souza", apelido: null, funcao: "Administrativo", ativo: true }] }],
    processos: [{ data: [{ deal_id: "d1" }, { deal_id: null }] }],
    deals: [{ data: [{ id: "d1", nome: "Rosa", origem: "BH", destino: "SP", data_mudanca: "2026-12-28", parceiro: "Transp. X" }, { id: "d2", nome: "Fora do processo", origem: "", destino: "", data_mudanca: null, parceiro: null }] }],
  });

  it("devolve só o que a tela mostra e nunca pede salário, plano de saúde ou observação", async () => {
    const { db, calls } = fakeDb(answers());
    const out = await createProgramacaoStore(db, NOW).listForProgramacao();

    const selected = Object.fromEntries(calls.map((c) => [c.table, String(c.ops.find(([op]) => op === "select")?.[1][0])]));
    expect(selected.colaboradores).toBe("id, nome, apelido, funcao, ativo");
    for (const forbidden of ["salario", "plano_saude", "alimentacao", "vale_transporte", "admissao", "cbo", "obs"]) {
      for (const columns of Object.values(selected)) expect(columns).not.toContain(forbidden);
    }

    expect(out.eventos).toEqual([{ id: "e1", data: "2026-12-10", tipo: "coleta", status: "previsto", dealId: "d9", cliente: "Maria", caminhaoId: "c1", terceiro: false, local: "BH", equipe: ["p1"], freelancers: ["Zé"] }]);
    expect(out.caminhoes.map((c) => c.nome)).toEqual(["KAH3812", "Grande"]); // apelido ou placa
    expect(out.pessoas).toEqual([
      { id: "p1", nome: "João", grupo: "motorista", ativo: true }, // só o primeiro nome
      { id: "p2", nome: "Aninha", grupo: "ajudante", ativo: true },
      { id: "p3", nome: "Carlos", grupo: "outro", ativo: true },
    ]);
    // só entra mudança fechada que está em "Mudanças Fechadas" do Processos; o parceiro vira só "terceiro"
    expect(out.fechadas).toEqual([{ id: "d1", nome: "Rosa", origem: "BH", destino: "SP", dataMudanca: "2026-12-28", terceiro: true }]);
    expect(JSON.stringify(out)).not.toContain("Transp. X");
  });

  it("janela de datas: eventos desde 60 dias atrás; mudanças fechadas de ontem em diante (ou sem data)", async () => {
    const { db, calls } = fakeDb(answers());
    await createProgramacaoStore(db, NOW).listForProgramacao();
    const prog = calls.find((c) => c.table === "programacao")!;
    expect(hasOp(prog, "gte", "data", "2026-10-10")).toBe(true);
    const deals = calls.find((c) => c.table === "deals")!;
    expect(hasOp(deals, "eq", "stage", "fechado")).toBe(true);
    expect(hasOp(deals, "is", "deleted_at", null)).toBe(true);
    expect(hasOp(deals, "or", "data_mudanca.is.null,data_mudanca.gte.2026-12-08")).toBe(true);
  });

  it("erro de uma tabela vira erro claro (não devolve tela pela metade)", async () => {
    const a = answers();
    a.caminhoes = [{ data: null, error: { message: "boom" } } as never];
    const { db } = fakeDb(a);
    await expect(createProgramacaoStore(db, NOW).listForProgramacao()).rejects.toThrow("listar caminhões: boom");
  });
});

describe("createOsStore (dados da ordem de serviço)", () => {
  it("datas da programação, equipe só com nome curto e parcelas em ordem", async () => {
    const { db, calls } = fakeDb({
      programacao: [{ data: [
        { data: "2026-12-20", tipo: "embalagem", equipe: ["p1"], freelancers: ["Zé"] },
        { data: "2026-12-21", tipo: "coleta", equipe: ["p1", "p2"], freelancers: [] },
        { data: "2026-12-22", tipo: "entrega", equipe: [], freelancers: [] },
        { data: "2026-12-23", tipo: "entrega", equipe: [], freelancers: [] },
      ] }],
      deal_installments: [{ data: [{ installment_number: 1, amount: "2500", due_date: "2026-12-10" }, { installment_number: 2, amount: "2500", due_date: null }] }],
      colaboradores: [{ data: [{ id: "p1", nome: "João da Silva", apelido: null }, { id: "p2", nome: "Ana Maria", apelido: "Aninha" }] }],
    });
    const out = await createOsStore(db).getOsDados("deal-1");
    expect(out).toEqual({
      dataEmbalagem: "2026-12-20", dataColeta: "2026-12-21", dataEntrega: "2026-12-23", equipe: "João, Aninha, Zé",
      parcelas: [{ numero: 1, valor: 2500, vencimento: "2026-12-10" }, { numero: 2, valor: 2500, vencimento: "" }],
    });
    const colab = calls.find((c) => c.table === "colaboradores")!;
    expect(String(colab.ops.find(([op]) => op === "select")?.[1][0])).toBe("id, nome, apelido");
    const prog = calls.find((c) => c.table === "programacao")!;
    expect(hasOp(prog, "eq", "deal_id", "deal-1")).toBe(true);
    expect(hasOp(prog, "neq", "status", "cancelado")).toBe(true);
  });
});
