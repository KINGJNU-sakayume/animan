import { it, expect, vi } from 'vitest';
import { syntheticSeries } from '../test/fixtures';
import { getHubState, runInboxSync } from './hub';
import { PROGRESS_KEY } from '../lib/progress/store';
import * as catalog from '../lib/catalog';

it('does not acknowledge memory-only progress, then persists it before retrying the receipt', async () => {
  const key = 'claude:mcp-' + 'a'.repeat(40);
  const proposal = { key, status: 'approved', candidate: {
    schema_version: 1, candidate_type: 'media_progress', source: 'claude', idempotency_key: key.slice(7),
    created_at: '2026-11-02T01:00:00Z', payload: { title: '테스트 작품', kind: 'episode', up_to: 1 },
  } };
  let sent = 0;
  localStorage.clear();
  localStorage.setItem('animan.lifehub.tokens.v1', JSON.stringify({
    access_token: 'mock', refresh_token: 'mock', access_expires_at: Date.now() + 3600000,
  }));
  vi.spyOn(catalog, 'getCatalog').mockReturnValue([{ ...syntheticSeries(), isDraft: false, overridesBundled: false }]);
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/receipts')) sent++;
    return Response.json(url.includes('/candidates') ? { candidates: sent ? [] : [proposal] } : { ok: true });
  });
  const put = Storage.prototype.setItem;
  const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
    if (k === PROGRESS_KEY) throw new Error('QuotaExceededError');
    put.call(this, k, v);
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await runInboxSync();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(sent).toBe(0);
    expect(getHubState().proposals.map(p => p.key)).toContain(key);
    blocked.mockRestore();
    await runInboxSync();
    expect(localStorage.getItem(PROGRESS_KEY)).toContain('ep-1');
    expect(sent).toBe(1);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  }
});
