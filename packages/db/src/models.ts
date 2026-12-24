import {
  AutoModelForSequenceClassification,
  AutoTokenizer,
  pipeline,
  type FeatureExtractionPipeline,
  type PreTrainedModel,
  type PreTrainedTokenizer,
} from '@huggingface/transformers';

const EMBEDDER = 'Xenova/bge-small-en-v1.5';
const RERANKER = 'Xenova/ms-marco-MiniLM-L-6-v2';
/** bge models expect this prefix on queries, but not on documents. */
const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';

/** Small models that run on the CPU, so retrieval costs nothing in either mode. */
export class LocalModels {
  private embedder?: Promise<FeatureExtractionPipeline>;
  private reranker?: Promise<{ tokenizer: PreTrainedTokenizer; model: PreTrainedModel }>;

  embedDocuments(texts: string[]): Promise<number[][]> {
    return this.embed(texts);
  }

  async embedQuery(text: string): Promise<number[]> {
    return (await this.embed([QUERY_PREFIX + text]))[0]!;
  }

  /** One relevance score per document. Higher is better. */
  async rerank(query: string, documents: string[]): Promise<number[]> {
    this.reranker ??= Promise.all([
      AutoTokenizer.from_pretrained(RERANKER),
      AutoModelForSequenceClassification.from_pretrained(RERANKER, { dtype: 'q8' }),
    ]).then(([tokenizer, model]) => ({ tokenizer, model }));
    const { tokenizer, model } = await this.reranker;
    const inputs = tokenizer(documents.map(() => query), { text_pair: documents, padding: true, truncation: true });
    const { logits } = await model(inputs);
    return (logits.tolist() as number[][]).map((row) => row[0]!);
  }

  private async embed(texts: string[]): Promise<number[][]> {
    this.embedder ??= pipeline('feature-extraction', EMBEDDER, { dtype: 'q8' });
    const output = await (await this.embedder)(texts, { pooling: 'cls', normalize: true });
    return output.tolist() as number[][];
  }
}
