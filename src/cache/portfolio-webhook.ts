import { after } from 'next/server';

const DEFAULT_PORTFOLIO_REVALIDATE_URL =
  'https://cigatang.xyz/api/photos/revalidate';

export interface PortfolioRevalidatePayload {
  scope?: 'all' | 'collections' | 'photos' | 'tags'
  album?: string
  photoId?: string
  tag?: string
}

let pendingMicrotask = false;
let pendingPayload: PortfolioRevalidatePayload | null = null;

const sendWebhook = async (payload: PortfolioRevalidatePayload) => {
  const secret = process.env.PORTFOLIO_REVALIDATE_SECRET?.trim();
  if (!secret) { return; }

  const webhookUrl =
    process.env.PORTFOLIO_REVALIDATE_URL?.trim() ||
    DEFAULT_PORTFOLIO_REVALIDATE_URL;

  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${secret}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });
  } catch (error) {
    console.warn('[notifyPortfolioRevalidate] webhook failed:', error);
  }
};

/**
 * Coalesces multiple revalidation calls within the same turn and dispatches
 * the portfolio cache-purge webhook non-blockingly via Next.js `after()`.
 */
export const notifyPortfolioRevalidate = (
  payload: PortfolioRevalidatePayload = { scope: 'all' },
) => {
  if (!process.env.PORTFOLIO_REVALIDATE_SECRET?.trim()) { return; }

  if (!pendingPayload) {
    pendingPayload = { ...payload };
  } else if (
    payload.scope === 'all' ||
    pendingPayload.scope !== payload.scope
  ) {
    pendingPayload = { scope: 'all' };
  }

  if (pendingMicrotask) { return; }
  pendingMicrotask = true;

  const flush = () => {
    const toSend = pendingPayload ?? { scope: 'all' };
    pendingPayload = null;
    pendingMicrotask = false;
    return sendWebhook(toSend);
  };

  try {
    after(flush);
  } catch {
    queueMicrotask(() => { void flush(); });
  }
};
