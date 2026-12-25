/**
 * Detalhe de interface afetada por um alerta (ex.: erros ou descartes),
 * extraído do `detailsJson` para exibição direta na linha do alerta.
 */
export type AlertInterfaceDetail = {
  /** Rótulo legível, ex.: "Gi1/0/48 · novos descartes". */
  label: string;
  /** Quantidade observada no intervalo (novos erros/descartes), se houver. */
  value: number | null;
};

/**
 * Extrai as interfaces afetadas de um `detailsJson` de alerta. Usado para
 * mostrar, já na lista de alertas, qual porta apresentou o problema (ex.:
 * "Gi1/0/17 · novos erros · 370") em vez de esconder no bloco "Detalhes".
 *
 * Retorna lista vazia quando o JSON é inválido, ausente ou não possui a
 * chave `interfaces`.
 */
export function parseAlertInterfaces(
  json: string | null | undefined
): AlertInterfaceDetail[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as { interfaces?: unknown };
    if (!Array.isArray(parsed.interfaces)) return [];
    const result: AlertInterfaceDetail[] = [];
    for (const item of parsed.interfaces) {
      if (!item || typeof item !== "object") continue;
      const record = item as { label?: unknown; value?: unknown };
      const label = typeof record.label === "string" ? record.label.trim() : "";
      if (!label) continue;
      const value =
        typeof record.value === "number" && Number.isFinite(record.value)
          ? record.value
          : null;
      result.push({ label, value });
    }
    return result;
  } catch {
    return [];
  }
}
