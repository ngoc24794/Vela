import * as React from "react";
import { useTranslation } from "react-i18next";
import { isMockMode, velaApi } from "@/api/client";
import { ApiError } from "@/api/http";
import { useAppStore } from "@/store/useAppStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CodeEditor } from "@/components/widgets/CodeEditor";
import { formatApiErrorMessage } from "@/lib/k8sValidation";
import {
  buildConflictSegments,
  computeLineDiff,
  resolveConflictSegments,
  type ConflictSegment
} from "@/lib/yamlMerge";

export interface YamlEditorPanelProps {
  kind: string;
  name: string;
  namespace?: string;
  initialYaml: string;
  resourceVersion?: string;
  generation?: number;
  readOnly?: boolean;
  onApplied?: () => void;
}

export function buildSimulatedConflictPair(baseYaml: string): { ours: string; theirs: string; serverRv: string } {
  let ours = baseYaml;
  let theirs = baseYaml;
  if (/replicas:\s*\d+/.test(baseYaml)) {
    ours = ours.replace(/replicas:\s*\d+/, "replicas: 4");
    theirs = theirs.replace(/replicas:\s*\d+/, "replicas: 5");
  }
  if (/v1\.\d+\.\d+/.test(baseYaml)) {
    ours = ours.replace(/v1\.\d+\.\d+/, "v1.8.4-rc1");
    theirs = theirs.replace(/v1\.\d+\.\d+/, "v1.8.3");
  }
  if (ours === theirs) {
    ours = `${baseYaml}\n# local-edit: true`;
    theirs = `${baseYaml}\n# cluster-edit: true`;
  }
  return { ours, theirs, serverRv: "482999" };
}

function renderYamlValue(val: string, isLight: boolean): React.ReactNode {
  const trimmed = val.trim();
  if (!trimmed) return val;
  if (trimmed.startsWith("#")) {
    return <span className={isLight ? "text-slate-500 italic" : "text-slate-400 italic"}>{val}</span>;
  }
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return <span className={isLight ? "text-emerald-700" : "text-emerald-300"}>{val}</span>;
  }
  if (/^(-?\d+(\.\d+)?|true|false|null|~)$/i.test(trimmed)) {
    return <span className={isLight ? "text-amber-700 font-semibold" : "text-amber-300 font-semibold"}>{val}</span>;
  }
  return <span className={isLight ? "text-slate-800" : "text-slate-200"}>{val}</span>;
}

function renderYamlSyntaxLine(line: string, isLight: boolean): React.ReactNode {
  const commentMatch = line.match(/^(\s*)(#.*)$/);
  if (commentMatch) {
    return (
      <>
        {commentMatch[1]}
        <span className={isLight ? "text-slate-500 italic" : "text-slate-400 italic"}>{commentMatch[2]}</span>
      </>
    );
  }
  const kvMatch = line.match(/^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+)(:)(\s*)(.*)$/);
  if (kvMatch) {
    const [, indent, key, colon, space, rest] = kvMatch;
    return (
      <>
        <span className={isLight ? "text-indigo-600" : "text-indigo-400"}>{indent}</span>
        <span className={isLight ? "text-sky-700 font-semibold" : "text-cyan-300 font-semibold"}>{key}</span>
        <span className={isLight ? "text-slate-500" : "text-slate-400"}>{colon}</span>
        {space}
        {renderYamlValue(rest, isLight)}
      </>
    );
  }
  const listMatch = line.match(/^(\s*-\s+)(.*)$/);
  if (listMatch) {
    return (
      <>
        <span className={isLight ? "text-indigo-600 font-semibold" : "text-indigo-400 font-semibold"}>{listMatch[1]}</span>
        {renderYamlValue(listMatch[2], isLight)}
      </>
    );
  }
  return line;
}

export function YamlEditorPanel({
  kind,
  name,
  namespace,
  initialYaml,
  resourceVersion,
  generation,
  readOnly = false,
  onApplied
}: YamlEditorPanelProps) {
  const { t } = useTranslation();
  const { theme, addToast } = useAppStore();

  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(initialYaml);
  const [baseYaml, setBaseYaml] = React.useState(initialYaml);
  const [rv, setRv] = React.useState(resourceVersion);
  const [gen, setGen] = React.useState(generation);
  const [busy, setBusy] = React.useState(false);
  const [dryRunDiff, setDryRunDiff] = React.useState<ReturnType<typeof computeLineDiff> | null>(null);
  const [conflictSegments, setConflictSegments] = React.useState<ConflictSegment[] | null>(null);
  const [conflictingFields, setConflictingFields] = React.useState<string[]>([]);
  const [hunkChoices, setHunkChoices] = React.useState<Record<number, "ours" | "theirs">>({});
  const [serverRvOnConflict, setServerRvOnConflict] = React.useState<string | undefined>(undefined);
  const [serverGenOnConflict, setServerGenOnConflict] = React.useState<number | undefined>(undefined);
  const [showMergedPreview, setShowMergedPreview] = React.useState(false);

  React.useEffect(() => {
    setDraft(initialYaml);
    setBaseYaml(initialYaml);
    setRv(resourceVersion);
    setGen(generation);
    setDryRunDiff(null);
    setConflictSegments(null);
    setConflictingFields([]);
    setServerRvOnConflict(undefined);
    setServerGenOnConflict(undefined);
    setShowMergedPreview(false);
  }, [initialYaml, resourceVersion, generation, name, namespace]);

  const enterConflictMerge = async (
    serverYaml?: string,
    latestRv?: string,
    fields?: string[],
    oursOverride?: string,
    latestGen?: number
  ) => {
    let theirs = serverYaml;
    let resolvedRv = latestRv;
    let resolvedGen = latestGen;
    if (!theirs) {
      try {
        const fetched = await velaApi.getResourceYaml(kind, name, namespace);
        theirs = fetched.yaml;
        if (resolvedRv === undefined) resolvedRv = fetched.resourceVersion;
        if (resolvedGen === undefined) resolvedGen = fetched.generation;
      } catch {
        theirs = buildSimulatedConflictPair(baseYaml).theirs;
      }
    }
    const oursText = oursOverride ?? draft;
    const segs = buildConflictSegments(oursText, theirs);
    const initialChoices: Record<number, "ours" | "theirs"> = {};
    for (const s of segs) {
      if (s.kind === "conflict" && s.hunk) {
        initialChoices[s.hunk.id] = "ours";
      }
    }
    setDraft(oursText);
    setConflictSegments(segs);
    setConflictingFields(fields || []);
    setHunkChoices(initialChoices);
    setServerRvOnConflict(resolvedRv || rv);
    setServerGenOnConflict(resolvedGen !== undefined ? resolvedGen : gen);
    setDryRunDiff(null);
    setShowMergedPreview(false);
  };

  const handle409Error = async (err: ApiError) => {
    const p = err.payload;
    const serverYaml = typeof p?.serverYaml === "string" ? p.serverYaml : undefined;
    const serverRv = typeof p?.serverResourceVersion === "string" ? p.serverResourceVersion : undefined;
    const serverGen = typeof p?.serverGeneration === "number" ? p.serverGeneration : undefined;
    const fields = Array.isArray(p?.conflictingFields) ? p.conflictingFields.map(String) : [];
    await enterConflictMerge(serverYaml, serverRv, fields, undefined, serverGen);
  };

  const handleDryRun = async () => {
    setBusy(true);
    try {
      await velaApi.applyResourceYaml(kind, name, namespace, draft, rv, true, gen);
      setDryRunDiff(computeLineDiff(baseYaml, draft));
      addToast(t("yaml.dryRunOk"));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        await handle409Error(err);
      } else {
        addToast(formatApiErrorMessage(err), undefined, "err");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async (yamlToApply = draft, applyRv = rv, applyGen = gen) => {
    setBusy(true);
    try {
      const res = await velaApi.applyResourceYaml(kind, name, namespace, yamlToApply, applyRv, false, applyGen);
      setBaseYaml(res.yaml || yamlToApply);
      setDraft(res.yaml || yamlToApply);
      if (res.resourceVersion) setRv(res.resourceVersion);
      if (res.generation !== undefined) setGen(res.generation);
      setEditing(false);
      setDryRunDiff(null);
      setConflictSegments(null);
      setConflictingFields([]);
      setShowMergedPreview(false);
      addToast(t("yaml.applied"));
      onApplied?.();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        await handle409Error(err);
      } else {
        addToast(formatApiErrorMessage(err), undefined, "err");
      }
    } finally {
      setBusy(false);
    }
  };

  const mergedYaml = React.useMemo(
    () => (conflictSegments ? resolveConflictSegments(conflictSegments, hunkChoices) : draft),
    [conflictSegments, hunkChoices, draft]
  );

  // Compute line numbers for aligned side-by-side rendering
  const conflictRenderRows = React.useMemo(() => {
    if (!conflictSegments) return [];
    let oursLine = 1;
    let theirsLine = 1;
    return conflictSegments.map((seg) => {
      if (seg.kind === "same" && seg.lines) {
        const startO = oursLine;
        const startT = theirsLine;
        oursLine += seg.lines.length;
        theirsLine += seg.lines.length;
        return { ...seg, startO, startT };
      }
      if (seg.kind === "conflict" && seg.hunk) {
        const startO = oursLine;
        const startT = theirsLine;
        oursLine += seg.hunk.ours.length;
        theirsLine += seg.hunk.theirs.length;
        return { ...seg, startO, startT };
      }
      return { ...seg, startO: oursLine, startT: theirsLine };
    });
  }, [conflictSegments]);

  const isLight = theme === "light";

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      {conflictSegments && (
        <div
          role="alert"
          className="px-3 py-2 rounded-lg border border-[var(--warn-bd)] bg-[var(--warn-soft)] text-[var(--warn)] flex items-center justify-between text-[12.5px] shrink-0 flex-wrap gap-2"
        >
          <div className="flex items-center gap-2 flex-wrap">
            <span>
              <strong>{t("yaml.conflictTitle")}:</strong> {t("yaml.conflictHint")}
            </span>
            {conflictingFields.length > 0 && (
              <Badge tone="warn">{conflictingFields.join(", ")}</Badge>
            )}
          </div>
          <div className="flex gap-1.5 flex-wrap">
            <Button size="sm" onClick={() => setShowMergedPreview((v) => !v)}>
              {showMergedPreview ? t("yaml.backToMerge") : t("yaml.previewMerged")}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setConflictSegments(null);
                setShowMergedPreview(false);
              }}
            >
              {t("common.cancel")}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() => {
                setDraft(mergedYaml);
                void handleApply(mergedYaml, serverRvOnConflict, serverGenOnConflict);
              }}
            >
              {t("yaml.applyMerged")}
            </Button>
          </div>
        </div>
      )}

      <div className="card glass fill-card !p-0">
        <div className="flex items-center justify-between px-3 py-2 bg-[var(--overlay-elevated)] border-b border-[var(--border)] shrink-0 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <span className="mono text-[11.5px] text-[var(--fg-muted)]">
              CodeMirror 6 · YAML {readOnly ? `(${t("common.readOnlyYaml")})` : ""}
            </span>
            {rv && <Badge tone="neu">rv {rv}</Badge>}
          </div>
          {!readOnly && (
            <div className="flex gap-1.5 flex-wrap">
              {!editing ? (
                <Button size="sm" variant="primary" onClick={() => setEditing(true)}>
                  {t("yaml.edit")}
                </Button>
              ) : (
                <>
                  {isMockMode() && (
                    <Button
                      size="sm"
                      onClick={() => {
                        const sim = buildSimulatedConflictPair(baseYaml);
                        void enterConflictMerge(sim.theirs, sim.serverRv, ["spec.replicas", "spec.template.spec.containers[0].image"], sim.ours);
                      }}
                    >
                      Simulate 409
                    </Button>
                  )}
                  <Button size="sm" disabled={busy} onClick={() => void handleDryRun()}>
                    {t("yaml.dryRun")}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditing(false);
                      setDraft(baseYaml);
                      setDryRunDiff(null);
                      setConflictSegments(null);
                      setShowMergedPreview(false);
                    }}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleApply()}>
                    {t("yaml.apply")}
                  </Button>
                </>
              )}
            </div>
          )}
        </div>

        {conflictSegments ? (
          showMergedPreview ? (
            <CodeEditor value={mergedYaml} language="yaml" readOnly />
          ) : (
            <div
              className={`flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-2.5 mono text-[12px] ${
                isLight ? "bg-[#f8fafc] text-slate-800" : "bg-[#060b16] text-slate-200"
              }`}
            >
              {conflictRenderRows.map((seg, idx) =>
                seg.kind === "same" && seg.lines ? (
                  <div key={`same-${idx}`} className="grid grid-cols-2 gap-2 shrink-0">
                    <div className="grid">
                      {seg.lines.map((line, li) => (
                        <div key={li} className="flex gap-2 px-2 py-0.5">
                          <span className="w-7 text-right select-none opacity-60 text-[var(--fg-dim)]">{seg.startO + li}</span>
                          <span className="whitespace-pre-wrap">{renderYamlSyntaxLine(line, isLight)}</span>
                        </div>
                      ))}
                    </div>
                    <div className="grid">
                      {seg.lines.map((line, li) => (
                        <div key={li} className="flex gap-2 px-2 py-0.5">
                          <span className="w-7 text-right select-none opacity-60 text-[var(--fg-dim)]">{seg.startT + li}</span>
                          <span className="whitespace-pre-wrap">{renderYamlSyntaxLine(line, isLight)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : seg.hunk ? (
                  <div
                    key={`hunk-${seg.hunk.id}`}
                    className="rounded-lg border border-[var(--warn-bd)] overflow-hidden shrink-0"
                  >
                    <div className="flex items-center justify-between px-3 py-1.5 bg-[var(--overlay-elevated)] border-b border-[var(--border)]">
                      <span className="text-[11px] font-bold text-[var(--warn)]">
                        Conflict Hunk #{seg.hunk.id}
                      </span>
                      <div className="flex gap-1.5">
                        <Button
                          size="sm"
                          variant={hunkChoices[seg.hunk.id] === "ours" ? "primary" : "ghost"}
                          onClick={() => setHunkChoices((c) => ({ ...c, [seg.hunk!.id]: "ours" }))}
                        >
                          {t("yaml.acceptOurs")}
                        </Button>
                        <Button
                          size="sm"
                          variant={hunkChoices[seg.hunk.id] === "theirs" ? "primary" : "ghost"}
                          onClick={() => setHunkChoices((c) => ({ ...c, [seg.hunk!.id]: "theirs" }))}
                        >
                          {t("yaml.acceptTheirs")}
                        </Button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[var(--border)]">
                      <div className={isLight ? "p-2 bg-emerald-50" : "p-2 bg-emerald-950/35"}>
                        <div className={`text-[10.5px] uppercase font-bold mb-1 ${isLight ? "text-emerald-700" : "text-emerald-300"}`}>
                          Ours (Draft)
                        </div>
                        {seg.hunk.ours.length ? (
                          seg.hunk.ours.map((line, li) => (
                            <div key={li} className="flex gap-2">
                              <span className="w-7 text-right select-none opacity-60 text-[var(--fg-dim)]">{seg.startO + li}</span>
                              <span className="whitespace-pre-wrap">{renderYamlSyntaxLine(line, isLight)}</span>
                            </div>
                          ))
                        ) : (
                          <div className="text-[var(--fg-dim)] italic px-2">(removed)</div>
                        )}
                      </div>
                      <div className={isLight ? "p-2 bg-amber-50" : "p-2 bg-amber-950/35"}>
                        <div className={`text-[10.5px] uppercase font-bold mb-1 ${isLight ? "text-amber-700" : "text-amber-300"}`}>
                          Theirs (Cluster)
                        </div>
                        {seg.hunk.theirs.length ? (
                          seg.hunk.theirs.map((line, li) => (
                            <div key={li} className="flex gap-2">
                              <span className="w-7 text-right select-none opacity-60 text-[var(--fg-dim)]">{seg.startT + li}</span>
                              <span className="whitespace-pre-wrap">{renderYamlSyntaxLine(line, isLight)}</span>
                            </div>
                          ))
                        ) : (
                          <div className="text-[var(--fg-dim)] italic px-2">(removed)</div>
                        )}
                      </div>
                    </div>
                  </div>
                ) : null
              )}
            </div>
          )
        ) : dryRunDiff ? (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border)] overflow-hidden">
            <div className="min-h-0 flex flex-col">
              <CodeEditor value={draft} language="yaml" readOnly={!editing} onChange={setDraft} />
            </div>
            <div
              className={`min-h-0 overflow-y-auto p-3 mono text-[12px] ${
                isLight ? "bg-[#f8fafc] text-slate-800" : "bg-[#060b16] text-slate-200"
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="font-bold">{t("yaml.dryRunPreview")}</span>
                <Button size="sm" variant="ghost" onClick={() => setDryRunDiff(null)}>
                  {t("common.close")}
                </Button>
              </div>
              {dryRunDiff.map((d, i) => (
                <div
                  key={i}
                  className={
                    d.type === "add"
                      ? isLight
                        ? "bg-emerald-50 text-emerald-800 px-1.5"
                        : "bg-emerald-950/50 text-emerald-300 px-1.5"
                      : d.type === "del"
                        ? isLight
                          ? "bg-rose-50 text-rose-800 px-1.5"
                          : "bg-rose-950/50 text-rose-300 px-1.5"
                        : "text-[var(--fg-dim)] px-1.5"
                  }
                >
                  {d.type === "add" ? "+ " : d.type === "del" ? "- " : "  "}
                  {d.text}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <CodeEditor value={draft} language="yaml" readOnly={readOnly || !editing} onChange={setDraft} />
        )}
      </div>
    </div>
  );
}
