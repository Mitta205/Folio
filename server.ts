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

const OPENROUTER_MODELS = [
  { id: 'openai/gpt-4o-mini', label: 'GPT-4o mini (OpenAI)' },
  { id: 'openai/gpt-4o', label: 'GPT-4o (OpenAI)' },
  { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet' },
  { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B' },
] as const;

const ALLOWED_OPENROUTER_MODEL_IDS = new Set<string>(OPENROUTER_MODELS.map((m) => m.id));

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
  app.get('/api/assistant/status', (req: Request, res: Response) => {
    const orAuth = resolveOpenRouterKey(req);
    const geminiReady = Boolean(getConfiguredGeminiKey());
    const baseUrl = getBaseAppUrl(req);

    res.json({
      openrouterConnected: Boolean(orAuth),
      openrouterSource: orAuth?.source || null,
      builtinReady: geminiReady,
      callbackUrl: `${baseUrl}/auth/openrouter/callback`,
      openrouterModels: OPENROUTER_MODELS,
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

        const chosenModel =
          body.model && ALLOWED_OPENROUTER_MODEL_IDS.has(body.model)
            ? body.model
            : OPENROUTER_MODELS[0].id;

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
