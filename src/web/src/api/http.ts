import type { ProblemDetails } from "./types";

export interface ApiProblemPayload extends ProblemDetails {
  message?: string;
  serverYaml?: string;
  serverResourceVersion?: string;
  serverGeneration?: number;
  conflictingFields?: string[];
}

export class ApiError extends Error {
  status: number;
  errorCode: string;
  detail: string;
  correlationId?: string;
  k8sDenial?: ProblemDetails["k8sDenial"];
  payload?: ApiProblemPayload;

  constructor(problem: ApiProblemPayload) {
    const detail = String(problem.detail || problem.message || problem.title || `Request failed (${problem.status})`);
    super(detail);
    this.name = "ApiError";
    this.status = problem.status;
    this.errorCode = problem.errorCode || `HTTP_${problem.status}`;
    this.detail = detail;
    this.correlationId = problem.correlationId;
    this.k8sDenial = problem.k8sDenial;
    this.payload = problem;
  }
}

let csrfToken = "";
let onUnauthorized: (() => void) | null = null;
let onMustChangePassword: (() => void) | null = null;

export function setApiCsrfToken(token: string) {
  csrfToken = token;
}

export function getApiCsrfToken() {
  return csrfToken;
}

export function registerApiAuthHandlers(handlers: {
  onUnauthorized?: () => void;
  onMustChangePassword?: () => void;
}) {
  onUnauthorized = handlers.onUnauthorized || null;
  onMustChangePassword = handlers.onMustChangePassword || null;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (MUTATING_METHODS.has(method) && csrfToken && path !== "/api/v1/auth/login") {
    headers.set("X-CSRF-TOKEN", csrfToken);
  }

  const res = await fetch(path, {
    ...init,
    method,
    headers,
    credentials: "include"
  });

  if (!res.ok) {
    let problem: ProblemDetails = { status: res.status, title: res.statusText };
    try {
      const parsed = (await res.json()) as Partial<ProblemDetails>;
      problem = { ...problem, ...parsed, status: parsed.status ?? res.status };
    } catch {
      // non-JSON error body
    }

    if (res.status === 401 && path !== "/api/v1/auth/login") {
      onUnauthorized?.();
    } else if (res.status === 403 && problem.errorCode === "PASSWORD_CHANGE_REQUIRED") {
      onMustChangePassword?.();
    }
    throw new ApiError(problem);
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
