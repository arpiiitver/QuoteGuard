/** Source for the three demo files in apps/api/demo. In the xlsx one, "|" separates cells. */
export const DEMO_DOCUMENTS = [
  {
    file: 'northwind-email.txt',
    lines: `Hi,

Thanks for getting in touch. We can supply the M8 steel brackets at USD 4.60 each for 500 pcs.
Lead time is 3 weeks from order. Freight is extra at USD 180. Our terms are net 30.

Kind regards,
Asha
Northwind Fasteners`,
  },
  {
    file: 'kestrel-quote.pdf',
    lines: `KESTREL METALWORKS                                Quotation KM-4471

Description                 Qty       Unit price       Amount
M8 steel bracket            500       USD 4.05         USD 2,025.00

Lead time: 4 weeks
Payment: net 15 days

Notes
A one-time tooling charge of USD 350 applies to first orders.
Shipping is charged at a flat USD 240.
Prices are valid for 30 days.`,
  },
  {
    file: 'tamarind-prices.xlsx',
    lines: `Tamarind Tools | Price sheet
Item | Quantity | USD per 100 | Lead time (weeks) | Freight
M8 steel bracket | 500 | 455 | 5 | included
Payment terms | Net 45`,
  },
];
