import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, PenLine, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { createOrdemServico, fetchOsDados } from '@/lib/whatsapp-api';
import { isWindowOpen } from '@/lib/whatsapp-utils';
import { useCRM } from '@/contexts/CRMContext';
import { SERVICO_PADRAO, type OsForm } from '@/lib/os';
import type { Deal } from '@/types/crm';
import AssinaturaPainel from './AssinaturaPainel';

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dia = (iso: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);

const TIPOS_MUDANCA = ['Mudança exclusiva', 'Mudança aproveitamento', 'Mudança retorno', 'Mudança local', 'Guarda-móveis'];

/**
 * Ordem de serviço: ficha da mudança que o cliente assina no fim, confirmando o recebimento (em perfeita ordem ou com
 * ressalvas). O formulário já vem preenchido pelo negócio, pela Programação e pelas parcelas.
 */
export default function OrdemServicoModal({ deal, isOpen, onClose }: { deal: Deal; isOpen: boolean; onClose: () => void }) {
  const { profiles } = useCRM();
  const queryClient = useQueryClient();
  const vendedor = useMemo(() => profiles.find(p => p.id === deal.sellerId)?.name || deal.sellerName || '', [profiles, deal]);

  const [form, setForm] = useState<OsForm>(() => ({
    cliente: deal.nome || '',
    cpfCnpj: '',
    telefone: deal.telefone || '',
    origem: deal.origem || '',
    destino: deal.destino || '',
    dataEmbalagem: '',
    dataColeta: '',
    dataEntrega: deal.dataMudanca || '',
    equipe: '',
    tipoMudanca: '',
    servico: SERVICO_PADRAO,
    valorMudanca: Number(deal.valor) || 0,
    parcelas: [],
    observacoes: '',
    responsavelVenda: vendedor,
    cidade: 'Belo Horizonte',
  }));
  const [link, setLink] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);

  // Datas e equipe (Programação) e parcelas: o servidor lê e entrega só o que a OS usa.
  const dados = useQuery({ queryKey: ['os-dados', deal.id], enabled: isOpen, staleTime: 60_000, retry: false, queryFn: () => fetchOsDados(deal.id) });
  const preenchido = useRef(false);
  useEffect(() => {
    const d = dados.data;
    // Só uma vez: se a busca for refeita ao voltar para a aba, não pode passar por cima do que o vendedor editou.
    if (!d || preenchido.current) return;
    preenchido.current = true;
    setForm(prev => ({
      ...prev,
      dataEmbalagem: prev.dataEmbalagem || d.dataEmbalagem,
      dataColeta: prev.dataColeta || d.dataColeta,
      dataEntrega: d.dataEntrega || prev.dataEntrega,
      equipe: prev.equipe || d.equipe,
      parcelas: prev.parcelas.length
        ? prev.parcelas
        : d.parcelas.map(p => `${p.numero}ª parcela: ${brl(p.valor)}${p.vencimento ? ` — vencimento ${dia(p.vencimento)}` : ''}`),
    }));
  }, [dados.data]);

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

  const set = <K extends keyof OsForm>(key: K, value: OsForm[K]) => setForm(prev => ({ ...prev, [key]: value }));
  const input = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';

  const gerar = async () => {
    if (!window.confirm(`Gerar o link da ordem de serviço de ${form.cliente || 'o cliente'}?\n\nO cliente verá a ordem exatamente como está agora. Se você alterar algo depois, gere um novo link (o antigo deixa de valer).`)) return;
    setGerando(true);
    try {
      const r = await createOrdemServico(deal.id, form);
      setLink(r.link);
      toast.success('Link da ordem de serviço gerado');
      queryClient.invalidateQueries({ queryKey: ['deal-assinaturas', deal.id, 'os'] });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGerando(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="bg-card rounded-2xl border border-border shadow-2xl w-full max-w-3xl h-[92vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-b border-border shrink-0">
          <div>
            <h2 className="text-lg font-bold text-card-foreground">Ordem de serviço</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Confira os dados. O cliente assina no fim da mudança, confirmando o recebimento.</p>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="p-2 rounded-lg hover:bg-muted transition-colors"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm content-start">
          {dados.isError && <p className="sm:col-span-2 text-xs text-muted-foreground">Não consegui buscar as datas da Programação e as parcelas. Preencha à mão se precisar.</p>}
          <label className="sm:col-span-2">Cliente<input className={input} value={form.cliente} onChange={e => set('cliente', e.target.value)} /></label>
          <label>CPF / CNPJ<input className={input} value={form.cpfCnpj} onChange={e => set('cpfCnpj', e.target.value)} /></label>
          <label>Telefone<input className={input} value={form.telefone} onChange={e => set('telefone', e.target.value)} /></label>
          <label className="sm:col-span-2">Endereço completo de origem<input className={input} value={form.origem} onChange={e => set('origem', e.target.value)} /></label>
          <label className="sm:col-span-2">Endereço completo de destino<input className={input} value={form.destino} onChange={e => set('destino', e.target.value)} /></label>
          <label>Tipo de mudança
            <input className={input} list="os-tipos" value={form.tipoMudanca} onChange={e => set('tipoMudanca', e.target.value)} />
            <datalist id="os-tipos">{TIPOS_MUDANCA.map(t => <option key={t} value={t} />)}</datalist>
          </label>
          <label>Equipe<input className={input} value={form.equipe} onChange={e => set('equipe', e.target.value)} placeholder="Nomes de quem executa" /></label>
          <label>Data de embalagem<input type="date" className={input} value={form.dataEmbalagem} onChange={e => set('dataEmbalagem', e.target.value)} /></label>
          <label>Data de coleta<input type="date" className={input} value={form.dataColeta} onChange={e => set('dataColeta', e.target.value)} /></label>
          <label>Data de entrega<input type="date" className={input} value={form.dataEntrega} onChange={e => set('dataEntrega', e.target.value)} /></label>
          <label>Valor da mudança (R$)<input type="number" min={0} step="0.01" className={input} value={form.valorMudanca} onChange={e => set('valorMudanca', Number(e.target.value) || 0)} /></label>
          <label className="sm:col-span-2">Parcelas (uma por linha)
            <textarea rows={3} className={input} value={form.parcelas.join('\n')} onChange={e => set('parcelas', e.target.value.split('\n').filter(l => l.trim()))} />
          </label>
          <label className="sm:col-span-2">Descrição dos serviços<textarea rows={2} className={input} value={form.servico} onChange={e => set('servico', e.target.value)} /></label>
          <label className="sm:col-span-2">Observações e adicionais para faturamento<textarea rows={3} className={input} value={form.observacoes} onChange={e => set('observacoes', e.target.value)} /></label>
          <label>Responsável pela venda<input className={input} value={form.responsavelVenda} onChange={e => set('responsavelVenda', e.target.value)} /></label>
          <label>Cidade<input className={input} value={form.cidade} onChange={e => set('cidade', e.target.value)} /></label>
        </div>

        <AssinaturaPainel
          dealId={deal.id}
          tipo="os"
          link={link}
          conversationId={conversationQ.data?.id ?? null}
          windowOpen={!!conversationQ.data && isWindowOpen(conversationQ.data.last_inbound_at ?? null)}
          enabled={isOpen}
          mensagem={l => {
            const primeiro = (form.cliente || '').trim().split(/\s+/)[0];
            return `Olá${primeiro ? `, ${primeiro}` : ''}! Sua mudança foi concluída. Segue o link para você conferir e confirmar o recebimento: ${l}\n\nÉ rápido: você abre, escolhe se recebeu tudo em ordem ou com ressalvas e assina na tela do celular. Obrigado por escolher a Amitran!`;
          }}
        />

        <div className="flex items-center justify-end gap-3 p-4 border-t border-border shrink-0">
          <button onClick={onClose} disabled={gerando} className="px-4 py-2 text-sm text-muted-foreground hover:bg-muted rounded-lg transition-colors disabled:opacity-50">Fechar</button>
          <button
            onClick={gerar}
            disabled={gerando || !form.cliente.trim()}
            className="flex items-center gap-1.5 px-4 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {gerando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PenLine className="w-3.5 h-3.5" />}
            {gerando ? 'Gerando link...' : 'Gerar link de assinatura'}
          </button>
        </div>
      </div>
    </div>
  );
}
