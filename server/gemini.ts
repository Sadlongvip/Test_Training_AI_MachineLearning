import { ApiError, GoogleGenAI } from '@google/genai';
import type { GeminiIssue, SystemConfig } from '../src/types/clinical.ts';

const DEFAULT_MODEL = 'gemini-4-hydrogen';
const RETRY_DELAY_MS = 30_000;

interface GeminiSession {
  client: GoogleGenAI;
  model: string;
}

let session: GeminiSession | undefined;
let status: SystemConfig['gemini_status'] = 'disabled';
let issue: GeminiIssue | null = null;
let retryAfter = 0;

function getModelName() {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
}

export function getGeminiConfig() {
  return {
    model: session?.model ?? getModelName(),
    use_gemini: status !== 'disabled',
    gemini_available: status === 'ready',
    gemini_status: status,
    gemini_issue: issue,
  };
}

export function reportGeminiIssue(active: GeminiSession, failure: GeminiIssue) {
  if (session !== active) return;
  status = 'unavailable';
  issue = failure;
  retryAfter = failure === 'invalid_model' || failure === 'access_denied'
    ? Infinity
    : Date.now() + RETRY_DELAY_MS;
}

export function classifyGeminiError(error: unknown, signal: AbortSignal): GeminiIssue {
  if (signal.aborted) return 'timeout';
  if (error instanceof ApiError) {
    if (error.status === 404) return 'invalid_model';
    if (error.status === 401 || error.status === 403 || error.message.includes('API_KEY_INVALID')) return 'access_denied';
  }
  return 'provider_error';
}

async function verifyModel(active: GeminiSession) {
  status = 'checking';
  issue = null;
  const signal = AbortSignal.timeout(18_000);
  try {
    const model = await active.client.models.get({ model: active.model, config: { abortSignal: signal } });
    if (session !== active) return;
    if (!model.supportedActions?.includes('generateContent')) {
      reportGeminiIssue(active, 'invalid_model');
      return;
    }
    status = 'ready';
  } catch (error) {
    reportGeminiIssue(active, classifyGeminiError(error, signal));
  }
}

export function setGeminiEnabled(enabled: boolean) {
  session = undefined;
  status = 'disabled';
  issue = null;
  if (!enabled) return;

  const key = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY' || key.length < 10) {
    status = 'unavailable';
    issue = 'missing_key';
    return;
  }
  session = {
    client: new GoogleGenAI({ apiKey: key, httpOptions: { retryOptions: { attempts: 1 } } }),
    model: getModelName(),
  };
  void verifyModel(session);
}

export function getGeminiSession() {
  if (session && status === 'unavailable' && Date.now() >= retryAfter) void verifyModel(session);
  return status === 'ready' ? session : undefined;
}
