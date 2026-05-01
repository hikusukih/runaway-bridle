import { z } from 'zod';

export const PermissionDecisionSchema = z.enum(['allow', 'deny', 'prompt']);
export type PermissionDecision = z.infer<typeof PermissionDecisionSchema>;

export interface PermissionRequest {
  toolName: string;
  input: unknown;
  context?: Record<string, unknown>;
}

export interface PermissionSystem {
  check(request: PermissionRequest): Promise<PermissionDecision>;
  addRule(toolName: string, decision: PermissionDecision): void;
  removeRule(toolName: string): void;
}

export function createPermissionSystem(): PermissionSystem {
  // TODO: implement rule-based permission checking
  throw new Error('Not implemented');
}
