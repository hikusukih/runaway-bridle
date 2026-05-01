import type { Tool, ToolResult } from './types.js';

export interface ToolRegistry {
  register<TInput>(tool: Tool<TInput>): void;
  get(name: string): Tool | undefined;
  list(): Tool[];
  invoke(name: string, input: unknown): Promise<ToolResult>;
}

export function createToolRegistry(): ToolRegistry {
  // TODO: implement registry with Map storage
  throw new Error('Not implemented');
}
