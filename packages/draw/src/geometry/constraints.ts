/**
 * Constraints and size limits, the way Figma does them.
 *
 * Constraints say how a freely placed layer follows its frame when the frame
 * changes size: pinned to the left (the default), the right, both sides
 * (it stretches), the centre, or scaled with it. Auto-layout children in the
 * flow ignore them, because the layout places them. They also decide the CSS
 * an HTML export gets, so a frame exported as a page responds the same way.
 *
 * Limits (min and max width and height) clamp whatever sets a size: a handle
 * drag, auto layout's fill and hug, and the CSS.
 */

import type { Constraints, DrawNode, HConstraint, SizeLimits, VConstraint } from '../model/types.ts';

const round = (n: number) => Math.round(n * 1000) / 1000;

export const DEFAULT_CONSTRAINTS: Constraints = { h: 'left', v: 'top' };

export function constraintsOf(node: DrawNode): Constraints {
  return node.constraints ?? DEFAULT_CONSTRAINTS;
}

/** One axis: the child's start and size after its frame's size went from `before` to `after` */
function follow(kind: HConstraint | VConstraint, start: number, size: number, before: number, after: number): [number, number] {
  const delta = after - before;
  switch (kind) {
    case 'right':
    case 'bottom':
      return [start + delta, size];
    case 'left-right':
    case 'top-bottom':
      return [start, Math.max(1, size + delta)];
    case 'center':
      return [start + delta / 2, size];
    case 'scale': {
      const k = before > 0 ? after / before : 1;
      return [start * k, Math.max(1, size * k)];
    }
    default:
      return [start, size];
  }
}

/** Where a child goes, and how big it is, after its frame resized */
export function constrainedBox(
  child: Pick<DrawNode, 'x' | 'y' | 'width' | 'height' | 'constraints' | 'limits'>,
  before: { width: number; height: number },
  after: { width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  const c = child.constraints ?? DEFAULT_CONSTRAINTS;
  let [x, width] = follow(c.h, child.x, child.width, before.width, after.width);
  let [y, height] = follow(c.v, child.y, child.height, before.height, after.height);
  // A stretched child that hits a limit stays pinned to the left (or top) side it started from
  const w = clampTo(child.limits, 'width', width);
  const h = clampTo(child.limits, 'height', height);
  if (c.h === 'center') x += (width - w) / 2;
  width = w;
  if (c.v === 'center') y += (height - h) / 2;
  height = h;
  return { x: round(x), y: round(y), width: round(width), height: round(height) };
}

/** A size kept within a layer's limits */
export function clampTo(limits: SizeLimits | undefined, axis: 'width' | 'height', value: number): number {
  if (!limits) return value;
  const min = axis === 'width' ? limits.minWidth : limits.minHeight;
  const max = axis === 'width' ? limits.maxWidth : limits.maxHeight;
  let v = value;
  if (max !== undefined) v = Math.min(v, max);
  if (min !== undefined) v = Math.max(v, min);
  return v;
}

export function hasLimits(limits: SizeLimits | undefined): boolean {
  return !!limits && Object.values(limits).some(v => v !== undefined);
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`;
const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;

/**
 * The CSS that places an absolutely positioned child inside its frame so it
 * follows the frame the way its constraints say. `frame` is the parent's size.
 */
export function constraintCss(
  node: Pick<DrawNode, 'x' | 'y' | 'width' | 'height' | 'constraints'>,
  frame: { width: number; height: number },
  hug: { w: boolean; h: boolean } = { w: false, h: false },
): Record<string, string | undefined> {
  const c = node.constraints ?? DEFAULT_CONSTRAINTS;
  const d: Record<string, string | undefined> = {};
  const axis = (kind: HConstraint | VConstraint, start: number, size: number, total: number, startProp: string, endProp: string, sizeProp: string, hugs: boolean) => {
    const sized = hugs ? undefined : px(size);
    switch (kind) {
      case 'right':
      case 'bottom':
        d[endProp] = px(total - start - size);
        d[sizeProp] = sized;
        break;
      case 'left-right':
      case 'top-bottom':
        d[startProp] = px(start);
        d[endProp] = px(total - start - size);
        break;
      case 'center':
        // The start edge keeps its distance from the frame's middle
        d[startProp] = `calc(50% ${start - total / 2 < 0 ? '-' : '+'} ${px(Math.abs(start - total / 2))})`;
        d[sizeProp] = sized;
        break;
      case 'scale':
        d[startProp] = total > 0 ? pct(start / total) : px(start);
        d[sizeProp] = hugs ? undefined : total > 0 ? pct(size / total) : px(size);
        break;
      default:
        d[startProp] = px(start);
        d[sizeProp] = sized;
    }
  };
  axis(c.h, node.x, node.width, frame.width, 'left', 'right', 'width', hug.w);
  axis(c.v, node.y, node.height, frame.height, 'top', 'bottom', 'height', hug.h);
  return d;
}

/** min-width and friends, for a layer with limits */
export function limitsCss(limits: SizeLimits | undefined): Record<string, string | undefined> {
  if (!limits) return {};
  return {
    'min-width': limits.minWidth !== undefined ? px(limits.minWidth) : undefined,
    'max-width': limits.maxWidth !== undefined ? px(limits.maxWidth) : undefined,
    'min-height': limits.minHeight !== undefined ? px(limits.minHeight) : undefined,
    'max-height': limits.maxHeight !== undefined ? px(limits.maxHeight) : undefined,
  };
}
