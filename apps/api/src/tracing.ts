import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { NodeSDK } from '@opentelemetry/sdk-node';

/**
 * Sends one span per LLM call to any OpenTelemetry backend, Langfuse included.
 * Off unless OTEL_EXPORTER_OTLP_ENDPOINT is set. Spans hold token counts and costs, never prompts.
 */
export function startTracing(): void {
  if (!process.env.OTEL_EXPORTER_OTLP_ENDPOINT) return;
  const sdk = new NodeSDK({ serviceName: 'quoteguard', traceExporter: new OTLPTraceExporter() });
  sdk.start();
  process.once('beforeExit', () => void sdk.shutdown());
}
