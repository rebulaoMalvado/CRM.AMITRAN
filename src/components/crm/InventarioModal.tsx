import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ListChecks, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { createInventario } from '@/lib/whatsapp-api';
import { isWindowOpen } from '@/lib/whatsapp-utils';
import type { InventarioBase } from '@/lib/inventario';
import type { Deal } from '@/types/crm';
import AssinaturaPainel from './AssinaturaPainel';

/**
 * Relação de bens para averbação do seguro: depois que a mudança está fechada, o vendedor gera o link; o cliente
 * relaciona os bens de cada cômodo (item, quantidade e valor), lê as condições de transporte e assina.
 */
export default function InventarioModal({ deal, isOpen, onClose }: { deal: Deal; isOpen: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<InventarioBase>(() => ({ cliente: deal.nome || '', origem: deal.origem || '', destino: deal.destino || '', cidade: 'Belo Horizonte' }));
  const [link, setLink] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);

  const conversationQ = useQuery({
    queryKey: ['deal-conversation-window', deal.id],
    enabled: isOpen,
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('crm_conversations').select('id, last_inbound_at').eq('deal_id', deal.id).maybeSingle();
      if (error) throw error;
      return data as { id: string; last_inbound_at: string | null } | null;
    },
  });

  if (!isOpen) return null;

  const set = <K extends keyof InventarioBase>(key: K, value: InventarioBase[K]) => setForm(prev => ({ ...prev, [key]: value }));
  const input = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';

  const gerar = async () => {
    if (!window.confirm(`Gerar o link da relação de bens de ${form.cliente || 'o cliente'}?\n\nO cliente preenche os bens e assina. Se você gerar outro link depois, o anterior deixa de valer.`)) return;
    setGerando(true);
    try {
      const r = await createInventario(deal.id, form);
      setLink(r.link);
      toast.success('Link da relação de bens gerado');
      queryClient.invalidateQueries({ queryKey: ['deal-assinaturas', deal.id, 'inventario'] });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGerando(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="bg-card rounded-2xl border border-border shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-b border-border shrink-0">
          <div>
            <h2 className="text-lg font-bold text-card-foreground">Relação de bens (seguro)</h2>
            <p className="text-xs text-muted-foreground mt-0.5">O cliente relaciona os bens de cada cômodo (item, quantidade e valor), lê as condições de transporte e assina.</p>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="p-2 rounded-lg hover:bg-muted transition-colors"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 gap-4 text-sm content-start">
          <label>Cliente<input className={input} value={form.cliente} onChange={e => set('cliente', e.target.value)} /></label>
          <label>Endereço completo de origem<input className={input} value={form.origem} onChange={e => set('origem', e.target.value)} /></label>
          <label>Endereço completo de entrega<input className={input} value={form.destino} onChange={e => set('destino', e.target.value)} /></label>
          <label>Cidade<input className={input} value={form.cidade} onChange={e => set('cidade', e.target.value)} /></label>
        </div>

        <AssinaturaPainel
          dealId={deal.id}
          tipo="inventario"
          link={link}
          conversationId={conversationQ.data?.id ?? null}
          windowOpen={!!conversationQ.data && isWindowOpen(conversationQ.data.last_inbound_at ?? null)}
          enabled={isOpen}
          mensagem={l => {
            const primeiro = (form.cliente || '').trim().split(/\s+/)[0];
            return `Olá${primeiro ? `, ${primeiro}` : ''}! Para a averbação do seguro da sua mudança, precisamos da relação dos seus bens. Segue o link: ${l}\n\nVocê relaciona os itens de cada cômodo (nome, quantidade e valor), lê as condições de transporte e assina na tela do celular. Qualquer dúvida, é só falar comigo!`;
          }}
        />

        <div className="flex items-center justify-end gap-3 p-4 border-t border-border shrink-0">
          <button onClick={onClose} disabled={gerando} className="px-4 py-2 text-sm text-muted-foreground hover:bg-muted rounded-lg transition-colors disabled:opacity-50">Fechar</button>
          <button
            onClick={gerar}
            disabled={gerando || !form.cliente.trim()}
            className="flex items-center gap-1.5 px-4 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {gerando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ListChecks className="w-3.5 h-3.5" />}
            {gerando ? 'Gerando link...' : 'Gerar link da relação de bens'}
          </button>
        </div>
      </div>
    </div>
  );
}
