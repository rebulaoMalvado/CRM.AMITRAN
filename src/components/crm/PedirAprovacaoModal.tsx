import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, ShieldQuestion, X } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { MIN_MOTIVO, pedirAprovacao, ultimoPedido, type PedidoFechamento } from '@/lib/fechamento';

/**
 * Aparece quando o banco barra a ida para "Fechado" (cliente ainda não assinou a proposta):
 * o vendedor explica o motivo e pede a aprovação do Head.
 */
export default function PedirAprovacaoModal({ deal, onClose }: { deal: { id: string; nome: string } | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [existente, setExistente] = useState<PedidoFechamento | null>(null);
  const [carregando, setCarregando] = useState(false);

  useEffect(() => {
    setMotivo('');
    setExistente(null);
    if (!deal) return;
    let cancelado = false;
    setCarregando(true);
    ultimoPedido(deal.id)
      .then(p => !cancelado && setExistente(p?.status === 'pendente' ? p : null))
      .catch(() => undefined)
      .finally(() => !cancelado && setCarregando(false));
    return () => {
      cancelado = true;
    };
  }, [deal]);

  if (!deal) return null;

  const enviar = async () => {
    setEnviando(true);
    try {
      await pedirAprovacao(deal.id, motivo);
      toast.success('Pedido enviado ao Head');
      queryClient.invalidateQueries({ queryKey: ['pedido-fechamento', deal.id] });
      onClose();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  return createPortal(
    <div className="modal-overlay" style={{ zIndex: 60 }} onClick={onClose}>
      <div className="bg-card rounded-2xl border border-border shadow-2xl w-full max-w-md p-5 space-y-4" onClick={e => e.stopPropagation()} role="dialog" aria-label="Pedir aprovação do fechamento">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <ShieldQuestion className="w-5 h-5 text-primary mt-0.5" />
            <div>
              <h2 className="text-base font-bold text-card-foreground">Fechar sem a assinatura?</h2>
              <p className="text-xs text-muted-foreground mt-0.5">{deal.nome}</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="p-1.5 rounded-lg hover:bg-muted"><X className="w-4 h-4" /></button>
        </div>

        <p className="text-sm text-muted-foreground">
          Um negócio só vai para <strong>Fechado</strong> depois que o cliente assina a proposta pelo link
          (Gerar Proposta → Pedir assinatura). Se não deu para colher a assinatura, peça a aprovação do Head.
        </p>

        {carregando ? (
          <div className="flex justify-center py-4"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>
        ) : existente ? (
          <p className="rounded-lg bg-muted/60 p-3 text-sm text-card-foreground" data-testid="pedido-pendente">
            Já existe um pedido aguardando o Head para este negócio: “{existente.motivo}”.
          </p>
        ) : (
          <label className="block text-sm">
            <span className="text-card-foreground">Por que fechar sem a assinatura?</span>
            <textarea
              value={motivo}
              onChange={e => setMotivo(e.target.value)}
              rows={4}
              maxLength={1000}
              placeholder="Ex.: o cliente já pagou o sinal e confirmou por áudio no WhatsApp."
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
          </label>
        )}

        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm text-muted-foreground hover:bg-muted rounded-lg">{existente ? 'Entendi' : 'Cancelar'}</button>
          {!existente && !carregando && (
            <button
              onClick={enviar}
              disabled={enviando || motivo.trim().length < MIN_MOTIVO}
              className="flex items-center gap-1.5 px-4 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {enviando && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Pedir aprovação ao Head
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
