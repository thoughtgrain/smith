/**
 * Writing tool handlers: writing_list, writing_get, writing_create, writing_update.
 *
 * Drafts are the Writing view's Markdown files. Reads return a `hash` that names the version read,
 * and writing_update only writes over that exact version, so a chat can't clobber words the user
 * typed in the editor meanwhile: a conflict comes back as a plain result to re-read and retry.
 */

import type { SessionToolContext } from '../context.ts';
import type { ToolResult } from '../types.ts';
import { successResponse, errorResponse } from '../response.ts';

const UNAVAILABLE = 'Writing tools are not available in this context.';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function handleWritingList(ctx: SessionToolContext, args: { query?: string; folder?: string }): Promise<ToolResult> {
  if (!ctx.writing) return errorResponse(UNAVAILABLE);
  try {
    const entries = await ctx.writing.list(args.query?.trim() || undefined, args.folder?.trim() || undefined);
    return successResponse(entries.length ? JSON.stringify(entries, null, 2) : 'No drafts found.');
  } catch (e) {
    return errorResponse(`Failed to list drafts: ${message(e)}`);
  }
}

export async function handleWritingGet(ctx: SessionToolContext, args: { path: string }): Promise<ToolResult> {
  if (!ctx.writing) return errorResponse(UNAVAILABLE);
  try {
    const file = await ctx.writing.get(args.path);
    if (!file) return errorResponse(`No draft at ${args.path}. Use writing_list to find it.`);
    return successResponse(`path: ${file.path}\nhash: ${file.hash}\n\n${file.content}`);
  } catch (e) {
    return errorResponse(`Failed to read ${args.path}: ${message(e)}`);
  }
}

export async function handleWritingCreate(ctx: SessionToolContext, args: { title: string; content?: string; folder?: string }): Promise<ToolResult> {
  if (!ctx.writing) return errorResponse(UNAVAILABLE);
  try {
    const file = await ctx.writing.create(args.title, args.content, args.folder?.trim() || undefined);
    return successResponse(`Created ${file.path}\nhash: ${file.hash}`);
  } catch (e) {
    return errorResponse(`Failed to create a draft: ${message(e)}`);
  }
}

export async function handleWritingUpdate(ctx: SessionToolContext, args: { path: string; content: string; hash: string }): Promise<ToolResult> {
  if (!ctx.writing) return errorResponse(UNAVAILABLE);
  try {
    const result = await ctx.writing.update(args.path, args.content, args.hash);
    if (result.ok) return successResponse(`Saved ${result.path}\nhash: ${result.hash}`);
    return errorResponse(
      result.hash === null
        ? `${args.path} no longer exists. Nothing was written.`
        : `${args.path} changed since you read it (it may be open in the editor). Nothing was written: read it again with writing_get and apply your change to the new text.`,
    );
  } catch (e) {
    return errorResponse(`Failed to save ${args.path}: ${message(e)}`);
  }
}
