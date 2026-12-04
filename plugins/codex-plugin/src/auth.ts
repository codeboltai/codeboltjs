/**
 * ChatGPT "Sign in with ChatGPT" OAuth flow for the Codex plugin.
 *
 * Constants and flow ported from pi-mono's openai-codex OAuth module
 * (packages/ai/src/utils/oauth/openai-codex.ts). These endpoints are
 * UNOFFICIAL and may change. Keep this file in sync with pi-mono upstream.
 */

import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';

// =============================================================================
// Constants — from pi-mono packages/ai/src/utils/oauth/openai-codex.ts
// =============================================================================
export const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
export const AUTHORIZE_URL = 'https://auth.openai.com/oauth/authorize';
export const TOKEN_URL = 'https://auth.openai.com/oauth/token';
export const SCOPE = 'openid profile email offline_access';
export const CALLBACK_PORT = 1455;
export const REDIRECT_URI = `http://localhost:${CALLBACK_PORT}/auth/callback`;
export const JWT_CLAIM_PATH = 'https://api.openai.com/auth';
export const ORIGINATOR = 'pi';

// =============================================================================
// Token storage
// =============================================================================

export interface OAuthCredentials {
    access_token: string;
    refresh_token: string;
    /** Unix ms */
    expires_at: number;
    /** Extracted from the access-token JWT; sent as chatgpt-account-id header */
    account_id: string;
}

function authFilePath(): string {
    const dir = path.join(os.homedir(), '.codebolt', 'plugins', 'codex-plugin');
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, 'auth.json');
}

export function loadCredentials(): OAuthCredentials | null {
    try {
        const raw = fs.readFileSync(authFilePath(), 'utf-8');
        const parsed = JSON.parse(raw);
        if (!parsed?.access_token || !parsed?.refresh_token || !parsed?.account_id) return null;
        return parsed as OAuthCredentials;
    } catch {
        return null;
    }
}

export function saveCredentials(creds: OAuthCredentials): void {
    fs.writeFileSync(authFilePath(), JSON.stringify(creds, null, 2), { mode: 0o600 });
}

export function clearCredentials(): void {
    try {
        fs.unlinkSync(authFilePath());
    } catch {
        /* ignore */
    }
}

// =============================================================================
// JWT / PKCE helpers
// =============================================================================

function base64url(buf: Buffer): string {
    return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generatePKCE(): { verifier: string; challenge: string } {
    const verifier = base64url(crypto.randomBytes(32));
    const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
    return { verifier, challenge };
}

function decodeJwtPayload(token: string): any {
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('Invalid JWT');
    const json = Buffer.from(
        parts[1].replace(/-/g, '+').replace(/_/g, '/'),
        'base64'
    ).toString('utf-8');
    return JSON.parse(json);
}

function extractAccountId(accessToken: string): string {
    const payload = decodeJwtPayload(accessToken);
    const id = payload?.[JWT_CLAIM_PATH]?.chatgpt_account_id;
    if (typeof id !== 'string' || !id) {
        throw new Error('No chatgpt_account_id in access token');
    }
    return id;
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function renderAuthPage(options: {
    title: string;
    message: string;
    tone: 'success' | 'error';
    detail?: string;
}): string {
    const { title, message, tone, detail } = options;
    const accent = tone === 'success' ? '#167c5a' : '#b9382f';
    const badgeBg = tone === 'success' ? 'rgba(22, 124, 90, 0.12)' : 'rgba(185, 56, 47, 0.12)';
    const badgeLabel = tone === 'success' ? 'Connected' : 'Action needed';
    const icon = tone === 'success' ? '✓' : '!';

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f4efe7;
      --panel: rgba(255, 255, 255, 0.9);
      --text: #1d1b19;
      --muted: #5f5a53;
      --border: rgba(29, 27, 25, 0.08);
      --shadow: 0 24px 80px rgba(35, 28, 20, 0.14);
      --accent: ${accent};
      --badge-bg: ${badgeBg};
    }

    * { box-sizing: border-box; }

    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: var(--text);
      background:
        radial-gradient(circle at top left, rgba(221, 199, 165, 0.55), transparent 32%),
        radial-gradient(circle at bottom right, rgba(165, 197, 221, 0.45), transparent 28%),
        linear-gradient(180deg, #fbf8f2 0%, var(--bg) 100%);
    }

    .card {
      width: min(100%, 560px);
      padding: 32px;
      border: 1px solid var(--border);
      border-radius: 28px;
      background: var(--panel);
      box-shadow: var(--shadow);
      backdrop-filter: blur(18px);
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 8px 14px;
      border-radius: 999px;
      background: var(--badge-bg);
      color: var(--accent);
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.02em;
    }

    .icon {
      width: 22px;
      height: 22px;
      display: inline-grid;
      place-items: center;
      border-radius: 999px;
      background: var(--accent);
      color: #fff;
      font-size: 13px;
      line-height: 1;
    }

    h1 {
      margin: 20px 0 12px;
      font-size: clamp(30px, 4vw, 40px);
      line-height: 1.05;
      letter-spacing: -0.03em;
    }

    p {
      margin: 0;
      font-size: 16px;
      line-height: 1.65;
      color: var(--muted);
    }

    .detail {
      margin-top: 20px;
      padding: 14px 16px;
      border-radius: 16px;
      background: rgba(29, 27, 25, 0.04);
      color: var(--text);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }

    .footer {
      margin-top: 28px;
      padding-top: 18px;
      border-top: 1px solid var(--border);
      font-size: 13px;
      color: var(--muted);
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="badge"><span class="icon">${icon}</span>${badgeLabel}</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
    ${detail ? `<div class="detail">${escapeHtml(detail)}</div>` : ''}
    <div class="footer">You can close this tab and return to CodeBolt.</div>
  </main>
</body>
</html>`;
}

// =============================================================================
// Local callback server
// =============================================================================

function waitForCallback(expectedState: string, timeoutMs: number): Promise<string> {
    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            const url = new URL(req.url || '', `http://localhost:${CALLBACK_PORT}`);
            if (url.pathname !== '/auth/callback') {
                res.writeHead(404).end('Not found');
                return;
            }
            const error = url.searchParams.get('error');
            if (error) {
                res.writeHead(400, { 'Content-Type': 'text/html' }).end(
                    renderAuthPage({
                        title: 'Sign-in was not completed',
                        message: 'The browser callback reached CodeBolt, but OpenAI returned an authentication error.',
                        tone: 'error',
                        detail: error,
                    })
                );
                cleanup();
                reject(new Error(`OAuth error: ${error}`));
                return;
            }
            if (url.searchParams.get('state') !== expectedState) {
                res.writeHead(400, { 'Content-Type': 'text/html' }).end(
                    renderAuthPage({
                        title: 'Security check failed',
                        message: 'The returned login state did not match the original request. Please start the sign-in flow again.',
                        tone: 'error',
                    })
                );
                cleanup();
                reject(new Error('OAuth state mismatch'));
                return;
            }
            const code = url.searchParams.get('code');
            if (!code) {
                res.writeHead(400).end('Missing code');
                return;
            }
            res.writeHead(200, { 'Content-Type': 'text/html' }).end(
                renderAuthPage({
                    title: 'Signed in to ChatGPT',
                    message: 'Your CodeBolt session is now connected. Return to the app to continue using Codebolt.',
                    tone: 'success',
                })
            );
            cleanup();
            resolve(code);
        });

        const timer = setTimeout(() => {
            cleanup();
            reject(new Error(`OAuth callback timed out after ${timeoutMs}ms`));
        }, timeoutMs);

        const cleanup = () => {
            clearTimeout(timer);
            try {
                server.close();
            } catch {
                /* ignore */
            }
        };

        server.on('error', (err) => {
            cleanup();
            reject(err);
        });
        server.listen(CALLBACK_PORT, '0.0.0.0');
    });
}

// =============================================================================
// Token exchange / refresh
// =============================================================================

async function exchangeCode(code: string, verifier: string): Promise<OAuthCredentials> {
    const res = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: CLIENT_ID,
            code,
            redirect_uri: REDIRECT_URI,
            code_verifier: verifier,
        }).toString(),
    });
    if (!res.ok) {
        throw new Error(`Token exchange failed: ${res.status} ${await res.text()}`);
    }
    const data: any = await res.json();
    const access_token: string = data.access_token;
    return {
        access_token,
        refresh_token: data.refresh_token,
        expires_at: Date.now() + (data.expires_in ?? 3600) * 1000,
        account_id: extractAccountId(access_token),
    };
}

export async function refreshAccessToken(
    creds: OAuthCredentials
): Promise<OAuthCredentials> {
    const res = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: CLIENT_ID,
            refresh_token: creds.refresh_token,
        }).toString(),
    });
    if (!res.ok) {
        throw new Error(`Token refresh failed: ${res.status} ${await res.text()}`);
    }
    const data: any = await res.json();
    const access_token: string = data.access_token;
    const updated: OAuthCredentials = {
        access_token,
        refresh_token: data.refresh_token ?? creds.refresh_token,
        expires_at: Date.now() + (data.expires_in ?? 3600) * 1000,
        account_id: extractAccountId(access_token),
    };
    saveCredentials(updated);
    return updated;
}

// =============================================================================
// Browser launcher
// =============================================================================

function openBrowser(url: string): void {
    try {
        let child;
        if (process.platform === 'win32') {
            // On Windows, cmd.exe interprets `&` as a command separator.
            // OAuth URLs contain many `&` query-parameter delimiters, so we
            // MUST wrap the URL in quotes so cmd.exe passes it verbatim to
            // the `start` command. Without this, the browser only receives
            // the URL up to the first `&`, causing OpenAI to return
            // `missing_required_parameter` because most OAuth params are lost.
            child = spawn('cmd.exe', ['/c', `start "" "${url}"`], {
                stdio: 'ignore',
                detached: true,
                windowsVerbatimArguments: true,
            });
        } else {
            const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
            child = spawn(cmd, [url], { stdio: 'ignore', detached: true });
        }
        child.on('error', () => {});
        child.unref();
    } catch {
        /* ignore */
    }
}

// =============================================================================
// Public: full login flow
// =============================================================================

export type LoginNotifier = (msg: string) => void;

export interface LoginFlowHandle {
    authorizeUrl: string;
    redirectUri: string;
    completion: Promise<OAuthCredentials>;
}

interface LoginFlowRuntime extends LoginFlowHandle {
    browserOpened: boolean;
    chatNotified: boolean;
}

let loginInflight: LoginFlowRuntime | null = null;

function notifyLoginStarted(
    authorizeUrl: string,
    redirectUri: string,
    log: LoginNotifier,
    notifyChat?: LoginNotifier
): { browserOpened: boolean; chatNotified: boolean } {
    log('');
    log('========================================================');
    log('[CodexPlugin] Sign in with ChatGPT required.');
    log('[CodexPlugin] Opening this URL in your browser:');
    log('');
    log('  ' + authorizeUrl);
    log('');
    log(`[CodexPlugin] Waiting for callback on ${redirectUri} …`);
    log('========================================================');
    log('');

    let chatNotified = false;
    if (notifyChat) {
        notifyChat(
            `**OpenAI Codex: sign in with ChatGPT**\n\nA browser tab should have opened. If not, click: ${authorizeUrl}`
        );
        chatNotified = true;
    }

    openBrowser(authorizeUrl);
    return { browserOpened: true, chatNotified };
}

export function beginLoginFlow(
    log: LoginNotifier = console.log,
    notifyChat?: LoginNotifier
): LoginFlowHandle {
    if (loginInflight) {
        if (notifyChat && !loginInflight.chatNotified) {
            notifyChat(
                `**OpenAI Codex: sign in with ChatGPT**\n\nA browser tab should have opened. If not, click: ${loginInflight.authorizeUrl}`
            );
            loginInflight.chatNotified = true;
        }
        if (!loginInflight.browserOpened) {
            openBrowser(loginInflight.authorizeUrl);
            loginInflight.browserOpened = true;
        }
        return loginInflight;
    }

    const { verifier, challenge } = generatePKCE();
    const state = base64url(crypto.randomBytes(16));

    const authorizeUrl =
        AUTHORIZE_URL +
        '?' +
        new URLSearchParams({
            response_type: 'code',
            client_id: CLIENT_ID,
            redirect_uri: REDIRECT_URI,
            scope: SCOPE,
            state,
            code_challenge: challenge,
            code_challenge_method: 'S256',
            id_token_add_organizations: 'true',
            codex_cli_simplified_flow: 'true',
            originator: ORIGINATOR,
        }).toString();

    const callbackPromise = waitForCallback(state, 5 * 60 * 1000);
    const completion = callbackPromise.then(async (code) => {
        const creds = await exchangeCode(code, verifier);
        saveCredentials(creds);
        log('[CodexPlugin] Login successful. Tokens stored.');
        return creds;
    });

    const { browserOpened, chatNotified } = notifyLoginStarted(
        authorizeUrl,
        REDIRECT_URI,
        log,
        notifyChat
    );

    loginInflight = {
        authorizeUrl,
        redirectUri: REDIRECT_URI,
        completion,
        browserOpened,
        chatNotified,
    };

    completion.finally(() => {
        if (loginInflight?.completion === completion) {
            loginInflight = null;
        }
    }).catch(() => {
        /* completion consumers handle the error */
    });

    return loginInflight;
}

export async function runLoginFlow(
    log: LoginNotifier = console.log,
    notifyChat?: LoginNotifier
): Promise<OAuthCredentials> {
    return beginLoginFlow(log, notifyChat).completion;
}

export type ProviderCredentials = Pick<OAuthCredentials, 'access_token' | 'account_id'> & {
    source?: 'cli';
};

// Ask Codex to resolve its own credential store and rotate its own tokens.
function readCliSession(refreshToken: boolean): Promise<ProviderCredentials | null> {
    return new Promise((resolve) => {
        const child = spawn('codex', ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
        const lines = createInterface({ input: child.stdout });
        const timeout = setTimeout(() => finish(null), 10000);
        let finished = false;
        function finish(credentials: ProviderCredentials | null) {
            if (finished) return;
            finished = true;
            clearTimeout(timeout);
            lines.close();
            child.stdin.end();
            child.kill();
            resolve(credentials);
        }
        child.once('error', () => finish(null));
        child.once('close', () => finish(null));
        child.stdin.on('error', () => finish(null));
        function send(message: object) {
            child.stdin.write(JSON.stringify(message) + '\n');
        }
        lines.on('line', (line) => {
            try {
                const message = JSON.parse(line);
                if (message.id === 1 && message.result) {
                    send({ method: 'initialized' });
                    send({ id: 2, method: 'getAuthStatus', params: { includeToken: true, refreshToken } });
                } else if (message.id === 2) {
                    const status = message.result;
                    if (status?.authMethod !== 'chatgpt' || !status.authToken) return finish(null);
                    finish({ source: 'cli', access_token: status.authToken, account_id: extractAccountId(status.authToken) });
                } else if (message.id === 1) {
                    finish(null);
                }
            } catch {
                finish(null);
            }
        });
        send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'codebolt', version: '1' } } });
    });
}

const pendingCliSessions = new Map<boolean, Promise<ProviderCredentials | null>>();

function getCliSession(refreshToken = false): Promise<ProviderCredentials | null> {
    const existing = pendingCliSessions.get(refreshToken);
    if (existing) return existing;
    const pending = readCliSession(refreshToken).finally(() => pendingCliSessions.delete(refreshToken));
    pendingCliSessions.set(refreshToken, pending);
    return pending;
}

async function getPluginCredentials(): Promise<OAuthCredentials | null> {
    const creds = loadCredentials();
    if (creds && creds.expires_at - 60000 < Date.now()) {
        try {
            return await refreshAccessToken(creds);
        } catch {
            return null;
        }
    }
    return creds;
}

export async function getSavedCredentials(): Promise<ProviderCredentials | null> {
    return await getCliSession() ?? await getPluginCredentials();
}

export async function getValidCredentials(notifyChat?: LoginNotifier): Promise<ProviderCredentials> {
    return await getSavedCredentials() ?? await beginLoginFlow(console.log, notifyChat).completion;
}

export async function recoverCredentials(
    rejected: ProviderCredentials,
    notifyChat?: LoginNotifier
): Promise<ProviderCredentials> {
    if (rejected.source === 'cli') {
        const renewed = await getCliSession(true);
        if (renewed && renewed.access_token !== rejected.access_token) return renewed;
        return await getPluginCredentials() ?? await beginLoginFlow(console.log, notifyChat).completion;
    }
    if (loadCredentials()?.access_token === rejected.access_token) clearCredentials();
    return getValidCredentials(notifyChat);
}
