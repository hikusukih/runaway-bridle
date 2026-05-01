import { z } from 'zod';

export const SessionDataSchema = z.object({
  id: z.string(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  messages: z.array(z.unknown()),
  metadata: z.record(z.unknown()).optional(),
});

export type SessionData = z.infer<typeof SessionDataSchema>;

export interface SessionStore {
  save(session: SessionData): Promise<void>;
  load(id: string): Promise<SessionData | null>;
  list(): Promise<string[]>;
  delete(id: string): Promise<void>;
}

export function createSessionStore(baseDir: string): SessionStore {
  // TODO: implement file-based session persistence in runtime/sessions/
  throw new Error('Not implemented');
}
