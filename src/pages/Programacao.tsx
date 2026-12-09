import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, Loader2, LogOut, Truck, Users, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { fetchProgramacao } from '@/lib/whatsapp-api';
import {
  DIAS_SEMANA,
  MESES,
  TIPOS,
  detectarConflitos,
  fmtDay,
  matchFiltro,
  nomesEquipe,
  norm,
  semProgramacao,
  toYMD,
  type ProgCaminhao,
  type ProgEvento,
  type ProgPessoa,
  type ProgramacaoData,
} from '@/lib/programacao';
import ProgramacaoMes from '@/components/crm/ProgramacaoMes';

type Aba = 'calendario' | 'caminhoes' | 'equipe';

interface Opcao {
  v: string;
  label: string;
  n: number;
  grupo: string;
  dica?: string;
}

const GRUPOS_EQUIPE = ['motorista', 'ajudante'] as const;

/** Programação da logística (caminhões e equipe, dia a dia). Só leitura: quem programa é o time de logística, no app de Processos. */
export default function Programacao() {
  const { profile, isHead, signOut } = useAuth();
  const [data, setData] = useState<ProgramacaoData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [aba, setAba] = useState<Aba>('calendario');
  const [mes, setMes] = useState(() => toYMD(new Date()).slice(0, 8) + '01');
  const [diaSel, setDiaSel] = useState<string | null>(null);
  const [filtroCam, setFiltroCam] = useState('todos');
  const [filtroEq, setFiltroEq] = useState('todos');
  const [verTodas, setVerTodas] = useState(false);
  const [verConflitos, setVerConflitos] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { eventos, caminhoes, pessoas, fechadas } = await fetchProgramacao();
      setData({ eventos, caminhoes, pessoas, fechadas });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar a programação.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const eventos = useMemo(() => data?.eventos ?? [], [data]);
  const caminhoes = useMemo(() => (data?.caminhoes ?? []).filter(c => c.ativo), [data]);
  const pessoas = useMemo(() => (data?.pessoas ?? []).filter(p => p.ativo && p.grupo !== 'outro'), [data]);

  const labelCaminhao = useCallback((id: string) => data?.caminhoes.find(c => c.id === id)?.nome ?? 'Caminhão', [data]);
  const labelPessoa = useCallback((id: string) => data?.pessoas.find(p => p.id === id)?.nome ?? 'Alguém', [data]);

  const conflitos = useMemo(() => detectarConflitos(eventos, labelCaminhao, labelPessoa), [eventos, labelCaminhao, labelPessoa]);

  const hoje = toYMD(new Date());
  const mesFim = toYMD(new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0));
  const pendentes = useMemo(() => semProgramacao(data?.fechadas ?? [], eventos, hoje), [data, eventos, hoje]);

  const noMes = useMemo(() => eventos.filter(e => e.data >= mes && e.data <= mesFim && e.status !== 'cancelado'), [eventos, mes, mesFim]);
  const contar = (f: string) => noMes.filter(e => matchFiltro(e, f)).length;

  // Chapas freelancer que aparecem no mês exibido (chave normalizada -> nome digitado).
  const chapasMes = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of noMes) for (const n of e.freelancers) if (!m.has(norm(n))) m.set(norm(n), n);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [noMes]);

  const opcoesCaminhao: Opcao[] = [
    { v: 'todos', label: 'Todos', n: noMes.length, grupo: 'a' },
    ...caminhoes.map((c: ProgCaminhao) => ({ v: 'c:' + c.id, label: c.nome, n: contar('c:' + c.id), grupo: 'b', dica: c.modelo ?? undefined })),
    { v: 'terc', label: 'Terceiros', n: contar('terc'), grupo: 'c' },
    ...(contar('sem') > 0 ? [{ v: 'sem', label: 'Sem caminhão', n: contar('sem'), grupo: 'c' }] : []),
  ];
  const opcoesEquipe: Opcao[] = [
    { v: 'todos', label: 'Todos', n: noMes.length, grupo: 'a' },
    ...GRUPOS_EQUIPE.flatMap(g =>
      pessoas.filter((p: ProgPessoa) => p.grupo === g).map(p => ({ v: 'p:' + p.id, label: p.nome, n: contar('p:' + p.id), grupo: g, dica: g })),
    ),
    ...chapasMes.map(([k, nome]) => ({ v: 'f:' + k, label: nome, n: contar('f:' + k), grupo: 'chapa', dica: 'chapa freelancer' })),
    ...(contar('semeq') > 0 ? [{ v: 'semeq', label: 'Sem equipe', n: contar('semeq'), grupo: 'z' }] : []),
  ];

  // Se o chapa escolhido não existe no mês que se abriu, volta para "Todos".
  useEffect(() => {
    if (filtroEq.startsWith('f:') && !chapasMes.some(([k]) => 'f:' + k === filtroEq)) setFiltroEq('todos');
  }, [chapasMes, filtroEq]);

  const filtro = aba === 'caminhoes' ? filtroCam : aba === 'equipe' ? filtroEq : 'todos';
  const eventosFiltrados = useMemo(() => eventos.filter(e => matchFiltro(e, filtro)), [eventos, filtro]);
  const opcoes = aba === 'caminhoes' ? opcoesCaminhao : aba === 'equipe' ? opcoesEquipe : null;

  const naJanela = useMemo(() => eventosFiltrados.filter(e => e.data >= mes && e.data <= mesFim && e.status !== 'cancelado'), [eventosFiltrados, mes, mesFim]);
  const conflitosJanela = useMemo(() => naJanela.filter(e => conflitos.has(e.id)).sort((a, b) => a.data.localeCompare(b.data)), [naJanela, conflitos]);
  const emUsoHoje = useMemo(
    () => new Set(eventos.filter(e => e.data === hoje && e.status !== 'cancelado' && e.caminhaoId).map(e => e.caminhaoId)).size,
    [eventos, hoje],
  );

  const mudarMes = (delta: number) => setMes(toYMD(new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1 + delta, 1)));

  const tabBtn = (on: boolean) => `px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-card-foreground'}`;

  return (
    <div className="flex h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 flex-none border-b border-border bg-card/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link to="/" className="rounded-md p-1.5 transition-colors hover:bg-muted" title="Voltar ao funil">
              <ArrowLeft className="h-4 w-4 text-muted-foreground" />
            </Link>
            <div>
              <h1 className="text-base font-bold tracking-tight text-card-foreground">Programação</h1>
              <p className="text-[11px] text-muted-foreground">
                {profile?.name} · {isHead ? 'Head de Vendas' : 'Vendedor'} · só visualização
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex gap-1.5">
              <button onClick={() => setAba('calendario')} className={tabBtn(aba === 'calendario')}>Calendário</button>
              <button onClick={() => setAba('caminhoes')} className={tabBtn(aba === 'caminhoes')}>Caminhões</button>
              <button onClick={() => setAba('equipe')} className={tabBtn(aba === 'equipe')}>Equipe</button>
            </div>
            <button
              onClick={signOut}
              className="flex items-center gap-1.5 rounded-md bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-card-foreground"
            >
              <LogOut className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col px-4 pb-4 pt-4 sm:px-6">
        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : error ? (
          <div className="py-8 text-center">
            <p className="text-sm text-destructive">{error}</p>
            <button onClick={load} className="mt-3 rounded-md bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-card-foreground">Tentar de novo</button>
          </div>
        ) : (
          <>
            {pendentes.length > 0 && (
              <section className="mb-3 flex-none rounded-lg border border-[#F6E0A6] bg-[#FEF6E3] px-3 py-2" data-testid="sem-programacao">
                <div className="flex items-start gap-2.5">
                  <div className="flex flex-none items-center gap-1.5 whitespace-nowrap pt-1 text-[12.5px] font-semibold text-[#92610a]">
                    <AlertTriangle className="h-4 w-4" />
                    {pendentes.length} sem programação
                  </div>
                  <div className={'flex min-w-0 flex-1 gap-1.5 ' + (verTodas ? 'max-h-[120px] flex-wrap overflow-y-auto' : 'overflow-x-auto')}>
                    {(verTodas ? pendentes : pendentes.slice(0, 12)).map(d => (
                      <div
                        key={d.id}
                        title={`${d.origem || '—'} → ${d.destino || '—'}`}
                        className="flex flex-none items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1 text-[12px] shadow-sm"
                      >
                        <span className="max-w-[160px] truncate font-semibold text-card-foreground">{d.nome}</span>
                        <span className="text-muted-foreground">{fmtDay(d.dataMudanca)}</span>
                        {d.terceiro && <span title="Terceiro" className="rounded bg-[#FEF6E3] px-1 text-[10px] font-semibold text-[#92610a]">terc.</span>}
                      </div>
                    ))}
                  </div>
                  {pendentes.length > 3 && (
                    <button onClick={() => setVerTodas(v => !v)} className="flex-none whitespace-nowrap pt-1 text-[12px] font-medium text-[#92610a] underline">
                      {verTodas ? 'recolher' : 'ver todas'}
                    </button>
                  )}
                </div>
              </section>
            )}

            <div className="mb-2.5 flex flex-none flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <button onClick={() => mudarMes(-1)} aria-label="Mês anterior" className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-accent">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button onClick={() => mudarMes(1)} aria-label="Próximo mês" className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-accent">
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button onClick={() => setMes(hoje.slice(0, 8) + '01')} className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground hover:bg-accent">
                  Hoje
                </button>
              </div>
              <div className="min-w-[150px] text-[16px] font-bold tracking-tight text-card-foreground">
                {MESES[Number(mes.slice(5, 7)) - 1]} de {mes.slice(0, 4)}
              </div>
              <div className="ml-1 flex flex-wrap items-center gap-1.5 text-[11.5px] font-medium">
                <span className="rounded-full border border-border bg-card px-2.5 py-1 text-muted-foreground">{naJanela.length} atividades no mês</span>
                <span className="rounded-full border border-border bg-card px-2.5 py-1 text-muted-foreground">{emUsoHoje}/{caminhoes.length} caminhões na rua hoje</span>
                {conflitosJanela.length > 0 && (
                  <button onClick={() => setVerConflitos(v => !v)} className="flex items-center gap-1 rounded-full border border-[#F6D3D0] bg-[#FCEBEA] px-2.5 py-1 text-[#b91c1c] hover:brightness-95">
                    <AlertTriangle className="h-3 w-3" />
                    {conflitosJanela.length} {conflitosJanela.length === 1 ? 'conflito' : 'conflitos'}
                    <span className="opacity-70">{verConflitos ? '▲' : '▼'}</span>
                  </button>
                )}
              </div>
            </div>

            {opcoes && (
              <div className="mb-2.5 flex flex-none flex-wrap items-center gap-1.5">
                {opcoes.map((o, i) => {
                  const on = o.v === filtro;
                  return (
                    <span key={o.v} className="flex items-center gap-1.5">
                      {i > 0 && o.grupo !== opcoes[i - 1].grupo && <span className="mx-1 h-5 w-px bg-border" />}
                      <button
                        onClick={() => (aba === 'caminhoes' ? setFiltroCam(o.v) : setFiltroEq(o.v))}
                        title={o.dica}
                        className={
                          'flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12.5px] font-medium ' +
                          (on
                            ? 'border-primary bg-primary text-primary-foreground'
                            : o.grupo === 'chapa'
                              ? 'border-dashed border-[#F6E0A6] bg-[#FEF6E3] text-[#92610a] hover:brightness-95'
                              : 'border-border bg-card text-muted-foreground hover:bg-accent')
                        }
                      >
                        {o.label}
                        <span className={'rounded-full px-1.5 text-[10.5px] font-semibold ' + (on ? 'bg-white/25' : 'bg-muted')}>{o.n}</span>
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {conflitosJanela.length > 0 && verConflitos && (
              <div className="mb-2.5 max-h-[96px] flex-none overflow-y-auto rounded-lg border border-[#F6D3D0] bg-[#FCEBEA] px-3 py-2 text-[12px] text-[#b91c1c]">
                {conflitosJanela.map(e => (
                  <button key={e.id} onClick={() => setDiaSel(e.data)} className="block w-full text-left hover:underline">
                    {fmtDay(e.data)} · {TIPOS[e.tipo].label}{e.cliente ? ` · ${e.cliente}` : ''} — {conflitos.get(e.id)?.[0]}
                  </button>
                ))}
              </div>
            )}

            <ProgramacaoMes
              mes={mes}
              eventos={eventosFiltrados}
              conflitos={conflitos}
              selecionado={diaSel}
              ocultarVeiculo={filtro.startsWith('c:') || filtro === 'terc'}
              labelCaminhao={labelCaminhao}
              onDia={setDiaSel}
            />

            <div className="mt-2 flex flex-none flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              {Object.values(TIPOS).map(t => (
                <span key={t.key} className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm border" style={{ background: t.bg, borderColor: t.fg }} />
                  {t.label}
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5 text-[#b91c1c]"><AlertTriangle className="h-3 w-3" /> conflito</span>
              <span className="ml-auto">Só visualização: para programar ou mudar algo, fale com a logística.</span>
            </div>
          </>
        )}
      </main>

      {diaSel && data && (
        <DiaDetalhe
          data={diaSel}
          eventos={eventos}
          caminhoes={caminhoes}
          pessoas={pessoas}
          conflitos={conflitos}
          labelCaminhao={labelCaminhao}
          labelPessoa={labelPessoa}
          onClose={() => setDiaSel(null)}
        />
      )}
    </div>
  );
}

/** Detalhe de um dia: o que cada caminhão faz e quem está livre. Sem botões para programar. */
function DiaDetalhe({
  data,
  eventos,
  caminhoes,
  pessoas,
  conflitos,
  labelCaminhao,
  labelPessoa,
  onClose,
}: {
  data: string;
  eventos: ProgEvento[];
  caminhoes: ProgCaminhao[];
  pessoas: ProgPessoa[];
  conflitos: Map<string, string[]>;
  labelCaminhao: (id: string) => string;
  labelPessoa: (id: string) => string;
  onClose: () => void;
}) {
  const doDia = useMemo(() => eventos.filter(e => e.data === data), [eventos, data]);

  const grupos = useMemo(() => {
    const m = new Map<string, { titulo: string; lista: ProgEvento[] }>();
    const push = (k: string, titulo: string, e: ProgEvento) => {
      const g = m.get(k) ?? { titulo, lista: [] };
      g.lista.push(e);
      m.set(k, g);
    };
    for (const e of doDia) {
      if (e.terceiro) push('~t', 'Terceiros', e);
      else if (e.caminhaoId) push('c' + e.caminhaoId, labelCaminhao(e.caminhaoId), e);
      else push('~s', 'Sem caminhão', e);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, g]) => g);
  }, [doDia, labelCaminhao]);

  const ativos = doDia.filter(e => e.status !== 'cancelado');
  const caminhoesLivres = caminhoes.filter(c => !ativos.some(e => e.caminhaoId === c.id));
  const pessoasLivres = pessoas.filter(p => !ativos.some(e => e.equipe.includes(p.id)));

  const dt = new Date(data + 'T00:00:00');
  const titulo = `${DIAS_SEMANA[dt.getDay()]}, ${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;

  return (
    <>
      <div onClick={onClose} className="fixed inset-0 z-[70] bg-black/30" />
      <aside role="dialog" aria-label={`Programação de ${titulo}`} className="fixed right-0 top-0 z-[75] flex h-screen w-[min(460px,96vw)] flex-col border-l border-border bg-card shadow-lg">
        <div className="flex items-center gap-2.5 border-b border-border px-5 py-4">
          <div>
            <div className="text-[17px] font-bold tracking-tight text-card-foreground first-letter:uppercase">{titulo}</div>
            <div className="text-[12px] text-muted-foreground">{ativos.length} {ativos.length === 1 ? 'atividade' : 'atividades'}</div>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="ml-auto grid h-8 w-8 place-items-center rounded-md border border-border bg-card text-muted-foreground hover:bg-accent">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {grupos.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-6 text-center text-[13px] text-muted-foreground">Nada programado neste dia.</div>
          ) : (
            <div className="flex flex-col gap-4">
              {grupos.map(g => (
                <section key={g.titulo}>
                  <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <Truck className="h-3.5 w-3.5" />
                    {g.titulo}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {g.lista.map(e => {
                      const t = TIPOS[e.tipo];
                      const c = conflitos.get(e.id);
                      const equipe = nomesEquipe(e, labelPessoa);
                      return (
                        <div
                          key={e.id}
                          style={{ background: t.bg, color: t.fg, borderColor: c ? '#EF4444' : t.border }}
                          className={'w-full rounded-[10px] border px-3 py-2 text-left ' + (e.status === 'cancelado' ? 'opacity-50 ' : '')}
                        >
                          <div className="flex items-center gap-1.5 text-[12.5px] font-bold">
                            {c && <AlertTriangle className="h-3.5 w-3.5 text-[#b91c1c]" />}
                            <span className={e.status === 'cancelado' ? 'line-through' : ''}>{t.label}</span>
                            {e.status === 'feito' && <span className="text-[11px] font-semibold">· feito</span>}
                            {e.cliente && <span className="font-semibold text-card-foreground">· {e.cliente}</span>}
                          </div>
                          {e.local && <div className="mt-0.5 text-[12px] text-card-foreground">{e.local}</div>}
                          {equipe.length > 0 && (
                            <div className="mt-0.5 flex items-center gap-1 text-[11.5px] opacity-80">
                              <Users className="h-3 w-3 flex-none" />
                              <span>{equipe.join(', ')}</span>
                            </div>
                          )}
                          {c?.map(m => (
                            <div key={m} className="mt-1 text-[11.5px] font-medium text-[#b91c1c]">⚠ {m}</div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}

          <div className="mt-5 rounded-xl border border-border bg-muted/40 p-3 text-[12px] text-muted-foreground">
            <div><b className="font-semibold text-card-foreground">Caminhões livres:</b> {caminhoesLivres.length ? caminhoesLivres.map(c => c.nome).join(', ') : 'nenhum'}</div>
            <div className="mt-1"><b className="font-semibold text-card-foreground">Equipe sem escala:</b> {pessoasLivres.length ? pessoasLivres.map(p => p.nome).join(', ') : 'ninguém'}</div>
          </div>
        </div>
      </aside>
    </>
  );
}
