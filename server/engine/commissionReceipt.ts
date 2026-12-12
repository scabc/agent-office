export type CommissionReceipt =
  | { kind: 'deliver'; evidence: string; files: string[] }
  | { kind: 'wait'; reason: string; question?: boolean; options?: string[] };

export function parseCommissionReceipt(text: string): CommissionReceipt | null {
  const line = text.trim().split('\n').at(-1)?.trim();
  const marker = 'OFFICE_RECEIPT:';
  if (!line?.startsWith(marker) || line.length > 25_000) return null;
  try {
    const value = JSON.parse(line.slice(marker.length));
    if (!value || typeof value !== 'object') return null;
    if (value.kind === 'deliver' && typeof value.evidence === 'string' && value.evidence.trim()) {
      if (value.files !== undefined && (!Array.isArray(value.files) || value.files.length > 4 || !value.files.every((f: unknown) => typeof f === 'string'))) return null;
      return { kind: 'deliver', evidence: value.evidence.trim().slice(0, 16_000), files: value.files ?? [] };
    }
    if (value.kind === 'wait' && typeof value.reason === 'string' && value.reason.trim()) {
      const options = Array.isArray(value.options) ? [...new Set<string>(value.options
        .filter((x: unknown): x is string => typeof x === 'string')
        .map((x: string) => x.trim().slice(0, 150)).filter(Boolean))].slice(0, 3) : [];
      return { kind: 'wait', reason: value.reason.trim().slice(0, 2000), ...(options.length >= 2 || value.question === true ? { question: true, options } : {}) };
    }
  } catch { /* Invalid provider output is a reply, not a receipt. */ }
  return null;
}
