import { httpRouter } from 'convex/server';
import { internal } from './_generated/api';
import { httpAction } from './_generated/server';

const http = httpRouter();

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

http.route({
  path: '/telegram-webhook',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    const expectedSecret = (proc?.env?.TELEGRAM_WEBHOOK_SECRET ?? '').trim();
    // Without a secret anyone could post fake Telegram updates, so refuse instead of trusting.
    if (!expectedSecret) return new Response('Webhook not configured', { status: 503 });
    const got = (request.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? '').trim();
    if (!constantTimeEqual(got, expectedSecret)) {
      return new Response('Unauthorized', { status: 401 });
    }

    let update: unknown;
    try {
      update = await request.json();
    } catch {
      return new Response('Bad JSON', { status: 400 });
    }

    await ctx.runAction(internal.bot.handleTelegramUpdate, { update });
    return new Response('ok', { status: 200 });
  }),
});

export default http;
