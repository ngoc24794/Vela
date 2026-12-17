import { useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";
import { resolveResourceRoute } from "./resourceRoutes";

export interface ResourceLinkProps {
  kind: string;
  name: string;
  namespace?: string;
  label?: string;
  className?: string;
  showKindPrefix?: boolean;
}

export function ResourceLink({
  kind,
  name,
  namespace,
  label,
  className,
  showKindPrefix = false
}: ResourceLinkProps) {
  const navigate = useNavigate();
  const route = resolveResourceRoute(kind, name, namespace);
  const display = label ?? (showKindPrefix ? `${kind}/${name}` : name);

  if (!route) {
    return (
      <Badge tone="neu" className={className}>
        <span className="mono">{display}</span>
      </Badge>
    );
  }

  return (
    <button
      type="button"
      onClick={() => navigate(route)}
      className={cn(
        "mono text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-semibold text-left",
        className
      )}
    >
      {display}
    </button>
  );
}
