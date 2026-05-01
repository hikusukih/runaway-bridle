import { z } from 'zod';

export const VerificationResultSchema = z.object({
  approved: z.boolean(),
  reason: z.string().optional(),
  approvedBy: z.enum(['auto', 'human', 'policy']).optional(),
});

export type VerificationResult = z.infer<typeof VerificationResultSchema>;

export interface VerificationRequest {
  action: string;
  description: string;
  destructive: boolean;
  context?: Record<string, unknown>;
}

export interface Verifier {
  verify(request: VerificationRequest): Promise<VerificationResult>;
}

export function createVerifier(): Verifier {
  // TODO: implement two-level verification (auto-approve safe, prompt for destructive)
  throw new Error('Not implemented');
}
