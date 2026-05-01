import { z } from 'zod';

export const LogLevelSchema = z.enum(['debug', 'info', 'warn', 'error']);
export type LogLevel = z.infer<typeof LogLevelSchema>;

export const LogEntrySchema = z.object({
  timestamp: z.string().datetime(),
  level: LogLevelSchema,
  category: z.string(),
  message: z.string(),
  data: z.record(z.unknown()).optional(),
});

export type LogEntry = z.infer<typeof LogEntrySchema>;

export interface SystemLogger {
  debug(category: string, message: string, data?: Record<string, unknown>): void;
  info(category: string, message: string, data?: Record<string, unknown>): void;
  warn(category: string, message: string, data?: Record<string, unknown>): void;
  error(category: string, message: string, data?: Record<string, unknown>): void;
  flush(): Promise<void>;
}

export function createSystemLogger(logDir: string): SystemLogger {
  // TODO: implement append-only audit trail logging to runtime/logs/
  throw new Error('Not implemented');
}
