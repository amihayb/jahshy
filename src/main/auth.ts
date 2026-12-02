// Google sign-in in your own browser (OAuth for desktop apps: loopback redirect + PKCE).
// Google blocks its sign-in page inside apps, so like Nibbi's Microsoft sign-in, it opens in the browser
// and comes back to a one-time address on this PC (http://127.0.0.1:<port>).
// The refresh token is kept encrypted with Windows' data protection (safeStorage) in google-auth.bin,
// so you sign in once. Never log tokens.
import { app, safeStorage, shell } from "electron";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { log } from "./log";

export interface GoogleClient {
  clientId: string;
  clientSecret: string; // for desktop apps Google says this is not a secret, but keep it out of logs and git
}

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const TIMEOUT_MS = 5 * 60_000;

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const tokenFile = () => join(app.getPath("userData"), "google-auth.bin");

const PAGE = (msg: string) => `<!doctype html><html><head><meta charset="utf-8"><title>Jahshy</title>
<style>body{margin:0;height:100vh;display:grid;place-items:center;background:#1C1C1C;color:#F3F3F3;font:16px 'Segoe UI',system-ui,sans-serif}
div{text-align:center}h1{font-size:22px;margin:0 0 8px}p{color:#B8B8B8;margin:0}</style></head>
<body><div><h1>${msg}</h1><p>You can close this tab and go back to Jahshy.</p></div></body></html>`;

export class GoogleAuth {
  constructor(private client: GoogleClient) {}

  hasSaved(): boolean {
    return existsSync(tokenFile());
  }

  private save(refreshToken: string): void {
    if (!safeStorage.isEncryptionAvailable()) {
      log("auth: encryption not available, you'll sign in each time");
      return;
    }
    writeFileSync(tokenFile(), safeStorage.encryptString(refreshToken));
  }

  private load(): string | null {
    try {
      return safeStorage.decryptString(readFileSync(tokenFile()));
    } catch (e) {
      log("auth: saved sign-in unreadable", (e as Error).message);
      return null;
    }
  }

  private async token(params: Record<string, string>): Promise<{ id_token?: string; refresh_token?: string; error?: string }> {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.client.clientId, client_secret: this.client.clientSecret, ...params }),
    });
    const j = (await res.json().catch(() => ({}))) as { id_token?: string; refresh_token?: string; error?: string };
    if (!res.ok) return { error: j.error || `HTTP ${res.status}` };
    return j;
  }

  /** A fresh Google ID token from the saved sign-in, or null (then sign in again). Throws when offline. */
  async refresh(): Promise<string | null> {
    const rt = this.load();
    if (!rt) return null;
    const r = await this.token({ grant_type: "refresh_token", refresh_token: rt });
    if (r.error === "invalid_grant") {
      log("auth: saved sign-in expired or revoked");
      this.forget();
      return null;
    }
    if (r.error || !r.id_token) throw new Error(`token refresh failed: ${r.error ?? "no id token"}`);
    return r.id_token;
  }

  /** Opens Google's sign-in in the browser and waits for it. Returns a Google ID token. */
  signIn(): Promise<string> {
    const verifier = b64url(randomBytes(48));
    const challenge = b64url(createHash("sha256").update(verifier).digest());
    const state = b64url(randomBytes(16));

    return new Promise((resolve, reject) => {
      let done = false;
      const server = createServer(async (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        if (url.pathname !== "/") {
          res.writeHead(404).end();
          return;
        }
        const finish = (ok: boolean, msg: string, err?: Error, idToken?: string) => {
          res.writeHead(ok ? 200 : 400, { "Content-Type": "text/html; charset=utf-8" }).end(PAGE(msg));
          if (done) return;
          done = true;
          clearTimeout(timer);
          server.close();
          if (ok && idToken) resolve(idToken);
          else reject(err ?? new Error(msg));
        };
        if (url.searchParams.get("state") !== state) return finish(false, "Sign-in didn't match", new Error("state mismatch"));
        const code = url.searchParams.get("code");
        if (!code) return finish(false, "Sign-in was cancelled", new Error(url.searchParams.get("error") ?? "no code"));
        try {
          const port = (server.address() as { port: number }).port;
          const r = await this.token({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: `http://127.0.0.1:${port}` });
          if (r.error || !r.id_token) return finish(false, "Sign-in failed", new Error(`code exchange failed: ${r.error ?? "no id token"}`));
          if (r.refresh_token) this.save(r.refresh_token);
          finish(true, "Signed in to Jahshy 🎉", undefined, r.id_token);
        } catch (e) {
          finish(false, "Sign-in failed", e as Error);
        }
      });
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        server.close();
        reject(new Error("sign-in timed out"));
      }, TIMEOUT_MS);
      server.listen(0, "127.0.0.1", () => {
        const port = (server.address() as { port: number }).port;
        const q = new URLSearchParams({
          client_id: this.client.clientId,
          redirect_uri: `http://127.0.0.1:${port}`,
          response_type: "code",
          scope: "openid email profile",
          code_challenge: challenge,
          code_challenge_method: "S256",
          state,
          access_type: "offline",
          prompt: "consent select_account",
        });
        log("auth: opening Google sign-in in the browser");
        void shell.openExternal(`${AUTH_URL}?${q}`);
      });
    });
  }

  /** Forget the saved sign-in (and tell Google to drop it). */
  forget(): void {
    const rt = existsSync(tokenFile()) ? this.load() : null;
    rmSync(tokenFile(), { force: true });
    if (rt) void fetch(`${REVOKE_URL}?token=${encodeURIComponent(rt)}`, { method: "POST" }).catch(() => {});
  }
}
