/**
 * Draw tool handlers: draw_list, draw_get, draw_create, draw_add, draw_update, draw_remove, draw_tokens.
 *
 * Drawings are read as outlines and changed with layer specs (@craft-agent/draw's NodeSpec). All
 * the work is behind ctx.draw, so a chat's edits are the same edits the editor makes: one undo
 * step each, checked before they're saved, and shown in an open editor straight away.
 */

import type { SessionToolContext } from '../context.ts';
import type { ToolResult } from '../types.ts';
import { successResponse, errorResponse } from '../response.ts';

const UNAVAILABLE = 'Draw tools are not available in this context.';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function changeText(change: { slug: string; ids: string[]; notes: string[]; outline: string }): string {
  const lines = [`Changed ${change.slug}.`];
  if (change.ids.length) lines.push(`Made: ${change.ids.join(', ')}`);
  if (change.notes.length) lines.push('Notes:', ...change.notes.map(n => `- ${n}`));
  lines.push('', change.outline);
  return lines.join('\n');
}

export async function handleDrawList(ctx: SessionToolContext): Promise<ToolResult> {
  if (!ctx.draw) return errorResponse(UNAVAILABLE);
  try {
    return successResponse(JSON.stringify(await ctx.draw.list(), null, 2));
  } catch (e) {
    return errorResponse(`Failed to list drawings: ${message(e)}`);
  }
}

export async function handleDrawGet(ctx: SessionToolContext, args: { slug: string; root?: string; depth?: number }): Promise<ToolResult> {
  if (!ctx.draw) return errorResponse(UNAVAILABLE);
  try {
    return successResponse(await ctx.draw.get(args.slug, args.root, args.depth));
  } catch (e) {
    return errorResponse(`Failed to read ${args.slug}: ${message(e)}`);
  }
}

export async function handleDrawCreate(ctx: SessionToolContext, args: { name: string }): Promise<ToolResult> {
  if (!ctx.draw) return errorResponse(UNAVAILABLE);
  try {
    return successResponse(JSON.stringify(await ctx.draw.create(args.name), null, 2));
  } catch (e) {
    return errorResponse(`Failed to create a drawing: ${message(e)}`);
  }
}

export async function handleDrawAdd(ctx: SessionToolContext, args: { slug: string; parent?: string; layers: unknown[]; index?: number; label?: string }): Promise<ToolResult> {
  if (!ctx.draw) return errorResponse(UNAVAILABLE);
  try {
    return successResponse(changeText(await ctx.draw.add(args.slug, args.parent, args.layers, args.index, args.label)));
  } catch (e) {
    return errorResponse(`Failed to add layers: ${message(e)}`);
  }
}

export async function handleDrawUpdate(ctx: SessionToolContext, args: { slug: string; changes: { id: string; set: Record<string, unknown> }[]; label?: string }): Promise<ToolResult> {
  if (!ctx.draw) return errorResponse(UNAVAILABLE);
  try {
    return successResponse(changeText(await ctx.draw.update(args.slug, args.changes, args.label)));
  } catch (e) {
    return errorResponse(`Failed to change layers: ${message(e)}`);
  }
}

export async function handleDrawRemove(ctx: SessionToolContext, args: { slug: string; ids: string[]; label?: string }): Promise<ToolResult> {
  if (!ctx.draw) return errorResponse(UNAVAILABLE);
  try {
    return successResponse(changeText(await ctx.draw.remove(args.slug, args.ids, args.label)));
  } catch (e) {
    return errorResponse(`Failed to remove layers: ${message(e)}`);
  }
}

export async function handleDrawTokens(ctx: SessionToolContext, args: { slug: string; label?: string } & Record<string, unknown>): Promise<ToolResult> {
  if (!ctx.draw) return errorResponse(UNAVAILABLE);
  try {
    const { slug, label, ...spec } = args;
    return successResponse(changeText(await ctx.draw.tokens(slug, spec, label)));
  } catch (e) {
    return errorResponse(`Failed to change variables or styles: ${message(e)}`);
  }
}
