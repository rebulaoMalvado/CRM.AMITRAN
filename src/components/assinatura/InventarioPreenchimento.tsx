import { useRef, type Dispatch, type SetStateAction } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { COMODOS_PADRAO, MAX_COMODOS, MAX_ITENS_POR_COMODO, parseValorBR, reaisTexto, type LinhaDigitada } from '@/lib/inventario';

export interface LinhaEdit extends LinhaDigitada {
  key: number;
}
export interface ComodoEdit {
  key: number;
  nome: string;
  /** Sugestões de itens (toque para adicionar). Vazio nos cômodos criados pelo cliente. */
  exemplos: string[];
  itens: LinhaEdit[];
}

let contador = 0;
const proximaChave = () => ++contador;

export const comodosIniciais = (): ComodoEdit[] => COMODOS_PADRAO.map(c => ({ key: proximaChave(), nome: c.nome, exemplos: c.exemplos, itens: [] }));
const novaLinha = (item = ''): LinhaEdit => ({ key: proximaChave(), item, quantidade: '1', valor: '' });

const campo = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';

/**
 * A tela em que o cliente relaciona os bens, cômodo por cômodo: item, quantidade e valor de cada unidade.
 * Os exemplos de cada cômodo são botões: um toque adiciona a linha já com o nome.
 */
export default function InventarioPreenchimento({
  comodos,
  onChange,
  disabled,
  total,
}: {
  comodos: ComodoEdit[];
  /** Recebe o setState da página: as mudanças usam a versão mais nova da lista, mesmo com toques seguidos. */
  onChange: Dispatch<SetStateAction<ComodoEdit[]>>;
  disabled?: boolean;
  total: number;
}) {
  const novoNome = useRef<HTMLInputElement>(null);

  const troca = (key: number, fn: (c: ComodoEdit) => ComodoEdit) => onChange(atual => atual.map(c => (c.key === key ? fn(c) : c)));
  const adiciona = (key: number, item = '') => troca(key, c => (c.itens.length >= MAX_ITENS_POR_COMODO ? c : { ...c, itens: [...c.itens, novaLinha(item)] }));
  const edita = (key: number, linha: number, patch: Partial<LinhaDigitada>) =>
    troca(key, c => ({ ...c, itens: c.itens.map(l => (l.key === linha ? { ...l, ...patch } : l)) }));
  const remove = (key: number, linha: number) => troca(key, c => ({ ...c, itens: c.itens.filter(l => l.key !== linha) }));

  const adicionaComodo = () => {
    const nome = novoNome.current?.value.trim() ?? '';
    if (!nome) return;
    onChange(atual => (atual.length >= MAX_COMODOS ? atual : [...atual, { key: proximaChave(), nome, exemplos: [], itens: [novaLinha()] }]));
    if (novoNome.current) novoNome.current.value = '';
  };

  return (
    <div className="space-y-4" data-testid="inventario">
      <p className="text-sm text-muted-foreground">
        Relacione os seus bens em cada cômodo: o nome do item, quantos são e o valor de <strong>cada um</strong>. Toque em um exemplo para adicioná-lo.
        Cômodos em que você não tem nada podem ficar em branco.
      </p>

      {comodos.map(c => (
        <section key={c.key} className="rounded-lg border border-border p-3" data-testid={`comodo-${c.nome}`}>
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-card-foreground">{c.nome}</h3>
            {c.itens.length > 0 && <span className="text-xs text-muted-foreground">{c.itens.length} {c.itens.length === 1 ? 'item' : 'itens'}</span>}
          </div>

          {c.exemplos.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5" aria-label={`Exemplos de itens: ${c.nome}`}>
              {c.exemplos.map(e => (
                <button
                  key={e}
                  type="button"
                  disabled={disabled}
                  onClick={() => adiciona(c.key, e)}
                  className="rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs text-card-foreground hover:bg-accent disabled:opacity-50"
                >
                  + {e}
                </button>
              ))}
            </div>
          )}

          <div className="mt-2 space-y-2">
            {c.itens.map(l => {
              const sub = (Number(l.quantidade.replace(/\D/g, '')) || 1) * parseValorBR(l.valor);
              return (
                <div key={l.key} className="rounded-lg bg-muted/30 p-2" data-testid="item-linha">
                  <div className="flex items-center gap-2">
                    <input
                      aria-label={`Item (${c.nome})`}
                      value={l.item}
                      onChange={e => edita(c.key, l.key, { item: e.target.value })}
                      maxLength={100}
                      disabled={disabled}
                      placeholder="Ex.: Cama de casal com colchão"
                      className={campo}
                    />
                    <button type="button" aria-label="Remover item" disabled={disabled} onClick={() => remove(c.key, l.key)} className="shrink-0 p-2 text-muted-foreground hover:text-destructive">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-[5rem_1fr_auto] items-end gap-2">
                    <label className="text-xs text-muted-foreground">
                      Quant.
                      <input aria-label={`Quantidade (${l.item || c.nome})`} value={l.quantidade} onChange={e => edita(c.key, l.key, { quantidade: e.target.value.replace(/\D/g, '').slice(0, 4) })} inputMode="numeric" disabled={disabled} className={campo + ' mt-0.5'} />
                    </label>
                    <label className="text-xs text-muted-foreground">
                      Valor de cada
                      <input aria-label={`Valor de cada (${l.item || c.nome})`} value={l.valor} onChange={e => edita(c.key, l.key, { valor: e.target.value })} inputMode="decimal" placeholder="R$ 0,00" disabled={disabled} className={campo + ' mt-0.5'} />
                    </label>
                    <p className="pb-2 text-right text-xs text-muted-foreground">{sub > 0 ? reaisTexto(sub) : 'sem valor'}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <button type="button" disabled={disabled} onClick={() => adiciona(c.key)} className="mt-2 flex items-center gap-1 text-xs font-medium text-primary disabled:opacity-50">
            <Plus className="h-3.5 w-3.5" /> Adicionar item
          </button>
        </section>
      ))}

      <div className="rounded-lg border border-dashed border-border p-3">
        <p className="text-sm text-card-foreground">Tem outro cômodo? (ex.: varanda, quarto de hóspedes, lavabo)</p>
        <div className="mt-2 flex gap-2">
          <input ref={novoNome} aria-label="Nome do novo cômodo" maxLength={60} placeholder="Nome do cômodo" disabled={disabled} className={campo} onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), adicionaComodo())} />
          <button type="button" disabled={disabled} onClick={adicionaComodo} className="shrink-0 rounded-lg bg-muted px-3 text-sm font-medium text-card-foreground hover:bg-accent disabled:opacity-50">
            Adicionar
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2.5" data-testid="inventario-total">
        <span className="text-sm text-muted-foreground">Valor total para o seguro</span>
        <strong className="text-base text-card-foreground">{reaisTexto(total)}</strong>
      </div>
    </div>
  );
}
