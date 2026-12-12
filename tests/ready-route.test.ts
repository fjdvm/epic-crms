import { beforeEach, describe, expect, it, vi } from "vitest";

const reader = vi.fn();
const writer = vi.fn();
const database = vi.fn(() => reader);
const crmsDatabase = vi.fn(() => writer);

vi.mock("@/lib/db", () => ({ database }));
vi.mock("@/lib/crms-db", () => ({ crmsDatabase }));

const { GET } = await import("@/app/api/ready/route");

beforeEach(() => {
  reader.mockReset();
  writer.mockReset();
  database.mockReset().mockImplementation(() => reader);
  crmsDatabase.mockReset().mockImplementation(() => writer);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("readiness route", () => {
  it("answers 200 once both databases are configured", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ready" });
  });

  it("never queries a database, so a probe every 10 seconds lets a free Neon database sleep", async () => {
    await GET();

    expect(reader).not.toHaveBeenCalled();
    expect(writer).not.toHaveBeenCalled();
  });

  it("stays ready while a database is down, so pages say Couldn't load instead of the site going dark", async () => {
    reader.mockRejectedValue(new Error("Your account or project has exceeded the quota"));

    expect((await GET()).status).toBe(200);
  });

  it("answers 503, without the reason, when the shared database is not configured", async () => {
    database.mockImplementation(() => { throw new Error("CREOMS_DATABASE_URL is not set at secret-host"); });
    const response = await GET();

    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("secret-host");
  });

  it("answers 503 when the crms schema database is not configured", async () => {
    crmsDatabase.mockImplementation(() => { throw new Error("CREOMS_WRITER_DATABASE_URL is not set"); });

    expect((await GET()).status).toBe(503);
  });
});
