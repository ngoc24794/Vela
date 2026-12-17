import * as React from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import type { GenericK8sItem } from "@/api/genericResources";
import { useAppStore } from "@/store/useAppStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDeleteDialog } from "@/components/ui/ConfirmDeleteDialog";
import { Drawer } from "@/components/ui/Overlay";
import { Tabs } from "@/components/ui/Tabs";
import { YamlEditorPanel } from "@/components/widgets/YamlEditorPanel";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

export interface DetailFieldDef<T> {
  label: string;
  render: (item: T) => React.ReactNode;
  span?: 1 | 2;
}

export interface DetailSectionDef<T> {
  title: string;
  render: (item: T) => React.ReactNode;
}

export interface ResourceDetailDrawerProps<T extends GenericK8sItem> {
  open: boolean;
  onClose: () => void;
  kind: string;
  item: T | null;
  deletable?: boolean;
  editableYaml?: boolean;
  fields?: DetailFieldDef<T>[];
  sections?: DetailSectionDef<T>[];
  onDeleted?: () => void;
  onApplied?: () => void;
}

export function ResourceDetailDrawer<T extends GenericK8sItem>({
  open,
  onClose,
  kind,
  item,
  deletable = true,
  editableYaml = true,
  fields = [],
  sections = [],
  onDeleted,
  onApplied
}: ResourceDetailDrawerProps<T>) {
  const { t } = useTranslation();
  const { addToast } = useAppStore();
  const [tab, setTab] = React.useState("overview");
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setTab("overview");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !deleteOpen) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, deleteOpen, onClose, item?.name, item?.ns]);

  const yamlQuery = useQuery({
    queryKey: ["resource-yaml", kind.toLowerCase(), item?.ns || "", item?.name || ""],
    queryFn: () => velaApi.getResourceYaml(kind, item!.name, item?.ns),
    enabled: Boolean(open && item?.name),
    retry: false
  });

  if (!open || !item) return null;

  const title = item.ns ? `${kind}: ${item.ns}/${item.name}` : `${kind}: ${item.name}`;
  const labels = Object.entries(item.labels || {});
  const annotations = Object.entries(item.annotations || {});

  const handleDelete = async () => {
    setBusy(true);
    try {
      await velaApi.deleteResource(kind, item.name, item.ns);
      addToast(t("mutations.deleted", { name: item.name }));
      setDeleteOpen(false);
      onClose();
      onDeleted?.();
    } catch (err) {
      addToast(formatApiErrorMessage(err), undefined, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Drawer open={open} onClose={onClose} title={title} closeLabel={t("common.close")}>
        <div className="flex flex-col flex-1 min-h-0 gap-3">
          <div className="flex items-center justify-between gap-2 shrink-0 flex-wrap">
            <Tabs
              value={tab}
              onChange={setTab}
              items={[
                { id: "overview", label: t("common.overview").toUpperCase() },
                { id: "yaml", label: t("common.yaml").toUpperCase() }
              ]}
            />
            {deletable && (
              <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>
                {t("common.delete")}
              </Button>
            )}
          </div>

          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {tab === "overview" ? (
              <div className="main-scroll grid gap-3 content-start">
                <div className="card glass">
                  <h4 className="font-bold text-[13.5px] mb-2">{t("common.metadata")}</h4>
                  <div className="grid grid-cols-2 gap-2.5 text-[12px]">
                    <div>
                      <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.name")}</div>
                      <div className="mono font-semibold break-all">{item.name}</div>
                    </div>
                    {item.ns && (
                      <div>
                        <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.namespace")}</div>
                        <div className="mono font-semibold">{item.ns}</div>
                      </div>
                    )}
                    <div>
                      <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.age")}</div>
                      <div className="mono">{item.age}</div>
                    </div>
                    {item.resourceVersion && (
                      <div>
                        <div className="text-[11px] uppercase text-[var(--fg-dim)]">{t("common.resourceVersion")}</div>
                        <div className="mono">{item.resourceVersion}</div>
                      </div>
                    )}
                    {fields.map((f, idx) => (
                      <div key={idx} className={f.span === 2 ? "col-span-2" : undefined}>
                        <div className="text-[11px] uppercase text-[var(--fg-dim)]">{f.label}</div>
                        <div className="text-[12.5px]">{f.render(item)}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {sections.map((sec, idx) => (
                  <div key={idx} className="card glass">
                    <h4 className="font-bold text-[13.5px] mb-2">{sec.title}</h4>
                    {sec.render(item)}
                  </div>
                ))}

                <div className="card glass">
                  <h4 className="font-bold text-[13.5px] mb-2">{t("common.labels")}</h4>
                  {labels.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {labels.map(([k, v]) => (
                        <Badge key={k} tone="neu">
                          <span className="mono">{k}={v}</span>
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[12px] text-[var(--fg-muted)]">{t("common.none")}</span>
                  )}
                </div>

                {annotations.length > 0 && (
                  <div className="card glass">
                    <h4 className="font-bold text-[13.5px] mb-2">{t("common.annotations")}</h4>
                    <div className="grid gap-1.5 text-[11.5px]">
                      {annotations.map(([k, v]) => (
                        <div key={k} className="p-1.5 rounded bg-[var(--glass-subtle)] border border-[var(--border)] break-all">
                          <span className="mono font-semibold text-[var(--fg)]">{k}:</span>{" "}
                          <span className="mono text-[var(--fg-muted)]">{v}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <YamlEditorPanel
                kind={kind.toLowerCase()}
                name={item.name}
                namespace={item.ns}
                initialYaml={yamlQuery.data?.yaml || ""}
                resourceVersion={yamlQuery.data?.resourceVersion ?? item.resourceVersion}
                generation={yamlQuery.data?.generation}
                readOnly={!editableYaml}
                onApplied={() => {
                  void yamlQuery.refetch();
                  onApplied?.();
                }}
              />
            )}
          </div>
        </div>
      </Drawer>

      <ConfirmDeleteDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        kind={kind}
        namespace={item.ns}
        name={item.name}
        busy={busy}
        onConfirm={handleDelete}
      />
    </>
  );
}
