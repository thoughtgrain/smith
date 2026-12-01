/**
 * JSON-RPC 2.0 over stdio, one JSON message per line.
 *
 * The Swift app (CodeBridge package) spawns this binary and talks to it over
 * stdin/stdout. stderr is reserved for logs so it never corrupts the protocol.
 *
 * Guardrail: reads and writes are confined to WORKBENCH_PROJECT_ROOT. The
 * sidecar refuses any path outside it, even if the caller asks.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { parseJsx } from "../adapters/react-jsx/parse";
import { patchJsx, type PatchOp } from "../adapters/react-jsx/patch";
import { printJsx } from "../adapters/react-jsx/print";
import { fingerprint, type Fingerprint } from "../anchors/fingerprint";
import { buildLineMap } from "../anchors/linemap";
import { indexFile, resolveAnchor } from "../anchors/resolve";
import { SidecarError } from "../edits";
import { loadProjectTheme, type TailwindTheme } from "../styling/tailwind/theme";
import type { IRNode } from "../ir/types";

interface Request {
  jsonrpc: "2.0";
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

const PROTOCOL_VERSION = "0.1.0";

export function createHandlers(projectRoot: string) {
  const root = path.resolve(projectRoot);
  // Loaded lazily and cached; `reloadTheme` refreshes it after a stylesheet changes.
  let theme: { theme: TailwindTheme; files: string[] } | undefined;
  const projectTheme = (reload = false) => {
    if (!theme || reload) theme = loadProjectTheme(root);
    return theme;
  };

  function resolveInRoot(file: unknown): string {
    if (typeof file !== "string" || !file) throw new SidecarError("INVALID_PARAMS", "`file` must be a non-empty string");
    const abs = path.resolve(root, file);
    const rel = path.relative(root, abs);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new SidecarError("PATH_OUTSIDE_ROOT", `${file} is outside the project root`);
    }
    return abs;
  }

  async function loadSource(params: Record<string, unknown>): Promise<{ abs: string; source: string }> {
    const abs = resolveInRoot(params.file);
    if (typeof params.source === "string") return { abs, source: params.source };
    try {
      return { abs, source: await readFile(abs, "utf8") };
    } catch (err) {
      throw new SidecarError("IO_FAILED", `Could not read ${params.file}: ${(err as Error).message}`);
    }
  }

  return {
    ping: async () => ({ ok: true, version: PROTOCOL_VERSION, root }),

    /** Which stylesheets defined the project theme, and what custom names they added. */
    theme: async (params: Record<string, unknown>) => projectTheme(params.reload === true),

    parse: async (params: Record<string, unknown>) => {
      const { abs, source } = await loadSource(params);
      const { file, roots } = parseJsx(source, path.relative(root, abs));
      return { file, roots };
    },

    patch: async (params: Record<string, unknown>) => {
      if (!Array.isArray(params.ops)) throw new SidecarError("INVALID_PARAMS", "`ops` must be an array");
      const { abs, source } = await loadSource(params);
      const { theme: tw } = projectTheme(params.reloadTheme === true);
      const result = patchJsx(source, path.relative(root, abs), params.ops as PatchOp[], { theme: tw });
      if (params.write === true) {
        try {
          await writeFile(abs, result.source, "utf8");
        } catch (err) {
          throw new SidecarError("IO_FAILED", `Could not write ${params.file}: ${(err as Error).message}`);
        }
      }
      return { source: result.source, steps: result.steps, written: params.write === true };
    },

    /** Captures a layer's fingerprint so a thread can anchor to it. */
    fingerprint: async (params: Record<string, unknown>) => {
      if (typeof params.nodeId !== "string") throw new SidecarError("INVALID_PARAMS", "`nodeId` must be a string");
      const { abs, source } = await loadSource(params);
      return { fingerprint: fingerprint(parseJsx(source, path.relative(root, abs)), params.nodeId) };
    },

    /**
     * Re-matches anchors against the file as it is now. `oldSource` is the file as
     * it was when the anchors were last resolved (the app reads it from jj); with
     * it, anchors follow line moves precisely. Without it, look-alikes come back ambiguous.
     */
    resolveAnchors: async (params: Record<string, unknown>) => {
      if (!Array.isArray(params.anchors)) throw new SidecarError("INVALID_PARAMS", "`anchors` must be an array");
      const { abs, source } = await loadSource(params);
      const parsed = parseJsx(source, path.relative(root, abs));
      const index = indexFile(parsed);
      const lineMap = typeof params.oldSource === "string" ? buildLineMap(params.oldSource, source) : undefined;
      return {
        resolutions: (params.anchors as Fingerprint[]).map((fp) => resolveAnchor(fp, parsed, { lineMap, index })),
      };
    },

    print: async (params: Record<string, unknown>) => {
      if (!params.node || typeof params.node !== "object") throw new SidecarError("INVALID_PARAMS", "`node` is required");
      return { code: printJsx(params.node as IRNode, { indent: (params.indent as string) ?? "  " }) };
    },
  } satisfies Record<string, (p: Record<string, unknown>) => Promise<unknown>>;
}

/** Maps errors to JSON-RPC error objects. Sidecar errors keep their code so Swift can branch on it. */
function toRpcError(err: unknown) {
  if (err instanceof SidecarError) {
    return { code: -32000, message: err.message, data: { code: err.code, ...err.data } };
  }
  return { code: -32603, message: (err as Error)?.message ?? "Internal error" };
}

export async function handleLine(line: string, handlers: ReturnType<typeof createHandlers>): Promise<string | null> {
  let req: Request;
  try {
    req = JSON.parse(line);
  } catch {
    return JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  }
  const isNotification = req.id === undefined;
  const handler = (handlers as Record<string, (p: Record<string, unknown>) => Promise<unknown>>)[req.method];
  if (!handler) {
    return isNotification
      ? null
      : JSON.stringify({ jsonrpc: "2.0", id: req.id, error: { code: -32601, message: `Unknown method ${req.method}` } });
  }
  try {
    const result = await handler(req.params ?? {});
    return isNotification ? null : JSON.stringify({ jsonrpc: "2.0", id: req.id, result });
  } catch (err) {
    return isNotification ? null : JSON.stringify({ jsonrpc: "2.0", id: req.id, error: toRpcError(err) });
  }
}

if (import.meta.main) {
  const root = process.env.WORKBENCH_PROJECT_ROOT;
  if (!root) {
    console.error("WORKBENCH_PROJECT_ROOT is required");
    process.exit(2);
  }
  const handlers = createHandlers(root);
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    if (!line.trim()) return;
    const out = await handleLine(line, handlers);
    if (out) process.stdout.write(out + "\n");
  });
  console.error(`[sidecar] ready, root=${path.resolve(root)}`);
}
