import * as React from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { velaApi } from "@/api/client";
import { useAppStore } from "@/store/useAppStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Combobox } from "@/components/ui/Combobox";
import { Dialog } from "@/components/ui/Overlay";
import { CodeEditor } from "@/components/widgets/CodeEditor";
import { formatApiErrorMessage } from "@/lib/k8sValidation";

export interface YamlTemplateDef {
  id: string;
  label: string;
  build: (namespace: string) => string;
}

export const YAML_STARTER_TEMPLATES: YamlTemplateDef[] = [
  {
    id: "ConfigMap",
    label: "ConfigMap",
    build: (ns) => `apiVersion: v1
kind: ConfigMap
metadata:
  name: my-config
  namespace: ${ns}
data:
  APP_ENV: production
`
  },
  {
    id: "Deployment",
    label: "Deployment",
    build: (ns) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: my-app
  namespace: ${ns}
  labels:
    app: my-app
spec:
  replicas: 1
  selector:
    matchLabels:
      app: my-app
  template:
    metadata:
      labels:
        app: my-app
    spec:
      containers:
        - name: app
          image: nginx:1.27-alpine
          ports:
            - containerPort: 80
`
  },
  {
    id: "Service",
    label: "Service",
    build: (ns) => `apiVersion: v1
kind: Service
metadata:
  name: my-app
  namespace: ${ns}
spec:
  type: ClusterIP
  selector:
    app: my-app
  ports:
    - name: http
      port: 80
      targetPort: 80
`
  },
  {
    id: "PersistentVolumeClaim",
    label: "PersistentVolumeClaim (PVC)",
    build: (ns) => `apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: my-pvc
  namespace: ${ns}
spec:
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 1Gi
`
  },
  {
    id: "NetworkPolicy",
    label: "NetworkPolicy",
    build: (ns) => `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: deny-all-ingress
  namespace: ${ns}
spec:
  podSelector: {}
  policyTypes:
    - Ingress
`
  },
  {
    id: "CronJob",
    label: "CronJob",
    build: (ns) => `apiVersion: batch/v1
kind: CronJob
metadata:
  name: my-cronjob
  namespace: ${ns}
spec:
  schedule: "0 * * * *"
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: job
              image: busybox:1.36
              command: ["sh", "-c", "date"]
`
  },
  {
    id: "HorizontalPodAutoscaler",
    label: "HorizontalPodAutoscaler (HPA)",
    build: (ns) => `apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: my-app-hpa
  namespace: ${ns}
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: my-app
  minReplicas: 1
  maxReplicas: 5
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 75
`
  },
  {
    id: "Role",
    label: "Role",
    build: (ns) => `apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: pod-reader
  namespace: ${ns}
rules:
  - apiGroups: [""]
    resources: ["pods"]
    verbs: ["get", "list", "watch"]
`
  },
  {
    id: "Namespace",
    label: "Namespace",
    build: () => `apiVersion: v1
kind: Namespace
metadata:
  name: my-namespace
`
  }
];

export interface CreateYamlDialogProps {
  open: boolean;
  onClose: () => void;
  defaultTemplate?: string;
  onCreated?: (result: { kind: string; name: string; namespace?: string }) => void;
}

export function CreateYamlDialog({ open, onClose, defaultTemplate = "ConfigMap", onCreated }: CreateYamlDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { activeNs, addToast } = useAppStore();
  const resolvedNs = activeNs && activeNs !== "ALL" ? activeNs : "default";

  const [templateId, setTemplateId] = React.useState(defaultTemplate);
  const [yamlText, setYamlText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [dryRunResult, setDryRunResult] = React.useState<{ kind: string; name: string } | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const tpl = YAML_STARTER_TEMPLATES.find((x) => x.id === defaultTemplate) || YAML_STARTER_TEMPLATES[0];
    setTemplateId(tpl.id);
    setYamlText(tpl.build(resolvedNs));
    setDryRunResult(null);
    setErrorMsg(null);
  }, [open, defaultTemplate, resolvedNs]);

  const handleTemplateChange = (nextId: string) => {
    setTemplateId(nextId);
    const tpl = YAML_STARTER_TEMPLATES.find((x) => x.id === nextId);
    if (tpl) {
      setYamlText(tpl.build(resolvedNs));
      setDryRunResult(null);
      setErrorMsg(null);
    }
  };

  const handleDryRun = async () => {
    if (!yamlText.trim()) {
      setErrorMsg(t("yaml.emptyError"));
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await velaApi.createResourceYaml(yamlText, true);
      setDryRunResult({ kind: res.kind, name: res.name });
      addToast(t("yaml.dryRunPassed", { kind: res.kind, name: res.name }));
    } catch (err) {
      setDryRunResult(null);
      setErrorMsg(formatApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
    if (!yamlText.trim()) {
      setErrorMsg(t("yaml.emptyError"));
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await velaApi.createResourceYaml(yamlText, false);
      addToast(t("yaml.createdToast", { kind: res.kind, name: res.name }));
      void queryClient.invalidateQueries();
      onCreated?.(res);
      onClose();
    } catch (err) {
      setErrorMsg(formatApiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("yaml.createTitle")}
      size="xl"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button onClick={() => void handleDryRun()} disabled={busy}>
            {t("yaml.dryRunBtn")}
          </Button>
          <Button variant="primary" onClick={() => void handleCreate()} disabled={busy}>
            {busy ? t("yaml.creating") : t("yaml.createBtn")}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-semibold text-[var(--fg-muted)]">{t("yaml.templateLabel")}:</span>
            <Combobox
              id="createYamlTemplateCombo"
              value={templateId}
              onChange={handleTemplateChange}
              options={YAML_STARTER_TEMPLATES.map((tpl) => ({ value: tpl.id, label: tpl.label }))}
              ariaLabel={t("yaml.templateLabel")}
            />
          </div>
          {dryRunResult && (
            <Badge tone="ok">{t("yaml.dryRunPassed", { kind: dryRunResult.kind, name: dryRunResult.name })}</Badge>
          )}
        </div>

        {errorMsg && (
          <div role="alert" className="px-3 py-2 rounded-lg border border-[var(--err-bd)] bg-[var(--err-soft)] text-[var(--err)] text-[12.5px]">
            {errorMsg}
          </div>
        )}

        <div className="h-[380px] rounded-lg border border-[var(--border)] overflow-hidden flex flex-col">
          <CodeEditor value={yamlText} onChange={setYamlText} language="yaml" />
        </div>
      </div>
    </Dialog>
  );
}
