import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";
import { Input } from "./Input";
import { Dialog } from "./Overlay";

export interface ConfirmDeleteDialogProps {
  open: boolean;
  onClose: () => void;
  kind: string;
  namespace?: string;
  name: string;
  busy?: boolean;
  onConfirm: () => Promise<void> | void;
}

export function ConfirmDeleteDialog({
  open,
  onClose,
  kind,
  namespace,
  name,
  busy = false,
  onConfirm
}: ConfirmDeleteDialogProps) {
  const { t } = useTranslation();
  const [typed, setTyped] = React.useState("");

  React.useEffect(() => {
    if (open) setTyped("");
  }, [open, name]);

  const matches = typed.trim() === name;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`${t("common.delete")} ${kind}`}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="danger"
            disabled={!matches || busy}
            onClick={() => void onConfirm()}
          >
            {busy ? "..." : `${t("common.delete")} ${name}`}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="text-[13px] text-[var(--fg-muted)]">
          {t("mutations.confirmDeletePrompt", { kind, target: namespace ? `${namespace}/${name}` : name })}
        </p>
        <div>
          <label className="block text-[12px] font-semibold mb-1">
            {t("mutations.typeToConfirm", { name })}
          </label>
          <Input
            autoFocus
            className="mono"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={name}
            aria-label={`Confirm delete ${name}`}
          />
        </div>
      </div>
    </Dialog>
  );
}
