import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET } from "../src/app/api/v1/health/route";

describe("GET /api/v1/health", () => {
  it("returns milestone 0 readiness payload with request ID and no secrets", async () => {
    const request = new NextRequest("http://localhost:3000/api/v1/health", {
      headers: { "x-request-id": "test-req-1234" },
    });

    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBe("test-req-1234");

    const body = (await response.json()) as Record<string, unknown>;
    expect(body.status).toBe("ok");
    expect(body.service).toBe("kwoms");
    expect(body.milestone).toBe(0);
    expect(body.requestId).toBe("test-req-1234");
    expect(typeof body.envValid).toBe("boolean");
    expect(typeof body.databaseConfigured).toBe("boolean");
    expect(JSON.stringify(body)).not.toContain("DATABASE_URL");
    expect(JSON.stringify(body)).not.toContain("AUTH_COOKIE_SECRET");
  });
});
