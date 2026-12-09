import { z } from "zod";
import type { PropostaStore } from "./proposta-handler.js";
import type { AuthUser } from "./send-handler.js";

/**
 * Dados que preenchem a ordem de serviço a partir da Programação e das parcelas do negócio.
 * A Programação só o Head lê direto do banco, então o servidor lê com a chave de serviço, depois de conferir
 * que o usuário pode ver o negócio, e devolve só o que a OS usa (datas, primeiros nomes da equipe, parcelas).
 */
export interface OsDados {
  dataEmbalagem: string;
  dataColeta: string;
  dataEntrega: string;
  /** Primeiros nomes (ou apelidos) e chapas, separados por vírgula. */
  equipe: string;
  parcelas: { numero: number; valor: number; vencimento: string }[];
}

export interface OsStore {
  getOsDados(dealId: string): Promise<OsDados>;
}

export interface OsDeps {
  authenticate: (jwt: string) => Promise<AuthUser | null>;
  proposta: PropostaStore;
  store: OsStore;
}

const json = (body: Record<string, unknown>, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });

/** POST /api/whatsapp/assign?op=os-dados — { deal_id } */
export async function handleOsDados(request: Request, deps: OsDeps): Promise<Response> {
  const auth = request.headers.get("authorization") ?? "";
  const jwt = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!jwt) return json({ error: "nao_autenticado", message: "Faça login." }, 401);
  const user = await deps.authenticate(jwt);
  if (!user) return json({ error: "nao_autenticado", message: "Sessão inválida ou expirada." }, 401);

  const parsed = z.object({ deal_id: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "dados_invalidos", message: "Pedido inválido." }, 400);

  const deal = await deps.proposta.getDealAccess(parsed.data.deal_id);
  // Sem permissão responde igual a "não existe".
  if (!deal || (user.role !== "head" && deal.seller_id !== user.id)) {
    return json({ error: "negocio_nao_encontrado", message: "Negócio não encontrado." }, 404);
  }
  return json({ ok: true, ...(await deps.store.getOsDados(parsed.data.deal_id)) }, 200);
}
