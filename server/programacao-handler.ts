import type { AuthUser } from "./send-handler.js";

/**
 * Dados da tela PROGRAMAÇÃO (calendário da logística: caminhões e equipe, dia a dia), só para leitura.
 * Todo usuário logado (Head ou vendedor) vê a empresa inteira. O servidor lê com a chave de serviço e devolve SÓ o que
 * a tela mostra: nada de salário, plano de saúde, CPF, observações internas nem custos (as tabelas de colaboradores e
 * da folha têm esses dados). Ninguém escreve nada por aqui.
 */
export type ProgTipo = "embalagem" | "coleta" | "viagem" | "entrega" | "retorno" | "manutencao" | "outro";
export type ProgStatus = "previsto" | "feito" | "cancelado";
export type ProgGrupo = "motorista" | "ajudante" | "outro";

export interface ProgEventoRow {
  id: string;
  /** AAAA-MM-DD */
  data: string;
  tipo: ProgTipo;
  status: ProgStatus;
  /** Mudança do CRM a que a atividade se liga (opcional). */
  dealId: string | null;
  cliente: string | null;
  caminhaoId: string | null;
  terceiro: boolean;
  local: string | null;
  /** ids de pessoas da equipe (ver `pessoas`). */
  equipe: string[];
  /** Chapas freelancer: só o nome digitado. */
  freelancers: string[];
}

export interface ProgCaminhaoRow {
  id: string;
  /** Apelido ou, sem ele, a placa. */
  nome: string;
  modelo: string | null;
  ativo: boolean;
}

export interface ProgPessoaRow {
  id: string;
  /** Só o apelido ou o primeiro nome. */
  nome: string;
  grupo: ProgGrupo;
  ativo: boolean;
}

/** Mudança fechada que ainda pode precisar de programação (a tela confere se já tem atividade). */
export interface ProgMudancaRow {
  id: string;
  nome: string;
  origem: string;
  destino: string;
  /** AAAA-MM-DD ou "" */
  dataMudanca: string;
  terceiro: boolean;
}

export interface ProgramacaoData {
  eventos: ProgEventoRow[];
  caminhoes: ProgCaminhaoRow[];
  pessoas: ProgPessoaRow[];
  fechadas: ProgMudancaRow[];
}

export interface ProgramacaoStore {
  listForProgramacao(): Promise<ProgramacaoData>;
}

export interface ProgramacaoDeps {
  authenticate: (jwt: string) => Promise<AuthUser | null>;
  store: ProgramacaoStore;
}

const json = (body: Record<string, unknown>, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });

/** POST /api/whatsapp/assign?op=programacao */
export async function handleProgramacao(request: Request, deps: ProgramacaoDeps): Promise<Response> {
  const auth = request.headers.get("authorization") ?? "";
  const jwt = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!jwt) return json({ error: "nao_autenticado", message: "Faça login." }, 401);
  const user = await deps.authenticate(jwt);
  if (!user) return json({ error: "nao_autenticado", message: "Sessão inválida ou expirada." }, 401);

  const data = await deps.store.listForProgramacao();
  return json({ ok: true, ...data }, 200);
}

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** Motorista e ajudante entram na escala; o resto do cadastro (administrativo etc.) não aparece. */
export function grupoDaFuncao(funcao: string | null | undefined): ProgGrupo {
  const f = plain(funcao ?? "");
  if (f.includes("motorista")) return "motorista";
  if (f.includes("ajudante")) return "ajudante";
  return "outro";
}

/** Só o apelido ou o primeiro nome (nunca o nome completo). */
export function nomeCurto(nome: string | null | undefined, apelido: string | null | undefined): string {
  const nick = (apelido ?? "").trim();
  if (nick) return nick;
  return (nome ?? "").trim().split(/\s+/)[0] ?? "";
}
