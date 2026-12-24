import type { KnowledgeHit } from '@quoteguard/core';

/** Invented buying rules and notes, mixed with the per-supplier records so search has real competition. */
export const HANDBOOK: KnowledgeHit[] = [
  ['HB-01', 'Late delivery', 'If goods arrive after the agreed date, we may deduct 1 percent of the order value for each week of delay, up to 5 percent.'],
  ['HB-02', 'Approval thresholds', 'Orders above 25,000 USD need sign-off from the head of purchasing. Orders above 100,000 USD also need finance.'],
  ['HB-03', 'Prepayment', 'We do not pay suppliers in advance unless the finance director agrees in writing.'],
  ['HB-04', 'Defective goods', 'Reject lots with more than 2 percent faulty parts. The supplier covers return shipping and replacement.'],
  ['HB-05', 'Tooling ownership', 'Moulds and dies we pay for remain our property and must be returned on request.'],
  ['HB-06', 'Dual sourcing', 'Critical parts should have two qualified suppliers, with neither holding more than 70 percent of volume.'],
  ['HB-07', 'Price increases', 'Suppliers under contract must give 60 days notice of any rise, with evidence of material cost changes.'],
  ['HB-08', 'Confidential information', 'Do not share one bidder\'s price, name or terms with another bidder.'],
  ['HB-09', 'Incoterms', 'Our preferred delivery term is DAP. For ex works offers, add collection cost before comparing.'],
  ['HB-10', 'Rush orders', 'Expedite fees are acceptable only when a production line would otherwise stop.'],
  ['HB-11', 'Early settlement', 'Finance will take a cash discount of 2 percent or more for paying within 10 days.'],
  ['HB-12', 'New supplier checks', 'A first-time vendor needs a completed questionnaire, bank verification and a sample approval before any order.'],
  ['HB-13', 'Packaging', 'Cartons must be under 20 kg and labelled with part number, quantity and purchase order.'],
  ['HB-14', 'Cancelling an order', 'We can cancel without charge until production starts. After that we pay for finished work only.'],
  ['HB-15', 'Currency', 'Contracts in foreign currency above 50,000 USD should be hedged by treasury.'],
  ['HB-16', 'Sustainability', 'Prefer vendors with ISO 14001 certification when total cost is within 3 percent.'],
  ['HB-17', 'Warranty', 'Components carry a 12-month guarantee from receipt unless a longer period is agreed.'],
  ['HB-18', 'Bank detail changes', 'Never act on an emailed request to change payment account numbers. Call a known contact to confirm.'],
  ['HB-19', 'Volume rebates', 'Ask for an annual rebate when yearly spend with one supplier passes 200,000 USD.'],
  ['HB-20', 'Minimum orders', 'Avoid buying more than six months of demand to reach a supplier\'s minimum quantity.'],
].map(([id, title, text]) => ({ id: id!, title: title!, text: text! }));

export interface RetrievalQuery {
  query: string;
  relevant: string[];
  /** Exact queries share words with the answer. Paraphrased ones mostly don't. */
  kind: 'exact' | 'paraphrase';
}

const query = (kind: RetrievalQuery['kind'], text: string, ...relevant: string[]): RetrievalQuery => ({ query: text, relevant, kind });

export const RETRIEVAL_QUERIES: RetrievalQuery[] = [
  query('exact', 'Purchase order Hazel Manufacturing', 'PO-2107'),
  query('exact', 'past price from Onyx Manufacturing', 'PO-2114'),
  query('exact', 'supplier note Quill Components', 'NOTE-316'),
  query('exact', 'Willow Works past orders', 'PO-2122'),
  query('exact', 'Flint Industries note', 'NOTE-330'),
  query('exact', 'tooling ownership', 'HB-05'),
  query('exact', 'approval thresholds for orders', 'HB-02'),
  query('exact', 'volume rebates annual spend', 'HB-19'),
  query('exact', 'warranty period for components', 'HB-17'),
  query('exact', 'currency hedging contracts', 'HB-15'),
  query('exact', 'packaging carton labels', 'HB-13'),
  query('exact', 'price increases notice', 'HB-07'),
  query('paraphrase', 'can we pay upfront before the goods ship', 'HB-03'),
  query('paraphrase', 'what happens if the shipment turns up three weeks late', 'HB-01'),
  query('paraphrase', 'who has to authorise a big spend', 'HB-02'),
  query('paraphrase', 'is it ok to tell a vendor what a competitor charges', 'HB-08'),
  query('paraphrase', 'broken parts, who pays to send them back', 'HB-04'),
  query('paraphrase', 'we changed our mind, can we back out of the deal', 'HB-14'),
  query('paraphrase', 'email says their account number is different now, possible fraud', 'HB-18'),
  query('paraphrase', 'relying on a single source is risky', 'HB-06'),
  query('paraphrase', 'is it worth paying the invoice sooner to save money', 'HB-11'),
  query('paraphrase', 'onboarding a company we have never bought from', 'HB-12'),
  query('paraphrase', 'environmentally friendly vendor preference', 'HB-16'),
  query('paraphrase', 'extra charge to get parts faster', 'HB-10'),
  query('paraphrase', 'the factory wants us to buy far more than we need', 'HB-20'),
  query('paraphrase', 'who owns the mold after we fund it', 'HB-05'),
  query('paraphrase', 'supplier does not include transport, how to compare quotes', 'HB-09'),
  query('paraphrase', 'how much did we previously pay Keel for parts', 'PO-2110'),
  query('paraphrase', 'does Yarrow tend to pretend their price cannot change', 'NOTE-323'),
  query('paraphrase', 'surprise surcharges from Thistle', 'NOTE-319'),
];
