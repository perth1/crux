import { describe, expect, it } from "vitest";

import { DEFAULT_AFTER_LOGIN, isPublicPath, safeNextPath } from "@/lib/auth/redirect";

describe("safeNextPath", () => {
  it("keeps internal paths with query and hash", () => {
    expect(safeNextPath("/p/123/holdings?sort=value#top")).toBe("/p/123/holdings?sort=value#top");
  });

  it.each([
    [null],
    [undefined],
    [""],
    ["dashboard"],
    ["https://evil.example/steal"],
    ["//evil.example"],
    ["/\\evil.example"],
    ["javascript:alert(1)"],
  ])("falls back to the default for %s", (input) => {
    expect(safeNextPath(input)).toBe(DEFAULT_AFTER_LOGIN);
  });

  it("does not bounce back to auth routes", () => {
    expect(safeNextPath("/login")).toBe(DEFAULT_AFTER_LOGIN);
    expect(safeNextPath("/auth/callback?code=x")).toBe(DEFAULT_AFTER_LOGIN);
  });
});

describe("isPublicPath", () => {
  it("matches whole segments only", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/auth/callback")).toBe(true);
    expect(isPublicPath("/loginx")).toBe(false);
    expect(isPublicPath("/dashboard")).toBe(false);
  });
});
