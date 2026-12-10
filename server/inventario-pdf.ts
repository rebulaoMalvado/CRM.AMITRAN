import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { safe, wrap } from "./assinatura-pdf.js";
import {
  AVISO_TV,
  DECLARACAO_INVENTARIO,
  TERMOS_INVENTARIO,
  TITULO_INVENTARIO,
  reaisTexto,
  subtotalItem,
  totalComodos,
  type InventarioBase,
  type InventarioComodo,
} from "../src/lib/inventario.js";

const A4: [number, number] = [595.28, 841.89];

export interface InventarioPdfInput {
  base: InventarioBase;
  /** null = ainda não preenchido pelo cliente (PDF com as condições, congelado quando o vendedor gera o link). */
  comodos: InventarioComodo[] | null;
  /** Protocolo curto do pedido (aparece como "Nº"). */
  numero: string;
  geradoEm: Date;
  empresa: string;
}

const dataBR = (d: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short" }).format(d);

/**
 * PDF da relação de bens: cabeçalho, bens de cada cômodo (item, quantidade, valor), total para o seguro, a declaração
 * do cliente e as condições de transporte (verso). Desenhado direto com pdf-lib (sem navegador), então roda na mesma
 * função pública que recebe a assinatura.
 */
export async function buildInventarioPdf(input: InventarioPdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const left = 45;
  const width = A4[0] - left * 2;
  const top = A4[1] - 50;
  const bottom = 55;
  const ink = rgb(0.1, 0.12, 0.16);
  const muted = rgb(0.4, 0.43, 0.5);
  const line = rgb(0.85, 0.87, 0.9);
  const faixa = rgb(0.93, 0.94, 0.96);

  let page: PDFPage = pdf.addPage(A4);
  let y = top;
  const need = (h: number) => {
    if (y - h >= bottom) return false;
    page = pdf.addPage(A4);
    y = top;
    return true;
  };

  const text = (value: string, o: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; gap?: number } = {}) => {
    const font = o.font ?? regular;
    const size = o.size ?? 10;
    // Troca os caracteres que a fonte padrão não desenha, mas mantém as quebras de linha.
    for (const l of wrap(value.split("\n").map(safe).join("\n"), font, size, width)) {
      need(size + 4);
      page.drawText(l, { x: left, y, size, font, color: o.color ?? ink });
      y -= size + 3.5;
    }
    y -= o.gap ?? 0;
  };

  // Colunas da tabela de bens.
  const xQtd = left + width - 190;
  const xUnit = left + width - 125;
  const xTotal = left + width - 55;
  const itemW = xQtd - left - 12;
  const right = (value: string, xEnd: number, size: number, font: PDFFont, color = ink) =>
    page.drawText(safe(value), { x: xEnd - font.widthOfTextAtSize(safe(value), size), y, size, font, color });

  const cabecalhoTabela = () => {
    need(20);
    page.drawRectangle({ x: left, y: y - 4, width, height: 15, color: faixa });
    page.drawText("ITEM", { x: left + 4, y, size: 7.5, font: bold, color: muted });
    right("QUANT.", xQtd + 30, 7.5, bold, muted);
    right("VALOR UNIT.", xUnit + 45, 7.5, bold, muted);
    right("SUBTOTAL", xTotal + 55 - 4, 7.5, bold, muted);
    y -= 17;
  };

  // ---- Cabeçalho ----
  text(input.empresa, { size: 9, color: muted, gap: 6 });
  text(TITULO_INVENTARIO, { font: bold, size: 15, gap: 2 });
  text(`Nº ${input.numero}  ·  Data: ${dataBR(input.geradoEm)}`, { size: 9, color: muted, gap: 6 });
  page.drawLine({ start: { x: left, y: y + 2 }, end: { x: left + width, y: y + 2 }, thickness: 0.6, color: line });
  y -= 10;
  for (const [rotulo, valor] of [
    ["Cliente", input.base.cliente],
    ["Endereço de origem", input.base.origem],
    ["Endereço de entrega", input.base.destino],
  ] as const) {
    need(26);
    page.drawText(safe(rotulo.toUpperCase()), { x: left, y, size: 7, font: bold, color: muted });
    y -= 11;
    text(valor || "-", { size: 10, gap: 4 });
  }

  // ---- Bens por cômodo ----
  if (!input.comodos) {
    y -= 6;
    text("A relação de bens será preenchida pelo cliente, cômodo por cômodo (item, quantidade e valor), antes de assinar.", { size: 10, color: muted, gap: 8 });
  } else {
    y -= 4;
    for (const c of input.comodos) {
      need(60);
      page.drawText(safe(c.nome.toUpperCase()), { x: left, y, size: 10, font: bold, color: ink });
      y -= 14;
      cabecalhoTabela();
      for (const it of c.itens) {
        const linhas = wrap(safe(it.item), regular, 9.5, itemW);
        if (need(linhas.length * 12 + 4)) {
          page.drawText(safe(`${c.nome.toUpperCase()} (continuação)`), { x: left, y, size: 8, font: bold, color: muted });
          y -= 14;
          cabecalhoTabela();
        }
        linhas.forEach((l, idx) => {
          page.drawText(l, { x: left + 4, y: y - idx * 12, size: 9.5, font: regular, color: ink });
        });
        right(String(it.quantidade), xQtd + 30, 9.5, regular);
        right(it.valor > 0 ? reaisTexto(it.valor) : "não declarado", xUnit + 45, 9.5, regular, it.valor > 0 ? ink : muted);
        right(it.valor > 0 ? reaisTexto(subtotalItem(it)) : "-", xTotal + 55 - 4, 9.5, regular, it.valor > 0 ? ink : muted);
        y -= linhas.length * 12 + 2;
        page.drawLine({ start: { x: left, y: y + 9 }, end: { x: left + width, y: y + 9 }, thickness: 0.3, color: line });
      }
      y -= 8;
    }
    need(40);
    page.drawRectangle({ x: left, y: y - 8, width, height: 24, color: faixa });
    page.drawText("VALOR TOTAL DESTA RELAÇÃO DE BENS (VALOR PARA SEGURO)", { x: left + 6, y: y + 1, size: 8.5, font: bold, color: ink });
    right(reaisTexto(totalComodos(input.comodos)), left + width - 6, 11, bold);
    y -= 34;
  }

  // ---- Declaração e aviso ----
  text(AVISO_TV, { size: 8.5, color: muted, gap: 6 });
  need(60);
  text("DECLARAÇÃO DO CLIENTE", { font: bold, size: 8, color: muted });
  text(DECLARACAO_INVENTARIO, { size: 9, gap: 8 });

  // ---- Condições de transporte (verso) ----
  page = pdf.addPage(A4);
  y = top;
  text("CONDIÇÕES DE TRANSPORTE (VERSO DO INVENTÁRIO)", { font: bold, size: 11, gap: 6 });
  for (const secao of TERMOS_INVENTARIO) {
    need(40);
    text(secao.titulo, { font: bold, size: 8.2, gap: 1 });
    for (const t of secao.itens) text(t, { size: 7.6, gap: 1.5 });
    y -= 3;
  }

  return pdf.save();
}
