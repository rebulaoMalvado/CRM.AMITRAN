import { supabase } from '@/lib/supabase';

/**
 * Um negócio só vai para "Fechado" depois que o cliente assina a proposta pelo link. Sem assinatura, o vendedor
 * pede aprovação ao Head. A trava fica no banco (gatilho em deals); aqui só entendemos o erro e falamos com as
 * tabelas do pedido.
 */
export const FECHAMENTO_BLOQUEADO = 'FECHAMENTO_SEM_ASSINATURA';

export const isFechamentoBloqueado = (err: { message?: string } | null | undefined): boolean =>
  !!err?.message?.includes(FECHAMENTO_BLOQUEADO);

export const MSG_FECHAMENTO_BLOQUEADO =
  'Para fechar, o cliente precisa assinar a proposta pelo link. Sem a assinatura, peça a aprovação do Head.';

export const MIN_MOTIVO = 10;

export interface PedidoFechamento {
  id: string;
  deal_id: string;
  motivo: string;
  status: 'pendente' | 'aprovada' | 'recusada';
  created_at: string;
  decidido_em: string | null;
  decisao_motivo: string | null;
}

export interface PedidoPendente extends PedidoFechamento {
  deals: { nome: string; valor: number | null; seller_id: string | null } | null;
}

const COLUNAS = 'id, deal_id, motivo, status, created_at, decidido_em, decisao_motivo';

/** O pedido mais recente de um negócio (o banco só mostra ao dono do negócio e ao Head). */
export async function ultimoPedido(dealId: string): Promise<PedidoFechamento | null> {
  const { data, error } = await supabase
    .from('aprovacoes_fechamento')
    .select(COLUNAS)
    .eq('deal_id', dealId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as PedidoFechamento | null) ?? null;
}

export async function pedirAprovacao(dealId: string, motivo: string): Promise<void> {
  const texto = motivo.trim();
  if (texto.length < MIN_MOTIVO) throw new Error('Explique o motivo (pelo menos 10 letras).');
  const { error } = await supabase.from('aprovacoes_fechamento').insert({ deal_id: dealId, motivo: texto });
  if (error) {
    if (error.code === '23505') throw new Error('Já existe um pedido pendente para este negócio.');
    throw new Error(error.message);
  }
}

/** Pedidos esperando decisão (para o Head). */
export async function listarPendentes(): Promise<PedidoPendente[]> {
  const { data, error } = await supabase
    .from('aprovacoes_fechamento')
    .select(`${COLUNAS}, deals(nome, valor, seller_id)`)
    .eq('status', 'pendente')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as unknown as PedidoPendente[];
}

export async function decidirFechamento(id: string, aprovar: boolean, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('decidir_fechamento', { p_id: id, p_aprovar: aprovar, p_motivo: motivo.trim() || null });
  if (error) throw new Error(error.message);
}
