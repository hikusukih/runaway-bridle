import { z } from 'zod';

export const StreamEventTypeSchema = z.enum([
  'message_start',
  'content_block_start',
  'content_block_delta',
  'content_block_stop',
  'message_delta',
  'message_stop',
  'tool_use',
  'error',
]);

export type StreamEventType = z.infer<typeof StreamEventTypeSchema>;

export const StreamEventSchema = z.object({
  type: StreamEventTypeSchema,
  timestamp: z.string().datetime(),
  data: z.unknown(),
});

export type StreamEvent = z.infer<typeof StreamEventSchema>;

export type StreamEventHandler = (event: StreamEvent) => void;

export interface StreamEventEmitter {
  on(type: StreamEventType, handler: StreamEventHandler): void;
  off(type: StreamEventType, handler: StreamEventHandler): void;
  emit(event: StreamEvent): void;
  onAny(handler: StreamEventHandler): void;
}

export function createStreamEventEmitter(): StreamEventEmitter {
  // TODO: implement typed event emitter for LLM streaming output
  throw new Error('Not implemented');
}
