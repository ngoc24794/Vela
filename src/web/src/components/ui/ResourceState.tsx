import { useTranslation } from "react-i18next";
import { ApiError } from "@/api/http";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { Skeleton } from "./Skeleton";

export function ResourceErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  const apiErr = error instanceof ApiError ? error : null;
  const is403 = apiErr?.status === 403;

  return (
    <div
      role="alert"
      className="px-4 py-3 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] flex items-center justify-between gap-3 shrink-0"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <strong>{is403 ? t("errors.FORBIDDEN_TITLE") : t("errors.REQUEST_FAILED")}</strong>
          {apiErr?.errorCode && <Badge tone="err">{apiErr.errorCode}</Badge>}
        </div>
        <div className="text-[12.5px] mt-0.5 text-[var(--fg)]">
          {apiErr?.detail || (error instanceof Error ? error.message : t("errors.UNKNOWN"))}
        </div>
        {is403 && apiErr?.k8sDenial && (
          <div className="text-[12px] mt-1 font-mono text-[var(--fg)] bg-[var(--glass-subtle)] border border-[var(--border)] rounded px-2 py-1 inline-block">
            {t("errors.REQUIRED_PERMISSION", {
              verb: apiErr.k8sDenial.verb || "*",
              resource: apiErr.k8sDenial.resource || "*",
              group: apiErr.k8sDenial.apiGroup || "core",
              namespace: apiErr.k8sDenial.namespace || "cluster"
            })}
          </div>
        )}
        {is403 && (
          <div className="text-[12px] mt-1 text-[var(--fg-muted)]">
            {t("errors.FORBIDDEN_K8S_HINT")}
          </div>
        )}
      </div>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      )}
    </div>
  );
}

export function TableLoadingState({ rows = 6 }: { rows?: number }) {
  return (
    <div className="card glass grid gap-3 flex-1 min-h-0 content-start" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-6 w-full" />
      ))}
    </div>
  );
}
