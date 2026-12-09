import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, FileText, Loader2 } from 'lucide-react';
import SignaturePad from '@/components/crm/SignaturePad';
import { assinarProposta, verAssinatura, type AssinaturaVista } from '@/lib/whatsapp-api';

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dia = (iso: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);

/** Máscara de CPF enquanto digita. */
const maskCpf = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11);
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
};

// Fora do componente de propósito: se fosse definido dentro, a cada letra digitada o React recriaria a página
// inteira e o quadro de assinatura seria apagado.
const Shell = ({ children }: { children: React.ReactNode }) => (
  <div className="min-h-screen bg-background">
    <header className="border-b border-border bg-card">
      <div className="mx-auto max-w-xl px-4 py-3 text-sm font-semibold text-card-foreground">Amitran · Assinatura da proposta</div>
    </header>
    <main className="mx-auto max-w-xl space-y-4 px-4 py-5">{children}</main>
  </div>
);

/** Página pública: o cliente confere a proposta e assina. Sem login; o link único é o segredo. */
export default function Assinar() {
  const { token = '' } = useParams();
  const [vista, setVista] = useState<AssinaturaVista | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [nome, setNome] = useState('');
  const [cpf, setCpf] = useState('');
  const [aceite, setAceite] = useState(false);
  const [assinatura, setAssinatura] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [pronto, setPronto] = useState<{ protocolo: string; pdf_url: string } | null>(null);

  useEffect(() => {
    let cancelado = false;
    verAssinatura(token)
      .then(v => !cancelado && setVista(v))
      .catch(e => !cancelado && setErro((e as Error).message))
      .finally(() => !cancelado && setLoading(false));
    return () => {
      cancelado = true;
    };
  }, [token]);

  const podeAssinar = nome.trim().split(/\s+/).length >= 2 && cpf.replace(/\D/g, '').length === 11 && aceite && !!assinatura && !enviando;

  const assinar = async () => {
    if (!assinatura) return;
    setEnviando(true);
    setFalha(null);
    try {
      const r = await assinarProposta({ token, nome: nome.trim(), cpf, assinatura });
      setPronto({ protocolo: r.protocolo, pdf_url: r.pdf_url });
    } catch (e) {
      setFalha((e as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  if (loading) {
    return (
      <Shell>
        <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      </Shell>
    );
  }

  if (erro || !vista) {
    return (
      <Shell>
        <div className="rounded-xl border border-border bg-card p-5 text-center">
          <p className="text-sm text-card-foreground">{erro ?? 'Não foi possível abrir este link.'}</p>
        </div>
      </Shell>
    );
  }

  const r = vista.resumo;
  const jaAssinada = vista.status === 'assinada' || !!pronto;
  const pdfUrl = pronto?.pdf_url ?? vista.pdf_url;

  return (
    <Shell>
      <section className="rounded-xl border border-border bg-card p-4">
        <p className="text-xs text-muted-foreground">Proposta para</p>
        <h1 className="text-lg font-bold text-card-foreground">{r.cliente}</h1>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <div><dt className="text-xs text-muted-foreground">Origem</dt><dd className="text-card-foreground">{r.origem || '—'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Destino</dt><dd className="text-card-foreground">{r.destino || '—'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Data prevista</dt><dd className="text-card-foreground">{dia(r.dataMudanca) || '—'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Prazo</dt><dd className="text-card-foreground">{r.prazoExecucao || '—'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Valor da mudança</dt><dd className="text-card-foreground">{brl(r.valorMudanca)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Seguro</dt><dd className="text-card-foreground">{r.valorSeguro || '—'}</dd></div>
        </dl>
        <p className="mt-3 text-sm font-semibold text-card-foreground">Total: {r.total}</p>
        <a
          href={pdfUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-4 flex items-center justify-center gap-2 rounded-lg bg-muted px-4 py-2.5 text-sm font-medium text-card-foreground hover:bg-accent"
        >
          <FileText className="h-4 w-4" />
          {jaAssinada ? 'Abrir o documento assinado (PDF)' : 'Ler a proposta e o contrato completos (PDF)'}
        </a>
      </section>

      {jaAssinada ? (
        <section className="rounded-xl border border-border bg-card p-5 text-center" data-testid="assinada">
          <CheckCircle2 className="mx-auto h-9 w-9 text-green-600" />
          <h2 className="mt-2 text-base font-bold text-card-foreground">Proposta assinada</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {pronto ? <>Protocolo <strong>{pronto.protocolo}</strong>. </> : null}
            Guarde o PDF acima: ele traz a página de assinatura com a comprovação. Seu consultor já foi avisado.
          </p>
        </section>
      ) : (
        <section className="space-y-4 rounded-xl border border-border bg-card p-4">
          <h2 className="text-base font-bold text-card-foreground">Assinar</h2>
          <label className="block text-sm">
            <span className="text-card-foreground">Nome completo</span>
            <input value={nome} onChange={e => setNome(e.target.value)} autoComplete="name" className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
          </label>
          <label className="block text-sm">
            <span className="text-card-foreground">CPF</span>
            <input value={cpf} onChange={e => setCpf(maskCpf(e.target.value))} inputMode="numeric" placeholder="000.000.000-00" className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
          </label>
          <div>
            <p className="mb-1 text-sm text-card-foreground">Assinatura</p>
            <SignaturePad onChange={setAssinatura} disabled={enviando} />
          </div>
          <label className="flex items-start gap-2 text-sm text-card-foreground">
            <input type="checkbox" checked={aceite} onChange={e => setAceite(e.target.checked)} className="mt-1" />
            <span>{vista.aceite_texto}</span>
          </label>
          {falha && <p className="text-sm text-destructive">{falha}</p>}
          <button
            onClick={assinar}
            disabled={!podeAssinar}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            {enviando && <Loader2 className="h-4 w-4 animate-spin" />}
            {enviando ? 'Assinando...' : 'Assinar proposta'}
          </button>
          <p className="text-center text-[11px] text-muted-foreground">
            Registramos data, hora, endereço IP e aparelho como comprovação, conforme a Lei 14.063/2020.
          </p>
        </section>
      )}
    </Shell>
  );
}
