import { z } from 'zod';
import type { Tool } from './types.js';

const EchoInputSchema = z.object({
  message: z.string(),
});

type EchoInput = z.infer<typeof EchoInputSchema>;

export const echoTool: Tool<EchoInput> = {
  name: 'echo',
  description: 'Returns the input message unchanged',
  inputSchema: EchoInputSchema,
  handler: async (input) => {
    return {
      success: true,
      output: input.message,
    };
  },
};
