import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Camera, CheckCircle2, FileText, Loader2, X } from 'lucide-react';
import SignaturePad from '@/components/crm/SignaturePad';
import { assinarDocumento, verAssinatura, type AssinaturaVista } from '@/lib/whatsapp-api';
import { fotoParaJpeg } from '@/lib/image';
import { CONFORME_CONTRATO } from '@/lib/os';

const MAX_FOTOS = 5;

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
  // Só na ordem de serviço: recebeu tudo em ordem ou com ressalvas (texto e fotos).
  const [resultado, setResultado] = useState<'ok' | 'ressalvas' | null>(null);
  const [ressalvas, setRessalvas] = useState('');
  const [fotos, setFotos] = useState<string[]>([]);
  const [lendoFoto, setLendoFoto] = useState(false);
  const fotoInput = useRef<HTMLInputElement>(null);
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
  const osOk = !isOs || (resultado === 'ok' || (resultado === 'ressalvas' && ressalvas.trim().length >= 10));
  const podeAssinar = nome.trim().split(/\s+/).length >= 2 && cpf.replace(/\D/g, '').length === 11 && aceite && !!assinatura && osOk && !enviando && !lendoFoto;

  const adicionarFotos = async (files: FileList | null) => {
    if (!files) return;
    setLendoFoto(true);
    setFalha(null);
    try {
      const novas: string[] = [];
      for (const f of Array.from(files).slice(0, MAX_FOTOS - fotos.length)) novas.push(await fotoParaJpeg(f));
      setFotos(prev => [...prev, ...novas].slice(0, MAX_FOTOS));
    } catch (e) {
      setFalha((e as Error).message || 'Não consegui ler a foto.');
    } finally {
      setLendoFoto(false);
      if (fotoInput.current) fotoInput.current.value = '';
    }
  };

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
        ...(isOs ? { resultado: resultado ?? undefined, ressalvas: resultado === 'ressalvas' ? ressalvas.trim() : undefined, fotos: resultado === 'ressalvas' ? fotos : undefined } : {}),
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
        <p className="text-xs text-muted-foreground">{isOs ? 'Ordem de serviço de' : 'Proposta para'}</p>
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
          {jaAssinada ? 'Abrir o documento assinado (PDF)' : isOs ? 'Ver a ordem de serviço completa (PDF)' : 'Ler a proposta e o contrato completos (PDF)'}
        </a>
      </section>

      {jaAssinada ? (
        <section className="rounded-xl border border-border bg-card p-5 text-center" data-testid="assinada">
          <CheckCircle2 className="mx-auto h-9 w-9 text-green-600" />
          <h2 className="mt-2 text-base font-bold text-card-foreground">{isOs ? 'Recebimento confirmado' : 'Proposta assinada'}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {pronto ? <>Protocolo <strong>{pronto.protocolo}</strong>. </> : null}
            Guarde o PDF acima: ele traz a página de assinatura com a comprovação.
          </p>
        </section>
      ) : (
        <section className="space-y-4 rounded-xl border border-border bg-card p-4">
          <h2 className="text-base font-bold text-card-foreground">{isOs ? 'Confirmar o recebimento' : 'Assinar'}</h2>
          {isOs && (
            <div className="space-y-2" data-testid="os-resultado">
              <div className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground space-y-1" data-testid="conforme-contrato">
                <p className="font-semibold text-card-foreground">Conforme contrato:</p>
                {CONFORME_CONTRATO.map(t => <p key={t}>{t}</p>)}
              </div>
              <p className="text-sm text-card-foreground">Como você recebeu a mudança?</p>
              <label className={'flex items-start gap-2 rounded-lg border p-3 text-sm ' + (resultado === 'ok' ? 'border-primary bg-accent/40' : 'border-border')}>
                <input type="radio" name="resultado" checked={resultado === 'ok'} onChange={() => setResultado('ok')} className="mt-1" />
                <span>Recebi tudo em perfeita ordem e quantidade.</span>
              </label>
              <label className={'flex items-start gap-2 rounded-lg border p-3 text-sm ' + (resultado === 'ressalvas' ? 'border-primary bg-accent/40' : 'border-border')}>
                <input type="radio" name="resultado" checked={resultado === 'ressalvas'} onChange={() => setResultado('ressalvas')} className="mt-1" />
                <span>Recebi com ressalvas (algo faltou ou chegou danificado).</span>
              </label>
              {resultado === 'ressalvas' && (
                <div className="space-y-2">
                  <textarea
                    value={ressalvas}
                    onChange={e => setRessalvas(e.target.value)}
                    rows={4}
                    maxLength={2000}
                    placeholder="Descreva o que faltou ou chegou danificado (ex.: espelho da sala quebrado, 1 caixa não chegou)."
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  />
                  <div className="flex flex-wrap gap-2">
                    {fotos.map((f, i) => (
                      <div key={i} className="relative">
                        <img src={f} alt={`Foto ${i + 1}`} className="h-16 w-16 rounded-md border border-border object-cover" />
                        <button type="button" aria-label={`Remover foto ${i + 1}`} onClick={() => setFotos(prev => prev.filter((_, j) => j !== i))} className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-card text-muted-foreground shadow border border-border">
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    {fotos.length < MAX_FOTOS && (
                      <button type="button" onClick={() => fotoInput.current?.click()} disabled={lendoFoto} className="flex h-16 w-16 flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed border-border text-[10px] text-muted-foreground">
                        {lendoFoto ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                        Foto
                      </button>
                    )}
                  </div>
                  <input ref={fotoInput} type="file" accept="image/*" multiple className="hidden" onChange={e => adicionarFotos(e.target.files)} />
                  <p className="text-[11px] text-muted-foreground">Até {MAX_FOTOS} fotos. Elas vão anexadas ao documento.</p>
                </div>
              )}
            </div>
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
            <span>{isOs ? (resultado === 'ressalvas' ? vista.declaracao_ressalvas : vista.aceite_texto) : vista.aceite_texto}</span>
          </label>
          {falha && <p className="text-sm text-destructive">{falha}</p>}
          <button
            onClick={assinar}
            disabled={!podeAssinar}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            {enviando && <Loader2 className="h-4 w-4 animate-spin" />}
            {enviando ? 'Assinando...' : isOs ? 'Confirmar e assinar' : 'Assinar proposta'}
          </button>
          <p className="text-center text-[11px] text-muted-foreground">
            Registramos data, hora, endereço IP e aparelho como comprovação, conforme a Lei 14.063/2020.
          </p>
        </section>
      )}
    </Shell>
  );
}
