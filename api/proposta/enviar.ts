import { COMPANY } from "../../server/company.js";
import { handleCreateAssinatura } from "../../server/assinatura-handler.js";
import { buildOsHtml } from "../../server/os-html.js";
import { handlePropostaPdf, handlePropostaSend } from "../../server/proposta-handler.js";
import { renderHtmlPdf, renderProposta, renderPropostaPdf } from "../../server/proposta-pdf.js";
import { createAdminClient, createAssinaturaFiles, createAssinaturaStore, createAuthenticator, createPropostaStore, createSendStore } from "../../server/supabase-store.js";

// POST /api/proposta/enviar                 — gera o PDF da proposta e envia ao cliente pelo WhatsApp do lead.
// POST /api/proposta/enviar?op=assinatura    — gera o PDF (proposta ou ordem de serviço), congela e devolve o link de assinatura.
// POST /api/proposta/enviar?op=pdf           — gera o PDF da proposta e devolve para baixar (o botão "Baixar PDF").
//
// Tudo aqui dentro de UMA função de propósito: o Chromium (68 MB) vai empacotado em cada função da pasta, e cada
// deploy guarda uma cópia; o plano grátis da Vercel limita o espaço (e o número de funções a 12).

export async function POST(request: Request): Promise<Response> {
  try {
    const db = createAdminClient();
    const templateUrl = `${new URL(request.url).origin}${COMPANY.proposalTemplatePath}`;
    const op = new URL(request.url).searchParams.get("op");
    if (op === "pdf") {
      return await handlePropostaPdf(request, {
        config: {},
        authenticate: createAuthenticator(db),
        store: createSendStore(db),
        proposta: createPropostaStore(db),
        renderPdf: (form) => renderPropostaPdf(form, templateUrl),
      });
    }
    if (op === "assinatura") {
      return await handleCreateAssinatura(request, {
        authenticate: createAuthenticator(db),
        proposta: createPropostaStore(db),
        store: createAssinaturaStore(db),
        files: createAssinaturaFiles(db),
        renderPdf: async (form) => (await renderProposta(form, templateUrl)).pdf,
        renderOsPdf: async (os) => renderHtmlPdf(buildOsHtml(os)),
        baseUrl: process.env.CRM_PUBLIC_URL || new URL(request.url).origin,
      });
    }
    // O mesmo navegador gera o PDF e fotografa a capa: abre uma vez só e as duas partes reaproveitam o resultado.
    let rendered: ReturnType<typeof renderProposta> | null = null;
    const render = (form: Parameters<typeof renderProposta>[0]) => (rendered ??= renderProposta(form, templateUrl, { withCover: true }));
    return await handlePropostaSend(request, {
      config: {
        accessToken: process.env.WHATSAPP_ACCESS_TOKEN,
        phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
        apiVersion: process.env.WHATSAPP_API_VERSION,
        apiBaseUrl: process.env.WHATSAPP_API_BASE_URL,
      },
      authenticate: createAuthenticator(db),
      store: createSendStore(db),
      proposta: createPropostaStore(db),
      renderPdf: async (form) => (await render(form)).pdf,
      renderCover: async (form) => (await render(form)).cover,
    });
  } catch (err) {
    console.error("[proposta/enviar] erro:", err instanceof Error ? err.message : err);
    return new Response(JSON.stringify({ error: "erro_interno", message: "Erro interno ao enviar a proposta." }), {
      status: 500,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }
}
