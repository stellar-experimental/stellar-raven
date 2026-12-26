/**
 * WorkOS-backed OAuth unit tests (docs/operations.md). `cloudflare:workers` is
 * aliased to test/stubs/cloudflare-workers.ts so OAuthProvider runs in Node;
 * src/server.ts routing is covered in test/smoke/server.test.ts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError, CimdFetchError, OAuthProvider, getOAuthApi } from "@cloudflare/workers-oauth-provider";
import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  CLIENT_REGISTRATION_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  allowDevUnauthenticated,
  isAuthServerMetadataAlias,
  limitClientRegistration,
  oauthProviderOptions,
  registrationLimitKey,
  rewritePath
} from "../src/auth/gate";
import { timingSafeEqualBytes } from "../src/auth/timing";
import { hashPrefix } from "../src/observability";
import { demoSessionAffinity } from "../src/demo/model-config";
import { put as putArtifact } from "../src/artifacts/store";
import { MemoryR2Bucket } from "./helpers/memory-r2";
import {
  hasAllowedRedirectTransport,
  isRegistrableRedirect,
  redirectSchemeToken
} from "../src/auth/redirects";
import {
  API_KEY_NAME_PATTERN,
  API_KEY_PREFIX,
  API_KEY_TOKEN_PATTERN,
  apiKeyKvKey,
  authenticateApiKey,
  parseApiKeyCredential
} from "../src/auth/api-keys";
import {
  CONSENT_CSRF_TTL_SECONDS,
  LOGIN_STATE_TTL_SECONDS,
  WorkOSAuthHandler,
  demoLoginRedirect,
  deriveSubject,
  workosAuthenticateBody
} from "../src/auth/workos";
import { DEMO_COOKIE_NAME, verifyDemoCookie } from "../src/demo/auth";
import { memoryKv } from "./helpers/memory-kv";

function testEnv(overrides: Record<string, unknown> = {}): Env {
  return {
    OAUTH_KV: memoryKv(),
    WORKOS_CLIENT_ID: "client_test_123",
    WORKOS_API_KEY: "sk_test_dummy",
    MCP_SERVER_SECRET: "unit-test-pepper",
    ...overrides
  } as unknown as Env;
}

function ctx(): ExecutionContext {
  return {
    waitUntil() {},
    passThroughOnException() {},
    props: {}
  } as unknown as ExecutionContext;
}

const AUTH_REQ: AuthRequest = {
  responseType: "code",
  clientId: "client-abc",
  redirectUri: "https://client.example/cb",
  scope: ["mcp"],
  state: "client-state",
  codeChallenge: "challenge",
  codeChallengeMethod: "S256"
};

function stubHelpers(overrides: Partial<OAuthHelpers> = {}): OAuthHelpers {
  return {
    parseAuthRequest: vi.fn(async () => AUTH_REQ),
    lookupClient: vi.fn(async () => ({
      clientId: "client-abc",
      clientName: "Test MCP Client",
      redirectUris: ["https://client.example/cb"],
      tokenEndpointAuthMethod: "none"
    })),
    completeAuthorization: vi.fn(async () => ({
      redirectTo: "https://client.example/cb?code=xyz&state=client-state"
    })),
    ...overrides
  } as unknown as OAuthHelpers;
}

function cookieValue(response: Response, name: string): string | undefined {
  // getSetCookie exists at runtime (Node 20+/Workers); workers-types' Headers wins
  // in tsconfig and predates it.
  const setCookies = (response.headers as unknown as { getSetCookie(): string[] }).getSetCookie();
  for (const header of setCookies) {
    if (header.startsWith(`${name}=`)) return header.slice(name.length + 1).split(";")[0];
  }
  return undefined;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("named API keys", () => {
  const token = "a".repeat(43);
  const request = (credential = `admin:${token}`) =>
    new Request("https://mcp.test/mcp", {
      headers: { authorization: `Bearer ${credential}` }
    });

  async function digest(value: string): Promise<string> {
    const bytes = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
    );
    return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  it("validates names, tokens, credentials, and the isolated KV prefix", () => {
    expect(API_KEY_PREFIX).toBe("raven:api-key:v1:");
    expect(apiKeyKvKey("devrel")).toBe("raven:api-key:v1:devrel");
    for (const name of ["a", "admin", "devrel-2", `a${"0".repeat(31)}`]) {
      expect(API_KEY_NAME_PATTERN.test(name), name).toBe(true);
    }
    for (const name of ["", "Admin", "2admin", "admin_", `a${"0".repeat(32)}`]) {
      expect(API_KEY_NAME_PATTERN.test(name), name).toBe(false);
    }
    expect(API_KEY_TOKEN_PATTERN.test(token)).toBe(true);
    expect(API_KEY_TOKEN_PATTERN.test("a".repeat(42))).toBe(false);
    expect(parseApiKeyCredential(request())).toEqual({ name: "admin", token });
    expect(parseApiKeyCredential(new Request("https://mcp.test/mcp", {
      headers: { authorization: `bearer devrel:${token}` }
    }))).toEqual({ name: "devrel", token });
  });

  it("rejects malformed, unprefixed, and custom-header credentials before KV", async () => {
    let reads = 0;
    const env = testEnv({
      OAUTH_KV: {
        async get() {
          reads++;
          return null;
        }
      }
    });
    for (const candidate of [
      new Request("https://mcp.test/mcp"),
      request(token),
      request(`Admin:${token}`),
      request(`admin:${token}:extra`),
      new Request("https://mcp.test/mcp", { headers: { authorization: `Basic admin:${token}` } }),
      new Request("https://mcp.test/mcp", { headers: { "x-mcp-admin-token": token } })
    ]) {
      expect(await authenticateApiKey(candidate, env)).toBeUndefined();
    }
    expect(reads).toBe(0);
  });

  it("matches a stored digest with exactly one KV read", async () => {
    let reads = 0;
    const env = testEnv({
      OAUTH_KV: {
        async get(key: string) {
          reads++;
          expect(key).toBe(apiKeyKvKey("admin"));
          return digest(token);
        }
      }
    });
    expect(await authenticateApiKey(request(), env)).toBe("admin");
    expect(reads).toBe(1);
  });

  it("rejects missing, malformed, mismatched, and failed KV reads", async () => {
    for (const get of [
      async () => null,
      async () => "not-a-digest",
      async () => digest("b".repeat(43)),
      async () => {
        throw new Error("KV unavailable");
      }
    ]) {
      expect(await authenticateApiKey(request(), testEnv({ OAUTH_KV: { get } }))).toBeUndefined();
    }
  });

  it("timing-safe comparator: equal, unequal, and length-mismatched digests", () => {
    const a = new Uint8Array([1, 2, 3, 4]);
    expect(timingSafeEqualBytes(a, new Uint8Array([1, 2, 3, 4]))).toBe(true);
    expect(timingSafeEqualBytes(a, new Uint8Array([1, 2, 3, 5]))).toBe(false);
    expect(timingSafeEqualBytes(a, new Uint8Array([1, 2, 3]))).toBe(false);
  });

  it("uses the runtime's crypto.subtle.timingSafeEqual when available (Workers path)", () => {
    const native = vi.fn((_x: ArrayBufferView, _y: ArrayBufferView) => true);
    const realSubtle = crypto.subtle;
    // Node's crypto.subtle lacks timingSafeEqual; graft it on to prove the
    // Workers branch is taken and delegated to.
    vi.stubGlobal("crypto", {
      ...crypto,
      subtle: new Proxy(realSubtle, {
        get(target, prop) {
          if (prop === "timingSafeEqual") return native;
          const value = Reflect.get(target, prop, target);
          return typeof value === "function" ? value.bind(target) : value;
        }
      })
    });
    expect(timingSafeEqualBytes(new Uint8Array([9]), new Uint8Array([1]))).toBe(true);
    expect(native).toHaveBeenCalledTimes(1);
  });
});

describe("allowDevUnauthenticated", () => {
  it('is true only for the exact string "true" AND a loopback hostname', () => {
    for (const host of ["localhost", "127.0.0.1", "::1", "[::1]", "LOCALHOST"]) {
      expect(allowDevUnauthenticated({ DEV_ALLOW_UNAUTHENTICATED: "true" }, host)).toBe(true);
    }
    expect(allowDevUnauthenticated({ DEV_ALLOW_UNAUTHENTICATED: "TRUE" }, "localhost")).toBe(false);
    expect(allowDevUnauthenticated({ DEV_ALLOW_UNAUTHENTICATED: "1" }, "localhost")).toBe(false);
    expect(allowDevUnauthenticated({ DEV_ALLOW_UNAUTHENTICATED: "" }, "localhost")).toBe(false);
    expect(allowDevUnauthenticated({}, "localhost")).toBe(false);
  });

  it("is refused on a production-looking hostname even with the var set (deployed var is inert)", () => {
    for (const host of ["raven.stellar.org", "agents.stellar.buzz", "raven.stellar.buzz", "evil.example.com", "127.0.0.1.evil.com"]) {
      expect(allowDevUnauthenticated({ DEV_ALLOW_UNAUTHENTICATED: "true" }, host)).toBe(false);
    }
  });
});

describe("OAuthProvider wiring (real @cloudflare/workers-oauth-provider)", () => {
  const mcpFetch = vi.fn(async () => new Response("mcp-ok"));
  const options = oauthProviderOptions({ fetch: mcpFetch }, "https://mcp.test/mcp");
  const provider = new OAuthProvider(options);

  it("pins OAuth lifetimes (access 1h, refresh grant 90d, client registration 365d)", () => {
    expect(ACCESS_TOKEN_TTL_SECONDS).toBe(60 * 60);
    expect(REFRESH_TOKEN_TTL_SECONDS).toBe(90 * 24 * 60 * 60);
    expect(CLIENT_REGISTRATION_TTL_SECONDS).toBe(365 * 24 * 60 * 60);
    expect(options.accessTokenTTL).toBe(ACCESS_TOKEN_TTL_SECONDS);
    expect(options.refreshTokenTTL).toBe(REFRESH_TOKEN_TTL_SECONDS);
    expect(options.clientRegistrationTTL).toBe(CLIENT_REGISTRATION_TTL_SECONDS);
    expect(REFRESH_TOKEN_TTL_SECONDS).toBeGreaterThan(ACCESS_TOKEN_TTL_SECONDS);
  });

  it("limits registrations per IPv4 address and per IPv6 /64", () => {
    expect(registrationLimitKey("203.0.113.7")).toBe("203.0.113.7");
    expect(registrationLimitKey("2001:db8:0:1::5")).toBe("2001:db8:0:1::/64");
    expect(registrationLimitKey("2001:0DB8:0000:0001:a:b:c:d")).toBe("2001:db8:0:1::/64");
    expect(registrationLimitKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(registrationLimitKey("::1")).toBe("0:0:0:0::/64");
  });

  it("answers a limited registration with a 429 a browser client can read, and lets a limiter fault through", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const keys: string[] = [];
    const limited = testEnv({
      REGISTER_LIMITER: { limit: async ({ key }: { key: string }) => (keys.push(key), { success: false }) }
    });
    const register = (headers: Record<string, string> = {}, path = "/register", method = "POST") =>
      new Request(`https://mcp.test${path}`, { method, headers });

    const refused = await limitClientRegistration(
      register({ origin: "https://app.example", "cf-connecting-ip": "203.0.113.7" }),
      limited
    );
    expect(refused?.status).toBe(429);
    expect(refused?.headers.get("retry-after")).toBe("60");
    expect(refused?.headers.get("access-control-allow-origin")).toBe("https://app.example");
    expect(refused?.headers.get("access-control-expose-headers")).toBe("Retry-After");
    expect((await limitClientRegistration(register(), limited))?.status).toBe(429);
    expect(keys).toEqual(["203.0.113.7", "no-address"]);

    expect(await limitClientRegistration(register({}, "/token"), limited)).toBeNull();
    expect(await limitClientRegistration(register({}, "/register", "OPTIONS"), limited)).toBeNull();
    expect(keys).toHaveLength(2);

    const broken = testEnv({
      REGISTER_LIMITER: {
        limit: async () => {
          throw new Error("limiter down");
        }
      }
    });
    expect(await limitClientRegistration(register(), broken)).toBeNull();
    expect(log.mock.calls.map(([line]) => JSON.parse(String(line)).evt)).toEqual([
      "auth_reject",
      "auth_reject",
      "register_limiter_failed"
    ]);
    log.mockRestore();
  });

  it("rejects non-loopback HTTP redirects through the registration endpoint", async () => {
    const env = testEnv();
    const response = await provider.fetch(
      new Request("https://mcp.test/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Reserved-domain client",
          redirect_uris: ["http://client.example/callback"],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none"
        })
      }),
      env,
      ctx()
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_client_metadata" });
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    expect([...kv.store.keys()].some((key) => key.startsWith("client:"))).toBe(false);
  });

  it.each([
    ["HTTPS", "https://client.example/callback"],
    ["IPv4 loopback HTTP", "http://127.0.0.1:8912/callback"],
    ["IPv6 loopback HTTP", "http://[::1]:8912/callback"],
    ["Claude Code callback", "claude://oauth/callback"],
    ["Cursor callback", "cursor://anysphere.cursor-mcp/oauth/callback"],
    ["Warp callback", "warp://mcp/oauth2callback"]
  ])("allows %s redirects through the registration endpoint", async (_label, redirectUri) => {
    const response = await provider.fetch(
      new Request("https://mcp.test/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Reserved-domain client",
          redirect_uris: [redirectUri],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none"
        })
      }),
      testEnv(),
      ctx()
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ redirect_uris: [redirectUri] });
  });

  it("unauthenticated POST /mcp → 401 with WWW-Authenticate resource_metadata pointer", async () => {
    mcpFetch.mockClear();
    const response = await provider.fetch(
      new Request("https://mcp.test/mcp", { method: "POST" }),
      testEnv(),
      ctx()
    );
    expect(response.status).toBe(401);
    const wwwAuthenticate = response.headers.get("www-authenticate") ?? "";
    expect(wwwAuthenticate).toContain("Bearer");
    expect(wwwAuthenticate).toContain(
      'resource_metadata="https://mcp.test/.well-known/oauth-protected-resource/mcp"'
    );
    // RFC 6750 §3: a credential-less 401 returns a Bearer challenge with resource_metadata, no error=, and an empty body.
    expect(wwwAuthenticate).not.toContain("error=");
    expect(await response.text()).toBe("");
    expect(mcpFetch).not.toHaveBeenCalled();
  });

  /** Real provider must withhold redirectUri until client and redirect_uri are validated. */
  it("real provider withholds redirect context until client + redirect_uri are validated", async () => {
    const env = testEnv();
    const registered = "https://client.example/cb";
    const helpers = getOAuthApi(options as never, env as never);
    const { clientId } = await helpers.createClient({
      clientName: "Contract Test Client",
      redirectUris: [registered],
      responseTypes: ["code"],
      grantTypes: ["authorization_code", "refresh_token"],
      tokenEndpointAuthMethod: "none"
    });

    const authorizeUrl = (params: Record<string, string>) =>
      new Request(`https://mcp.test/authorize?${new URLSearchParams(params)}`);

    // Unregistered redirect_uri: MUST NOT carry redirect context (redirecting
    // there would be the vulnerability, not the fix).
    await expect(
      helpers.parseAuthRequest(
        authorizeUrl({
          response_type: "code",
          client_id: clientId,
          redirect_uri: "https://attacker.example/steal",
          code_challenge: "a".repeat(43),
          code_challenge_method: "S256"
        })
      )
    ).rejects.toSatisfy(
      (e: unknown) => e instanceof AuthorizationError && e.redirectUri === undefined
    );

    // Unknown client: same — nothing to redirect to.
    await expect(
      helpers.parseAuthRequest(
        authorizeUrl({ response_type: "code", client_id: "no-such-client", redirect_uri: registered })
      )
    ).rejects.toSatisfy(
      (e: unknown) => e instanceof AuthorizationError && e.redirectUri === undefined
    );

    // Registered client + registered URI, failing a LATER check: redirect
    // context present, which is what authorizationErrorResponse acts on.
    await expect(
      helpers.parseAuthRequest(
        authorizeUrl({
          response_type: "code",
          client_id: clientId,
          redirect_uri: registered,
          state: "abc",
          code_challenge: "a".repeat(43),
          code_challenge_method: "plain"
        })
      )
    ).rejects.toSatisfy(
      (e: unknown) =>
        e instanceof AuthorizationError && e.redirectUri === registered && e.state === "abc"
    );
  });

  // ChatGPT's CIMD document lists a scalar unsupported auth method alongside a
  // plural array offering "none"; the provider must negotiate down to "none".
  it("resolves a ChatGPT-shaped CIMD client_id by negotiating down to `none`", async () => {
    // CIMD is gated on the compat flag (wrangler.jsonc sets it in production).
    vi.stubGlobal("Cloudflare", { compatibilityFlags: { global_fetch_strictly_public: true } });
    const clientId = "https://chatgpt.com/oauth/TESTCLIENT/client.json";
    const redirectUri = "https://chatgpt.com/connector/oauth/TESTCLIENT";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          client_id: clientId,
          client_name: "ChatGPT",
          client_uri: "https://chatgpt.com/",
          redirect_uris: [redirectUri],
          token_endpoint_auth_method: "private_key_jwt",
          token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
          token_endpoint_auth_signing_alg: "RS256",
          jwks_uri: "https://chatgpt.com/oauth/jwks.json",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"]
        })
      )
    );

    const helpers = getOAuthApi(options as never, testEnv() as never);
    const parsed = await helpers.parseAuthRequest(
      new Request(
        `https://mcp.test/authorize?${new URLSearchParams({
          response_type: "code",
          client_id: clientId,
          redirect_uri: redirectUri,
          scope: "mcp",
          state: "chatgpt-state",
          // ChatGPT sends RFC 8707 `resource` on both legs.
          resource: "https://mcp.test/mcp",
          code_challenge: "a".repeat(43),
          code_challenge_method: "S256"
        })}`
      )
    );
    expect(parsed.clientId).toBe(clientId);
    expect(parsed.redirectUri).toBe(redirectUri);

    const client = await helpers.lookupClient(clientId);
    expect(client?.tokenEndpointAuthMethod).toBe("none");
    expect(client?.redirectUris).toEqual([redirectUri]);
  });

  it("GET /authorize answers 502 when the client's host is down, rethrows a storage fault, and keeps a caller's mistake at 400", async () => {
    vi.stubGlobal("Cloudflare", { compatibilityFlags: { global_fetch_strictly_public: true } });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const authorize = (env: Env, clientId: string) => {
      (env as unknown as { OAUTH_PROVIDER: OAuthHelpers }).OAUTH_PROVIDER = getOAuthApi(options as never, env as never);
      return WorkOSAuthHandler.fetch(
        new Request(
          `https://mcp.test/authorize?${new URLSearchParams({
            response_type: "code",
            client_id: clientId,
            redirect_uri: "https://client.example/cb",
            code_challenge: "a".repeat(43),
            code_challenge_method: "S256"
          })}`
        ),
        env
      );
    };
    try {
      vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
      const hostDown = await authorize(testEnv(), "https://client.example/oauth/client.json");
      expect(hostDown.status).toBe(502);
      expect(hostDown.headers.get("location")).toBeNull();
      expect(hostDown.headers.get("set-cookie")).toBeNull();

      const storageDown = testEnv();
      storageDown.OAUTH_KV.get = (async () => {
        throw new Error("KV unavailable");
      }) as never;
      await expect(authorize(storageDown, "client-abc")).rejects.toThrow("KV unavailable");

      const unknownClient = await authorize(testEnv(), "no-such-client");
      expect(unknownClient.status).toBe(400);
      expect(unknownClient.headers.get("location")).toBeNull();

      // Workers KV refuses a key over 512 bytes with a plain error; memoryKv does not enforce that.
      const strictKeys = testEnv();
      const get = strictKeys.OAUTH_KV.get.bind(strictKeys.OAUTH_KV) as (...args: unknown[]) => Promise<unknown>;
      strictKeys.OAUTH_KV.get = (async (key: string, ...rest: unknown[]) => {
        if (new TextEncoder().encode(key).byteLength > 512) throw new Error("KV GET failed: 414");
        return get(key, ...rest);
      }) as never;
      const overlongClient = await authorize(strictKeys, "a".repeat(600));
      expect(overlongClient.status).toBe(400);
      expect(overlongClient.headers.get("location")).toBeNull();
    } finally {
      warn.mockRestore();
      log.mockRestore();
    }
  });

  it("garbage bearer token on /mcp → 401 naming invalid_token, handler untouched", async () => {
    mcpFetch.mockClear();
    const response = await provider.fetch(
      new Request("https://mcp.test/mcp", {
        method: "POST",
        headers: { authorization: "Bearer not-a-real-token" }
      }),
      testEnv(),
      ctx()
    );
    expect(response.status).toBe(401);
    // RFC 6750 §3: a rejected token carries error="invalid_token".
    expect(response.headers.get("www-authenticate") ?? "").toContain('error="invalid_token"');
    expect(mcpFetch).not.toHaveBeenCalled();
  });

  it("serves RFC 8414 authorization-server metadata with our endpoints and S256-only PKCE", async () => {
    const response = await provider.fetch(
      new Request("https://mcp.test/.well-known/oauth-authorization-server"),
      testEnv(),
      ctx()
    );
    expect(response.status).toBe(200);
    const metadata = (await response.json()) as Record<string, unknown>;
    expect(metadata.authorization_endpoint).toBe("https://mcp.test/authorize");
    expect(metadata.token_endpoint).toBe("https://mcp.test/token");
    expect(metadata.registration_endpoint).toBe("https://mcp.test/register");
    expect(metadata.scopes_supported).toEqual(["mcp"]);
    expect(metadata.code_challenge_methods_supported).toEqual(["S256"]);
  });

  it("serves RFC 9728 protected-resource metadata for /mcp", async () => {
    const response = await provider.fetch(
      new Request("https://mcp.test/.well-known/oauth-protected-resource/mcp"),
      testEnv(),
      ctx()
    );
    expect(response.status).toBe(200);
    const metadata = (await response.json()) as Record<string, unknown>;
    expect(metadata.resource).toBe("https://mcp.test/mcp");
    expect(metadata.scopes_supported).toEqual(["mcp"]);
    expect(metadata.resource_name).toBe("stellar-raven-codemode MCP");
  });

  it("path-suffixed RFC 8414 form works via the alias rewrite (server.ts quirk)", async () => {
    const suffixed = new Request("https://mcp.test/.well-known/oauth-authorization-server/mcp");
    expect(isAuthServerMetadataAlias(new URL(suffixed.url))).toBe(true);
    const response = await provider.fetch(
      rewritePath(suffixed, "/.well-known/oauth-authorization-server"),
      testEnv(),
      ctx()
    );
    expect(response.status).toBe(200);
    const metadata = (await response.json()) as Record<string, unknown>;
    expect(metadata.issuer).toBe("https://mcp.test");
    expect(isAuthServerMetadataAlias(new URL("https://mcp.test/.well-known/oauth-authorization-server"))).toBe(false);
    expect(isAuthServerMetadataAlias(new URL("https://mcp.test/mcp"))).toBe(false);
  });

  it("OIDC discovery paths alias onto the RFC 8414 metadata (exact + path-suffixed)", async () => {
    // RFC 8414 §5: OAuth-only AS may publish metadata at the OIDC discovery path.
    const exact = new Request("https://mcp.test/.well-known/openid-configuration");
    const suffixed = new Request("https://mcp.test/.well-known/openid-configuration/mcp");
    expect(isAuthServerMetadataAlias(new URL(exact.url))).toBe(true);
    expect(isAuthServerMetadataAlias(new URL(suffixed.url))).toBe(true);
    expect(isAuthServerMetadataAlias(new URL("https://mcp.test/.well-known/oauth-protected-resource/mcp"))).toBe(false);
    expect(isAuthServerMetadataAlias(new URL("https://mcp.test/.well-known/openid-configuration-extra"))).toBe(false);

    const response = await provider.fetch(
      rewritePath(exact, "/.well-known/oauth-authorization-server"),
      testEnv(),
      ctx()
    );
    expect(response.status).toBe(200);
    const metadata = (await response.json()) as Record<string, unknown>;
    expect(metadata.issuer).toBe("https://mcp.test");
    expect(metadata.token_endpoint).toBe("https://mcp.test/token");
  });

  it("routes / and /health through to the defaultHandler", async () => {
    const landing = await provider.fetch(new Request("https://mcp.test/"), testEnv(), ctx());
    expect(landing.status).toBe(200);
    expect(await landing.text()).toContain("/mcp");

    const health = await provider.fetch(new Request("https://mcp.test/health"), testEnv(), ctx());
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok", service: "stellar-raven-codemode" });

    const missing = await provider.fetch(new Request("https://mcp.test/nope"), testEnv(), ctx());
    expect(missing.status).toBe(404);
  });
});

describe("WorkOSAuthHandler", () => {
  it("GET /terms serves the Raven terms, linked from the consent page", async () => {
    const env = testEnv({ OAUTH_PROVIDER: stubHelpers() });
    const terms = await WorkOSAuthHandler.fetch(new Request("https://mcp.test/terms"), env);
    expect(terms.status).toBe(200);
    const page = await terms.text();
    expect(page).toContain("Stellar Raven Terms of Service");
    expect(page).toContain(`<link rel="canonical" href="https://raven.stellar.org/terms"/>`);
    // Section 9 tracks the counsel-approved Terms (outer bound, including the planned 30-day
    // content store), not current runtime practice (described on the privacy page). Do not
    // narrow these back to the runtime.
    expect(page).toContain("may include the queries submitted and the responses returned");
    expect(page).toContain("for 30\ndays, after which it is deleted");
    expect(page).toContain("You may opt out of query and response logging");
    expect(terms.headers.get("content-security-policy")).not.toContain("script-src");
    expect(page).not.toContain("<script");

    const consent = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc"),
      env
    );
    expect(await consent.text()).toContain(`href="/terms"`);
  });

  it("GET /docs serves the documentation page without authentication", async () => {
    const env = testEnv({ OAUTH_PROVIDER: stubHelpers() });
    const response = await WorkOSAuthHandler.fetch(new Request("https://mcp.test/docs"), env);
    expect(response.status).toBe(200);
    const page = await response.text();
    expect(page).toContain("Stellar Raven documentation");
    expect(response.headers.get("content-security-policy")).not.toContain("script-src");
    // The only script element is the inert JSON-LD data block; /docs ships no executable JS.
    expect(page.match(/<script\b[^>]*>/gi)).toEqual(['<script type="application/ld+json">']);
  });

  it("HEAD /docs matches GET /docs status and public headers", async () => {
    const env = testEnv({ OAUTH_PROVIDER: stubHelpers() });
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/docs", { method: "HEAD" }),
      env
    );
    expect(response.status).toBe(200);
    const getResponse = await WorkOSAuthHandler.fetch(new Request("https://mcp.test/docs"), env);
    expect(getResponse.status).toBe(response.status);
    for (const header of [
      "content-type",
      "cache-control",
      "x-content-type-options",
      "referrer-policy",
      "content-security-policy"
    ]) {
      expect(response.headers.get(header)).toBe(getResponse.headers.get(header));
    }
  });

  it("GET /authorize renders a consent page naming the client and scopes, with a CSRF cookie", async () => {
    const env = testEnv({ OAUTH_PROVIDER: stubHelpers() });
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc"),
      env
    );
    expect(response.status).toBe(200);
    const csrf = cookieValue(response, "__Host-MCP_CONSENT_CSRF");
    expect(csrf).toBeTruthy();
    const page = await response.text();
    expect(page).toContain("Test MCP Client");
    expect(page).toContain(`<code class="scope-code">mcp</code>`);
    expect(page).toContain(`action="/authorize?client_id=client-abc"`);
    expect(page).not.toMatch(/<br\s*\/?\s*>/i);
    expect(response.headers.get("content-security-policy")).not.toContain("form-action");
    expect(page).toContain(`name="csrf_token" value="${csrf}"`);
    expect(page).toContain(`type="checkbox" name="tos_agree"`);
    expect(page).toContain("Return address");
    expect(page).toContain("After sign-in, your browser returns here.");
    expect(page).toContain("https://client.example/cb");
    expect(page).toContain("not verified by Stellar Raven");
  });

  it("GET /authorize refuses a plain-http redirect_uri to a non-loopback host", async () => {
    const insecure = { ...AUTH_REQ, redirectUri: "http://client.example/cb" };
    const env = testEnv({
      OAUTH_PROVIDER: stubHelpers({
        parseAuthRequest: vi.fn(async () => insecure as AuthRequest)
      })
    });
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc"),
      env
    );
    // RFC 6749 §4.1.2.1: never redirect to an invalid redirect_uri.
    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
    expect(cookieValue(response, "__Host-MCP_CONSENT_CSRF")).toBeUndefined();
  });

  it.each([
    ["smb", "smb://host/share"],
    ["ms-settings", "ms-settings:network"],
    ["ftp", "ftp://client.example/cb"],
    ["ws", "ws://localhost:8912/cb"],
    ["org.example.app", "org.example.app:/oauth/cb"],
    ["http", "http://client.example/cb"]
  ])("%s redirect: both /authorize legs refuse locally and log the bounded scheme", async (scheme, redirectUri) => {
    const workosFetch = vi.fn();
    vi.stubGlobal("fetch", workosFetch);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    for (const method of ["GET", "POST"]) {
      const helpers = stubHelpers({
        parseAuthRequest: vi.fn(async () => ({ ...AUTH_REQ, redirectUri }) as AuthRequest)
      });
      const env = testEnv({ OAUTH_PROVIDER: helpers });
      const response = await WorkOSAuthHandler.fetch(
        new Request("https://mcp.test/authorize?client_id=client-abc", {
          method,
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            cookie: "__Host-MCP_CONSENT_CSRF=token-1"
          },
          ...(method === "POST" ? { body: new URLSearchParams({ csrf_token: "token-1", tos_agree: "on" }) } : {})
        }),
        env
      );
      expect(response.status, method).toBe(400);
      expect(response.headers.get("location"), method).toBeNull();
      expect(cookieValue(response, "__Host-MCP_CONSENT_CSRF"), method).toBeUndefined();
      expect(helpers.completeAuthorization).not.toHaveBeenCalled();
      expect((env.OAUTH_KV as unknown as { store: Map<string, string> }).store.size).toBe(0);
    }
    expect(workosFetch).not.toHaveBeenCalled();
    const events = log.mock.calls.map(([line]) => String(line));
    // The scheme is logged as a bounded token; the URI itself never is.
    expect(events.map((line) => JSON.parse(line))).toContainEqual({
      evt: "auth_reject",
      status: 400,
      reason: `redirect_refused:${scheme}`
    });
    expect(events.join("\n")).not.toContain(redirectUri);
    log.mockRestore();
  });

  it("a PKCE-less request with an unlisted scheme gets a local 400, not the 303 error redirect", async () => {
    const env = testEnv({
      OAUTH_PROVIDER: stubHelpers({
        parseAuthRequest: vi.fn(
          async () => ({ ...AUTH_REQ, redirectUri: "smb://host/share", codeChallenge: undefined }) as AuthRequest
        )
      })
    });
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc"),
      env
    );
    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
  });

  it.each(["smb://host/share", "ms-settings:network", "ftp://client.example/cb"])(
    "a provider error redirect to %s is refused locally, with no Location",
    async (redirectUri) => {
      const env = testEnv({
        OAUTH_PROVIDER: stubHelpers({
          parseAuthRequest: vi.fn(async () => {
            throw new AuthorizationError("unsupported_response_type", {
              description: "Unsupported response type",
              redirectUri,
              state: "client-state",
              issuer: "https://mcp.test"
            });
          })
        })
      });
      const response = await WorkOSAuthHandler.fetch(
        new Request("https://mcp.test/authorize?client_id=client-abc"),
        env
      );
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
    }
  );

  it.each(["GET", "POST"])(
    "%s /authorize refuses unsafe redirect metadata from a parse error",
    async (method) => {
      const workosFetch = vi.fn();
      vi.stubGlobal("fetch", workosFetch);
      const helpers = stubHelpers({
        parseAuthRequest: vi.fn(async () => {
          throw new AuthorizationError("unsupported_response_type", {
            description: "Unsupported response type",
            redirectUri: "http://client.example/callback",
            state: "client-state",
            issuer: "https://mcp.test"
          });
        })
      });
      const env = testEnv({
        OAUTH_PROVIDER: helpers
      });
      const response = await WorkOSAuthHandler.fetch(
        new Request("https://mcp.test/authorize?client_id=client-abc", { method }),
        env
      );

      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
      expect(cookieValue(response, "__Host-MCP_CONSENT_CSRF")).toBeUndefined();
      expect(workosFetch).not.toHaveBeenCalled();
      expect(helpers.completeAuthorization).not.toHaveBeenCalled();
      const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
      expect(kv.store.size).toBe(0);
    }
  );

  it("GET /authorize still allows http loopback and the named native-app redirects", async () => {
    for (const redirectUri of ["http://127.0.0.1:8912/cb", "claude://oauth/cb", "cursor://x/cb", "warp://x/cb"]) {
      const allowed = { ...AUTH_REQ, redirectUri };
      const env = testEnv({
        OAUTH_PROVIDER: stubHelpers({
          parseAuthRequest: vi.fn(async () => allowed as AuthRequest)
        })
      });
      const response = await WorkOSAuthHandler.fetch(
        new Request("https://mcp.test/authorize?client_id=client-abc"),
        env
      );
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("Return address");
    }
  });

  // allowPlainPKCE: false only rejects plain; an absent code_challenge disables PKCE at
  // redemption, so both /authorize legs must reject it before rendering consent.
  it.each([
    ["no code_challenge at all", { responseType: "code", clientId: "client-abc", redirectUri: "https://client.example/cb", scope: ["mcp"], state: "client-state", codeChallengeMethod: "S256" }],
    ["a plain challenge", { ...AUTH_REQ, codeChallengeMethod: "plain" }],
    ["no method", { ...AUTH_REQ, codeChallengeMethod: undefined }]
  ])("GET /authorize refuses an authorization request with %s", async (_label, parsed) => {
    const env = testEnv({
      OAUTH_PROVIDER: stubHelpers({
        parseAuthRequest: vi.fn(async () => parsed as AuthRequest)
      })
    });
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc"),
      env
    );
    // Client and redirect_uri are valid, so deliver the error to the client (OAuth 2.1 §4.1.2.1).
    expect(response.status).toBe(303);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.origin + location.pathname).toBe("https://client.example/cb");
    expect(location.searchParams.get("error")).toBe("invalid_request");
    expect(location.searchParams.get("state")).toBe("client-state");
    expect(cookieValue(response, "__Host-MCP_CONSENT_CSRF")).toBeUndefined();
  });

  it("logs the error CODE, never the description, when redirecting an authorization error", async () => {
    const env = testEnv({
      OAUTH_PROVIDER: stubHelpers({
        parseAuthRequest: vi.fn(async () => ({ ...AUTH_REQ, codeChallenge: undefined }) as AuthRequest)
      })
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await WorkOSAuthHandler.fetch(new Request("https://mcp.test/authorize?client_id=client-abc"), env);
    const events = log.mock.calls.map(([line]) => JSON.parse(String(line)));
    // Upstream descriptions interpolate request-supplied values; a log field is
    // the wrong home for attacker-chosen text.
    expect(events).toContainEqual({ evt: "auth_reject", status: 303, reason: "invalid_request" });
    log.mockRestore();
  });

  it("POST /authorize refuses a PKCE-less authorization request before parking state", async () => {
    const env = testEnv({
      OAUTH_PROVIDER: stubHelpers({
        parseAuthRequest: vi.fn(async () => ({ ...AUTH_REQ, codeChallenge: undefined }) as AuthRequest)
      })
    });
    const form = new URLSearchParams({ csrf_token: "token-1", tos_agree: "on" });
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: "__Host-MCP_CONSENT_CSRF=token-1"
        },
        body: form
      }),
      env
    );
    // 303 (not 302) ensures the browser drops POST and cannot replay the consent form body.
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain("error=invalid_request");
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    expect(kv.store.size).toBe(0);
  });

  it("POST /authorize rejects a missing/mismatched CSRF token, and logs a distinguishing reason", async () => {
    const env = testEnv({ OAUTH_PROVIDER: stubHelpers() });
    const form = new URLSearchParams({ csrf_token: "attacker-guess" });
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: "__Host-MCP_CONSENT_CSRF=real-token"
        },
        body: form
      }),
      env
    );
    // Redirect back to GET /authorize so the user gets a fresh CSRF token and cookie.
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/authorize?client_id=client-abc");
    expect(cookieValue(response, "__Host-MCP_CONSENT_CSRF")).toBeUndefined();
    // Reason must still be logged; the redirect matches the terms-missing branch.
    const events = log.mock.calls.map(([line]) => JSON.parse(String(line)));
    expect(events).toContainEqual({
      evt: "auth_reject",
      status: 303,
      reason: "CSRF token mismatch"
    });
    log.mockRestore();
  });

  it.each([
    ["no content type", undefined, undefined],
    ["a non-form content type", "application/json", "{}"],
    ["a multipart body with no boundary in it", 'multipart/form-data; boundary="x"', "junk"]
  ])("POST /authorize answers 400 to %s and parks no state", async (_label, contentType, body) => {
    const env = testEnv({ OAUTH_PROVIDER: stubHelpers() });
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc", {
        method: "POST",
        headers: contentType ? { "content-type": contentType } : {},
        ...(body === undefined ? {} : { body })
      }),
      env
    );
    log.mockRestore();
    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
    expect((env.OAUTH_KV as unknown as { store: Map<string, string> }).store.size).toBe(0);
  });

  it("POST /authorize rejects a missing Terms/Privacy acknowledgement", async () => {
    const env = testEnv({ OAUTH_PROVIDER: stubHelpers() });
    const form = new URLSearchParams({ csrf_token: "token-1" });
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: "__Host-MCP_CONSENT_CSRF=token-1"
        },
        body: form
      }),
      env
    );
    // Same retryable redirect as CSRF failure; keyboard submit bypasses the CSS gate.
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/authorize?client_id=client-abc");
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    expect(kv.store.size).toBe(0);
  });

  it("POST /authorize accepts a CSRF-validated denial before the Terms check", async () => {
    const helpers = stubHelpers({
      parseAuthRequest: vi.fn(async () => ({ ...AUTH_REQ, issuer: "https://mcp.test" }))
    });
    const env = testEnv({ OAUTH_PROVIDER: helpers });
    const workosFetch = vi.fn();
    vi.stubGlobal("fetch", workosFetch);
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: "__Host-MCP_CONSENT_CSRF=token-1"
        },
        body: new URLSearchParams({ csrf_token: "token-1", decision: "deny" })
      }),
      env
    );

    expect(response.status).toBe(303);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.origin + location.pathname).toBe("https://client.example/cb");
    expect(location.searchParams.get("error")).toBe("access_denied");
    expect(location.searchParams.get("state")).toBe("client-state");
    expect(location.searchParams.get("iss")).toBe("https://mcp.test");
    expect(workosFetch).not.toHaveBeenCalled();
    expect(helpers.completeAuthorization).not.toHaveBeenCalled();
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    expect(kv.store.size).toBe(0);
    const cookies = (response.headers as unknown as { getSetCookie(): string[] }).getSetCookie();
    expect(cookies).toContainEqual(expect.stringContaining("__Host-MCP_CONSENT_CSRF=;"));
    expect(cookies).toContainEqual(expect.stringContaining("Max-Age=0"));
    expect(cookieValue(response, "__Host-MCP_STATE")).toBeUndefined();
  });

  it("POST /authorize does not accept a denial with invalid CSRF", async () => {
    const helpers = stubHelpers();
    const env = testEnv({ OAUTH_PROVIDER: helpers });
    const workosFetch = vi.fn();
    vi.stubGlobal("fetch", workosFetch);
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: "__Host-MCP_CONSENT_CSRF=real-token"
        },
        body: new URLSearchParams({ csrf_token: "wrong-token", decision: "deny" })
      }),
      env
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/authorize?client_id=client-abc");
    expect(workosFetch).not.toHaveBeenCalled();
    expect(helpers.completeAuthorization).not.toHaveBeenCalled();
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    expect(kv.store.size).toBe(0);
  });

  it.each([
    ["an unknown decision", ["approve"]],
    ["duplicate decisions", ["deny", "deny"]],
    ["conflicting decisions", ["deny", "approve"]]
  ])("POST /authorize rejects %s instead of treating it as approval", async (_label, decisions) => {
    const env = testEnv({ OAUTH_PROVIDER: stubHelpers() });
    const form = new URLSearchParams({ csrf_token: "token-1", tos_agree: "on" });
    for (const decision of decisions) form.append("decision", decision);
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: "__Host-MCP_CONSENT_CSRF=token-1"
        },
        body: form
      }),
      env
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/authorize?client_id=client-abc");
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    expect(kv.store.size).toBe(0);
  });

  it("POST /authorize with a valid CSRF parks state in KV and 302s to WorkOS AuthKit", async () => {
    const env = testEnv({ OAUTH_PROVIDER: stubHelpers() });
    const form = new URLSearchParams({ csrf_token: "token-1", tos_agree: "on" });
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/authorize?client_id=client-abc", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          cookie: "__Host-MCP_CONSENT_CSRF=token-1"
        },
        body: form
      }),
      env
    );
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.origin).toBe("https://api.workos.com");
    expect(location.pathname).toBe("/user_management/authorize");
    expect(location.searchParams.get("provider")).toBe("authkit");
    expect(location.searchParams.get("client_id")).toBe("client_test_123");
    expect(location.searchParams.get("redirect_uri")).toBe("https://mcp.test/callback");

    const state = location.searchParams.get("state") ?? "";
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    const parked = JSON.parse(kv.store.get(`login:${state}`) ?? "{}") as {
      type: string;
      oauthReq: AuthRequest;
      binding: string;
    };
    expect(parked.type).toBe("mcp");
    expect(parked.oauthReq.clientId).toBe("client-abc");
    expect(cookieValue(response, "__Host-MCP_STATE")).toBe(parked.binding);
    // Login state TTL must stay short: /callback consumes login:${state} before checking
    // the binding cookie, so a leaked state is a login-DoS window.
    expect(LOGIN_STATE_TTL_SECONDS).toBe(600);
    expect(CONSENT_CSRF_TTL_SECONDS).toBe(1800);
    expect(cookieValue(response, "__Host-MCP_STATE")).toBeTruthy();
    const bindingCookie = (response.headers as unknown as { getSetCookie(): string[] })
      .getSetCookie()
      .find((c) => c.startsWith("__Host-MCP_STATE="));
    expect(bindingCookie).toContain(`Max-Age=${LOGIN_STATE_TTL_SECONDS}`);
  });

  it("GET /callback rejects unknown state and binding-cookie mismatches (single-use)", async () => {
    const env = testEnv({ OAUTH_PROVIDER: stubHelpers() });
    const unknown = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/callback?code=abc&state=missing"),
      env
    );
    expect(unknown.status).toBe(400);

    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    kv.store.set("login:st1", JSON.stringify({ type: "mcp", oauthReq: AUTH_REQ, binding: "bind-1" }));
    const mismatch = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/callback?code=abc&state=st1", {
        headers: { cookie: "__Host-MCP_STATE=wrong" }
      }),
      env
    );
    expect(mismatch.status).toBe(400);
    expect(kv.store.has("login:st1")).toBe(false);
  });

  it("GET /callback exchanges the code with WorkOS and completes the authorization", async () => {
    const helpers = stubHelpers();
    const env = testEnv({ OAUTH_PROVIDER: helpers });
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    kv.store.set("login:st2", JSON.stringify({ type: "mcp", oauthReq: AUTH_REQ, binding: "bind-2" }));

    const workosFetch = vi.fn(async () =>
      Response.json({ user: { id: "user_wos_1" }, access_token: "never-stored" })
    );
    vi.stubGlobal("fetch", workosFetch);

    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/callback?code=code-123&state=st2", {
        headers: { cookie: "__Host-MCP_STATE=bind-2" }
      }),
      env
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://client.example/cb?code=xyz&state=client-state");

    expect(workosFetch).toHaveBeenCalledTimes(1);
    const [exchangeUrl, exchangeInit] = workosFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(exchangeUrl).toBe("https://api.workos.com/user_management/authenticate");
    expect(JSON.parse(String(exchangeInit.body))).toEqual(workosAuthenticateBody(env, "code-123"));

    const expectedSubject = await deriveSubject("user_wos_1", "unit-test-pepper");
    expect(helpers.completeAuthorization).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({ clientId: "client-abc" }),
        userId: expectedSubject,
        scope: ["mcp"],
        props: { subject: expectedSubject, scopes: ["mcp"], clientId: "client-abc" }
      })
    );
    expect(kv.store.has("login:st2")).toBe(false);
  });

  it.each(["smb://host/share", "ms-settings:network", "http://client.example/cb", "org.example.app:/oauth/cb"])(
    "GET /callback refuses a parked request whose callback is now refused: %s",
    async (redirectUri) => {
      const helpers = stubHelpers();
      const env = testEnv({ OAUTH_PROVIDER: helpers });
      const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
      kv.store.set(
        "login:stP",
        JSON.stringify({ type: "mcp", oauthReq: { ...AUTH_REQ, redirectUri }, binding: "bind-p" })
      );
      const workosFetch = vi.fn();
      vi.stubGlobal("fetch", workosFetch);
      const response = await WorkOSAuthHandler.fetch(
        new Request("https://mcp.test/callback?code=code-123&state=stP", {
          headers: { cookie: "__Host-MCP_STATE=bind-p" }
        }),
        env
      );
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
      expect(kv.store.has("login:stP")).toBe(false);
      expect(response.headers.get("set-cookie")).toContain("__Host-MCP_STATE=;");
      expect(workosFetch).not.toHaveBeenCalled();
      expect(helpers.completeAuthorization).not.toHaveBeenCalled();
    }
  );

  it("GET /callback still completes a parked request for a named native callback", async () => {
    const helpers = stubHelpers({
      completeAuthorization: vi.fn(async () => ({ redirectTo: "claude://oauth/cb?code=xyz" }))
    });
    const env = testEnv({ OAUTH_PROVIDER: helpers });
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    kv.store.set(
      "login:stN",
      JSON.stringify({ type: "mcp", oauthReq: { ...AUTH_REQ, redirectUri: "claude://oauth/cb" }, binding: "bind-n" })
    );
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ user: { id: "user_wos_1" } })));
    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/callback?code=code-123&state=stN", {
        headers: { cookie: "__Host-MCP_STATE=bind-n" }
      }),
      env
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("claude://oauth/cb?code=xyz");
    expect(helpers.completeAuthorization).toHaveBeenCalledTimes(1);
  });

  it("GET /callback surfaces a WorkOS failure as 502 without completing", async () => {
    const helpers = stubHelpers();
    const env = testEnv({ OAUTH_PROVIDER: helpers });
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    kv.store.set("login:st3", JSON.stringify({ type: "mcp", oauthReq: AUTH_REQ, binding: "bind-3" }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 401 })));

    const response = await WorkOSAuthHandler.fetch(
      new Request("https://mcp.test/callback?code=bad&state=st3", {
        headers: { cookie: "__Host-MCP_STATE=bind-3" }
      }),
      env
    );
    expect(response.status).toBe(502);
    expect(helpers.completeAuthorization).not.toHaveBeenCalled();
  });

  it("GET /authorize handles CimdFetchError from lookupClient as a local 502 without setting CSRF", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const helpers = stubHelpers({
        lookupClient: vi.fn(async () => {
          throw new CimdFetchError("https://client.example/meta.json", new Error("HTTP 410"));
        })
      });
      const response = await WorkOSAuthHandler.fetch(
        new Request("https://mcp.test/authorize?client_id=https://client.example/meta.json"),
        testEnv({ OAUTH_PROVIDER: helpers })
      );
      expect(response.status).toBe(502);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("set-cookie")).toBeNull();
      const events = logSpy.mock.calls.map(([line]) => JSON.parse(String(line)));
      expect(events).toContainEqual({
        evt: "auth_reject",
        status: 502,
        reason: "cimd_fetch_failed"
      });
    } finally {
      logSpy.mockRestore();
    }
  });

  it("GET /callback handles CimdFetchError and AuthorizationError from completeAuthorization cleanly", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const cimdUrl = "https://client.example/meta.json";
      const cimdHelpers = stubHelpers({
        completeAuthorization: vi.fn(async () => {
          throw new CimdFetchError(cimdUrl, new Error("HTTP 302 redirect refused"));
        })
      });
      const cimdEnv = testEnv({ OAUTH_PROVIDER: cimdHelpers });
      const cimdKv = cimdEnv.OAUTH_KV as unknown as { store: Map<string, string> };
      cimdKv.store.set("login:stCimd", JSON.stringify({ type: "mcp", oauthReq: AUTH_REQ, binding: "bind-cimd" }));
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ user: { id: "user_wos_1" } })));

      const cimdRes = await WorkOSAuthHandler.fetch(
        new Request("https://mcp.test/callback?code=code-123&state=stCimd", {
          headers: { cookie: "__Host-MCP_STATE=bind-cimd" }
        }),
        cimdEnv
      );
      expect(cimdRes.status).toBe(502);
      expect(cimdRes.headers.get("location")).toBeNull();
      expect(cimdRes.headers.get("set-cookie")).toContain("__Host-MCP_STATE=;");
      expect(cimdRes.headers.get("set-cookie")).toContain("Max-Age=0");
      expect(cimdKv.store.has("login:stCimd")).toBe(false);
      const loggedLines = logSpy.mock.calls.map(([line]) => String(line));
      expect(loggedLines.map((line) => JSON.parse(line))).toContainEqual({
        evt: "auth_reject",
        status: 502,
        reason: "cimd_fetch_failed"
      });
      for (const line of loggedLines) {
        expect(line).not.toContain(cimdUrl);
        expect(line).not.toContain("redirect refused");
      }

      const authErrHelpers = stubHelpers({
        completeAuthorization: vi.fn(async () => {
          throw new AuthorizationError("invalid_request", { description: "Invalid redirect URI" });
        })
      });
      const authErrEnv = testEnv({ OAUTH_PROVIDER: authErrHelpers });
      const authErrKv = authErrEnv.OAUTH_KV as unknown as { store: Map<string, string> };
      authErrKv.store.set("login:stAuthErr", JSON.stringify({ type: "mcp", oauthReq: AUTH_REQ, binding: "bind-ae" }));

      const authErrRes = await WorkOSAuthHandler.fetch(
        new Request("https://mcp.test/callback?code=code-123&state=stAuthErr", {
          headers: { cookie: "__Host-MCP_STATE=bind-ae" }
        }),
        authErrEnv
      );
      expect(authErrRes.status).toBe(400);
      expect(authErrRes.headers.get("location")).toBeNull();
      expect(authErrRes.headers.get("set-cookie")).toContain("__Host-MCP_STATE=;");
      expect(authErrRes.headers.get("set-cookie")).toContain("Max-Age=0");
      expect(authErrKv.store.has("login:stAuthErr")).toBe(false);

      // Provider throws a plain Error when a client removes the approved redirect_uri mid-flow.
      const removedUriHelpers = stubHelpers({
        completeAuthorization: vi.fn(async () => {
          throw new Error("Invalid redirect URI. The redirect URI provided does not match any registered URI for this client.");
        })
      });
      const removedUriEnv = testEnv({ OAUTH_PROVIDER: removedUriHelpers });
      const removedUriKv = removedUriEnv.OAUTH_KV as unknown as { store: Map<string, string> };
      removedUriKv.store.set("login:stRemovedUri", JSON.stringify({ type: "mcp", oauthReq: AUTH_REQ, binding: "bind-ru" }));

      const removedUriRes = await WorkOSAuthHandler.fetch(
        new Request("https://mcp.test/callback?code=code-123&state=stRemovedUri", {
          headers: { cookie: "__Host-MCP_STATE=bind-ru" }
        }),
        removedUriEnv
      );
      expect(removedUriRes.status).toBe(400);
      expect(removedUriRes.headers.get("location")).toBeNull();
      expect(removedUriRes.headers.get("set-cookie")).toContain("__Host-MCP_STATE=;");
      expect(removedUriRes.headers.get("set-cookie")).toContain("Max-Age=0");
      expect(removedUriKv.store.has("login:stRemovedUri")).toBe(false);
    } finally {
      logSpy.mockRestore();
    }
  });

  it("workosAuthenticateBody builds the exact WorkOS contract", () => {
    const body = workosAuthenticateBody(
      { WORKOS_CLIENT_ID: "client_x", WORKOS_API_KEY: "sk_y" } as Env,
      "the-code"
    );
    expect(body).toEqual({
      client_id: "client_x",
      client_secret: "sk_y",
      grant_type: "authorization_code",
      code: "the-code"
    });
  });

  it("subject derivation is hex(SHA-256(`${userId}:${secret}`)) — colon-free, stable", async () => {
    const subject = await deriveSubject("user_1", "pepper");
    expect(subject).toMatch(/^[0-9a-f]{64}$/);
    expect(await deriveSubject("user_1", "pepper")).toBe(subject);
    expect(await deriveSubject("user_1", "other-pepper")).not.toBe(subject);
  });
});

describe("login-state union on /callback", () => {
  function callbackRequest(state: string, binding: string): Request {
    return new Request(`https://mcp.test/callback?code=code-123&state=${state}`, {
      headers: { cookie: `__Host-MCP_STATE=${binding}` }
    });
  }

  async function driveCallback(parkedRaw: string | null): Promise<{
    response: Response;
    helpers: OAuthHelpers;
    kv: { store: Map<string, string> };
    workosFetch: ReturnType<typeof vi.fn>;
  }> {
    const helpers = stubHelpers();
    const env = testEnv({ OAUTH_PROVIDER: helpers });
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    if (parkedRaw !== null) kv.store.set("login:stX", parkedRaw);
    const workosFetch = vi.fn(async () =>
      Response.json({ user: { id: "user_wos_1" }, access_token: "never-stored" })
    );
    vi.stubGlobal("fetch", workosFetch);
    const response = await WorkOSAuthHandler.fetch(callbackRequest("stX", "bind-x"), env);
    return { response, helpers, kv, workosFetch };
  }

  it("rejects malformed (non-JSON) parked state with 400, consumed, no exchange", async () => {
    const { response, helpers, kv, workosFetch } = await driveCallback("not json at all");
    expect(response.status).toBe(400);
    expect(kv.store.has("login:stX")).toBe(false);
    expect(workosFetch).not.toHaveBeenCalled();
    expect(helpers.completeAuthorization).not.toHaveBeenCalled();
  });

  it.each([
    { type: "weird", binding: "bind-x", oauthReq: AUTH_REQ },
    { binding: "bind-x", oauthReq: AUTH_REQ }
  ])("rejects parked state with an unknown or missing branch type (400, consumed, no exchange)", async (state) => {
    const { response, kv, workosFetch } = await driveCallback(JSON.stringify(state));
    expect(response.status).toBe(400);
    expect(kv.store.has("login:stX")).toBe(false);
    expect(workosFetch).not.toHaveBeenCalled();
  });

  it("rejects a demo state with a tampered returnTo (open-redirect shape) before any exchange", async () => {
    const { response, workosFetch } = await driveCallback(
      JSON.stringify({ type: "demo", binding: "bind-x", returnTo: "https://evil.example/demo" })
    );
    expect(response.status).toBe(400);
    expect(workosFetch).not.toHaveBeenCalled();
  });

  it("demo branch: exchanges the code, mints the signed cookie, serves the same-origin interstitial — no OAuth grant", async () => {
    const { response, helpers, kv, workosFetch } = await driveCallback(
      JSON.stringify({ type: "demo", binding: "bind-x", returnTo: "/playground" })
    );
    // 200 HTML meta-refresh (not 302): a cross-site WorkOS redirect would withhold
    // the SameSite=Strict cookie on navigation to /playground.
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("content-security-policy")).not.toContain("script-src");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const body = await response.text();
    expect(body).toContain('content="0;url=/playground"');
    expect(body).toContain('href="/playground"');
    expect(body).toContain('role="status"');
    expect(body).toContain("Opening the playground…");
    expect(body).not.toContain("<script");
    expect(workosFetch).toHaveBeenCalledTimes(1);
    expect(helpers.completeAuthorization).not.toHaveBeenCalled();
    expect(kv.store.has("login:stX")).toBe(false);

    const setCookies = (response.headers as unknown as { getSetCookie(): string[] }).getSetCookie();
    const demoCookie = setCookies.find((h) => h.startsWith(`${DEMO_COOKIE_NAME}=`));
    expect(demoCookie).toBeTruthy();
    expect(demoCookie).toContain("SameSite=Strict");
    const cookieHeader = `${DEMO_COOKIE_NAME}=${demoCookie?.slice(DEMO_COOKIE_NAME.length + 1).split(";")[0]}`;
    const subject = await verifyDemoCookie("unit-test-pepper", cookieHeader);
    expect(subject).toBe(await deriveSubject("user_wos_1", "unit-test-pepper"));
    expect(setCookies.some((h) => h.startsWith("__Host-MCP_STATE=;"))).toBe(true);
  });

  it("demo branch still enforces the browser-binding cookie (single-use consumption)", async () => {
    const helpers = stubHelpers();
    const env = testEnv({ OAUTH_PROVIDER: helpers });
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    kv.store.set("login:stY", JSON.stringify({ type: "demo", binding: "bind-y", returnTo: "/playground" }));
    const workosFetch = vi.fn(async () => Response.json({ user: { id: "user_wos_1" } }));
    vi.stubGlobal("fetch", workosFetch);
    const response = await WorkOSAuthHandler.fetch(callbackRequest("stY", "wrong-binding"), env);
    expect(response.status).toBe(400);
    expect(kv.store.has("login:stY")).toBe(false);
    expect(workosFetch).not.toHaveBeenCalled();
  });

  it.each([
    ["HTTPS redirect", "https://client.example/cb", true],
    ["IPv4 loopback HTTP", "http://127.0.0.1:8912/cb", true],
    ["IPv6 loopback HTTP", "http://[::1]:8912/cb", true],
    ["localhost HTTP", "http://localhost:3000/cb", true],
    ["Claude Code scheme", "claude://oauth/cb", true],
    ["Cursor scheme", "cursor://anysphere.cursor-mcp/oauth/callback", true],
    ["Warp scheme", "warp://mcp/oauth2callback", true],
    ["uppercase native scheme", "CLAUDE://oauth/cb", true],
    ["reverse-domain scheme", "org.example.app:/oauth/cb", false],
    ["simple unlisted scheme", "myapp://oauth/cb", false],
    ["smb", "smb://host/share", false],
    ["ms-settings", "ms-settings:network", false],
    ["search-ms", "search-ms:query=x", false],
    ["tel", "tel:+15555550100", false],
    ["ftp", "ftp://client.example/cb", false],
    ["ws", "ws://localhost:8912/cb", false],
    ["wss", "wss://client.example/cb", false],
    ["a lookalike prefix of a named scheme", "claudex://oauth/cb", false],
    ["public HTTP host", "http://client.example/cb", false],
    ["documentation IP HTTP", "http://203.0.113.7/cb", false],
    ["uppercase HTTP scheme", "HTTP://client.example/cb", false],
    ["malformed URI", "not a URI", false]
  ])("redirect transport: %s → allowed=%s", (_label, uri, allowed) => {
    expect(hasAllowedRedirectTransport(uri as string)).toBe(allowed);
  });

  it.each([
    ["smb://host/share", "smb"],
    ["ms-settings:network", "ms-settings"],
    ["org.example.app:/oauth/cb", "org.example.app"],
    ["HTTP://client.example/cb", "http"],
    ["not a URI", "other"],
    ["", "other"],
    [`${"a".repeat(33)}://x/cb`, "other"]
  ])("redirect scheme token for %s is %s", (uri, token) => {
    expect(redirectSchemeToken(uri)).toBe(token);
  });

  it.each([
    ["https://client.example/cb", true],
    ["http://localhost:3000/cb", true],
    ["http://client.example/cb", false],
    ["not a URI", false],
    ["smb://host/share", true],
    [42, false],
    [undefined, false]
  ])("registrable redirect %s → %s (registration refuses only remote http and junk)", (uri, ok) => {
    expect(isRegistrableRedirect(uri)).toBe(ok);
  });
});

describe("demoLoginRedirect", () => {
  it("parks { type: 'demo', returnTo: '/playground' } under login:<state> and 302s to WorkOS AuthKit", async () => {
    const env = testEnv();
    const response = await demoLoginRedirect(new Request("https://mcp.test/playground/login"), env);
    expect(response.status).toBe(302);

    const location = new URL(response.headers.get("location") ?? "");
    expect(location.origin).toBe("https://api.workos.com");
    expect(location.pathname).toBe("/user_management/authorize");
    expect(location.searchParams.get("provider")).toBe("authkit");
    expect(location.searchParams.get("client_id")).toBe("client_test_123");
    expect(location.searchParams.get("redirect_uri")).toBe("https://mcp.test/callback");

    const state = location.searchParams.get("state") ?? "";
    const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
    const parked = JSON.parse(kv.store.get(`login:${state}`) ?? "{}") as {
      type: string;
      binding: string;
      returnTo: string;
    };
    expect(parked.type).toBe("demo");
    expect(parked.returnTo).toBe("/playground");
    expect(cookieValue(response, "__Host-MCP_STATE")).toBe(parked.binding);
  });
});

describe("WorkOS callback resilience (P26)", () => {
  it.each([
    ["transport error", () => Promise.reject(new TypeError("network down")), "workos_transport_error"],
    ["HTTP 503", () => Promise.resolve(new Response("upstream boom", { status: 503 })), "workos_http_5xx"],
    ["HTTP 400", () => Promise.resolve(new Response("bad grant", { status: 400 })), "workos_http_4xx"],
    ["invalid JSON", () => Promise.resolve(new Response("not-json", { status: 200 })), "workos_bad_json"],
    ["JSON null body", () => Promise.resolve(new Response("null", { status: 200 })), "workos_missing_user"],
    ["missing user.id", () => Promise.resolve(Response.json({ user: {} })), "workos_missing_user"]
  ] as const)(
    "returns controlled 502, clears binding cookie, and logs structured auth_reject on %s",
    async (_label, respond, expectedReason) => {
      const env = testEnv();
      const kv = env.OAUTH_KV as unknown as { store: Map<string, string> };
      kv.store.set(
        "login:state-resilience",
        JSON.stringify({ type: "demo", binding: "bind-resilience", returnTo: "/playground" })
      );
      vi.stubGlobal("fetch", vi.fn(respond));
      const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

      const response = await WorkOSAuthHandler.fetch(
        new Request("https://mcp.test/callback?code=c1&state=state-resilience", {
          headers: { cookie: "__Host-MCP_STATE=bind-resilience" }
        }),
        env
      );

      expect(response.status).toBe(502);
      expect(await response.text()).toBe("WorkOS authentication failed");
      expect(response.headers.get("set-cookie")).toContain("__Host-MCP_STATE=;");
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
      const rejectEvents = log.mock.calls
        .map(([line]) => JSON.parse(String(line)) as Record<string, unknown>)
        .filter((e) => e.evt === "auth_reject");
      expect(rejectEvents).toContainEqual({ evt: "auth_reject", status: 502, reason: expectedReason });
    }
  );
});

describe("shared SHA-256 hex/prefix byte-identity vectors (P31)", () => {
  it("preserves exact historical hex outputs for deriveSubject, hashPrefix, ownerHash, and demoSessionAffinity", async () => {
    expect(await deriveSubject("user_123", "secret-xyz")).toBe(
      "96c644e8085a4441dae37f56422af3fd7d72e75ef4570ffa332127593f8de58f"
    );
    expect(await hashPrefix("subject-abc")).toBe("249e39ed76b238a8");
    expect(await demoSessionAffinity("subject-abc")).toBe("demo-a2b1d35fe768cc57b576b8e220756528");

    const bucket = new MemoryR2Bucket();
    const putRes = await putArtifact(bucket as unknown as R2Bucket, "subject-abc", {
      body: '{"ok":true}',
      mime: "application/json",
      capTokens: 6000,
      originalChars: 11,
      opLedger: [],
      catalogGeneratedAt: "2026-12-07T00:00:00.000Z"
    });
    expect(putRes.ok).toBe(true);
    const key = [...bucket.objects.keys()][0]!;
    expect(key.startsWith("art/249e39ed76b238a8/")).toBe(true);
  });
});
