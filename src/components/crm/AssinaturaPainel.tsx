import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Loader2, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { fetchAssinaturaPdfUrl, sendWhatsappMessage } from '@/lib/whatsapp-api';
import { reaisTexto } from '@/lib/inventario';

export interface AssinaturaLinha {
  id: string;
  status: 'pendente' | 'visualizada' | 'assinada' | 'cancelada';
  created_at: string;
  expira_em: string;
  assinada_em: string | null;
  assinante_nome: string | null;
  /** Trilha da assinatura; na ordem de serviço traz a avaliação do cliente. */
  evidencia: {
    avaliacao?: { comercial: number; operacao: number; voltaria: number };
    sugestoes?: string | null;
    /** Relação de bens: o que o cliente declarou. */
    inventario?: { total: number; itens: number };
  } | null;
}

const STATUS: Record<AssinaturaLinha['status'], { texto: string; classe: string }> = {
  pendente: { texto: 'Aguardando o cliente', classe: 'bg-muted text-muted-foreground' },
  visualizada: { texto: 'Cliente abriu', classe: 'bg-amber-100 text-amber-800' },
  assinada: { texto: 'Assinada', classe: 'bg-green-100 text-green-800' },
  cancelada: { texto: 'Substituída', classe: 'bg-muted text-muted-foreground line-through' },
};

const NOME_TIPO = { proposta: 'proposta', os: 'ordem-de-servico', inventario: 'relacao-de-bens' } as const;

/** Ex.: "proposta-assinada-Maria-Silva.pdf" (sem acentos nem sinais, para o nome valer em qualquer computador). */
function nomeDoArquivo(tipo: keyof typeof NOME_TIPO, a: AssinaturaLinha): string {
  const nome = (a.assinante_nome ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const situacao = a.status === 'assinada' ? 'assinada' : 'enviada';
  return [NOME_TIPO[tipo], situacao, nome].filter(Boolean).join('-') + '.pdf';
}

/**
 * Link de assinatura recém-gerado (copiar ou enviar pelo WhatsApp) e o histórico dos pedidos deste negócio.
 * Usado pela proposta e pela ordem de serviço.
 */
export default function AssinaturaPainel({
  dealId,
  tipo,
  link,
  conversationId,
  windowOpen,
  mensagem,
  enabled,
}: {
  dealId: string;
  tipo: 'proposta' | 'os' | 'inventario';
  /** Link recém-gerado nesta tela (null = nenhum). */
  link: string | null;
  /** Conversa de WhatsApp do lead, se houver. */
  conversationId: string | null;
  /** Janela de 24h do WhatsApp aberta? */
  windowOpen: boolean;
  /** Texto enviado ao cliente; recebe o link. */
  mensagem: (link: string) => string;
  enabled: boolean;
}) {
  const queryClient = useQueryClient();
  const [enviando, setEnviando] = useState(false);
  const [baixando, setBaixando] = useState<string | null>(null);

  // Pedidos de assinatura deste negócio (o banco só mostra ao dono do negócio e ao Head).
  const pedidos = useQuery({
    queryKey: ['deal-assinaturas', dealId, tipo],
    enabled,
    refetchInterval: 20_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('assinaturas')
        .select('id, status, created_at, expira_em, assinada_em, assinante_nome, evidencia')
        .eq('deal_id', dealId)
        .eq('tipo', tipo)
        .order('created_at', { ascending: false })
        .limit(5);
      if (error) throw error;
      return (data ?? []) as AssinaturaLinha[];
    },
  });

  if (!link && !(pedidos.data?.length ?? 0)) return null;

  const copiar = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast.success('Link copiado');
    } catch {
      toast.error('Não consegui copiar. Selecione o link e copie manualmente.');
    }
  };

  const enviar = async () => {
    if (!link || !conversationId) return;
    if (!window.confirm('Enviar o link para o cliente pelo WhatsApp agora?')) return;
    setEnviando(true);
    try {
      await sendWhatsappMessage(conversationId, mensagem(link));
      toast.success('Link enviado pelo WhatsApp');
      queryClient.invalidateQueries({ queryKey: ['wa-messages'] });
      queryClient.invalidateQueries({ queryKey: ['wa-conversations'] });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  // Baixa o arquivo em vez de abrir outra aba: a aba nova era bloqueada ou ficava sem carregar no navegador.
  const baixar = async (a: AssinaturaLinha) => {
    setBaixando(a.id);
    try {
      const resposta = await fetch((await fetchAssinaturaPdfUrl(a.id)).pdf_url);
      if (!resposta.ok) throw new Error('Não consegui baixar o PDF. Tente de novo.');
      const url = URL.createObjectURL(await resposta.blob());
      const arquivo = document.createElement('a');
      arquivo.href = url;
      arquivo.download = nomeDoArquivo(tipo, a);
      document.body.appendChild(arquivo);
      arquivo.click();
      arquivo.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast.success('PDF baixado. Está na pasta Downloads.');
    } catch (err) {
      // TypeError = a rede falhou antes de o servidor responder.
      toast.error(err instanceof TypeError ? 'Não consegui baixar o PDF. Confira a internet e tente de novo.' : (err as Error).message);
    } finally {
      setBaixando(null);
    }
  };

  return (
    <div className="px-4 py-3 border-t border-border bg-muted/30 shrink-0 space-y-2 text-sm" data-testid="painel-assinatura">
      {link && (
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">Link de assinatura (vale 15 dias; envie ao cliente):</p>
          <div className="flex flex-wrap items-center gap-2">
            <input readOnly value={link} onFocus={e => e.currentTarget.select()} className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1.5 text-xs" />
            <button onClick={copiar} className="flex items-center gap-1.5 rounded-md bg-muted px-3 py-1.5 text-xs text-card-foreground hover:bg-accent">
              <Copy className="w-3.5 h-3.5" /> Copiar
            </button>
            {conversationId && (
              <button
                onClick={enviar}
                disabled={enviando || !windowOpen}
                title={windowOpen ? 'Envia o link ao cliente pela conversa de WhatsApp' : 'Janela de 24h fechada: copie o link e envie por outro canal'}
                className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {enviando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageCircle className="w-3.5 h-3.5" />}
                Enviar link pelo WhatsApp
              </button>
            )}
          </div>
        </div>
      )}
      {(pedidos.data ?? []).map(a => (
        <div key={a.id} className="flex flex-wrap items-center gap-2 text-xs">
          <span className={'rounded-full px-2 py-0.5 font-medium ' + STATUS[a.status].classe}>{STATUS[a.status].texto}</span>
          <span className="text-muted-foreground">
            {a.status === 'assinada' && a.assinada_em
              ? `${new Date(a.assinada_em).toLocaleString('pt-BR')} · ${a.assinante_nome ?? ''}`
              : `gerado em ${new Date(a.created_at).toLocaleString('pt-BR')}`}
          </span>
          {a.evidencia?.avaliacao && (
            <span className="text-muted-foreground" data-testid="avaliacao-cliente">
              Comercial {a.evidencia.avaliacao.comercial}/5 · Operação {a.evidencia.avaliacao.operacao}/5 · Voltaria {a.evidencia.avaliacao.voltaria}/10
            </span>
          )}
          {a.evidencia?.inventario && (
            <span className="text-muted-foreground" data-testid="inventario-cliente">
              {a.evidencia.inventario.itens} {a.evidencia.inventario.itens === 1 ? 'item' : 'itens'} · total para o seguro {reaisTexto(a.evidencia.inventario.total)}
            </span>
          )}
          {a.evidencia?.sugestoes && (
            <span className="basis-full text-muted-foreground" data-testid="sugestoes-cliente">Sugestões: {a.evidencia.sugestoes}</span>
          )}
          {a.status !== 'cancelada' && (
            <button onClick={() => baixar(a)} disabled={baixando === a.id} className="text-primary underline disabled:opacity-50">
              {baixando === a.id ? 'Baixando...' : a.status === 'assinada' ? 'Baixar PDF assinado' : 'Baixar PDF enviado'}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
