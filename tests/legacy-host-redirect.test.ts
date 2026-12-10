import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as login } from "@/app/api/portal/login/route";
import { legacyHostRedirect } from "@/lib/portal/legacy-host";
import { proxy } from "@/proxy";

const NEW_URL = "https://creoms.brenraphaels.tech";
const OLD_HOST = "creoms.buildwrite.me";

function request(path: string, host: string, method = "GET") {
  return new NextRequest(`https://${host}${path}`, { method, headers: { host } });
}

beforeEach(() => {
  vi.stubEnv("CREOMS_APP_URL", `${NEW_URL}/`);
  vi.stubEnv("CREOMS_LEGACY_HOSTS", ` ${OLD_HOST.toUpperCase()} , other.example.com`);
  vi.stubEnv("PORTAL_URL", "https://portal.brenraphaels.tech");
  vi.stubEnv("PORTAL_SYSTEM_SECRET", "secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("legacy host redirect", () => {
  it("moves a page on the old host to the same path and query on the public origin", () => {
    const response = legacyHostRedirect(request("/orders?status=open", OLD_HOST));

    expect(response?.status).toBe(308);
    expect(response?.headers.get("location")).toBe(`${NEW_URL}/orders?status=open`);
  });

  it("ignores a port on the Host header", () => {
    expect(legacyHostRedirect(request("/", `${OLD_HOST}:443`))?.status).toBe(308);
  });

  it("leaves the public host, the container's own address and unknown hosts alone", () => {
    expect(legacyHostRedirect(request("/orders", "creoms.brenraphaels.tech"))).toBeNull();
    expect(legacyHostRedirect(request("/api/health", "0.0.0.0:3000"))).toBeNull();
    expect(legacyHostRedirect(request("/", "ca-creoms.ashybeach.azurecontainerapps.io"))).toBeNull();
  });

  it("never moves API calls, so server callers on the old host keep working", () => {
    expect(legacyHostRedirect(request("/api/payment-methods", OLD_HOST))).toBeNull();
    expect(legacyHostRedirect(request("/api/portal/callback?code=c&state=s", OLD_HOST))).toBeNull();
    expect(legacyHostRedirect(request("/api/internal/ims-stock", OLD_HOST, "POST"))).toBeNull();
  });

  it("moves the sign-in start, so the handoff cookie and the Portal callback share one host", () => {
    const response = legacyHostRedirect(request("/api/portal/login?returnTo=%2Forders", OLD_HOST));

    expect(response?.headers.get("location")).toBe(`${NEW_URL}/api/portal/login?returnTo=%2Forders`);
  });

  it("moves only reads: a form post on the old host is left alone", () => {
    expect(legacyHostRedirect(request("/orders", OLD_HOST, "POST"))).toBeNull();
    expect(legacyHostRedirect(request("/orders", OLD_HOST, "HEAD"))?.status).toBe(308);
  });

  it("does nothing when no legacy host is configured", () => {
    vi.stubEnv("CREOMS_LEGACY_HOSTS", "");
    expect(legacyHostRedirect(request("/", OLD_HOST))).toBeNull();
  });

  it("never redirects to itself when the public origin is also listed as legacy", () => {
    vi.stubEnv("CREOMS_LEGACY_HOSTS", "creoms.brenraphaels.tech");
    expect(legacyHostRedirect(request("/", "creoms.brenraphaels.tech"))).toBeNull();
  });

  it("is applied by the proxy before the session check", async () => {
    const response = await proxy(request("/customers", OLD_HOST));

    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(`${NEW_URL}/customers`);
  });

  it("is applied by the login route, which the proxy does not cover", () => {
    const response = login(request("/api/portal/login?returnTo=%2F", OLD_HOST));

    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(`${NEW_URL}/api/portal/login?returnTo=%2F`);
    expect(response.cookies.getAll()).toEqual([]);
  });

  it("still starts the handoff on the public host", () => {
    const response = login(request("/api/portal/login?returnTo=%2F", "creoms.brenraphaels.tech"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toMatch(/^https:\/\/portal\.brenraphaels\.tech\/api\/integrations\/authorize\?/);
    expect(new URL(response.headers.get("location")!).searchParams.get("redirect_uri")).toBe(
      `${NEW_URL}/api/portal/callback`,
    );
  });
});
