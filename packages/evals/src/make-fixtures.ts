import { mkdir, writeFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import writeXlsxFile from 'write-excel-file/node';
import { QUOTE_FIXTURES } from './quote-fixtures.js';
import { fixturePath } from './files.js';

await mkdir(new URL('.', fixturePath(QUOTE_FIXTURES[0]!)), { recursive: true });
for (const fixture of QUOTE_FIXTURES) {
  const path = fixturePath(fixture);
  if (fixture.format === 'txt') await writeFile(path, `${fixture.lines.join('\n')}\n`);
  if (fixture.format === 'pdf') await writeFile(path, await toPdf(fixture.lines));
  if (fixture.format === 'xlsx') await writeFile(path, await toXlsx(fixture.lines));
}
console.log(`Wrote ${QUOTE_FIXTURES.length} files`);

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
