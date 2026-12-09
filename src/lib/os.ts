/**
 * Ordem de serviço (ficha de programação da mudança): vai para o cliente assinar no fim da mudança,
 * confirmando que recebeu tudo em ordem (ou com ressalvas).
 */
export interface OsForm {
  cliente: string;
  /** CPF ou CNPJ (texto livre). */
  cpfCnpj: string;
  telefone: string;
  origem: string;
  destino: string;
  /** AAAA-MM-DD ou "". */
  dataEmbalagem: string;
  dataColeta: string;
  dataEntrega: string;
  /** Quem executa (primeiros nomes, separados por vírgula). */
  equipe: string;
  /** Exclusiva, aproveitamento, retorno, local, guarda-móveis... */
  tipoMudanca: string;
  servico: string;
  valorFrete: number;
  /** Uma linha por parcela, já em texto (ex.: "1ª parcela: R$ 1.000,00 em 10/12/2026"). */
  parcelas: string[];
  observacoes: string;
  responsavelVenda: string;
  /** Cidade da assinatura (ex.: "Belo Horizonte"). */
  cidade: string;
}

export const SERVICO_PADRAO =
  'Transporte de bens e utensílios usados conforme endereços acima / Transporte de móveis e utensílios domésticos usados de sua propriedade';

/** Cláusulas "Conforme contrato" que vão na ficha e aparecem para o cliente antes de assinar. */
export const CONFORME_CONTRATO = [
  'Prazo para quaisquer reclamações relacionadas a avarias, a formalização deverá ser feita no financeiro@maxtran.com.br com fotos/vídeos dos itens avariados em até 48 horas após a entrega da mudança.',
  'A empresa apenas se responsabiliza por serviços executados pelos próprios funcionários.',
  'Solicitamos a conferência detalhada de todos os bens e relacionar neste documento, no campo de observações, quaisquer ocorrências.',
];

export const DECLARACAO_OK = 'Declaro ter recebido em perfeita ordem e quantidade os volumes da mudança realizada.';
export const DECLARACAO_RESSALVAS =
  'Declaro ter recebido os volumes da mudança realizada COM AS RESSALVAS descritas abaixo, que passam a fazer parte deste documento.';
