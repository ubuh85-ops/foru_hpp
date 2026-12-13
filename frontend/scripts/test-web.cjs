const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const path = require('node:path');
const vm = require('node:vm');
async function main() {
  let capturedBlob, clicked = false, removed = false, revoked;
  const link = { click() { clicked = true; }, remove() { removed = true; } };
  const context = {
    exports: {}, Blob,
    URL: { createObjectURL(blob) { capturedBlob = blob; return 'blob:test'; }, revokeObjectURL(url) { revoked = url; } },
    document: { createElement: () => link, body: { appendChild: el => assert.equal(el, link) } },
    setTimeout: fn => fn(), fetch: async () => ({ ok: true, text: async () => 'fallback text' }),
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/utils/browserFiles.web.ts'), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, context);
  const api = context.exports;
  api.downloadText('Nama,Harga\nKopi,10000', 'bahan.csv', 'text/csv;charset=utf-8');
  assert.equal(link.download, 'bahan.csv');
  assert.deepEqual(Buffer.from(await capturedBlob.arrayBuffer()), Buffer.from('\uFEFFNama,Harga\nKopi,10000'));
  assert.ok(clicked && removed); assert.equal(revoked, 'blob:test');
  api.downloadText('{"version":3}', 'backup.json', 'application/json');
  assert.equal(await capturedBlob.text(), '{"version":3}');
  assert.equal(api.csvCell('Kopi "A", susu'), '"Kopi ""A"", susu"');
  assert.equal(await api.readBrowserFile({ uri: 'blob:test', file: { text: async () => 'local file' } }), 'local file');
  assert.equal(await api.readBrowserFile({ uri: 'blob:test' }), 'fallback text');
  context.fetch = async () => ({ ok: false });
  await assert.rejects(api.readBrowserFile({ uri: 'blob:missing' }), /tidak dapat dibaca/);
  console.log('PASS browser CSV/JSON downloads, UTF-8, escaping, cleanup, file import and read errors');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
