/**
 * Smith data grants: a page reads chats, drafts, drawings, feed or projects only through an
 * approval for that dataset, never wider than the approval, and transcripts only with their own.
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { PageActionGrant, PageActionRequest, PageConfig, PageRenderLease } from '@craft-agent/core';
import { PageActionBroker, type PageActionExecutors } from './action-bridge.ts';
import { effectiveSmithQuery, PAGE_SMITH_MAX_LIMIT } from './smith-data.ts';
import { PageActionGrantSchema } from './validation.ts';

const DIGEST = 'a'.repeat(64);

describe('pages/smith-data', () => {
  let dir: string;
  let audit: string;
  const now = 1_000_000;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'page-smith-data-'));
    audit = join(dir, 'page-actions.jsonl');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const grant = (action: PageActionGrant['action'], id = 'grant_smith001'): PageActionGrant =>
    ({ id, action, contentDigest: DIGEST, createdAt: now, expiresAt: now + 60_000 });
  const page = (grants: PageActionGrant[]): PageConfig => ({
    schemaVersion: 1, id: 'page_1', slug: 'board', name: 'Board', kind: 'interactive',
    createdAt: 1, updatedAt: 1, contentDigest: DIGEST, grants,
  });
  const request = (lease: PageRenderLease, invocation: PageActionRequest['invocation'], grantId = 'grant_smith001'): PageActionRequest =>
    ({ requestId: `r_${Math.random().toString(36).slice(2)}`, pageSlug: 'board', leaseId: lease.leaseId, nonce: lease.nonce, grantId, invocation });

  function setup(grants: PageActionGrant[]) {
    const calls: Array<Parameters<NonNullable<PageActionExecutors['executeSmith']>>[0]> = [];
    const broker = new PageActionBroker({
      executors: { executeSmith: async inv => { calls.push(inv); return { dataset: inv.dataset, items: [], truncated: false }; } },
      auditLogPath: audit,
      now: () => now,
    });
    const lease = broker.createLease({ pageSlug: 'board', contentDigest: DIGEST });
    return { broker, lease, calls, config: page(grants) };
  }

  it('reads a granted dataset, with the limit clamped and unknown query keys dropped', async () => {
    const { broker, lease, calls, config } = setup([grant({ kind: 'smith', dataset: 'drafts' })]);
    const result = await broker.executeAction(config, request(lease, {
      kind: 'smith', dataset: 'drafts', op: 'list',
      query: { limit: 10_000, starred: true, search: '  ridge ', ...({ hostPath: '/etc' } as object) },
    }));
    expect(result.ok).toBe(true);
    expect(calls).toEqual([{ dataset: 'drafts', op: 'list', query: { limit: PAGE_SMITH_MAX_LIMIT, starred: true, search: 'ridge' } }]);
  });

  it('refuses another dataset than the approval names', async () => {
    const { broker, lease, calls, config } = setup([grant({ kind: 'smith', dataset: 'chats' })]);
    const result = await broker.executeAction(config, request(lease, { kind: 'smith', dataset: 'drafts', op: 'list' }));
    expect(result.ok).toBe(false);
    expect(result.error).toContain('grant-mismatch');
    expect(calls).toHaveLength(0);
  });

  it('a chats approval never reads transcripts; transcripts need their own, one chat at a time', async () => {
    const chatsOnly = setup([grant({ kind: 'smith', dataset: 'chats' })]);
    expect((await chatsOnly.broker.executeAction(chatsOnly.config, request(chatsOnly.lease, { kind: 'smith', dataset: 'transcripts', op: 'get', id: 'c1' }))).ok).toBe(false);

    const withTranscripts = setup([grant({ kind: 'smith', dataset: 'transcripts' })]);
    const list = await withTranscripts.broker.executeAction(withTranscripts.config, request(withTranscripts.lease, { kind: 'smith', dataset: 'transcripts', op: 'list' }));
    expect(list.ok).toBe(false);
    const one = await withTranscripts.broker.executeAction(withTranscripts.config, request(withTranscripts.lease, { kind: 'smith', dataset: 'transcripts', op: 'get', id: 'c1' }));
    expect(one.ok).toBe(true);
    expect(withTranscripts.calls[0]).toMatchObject({ dataset: 'transcripts', op: 'get', id: 'c1' });
  });

  it('a project-scoped approval forces its project and refuses any other', async () => {
    const { broker, lease, calls, config } = setup([grant({ kind: 'smith', dataset: 'chats', projectId: 'trail' })]);
    expect((await broker.executeAction(config, request(lease, { kind: 'smith', dataset: 'chats', op: 'list' }))).ok).toBe(true);
    expect(calls[0]!.query.projectId).toBe('trail');
    const other = await broker.executeAction(config, request(lease, { kind: 'smith', dataset: 'chats', op: 'list', query: { projectId: 'tax' } }));
    expect(other.ok).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it('a get needs an id', async () => {
    const { broker, lease, config } = setup([grant({ kind: 'smith', dataset: 'drawings' })]);
    expect((await broker.executeAction(config, request(lease, { kind: 'smith', dataset: 'drawings', op: 'get' }))).ok).toBe(false);
  });

  it('keeps search text out of the audit log', async () => {
    const { broker, lease, config } = setup([grant({ kind: 'smith', dataset: 'feed' })]);
    await broker.executeAction(config, request(lease, { kind: 'smith', dataset: 'feed', op: 'list', query: { search: 'my diagnosis' } }));
    await new Promise(r => setTimeout(r, 20));
    const log = existsSync(audit) ? readFileSync(audit, 'utf-8') : '';
    expect(log).toContain('"dataset":"feed"');
    expect(log).not.toContain('diagnosis');
  });

  it('only chats, transcripts and projects can be narrowed to a project', () => {
    const base = { id: 'g', contentDigest: DIGEST, createdAt: 1, expiresAt: 2 };
    expect(PageActionGrantSchema.safeParse({ ...base, action: { kind: 'smith', dataset: 'chats', projectId: 'p' } }).success).toBe(true);
    expect(PageActionGrantSchema.safeParse({ ...base, action: { kind: 'smith', dataset: 'drafts', projectId: 'p' } }).success).toBe(false);
    expect(PageActionGrantSchema.safeParse({ ...base, action: { kind: 'smith', dataset: 'secrets' } }).success).toBe(false);
  });

  it('the effective query keeps defaults sane', () => {
    expect(effectiveSmithQuery({ kind: 'smith', dataset: 'chats' }, undefined)).toEqual({ limit: 50 });
    expect(effectiveSmithQuery({ kind: 'smith', dataset: 'chats' }, { limit: -3 })).toEqual({ limit: 1 });
  });
});
