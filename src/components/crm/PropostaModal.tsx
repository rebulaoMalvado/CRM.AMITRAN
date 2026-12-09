import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { createAssinatura, downloadPropostaPdf, fetchAssinaturaPdfUrl, sendPropostaWhatsapp, sendWhatsappMessage } from '@/lib/whatsapp-api';
import { isWindowOpen } from '@/lib/whatsapp-utils';
import { Deal, Profile } from '@/types/crm';
import { useCRM } from '@/contexts/CRMContext';
import { buildPropostaHtml, defaultTotal, formatDateBR, imprimirProposta, type PropostaForm } from '@/lib/proposta';
import { formatCurrency } from '@/lib/crm-utils';
import { toast } from 'sonner';
import { X, Printer, Loader2, Download, MessageCircle, PenLine, Copy } from 'lucide-react';

interface PropostaModalProps {
  deal: Deal;
  isOpen: boolean;
  onClose: () => void;
}

const DEFAULTS = {
  tipo: 'Residencial',
  valorSeguro: 'A DECLARAR',
};

const buildInitialForm = (deal: Deal, vendedor?: Profile): PropostaForm => {
  const valorMudanca = Number(deal.valor) || 0;
  return {
    nomeCliente: deal.nome || '',
    telefoneCliente: deal.telefone || '',
    volumeEstimado: '',
    dataMudanca: deal.dataMudanca || '',
    prazoExecucao: '',
    tipo: DEFAULTS.tipo,
    origem: deal.origem || '',
    destino: deal.destino || '',
    observacoes: '',
    valorMudanca,
    valorSeguro: DEFAULTS.valorSeguro,
    total: defaultTotal(valorMudanca),
    nomeVendedor: vendedor?.name || deal.sellerName || '',
    emailVendedor: vendedor?.email || '',
  };
};

const sanitizeFileName = (s: string): string =>
  s.replace(/[^\p{L}\p{N}_\- ]+/gu, '').trim().replace(/\s+/g, '_') || 'cliente';

interface AssinaturaLinha {
  id: string;
  status: 'pendente' | 'visualizada' | 'assinada' | 'cancelada';
  created_at: string;
  expira_em: string;
  assinada_em: string | null;
  assinante_nome: string | null;
}

const STATUS_ASSINATURA: Record<AssinaturaLinha['status'], { texto: string; classe: string }> = {
  pendente: { texto: 'Aguardando o cliente', classe: 'bg-muted text-muted-foreground' },
  visualizada: { texto: 'Cliente abriu', classe: 'bg-amber-100 text-amber-800' },
  assinada: { texto: 'Assinada', classe: 'bg-green-100 text-green-800' },
  cancelada: { texto: 'Substituída', classe: 'bg-muted text-muted-foreground line-through' },
};

const PropostaModal = ({ deal, isOpen, onClose }: PropostaModalProps) => {
  const { profiles, updateDeal, refresh } = useCRM();
  const queryClient = useQueryClient();
  const vendedor = useMemo(() => profiles.find(p => p.id === deal.sellerId), [profiles, deal.sellerId]);

  const [form, setForm] = useState<PropostaForm>(() => buildInitialForm(deal, vendedor));
  const [baseTemplate, setBaseTemplate] = useState<string | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [loadingTemplate, setLoadingTemplate] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [sending, setSending] = useState(false);
  const debounceRef = useRef<number | null>(null);

  // Reseta form quando o deal muda
  useEffect(() => {
    setForm(buildInitialForm(deal, vendedor));
  }, [deal, vendedor]);

  // Carrega template uma vez
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoadingTemplate(true);
    buildPropostaHtml(buildInitialForm(deal, vendedor))
      .then(html => {
        if (cancelled) return;
        setPreviewHtml(html);
        // Cache a versão "achatada" sem form aplicado pra atualizações rápidas
        // posteriores. Reaplicamos a partir desta string.
        setBaseTemplate(html);
        setLoadingTemplate(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'desconhecido';
        toast.error('Erro ao carregar proposta: ' + message);
        setLoadingTemplate(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, deal.id]);

  // Atualiza preview com debounce ao mudar form
  useEffect(() => {
    if (!isOpen || !baseTemplate) return;
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      // baseTemplate já foi construído com o form inicial — refazemos a partir
      // do template "limpo" recarregando do cache de buildPropostaHtml.
      buildPropostaHtml(form)
        .then(html => setPreviewHtml(html))
        .catch(() => { /* erros já reportados na carga inicial */ });
    }, 250);
    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
  }, [form, isOpen, baseTemplate]);

  const changedFields = useMemo(() => {
    const diffs: { label: string; from: string; to: string }[] = [];
    if (form.nomeCliente !== (deal.nome || '')) {
      diffs.push({ label: 'Nome', from: deal.nome || '—', to: form.nomeCliente || '—' });
    }
    if (form.telefoneCliente !== (deal.telefone || '')) {
      diffs.push({ label: 'Telefone', from: deal.telefone || '—', to: form.telefoneCliente || '—' });
    }
    if (form.dataMudanca !== (deal.dataMudanca || '')) {
      diffs.push({
        label: 'Data da mudança',
        from: deal.dataMudanca ? formatDateBR(deal.dataMudanca) : '—',
        to: form.dataMudanca ? formatDateBR(form.dataMudanca) : '—',
      });
    }
    if (form.origem !== (deal.origem || '')) {
      diffs.push({ label: 'Origem', from: deal.origem || '—', to: form.origem || '—' });
    }
    if (form.destino !== (deal.destino || '')) {
      diffs.push({ label: 'Destino', from: deal.destino || '—', to: form.destino || '—' });
    }
    if (Number(form.valorMudanca) !== Number(deal.valor || 0)) {
      diffs.push({
        label: 'Valor',
        from: formatCurrency(Number(deal.valor) || 0),
        to: formatCurrency(Number(form.valorMudanca) || 0),
      });
    }
    return diffs;
  }, [form, deal]);

  // Conversa de WhatsApp do lead (existe quando ele veio pela Carol). O banco só devolve se o usuário puder vê-la.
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

  // Pedidos de assinatura deste negócio (o banco só mostra ao dono do negócio e ao Head).
  const assinaturasQ = useQuery({
    queryKey: ['deal-assinaturas', deal.id],
    enabled: isOpen,
    refetchInterval: 20_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('assinaturas')
        .select('id, status, created_at, expira_em, assinada_em, assinante_nome')
        .eq('deal_id', deal.id)
        .order('created_at', { ascending: false })
        .limit(5);
      if (error) throw error;
      return (data ?? []) as AssinaturaLinha[];
    },
  });
  const [linkGerado, setLinkGerado] = useState<string | null>(null);
  const [gerandoLink, setGerandoLink] = useState(false);
  const [enviandoLink, setEnviandoLink] = useState(false);

  if (!isOpen) return null;

  const hasConversation = !!conversationQ.data;
  const windowOpen = hasConversation && isWindowOpen(conversationQ.data?.last_inbound_at ?? null);
  const busy = generating || downloading || sending || gerandoLink || enviandoLink;

  const updateDealFromForm = async () => {
    await updateDeal(deal.id, {
      nome: form.nomeCliente,
      telefone: form.telefoneCliente,
      dataMudanca: form.dataMudanca,
      origem: form.origem,
      destino: form.destino,
      valor: Number(form.valorMudanca) || 0,
    });
    toast.success('Deal atualizado');
  };

  // Baixa o PDF gerado pelo servidor (mesma qualidade da impressão, sem diálogo).
  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      const { blob, filename } = await downloadPropostaPdf(deal.id, form);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast.success('PDF gerado e baixado');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  // Gera o PDF no servidor e envia ao cliente pelo WhatsApp (pede confirmação: é uma ação externa).
  const handleSendWhatsapp = async () => {
    if (!window.confirm(`Enviar a proposta em PDF para ${form.nomeCliente || 'o cliente'} pelo WhatsApp agora?\n\nO cliente vai receber o arquivo na conversa.`)) return;
    setSending(true);
    try {
      if (changedFields.length > 0 && window.confirm('Você alterou dados da proposta. Atualizar também o negócio com esses dados?')) {
        await updateDealFromForm();
      }
      await sendPropostaWhatsapp(deal.id, form);
      toast.success('Proposta enviada pelo WhatsApp');
      await refresh(); // a etapa pode ter mudado para "Orçamento enviado"
      queryClient.invalidateQueries({ queryKey: ['wa-messages'] });
      queryClient.invalidateQueries({ queryKey: ['wa-conversations'] });
      onClose();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  // Gera o link de assinatura: o servidor congela a proposta como está agora. Quem envia é o vendedor (copiar ou WhatsApp).
  const handlePedirAssinatura = async () => {
    if (!window.confirm(`Gerar o link de assinatura da proposta de ${form.nomeCliente || 'o cliente'}?\n\nO cliente verá a proposta exatamente como está agora. Se você alterar algo depois, gere um novo link (o antigo deixa de valer).`)) return;
    setGerandoLink(true);
    try {
      if (changedFields.length > 0 && window.confirm('Você alterou dados da proposta. Atualizar também o negócio com esses dados?')) {
        await updateDealFromForm();
      }
      const r = await createAssinatura(deal.id, form);
      setLinkGerado(r.link);
      toast.success('Link de assinatura gerado');
      await refresh(); // a etapa pode ter mudado para "Orçamento enviado"
      queryClient.invalidateQueries({ queryKey: ['deal-assinaturas', deal.id] });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setGerandoLink(false);
    }
  };

  const handleCopiarLink = async () => {
    if (!linkGerado) return;
    try {
      await navigator.clipboard.writeText(linkGerado);
      toast.success('Link copiado');
    } catch {
      toast.error('Não consegui copiar. Selecione o link e copie manualmente.');
    }
  };

  const handleEnviarLink = async () => {
    const conversationId = conversationQ.data?.id;
    if (!linkGerado || !conversationId) return;
    if (!window.confirm(`Enviar o link de assinatura para ${form.nomeCliente || 'o cliente'} pelo WhatsApp agora?`)) return;
    setEnviandoLink(true);
    try {
      const primeiro = (form.nomeCliente || '').trim().split(/\s+/)[0];
      await sendWhatsappMessage(
        conversationId,
        `Olá${primeiro ? `, ${primeiro}` : ''}! Segue o link para você conferir e assinar a proposta da Amitran: ${linkGerado}\n\nÉ rápido: você abre, confere e assina na tela do celular. O link vale por 15 dias.`,
      );
      toast.success('Link enviado pelo WhatsApp');
      queryClient.invalidateQueries({ queryKey: ['wa-messages'] });
      queryClient.invalidateQueries({ queryKey: ['wa-conversations'] });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setEnviandoLink(false);
    }
  };

  const handleAbrirAssinado = async (id: string) => {
    try {
      const r = await fetchAssinaturaPdfUrl(id);
      window.open(r.pdf_url, '_blank', 'noopener');
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const handleGerarClick = () => {
    if (changedFields.length > 0) {
      setShowConfirm(true);
    } else {
      void doGerarPdf(false);
    }
  };

  const doGerarPdf = async (alsoUpdateDeal: boolean) => {
    setShowConfirm(false);
    setGenerating(true);
    try {
      if (alsoUpdateDeal) {
        await updateDeal(deal.id, {
          nome: form.nomeCliente,
          telefone: form.telefoneCliente,
          dataMudanca: form.dataMudanca,
          origem: form.origem,
          destino: form.destino,
          valor: Number(form.valorMudanca) || 0,
        });
        toast.success('Deal atualizado');
      }
      const today = new Date();
      const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      const docTitle = `Proposta_Amitran_${sanitizeFileName(form.nomeCliente)}_${stamp}`;
      await imprimirProposta(form, docTitle);
      toast.success('Diálogo de impressão aberto. Escolha "Salvar como PDF".');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'desconhecido';
      toast.error('Erro ao abrir impressão: ' + message);
    } finally {
      setGenerating(false);
    }
  };

  const setField = <K extends keyof PropostaForm>(key: K, value: PropostaForm[K]) => {
    setForm(prev => {
      const next = { ...prev, [key]: value };
      // Mudou valor da mudança: se o total ainda estava no formato padrão
      // (não foi customizado pelo usuário), recomputa. Senão, mantém o custom.
      if (key === 'valorMudanca' && prev.total === defaultTotal(prev.valorMudanca)) {
        next.total = defaultTotal(value as number);
      }
      return next;
    });
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="bg-card rounded-2xl border border-border shadow-2xl w-full max-w-7xl h-[92vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-5 border-b border-border shrink-0">
          <div>
            <h2 className="text-lg font-bold text-card-foreground">Gerar Proposta Comercial</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Edite os campos à esquerda — o preview à direita atualiza em tempo real.</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-muted transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 grid grid-cols-1 lg:grid-cols-[380px_1fr] min-h-0">
          {/* Coluna form */}
          <div className="border-r border-border overflow-y-auto p-5 space-y-3">
            <Field label="Nome cliente">
              <input
                value={form.nomeCliente}
                onChange={e => setField('nomeCliente', e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Telefone cliente">
              <input
                value={form.telefoneCliente}
                onChange={e => setField('telefoneCliente', e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Volume estimado">
              <div className="relative">
                <input
                  value={form.volumeEstimado}
                  onChange={e => setField('volumeEstimado', e.target.value)}
                  placeholder="ex: 22"
                  className={inputCls + ' pr-10'}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">m³</span>
              </div>
            </Field>
            <Field label="Data da mudança">
              <input
                type="date"
                value={form.dataMudanca}
                onChange={e => setField('dataMudanca', e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Prazo de execução">
              <input
                value={form.prazoExecucao}
                onChange={e => setField('prazoExecucao', e.target.value)}
                placeholder="ex: 1 dia"
                className={inputCls}
              />
            </Field>
            <Field label="Tipo">
              <input
                value={form.tipo}
                onChange={e => setField('tipo', e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Origem">
              <input
                value={form.origem}
                onChange={e => setField('origem', e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Destino">
              <input
                value={form.destino}
                onChange={e => setField('destino', e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Observações">
              <textarea
                value={form.observacoes}
                onChange={e => setField('observacoes', e.target.value)}
                rows={3}
                placeholder="Observações que aparecem na proposta"
                className={inputCls + ' resize-y'}
              />
            </Field>
            <Field label="Valor da mudança (R$)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={form.valorMudanca}
                onChange={e => setField('valorMudanca', Number(e.target.value))}
                className={inputCls}
              />
              <span className="text-[11px] text-muted-foreground mt-1 block">{formatCurrency(Number(form.valorMudanca) || 0)}</span>
            </Field>
            <Field label="Valor do seguro">
              <input
                value={form.valorSeguro}
                onChange={e => setField('valorSeguro', e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Total">
              <input
                value={form.total}
                onChange={e => setField('total', e.target.value)}
                className={inputCls}
              />
              <span className="text-[11px] text-muted-foreground mt-1 block">
                Atualiza automaticamente quando você muda o valor da mudança. Edite à vontade.
              </span>
            </Field>
          </div>

          {/* Coluna preview */}
          <div className="bg-muted/30 overflow-hidden flex flex-col min-h-0">
            <div className="flex-1 overflow-auto p-4 flex justify-center">
              {loadingTemplate || !previewHtml ? (
                <div className="flex items-center gap-2 text-muted-foreground text-sm self-center">
                  <Loader2 className="w-4 h-4 animate-spin" /> Carregando proposta...
                </div>
              ) : (
                <iframe
                  title="Preview da Proposta"
                  srcDoc={previewHtml}
                  className="bg-white shadow-lg rounded"
                  style={{ width: '210mm', minHeight: '297mm', border: 0 }}
                />
              )}
            </div>
          </div>
        </div>

        {(linkGerado || (assinaturasQ.data?.length ?? 0) > 0) && (
          <div className="px-4 py-3 border-t border-border bg-muted/30 shrink-0 space-y-2 text-sm" data-testid="painel-assinatura">
            {linkGerado && (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">Link de assinatura (vale 15 dias; envie ao cliente):</p>
                <div className="flex flex-wrap items-center gap-2">
                  <input readOnly value={linkGerado} onFocus={e => e.currentTarget.select()} className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1.5 text-xs" />
                  <button onClick={handleCopiarLink} className="flex items-center gap-1.5 rounded-md bg-muted px-3 py-1.5 text-xs text-card-foreground hover:bg-accent">
                    <Copy className="w-3.5 h-3.5" /> Copiar
                  </button>
                  {hasConversation && (
                    <button
                      onClick={handleEnviarLink}
                      disabled={busy || !windowOpen}
                      title={windowOpen ? 'Envia o link ao cliente pela conversa de WhatsApp' : 'Janela de 24h fechada: copie o link e envie por outro canal'}
                      className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {enviandoLink ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageCircle className="w-3.5 h-3.5" />}
                      Enviar link pelo WhatsApp
                    </button>
                  )}
                </div>
              </div>
            )}
            {(assinaturasQ.data ?? []).map(a => (
              <div key={a.id} className="flex flex-wrap items-center gap-2 text-xs">
                <span className={'rounded-full px-2 py-0.5 font-medium ' + STATUS_ASSINATURA[a.status].classe}>{STATUS_ASSINATURA[a.status].texto}</span>
                <span className="text-muted-foreground">
                  {a.status === 'assinada' && a.assinada_em
                    ? `${new Date(a.assinada_em).toLocaleString('pt-BR')} · ${a.assinante_nome ?? ''}`
                    : `gerado em ${new Date(a.created_at).toLocaleString('pt-BR')}`}
                </span>
                {a.status !== 'cancelada' && (
                  <button onClick={() => handleAbrirAssinado(a.id)} className="text-primary underline">
                    {a.status === 'assinada' ? 'Abrir PDF assinado' : 'Abrir PDF enviado'}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 p-4 border-t border-border shrink-0">
          <button
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2 text-sm text-muted-foreground hover:bg-muted rounded-lg transition-colors disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            onClick={handleGerarClick}
            disabled={busy || loadingTemplate}
            title="Abre a impressão do navegador (Salvar como PDF)"
            className="flex items-center gap-1.5 px-4 py-2 text-sm bg-muted text-card-foreground rounded-lg hover:bg-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
            {generating ? 'Abrindo...' : 'Imprimir'}
          </button>
          <button
            onClick={handleDownloadPdf}
            disabled={busy}
            title="O servidor gera o PDF e baixa direto, sem diálogo"
            className="flex items-center gap-1.5 px-4 py-2 text-sm bg-muted text-card-foreground rounded-lg hover:bg-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            {downloading ? 'Gerando PDF...' : 'Baixar PDF'}
          </button>
          <button
            onClick={handlePedirAssinatura}
            disabled={busy || loadingTemplate}
            title="Gera um link para o cliente assinar a proposta (o aceite vira o contrato)"
            className="flex items-center gap-1.5 px-4 py-2 text-sm bg-muted text-card-foreground rounded-lg hover:bg-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {gerandoLink ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PenLine className="w-3.5 h-3.5" />}
            {gerandoLink ? 'Gerando link...' : 'Pedir assinatura'}
          </button>
          {hasConversation && (
            <button
              onClick={handleSendWhatsapp}
              disabled={busy || !windowOpen}
              title={windowOpen ? 'Gera o PDF e envia ao cliente pela conversa de WhatsApp' : 'Janela de 24h fechada: o cliente precisa escrever de novo para liberar o envio'}
              className="flex items-center gap-1.5 px-4 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageCircle className="w-3.5 h-3.5" />}
              {sending ? 'Enviando...' : 'Enviar pelo WhatsApp'}
            </button>
          )}
        </div>
      </div>

      {showConfirm && (
        <ConfirmUpdateModal
          changes={changedFields}
          onCancel={() => setShowConfirm(false)}
          onJustPdf={() => void doGerarPdf(false)}
          onUpdateAndPdf={() => void doGerarPdf(true)}
        />
      )}
    </div>
  );
};

const inputCls =
  'w-full px-3 py-2 text-sm bg-muted border border-border rounded-lg text-card-foreground focus:outline-none focus:ring-2 focus:ring-primary/50';

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <label className="text-xs font-medium text-muted-foreground mb-1 block">{label}</label>
    {children}
  </div>
);


interface ConfirmProps {
  changes: { label: string; from: string; to: string }[];
  onCancel: () => void;
  onJustPdf: () => void;
  onUpdateAndPdf: () => void;
}

const ConfirmUpdateModal = ({ changes, onCancel, onJustPdf, onUpdateAndPdf }: ConfirmProps) => (
  <div
    className="fixed inset-0 bg-foreground/60 backdrop-blur-sm z-[60] flex items-center justify-center p-4"
    onClick={onCancel}
  >
    <div
      className="bg-card rounded-2xl border border-border shadow-2xl w-full max-w-md p-5 space-y-4"
      onClick={e => e.stopPropagation()}
    >
      <div>
        <h3 className="text-base font-bold text-card-foreground">Atualizar deal?</h3>
        <p className="text-xs text-muted-foreground mt-1">
          Você alterou os campos abaixo. Deseja salvar as alterações no deal também?
        </p>
      </div>
      <div className="rounded-lg border border-border bg-muted/40 divide-y divide-border text-xs">
        {changes.map(c => (
          <div key={c.label} className="px-3 py-2 grid grid-cols-[110px_1fr] gap-2">
            <span className="font-semibold text-card-foreground">{c.label}</span>
            <span className="text-muted-foreground truncate">
              <span className="line-through">{c.from}</span>
              {' → '}
              <span className="text-card-foreground font-medium">{c.to}</span>
            </span>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <button
          onClick={onUpdateAndPdf}
          className="w-full px-4 py-2 text-sm font-medium bg-primary text-primary-foreground rounded-lg hover:opacity-90 transition-opacity"
        >
          Sim, atualizar deal e gerar PDF
        </button>
        <button
          onClick={onJustPdf}
          className="w-full px-4 py-2 text-sm text-card-foreground bg-muted hover:bg-accent rounded-lg transition-colors"
        >
          Não, só gerar PDF
        </button>
        <button
          onClick={onCancel}
          className="w-full px-4 py-2 text-xs text-muted-foreground hover:bg-muted rounded-lg transition-colors"
        >
          Cancelar
        </button>
      </div>
    </div>
  </div>
);

export default PropostaModal;
