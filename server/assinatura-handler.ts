import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { COMPANY } from "./company.js";
import type { PropostaForm } from "../src/lib/proposta.js";
import { formSchema, type PropostaStore } from "./proposta-handler.js";
import type { AuthUser } from "./send-handler.js";
import { appendComprovante } from "./assinatura-pdf.js";
import { DECLARACAO_OK, type OsForm } from "../src/lib/os.js";
import {
  DECLARACAO_INVENTARIO,
  INVENTARIO_VERSAO,
  MAX_COMODOS,
  MAX_ITENS_POR_COMODO,
  MAX_ITENS_TOTAL,
  contaItens,
  totalComodos,
  type InventarioBase,
  type InventarioComodo,
} from "../src/lib/inventario.js";
import { buildInventarioPdf } from "./inventario-pdf.js";

/**
 * Assinatura digital da proposta: o aceite do cliente vira o contrato.
 *
 * Duas partes:
 *  - handleCreateAssinatura: o VENDEDOR (logado) gera o pedido. O servidor congela o que o cliente vai ver (PDF + dados),
 *    guarda o PDF, e devolve um link único. Só o HASH do link fica no banco.
 *  - handleAssinaturaPublic: o CLIENTE (sem login, só com o link) vê a proposta e assina. A assinatura grava a trilha
 *    (data, hora, IP, aparelho, hash do documento) e devolve o PDF com a página de assinatura no fim.
 */

/** Versão do texto de aceite mostrado ao cliente. Se o texto mudar, suba a versão (vai junto na trilha). */
export const ACEITE_VERSAO = "aceite-v1";
export const OS_VERSAO = "os-v1";
export const ACEITE_TEXTO =
  "Li a proposta e o contrato acima e aceito os termos. Declaro que sou o contratante (ou seu representante) e que os dados informados são verdadeiros.";

const VALIDADE_DIAS = 15;
const MAX_ASSINATURA_BYTES = 400 * 1024;
const MIN_ASSINATURA_BYTES = 300;

export type AssinaturaTipo = "proposta" | "os" | "inventario";
/** O que fica congelado no pedido: a proposta, a ordem de serviço ou o cabeçalho da relação de bens. */
export type AssinaturaSnapshot = PropostaForm | OsForm | InventarioBase;
export type AssinaturaStatus = "pendente" | "visualizada" | "assinada" | "cancelada";

export interface AssinaturaRow {
  id: string;
  deal_id: string;
  tipo: AssinaturaTipo;
  status: AssinaturaStatus;
  expira_em: string;
  /** O que o cliente viu, congelado (conforme o tipo). */
  snapshot: AssinaturaSnapshot;
  pdf_path: string;
  pdf_sha256: string;
  assinada_em: string | null;
  assinado_pdf_path: string | null;
}

export interface AssinaturaStore {
  /** Pedidos ainda abertos (pendente/visualizada) deste negócio viram "cancelada": o link antigo deixa de valer. */
  cancelOpen(dealId: string, tipo: AssinaturaTipo, at: string): Promise<void>;
  insert(row: {
    id: string;
    deal_id: string;
    tipo: AssinaturaTipo;
    token_hash: string;
    expira_em: string;
    snapshot: AssinaturaSnapshot;
    pdf_path: string;
    pdf_sha256: string;
    created_by: string;
  }): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<AssinaturaRow | null>;
  findById(id: string): Promise<AssinaturaRow | null>;
  /** pendente -> visualizada (e grava a 1ª visualização). Não mexe em quem já assinou ou foi cancelado. */
  markViewed(id: string, at: string): Promise<void>;
  /** Só assina quem ainda está pendente/visualizada. Devolve false se perdeu a corrida (já assinada/cancelada). */
  sign(
    id: string,
    data: {
      at: string;
      nome: string;
      cpf: string;
      assinatura_path: string;
      assinado_pdf_path: string;
      assinado_pdf_sha256: string;
      evidencia: Record<string, unknown>;
    },
  ): Promise<boolean>;
}

export interface AssinaturaFiles {
  put(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(path: string): Promise<Uint8Array>;
  signedUrl(path: string, seconds: number): Promise<string>;
}

export interface CreateDeps {
  authenticate: (jwt: string) => Promise<AuthUser | null>;
  proposta: PropostaStore;
  store: AssinaturaStore;
  files: AssinaturaFiles;
  renderPdf: (form: PropostaForm) => Promise<Uint8Array>;
  renderOsPdf: (os: OsForm) => Promise<Uint8Array>;
  /** Endereço do site (ex.: https://crm...), para montar o link. */
  baseUrl: string;
  now?: () => Date;
  /** Só para teste. */
  newToken?: () => string;
  newId?: () => string;
}

export interface PublicDeps {
  store: AssinaturaStore;
  files: AssinaturaFiles;
  now?: () => Date;
  newId?: () => string;
}

const json = (body: Record<string, unknown>, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export const sha256Hex = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");
export const hashToken = (token: string): string => sha256Hex(token);
/** 256 bits aleatórios: impossível de adivinhar. */
export const randomToken = (): string => randomBytes(32).toString("base64url");

/** CPF válido (dígitos verificadores). Aceita com ou sem pontuação; devolve só os 11 dígitos ou null. */
export function normalizeCpf(input: string): string | null {
  const d = input.replace(/\D/g, "");
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return null;
  const digit = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return digit(9) === Number(d[9]) && digit(10) === Number(d[10]) ? d : null;
}

export const formatCpf = (d: string): string => `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;

/** data:image/png;base64,... -> bytes (só PNG de verdade, com tamanho razoável). */
export function parsePngDataUrl(value: string): Uint8Array | null {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!m) return null;
  const bytes = new Uint8Array(Buffer.from(m[1], "base64"));
  if (bytes.length < MIN_ASSINATURA_BYTES || bytes.length > MAX_ASSINATURA_BYTES) return null;
  const magic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return magic.every((b, i) => bytes[i] === b) ? bytes : null;
}

const clientIp = (request: Request): string => {
  const fwd = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || request.headers.get("x-real-ip") || "desconhecido";
};

// ---------------------------------------------------------------------------------------------
// Vendedor: cria o pedido de assinatura (proposta ou ordem de serviço)
// ---------------------------------------------------------------------------------------------
const str = (max: number) => z.string().max(max);
const osSchema = z.object({
  cliente: str(200),
  cpfCnpj: str(40),
  telefone: str(60),
  origem: str(300),
  destino: str(300),
  dataEmbalagem: str(20),
  dataColeta: str(20),
  dataEntrega: str(20),
  equipe: str(300),
  tipoMudanca: str(120),
  servico: str(1000),
  valorMudanca: z.number().finite().min(0).max(1_000_000_000),
  parcelas: z.array(str(200)).max(12),
  observacoes: str(2000),
  responsavelVenda: str(120),
  cidade: str(80),
});

const inventarioBaseSchema = z.object({
  cliente: str(200),
  origem: str(300),
  destino: str(300),
  cidade: str(80),
});

const createSchema = z.object({
  deal_id: z.string().uuid(),
  tipo: z.enum(["proposta", "os", "inventario"]).default("proposta"),
  form: formSchema.optional(),
  os: osSchema.optional(),
  inventario: inventarioBaseSchema.optional(),
  mark_sent: z.boolean().optional(),
});

/** POST /api/proposta/enviar?op=assinatura — gera o PDF, congela e devolve o link único. */
export async function handleCreateAssinatura(request: Request, deps: CreateDeps): Promise<Response> {
  const auth = request.headers.get("authorization") ?? "";
  const jwt = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!jwt) return json({ error: "nao_autenticado", message: "Faça login." }, 401);
  const user = await deps.authenticate(jwt);
  if (!user) return json({ error: "nao_autenticado", message: "Sessão inválida ou expirada." }, 401);

  let parsed;
  try {
    parsed = createSchema.safeParse(await request.json());
  } catch {
    return json({ error: "dados_invalidos", message: "Corpo da requisição inválido." }, 400);
  }
  if (!parsed.success) return json({ error: "dados_invalidos", message: "Dados do documento inválidos." }, 400);
  const { deal_id, tipo } = parsed.data;
  const form = parsed.data.form as PropostaForm | undefined;
  const os = parsed.data.os as OsForm | undefined;
  const inventario = parsed.data.inventario as InventarioBase | undefined;
  if ((tipo === "proposta" && !form) || (tipo === "os" && !os) || (tipo === "inventario" && !inventario)) {
    return json({ error: "dados_invalidos", message: "Dados do documento inválidos." }, 400);
  }

  const deal = await deps.proposta.getDealAccess(deal_id);
  // Sem permissão responde igual a "não existe".
  if (!deal || (user.role !== "head" && deal.seller_id !== user.id)) {
    return json({ error: "negocio_nao_encontrado", message: "Negócio não encontrado." }, 404);
  }

  // A relação de bens só existe depois que a mudança está fechada.
  if (tipo === "inventario" && deal.stage !== "fechado") {
    return json({ error: "negocio_nao_fechado", message: "A relação de bens só pode ser gerada depois que a mudança estiver fechada." }, 409);
  }

  const now = (deps.now ?? (() => new Date()))();
  const id = (deps.newId ?? (() => crypto.randomUUID()))();

  let pdf: Uint8Array;
  try {
    if (tipo === "os") pdf = await deps.renderOsPdf(os as OsForm);
    else if (tipo === "inventario") {
      // Sem navegador: o PDF com as condições (ainda sem os bens) é desenhado aqui mesmo.
      pdf = await buildInventarioPdf({ base: inventario as InventarioBase, comodos: null, numero: id.slice(0, 8).toUpperCase(), geradoEm: now, empresa: COMPANY.name });
    } else pdf = await deps.renderPdf(form as PropostaForm);
  } catch (err) {
    console.error("[assinatura/criar] falha ao gerar o PDF:", err instanceof Error ? err.message : err);
    return json({ error: "pdf_falhou", message: "Não consegui gerar o PDF agora. Tente de novo em instantes." }, 502);
  }

  const token = (deps.newToken ?? randomToken)();
  const pdfPath = `${deal_id}/${id}.pdf`;
  const expiraEm = new Date(now.getTime() + VALIDADE_DIAS * 86_400_000).toISOString();

  await deps.files.put(pdfPath, pdf, "application/pdf");
  // O link novo do mesmo tipo substitui o anterior (o conteúdo congelado é o que vale).
  await deps.store.cancelOpen(deal_id, tipo, now.toISOString());
  await deps.store.insert({
    id,
    deal_id,
    tipo,
    token_hash: hashToken(token),
    expira_em: expiraEm,
    snapshot: (tipo === "os" ? os : tipo === "inventario" ? inventario : form) as AssinaturaSnapshot,
    pdf_path: pdfPath,
    pdf_sha256: sha256Hex(pdf),
    created_by: user.id,
  });

  // Gerar o link da PROPOSTA conta como proposta enviada (igual ao envio do PDF): o funil avança sozinho.
  if (tipo === "proposta" && parsed.data.mark_sent) await deps.proposta.markProposalSent(deal_id);

  return json({ ok: true, id, link: `${deps.baseUrl.replace(/\/+$/, "")}/assinar/${token}`, expira_em: expiraEm }, 200);
}

// ---------------------------------------------------------------------------------------------
// Cliente: vê e assina (sem login; o link é o segredo)
// ---------------------------------------------------------------------------------------------
const publicSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("ver"), token: z.string().min(20).max(100) }),
  z.object({
    action: z.literal("assinar"),
    token: z.string().min(20).max(100),
    nome: z.string().max(120),
    cpf: z.string().max(20),
    aceite: z.literal(true),
    assinatura: z.string().max(MAX_ASSINATURA_BYTES * 2),
    /** Só na ordem de serviço: estrelas do comercial e da operação (1 a 5) e se voltaria a fazer (1 a 10). */
    avaliacao: z
      .object({
        comercial: z.number().int().min(1).max(5),
        operacao: z.number().int().min(1).max(5),
        voltaria: z.number().int().min(1).max(10),
      })
      .optional(),
    /** Só na ordem de serviço: caixa livre de sugestões (opcional). */
    sugestoes: z.string().max(1000).optional(),
    /** Só na relação de bens: o que o cliente preencheu, cômodo por cômodo. */
    inventario: z
      .object({
        comodos: z
          .array(
            z.object({
              nome: z.string().trim().min(1).max(60),
              itens: z
                .array(
                  z.object({
                    item: z.string().trim().min(1).max(100),
                    quantidade: z.number().int().min(1).max(9999),
                    valor: z.number().finite().min(0).max(10_000_000),
                  }),
                )
                .max(MAX_ITENS_POR_COMODO),
            }),
          )
          .max(MAX_COMODOS),
      })
      .optional(),
  }),
]);

const NOT_FOUND = () => json({ error: "link_invalido", message: "Link inválido. Peça um novo ao seu consultor." }, 404);

const dia = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);
const reais = (n: number) => (Number.isFinite(n) ? n : 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

interface Resumo {
  cliente: string;
  linhas: { label: string; valor: string }[];
  total?: string;
}

/** O que o cliente pode ver do documento (nunca o resto do negócio): rótulo e valor, já em texto. */
function resumo(row: Pick<AssinaturaRow, "tipo" | "snapshot">): Resumo {
  if (row.tipo === "os") {
    const o = row.snapshot as OsForm;
    return {
      cliente: o.cliente,
      linhas: [
        { label: "Origem", valor: o.origem },
        { label: "Destino", valor: o.destino },
        { label: "Embalagem", valor: dia(o.dataEmbalagem) },
        { label: "Coleta", valor: dia(o.dataColeta) },
        { label: "Entrega", valor: dia(o.dataEntrega) },
        { label: "Equipe", valor: o.equipe },
      ].filter((l) => l.valor && l.valor.trim()),
    };
  }
  if (row.tipo === "inventario") {
    const b = row.snapshot as InventarioBase;
    return {
      cliente: b.cliente,
      linhas: [
        { label: "Origem", valor: b.origem },
        { label: "Destino", valor: b.destino },
      ].filter((l) => l.valor && l.valor.trim()),
    };
  }
  const f = row.snapshot as PropostaForm;
  return {
    cliente: f.nomeCliente,
    linhas: [
      { label: "Origem", valor: f.origem },
      { label: "Destino", valor: f.destino },
      { label: "Data prevista", valor: dia(f.dataMudanca) },
      { label: "Prazo", valor: f.prazoExecucao },
      { label: "Valor da mudança", valor: reais(f.valorMudanca) },
      { label: "Seguro", valor: f.valorSeguro },
    ].filter((l) => l.valor && l.valor.trim()),
    total: f.total,
  };
}

/** POST /api/whatsapp/assign?op=assinar — { action: "ver" | "assinar", token, ... } */
export async function handleAssinaturaPublic(request: Request, deps: PublicDeps): Promise<Response> {
  let parsed;
  try {
    parsed = publicSchema.safeParse(await request.json());
  } catch {
    return json({ error: "dados_invalidos", message: "Pedido inválido." }, 400);
  }
  if (!parsed.success) return json({ error: "dados_invalidos", message: "Confira os campos e tente de novo." }, 400);
  const body = parsed.data;
  const now = (deps.now ?? (() => new Date()))();

  const row = await deps.store.findByTokenHash(hashToken(body.token));
  if (!row) return NOT_FOUND();
  if (row.status === "cancelada") {
    return json({ error: "link_substituido", message: "Este link foi substituído por um mais novo. Peça o link atualizado ao seu consultor." }, 410);
  }
  const expirada = row.status !== "assinada" && new Date(row.expira_em).getTime() < now.getTime();
  if (expirada) return json({ error: "link_expirado", message: "Este link expirou. Peça um novo ao seu consultor." }, 410);

  const isOs = row.tipo === "os";
  const isInv = row.tipo === "inventario";
  const nomeDoc = isOs ? "ordem de serviço" : isInv ? "relação de bens" : "proposta";

  if (body.action === "ver") {
    if (row.status === "pendente") await deps.store.markViewed(row.id, now.toISOString());
    const path = row.status === "assinada" && row.assinado_pdf_path ? row.assinado_pdf_path : row.pdf_path;
    return json(
      {
        ok: true,
        status: row.status === "pendente" ? "visualizada" : row.status,
        tipo: row.tipo,
        resumo: resumo(row),
        pdf_url: await deps.files.signedUrl(path, 3600),
        expira_em: row.expira_em,
        assinada_em: row.assinada_em,
        aceite_texto: isOs ? DECLARACAO_OK : isInv ? DECLARACAO_INVENTARIO : ACEITE_TEXTO,
      },
      200,
    );
  }

  // --- assinar ---
  if (row.status === "assinada") return json({ error: "ja_assinada", message: `Esta ${nomeDoc} já foi assinada.` }, 409);

  const cpf = normalizeCpf(body.cpf);
  if (!cpf) return json({ error: "cpf_invalido", message: "CPF inválido. Confira os números." }, 400);
  const png = parsePngDataUrl(body.assinatura);
  if (!png) return json({ error: "assinatura_invalida", message: "Desenhe sua assinatura no quadro." }, 400);
  const nome = body.nome.trim().replace(/\s+/g, " ");
  if (nome.length < 5 || nome.split(" ").length < 2) return json({ error: "nome_invalido", message: "Digite seu nome completo." }, 400);

  // Ordem de serviço: a avaliação do atendimento (estrelas e nota de 1 a 10) é obrigatória.
  if (isOs && !body.avaliacao) return json({ error: "avaliacao_obrigatoria", message: "Dê as notas do atendimento antes de assinar." }, 400);
  const avaliacao = isOs ? body.avaliacao : undefined;
  const sugestoes = isOs ? (body.sugestoes ?? "").trim() : "";

  // Relação de bens: o cliente precisa ter relacionado pelo menos um bem (cômodos sem bens são ignorados).
  let comodos: InventarioComodo[] = [];
  if (isInv) {
    comodos = (body.inventario?.comodos ?? []).filter((c) => c.itens.length > 0);
    if (comodos.length === 0) return json({ error: "inventario_obrigatorio", message: "Relacione pelo menos um bem antes de assinar." }, 400);
    if (contaItens(comodos) > MAX_ITENS_TOTAL) return json({ error: "inventario_grande", message: "A relação tem itens demais. Agrupe os itens parecidos." }, 400);
  }

  const original = await deps.files.get(row.pdf_path);
  // Confere que o arquivo guardado é o mesmo que foi congelado no envio.
  if (sha256Hex(original) !== row.pdf_sha256) {
    console.error("[assinatura/assinar] hash do PDF guardado não confere:", row.id);
    return json({ error: "documento_alterado", message: "Não foi possível validar o documento. Peça um novo link ao seu consultor." }, 409);
  }

  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent") ?? "desconhecido";
  const protocolo = row.id.slice(0, 8).toUpperCase();
  const cliente = resumo(row).cliente;
  const declaracao = isOs ? DECLARACAO_OK : isInv ? DECLARACAO_INVENTARIO : ACEITE_TEXTO;
  // Na relação de bens o documento que o cliente assina é o PDF COM os bens que ele preencheu (o congelado no envio só
  // tinha as condições); o hash que vai na página de assinatura é o desse PDF completo.
  const lido = isInv
    ? await buildInventarioPdf({ base: row.snapshot as InventarioBase, comodos, numero: protocolo, geradoEm: now, empresa: COMPANY.name })
    : original;
  const lidoSha = isInv ? sha256Hex(lido) : row.pdf_sha256;
  const signedPdf = await appendComprovante(lido, {
    titulo: isOs ? "TERMO DE RECEBIMENTO" : isInv ? "ASSINATURA DA RELAÇÃO DE BENS" : "PÁGINA DE ASSINATURA",
    documento: isOs ? "Ordem de serviço" : isInv ? "Relação de bens para averbação do seguro" : "Proposta e contrato de transporte",
    cliente,
    assinanteNome: nome,
    assinanteCpf: formatCpf(cpf),
    assinadaEm: now,
    ip,
    userAgent,
    pdfSha256: lidoSha,
    declaracaoTitulo: isOs ? "Declaração de recebimento" : isInv ? "Declaração do cliente" : "Declaração de aceite",
    aceiteTexto: declaracao,
    avaliacao,
    sugestoes: sugestoes || undefined,
    protocolo,
    empresa: COMPANY.name,
    assinaturaPng: png,
  });

  const sigPath = `${row.deal_id}/${row.id}-assinatura.png`;
  const signedPath = `${row.deal_id}/${row.id}-assinado.pdf`;
  await deps.files.put(sigPath, png, "image/png");
  await deps.files.put(signedPath, signedPdf, "application/pdf");

  const ok = await deps.store.sign(row.id, {
    at: now.toISOString(),
    nome,
    cpf,
    assinatura_path: sigPath,
    assinado_pdf_path: signedPath,
    assinado_pdf_sha256: sha256Hex(signedPdf),
    evidencia: {
      ip,
      user_agent: userAgent,
      aceite_versao: isOs ? OS_VERSAO : isInv ? INVENTARIO_VERSAO : ACEITE_VERSAO,
      aceite_sha256: sha256Hex(declaracao),
      pdf_sha256: lidoSha,
      protocolo,
      ...(isInv ? { termos_pdf_sha256: row.pdf_sha256, inventario: { total: totalComodos(comodos), itens: contaItens(comodos), comodos } } : {}),
      ...(avaliacao ? { avaliacao, sugestoes: sugestoes || null } : {}),
    },
  });
  if (!ok) return json({ error: "ja_assinada", message: `Esta ${nomeDoc} não pode mais ser assinada (já assinada ou substituída).` }, 409);

  return json({ ok: true, status: "assinada", protocolo, assinada_em: now.toISOString(), pdf_url: await deps.files.signedUrl(signedPath, 3600) }, 200);
}

// ---------------------------------------------------------------------------------------------
// Vendedor: abre o PDF assinado de um pedido (o armazenamento é privado, então só o servidor entrega o link)
// ---------------------------------------------------------------------------------------------
export interface PdfDeps {
  authenticate: (jwt: string) => Promise<AuthUser | null>;
  proposta: PropostaStore;
  store: AssinaturaStore;
  files: AssinaturaFiles;
}

/** POST /api/whatsapp/assign?op=assinatura-pdf — { id } -> link temporário do PDF assinado (ou do original, se ainda não assinou). */
export async function handleAssinaturaPdf(request: Request, deps: PdfDeps): Promise<Response> {
  const auth = request.headers.get("authorization") ?? "";
  const jwt = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!jwt) return json({ error: "nao_autenticado", message: "Faça login." }, 401);
  const user = await deps.authenticate(jwt);
  if (!user) return json({ error: "nao_autenticado", message: "Sessão inválida ou expirada." }, 401);

  const parsed = z.object({ id: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "dados_invalidos", message: "Pedido inválido." }, 400);

  const row = await deps.store.findById(parsed.data.id);
  const deal = row ? await deps.proposta.getDealAccess(row.deal_id) : null;
  // Sem permissão responde igual a "não existe".
  if (!row || !deal || (user.role !== "head" && deal.seller_id !== user.id)) {
    return json({ error: "nao_encontrado", message: "Documento não encontrado." }, 404);
  }
  const path = row.status === "assinada" && row.assinado_pdf_path ? row.assinado_pdf_path : row.pdf_path;
  return json({ ok: true, assinado: row.status === "assinada", pdf_url: await deps.files.signedUrl(path, 600) }, 200);
}
