/**
 * In-process MCP servers and the tools they carry, built on the open MCP SDK.
 *
 * Smith used to borrow `tool()` and `createSdkMcpServer()` from Anthropic's Claude Agent SDK for
 * these. Smith has no Claude backend, so they're defined here instead, with the same shape the
 * rest of the code expects: a server is `{ type: 'sdk', name, instance }`, where `instance` is an
 * McpServer that `ApiSourcePoolClient` connects to over an in-memory transport.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'
import type { z } from 'zod'

export type ToolShape = Record<string, z.ZodType>

export interface InProcessTool<Shape extends ToolShape = ToolShape> {
  name: string
  description: string
  inputSchema: Shape
  annotations?: ToolAnnotations
  handler: (args: z.infer<z.ZodObject<Shape>>, extra: unknown) => Promise<CallToolResult>
}

export interface InProcessMcpServer {
  type: 'sdk'
  name: string
  instance: McpServer
}

/** A tool for an in-process MCP server: a name, a description, a zod shape and a handler. */
export function tool<Shape extends ToolShape>(
  name: string,
  description: string,
  inputSchema: Shape,
  handler: InProcessTool<Shape>['handler'],
  extras?: { annotations?: ToolAnnotations },
): InProcessTool<Shape> {
  return { name, description, inputSchema, handler, ...(extras?.annotations ? { annotations: extras.annotations } : {}) }
}

/** An MCP server that runs in this process and serves the given tools. */
export function createInProcessMcpServer(options: {
  name: string
  version?: string
  instructions?: string
  tools?: InProcessTool<any>[]
}): InProcessMcpServer {
  const server = new McpServer(
    { name: options.name, version: options.version ?? '1.0.0' },
    { capabilities: { tools: {} }, ...(options.instructions ? { instructions: options.instructions } : {}) },
  )
  for (const t of options.tools ?? []) {
    server.registerTool(
      t.name,
      { description: t.description, inputSchema: t.inputSchema, ...(t.annotations ? { annotations: t.annotations } : {}) },
      ((args: unknown, extra: unknown) => t.handler(args as never, extra)) as never,
    )
  }
  return { type: 'sdk', name: options.name, instance: server }
}
