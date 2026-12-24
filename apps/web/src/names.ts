import type { QuoteView } from './api';

/** Suppliers often shout their name in a letterhead. Show "KESTREL METALWORKS" as "Kestrel Metalworks". */
export function nameOf(quote: QuoteView): string {
  const name = quote.terms?.supplier ?? quote.fileName;
  return name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (start) => start.toUpperCase()) : name;
}
