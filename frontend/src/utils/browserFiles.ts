/** Browser adapters are selected by Metro; native keeps its existing file flow. */
export function downloadText(_text: string, _name: string, _type: string): void {
  throw new Error('Browser download is only available on web.');
}
export async function readBrowserFile(_asset: { uri: string; file?: File }): Promise<string> {
  throw new Error('Browser file reading is only available on web.');
}
export function csvCell(value: string): string { return `"${value.replace(/"/g, '""')}"`; }
