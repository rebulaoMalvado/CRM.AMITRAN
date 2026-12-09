import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { TIPOS, addDays, curto, toYMD, type ProgEvento } from '@/lib/programacao';

const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const ALTURA_CHIP = 22; // chip (20px) + respiro
const ALTURA_TOPO = 28; // número do dia

/**
 * Calendário do mês, só para olhar: cada dia mostra o que está programado (tipo · cliente · caminhão).
 * Clicar no dia abre o detalhe dele. Não há como criar, mover nem apagar nada aqui.
 */
export default function ProgramacaoMes({
  mes,
  eventos,
  conflitos,
  selecionado,
  ocultarVeiculo = false,
  labelCaminhao,
  onDia,
}: {
  /** AAAA-MM-01 */
  mes: string;
  eventos: ProgEvento[];
  conflitos: Map<string, string[]>;
  selecionado: string | null;
  /** Já filtrado por um caminhão: a etiqueta dele seria repetição. */
  ocultarVeiculo?: boolean;
  labelCaminhao: (id: string) => string;
  onDia: (ymd: string) => void;
}) {
  const hoje = toYMD(new Date());
  const corpo = useRef<HTMLDivElement>(null);
  const [alturaCorpo, setAlturaCorpo] = useState(0);

  // Dias exibidos: do domingo anterior ao 1º até o sábado seguinte ao último dia.
  const { celulas, semanas, mesNum } = useMemo(() => {
    const [y, m] = mes.split('-').map(Number);
    const primeiro = new Date(y, m - 1, 1);
    const ultimoDia = new Date(y, m, 0).getDate();
    const semanas = Math.ceil((primeiro.getDay() + ultimoDia) / 7);
    const inicio = addDays(mes, -primeiro.getDay());
    return { celulas: Array.from({ length: semanas * 7 }, (_, i) => addDays(inicio, i)), semanas, mesNum: m };
  }, [mes]);

  useEffect(() => {
    const el = corpo.current;
    if (!el) return;
    const medir = () => setAlturaCorpo(el.clientHeight);
    medir();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Quantas atividades cabem por dia, conforme a altura disponível.
  const maxChips = Math.max(1, Math.floor((alturaCorpo / semanas - ALTURA_TOPO) / ALTURA_CHIP));

  const porDia = useMemo(() => {
    const m = new Map<string, ProgEvento[]>();
    for (const e of eventos) m.set(e.data, [...(m.get(e.data) ?? []), e]);
    return m;
  }, [eventos]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="grid flex-none grid-cols-7 border-b border-border">
        {DOW.map(d => (
          <div key={d} className="py-2 text-center text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
            {d}
          </div>
        ))}
      </div>
      <div ref={corpo} className="grid min-h-0 flex-1 grid-cols-7" style={{ gridTemplateRows: `repeat(${semanas}, minmax(0, 1fr))` }}>
        {celulas.map((ymd, i) => {
          const lista = porDia.get(ymd) ?? [];
          const noMes = Number(ymd.slice(5, 7)) === mesNum;
          const fimDeSemana = i % 7 === 0 || i % 7 === 6;
          const sel = ymd === selecionado;
          const excedente = lista.length > maxChips;
          const visiveis = excedente ? lista.slice(0, Math.max(0, maxChips - 1)) : lista;
          const resto = lista.length - visiveis.length;
          return (
            <div
              key={ymd}
              data-day={ymd}
              onClick={() => onDia(ymd)}
              className={
                'flex min-h-0 cursor-pointer flex-col overflow-hidden border-b border-r border-border p-1 transition-colors hover:bg-accent/40 ' +
                (fimDeSemana ? 'bg-muted/40 ' : '') +
                (sel ? 'bg-accent ring-2 ring-inset ring-primary ' : '') +
                (i % 7 === 6 ? 'border-r-0 ' : '') +
                (i >= celulas.length - 7 ? 'border-b-0 ' : '')
              }
            >
              <div className="mb-0.5 flex flex-none items-center px-0.5">
                <span
                  className={
                    'grid h-[22px] min-w-[22px] place-items-center rounded-full px-1 text-[12px] font-semibold ' +
                    (ymd === hoje ? 'bg-primary text-primary-foreground' : noMes ? 'text-card-foreground' : 'text-muted-foreground opacity-60')
                  }
                >
                  {Number(ymd.slice(8, 10))}
                </span>
              </div>
              <div className={'flex min-h-0 flex-col gap-0.5 ' + (noMes ? '' : 'opacity-50')}>
                {visiveis.map(e => {
                  const t = TIPOS[e.tipo];
                  const c = conflitos.get(e.id);
                  const cancelado = e.status === 'cancelado';
                  const veic = ocultarVeiculo ? '' : e.terceiro ? 'terc.' : e.caminhaoId ? curto(labelCaminhao(e.caminhaoId)) : '';
                  return (
                    <div
                      key={e.id}
                      title={[`${t.label}${e.cliente ? ' · ' + e.cliente : ''}`, e.local, ...(c ?? []).map(m => '⚠ ' + m)].filter(Boolean).join('\n')}
                      style={{ background: t.bg, color: t.fg, borderColor: c ? '#EF4444' : t.border }}
                      className={
                        'flex h-[20px] w-full flex-none items-center gap-1 rounded border px-1 text-left text-[11px] leading-none ' +
                        (c ? 'ring-1 ring-[#EF4444] ' : '') +
                        (cancelado ? 'opacity-50 line-through ' : '')
                      }
                    >
                      {c && <AlertTriangle className="h-3 w-3 flex-none text-[#b91c1c]" />}
                      {e.status === 'feito' && <Check className="h-3 w-3 flex-none" strokeWidth={3} />}
                      <span className="min-w-0 flex-1 truncate">
                        <b className="font-semibold">{t.label}</b>
                        {e.cliente ? <span className="text-card-foreground"> {e.cliente}</span> : null}
                      </span>
                      {veic && <span className="flex-none rounded bg-white/70 px-1 py-px text-[10px] font-semibold">{veic}</span>}
                    </div>
                  );
                })}
                {resto > 0 && <span className="px-1 text-[10.5px] font-semibold text-primary">+{resto} mais</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
