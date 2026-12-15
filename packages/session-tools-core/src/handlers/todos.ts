/**
 * Tasks tool handlers: add_todo and list_todos, for the user's own to-dos (Smith's Tasks, which may
 * be their Apple Reminders lists). The agent's own multi-step work is create_task (a Job), not this.
 */

import type { SessionToolContext, TodoToolItem } from '../context.ts';
import type { ToolResult } from '../types.ts';
import { successResponse, errorResponse } from '../response.ts';

const UNAVAILABLE = 'Tasks tools are not available in this context.';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface AddTodoArgs {
  title: string;
  due_date?: string;
  due_time?: string;
  notes?: string;
  priority?: TodoToolItem['priority'];
}

export async function handleAddTodo(ctx: SessionToolContext, args: AddTodoArgs): Promise<ToolResult> {
  if (!ctx.todos) return errorResponse(UNAVAILABLE);
  if (!args.title?.trim()) return errorResponse('title is required.');
  if (args.due_time && !args.due_date) return errorResponse('due_time needs a due_date.');
  try {
    const added = await ctx.todos.add({
      title: args.title,
      ...(args.due_date ? { dueDate: args.due_date } : {}),
      ...(args.due_time ? { dueTime: args.due_time } : {}),
      ...(args.notes ? { notes: args.notes } : {}),
      ...(args.priority ? { priority: args.priority } : {}),
    });
    const when = added.dueDate ? ` due ${added.dueDate}${added.dueTime ? ` ${added.dueTime}` : ''}` : '';
    return successResponse(`Added "${added.title}"${when} to ${added.where}.`);
  } catch (e) {
    return errorResponse(`Failed to add the task: ${message(e)}`);
  }
}

export async function handleListTodos(ctx: SessionToolContext, args: { include_done?: boolean }): Promise<ToolResult> {
  if (!ctx.todos) return errorResponse(UNAVAILABLE);
  try {
    const items = await ctx.todos.list({ includeDone: args.include_done === true });
    return successResponse(items.length ? JSON.stringify(items, null, 2) : 'No tasks.');
  } catch (e) {
    return errorResponse(`Failed to list tasks: ${message(e)}`);
  }
}
