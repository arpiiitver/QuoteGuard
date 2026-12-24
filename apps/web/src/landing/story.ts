import type { Recording } from '../api';
import { nameOf } from '../names';

export interface Track {
  name: string;
  /** The supplier's true cost per unit after each round, opening quote first. */
  costs: number[];
  openingPrice: number;
  fileName: string;
  text: string;
  /** Phrases the agent cited from the document. */
  cited: string[];
}

export interface Story {
  limit: number;
  quantity: number;
  rounds: number;
  tracks: Track[];
}

/** Turns the recorded run into the numbers the 3D scene shows, so the landing page can't drift from the data. */
export function toStory({ frames }: Recording): Story {
  const { policy, quotes } = frames.at(-1)!;
  const tracks = quotes.map((quote): Track => {
    const offers = (quote.negotiation?.turns ?? []).flatMap((turn) => (turn.from === 'supplier' && turn.offer ? [turn.offer] : []));
    return {
      name: nameOf(quote).split(' ')[0]!,
      costs: offers.map((offer) => offer.unitPrice + (offer.freightCost + offer.otherFees) / policy.quantity),
      openingPrice: offers[0]!.unitPrice,
      fileName: quote.fileName,
      text: quote.documentText,
      cited: Object.entries(quote.evidence ?? {}).flatMap(([field, evidence]) => (evidence.found && field !== 'supplier' ? [evidence.text] : [])),
    };
  });
  return { limit: policy.maxLandedUnitCost, quantity: policy.quantity, rounds: Math.max(...tracks.map((track) => track.costs.length)) - 1, tracks };
}
