import { COMPANY } from "./company.js";
import { CONFORME_CONTRATO, DECLARACAO_OK, type OsForm } from "../src/lib/os.js";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, "<br>");

const dia = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso || "—");
const brl = (n: number) => (Number.isFinite(n) ? n : 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const val = (s: string) => (s.trim() ? esc(s.trim()) : "—");

/** HTML da ordem de serviço (uma página A4), no formato da ficha de programação usada hoje. */
export function buildOsHtml(os: OsForm): string {
  const row = (label: string, value: string) => `<tr><th>${esc(label)}</th><td>${value}</td></tr>`;
  const parcelas = os.parcelas.length ? os.parcelas.map((p) => `<div>${esc(p)}</div>`).join("") : "—";
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Ordem de serviço</title>
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Helvetica, Arial, sans-serif; color: #111827; font-size: 11px; }
  .page { width: 210mm; min-height: 297mm; padding: 12mm 12mm 10mm; }
  h1 { margin: 0 0 2px; font-size: 18px; }
  .sub { color: #6b7280; margin-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
  th, td { border: 1px solid #9ca3af; padding: 4px 6px; text-align: left; vertical-align: top; }
  th { width: 34%; background: #f3f4f6; font-weight: 700; }
  .band { background: #e5e7eb; font-weight: 700; text-align: center; border: 1px solid #9ca3af; padding: 4px; margin: 8px 0 0; }
  .atencao { margin-top: 6px; border: 1px solid #9ca3af; padding: 6px 8px; }
  .atencao h2 { margin: 0 0 4px; text-align: center; font-size: 12px; }
  .atencao p { margin: 3px 0; }
  .atencao .decl { margin-top: 8px; font-weight: 700; }
  .obs { min-height: 22mm; }
</style></head>
<body><div class="page">
  <h1>Ficha de Programação · Ordem de Serviço</h1>
  <div class="sub">${esc(COMPANY.name)}</div>

  <table>
    ${row("Cliente", val(os.cliente))}
    ${row("CPF / CNPJ", val(os.cpfCnpj))}
    ${row("Telefone", val(os.telefone))}
    ${row("Endereço completo de origem", val(os.origem))}
    ${row("Endereço completo de destino", val(os.destino))}
  </table>

  <div class="band">PROGRAMAÇÃO</div>
  <table>
    ${row("Tipo de mudança", val(os.tipoMudanca))}
    ${row("Data de embalagem", dia(os.dataEmbalagem))}
    ${row("Data de coleta", dia(os.dataColeta))}
    ${row("Data de entrega", dia(os.dataEntrega))}
    ${row("Equipe da realização do serviço", val(os.equipe))}
  </table>

  <div class="band">CONDIÇÃO DE PAGAMENTO</div>
  <table>
    ${row("Valor da mudança", brl(os.valorMudanca))}
    ${row("Parcelas", parcelas)}
  </table>

  <div class="band">DESCRIÇÃO DOS SERVIÇOS A SEREM EXECUTADOS</div>
  <table><tr><td>${val(os.servico)}</td></tr></table>

  <div class="band">OBSERVAÇÕES E ADICIONAIS PARA FATURAMENTO E CONTROLE FINANCEIRO</div>
  <table><tr><td class="obs">${os.observacoes.trim() ? esc(os.observacoes.trim()) : "&nbsp;"}</td></tr></table>
  <table>${row("Responsável pela venda", val(os.responsavelVenda))}</table>

  <div class="atencao">
    <h2>Conforme contrato:</h2>
    ${CONFORME_CONTRATO.map((t) => `<p>${esc(t)}</p>`).join("")}
    <p class="decl">${esc(DECLARACAO_OK)}</p>
  </div>
</div></body></html>`;
}
