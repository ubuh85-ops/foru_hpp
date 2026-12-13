export function downloadText(text: string, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([type.startsWith('text/csv') ? '\uFEFF' + text : text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function readBrowserFile(asset: { uri: string; file?: File }): Promise<string> {
  if (asset.file) return asset.file.text();
  const response = await fetch(asset.uri);
  if (!response.ok) throw new Error('File tidak dapat dibaca. Pilih ulang file.');
  return response.text();
}
export function csvCell(value: string): string { return `"${value.replace(/"/g, '""')}"`; }
