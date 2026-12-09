import { deflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import {
  ACEITE_TEXTO,
  handleAssinaturaPdf,
  parseFotoDataUrl,
  handleAssinaturaPublic,
  handleCreateAssinatura,
  hashToken,
  normalizeCpf,
  parsePngDataUrl,
  sha256Hex,
  type AssinaturaFiles,
  type AssinaturaRow,
  type AssinaturaStore,
} from "./assinatura-handler.js";
import type { PropostaForm } from "../src/lib/proposta.js";
import type { OsForm } from "../src/lib/os.js";
import { buildOsHtml } from "./os-html.js";
import { handleOsDados } from "./os-handler.js";

// ---------- ajudantes ----------
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf: Buffer) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
/** PNG RGB de verdade (ruído, para não comprimir demais). */
function makePng(w = 60, h = 30): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8 bits
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) >>> 24;
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0; // filtro "nenhum"
  return new Uint8Array(
    Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]),
  );
}
const pngDataUrl = (png = makePng()) => `data:image/png;base64,${Buffer.from(png).toString("base64")}`;

async function makePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage().drawText("Proposta de teste");
  return doc.save();
}

const form: PropostaForm = {
  nomeCliente: "Maria Cliente", telefoneCliente: "31999990000", volumeEstimado: "20", dataMudanca: "2026-12-28", prazoExecucao: "5 dias",
  tipo: "Residencial", origem: "Belo Horizonte - MG", destino: "Curitiba - PR", observacoes: "segredo interno", valorMudanca: 5000,
  valorSeguro: "A DECLARAR", total: "R$ 5.000,00", nomeVendedor: "Vendedor", emailVendedor: "v@x.com",
};

const CPF = "529.982.247-25"; // válido (gerado para teste)

function memory() {
  const rows = new Map<string, AssinaturaRow & { token_hash: string; cancelada?: boolean }>();
  const files = new Map<string, Uint8Array>();
  const store: AssinaturaStore = {
    cancelOpen: vi.fn(async (dealId, tipo) => {
      for (const r of rows.values()) if (r.deal_id === dealId && r.tipo === tipo && (r.status === "pendente" || r.status === "visualizada")) r.status = "cancelada";
    }),
    insert: vi.fn(async (row) => {
      rows.set(row.id, { ...row, status: "pendente", assinada_em: null, assinado_pdf_path: null });
    }),
    findByTokenHash: vi.fn(async (h) => [...rows.values()].find((r) => r.token_hash === h) ?? null),
    findById: vi.fn(async (id) => rows.get(id) ?? null),
    markViewed: vi.fn(async (id) => {
      const r = rows.get(id)!;
      if (r.status === "pendente") r.status = "visualizada";
    }),
    sign: vi.fn(async (id, data) => {
      const r = rows.get(id)!;
      if (r.status !== "pendente" && r.status !== "visualizada") return false;
      r.status = "assinada";
      r.assinada_em = data.at;
      r.assinado_pdf_path = data.assinado_pdf_path;
      return true;
    }),
  };
  const fs: AssinaturaFiles = {
    put: vi.fn(async (p, b) => void files.set(p, b)),
    get: vi.fn(async (p) => {
      const f = files.get(p);
      if (!f) throw new Error("sem arquivo");
      return f;
    }),
    signedUrl: vi.fn(async (p) => `https://files.test/${p}?sig=1`),
  };
  return { rows, files, store, fs };
}

const NOW = new Date("2026-12-09T15:00:00Z");
const DEAL = "11111111-1111-4111-8111-111111111111";
const proposta = (sellerId = "vend-1") => ({
  getDealAccess: vi.fn(async () => ({ id: DEAL, seller_id: sellerId, stage: "orcamento_enviado", nome: "Maria" })),
  getConversationByDeal: vi.fn(),
  markProposalSent: vi.fn(),
});

async function criar(m: ReturnType<typeof memory>, token = "tok_" + "a".repeat(40), user = { id: "vend-1", role: "vendedor" as const }) {
  const pdf = await makePdf();
  const req = new Request("https://crm.test/api/proposta/enviar?op=assinatura", {
    method: "POST",
    headers: { authorization: "Bearer jwt" },
    body: JSON.stringify({ deal_id: DEAL, form }),
  });
  const res = await handleCreateAssinatura(req, {
    authenticate: async () => user,
    proposta: proposta(),
    store: m.store,
    files: m.fs,
    renderPdf: async () => pdf,
    renderOsPdf: async () => pdf,
    baseUrl: "https://crm.test/",
    now: () => NOW,
    newToken: () => token,
    newId: () => "aaaaaaaa-0000-4000-8000-000000000001",
  });
  return { res, pdf, token };
}

const pub = (body: object, headers: Record<string, string> = {}) =>
  new Request("https://crm.test/api/whatsapp/assign?op=assinar", { method: "POST", headers: { "x-forwarded-for": "200.1.2.3, 10.0.0.1", "user-agent": "Teste/1.0", ...headers }, body: JSON.stringify(body) });

// ---------- testes ----------
describe("regras de CPF e assinatura desenhada", () => {
  it("CPF: confere os dígitos e rejeita repetidos", () => {
    expect(normalizeCpf(CPF)).toBe("52998224725");
    expect(normalizeCpf("52998224726")).toBeNull();
    expect(normalizeCpf("111.111.111-11")).toBeNull();
    expect(normalizeCpf("123")).toBeNull();
  });
  it("assinatura: só PNG de verdade e de tamanho razoável", () => {
    expect(parsePngDataUrl(pngDataUrl())).not.toBeNull();
    expect(parsePngDataUrl("data:image/png;base64,AAAA")).toBeNull(); // pequeno/falso
    expect(parsePngDataUrl("data:image/jpeg;base64,/9j/4AAQ")).toBeNull();
    expect(parsePngDataUrl(`data:image/png;base64,${Buffer.alloc(500, 1).toString("base64")}`)).toBeNull(); // sem a "assinatura" de PNG
  });
});

describe("handleCreateAssinatura (vendedor)", () => {
  it("sem login: 401 e nada é criado", async () => {
    const m = memory();
    const res = await handleCreateAssinatura(new Request("https://crm.test/x", { method: "POST", body: "{}" }), {
      authenticate: async () => null, proposta: proposta(), store: m.store, files: m.fs, renderPdf: async () => new Uint8Array(), renderOsPdf: async () => new Uint8Array(), baseUrl: "https://crm.test",
    });
    expect(res.status).toBe(401);
    expect(m.store.insert).not.toHaveBeenCalled();
  });

  it("vendedor que não é dono do negócio: 404", async () => {
    const m = memory();
    const { res } = await criar(m, undefined, { id: "outro", role: "vendedor" });
    expect(res.status).toBe(404);
    expect(m.store.insert).not.toHaveBeenCalled();
  });

  it("cria: guarda o PDF, grava só o HASH do link e devolve o link", async () => {
    const m = memory();
    const { res, pdf, token } = await criar(m);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.link).toBe(`https://crm.test/assinar/${token}`);
    const row = [...m.rows.values()][0];
    expect(row.token_hash).toBe(hashToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row.pdf_sha256).toBe(sha256Hex(pdf));
    expect(m.files.get(row.pdf_path)).toBe(pdf);
    expect(new Date(row.expira_em).getTime() - NOW.getTime()).toBe(15 * 86_400_000);
  });

  it("um novo pedido cancela o anterior (o link antigo deixa de valer)", async () => {
    const m = memory();
    await criar(m, "tok_" + "a".repeat(40));
    const first = [...m.rows.values()][0];
    first.id = "x"; // evita colisão de id no mapa
    m.rows.set("x", first);
    m.rows.delete("aaaaaaaa-0000-4000-8000-000000000001");
    await criar(m, "tok_" + "b".repeat(40));
    expect(first.status).toBe("cancelada");
    const res = await handleAssinaturaPublic(pub({ action: "ver", token: "tok_" + "a".repeat(40) }), { store: m.store, files: m.fs, now: () => NOW });
    expect(res.status).toBe(410);
  });
});

describe("handleAssinaturaPublic (cliente, sem login)", () => {
  it("link inexistente: 404 sem pista", async () => {
    const m = memory();
    const res = await handleAssinaturaPublic(pub({ action: "ver", token: "x".repeat(43) }), { store: m.store, files: m.fs, now: () => NOW });
    expect(res.status).toBe(404);
  });

  it("ver: devolve só o resumo (sem telefone nem observações), marca como visualizada e dá o link do PDF", async () => {
    const m = memory();
    const { token } = await criar(m);
    const res = await handleAssinaturaPublic(pub({ action: "ver", token }), { store: m.store, files: m.fs, now: () => NOW });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("visualizada");
    expect(body.resumo.cliente).toBe("Maria Cliente");
    expect(body.aceite_texto).toBe(ACEITE_TEXTO);
    expect(body.pdf_url).toContain("files.test");
    const all = JSON.stringify(body);
    for (const forbidden of ["telefone", "31999990000", "segredo interno", "emailVendedor"]) expect(all).not.toContain(forbidden);
    expect([...m.rows.values()][0].status).toBe("visualizada");
  });

  it("link vencido: 410", async () => {
    const m = memory();
    const { token } = await criar(m);
    const later = new Date(NOW.getTime() + 16 * 86_400_000);
    const res = await handleAssinaturaPublic(pub({ action: "ver", token }), { store: m.store, files: m.fs, now: () => later });
    expect(res.status).toBe(410);
  });

  const assinar = async (m: ReturnType<typeof memory>, token: string, over: Record<string, unknown> = {}, headers = {}) =>
    handleAssinaturaPublic(pub({ action: "assinar", token, nome: "Maria da Silva Cliente", cpf: CPF, aceite: true, assinatura: pngDataUrl(), ...over }, headers), { store: m.store, files: m.fs, now: () => NOW });

  it("recusa: CPF inválido, nome de uma palavra só, sem aceite, assinatura falsa", async () => {
    const m = memory();
    const { token } = await criar(m);
    expect((await assinar(m, token, { cpf: "111.111.111-11" })).status).toBe(400);
    expect((await assinar(m, token, { nome: "Maria" })).status).toBe(400);
    expect((await assinar(m, token, { aceite: false })).status).toBe(400);
    expect((await assinar(m, token, { assinatura: "data:image/png;base64,AAAA" })).status).toBe(400);
    expect(m.store.sign).not.toHaveBeenCalled();
    expect([...m.rows.values()][0].status).toBe("pendente");
  });

  it("assina: gera o PDF com a página de assinatura (1 página a mais), grava a trilha e devolve o link do PDF assinado", async () => {
    const m = memory();
    const { token, pdf } = await criar(m);
    const res = await assinar(m, token);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("assinada");
    expect(body.protocolo).toBe("AAAAAAAA");

    const signed = [...m.files.entries()].find(([p]) => p.endsWith("-assinado.pdf"))![1];
    expect((await PDFDocument.load(signed)).getPageCount()).toBe((await PDFDocument.load(pdf)).getPageCount() + 1);
    expect([...m.files.keys()].some((p) => p.endsWith("-assinatura.png"))).toBe(true);

    const call = (m.store.sign as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(call.nome).toBe("Maria da Silva Cliente");
    expect(call.cpf).toBe("52998224725");
    expect(call.evidencia).toMatchObject({ ip: "200.1.2.3", user_agent: "Teste/1.0", pdf_sha256: sha256Hex(pdf), aceite_versao: "aceite-v1" });
  });

  it("não assina duas vezes e, depois de assinada, mostra o PDF assinado", async () => {
    const m = memory();
    const { token } = await criar(m);
    expect((await assinar(m, token)).status).toBe(200);
    expect((await assinar(m, token)).status).toBe(409);
    const ver = await (await handleAssinaturaPublic(pub({ action: "ver", token }), { store: m.store, files: m.fs, now: () => NOW })).json();
    expect(ver.status).toBe("assinada");
    expect(ver.pdf_url).toContain("-assinado.pdf");
  });

  it("se o PDF guardado não bate com o hash congelado: recusa (documento adulterado)", async () => {
    const m = memory();
    const { token } = await criar(m);
    const row = [...m.rows.values()][0];
    m.files.set(row.pdf_path, await makePdf().then((b) => new Uint8Array([...b, 10]))); // bytes diferentes
    const res = await assinar(m, token);
    expect(res.status).toBe(409);
    expect(m.store.sign).not.toHaveBeenCalled();
  });
});

describe("mark_sent e PDF assinado para o vendedor", () => {
  it("gerar o link com mark_sent avança o funil (como o envio do PDF)", async () => {
    const m = memory();
    const pdf = await makePdf();
    const p = proposta();
    const res = await handleCreateAssinatura(
      new Request("https://crm.test/x", { method: "POST", headers: { authorization: "Bearer j" }, body: JSON.stringify({ deal_id: DEAL, form, mark_sent: true }) }),
      { authenticate: async () => ({ id: "vend-1", role: "vendedor" }), proposta: p, store: m.store, files: m.fs, renderPdf: async () => pdf, renderOsPdf: async () => pdf, baseUrl: "https://crm.test", now: () => NOW },
    );
    expect(res.status).toBe(200);
    expect(p.markProposalSent).toHaveBeenCalledWith(DEAL);
  });

  const pdfReq = (id: string, auth = "Bearer j") => new Request("https://crm.test/x", { method: "POST", headers: auth ? { authorization: auth } : {}, body: JSON.stringify({ id }) });

  it("o dono abre o PDF; outro vendedor recebe 404; sem login 401", async () => {
    const m = memory();
    const { token } = await criar(m);
    const id = [...m.rows.keys()][0];
    const deps = (seller: string, me: string) => ({ authenticate: async () => ({ id: me, role: "vendedor" as const }), proposta: proposta(seller), store: m.store, files: m.fs });
    const ok = await handleAssinaturaPdf(pdfReq(id), deps("vend-1", "vend-1"));
    expect(ok.status).toBe(200);
    expect((await ok.json()).assinado).toBe(false);
    expect((await handleAssinaturaPdf(pdfReq(id), deps("vend-1", "outro"))).status).toBe(404);
    expect((await handleAssinaturaPdf(pdfReq(id, ""), deps("vend-1", "vend-1"))).status).toBe(401);
    void token;
  });
});

// ---------------------------------------------------------------------------------------------
// Ordem de serviço
// ---------------------------------------------------------------------------------------------
const os: OsForm = {
  cliente: "Maria Cliente", cpfCnpj: "529.982.247-25", telefone: "31999990000", origem: "Belo Horizonte - MG", destino: "Curitiba - PR",
  dataEmbalagem: "2026-12-20", dataColeta: "2026-12-21", dataEntrega: "2026-12-23", equipe: "João, Aninha", tipoMudanca: "Mudança exclusiva",
  servico: "Transporte de bens", valorFrete: 5000, parcelas: ["1ª parcela: R$ 2.500,00 em 10/12/2026"], observacoes: "obs interna financeira",
  responsavelVenda: "Vendedor", cidade: "Belo Horizonte",
};

async function criarOs(m: ReturnType<typeof memory>, token = "os_" + "c".repeat(40), id = "bbbbbbbb-0000-4000-8000-000000000002") {
  const pdf = await makePdf();
  const p = proposta();
  const res = await handleCreateAssinatura(
    new Request("https://crm.test/x", { method: "POST", headers: { authorization: "Bearer j" }, body: JSON.stringify({ deal_id: DEAL, tipo: "os", os, mark_sent: true }) }),
    { authenticate: async () => ({ id: "vend-1", role: "vendedor" }), proposta: p, store: m.store, files: m.fs, renderPdf: async () => new Uint8Array(), renderOsPdf: async () => pdf, baseUrl: "https://crm.test", now: () => NOW, newToken: () => token, newId: () => id },
  );
  return { res, pdf, token, id, p };
}

describe("ordem de serviço: criar", () => {
  it("cria o pedido do tipo os, não mexe no funil e não cancela o link da proposta", async () => {
    const m = memory();
    const prop = await criar(m); // link da proposta
    const { res, p, id } = await criarOs(m);
    expect(res.status).toBe(200);
    expect(p.markProposalSent).not.toHaveBeenCalled(); // mark_sent só vale para a proposta
    expect(m.rows.get(id)!.tipo).toBe("os");
    const propRow = [...m.rows.values()].find((r) => r.tipo === "proposta")!;
    expect(propRow.status).toBe("pendente");
    void prop;
  });

  it("tipo os sem os, ou proposta sem form: 400", async () => {
    const m = memory();
    const call = (body: object) =>
      handleCreateAssinatura(new Request("https://crm.test/x", { method: "POST", headers: { authorization: "Bearer j" }, body: JSON.stringify(body) }), {
        authenticate: async () => ({ id: "vend-1", role: "vendedor" }), proposta: proposta(), store: m.store, files: m.fs, renderPdf: async () => new Uint8Array(), renderOsPdf: async () => new Uint8Array(), baseUrl: "https://crm.test",
      });
    expect((await call({ deal_id: DEAL, tipo: "os" })).status).toBe(400);
    expect((await call({ deal_id: DEAL, tipo: "proposta" })).status).toBe(400);
  });
});

describe("ordem de serviço: o cliente vê e assina", () => {
  const verOs = async (m: ReturnType<typeof memory>, token: string) =>
    (await handleAssinaturaPublic(pub({ action: "ver", token }), { store: m.store, files: m.fs, now: () => NOW })).json();
  const assinarOs = (m: ReturnType<typeof memory>, token: string, over: Record<string, unknown> = {}) =>
    handleAssinaturaPublic(pub({ action: "assinar", token, nome: "Maria da Silva Cliente", cpf: CPF, aceite: true, assinatura: pngDataUrl(), ...over }), { store: m.store, files: m.fs, now: () => NOW });

  it("ver: devolve resumo com datas e equipe, as duas declarações e nunca CPF, telefone nem observações", async () => {
    const m = memory();
    const { token } = await criarOs(m);
    const body = await verOs(m, token);
    expect(body.tipo).toBe("os");
    expect(body.resumo.cliente).toBe("Maria Cliente");
    expect(body.resumo.linhas).toEqual(expect.arrayContaining([{ label: "Entrega", valor: "23/12/2026" }, { label: "Equipe", valor: "João, Aninha" }]));
    expect(body.aceite_texto).toContain("perfeita ordem");
    expect(body.declaracao_ressalvas).toContain("RESSALVAS");
    const all = JSON.stringify(body);
    for (const forbidden of ["529.982", "31999990000", "obs interna"]) expect(all).not.toContain(forbidden);
  });

  it("exige escolher perfeita ordem ou ressalvas; ressalvas exigem descrição", async () => {
    const m = memory();
    const { token } = await criarOs(m);
    expect((await assinarOs(m, token)).status).toBe(400);
    expect((await assinarOs(m, token, { resultado: "ressalvas", ressalvas: "curto" })).status).toBe(400);
    expect(m.store.sign).not.toHaveBeenCalled();
  });

  it("perfeita ordem: assina, grava o resultado na trilha e acrescenta a página de recebimento", async () => {
    const m = memory();
    const { token, pdf } = await criarOs(m);
    const res = await assinarOs(m, token, { resultado: "ok" });
    expect(res.status).toBe(200);
    const signed = [...m.files.entries()].find(([p]) => p.endsWith("-assinado.pdf"))![1];
    expect((await PDFDocument.load(signed)).getPageCount()).toBe((await PDFDocument.load(pdf)).getPageCount() + 1);
    const ev = (m.store.sign as ReturnType<typeof vi.fn>).mock.calls[0][1].evidencia;
    expect(ev).toMatchObject({ resultado: "ok", ressalvas: null, fotos: [], aceite_versao: "os-v1" });
  });

  it("com ressalvas e fotos: guarda as fotos, põe o texto e as fotos no PDF e registra tudo na trilha", async () => {
    const m = memory();
    const { token, pdf } = await criarOs(m);
    const foto = pngDataUrl(makePng(80, 50));
    const res = await assinarOs(m, token, { resultado: "ressalvas", ressalvas: "Um espelho chegou quebrado e uma caixa faltou.", fotos: [foto, foto, foto] });
    expect(res.status).toBe(200);
    // 3 fotos = 2 páginas de fotos (2 por página) + a página de recebimento
    const signed = [...m.files.entries()].find(([p]) => p.endsWith("-assinado.pdf"))![1];
    expect((await PDFDocument.load(signed)).getPageCount()).toBe((await PDFDocument.load(pdf)).getPageCount() + 1 + 2);
    expect([...m.files.keys()].filter((p) => p.includes("-foto-")).length).toBe(3);
    const ev = (m.store.sign as ReturnType<typeof vi.fn>).mock.calls[0][1].evidencia;
    expect(ev.resultado).toBe("ressalvas");
    expect(ev.ressalvas).toContain("espelho");
    expect(ev.fotos).toHaveLength(3);
  });

  it("foto que não é imagem de verdade é recusada; mais de 5 fotos também", async () => {
    const m = memory();
    const { token } = await criarOs(m);
    const base = { resultado: "ressalvas", ressalvas: "Um espelho chegou quebrado." };
    const falsa = `data:image/jpeg;base64,${Buffer.alloc(300, 7).toString("base64")}`; // sem o começo de um JPEG
    expect((await assinarOs(m, token, { ...base, fotos: [falsa] })).status).toBe(400);
    const ok = pngDataUrl();
    expect((await assinarOs(m, token, { ...base, fotos: Array(6).fill(ok) })).status).toBe(400);
    expect(m.store.sign).not.toHaveBeenCalled();
  });

  it("parseFotoDataUrl: JPEG precisa começar com FFD8FF e caber no limite", () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString("base64");
    expect(parseFotoDataUrl(`data:image/jpeg;base64,${jpeg}`)?.mime).toBe("image/jpeg");
    expect(parseFotoDataUrl(`data:image/png;base64,${jpeg}`)).toBeNull(); // diz PNG mas é JPEG
    expect(parseFotoDataUrl(`data:image/jpeg;base64,${Buffer.alloc(800 * 1024, 1).toString("base64")}`)).toBeNull(); // grande demais
  });
});

describe("ordem de serviço: HTML e dados", () => {
  it("o HTML da OS traz os campos da ficha e escapa texto do cliente", () => {
    const html = buildOsHtml({ ...os, cliente: "<script>alert(1)</script> Maria", observacoes: "linha 1\nlinha 2" });
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
    for (const t of ["Ordem de Serviço", "Belo Horizonte - MG", "Curitiba - PR", "23/12/2026", "R$", "Conforme contrato:", "financeiro@maxtran.com.br", "em até 48 horas após a entrega", "apenas se responsabiliza por serviços executados pelos próprios funcionários", "conferência detalhada", "Declaro ter recebido em perfeita ordem e quantidade os volumes da mudança realizada."]) expect(html).toContain(t);
    expect(html).toContain("linha 1<br>linha 2");
  });

  const store = (dados = { dataEmbalagem: "2026-12-20", dataColeta: "2026-12-21", dataEntrega: "2026-12-23", equipe: "João", parcelas: [] as { numero: number; valor: number; vencimento: string }[] }) => ({ getOsDados: vi.fn(async () => dados) });
  const req = (auth = "Bearer j") => new Request("https://crm.test/x", { method: "POST", headers: auth ? { authorization: auth } : {}, body: JSON.stringify({ deal_id: DEAL }) });

  it("os-dados: login, dono do negócio ou Head; outro vendedor recebe 404", async () => {
    const st = store();
    const deps = (seller: string, me: string, role: "vendedor" | "head" = "vendedor") => ({ authenticate: async () => ({ id: me, role }), proposta: proposta(seller), store: st });
    expect((await handleOsDados(req(""), deps("v1", "v1"))).status).toBe(401);
    expect((await handleOsDados(req(), deps("v1", "v1"))).status).toBe(200);
    expect((await handleOsDados(req(), deps("v1", "outro"))).status).toBe(404);
    expect((await handleOsDados(req(), deps("v1", "chefe", "head"))).status).toBe(200);
    expect(st.getOsDados).toHaveBeenCalledTimes(2);
  });
});
