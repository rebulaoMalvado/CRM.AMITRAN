import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export interface Comprovante {
  documento: string; // "Proposta e contrato de transporte"
  cliente: string;
  assinanteNome: string;
  assinanteCpf: string;
  assinadaEm: Date;
  ip: string;
  userAgent: string;
  /** SHA-256 do PDF original (o que o cliente leu). */
  pdfSha256: string;
  aceiteTexto: string;
  protocolo: string;
  empresa: string;
  /** PNG da assinatura desenhada. */
  assinaturaPng: Uint8Array;
}

const A4: [number, number] = [595.28, 841.89];

const formatBR = (d: Date): string =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "medium" }).format(d);

/** Quebra o texto em linhas que cabem na largura. */
function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= maxWidth) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      // palavra maior que a linha (ex.: hash): corta por caracteres
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > maxWidth) {
        let n = rest.length;
        while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), size) > maxWidth) n--;
        out.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      line = rest;
    }
    out.push(line);
  }
  return out;
}

/** Tira o que o Helvetica padrão (WinAnsi) não consegue desenhar, para nunca derrubar a assinatura por um caractere estranho. */
const safe = (s: string) => s.replace(/[^ -~ -ÿ]/g, "?");

/**
 * Devolve o PDF original com UMA PÁGINA DE ASSINATURA no fim: quem assinou, quando, de onde, o texto do aceite,
 * a assinatura desenhada e o hash do documento lido. O conteúdo original não é alterado.
 */
export async function appendComprovante(original: Uint8Array, info: Comprovante): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(original);
  const page: PDFPage = pdf.addPage(A4);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);

  const left = 50;
  const width = A4[0] - left * 2;
  let y = A4[1] - 60;
  const ink = rgb(0.1, 0.12, 0.16);
  const muted = rgb(0.4, 0.43, 0.5);

  const text = (value: string, opts: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; gap?: number } = {}) => {
    const font = opts.font ?? regular;
    const size = opts.size ?? 10;
    for (const line of wrap(safe(value), font, size, width)) {
      page.drawText(line, { x: left, y, size, font, color: opts.color ?? ink });
      y -= size + 4;
    }
    y -= opts.gap ?? 0;
  };
  const field = (label: string, value: string) => {
    page.drawText(safe(label.toUpperCase()), { x: left, y, size: 7.5, font: bold, color: muted });
    y -= 12;
    text(value, { size: 10.5, gap: 6 });
  };

  text("PÁGINA DE ASSINATURA", { font: bold, size: 16, gap: 2 });
  text(`${info.empresa} · ${info.documento}`, { size: 10, color: muted, gap: 10 });
  page.drawLine({ start: { x: left, y }, end: { x: left + width, y }, thickness: 0.6, color: rgb(0.85, 0.87, 0.9) });
  y -= 18;

  field("Contratante", info.cliente);
  field("Assinado por", info.assinanteNome);
  field("CPF", info.assinanteCpf);
  field("Data e hora (horário de Brasília)", formatBR(info.assinadaEm));
  field("Protocolo", info.protocolo);

  page.drawText("DECLARAÇÃO DE ACEITE", { x: left, y, size: 7.5, font: bold, color: muted });
  y -= 12;
  text(info.aceiteTexto, { size: 10.5, gap: 10 });

  page.drawText("ASSINATURA", { x: left, y, size: 7.5, font: bold, color: muted });
  y -= 8;
  const img = await pdf.embedPng(info.assinaturaPng);
  const maxW = 260;
  const maxH = 90;
  const scale = Math.min(maxW / img.width, maxH / img.height, 1);
  const w = img.width * scale;
  const h = img.height * scale;
  page.drawRectangle({ x: left, y: y - maxH - 6, width: maxW + 12, height: maxH + 12, borderColor: rgb(0.85, 0.87, 0.9), borderWidth: 0.6 });
  page.drawImage(img, { x: left + 6 + (maxW - w) / 2, y: y - maxH + (maxH - h) / 2, width: w, height: h });
  y -= maxH + 28;

  page.drawText("COMPROVAÇÃO TÉCNICA", { x: left, y, size: 7.5, font: bold, color: muted });
  y -= 12;
  text(`Endereço IP: ${info.ip}`, { size: 9, color: muted });
  text(`Aparelho: ${info.userAgent.slice(0, 220)}`, { size: 9, color: muted });
  text("SHA-256 do documento lido pelo contratante (as páginas anteriores):", { size: 9, color: muted });
  text(info.pdfSha256, { font: mono, size: 8.5, gap: 8 });
  text(
    "Assinatura eletrônica simples, nos termos da Lei 14.063/2020 e do art. 10, §2º, da MP 2.200-2/2001. A integridade do documento pode ser conferida pelo hash acima.",
    { size: 8, color: muted },
  );

  return pdf.save();
}
