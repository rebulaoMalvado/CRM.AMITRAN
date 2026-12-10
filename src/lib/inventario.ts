/**
 * Relação de bens para averbação do seguro: depois que a mudança está fechada, o cliente recebe um link, preenche os
 * bens de cada cômodo (item, quantidade e valor) e assina. Os termos são os do "Inventário verso" da Amitran.
 */

/** O que o vendedor confere antes de gerar o link (o cliente não edita isso). */
export interface InventarioBase {
  cliente: string;
  origem: string;
  destino: string;
  /** Cidade da assinatura (ex.: "Belo Horizonte"). */
  cidade: string;
}

export interface InventarioItem {
  item: string;
  quantidade: number;
  /** Valor de CADA unidade, em reais. 0 = "não declarado" (vale a regra da declaração). */
  valor: number;
}

export interface InventarioComodo {
  nome: string;
  itens: InventarioItem[];
}

export const MAX_COMODOS = 30;
export const MAX_ITENS_POR_COMODO = 80;
export const MAX_ITENS_TOTAL = 400;

const arredonda = (n: number) => Math.round(n * 100) / 100;

export const subtotalItem = (i: InventarioItem): number => arredonda(i.quantidade * i.valor);
export const totalComodos = (comodos: InventarioComodo[]): number =>
  arredonda(comodos.reduce((soma, c) => soma + c.itens.reduce((s, i) => s + subtotalItem(i), 0), 0));
export const contaItens = (comodos: InventarioComodo[]): number => comodos.reduce((n, c) => n + c.itens.length, 0);

/** "R$ 1.234,56" com espaço comum (o PDF padrão não desenha o espaço de não-quebra). */
export const reaisTexto = (n: number): string => `R$ ${(Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Cômodos que já aparecem na tela do cliente, com exemplos do que costuma ter em cada um (toque para adicionar). */
export const COMODOS_PADRAO: { nome: string; exemplos: string[] }[] = [
  { nome: 'Quarto de casal', exemplos: ['Cama de casal com colchão', 'Guarda-roupa', 'Cômoda', 'Criado-mudo', 'TV', 'Espelho'] },
  { nome: 'Quarto do filho 1', exemplos: ['Cama de solteiro com colchão', 'Guarda-roupa', 'Escrivaninha', 'Cadeira', 'Estante', 'Berço'] },
  { nome: 'Quarto do filho 2', exemplos: ['Cama de solteiro com colchão', 'Beliche com colchão', 'Guarda-roupa', 'Escrivaninha', 'Cômoda'] },
  { nome: 'Sala de estar', exemplos: ['Sofá de 3 lugares', 'Rack', 'TV', 'Mesa de centro', 'Tapete', 'Quadros', 'Poltrona', 'Home theater'] },
  { nome: 'Sala de jantar', exemplos: ['Mesa de jantar', 'Cadeiras', 'Buffet', 'Cristaleira', 'Lustre', 'Aparador'] },
  { nome: 'Copa', exemplos: ['Mesa', 'Cadeiras', 'Armário', 'Taças e copos', 'Louças'] },
  { nome: 'Cozinha', exemplos: ['Geladeira', 'Fogão', 'Micro-ondas', 'Armário', 'Máquina de lavar louça', 'Freezer', 'Botijão de gás'] },
  { nome: 'Área de serviço', exemplos: ['Máquina de lavar roupa', 'Tanquinho', 'Secadora', 'Armário', 'Varal'] },
  { nome: 'Escritório', exemplos: ['Mesa de escritório', 'Cadeira giratória', 'Computador', 'Impressora', 'Estante', 'Cofre'] },
  { nome: 'Garagem e diversos', exemplos: ['Bicicleta', 'Ferramentas', 'Caixas com roupas', 'Caixas com livros', 'Carro', 'Motocicleta'] },
];

export const INVENTARIO_VERSAO = 'inventario-v1';

export const TITULO_INVENTARIO = 'INVENTÁRIO DOS BENS PARA COBERTURA';

/** Declaração que o cliente aceita ao assinar (valores de ressarcimento da planilha "Inventário"). */
export const DECLARACAO_INVENTARIO =
  'Declaro, para todos os efeitos legais e contratuais, serem da minha propriedade os itens constantes desta relação, que devem ser segurados pelos valores acima, que reconheço como reais para efeito de qualquer indenização que venha a se tornar necessária por perda ou total impossibilidade de recuperação em caso de avarias, estando de pleno acordo com todas as cláusulas contratuais. Taças de cristal ou vidro e xícaras especiais, em caso de quebra ou trinca, serão ressarcidas individualmente pelo valor declarado na relação de bens; caso o valor dos itens não seja declarado individualmente, será pago R$ 22,80 a unidade. Enfeites de decoração, tais como quadros, vasos de plantas, peças de gesso e etc., não declarados, serão ressarcidos pelo valor de R$ 48,80 cada item.';

export const AVISO_TV = 'Será verificado os televisores pelos nossos profissionais se tem algum LED queimado ou soltando na origem e no destino.';

/** Condições de transporte (o "verso" do inventário). Texto da Amitran, sem alterações. */
export const TERMOS_INVENTARIO: { titulo: string; itens: string[] }[] = [
  {
    titulo: '1 - Do manuseio e transporte',
    itens: [
      'Quando da retirada ou entrega dos móveis, eletrodomésticos, máquinas e outros não poderão ser feitas pelos meios normais de acesso/escada rampa ou elevadores, por serem estreitos/pequenos etc., impossibilitando boa condição para execução dos serviços, a empresa se desobrigara de efetua-los. Entretanto, sob responsabilidade do cliente, a empresa poderá fazer a entrega ou retirada dos bens acima, por meio de serviços especiais (içamento, desmontagens, montagens e semelhantes), mediante cobrança dos custos respectivos.',
      '1.2- Não será realizado em hipótese alguma, o transporte de animais. Plantas, vasos, serão transportados sem quaisquer garantias.',
      '1.3- Qualquer perda de tempo por motivos não imputáveis a empresa e seus prepostos, tais como horários para saídas e entradas de mudanças em edifícios ou locais de carga e descarga que não permitem o acesso de veículos em virtude de feiras ou leis de regulamento de trânsito caberá ao cliente providenciar as respectivas licenças ou autorizações, ficando a empresa autorizada a cobrar taxas e tarifas cabíveis como diárias, pernoites, transbordos, Etc. A que se sujeitou em decorrência do atraso ocasionado.',
      '1.4- Não transportamos animais silvestres e exóticos.',
      '1.5- Não transportamos em nenhuma hipótese produtos inflamáveis, tóxicos ou explosivos.',
      '1.6- Somente será transportado itens que constam na relação de bens preenchida pelo proprietário ou responsável pela mudança, qualquer item fora da relação ou fora do conhecimento dos representantes comerciais no dia da avaliação serão negociados a parte.',
    ],
  },
  {
    titulo: '2 - Do seguro e avaria',
    itens: [
      'A empresa não se responsabilizara por qualquer defeito apresentado por aparelhos elétricos, computadores, ou quebra de algum bem que por razão de transporte não resistam a trepidação normal do veículo, salvo se ficar constatado a ocorrência de queda, amassamento ou outra qualquer avaria imputada a seus prepostos, nem se responsabilizara por estragos que ocorrem sem culpa, como vicio intrínseco, bens com traças, cupim, mofo, ressecados etc. E se responsabilizara apenas pelos serviços iniciados e terminados pelos próprios funcionários, salientamos que será feito testes nos televisores tanto na origem como no destino, será avaliado o tempo de uso fora da garantia e o estado do produto, não nos responsabilizamos por solta de Led ou qualquer dano que possa ocorrer durante o manuseio do mesmo, salvo somente constatado queda, trinca ou quebra da tela.',
      '2.1- No caso de avaria ou extravio de qualquer objeto que constitua parte de um jogo ou conjunto, a indenização será feita tornando-se por base o valor unitário do objeto avariado ou extraviado, não se levando em consideração que o mesmo faça parte de um jogo ou conjunto ainda que resulte na desvalorização da parte remanescente.',
      '2.2- Joias, obras de arte, objetos de valor, armas de fogo (estas somente com a devida documentação), somente serão transportados, quando relacionados e previamente solicitada por escrito pelo cliente a transportadora para respectivas analises e autorização de transporte. O não cumprimento desta regra, isenta a empresa de quaisquer responsabilidades sobre os mesmos.',
      '2.3- A importância declarada pelo cliente, para cobertura de alguma avaria ou sinistro representara em qualquer hipótese e o limite máximo da transportadora/seguradora para indenização.',
      '2.4-Para fins de liquidação de sinistro, os objetos declarados em separado, serão considerados com seguros a eles discriminados, respeitando-se valores de mercado. Não havendo esta discriminação toda e qualquer liquidação estará sujeita a um rateio proporcional a todos os bens respeitando-se o valor declarado pelo cliente para ser distribuído para todos os bens transportados (avariados ou não) não considerando valores estimativos.',
      '2.5- A empresa atendera a qualquer reclamação que seja feita por escrito, na data a entrega dos bens transportados e providenciara a competente vistoria dos bens, para as devidas providencias, porem reclamações não constituirão justa causa para recusar ou retardar o pagamento e qualquer reclamação posterior será ou não considerada pela empresa, a seu único critério.',
      '2.6- Todos os itens eletrônicos devem ser testados antes do transporte.',
      '2.7-Para fins de garantia e resguardo da contratada e do contratante itens avariados devem ser fotografados pela equipe.',
      '2.8-As taças de cristais ou de vidro, xicaras ou copos especiais em caso de quebra ou trinca será ressarcido individualmente o valor declarado na relação de bens.',
      '2.9- As avarias deverão ser tratadas obrigatoriamente na seguinte sequência listada abaixo.\n1. Todas as avarias deveram ser registradas por fotos ou vídeos de ate 20 segundos pegando todo o item e o dano, os arquivos deveram ser enviados aos meios de comunicação digitais da empresa, WhatsApp ou e-mail.\n2. Feito o processo de envio dos danos pedimos 72 horas para apresentar o status da reclamação, caso a reclamação seja aprovada enviaremos em 24 horas o plano de ação.',
    ],
  },
  {
    titulo: '3 - Do pagamento',
    itens: [
      'Reserva-se a transportadora o direito de reter no todo ou em parte os bens transportados para garantir o pagamento do frete e demais taxas contratadas na forma do que se dispõe as condições de trabalho rodoviário de carga e na falta da compensação do cheque por qualquer motivo a empresa contratada emitira uma duplicata contra o responsável para devida cobrança.',
      '3.1-De nenhuma maneira ou hipótese o valor do frete devera ser retido pela contratante.',
    ],
  },
  {
    titulo: '4 - Do Foro e responsabilidade',
    itens: [
      'Esta proposta após aceita, passa a ser um contrato e fica eleito o foro da cidade de Belo Horizonte/MG, que será competente para dirimir as questões decorrentes do presente contrato, ou sua execução, com renuncia expressa a qualquer outro, por mais privilegiado que seja.',
      '4.1- A responsabilidade da contratada se inicia com o recebimento dos bens e cessa com a sua entrega. Uma vez assinado o recibo de entrega pelo cliente (ou preposto), que pode ser representando tanto pelo CTRC ou pela respectiva OS (ordem de serviço), sem ressalva, expressa e especifica, declarando ocorrência de avaria ou falta, presumir-se a que os bens foram entregues no mesmo estado e quantidade em que tirados, não cabendo reclamação posterior por parte do contratante, destinatário ou consignado, contra a contratada.',
    ],
  },
];

/** "1.500,50", "1500.5", "R$ 2.000" -> número. Texto vazio ou inválido vira 0; nunca negativo. */
export const parseValorBR = (texto: string): number => {
  let t = texto.replace(/R\$/gi, '').replace(/\s/g, '');
  if (!t) return 0;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); // "1.500" = mil e quinhentos
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? arredonda(n) : 0;
};

/** Linha como o cliente digita (tudo texto, para poder apagar e digitar à vontade). */
export interface LinhaDigitada {
  item: string;
  quantidade: string;
  valor: string;
}

/** Transforma o que o cliente digitou no que vai ao servidor: sem linhas sem nome nem cômodos vazios; quantidade mínima 1. */
export const paraEnvio = (comodos: { nome: string; itens: LinhaDigitada[] }[]): InventarioComodo[] =>
  comodos
    .map(c => ({
      nome: c.nome.trim(),
      itens: c.itens
        .filter(l => l.item.trim())
        .map(l => ({
          item: l.item.trim(),
          quantidade: Math.min(9999, Math.max(1, Math.floor(Number(l.quantidade.replace(/\D/g, '')) || 1))),
          valor: parseValorBR(l.valor),
        })),
    }))
    .filter(c => c.nome && c.itens.length > 0);
