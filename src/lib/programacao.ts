/**
 * Programação (calendário da logística): onde cada caminhão e cada pessoa está, dia a dia. Só leitura no CRM.
 * As regras (cores, conflitos, "sem programação") vêm do app de Processos, que é quem edita; aqui só se mostra.
 */
export type ProgTipo = 'embalagem' | 'coleta' | 'viagem' | 'entrega' | 'retorno' | 'manutencao' | 'outro';
export type ProgStatus = 'previsto' | 'feito' | 'cancelado';
export type ProgGrupo = 'motorista' | 'ajudante' | 'outro';

export interface ProgEvento {
  id: string;
  /** AAAA-MM-DD */
  data: string;
  tipo: ProgTipo;
  status: ProgStatus;
  dealId: string | null;
  cliente: string | null;
  caminhaoId: string | null;
  terceiro: boolean;
  local: string | null;
  /** ids de pessoas da equipe. */
  equipe: string[];
  /** Chapas freelancer: só o nome digitado. */
  freelancers: string[];
}

export interface ProgCaminhao { id: string; nome: string; modelo: string | null; ativo: boolean }
export interface ProgPessoa { id: string; nome: string; grupo: ProgGrupo; ativo: boolean }
export interface ProgMudanca { id: string; nome: string; origem: string; destino: string; dataMudanca: string; terceiro: boolean }

export interface ProgramacaoData {
  eventos: ProgEvento[];
  caminhoes: ProgCaminhao[];
  pessoas: ProgPessoa[];
  fechadas: ProgMudanca[];
}

export interface TipoDef { key: ProgTipo; label: string; bg: string; fg: string; border: string }

export const TIPOS: Record<ProgTipo, TipoDef> = {
  embalagem: { key: 'embalagem', label: 'Embalagem', bg: '#FEF6E3', fg: '#92610a', border: '#F6E0A6' },
  coleta: { key: 'coleta', label: 'Coleta', bg: '#EEF0FE', fg: '#4F46E5', border: '#D5D8FB' },
  viagem: { key: 'viagem', label: 'Viagem', bg: '#EFF4FF', fg: '#2563EB', border: '#CFE0F5' },
  entrega: { key: 'entrega', label: 'Entrega', bg: '#EAF6EC', fg: '#15803d', border: '#BFE3C6' },
  retorno: { key: 'retorno', label: 'Retorno', bg: '#E6F7F8', fg: '#0E7490', border: '#B5E3E8' },
  manutencao: { key: 'manutencao', label: 'Manutenção', bg: '#FCEBEA', fg: '#b91c1c', border: '#F6D3D0' },
  outro: { key: 'outro', label: 'Outro', bg: '#F3F5F8', fg: '#64748B', border: '#E1E5EB' },
};

export const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
export const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

// ---------------------------------------------------------------------------
// Datas (AAAA-MM-DD, no horário local: o calendário mostra o dia do relógio de quem olha)
// ---------------------------------------------------------------------------
export function toYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return toYMD(new Date(y, m - 1, d + n));
}

export const fmtDay = (ymd: string | null | undefined) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : 'sem data');

/** Placa -> as 3 letras ("KAH3812" -> "KAH"); apelido curto fica como está. */
export function curto(label: string): string {
  if (/^[A-Za-z]{3}\d[A-Za-z0-9]\d{2}$/.test(label)) return label.slice(0, 3).toUpperCase();
  return label.length > 7 ? label.slice(0, 7) : label;
}

// ---------------------------------------------------------------------------
// Agrupamento por mudança e conflitos
// ---------------------------------------------------------------------------
export function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
}

/** O nome do cliente vem primeiro, para a mesma mudança digitada de dois jeitos continuar sendo uma só. */
export function mudancaKey(p: Pick<ProgEvento, 'id' | 'dealId' | 'cliente'>): string {
  if (p.cliente && p.cliente.trim()) return 'c:' + norm(p.cliente);
  if (p.dealId) return 'd:' + p.dealId;
  return 'e:' + p.id;
}

export const chaveCliente = (nome: string) => 'c:' + norm(nome);

/** Nomes de quem vai (equipe + chapas) para mostrar numa etiqueta. */
export function nomesEquipe(e: Pick<ProgEvento, 'equipe' | 'freelancers'>, labelPessoa: (id: string) => string): string[] {
  return [...e.equipe.map(labelPessoa), ...e.freelancers.map(n => `${n} (chapa)`)];
}

/** Filtro: 'todos' | 'c:<caminhaoId>' | 'terc' | 'sem' (sem caminhão) | 'p:<pessoaId>' | 'f:<chapa normalizado>' | 'semeq'. */
export function matchFiltro(e: Pick<ProgEvento, 'caminhaoId' | 'terceiro' | 'equipe' | 'freelancers'>, filtro: string): boolean {
  if (filtro === 'todos') return true;
  if (filtro === 'terc') return e.terceiro;
  if (filtro === 'sem') return !e.caminhaoId && !e.terceiro;
  if (filtro === 'semeq') return e.equipe.length === 0 && e.freelancers.length === 0;
  if (filtro.startsWith('c:')) return e.caminhaoId === filtro.slice(2);
  if (filtro.startsWith('p:')) return e.equipe.includes(filtro.slice(2));
  if (filtro.startsWith('f:')) return e.freelancers.some(n => norm(n) === filtro.slice(2));
  return true;
}

/**
 * Conflitos: mesmo caminhão ou mesma pessoa em duas mudanças diferentes no mesmo dia. Manutenção do caminhão conflita
 * com qualquer outra atividade dele no dia. Cancelados são ignorados. Devolve id -> mensagens.
 */
export function detectarConflitos(
  eventos: ProgEvento[],
  nomeCaminhao: (id: string) => string,
  nomePessoa: (id: string) => string,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (id: string, msg: string) => {
    const cur = out.get(id) ?? [];
    if (!cur.includes(msg)) cur.push(msg);
    out.set(id, cur);
  };
  const ativos = eventos.filter(e => e.status !== 'cancelado');

  const porCaminhao = new Map<string, ProgEvento[]>();
  for (const e of ativos) {
    if (!e.caminhaoId) continue;
    const k = `${e.caminhaoId}|${e.data}`;
    porCaminhao.set(k, [...(porCaminhao.get(k) ?? []), e]);
  }
  for (const lista of porCaminhao.values()) {
    if (lista.length < 2) continue;
    const keys = new Set(lista.map(mudancaKey));
    const temManut = lista.some(e => e.tipo === 'manutencao');
    if (keys.size < 2 && !(temManut && lista.some(e => e.tipo !== 'manutencao'))) continue;
    const nome = nomeCaminhao(lista[0].caminhaoId as string);
    for (const e of lista) {
      add(e.id, temManut && e.tipo !== 'manutencao' ? `${nome} está em manutenção neste dia.` : `${nome} está em mais de uma mudança neste dia.`);
    }
  }

  const porChapa = new Map<string, { nome: string; lista: ProgEvento[] }>();
  for (const e of ativos) {
    for (const n of e.freelancers) {
      const k = `${norm(n)}|${e.data}`;
      const cur = porChapa.get(k) ?? { nome: n, lista: [] };
      cur.lista.push(e);
      porChapa.set(k, cur);
    }
  }
  for (const { nome, lista } of porChapa.values()) {
    if (lista.length < 2 || new Set(lista.map(mudancaKey)).size < 2) continue;
    for (const e of lista) add(e.id, `${nome} (chapa) está escalado(a) em mais de uma mudança neste dia.`);
  }

  const porPessoa = new Map<string, ProgEvento[]>();
  for (const e of ativos) {
    for (const pid of e.equipe) {
      const k = `${pid}|${e.data}`;
      porPessoa.set(k, [...(porPessoa.get(k) ?? []), e]);
    }
  }
  for (const [k, lista] of porPessoa) {
    if (lista.length < 2 || new Set(lista.map(mudancaKey)).size < 2) continue;
    const nome = nomePessoa(k.split('|')[0]);
    for (const e of lista) add(e.id, `${nome} está escalado(a) em mais de uma mudança neste dia.`);
  }
  return out;
}

/**
 * "Sem programação": mudanças fechadas (em "Mudanças Fechadas" do Processos) que ainda não têm nenhuma atividade ativa
 * e que ainda vão acontecer (data de hoje em diante, ou sem data). Mais próximas primeiro.
 */
export function semProgramacao(fechadas: ProgMudanca[], eventos: ProgEvento[], hoje: string): ProgMudanca[] {
  const programadas = new Set<string>();
  for (const e of eventos) {
    if (e.status === 'cancelado') continue;
    programadas.add(mudancaKey(e));
    if (e.dealId) programadas.add('d:' + e.dealId);
  }
  return fechadas
    .filter(d => !programadas.has(chaveCliente(d.nome)) && !programadas.has('d:' + d.id) && (!d.dataMudanca || d.dataMudanca >= hoje))
    .sort((a, b) => (a.dataMudanca || '9999').localeCompare(b.dataMudanca || '9999'));
}
