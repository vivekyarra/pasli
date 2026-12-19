/**
 * Live AWS backend client: API Gateway (HTTP API) + Cognito (phone + password)
 * + the Pasli HTTP routes. Cognito USER_PASSWORD_AUTH is called directly over
 * HTTPS with the public app-client id (no secret, no SDK needed).
 */
import { toE164 } from './names';
import {
  ApiError,
  type AlertCreatePayload,
  type AlertRecord,
  type AlertStatusResponse,
  type AshaDashboard,
  type AshaProfile,
  type FollowUpRecord,
  type LinkInfo,
  type LoginResult,
  type Outcome,
  type PasliApi,
  type ReadingPayload,
} from './types';

export interface HttpApiOptions {
  cognitoClientId?: string;
  cognitoRegion?: string;
}

export class HttpApi implements PasliApi {
  mode = 'live' as const;
  private baseUrl: string;

  constructor(baseUrl: string, private opts: HttpApiOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private async request<T>(
    path: string,
    options: { method?: string; body?: unknown; token?: string | null; timeoutMs?: number } = {},
  ): Promise<T> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), options.timeoutMs ?? 12000);
    try {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (options.token) headers.authorization = `Bearer ${options.token}`;
      const res = await fetch(this.baseUrl + path, {
        method: options.method ?? 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: ctl.signal,
      });
      const text = await res.text();
      let data: unknown = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        const d = (data ?? {}) as { error?: string; message?: string };
        const code = res.status === 401 ? 'unauthorized' : d.error ?? `http_${res.status}`;
        throw new ApiError(code, d.message ?? d.error ?? `Request failed (${res.status})`, res.status);
      }
      return data as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async login(phone: string, password: string): Promise<LoginResult> {
    const clientId = this.opts.cognitoClientId;
    // Default to the API's own region (https://<id>.execute-api.<region>.amazonaws.com).
    const fromUrl = /execute-api\.([a-z0-9-]+)\.amazonaws\.com/.exec(this.baseUrl)?.[1];
    const region = this.opts.cognitoRegion || fromUrl || 'ap-south-1';
    if (!clientId) {
      throw new ApiError('not_configured', 'Cognito client id is not configured (VITE_COGNITO_CLIENT_ID).', 500);
    }
    const res = await fetch(`https://cognito-idp.${region}.amazonaws.com/`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-amz-json-1.1',
        'x-amz-target': 'AWSCognitoIdentityProviderService.InitiateAuth',
      },
      body: JSON.stringify({
        AuthFlow: 'USER_PASSWORD_AUTH',
        ClientId: clientId,
        AuthParameters: {
          USERNAME: toE164(phone),
          PASSWORD: password,
        },
      }),
    });
    let data: {
      AuthenticationResult?: { IdToken?: string; AccessToken?: string };
      ChallengeName?: string;
      __type?: string;
      message?: string;
    } = {};
    try {
      data = await res.json();
    } catch {
      /* ignore */
    }
    const token = data.AuthenticationResult?.IdToken;
    if (!res.ok || !token) {
      throw new ApiError('invalid_credentials', data.message || data.__type || 'Sign in failed', 401);
    }
    const profile = await this.getMe(token);
    return { token, profile };
  }

  async getMe(token: string): Promise<AshaProfile> {
    return this.request<AshaProfile>('/asha/me', { token });
  }

  async link(code: string, familyId: string, consent: boolean): Promise<LinkInfo> {
    return this.request<LinkInfo>('/link', {
      method: 'POST',
      body: { code: (code || '').trim().toUpperCase(), familyId, consent },
    });
  }

  async saveReading(reading: ReadingPayload): Promise<{ id: string; s3Key?: string | null }> {
    return this.request('/readings', { method: 'POST', body: reading });
  }

  async createAlert(payload: AlertCreatePayload): Promise<{ id: string; status: 'notified_asha' }> {
    return this.request('/alerts', { method: 'POST', body: payload });
  }

  async getAlertStatus(id: string): Promise<AlertStatusResponse> {
    return this.request(`/alerts/${encodeURIComponent(id)}/status`);
  }

  async listAshaDashboard(token: string): Promise<AshaDashboard> {
    const [profile, alertsRes, followRes] = await Promise.all([
      this.getMe(token),
      this.request<{ alerts: AlertRecord[] }>('/asha/alerts', { token }),
      this.request<{ followups: FollowUpRecord[] }>('/asha/followups', { token }),
    ]);
    return {
      profile,
      alerts: alertsRes.alerts ?? [],
      followups: followRes.followups ?? [],
      now: Date.now(),
    };
  }

  async ackAlert(token: string, id: string): Promise<{ ok: true; status: 'acknowledged'; ackAt: number; ackBy: string }> {
    return this.request(`/alerts/${encodeURIComponent(id)}/ack`, { method: 'POST', token, body: {} });
  }

  async recordOutcome(token: string, id: string, outcome: Outcome): Promise<{ ok: true; outcome: Outcome; at: number }> {
    return this.request(`/alerts/${encodeURIComponent(id)}/outcome`, { method: 'POST', token, body: { outcome } });
  }
}
