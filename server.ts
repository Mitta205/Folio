import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

interface ServerOpenRouterModel {
  id: string;
  label: string;
  provider: string;
  badge?: string;
  recommended?: boolean;
  contextLength?: number;
  promptPricePerMillion?: number;
}

const CURATED_RECOMMENDED_MODELS: ServerOpenRouterModel[] = [
  {
    id: 'deepseek/deepseek-v4.1-flash',
    label: 'DeepSeek V4.1 Flash',
    provider: 'DeepSeek',
    badge: 'Most Used',
    recommended: true,
  },
  {
    id: 'anthropic/claude-sonnet-5.5',
    label: 'Claude Sonnet 5.5',
    provider: 'Anthropic',
    badge: 'Top Editor',
    recommended: true,
  },
  {
    id: 'openai/gpt-6.2-sol',
    label: 'GPT-6.2 Sol',
    provider: 'OpenAI',
    badge: 'Popular',
    recommended: true,
  },
  {
    id: 'google/gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    provider: 'Google',
    badge: 'Long PDFs',
    recommended: true,
  },
  {
    id: 'qwen/qwen3.8-max-prime',
    label: 'Qwen3.8 Max Prime',
    provider: 'Qwen',
    badge: 'Multilingual',
    recommended: true,
  },
  {
    id: 'anthropic/claude-opus-5.5',
    label: 'Claude Opus 5.5',
    provider: 'Anthropic',
    badge: 'Reasoning',
    recommended: true,
  },
  {
    id: 'openai/gpt-6.2-astra',
    label: 'GPT-6.2 Astra',
    provider: 'OpenAI',
    badge: 'Flagship',
    recommended: true,
  },
  {
    id: 'deepseek/deepseek-v4-pro-0813',
    label: 'DeepSeek V4 Pro',
    provider: 'DeepSeek',
    badge: 'Complex Edits',
    recommended: true,
  },
  {
    id: 'anthropic/claude-haiku-5.5',
    label: 'Claude Haiku 5.5',
    provider: 'Anthropic',
    badge: 'Ultra-Fast',
    recommended: true,
  },
  {
    id: 'qwen/qwen3.8-flash',
    label: 'Qwen3.8 Flash',
    provider: 'Qwen',
    badge: 'Low Cost',
    recommended: true,
  },
  {
    id: 'openrouter/auto',
    label: 'OpenRouter Auto',
    provider: 'OpenRouter',
    badge: 'Auto Router',
    recommended: true,
  },
];

const DEFAULT_OPENROUTER_MODEL = CURATED_RECOMMENDED_MODELS[0].id;
const OPENROUTER_MODEL_ID_REGEX = /^[a-z0-9][a-z0-9._-]{0,63}\/[a-z0-9][a-z0-9._:-]{0,127}$/i;
const MODEL_CATALOG_TTL_MS = 30 * 60 * 1000;

let openRouterCatalogCache: {
  fetchedAt: number;
  recommended: ServerOpenRouterModel[];
  all: ServerOpenRouterModel[];
} | null = null;

function formatProviderName(slug: string): string {
  const prefix = slug.split('/')[0] || '';
  const map: Record<string, string> = {
    deepseek: 'DeepSeek',
    anthropic: 'Anthropic',
    openai: 'OpenAI',
    google: 'Google',
    qwen: 'Qwen',
    'meta-llama': 'Meta',
    mistralai: 'Mistral',
    'x-ai': 'xAI',
    openrouter: 'OpenRouter',
    cohere: 'Cohere',
    perplexity: 'Perplexity',
    moonshotai: 'Moonshot',
    'z-ai': 'Z.ai',
    minimax: 'MiniMax',
  };
  if (map[prefix]) return map[prefix];
  return prefix
    .split('-')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

function cleanModelDisplayName(rawName: string, provider: string): string {
  const cleaned = rawName.replace(new RegExp(`^${provider}\\s*:\\s*`, 'i'), '').trim();
  const colonIdx = cleaned.indexOf(': ');
  if (colonIdx > 0 && colonIdx < 24) {
    return cleaned.slice(colonIdx + 2).trim();
  }
  return cleaned || rawName;
}

async function getOpenRouterCatalog(): Promise<{
  recommended: ServerOpenRouterModel[];
  all: ServerOpenRouterModel[];
}> {
  const now = Date.now();
  if (openRouterCatalogCache && now - openRouterCatalogCache.fetchedAt < MODEL_CATALOG_TTL_MS) {
    return {
      recommended: openRouterCatalogCache.recommended,
      all: openRouterCatalogCache.all,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('https://openrouter.ai/api/v1/models', {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        name?: string;
        context_length?: number;
        pricing?: { prompt?: string };
      }>;
    };

    const liveById = new Map<string, ServerOpenRouterModel>();
    const liveList: ServerOpenRouterModel[] = [];

    for (const item of json.data || []) {
      if (!item?.id || typeof item.id !== 'string') continue;
      const id = item.id.trim();
      if (!OPENROUTER_MODEL_ID_REGEX.test(id)) continue;
      // Exclude duplicate routing suffixes like :batch, :tee, :nitro, :floor, :extended
      if (/:(batch|tee|nitro|floor|extended)$/i.test(id)) continue;

      const provider = formatProviderName(id);
      const label = cleanModelDisplayName(item.name || id, provider);
      const promptFloat = item.pricing?.prompt ? Number(item.pricing.prompt) : NaN;
      const promptPricePerMillion =
        Number.isFinite(promptFloat) && promptFloat >= 0
          ? Math.round(promptFloat * 1_000_000 * 1000) / 1000
          : undefined;

      const entry: ServerOpenRouterModel = {
        id,
        label,
        provider,
        contextLength: typeof item.context_length === 'number' ? item.context_length : undefined,
        promptPricePerMillion,
      };
      liveById.set(id, entry);
      liveList.push(entry);
    }

    const recommended: ServerOpenRouterModel[] = [];
    const recommendedIds = new Set<string>();

    for (const curated of CURATED_RECOMMENDED_MODELS) {
      const live = liveById.get(curated.id);
      if (live) {
        recommended.push({
          ...live,
          label: curated.label,
          badge: curated.badge,
          recommended: true,
        });
        recommendedIds.add(curated.id);
      } else if (curated.id === 'openrouter/auto') {
        recommended.push(curated);
        recommendedIds.add(curated.id);
      }
    }

    // If OpenRouter renamed some curated IDs in the future, always keep at least curated fallback
    const finalRecommended = recommended.length > 0 ? recommended : CURATED_RECOMMENDED_MODELS;
    const rest = liveList.filter((m) => !recommendedIds.has(m.id));
    const all = [...finalRecommended, ...rest];

    openRouterCatalogCache = { fetchedAt: now, recommended: finalRecommended, all };
    return { recommended: finalRecommended, all };
  } catch {
    if (openRouterCatalogCache) {
      return {
        recommended: openRouterCatalogCache.recommended,
        all: openRouterCatalogCache.all,
      };
    }
    return {
      recommended: CURATED_RECOMMENDED_MODELS,
      all: CURATED_RECOMMENDED_MODELS,
    };
  }
}

// Short-lived PKCE verifier store (10 minute TTL)
const pkceStore = new Map<string, { verifier: string; createdAt: number }>();

// Server-side OpenRouter OAuth session store (24 hour TTL) — raw OpenRouter keys stay strictly server-side
const openrouterSessionStore = new Map<string, { openrouterKey: string; createdAt: number }>();

const PKCE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function pruneStores(): void {
  const now = Date.now();
  for (const [k, v] of pkceStore.entries()) {
    if (now - v.createdAt > PKCE_TTL_MS) pkceStore.delete(k);
  }
  for (const [k, v] of openrouterSessionStore.entries()) {
    if (now - v.createdAt > SESSION_TTL_MS) openrouterSessionStore.delete(k);
  }
}

function getBaseAppUrl(req: Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function verifySameOriginOrBearer(req: Request): boolean {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return true;
  }
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
    return Boolean(expectedHost) && originHost === expectedHost;
  } catch {
    return false;
  }
}

function getSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies.folio_or_session || null;
}

function getConfiguredEnvOpenRouterKey(): string | null {
  const k = process.env.OPENROUTER_API_KEY?.trim();
  if (!k || k === 'MY_OPENROUTER_API_KEY') return null;
  return k;
}

function getConfiguredGeminiKey(): string | null {
  const k = process.env.GEMINI_API_KEY?.trim();
  if (!k || k === 'MY_GEMINI_API_KEY') return null;
  return k;
}

function resolveOpenRouterKey(req: Request): { key: string; source: 'oauth' | 'env' } | null {
  pruneStores();
  const token = getSessionToken(req);
  if (token) {
    const session = openrouterSessionStore.get(token);
    if (session) {
      return { key: session.openrouterKey, source: 'oauth' };
    }
  }
  const envKey = getConfiguredEnvOpenRouterKey();
  if (envKey) {
    return { key: envKey, source: 'env' };
  }
  return null;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = getConfiguredGeminiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface IncomingBlock {
  id: string;
  pageId: string;
  pageNumber: number;
  text: string;
}

interface ProposedEditOutput {
  blockId: string;
  pageId: string;
  pageNumber: number;
  reason: string;
  originalText: string;
  proposedText: string;
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  // --- Assistant Connection Status ---
  app.get('/api/assistant/status', async (req: Request, res: Response) => {
    const orAuth = resolveOpenRouterKey(req);
    const geminiReady = Boolean(getConfiguredGeminiKey());
    const baseUrl = getBaseAppUrl(req);
    const catalog = await getOpenRouterCatalog();

    res.json({
      openrouterConnected: Boolean(orAuth),
      openrouterSource: orAuth?.source || null,
      builtinReady: geminiReady,
      callbackUrl: `${baseUrl}/auth/openrouter/callback`,
      recommendedModels: catalog.recommended,
      openrouterModels: catalog.all,
    });
  });

  // --- OpenRouter OAuth PKCE: Generate Authorization URL ---
  app.get('/api/auth/openrouter/url', (req: Request, res: Response) => {
    pruneStores();
    const state = crypto.randomBytes(16).toString('hex');
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

    pkceStore.set(state, { verifier, createdAt: Date.now() });

    const baseUrl = getBaseAppUrl(req);
    const callbackUrl = `${baseUrl}/auth/openrouter/callback?state=${encodeURIComponent(state)}`;
    const authUrl =
      `https://openrouter.ai/auth?callback_url=${encodeURIComponent(callbackUrl)}` +
      `&code_challenge=${encodeURIComponent(challenge)}` +
      `&code_challenge_method=S256`;

    res.json({
      url: authUrl,
      callbackUrl: `${baseUrl}/auth/openrouter/callback`,
    });
  });

  // --- OpenRouter OAuth PKCE Callback (handles with or without trailing slash) ---
  const handleOpenRouterCallback = async (req: Request, res: Response) => {
    pruneStores();
    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';

    const sendPopupResponse = (payload: Record<string, unknown>, heading: string) => {
      const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html>
<html>
  <head><title>Folio — OpenRouter Connection</title></head>
  <body style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; padding: 24px; color: #111827;">
    <p>${heading}</p>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        }
      })();
    </script>
  </body>
</html>`);
    };

    if (!code || !state) {
      sendPopupResponse(
        { type: 'OPENROUTER_OAUTH_ERROR', error: 'Missing authorization code or state.' },
        'Authorization was cancelled or incomplete. You may close this window.'
      );
      return;
    }

    const pkceEntry = pkceStore.get(state);
    pkceStore.delete(state);
    if (!pkceEntry) {
      sendPopupResponse(
        { type: 'OPENROUTER_OAUTH_ERROR', error: 'Authorization session expired. Please try again.' },
        'Authorization session expired. Please close this window and try again.'
      );
      return;
    }

    try {
      const exchangeRes = await fetch('https://openrouter.ai/api/v1/auth/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          code_verifier: pkceEntry.verifier,
          code_challenge_method: 'S256',
        }),
      });

      const data = (await exchangeRes.json().catch(() => ({}))) as { key?: string; error?: string };
      if (!exchangeRes.ok || !data.key) {
        sendPopupResponse(
          {
            type: 'OPENROUTER_OAUTH_ERROR',
            error: data.error || 'OpenRouter rejected the authorization code.',
          },
          'Could not complete OpenRouter connection. You may close this window.'
        );
        return;
      }

      const sessionToken = crypto.randomBytes(32).toString('base64url');
      openrouterSessionStore.set(sessionToken, {
        openrouterKey: data.key,
        createdAt: Date.now(),
      });

      res.setHeader(
        'Set-Cookie',
        `folio_or_session=${encodeURIComponent(sessionToken)}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=86400`
      );

      sendPopupResponse(
        { type: 'OPENROUTER_OAUTH_SUCCESS', sessionToken },
        'OpenRouter connected. This window will close automatically.'
      );
    } catch {
      sendPopupResponse(
        { type: 'OPENROUTER_OAUTH_ERROR', error: 'Network error while exchanging OpenRouter code.' },
        'Connection error. Please close this window and try again.'
      );
    }
  };

  app.get(['/auth/openrouter/callback', '/auth/openrouter/callback/'], handleOpenRouterCallback);

  // --- Disconnect OpenRouter OAuth Session ---
  app.post('/api/auth/openrouter/disconnect', (req: Request, res: Response) => {
    if (!verifySameOriginOrBearer(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    const token = getSessionToken(req);
    if (token) {
      openrouterSessionStore.delete(token);
    }
    res.setHeader(
      'Set-Cookie',
      'folio_or_session=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0'
    );
    res.json({ ok: true });
  });

  // --- Unified PDF AI Assistant Endpoint ---
  app.post('/api/assistant/run', async (req: Request, res: Response) => {
    if (!verifySameOriginOrBearer(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    const body = req.body as {
      action?: 'summarize' | 'edit' | 'chat';
      prompt?: string;
      provider?: 'openrouter' | 'builtin';
      model?: string;
      scope?: 'selected' | 'page' | 'document';
      documentTitle?: string;
      blocks?: IncomingBlock[];
    };

    const action = body?.action;
    if (action !== 'summarize' && action !== 'edit' && action !== 'chat') {
      res.status(400).json({ error: 'Invalid assistant action.' });
      return;
    }

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 4000) : '';
    const documentTitle =
      typeof body.documentTitle === 'string' ? body.documentTitle.slice(0, 200) : 'Untitled PDF';
    const rawBlocks = Array.isArray(body.blocks) ? body.blocks : [];

    const sanitizedBlocks: IncomingBlock[] = rawBlocks
      .filter(
        (b): b is IncomingBlock =>
          Boolean(b) &&
          typeof b.id === 'string' &&
          typeof b.pageId === 'string' &&
          typeof b.text === 'string' &&
          b.text.trim().length > 0
      )
      .slice(0, 160)
      .map((b) => ({
        id: b.id,
        pageId: b.pageId,
        pageNumber: Number(b.pageNumber) || 1,
        text: b.text.slice(0, 2500),
      }));

    if (sanitizedBlocks.length === 0) {
      res.status(400).json({ error: 'No text blocks found in the selected scope.' });
      return;
    }

    const blockMap = new Map<string, IncomingBlock>();
    sanitizedBlocks.forEach((b) => blockMap.set(b.id, b));

    const formattedContext = sanitizedBlocks
      .map((b) => `[BlockID: ${b.id} | Page ${b.pageNumber}]\n${b.text}`)
      .join('\n\n');

    const wantsStructuredEdits = action === 'edit' || action === 'chat';

    const systemInstruction =
      action === 'summarize'
        ? `You are a precision PDF document analyst inside Folio PDF Studio.
Summarize the provided PDF text accurately and concisely in plain, well-structured prose.
Include:
1. Executive Overview (2-3 crisp sentences)
2. Key Points & Details (clear bullet points referencing Page numbers where helpful)
3. Notable Figures, Dates, or Action Items (if present in the document)
Only state facts present in the document text.`
        : `You are a precision PDF copy-editor and document assistant inside Folio PDF Studio.
You receive extracted PDF text blocks tagged with [BlockID: ... | Page N].
Always return a valid JSON object with exactly two fields:
- "reply": A concise, helpful response explaining your answer or edits (plain text, no raw HTML).
- "edits": An array of proposed block text replacements. Each item must have:
  - "blockId": exact BlockID from the provided context
  - "reason": brief 5-12 word reason for the edit
  - "proposedText": the complete revised text for that block (preserving appropriate length for PDF layout unless asked to expand/shorten)
If the user is only asking a question or summary without requesting edits, return "edits": [].
Never invent blockIds that were not provided in the context. Only include blocks whose text actually changes.`;

    const userPrompt =
      action === 'summarize'
        ? `Document: "${documentTitle}"\nScope: ${body.scope || 'document'}\nInstruction: ${
            prompt || 'Summarize the key content of this PDF clearly.'
          }\n\n--- PDF CONTENT ---\n${formattedContext}`
        : `Document: "${documentTitle}"\nScope: ${body.scope || 'selected'}\nUser Request: ${
            prompt || 'Improve clarity, grammar, and conciseness while keeping the same tone.'
          }\n\n--- PDF BLOCKS ---\n${formattedContext}`;

    const requestedProvider = body.provider === 'openrouter' ? 'openrouter' : 'builtin';
    const orAuth = resolveOpenRouterKey(req);

    try {
      // --- ROUTE A: OPENROUTER ---
      if (requestedProvider === 'openrouter') {
        if (!orAuth) {
          res.status(401).json({
            error: 'OpenRouter is not connected. Click "Connect OpenRouter" or switch to the Built-in Assistant.',
          });
          return;
        }

        const requestedModel = typeof body.model === 'string' ? body.model.trim() : '';
        const chosenModel =
          requestedModel && OPENROUTER_MODEL_ID_REGEX.test(requestedModel)
            ? requestedModel
            : DEFAULT_OPENROUTER_MODEL;

        const orPayload: Record<string, unknown> = {
          model: chosenModel,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userPrompt },
          ],
        };
        if (wantsStructuredEdits) {
          orPayload.response_format = { type: 'json_object' };
        }

        const orRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${orAuth.key}`,
            'HTTP-Referer': getBaseAppUrl(req),
            'X-Title': 'Folio PDF Studio',
          },
          body: JSON.stringify(orPayload),
        });

        const orJson = (await orRes.json().catch(() => ({}))) as {
          choices?: Array<{ message?: { content?: string } }>;
          error?: { message?: string };
        };

        if (!orRes.ok) {
          res.status(orRes.status).json({
            error: orJson.error?.message || `OpenRouter request failed (${orRes.status}).`,
          });
          return;
        }

        const rawText = orJson.choices?.[0]?.message?.content?.trim() || '';
        if (!wantsStructuredEdits) {
          res.json({
            providerUsed: 'openrouter',
            modelUsed: chosenModel,
            reply: rawText,
            edits: [],
          });
          return;
        }

        const parsed = extractJsonObject(rawText);
        const reply =
          typeof parsed?.reply === 'string' && parsed.reply.trim()
            ? parsed.reply.trim()
            : rawText || 'Here are the suggested revisions.';
        const rawEdits = Array.isArray(parsed?.edits) ? parsed.edits : [];
        const edits: ProposedEditOutput[] = [];

        for (const item of rawEdits) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const blockId = typeof rec.blockId === 'string' ? rec.blockId : '';
          const proposedText = typeof rec.proposedText === 'string' ? rec.proposedText.trim() : '';
          const reason = typeof rec.reason === 'string' ? rec.reason.trim() : 'Suggested revision';
          const sourceBlock = blockMap.get(blockId);
          if (!sourceBlock || !proposedText || proposedText === sourceBlock.text.trim()) continue;
          edits.push({
            blockId: sourceBlock.id,
            pageId: sourceBlock.pageId,
            pageNumber: sourceBlock.pageNumber,
            reason,
            originalText: sourceBlock.text,
            proposedText,
          });
        }

        res.json({
          providerUsed: 'openrouter',
          modelUsed: chosenModel,
          reply,
          edits,
        });
        return;
      }

      // --- ROUTE B: BUILT-IN FALLBACK (GEMINI 4 HYDROGEN) ---
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Built-in assistant key is not available. Connect your OpenRouter account or configure GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }

      const model = 'gemini-4-hydrogen';

      if (!wantsStructuredEdits) {
        const response = await ai.models.generateContent({
          model,
          contents: userPrompt,
          config: { systemInstruction },
        });
        res.json({
          providerUsed: 'builtin',
          modelUsed: model,
          reply: (response.text || '').trim(),
          edits: [],
        });
        return;
      }

      const response = await ai.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: {
                type: Type.STRING,
                description: 'Concise explanation of the answer or proposed edits.',
              },
              edits: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    blockId: { type: Type.STRING },
                    reason: { type: Type.STRING },
                    proposedText: { type: Type.STRING },
                  },
                  required: ['blockId', 'reason', 'proposedText'],
                },
              },
            },
            required: ['reply', 'edits'],
          },
        },
      });

      const rawText = (response.text || '').trim();
      const parsed = extractJsonObject(rawText);
      const reply =
        typeof parsed?.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim()
          : 'Review the proposed edits below.';
      const rawEdits = Array.isArray(parsed?.edits) ? parsed.edits : [];
      const edits: ProposedEditOutput[] = [];

      for (const item of rawEdits) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const blockId = typeof rec.blockId === 'string' ? rec.blockId : '';
        const proposedText = typeof rec.proposedText === 'string' ? rec.proposedText.trim() : '';
        const reason = typeof rec.reason === 'string' ? rec.reason.trim() : 'Suggested revision';
        const sourceBlock = blockMap.get(blockId);
        if (!sourceBlock || !proposedText || proposedText === sourceBlock.text.trim()) continue;
        edits.push({
          blockId: sourceBlock.id,
          pageId: sourceBlock.pageId,
          pageNumber: sourceBlock.pageNumber,
          reason,
          originalText: sourceBlock.text,
          proposedText,
        });
      }

      res.json({
        providerUsed: 'builtin',
        modelUsed: model,
        reply,
        edits,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Assistant request failed unexpectedly.';
      res.status(500).json({ error: message });
    }
  });

  // --- AI Missing-Glyph Vector Synthesis Endpoint (OpenRouter + Built-in Fallback) ---
  app.post('/api/assistant/synthesize-glyphs', async (req: Request, res: Response) => {
    if (!verifySameOriginOrBearer(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }

    const body = req.body as {
      provider?: 'openrouter' | 'builtin';
      model?: string;
      fontName?: string;
      targetStyle?: 'regular' | 'bold' | 'italic' | 'boldItalic';
      referenceStyle?: 'regular' | 'bold' | 'italic' | 'boldItalic';
      targetStemWidth?: number;
      descriptor?: {
        isSerif?: boolean;
        isMonospace?: boolean;
        isScript?: boolean;
        isItalic?: boolean;
        fontWeight?: number;
      };
      metrics?: {
        unitsPerEm?: number;
        ascender?: number;
        descender?: number;
        capHeight?: number;
        xHeight?: number;
        avgAdvanceWidth?: number;
      };
      referenceGlyphs?: Array<{ char?: string; advanceWidth?: number; path?: string }>;
      missingChars?: string[];
    };

    const fontName =
      typeof body?.fontName === 'string' && body.fontName.trim()
        ? body.fontName.trim().slice(0, 120)
        : 'CustomFont';

    const targetStyle =
      body?.targetStyle === 'bold' ||
      body?.targetStyle === 'italic' ||
      body?.targetStyle === 'boldItalic'
        ? body.targetStyle
        : 'regular';

    const referenceStyle =
      body?.referenceStyle === 'bold' ||
      body?.referenceStyle === 'italic' ||
      body?.referenceStyle === 'boldItalic'
        ? body.referenceStyle
        : 'regular';

    const targetStemWidth =
      typeof body?.targetStemWidth === 'number' && Number.isFinite(body.targetStemWidth)
        ? Math.max(50, Math.min(180, Math.round(body.targetStemWidth)))
        : targetStyle === 'bold' || targetStyle === 'boldItalic'
        ? 135
        : 86;

    const missingChars = Array.isArray(body?.missingChars)
      ? Array.from(
          new Set(
            body.missingChars
              .filter((c): c is string => typeof c === 'string' && c.length === 1)
              .filter((c) => c.charCodeAt(0) >= 33 && c.charCodeAt(0) <= 126)
          )
        ).slice(0, 24)
      : [];

    if (missingChars.length === 0) {
      res.status(400).json({ error: 'No valid missing characters provided.' });
      return;
    }

    const referenceGlyphs = Array.isArray(body?.referenceGlyphs)
      ? body.referenceGlyphs
          .filter(
            (g): g is { char: string; advanceWidth: number; path: string } =>
              Boolean(g) &&
              typeof g.char === 'string' &&
              g.char.length === 1 &&
              typeof g.path === 'string' &&
              g.path.trim().length > 4
          )
          .slice(0, 12)
          .map((g) => ({
            char: g.char,
            advanceWidth: Math.max(160, Math.min(1300, Math.round(Number(g.advanceWidth) || 560))),
            path: g.path.slice(0, 1200),
          }))
      : [];

    const m = body?.metrics || {};
    const ascender = Math.max(650, Math.min(950, Math.round(Number(m.ascender) || 800)));
    const descender = Math.min(-120, Math.max(-350, Math.round(Number(m.descender) || -200)));
    const capHeight = Math.max(550, Math.min(820, Math.round(Number(m.capHeight) || 700)));
    const xHeight = Math.max(380, Math.min(620, Math.round(Number(m.xHeight) || 510)));
    const avgAdvanceWidth = Math.max(
      260,
      Math.min(1000, Math.round(Number(m.avgAdvanceWidth) || 560))
    );

    const styleNotes: string[] = [];
    if (body?.descriptor?.isSerif) styleNotes.push('serif');
    else if (body?.descriptor?.isMonospace) styleNotes.push('monospace');
    else if (body?.descriptor?.isScript) styleNotes.push('script/handwritten');
    else styleNotes.push('sans-serif');

    const targetStyleLabel =
      targetStyle === 'regular'
        ? 'Standard Regular (Unformatted: weight 400, strictly upright 0 deg slant, NOT bold, NOT italic)'
        : targetStyle === 'bold'
        ? 'Bold (weight 700, strictly upright 0 deg slant, NOT italic)'
        : targetStyle === 'italic'
        ? 'Italic (weight 400, regular non-bold stroke thickness, slanted ~10-12 deg)'
        : 'Bold Italic (weight 700, slanted ~10-12 deg)';

    styleNotes.push(targetStyleLabel);

    const referenceNormalizationRule =
      referenceGlyphs.length === 0
        ? `No embedded reference vectors available. Design clean, harmonious ${targetStyleLabel} contours with uniform vertical stem thickness of ~${targetStemWidth} units across EVERY glyph.`
        : referenceStyle !== targetStyle
        ? `IMPORTANT STYLE NORMALIZATION: The extracted PDF reference glyphs below come from a "${referenceStyle}" subset in the PDF, NOT "${targetStyle}". Preserve the typeface's design DNA (proportions, aperture, serifs/terminals, curves), but NORMALIZE EVERY synthesized glyph strictly to ${targetStyleLabel} with a UNIFORM vertical stem width of ~${targetStemWidth} units (do NOT copy bold heaviness or italic slant if targeting Standard Regular!).`
        : `All extracted reference glyphs below are verified "${referenceStyle}" glyphs from the PDF. Match their exact vertical stem thickness (~${targetStemWidth} units), stroke contrast, corner geometry, terminals, and sidebearings uniformly across EVERY glyph. NEVER mix bold and regular stroke weights.`;

    const referenceBlock =
      referenceGlyphs.length > 0
        ? referenceGlyphs
            .map((g) => `Char "${g.char}" (advanceWidth=${g.advanceWidth}): ${g.path}`)
            .join('\n')
        : 'No embedded reference vectors available - design clean, harmonious contours matching the font name and classification.';

    const systemInstruction = `You are a master OpenType typeface designer synthesizing vector glyph outlines.
Coordinate system & formatting rules (CRITICAL):
- unitsPerEm = 1000. Y-axis points UPWARD!
- Baseline is y = 0.
- Uppercase letters sit from y = 0 up to y = ${capHeight} (round overshoot -12 to ${capHeight + 12}).
- Lowercase x-height is y = ${xHeight}, ascenders reach y = ${ascender - 60}, descenders drop to y = ${descender}.
- TARGET FORMATTING STYLE: ${targetStyleLabel}.
- STRICT WEIGHT CONSISTENCY: Maintain ONE consistent vertical stem thickness of ~${targetStemWidth} units (+/- 8 units) across ALL uppercase letters, lowercase letters, digits, and signs. NEVER output bold/thick strokes on some characters and thin/regular strokes on others.
- ${referenceNormalizationRule}
- Every glyph MUST be a CLOSED FILLED OUTLINE (never single-stroke skeleton lines!) using ONLY commands: M x y, L x y, Q cx cy x y, C c1x c1y c2x c2y x y, Z.
- For letters with enclosed holes/counters (like B, D, O, P, Q, R, a, b, d, e, g, o, p, q, 0, 4, 6, 8, 9, @, %, &), include BOTH outer contour (Z) AND inner counter contour (Z) with opposite winding direction so counters render transparently.
- Return ONLY a valid JSON object:
  { "glyphs": [ { "char": "X", "advanceWidth": 560, "path": "M... Z" } ] }
- Include EVERY requested character exactly once.`;

    const userPrompt = `Font Name: "${fontName}"
Target Formatting Style: ${targetStyleLabel}
Target Vertical Stem Thickness: ~${targetStemWidth} units (out of 1000 UPM)
Classification: ${styleNotes.join(', ')}
Metrics: unitsPerEm=1000, ascender=${ascender}, descender=${descender}, capHeight=${capHeight}, xHeight=${xHeight}, avgAdvanceWidth=${avgAdvanceWidth}

Extracted Reference Glyphs from PDF (detected source style: ${referenceStyle}):
${referenceBlock}

Synthesize matching, uniform-weight ${targetStyleLabel} filled vector glyph outlines for these ${missingChars.length} missing characters:
${missingChars.map((c) => JSON.stringify(c)).join(', ')}`;

    const sanitizeSynthesizedGlyphs = (
      rawList: unknown
    ): Array<{ char: string; advanceWidth: number; path: string }> => {
      if (!Array.isArray(rawList)) return [];
      const wanted = new Set(missingChars);
      const out: Array<{ char: string; advanceWidth: number; path: string }> = [];
      const seen = new Set<string>();

      for (const item of rawList) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const ch = typeof rec.char === 'string' ? rec.char : '';
        if (!wanted.has(ch) || seen.has(ch)) continue;
        const rawPath = typeof rec.path === 'string' ? rec.path.trim() : '';
        // Strip any disallowed SVG commands/characters strictly
        const safePath = rawPath.replace(/[^MLQCZmlqcz0-9.,\-+\s]/g, ' ').replace(/\s+/g, ' ').trim();
        if (!safePath || !/[Mm]/.test(safePath) || safePath.length < 8) continue;
        const adv = Math.max(
          160,
          Math.min(1300, Math.round(Number(rec.advanceWidth) || avgAdvanceWidth))
        );
        seen.add(ch);
        out.push({ char: ch, advanceWidth: adv, path: safePath });
      }
      return out;
    };

    const requestedProvider = body.provider === 'openrouter' ? 'openrouter' : 'builtin';
    const orAuth = resolveOpenRouterKey(req);

    try {
      if (requestedProvider === 'openrouter') {
        if (!orAuth) {
          res.status(401).json({
            error:
              'OpenRouter is not connected. Click "Connect OpenRouter" or switch to the Built-in Model.',
          });
          return;
        }

        const requestedModel = typeof body.model === 'string' ? body.model.trim() : '';
        const chosenModel =
          requestedModel && OPENROUTER_MODEL_ID_REGEX.test(requestedModel)
            ? requestedModel
            : 'anthropic/claude-sonnet-5.5';

        const safeReferer = getBaseAppUrl(req).replace(/[^\x20-\x7E]/g, '');

        const orRes = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${orAuth.key}`,
            'HTTP-Referer': safeReferer,
            'X-Title': 'Folio PDF Studio - Font Forge',
          },
          body: JSON.stringify({
            model: chosenModel,
            temperature: 0.2,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: userPrompt },
            ],
          }),
        });

        const orJson = (await orRes.json().catch(() => ({}))) as {
          choices?: Array<{ message?: { content?: string } }>;
          error?: { message?: string };
        };

        if (!orRes.ok) {
          res.status(orRes.status).json({
            error: orJson.error?.message || `OpenRouter request failed (${orRes.status}).`,
          });
          return;
        }

        const rawText = orJson.choices?.[0]?.message?.content?.trim() || '';
        const parsed = extractJsonObject(rawText);
        const glyphs = sanitizeSynthesizedGlyphs(parsed?.glyphs);

        res.json({
          providerUsed: 'openrouter',
          modelUsed: chosenModel,
          glyphs,
        });
        return;
      }

      // Built-in fallback (Gemini 4 Hydrogen)
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Built-in model is not available. Connect your OpenRouter account to synthesize missing glyphs.',
        });
        return;
      }

      const model = 'gemini-4-hydrogen';
      const response = await ai.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          systemInstruction,
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              glyphs: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    char: { type: Type.STRING },
                    advanceWidth: { type: Type.NUMBER },
                    path: { type: Type.STRING },
                  },
                  required: ['char', 'advanceWidth', 'path'],
                },
              },
            },
            required: ['glyphs'],
          },
        },
      });

      const rawText = (response.text || '').trim();
      const parsed = extractJsonObject(rawText);
      const glyphs = sanitizeSynthesizedGlyphs(parsed?.glyphs);

      res.json({
        providerUsed: 'builtin',
        modelUsed: model,
        glyphs,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Glyph synthesis request failed unexpectedly.';
      res.status(500).json({ error: message });
    }
  });

  // --- Mount Vite Dev Middleware or Production Static Assets ---
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Folio PDF Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
