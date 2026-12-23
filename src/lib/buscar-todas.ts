/** O Supabase devolve no máximo este número de linhas por pedido e corta o resto sem avisar. */
export const LINHAS_POR_PEDIDO = 1000;

type Resposta<T> = { data: T[] | null; error: { message: string } | null };

/**
 * Busca a tabela inteira, um pedaço por vez, até acabar.
 * A consulta precisa ter uma ordem fixa (terminando em `id`), senão uma linha pode repetir ou faltar entre os pedaços.
 */
export async function buscarTodas<T>(pedaco: (de: number, ate: number) => PromiseLike<Resposta<T>>): Promise<Resposta<T>> {
  const linhas: T[] = [];
  for (let de = 0; ; de += LINHAS_POR_PEDIDO) {
    const { data, error } = await pedaco(de, de + LINHAS_POR_PEDIDO - 1);
    if (error) return { data: null, error };
    linhas.push(...(data ?? []));
    if ((data?.length ?? 0) < LINHAS_POR_PEDIDO) return { data: linhas, error: null };
  }
}
