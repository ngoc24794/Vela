import { ApiError } from "@/api/http";

const K8S_KEY_RE = /^[-._a-zA-Z0-9]+$/;

export function validateK8sKeyName(key: string, existingKeys: string[] = []): string | null {
  const trimmed = key.trim();
  if (!trimmed) return "Key name is required.";
  if (trimmed.length > 253) return "Key name must be 253 characters or fewer.";
  if (!K8S_KEY_RE.test(trimmed)) return "Key must match [-._a-zA-Z0-9]+.";
  if (existingKeys.includes(trimmed)) return `Duplicate key "${trimmed}".`;
  return null;
}

export function formatApiErrorMessage(err: unknown, fallback = "Operation failed"): string {
  if (err instanceof ApiError) {
    const code = err.errorCode ? `[${err.errorCode}] ` : "";
    return `${err.status} ${code}${err.detail}`;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}
