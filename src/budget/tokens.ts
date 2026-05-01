import { z } from 'zod';

export const TokenUsageSchema = z.object({
  inputTokens: z.number(),
  outputTokens: z.number(),
  totalTokens: z.number(),
});

export type TokenUsage = z.infer<typeof TokenUsageSchema>;

export const TokenBudgetSchema = z.object({
  maxInputTokens: z.number(),
  maxOutputTokens: z.number(),
  maxTotalTokens: z.number(),
  usedInputTokens: z.number(),
  usedOutputTokens: z.number(),
});

export type TokenBudget = z.infer<typeof TokenBudgetSchema>;

export interface TokenBudgetTracker {
  getBudget(): TokenBudget;
  record(usage: TokenUsage): void;
  remaining(): TokenUsage;
  hasCapacity(estimated: TokenUsage): boolean;
  reset(): void;
}

export function createTokenBudgetTracker(limits: {
  maxInputTokens: number;
  maxOutputTokens: number;
  maxTotalTokens: number;
}): TokenBudgetTracker {
  // TODO: implement token budget tracking for context window management
  throw new Error('Not implemented');
}
