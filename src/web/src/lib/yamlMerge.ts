export interface DiffLine {
  type: "same" | "add" | "del";
  text: string;
}

export interface ConflictHunk {
  id: number;
  ours: string[];
  theirs: string[];
  contextBefore: string[];
  contextAfter: string[];
}

export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = beforeText.split(/\r?\n/);
  const b = afterText.split(/\r?\n/);
  const m = a.length;
  const n = b.length;

  // LCS table for clean line-by-line diff (bounded for typical K8s YAML sizes)
  if (m * n > 250_000) {
    const out: DiffLine[] = [];
    const max = Math.max(m, n);
    for (let i = 0; i < max; i++) {
      if (i < m && i < n && a[i] === b[i]) out.push({ type: "same", text: a[i] });
      else {
        if (i < m) out.push({ type: "del", text: a[i] });
        if (i < n) out.push({ type: "add", text: b[i] });
      }
    }
    return out;
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: "del", text: a[i] });
      i++;
    } else {
      out.push({ type: "add", text: b[j] });
      j++;
    }
  }
  while (i < m) out.push({ type: "del", text: a[i++] });
  while (j < n) out.push({ type: "add", text: b[j++] });
  return out;
}

export interface ConflictSegment {
  kind: "same" | "conflict";
  lines?: string[];
  hunk?: ConflictHunk;
}

export function buildConflictSegments(oursText: string, theirsText: string): ConflictSegment[] {
  const diff = computeLineDiff(theirsText, oursText);
  const segments: ConflictSegment[] = [];
  let hunkId = 1;
  let i = 0;

  while (i < diff.length) {
    if (diff[i].type === "same") {
      const sameLines: string[] = [];
      while (i < diff.length && diff[i].type === "same") {
        sameLines.push(diff[i].text);
        i++;
      }
      segments.push({ kind: "same", lines: sameLines });
    } else {
      const theirs: string[] = [];
      const ours: string[] = [];
      while (i < diff.length && diff[i].type !== "same") {
        if (diff[i].type === "del") theirs.push(diff[i].text);
        else ours.push(diff[i].text);
        i++;
      }
      const prevSame = segments.length > 0 && segments[segments.length - 1].kind === "same"
        ? (segments[segments.length - 1].lines || []).slice(-2)
        : [];
      segments.push({
        kind: "conflict",
        hunk: {
          id: hunkId++,
          ours,
          theirs,
          contextBefore: prevSame,
          contextAfter: []
        }
      });
    }
  }

  return segments;
}

export function resolveConflictSegments(
  segments: ConflictSegment[],
  choices: Record<number, "ours" | "theirs">
): string {
  const out: string[] = [];
  for (const seg of segments) {
    if (seg.kind === "same" && seg.lines) {
      out.push(...seg.lines);
    } else if (seg.kind === "conflict" && seg.hunk) {
      const pick = choices[seg.hunk.id] || "ours";
      out.push(...(pick === "ours" ? seg.hunk.ours : seg.hunk.theirs));
    }
  }
  return out.join("\n");
}
