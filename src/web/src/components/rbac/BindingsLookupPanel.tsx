import { useTranslation } from "react-i18next";
import type { BindingsLookupResponse, BindingSummaryDto } from "@/api/rbac";
import { ResourceLink } from "@/components/k8s";
import { Badge } from "@/components/ui/Badge";
import { DataTable } from "@/components/ui/DataTable";
import { ResourceErrorState, TableLoadingState } from "@/components/ui/ResourceState";

export function BindingsLookupPanel({
  data,
  isLoading,
  isError,
  error,
  onRetry,
  mode
}: {
  data?: BindingsLookupResponse;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry?: () => void;
  mode: "byRole" | "bySubject";
}) {
  const { t } = useTranslation();

  if (isLoading) return <TableLoadingState rows={3} />;
  if (isError) return <ResourceErrorState error={error} onRetry={onRetry} />;
  if (!data) return null;

  const rows: (BindingSummaryDto & { scopeKind: "RoleBinding" | "ClusterRoleBinding"; id: string })[] = [
    ...(data.roleBindings || []).map((b, i) => ({
      ...b,
      scopeKind: "RoleBinding" as const,
      id: `rb-${b.namespace || ""}-${b.name}-${i}`
    })),
    ...(data.clusterRoleBindings || []).map((b, i) => ({
      ...b,
      scopeKind: "ClusterRoleBinding" as const,
      id: `crb-${b.name}-${i}`
    }))
  ];

  return (
    <div className="grid gap-3 content-start">
      {data.partialAccess && (
        <div className="px-3 py-2 rounded-lg border border-[var(--warn-bd)] bg-[var(--warn-soft)] text-[var(--warn)] text-[12px]">
          {t("rbacLookup.partialAccessNotice")}
        </div>
      )}
      {rows.length === 0 ? (
        <div className="p-4 text-[12.5px] text-[var(--fg-muted)] border border-[var(--border)] rounded-lg bg-[var(--glass-subtle)]">
          {t("rbacLookup.noBindingsFound")}
        </div>
      ) : (
        <DataTable
          rows={rows}
          rowKey={(r) => r.id}
          columns={[
            {
              key: "name",
              label: t("common.name"),
              width: "26%",
              render: (r) => (
                <ResourceLink
                  kind={r.scopeKind}
                  name={r.name}
                  namespace={r.scopeKind === "RoleBinding" ? r.namespace || "default" : undefined}
                  showKindPrefix
                />
              )
            },
            {
              key: "ns",
              label: t("common.namespace"),
              width: "16%",
              render: (r) =>
                r.namespace ? (
                  <span className="mono">{r.namespace}</span>
                ) : (
                  <Badge tone="neu">{t("myPermissions.clusterScope")}</Badge>
                )
            },
            ...(mode === "bySubject"
              ? [
                  {
                    key: "roleRef",
                    label: t("rbac.roleRef"),
                    width: "28%",
                    render: (r: (typeof rows)[number]) => (
                      <ResourceLink
                        kind={r.roleRef.kind}
                        name={r.roleRef.name}
                        namespace={r.roleRef.kind === "Role" ? r.namespace || "default" : undefined}
                        showKindPrefix
                      />
                    )
                  }
                ]
              : []),
            {
              key: "subjects",
              label: t("rbac.subjects"),
              render: (r) => (
                <div className="flex flex-wrap gap-1">
                  {(r.subjects || []).map((s, idx) => (
                    <Badge key={idx} tone="neu">
                      <span className="mono">
                        {s.kind}/{s.namespace ? `${s.namespace}/` : ""}
                        {s.name}
                      </span>
                    </Badge>
                  ))}
                </div>
              )
            }
          ]}
        />
      )}
    </div>
  );
}
