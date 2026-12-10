import { ApiError, GoogleGenAI } from '@google/genai';
import type { GeminiIssue, SystemConfig } from '../src/types/clinical.ts';

const DEFAULT_MODEL = 'gemini-4-hydrogen';
const RETRY_DELAY_MS = 30_000;
export const GEMINI_TIMEOUT_MS = 18_000;

type GeminiClient = { models: Pick<GoogleGenAI['models'], 'get' | 'generateContent'> };

interface GeminiSession {
  client: GeminiClient;
  model: string;
}

function getModelName() {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
}

export function classifyGeminiError(error: unknown, signal: AbortSignal): GeminiIssue {
  if (signal.aborted) return 'timeout';
  if (error instanceof ApiError) {
    if (error.status === 404) return 'invalid_model';
    if (error.status === 401 || error.status === 403 || error.message.includes('API_KEY_INVALID')) return 'access_denied';
  }
  return 'provider_error';
}

export class GeminiService {
  private session: GeminiSession | undefined;
  private status: SystemConfig['gemini_status'] = 'disabled';
  private issue: GeminiIssue | null = null;
  private retryAfter = 0;

  constructor(
    private readonly createClient: (apiKey: string) => GeminiClient = (apiKey) =>
      new GoogleGenAI({ apiKey, httpOptions: { retryOptions: { attempts: 1 } } }),
    private readonly readKey = () => process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
  ) {}

  getConfig() {
    return {
      model: this.session?.model ?? getModelName(),
      use_gemini: this.status !== 'disabled',
      gemini_available: this.status === 'ready',
      gemini_status: this.status,
      gemini_issue: this.issue,
    };
  }

  reportIssue(active: GeminiSession, failure: GeminiIssue) {
    if (this.session !== active) return;
    this.status = 'unavailable';
    this.issue = failure;
    this.retryAfter = failure === 'invalid_model' || failure === 'access_denied'
      ? Infinity
      : Date.now() + RETRY_DELAY_MS;
  }

  private async verifyModel(active: GeminiSession) {
    this.status = 'checking';
    this.issue = null;
    const signal = AbortSignal.timeout(GEMINI_TIMEOUT_MS);
    try {
      const model = await active.client.models.get({ model: active.model, config: { abortSignal: signal } });
      if (this.session !== active) return;
      if (!model.supportedActions?.includes('generateContent')) {
        this.reportIssue(active, 'invalid_model');
        return;
      }
      this.status = 'ready';
    } catch (error) {
      this.reportIssue(active, classifyGeminiError(error, signal));
    }
  }

  setEnabled(enabled: boolean) {
    this.session = undefined;
    this.status = 'disabled';
    this.issue = null;
    if (!enabled) return;

    const key = this.readKey()?.trim();
    if (!key || key === 'MY_GEMINI_API_KEY' || key.length < 10) {
      this.status = 'unavailable';
      this.issue = 'missing_key';
      return;
    }
    this.session = { client: this.createClient(key), model: getModelName() };
    void this.verifyModel(this.session);
  }

  getSession() {
    if (this.session && this.status === 'unavailable' && Date.now() >= this.retryAfter) {
      void this.verifyModel(this.session);
    }
    return this.status === 'ready' ? this.session : undefined;
  }
}
