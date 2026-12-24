import readXlsxFile from 'read-excel-file/node';
import { extractText, getDocumentProxy } from 'unpdf';

export class UnsupportedDocumentError extends Error {}

const MAX_CHARS = 12_000;

/** Turns a supplier's file into text for the model. The type comes from the content, not the name. */
export async function readDocument(bytes: Uint8Array): Promise<string> {
  const text = (await toText(bytes)).trim();
  if (!text) throw new UnsupportedDocumentError('No text found. Scanned documents are not supported.');
  if (text.length > MAX_CHARS) throw new UnsupportedDocumentError(`Document is longer than ${MAX_CHARS} characters`);
  return text;
}

async function toText(bytes: Uint8Array): Promise<string> {
  const signature = Buffer.from(bytes.subarray(0, 4)).toString('latin1');
  if (signature === '%PDF') {
    // unpdf takes ownership of the buffer, so it gets a copy.
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: true });
    return text;
  }
  if (signature === 'PK\u0003\u0004') {
    const sheets = await readXlsxFile(Buffer.from(bytes));
    return sheets
      .flatMap(({ data }) => data.map((row) => row.filter((cell) => cell !== null).map(String).join(' | ')))
      .filter(Boolean)
      .join('\n');
  }
  const text = new TextDecoder('utf-8').decode(bytes);
  if (text.includes('\u0000')) throw new UnsupportedDocumentError('Use a PDF, .xlsx or plain text file');
  return text;
}
