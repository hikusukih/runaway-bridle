import { z } from 'zod';

export const WorkflowStepSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(['pending', 'in_progress', 'completed', 'failed', 'skipped']),
  result: z.unknown().optional(),
  error: z.string().optional(),
});

export type WorkflowStep = z.infer<typeof WorkflowStepSchema>;

export const WorkflowStateSchema = z.object({
  id: z.string(),
  name: z.string(),
  steps: z.array(WorkflowStepSchema),
  currentStepIndex: z.number(),
  status: z.enum(['pending', 'running', 'completed', 'failed']),
});

export type WorkflowState = z.infer<typeof WorkflowStateSchema>;

export interface WorkflowManager {
  create(name: string, steps: Array<{ id: string; name: string }>): WorkflowState;
  advance(workflow: WorkflowState): WorkflowState;
  complete(workflow: WorkflowState, result: unknown): WorkflowState;
  fail(workflow: WorkflowState, error: string): WorkflowState;
}

export function createWorkflowManager(): WorkflowManager {
  // TODO: implement multi-step workflow state tracking
  throw new Error('Not implemented');
}
