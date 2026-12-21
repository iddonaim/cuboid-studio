import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { TwoPassTranslationResult } from '../operators/types';

vi.mock('../demo/demoMode', () => ({
  isDemoMode: () => false,
  isPresenterFallbackMode: vi.fn(() => false),
}));
vi.mock('../demo/recorder', () => ({ isDemoRecordMode: () => false }));
vi.mock('../demo/bundle', () => ({ getDemoTranslation: vi.fn() }));
vi.mock('../../store/useTranslationLexiconStore', () => ({
  useTranslationLexiconStore: { getState: () => ({ getActiveTranslationLexicon: () => ({}) }) },
}));

import { translateMemeTwoPass } from './translateMeme';
import { getDemoTranslation } from '../demo/bundle';
import { isPresenterFallbackMode } from '../demo/demoMode';
import { useToastStore } from '../../store/useToastStore';
import { NETWORK_FALLBACK_TIMEOUT_MS } from './networkTimeout';

const CANNED_RESULT = { pass1: {}, pass2: {} } as unknown as TwoPassTranslationResult;

describe('translateMemeTwoPass — network fallback (?presenting only)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('serves the saved translation when the server times out and a match exists', async () => {
    vi.mocked(isPresenterFallbackMode).mockReturnValue(true);
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError')),
          );
        });
      }),
    );
    vi.mocked(getDemoTranslation).mockResolvedValue(CANNED_RESULT);

    const promise = translateMemeTwoPass({
      memeDescription: 'a known meme',
      locationTag: null,
      engagementLevel: 5,
      skipSiteContext: true,
    });

    await vi.advanceTimersByTimeAsync(NETWORK_FALLBACK_TIMEOUT_MS);

    await expect(promise).resolves.toBe(CANNED_RESULT);
    expect(getDemoTranslation).toHaveBeenCalledWith('a known meme');
  });

  it('throws a clear error when the server times out and nothing is saved for this meme', async () => {
    vi.mocked(isPresenterFallbackMode).mockReturnValue(true);
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError')),
          );
        });
      }),
    );
    vi.mocked(getDemoTranslation).mockRejectedValue(new Error('no canned translation'));

    const promise = translateMemeTwoPass({
      memeDescription: 'an improvised meme',
      locationTag: null,
      engagementLevel: 5,
      skipSiteContext: true,
    });
    // Prevent an unhandled-rejection warning before the assertion below awaits it.
    promise.catch(() => {});

    await vi.advanceTimersByTimeAsync(NETWORK_FALLBACK_TIMEOUT_MS);

    await expect(promise).rejects.toThrow(/nothing to fall back on/);
  });

  it('does not fall back on a real server error (server was reachable)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'boom' }), { status: 500 })),
    );

    await expect(
      translateMemeTwoPass({
        memeDescription: 'anything',
        locationTag: null,
        engagementLevel: 5,
        skipSiteContext: true,
      }),
    ).rejects.toThrow(/API error \(500\)/);
    expect(getDemoTranslation).not.toHaveBeenCalled();
  });

  it('without ?presenting, a dropped connection is a real error — no timeout, no fallback, even if a saved match exists', async () => {
    vi.mocked(isPresenterFallbackMode).mockReturnValue(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    vi.mocked(getDemoTranslation).mockResolvedValue(CANNED_RESULT);

    await expect(
      translateMemeTwoPass({
        memeDescription: 'a known meme',
        locationTag: null,
        engagementLevel: 5,
        skipSiteContext: true,
      }),
    ).rejects.toThrow('Failed to fetch');
    expect(getDemoTranslation).not.toHaveBeenCalled();
  });
});

describe('translateMemeTwoPass — OpenRouter out of credit', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(isPresenterFallbackMode).mockReturnValue(false);
    useToastStore.setState({ toasts: [] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const request = { memeDescription: 'm', locationTag: null, engagementLevel: 50, site_context: null };

  it('shows one notice for a parallel batch served by the fallback', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify(CANNED_RESULT), { headers: { 'X-Gateway-Fallback': 'anthropic' } })));
    await Promise.all(Array.from({ length: 6 }, () => translateMemeTwoPass(request)));
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it('surfaces the plain server message without the JSON wrapper', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ error: 'OpenRouter is out of credit. Add credits.' }), { status: 500 })));
    await expect(translateMemeTwoPass(request)).rejects.toThrow(/^OpenRouter is out of credit\. Add credits\.$/);
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });
});
