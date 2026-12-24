import { mkdir, writeFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import writeXlsxFile from 'write-excel-file/node';
import { DEMO_DOCUMENTS } from './demo-documents.js';
import { QUOTE_FIXTURES } from './quote-fixtures.js';
import { fixturePath } from './files.js';

await mkdir(new URL('.', fixturePath(QUOTE_FIXTURES[0]!)), { recursive: true });
for (const fixture of QUOTE_FIXTURES) await writeDocument(fixturePath(fixture), fixture.lines);
for (const { file, lines } of DEMO_DOCUMENTS) {
  await writeDocument(new URL(`../../../apps/api/demo/${file}`, import.meta.url), lines.split('\n'));
}
console.log(`Wrote ${QUOTE_FIXTURES.length + DEMO_DOCUMENTS.length} files`);

async function writeDocument(path: URL, lines: string[]): Promise<void> {
  if (path.pathname.endsWith('.pdf')) await writeFile(path, await toPdf(lines));
  else if (path.pathname.endsWith('.xlsx')) await writeFile(path, await toXlsx(lines));
  else await writeFile(path, `${lines.join('\n')}\n`);
}

async function toPdf(lines: string[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Courier);
  const page = pdf.addPage([595, 842]);
  lines.forEach((line, index) => page.drawText(line, { x: 40, y: 780 - index * 18, size: 9.5, font }));
  return pdf.save();
}

async function toXlsx(lines: string[]): Promise<Buffer> {
  const rows = lines.map((line) =>
    line.split('|').map((cell) => {
      const text = cell.trim();
      if (text === '') return null;
      return /^\d+(\.\d+)?$/.test(text) ? { value: Number(text) } : { value: text };
    }),
  );
  return await writeXlsxFile(rows).toBuffer();
}
