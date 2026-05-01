import { z } from 'zod';

export const ToolResultSchema = z.object({
  success: z.boolean(),
  output: z.unknown(),
  error: z.string().optional(),
});

export type ToolResult = z.infer<typeof ToolResultSchema>;

export type ToolHandler<TInput = unknown> = (input: TInput) => Promise<ToolResult>;

export interface Tool<TInput = unknown> {
  name: string;
  description: string;
  inputSchema: z.ZodType<TInput>;
  handler: ToolHandler<TInput>;
}
