/** Local extraction: suggest only what the person actually wrote, never supply missing requirements. */
export function suggestAcceptance(input: string): string {
  const lines = input.split(/[，,。；;！!\n]+/u).map(s => s.trim()).filter(Boolean);
  const explicit = lines.flatMap(s => {
    const match = s.match(/^(?:(?:请|最终)\s*)?(?:交付|验收(?:条件)?|输出|导出|提交)\s*[：:]?\s*(.+)$/u);
    if (match && match[1].trim()) return [s];
    return /^(只改|仅改|仅调整|不要|不改|不动|不改变|不得|保留|保持|其余|其他|其它)|(?:\d+|[一二两三四五六七八九十])\s*(?:张|版|份)|\b(?:PNG|JPEG|WEBP|SVG|PDF)\b/iu.test(s) ? [s] : [];
  });
  return explicit.join('；').slice(0, 2000);
}
