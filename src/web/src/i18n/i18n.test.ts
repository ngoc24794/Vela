import { describe, expect, it } from "vitest";
import { resources } from "./index";

function flattenKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

describe("i18n translation key parity", () => {
  it("has matching keys between en and vi translations", () => {
    const enKeys = flattenKeys(resources.en.translation as Record<string, unknown>);
    const viKeys = flattenKeys(resources.vi.translation as Record<string, unknown>);

    const missingInVi = enKeys.filter((k) => !viKeys.includes(k));
    const missingInEn = viKeys.filter((k) => !enKeys.includes(k));

    expect(missingInVi, `Missing in vi: ${missingInVi.join(", ")}`).toEqual([]);
    expect(missingInEn, `Missing in en: ${missingInEn.join(", ")}`).toEqual([]);
  });
});
