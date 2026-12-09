import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2, ShieldCheck, X, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useCRM } from '@/contexts/CRMContext';
import { formatCurrency } from '@/lib/crm-utils';
import { decidirFechamento, listarPendentes, type PedidoPendente } from '@/lib/fechamento';

const QUERY_KEY = ['aprovacoes-fechamento-pendentes'];

/** Botão do Head no cabeçalho: mostra quantos pedidos de fechamento sem assinatura esperam decisão. */
export function AprovacoesButton() {
  const [aberto, setAberto] = useState(false);
  const pendentes = useQuery({ queryKey: QUERY_KEY, queryFn: listarPendentes, refetchInterval: 30_000 });
  const total = pendentes.data?.length ?? 0;

  return (
    <>
      <button
        onClick={() => setAberto(true)}
        className="relative flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-muted text-card-foreground hover:bg-accent transition-colors"
        title="Pedidos de fechamento sem a proposta assinada"
      >
        <ShieldCheck className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Aprovações</span>
        {total > 0 && (
          <span className="ml-0.5 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold leading-none text-primary-foreground" data-testid="aprovacoes-total">{total}</span>
        )}
      </button>
      {aberto && <AprovacoesModal pedidos={pendentes.data ?? []} carregando={pendentes.isLoading} onClose={() => setAberto(false)} />}
    </>
  );
}

function AprovacoesModal({ pedidos, carregando, onClose }: { pedidos: PedidoPendente[]; carregando: boolean; onClose: () => void }) {
  return createPortal(
    <div className="modal-overlay" style={{ zIndex: 60 }} onClick={onClose}>
      <div className="bg-card rounded-2xl border border-border shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()} role="dialog" aria-label="Aprovações de fechamento">
        <div className="flex items-center justify-between p-5 border-b border-border shrink-0">
          <div>
            <h2 className="text-lg font-bold text-card-foreground">Aprovações de fechamento</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Negócios que o vendedor quer fechar sem a proposta assinada pelo cliente.</p>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="p-2 rounded-lg hover:bg-muted"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {carregando ? (
            <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          ) : pedidos.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">Nenhum pedido esperando decisão.</p>
          ) : (
            pedidos.map(p => <PedidoItem key={p.id} pedido={p} />)
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function PedidoItem({ pedido }: { pedido: PedidoPendente }) {
  const { profiles, refresh } = useCRM();
  const queryClient = useQueryClient();
  const [obs, setObs] = useState('');
  const [ocupado, setOcupado] = useState<'aprovar' | 'recusar' | null>(null);
  const vendedor = profiles.find(x => x.id === pedido.deals?.seller_id)?.name;

  const decidir = async (aprovar: boolean) => {
    if (!aprovar && obs.trim().length < 5) {
      toast.error('Explique por que está recusando (o vendedor vai ler).');
      return;
    }
    setOcupado(aprovar ? 'aprovar' : 'recusar');
    try {
      await decidirFechamento(pedido.id, aprovar, obs);
      toast.success(aprovar ? 'Aprovado: o negócio foi para Fechado' : 'Pedido recusado');
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      if (aprovar) await refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div className="rounded-xl border border-border p-4 space-y-3" data-testid="pedido-fechamento">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-card-foreground">{pedido.deals?.nome ?? 'Negócio'}</p>
        <p className="text-xs text-muted-foreground">
          {vendedor ? `${vendedor} · ` : ''}
          {pedido.deals?.valor ? `${formatCurrency(Number(pedido.deals.valor))} · ` : ''}
          {new Date(pedido.created_at).toLocaleString('pt-BR')}
        </p>
      </div>
      <p className="rounded-lg bg-muted/60 p-3 text-sm text-card-foreground">“{pedido.motivo}”</p>
      <input
        value={obs}
        onChange={e => setObs(e.target.value)}
        placeholder="Observação para o vendedor (obrigatória se recusar)"
        maxLength={500}
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
      />
      <div className="flex justify-end gap-2">
        <button onClick={() => decidir(false)} disabled={!!ocupado} className="flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg text-destructive hover:bg-destructive/10 disabled:opacity-50">
          {ocupado === 'recusar' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <XCircle className="w-3.5 h-3.5" />} Recusar
        </button>
        <button onClick={() => decidir(true)} disabled={!!ocupado} className="flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50">
          {ocupado === 'aprovar' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />} Aprovar e fechar
        </button>
      </div>
    </div>
  );
}
