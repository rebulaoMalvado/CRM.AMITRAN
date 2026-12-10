import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, FileText, Loader2, Star } from 'lucide-react';
import SignaturePad from '@/components/crm/SignaturePad';
import { assinarDocumento, verAssinatura, type AssinaturaVista } from '@/lib/whatsapp-api';
import { CONFORME_CONTRATO } from '@/lib/os';
import { TERMOS_INVENTARIO, paraEnvio, totalComodos } from '@/lib/inventario';
import InventarioPreenchimento, { comodosIniciais, type ComodoEdit } from '@/components/assinatura/InventarioPreenchimento';

/** Estrelas de 1 a 5 (botões grandes, fáceis de tocar no celular). */
const Estrelas = ({ label, valor, onChange }: { label: string; valor: number; onChange: (n: number) => void }) => (
  <div>
    <p className="text-sm text-card-foreground">{label}</p>
    <div className="mt-1 flex gap-1" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map(n => (
        <button key={n} type="button" role="radio" aria-checked={valor === n} aria-label={`${n} de 5 estrelas`} onClick={() => onChange(n)} className="p-1">
          <Star className={'h-8 w-8 ' + (n <= valor ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40')} />
        </button>
      ))}
    </div>
  </div>
);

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
      <div className="mx-auto max-w-xl px-4 py-3 text-sm font-semibold text-card-foreground">Amitran · Assinatura</div>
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
  // Só na ordem de serviço: avaliação do atendimento (estrelas do comercial e da operação; voltaria de 1 a 10).
  const [comercial, setComercial] = useState(0);
  const [operacao, setOperacao] = useState(0);
  const [voltaria, setVoltaria] = useState(0);
  const [sugestoes, setSugestoes] = useState('');
  // Só na relação de bens: os cômodos e os itens que o cliente preenche.
  const [comodos, setComodos] = useState<ComodoEdit[]>(comodosIniciais);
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

  const isOs = vista?.tipo === 'os';
  const isInv = vista?.tipo === 'inventario';
  const osOk = !isOs || (comercial > 0 && operacao > 0 && voltaria > 0);
  const bens = useMemo(() => paraEnvio(comodos), [comodos]);
  const totalBens = useMemo(() => totalComodos(bens), [bens]);
  const invOk = !isInv || bens.length > 0;
  const podeAssinar = nome.trim().split(/\s+/).length >= 2 && cpf.replace(/\D/g, '').length === 11 && aceite && !!assinatura && osOk && invOk && !enviando;

  const assinar = async () => {
    if (!assinatura) return;
    setEnviando(true);
    setFalha(null);
    try {
      const r = await assinarDocumento({
        token,
        nome: nome.trim(),
        cpf,
        assinatura,
        ...(isOs ? { avaliacao: { comercial, operacao, voltaria }, sugestoes: sugestoes.trim() || undefined } : {}),
        ...(isInv ? { inventario: { comodos: bens } } : {}),
      });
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
        <p className="text-xs text-muted-foreground">{isOs ? 'Ordem de serviço de' : isInv ? 'Relação de bens de' : 'Proposta para'}</p>
        <h1 className="text-lg font-bold text-card-foreground">{r.cliente}</h1>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          {r.linhas.map(l => (
            <div key={l.label}><dt className="text-xs text-muted-foreground">{l.label}</dt><dd className="text-card-foreground">{l.valor}</dd></div>
          ))}
        </dl>
        {r.total && <p className="mt-3 text-sm font-semibold text-card-foreground">Total: {r.total}</p>}
        <a
          href={pdfUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-4 flex items-center justify-center gap-2 rounded-lg bg-muted px-4 py-2.5 text-sm font-medium text-card-foreground hover:bg-accent"
        >
          <FileText className="h-4 w-4" />
          {jaAssinada ? 'Abrir o documento assinado (PDF)' : isOs ? 'Ver a ordem de serviço completa (PDF)' : isInv ? 'Ler as condições de transporte (PDF)' : 'Ler a proposta e o contrato completos (PDF)'}
        </a>
      </section>

      {jaAssinada ? (
        <section className="rounded-xl border border-border bg-card p-5 text-center" data-testid="assinada">
          <CheckCircle2 className="mx-auto h-9 w-9 text-green-600" />
          <h2 className="mt-2 text-base font-bold text-card-foreground">{isOs ? 'Recebimento confirmado' : isInv ? 'Relação de bens assinada' : 'Proposta assinada'}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {pronto ? <>Protocolo <strong>{pronto.protocolo}</strong>. </> : null}
            Guarde o PDF acima: ele traz a página de assinatura com a comprovação.
          </p>
        </section>
      ) : (
        <section className="space-y-4 rounded-xl border border-border bg-card p-4">
          <h2 className="text-base font-bold text-card-foreground">{isOs ? 'Confirmar o recebimento' : isInv ? 'Relacione os seus bens e assine' : 'Assinar'}</h2>
          {isInv && (
            <>
              <InventarioPreenchimento comodos={comodos} onChange={setComodos} disabled={enviando} total={totalBens} />
              <details className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground" data-testid="termos-inventario">
                <summary className="cursor-pointer text-sm font-medium text-card-foreground">Ler as condições de transporte (verso)</summary>
                <div className="mt-2 space-y-2">
                  {TERMOS_INVENTARIO.map(t => (
                    <div key={t.titulo}>
                      <p className="font-semibold text-card-foreground">{t.titulo}</p>
                      {t.itens.map(i => <p key={i} className="whitespace-pre-line">{i}</p>)}
                    </div>
                  ))}
                </div>
              </details>
            </>
          )}
          {isOs && (
            <>
              <div className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground space-y-1" data-testid="conforme-contrato">
                <p className="font-semibold text-card-foreground">Conforme contrato:</p>
                {CONFORME_CONTRATO.map(t => <p key={t}>{t}</p>)}
              </div>
              <div className="space-y-4" data-testid="avaliacao">
                <p className="text-sm font-semibold text-card-foreground">Como foi o nosso atendimento?</p>
                <Estrelas label="Atendimento do comercial" valor={comercial} onChange={setComercial} />
                <Estrelas label="Atendimento da operação (equipe da mudança)" valor={operacao} onChange={setOperacao} />
                <div>
                  <p className="text-sm text-card-foreground">De 1 a 10, você voltaria a fazer a mudança com a Amitran?</p>
                  <div className="mt-2 grid grid-cols-5 gap-2" role="radiogroup" aria-label="Voltaria a fazer a mudança, de 1 a 10">
                    {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={voltaria === n}
                        onClick={() => setVoltaria(n)}
                        className={'rounded-lg border py-2 text-sm font-medium ' + (voltaria === n ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-card-foreground')}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="block text-sm">
                  <span className="text-card-foreground">Sugestões (opcional)</span>
                  <textarea
                    value={sugestoes}
                    onChange={e => setSugestoes(e.target.value)}
                    rows={3}
                    maxLength={1000}
                    placeholder="Conte o que podemos melhorar ou o que você mais gostou."
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  />
                </label>
              </div>
            </>
          )}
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
            {enviando ? 'Assinando...' : isOs ? 'Confirmar e assinar' : isInv ? 'Assinar relação de bens' : 'Assinar proposta'}
          </button>
          <p className="text-center text-[11px] text-muted-foreground">
            Registramos data, hora, endereço IP e aparelho como comprovação, conforme a Lei 14.063/2020.
          </p>
        </section>
      )}
    </Shell>
  );
}
