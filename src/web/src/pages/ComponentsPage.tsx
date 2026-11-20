import * as React from "react";
import { useAppStore } from "@/store/useAppStore";
import { Badge, Chip, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox, Radio, Switch } from "@/components/ui/Checkbox";
import { Combobox } from "@/components/ui/Combobox";
import { DataTable } from "@/components/ui/DataTable";
import { DateRangePicker } from "@/components/ui/DateRangePicker";
import { Input, Textarea } from "@/components/ui/Input";
import { Dialog, DropdownMenu, Popover, Tooltip } from "@/components/ui/Overlay";
import { EmptyState, Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";

export function ComponentsPage() {
  const { addToast } = useAppStore();
  const [comboVal, setComboVal] = React.useState("prod");
  const [multiVal, setMultiVal] = React.useState<string[]>(["vela:users"]);
  const [checked, setChecked] = React.useState(true);
  const [radioVal, setRadioVal] = React.useState("a");
  const [sw, setSw] = React.useState(true);
  const [tab, setTab] = React.useState("t1");
  const [popOpen, setPopOpen] = React.useState(false);
  const [dlgOpen, setDlgOpen] = React.useState(false);
  const [dateFrom, setDateFrom] = React.useState("2026-11-19");
  const [dateTo, setDateTo] = React.useState("2026-11-19");

  return (
    <div className="main-scroll grid gap-4 content-start">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[21px] font-bold">Aurora Component Library</h1>
          <div className="text-[12.5px] text-[var(--fg-muted)]">Typed React 19 primitives ported from Direction C</div>
        </div>
        <Badge tone="ok">● Primitives v2 · Unified Check/Radio</Badge>
      </div>

      <div className="card glass grid gap-3">
        <h2 className="text-[14.5px] font-bold">1. Buttons &amp; Feedback</h2>
        <div className="flex flex-wrap gap-2 items-center">
          <Button variant="primary">Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button disabled>Disabled</Button>
          <Button variant="primary" loading>
            Loading
          </Button>
          <Button size="sm" onClick={() => addToast("Undoable toast triggered", () => addToast("Action undone"))}>
            Undo Toast
          </Button>
          <Button size="sm" onClick={() => setDlgOpen(true)}>
            Open Dialog
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card glass grid gap-3">
          <h2 className="text-[14.5px] font-bold">2. Combobox, DatePicker &amp; Overlays</h2>
          <div className="flex flex-wrap gap-2 items-center">
            <Combobox
              value={comboVal}
              onChange={setComboVal}
              options={[
                { value: "prod", label: "prod" },
                { value: "staging", label: "staging" },
                { value: "kube-system", label: "kube-system" }
              ]}
            />
            <Combobox
              multi
              value={multiVal}
              onChange={(v) => setMultiVal((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]))}
              options={[
                { value: "vela:users", label: "vela:users" },
                { value: "vela:dev-team", label: "vela:dev-team" },
                { value: "vela:cluster-admin", label: "vela:cluster-admin" }
              ]}
            />
            <DateRangePicker from={dateFrom} to={dateTo} onChange={(f, to) => { setDateFrom(f); setDateTo(to); }} />
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <Tooltip content="Opaque Aurora Tooltip">
              <Button size="sm">Hover Tooltip</Button>
            </Tooltip>
            <Popover
              open={popOpen}
              onOpenChange={setPopOpen}
              trigger={
                <Button size="sm" onClick={() => setPopOpen((v) => !v)}>
                  Toggle Popover
                </Button>
              }
            >
              <div className="text-[12.5px] w-[200px]">Opaque popover surface over content.</div>
            </Popover>
            <DropdownMenu
              trigger={<Button size="sm">Dropdown Menu ▾</Button>}
              items={[
                { label: "View Logs", onClick: () => addToast("View Logs clicked") },
                { label: "Delete", danger: true, onClick: () => addToast("Delete clicked") }
              ]}
            />
          </div>
        </div>

        <div className="card glass grid gap-3">
          <h2 className="text-[14.5px] font-bold">3. Inputs, Check/Radio, Switch &amp; Badges</h2>
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder="Namespace input..." />
            <Textarea rows={1} defaultValue="LOG_LEVEL=info" />
          </div>
          <div className="flex flex-wrap gap-4 items-center">
            <label className="flex items-center gap-2 text-[12.5px]">
              <Checkbox checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              <span>Checkbox</span>
            </label>
            <label className="flex items-center gap-2 text-[12.5px]">
              <Radio name="cmpR" checked={radioVal === "a"} onChange={() => setRadioVal("a")} />
              <span>Radio A</span>
            </label>
            <label className="flex items-center gap-2 text-[12.5px]">
              <Radio name="cmpR" checked={radioVal === "b"} onChange={() => setRadioVal("b")} />
              <span>Radio B</span>
            </label>
            <Switch checked={sw} onCheckedChange={setSw} label="Demo switch" />
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <StatusBadge status="Running" />
            <StatusBadge status="Pending" />
            <StatusBadge status="CrashLoopBackOff" />
            <Chip active>Active Chip</Chip>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card glass">
          <Tabs value={tab} onChange={setTab} items={[{ id: "t1", label: "Tab One" }, { id: "t2", label: "Tab Two" }]} />
          <div className="text-[12.5px] text-[var(--fg-muted)]">Active tab: {tab}</div>
          <div className="mt-3 grid gap-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        </div>
        <EmptyState title="EmptyState Primitive" description="Reusable empty state with clear-filters action." />
      </div>

      <div className="h-[210px] flex flex-col">
        <DataTable
          rows={[
            { id: "1", name: "api-gateway-7f9b8c-1", status: "Running", restarts: 0 },
            { id: "2", name: "checkout-svc-6d4c9a-2", status: "CrashLoopBackOff", restarts: 6 }
          ]}
          rowKey={(r) => r.id}
          columns={[
            { key: "name", label: "Workload", render: (r) => <span className="mono">{r.name}</span> },
            { key: "status", label: "Status", render: (r) => <StatusBadge status={r.status} /> },
            { key: "restarts", label: "Restarts", render: (r) => <span className="mono">{r.restarts}</span> }
          ]}
        />
      </div>

      <Dialog open={dlgOpen} onClose={() => setDlgOpen(false)} title="Opaque Aurora Dialog" footer={<Button variant="primary" onClick={() => setDlgOpen(false)}>Close</Button>}>
        <p className="text-[13px] text-[var(--fg-muted)]">Dialog surfaces use solid var(--overlay-bg) with zero see-through bleed-through.</p>
      </Dialog>
    </div>
  );
}
