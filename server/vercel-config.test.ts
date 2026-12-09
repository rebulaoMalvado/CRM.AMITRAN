import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");

/** Cada arquivo dentro de api/ vira uma função na Vercel. */
function funcoes(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return funcoes(caminho);
    return /\.(ts|js)$/.test(nome) ? [caminho] : [];
  });
}

describe("configuração da Vercel", () => {
  it("o plano grátis permite no máximo 12 funções: sobra pelo menos 1 vaga", () => {
    expect(funcoes(join(root, "api")).length).toBeLessThanOrEqual(11);
  });

  it("o Chromium vai em UMA função só (cada cópia pesa 68 MB em cada deploy)", () => {
    const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8")) as { functions: Record<string, { includeFiles?: string }> };
    const comChromium = funcoes(join(root, "api")).filter((f) => /chromium/.test(JSON.stringify(config.functions)) && f.includes(`${join("api", "proposta")}`));
    expect(comChromium).toHaveLength(1);
  });

  it("o endereço antigo do Baixar PDF continua valendo (abas abertas antes da troca)", () => {
    const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8")) as { rewrites: { source: string; destination: string }[] };
    expect(config.rewrites[0]).toEqual({ source: "/api/proposta/pdf", destination: "/api/proposta/enviar?op=pdf" });
    expect(existsSync(join(root, "api", "proposta", "pdf.ts"))).toBe(false);
  });
});
