/**
 * Response header set by api/translate-meme.ts when OpenRouter was out of
 * credit and the request was served by Anthropic directly instead. Shared by
 * the server (sets it) and the client (shows a notice).
 */
export const GATEWAY_FALLBACK_HEADER = 'X-Gateway-Fallback';
