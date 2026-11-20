// Real CodeMirror 6 Mount + Aligned Side-by-Side YAML Diff & 409 Per-Hunk Merge
window.renderYamlEditor = function (opts) {
  const { editing, conflict, hunks, esc } = opts;

  let diffHtml = "";
  if (conflict) {
    diffHtml = `
      <div class="banner alert-warn">
        <div><strong>409 Conflict:</strong> Modified concurrently on cluster. <strong>No force apply in MVP</strong> — accept cluster or local hunks below, then merge.</div>
        <button class="btn btn-sm btn-primary" id="btnReloadMerge">Apply Merged Result</button>
      </div>
      <div class="card glass" style="padding:0;overflow:hidden;margin-bottom:12px">
        <div style="display:grid;grid-template-columns:1fr 1fr;background:var(--overlay-elevated);border-bottom:1px solid var(--border);padding:8px 12px;font-size:12px" class="mono">
          <span style="color:var(--warn);font-weight:700">Cluster Latest (resourceVersion: 482999)</span>
          <span style="color:var(--accent);font-weight:700">Your Local Draft (Merged Preview)</span>
        </div>
        ${hunks.map((h, i) => `
          <div style="border-bottom:1px solid var(--border)">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 12px;background:var(--glass-subtle);font-size:11.5px">
              <span class="mono">Hunk #${i + 1} (lines ${h.lines}) · Choice: <strong>${h.choice || "pending"}</strong></span>
              <div style="display:flex;gap:6px">
                <button class="btn btn-sm ${h.choice === "theirs" ? "btn-primary" : ""}" data-hunk="${i}" data-choice="theirs">Accept Theirs</button>
                <button class="btn btn-sm ${h.choice === "ours" ? "btn-primary" : ""}" data-hunk="${i}" data-choice="ours">Accept Ours</button>
              </div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;font-family:var(--mono);font-size:12px;line-height:1.6">
              <div style="padding:8px 12px;border-right:1px solid var(--border);background:rgba(244,63,94,0.08)">
                ${h.theirs.map((l, idx) => `<div><span style="color:var(--fg-dim);margin-right:8px">${h.startLine + idx}</span><span style="color:var(--err);font-weight:600">- ${esc(l)}</span></div>`).join("")}
              </div>
              <div style="padding:8px 12px;background:rgba(16,185,129,0.08)">
                ${h.ours.map((l, idx) => `<div><span style="color:var(--fg-dim);margin-right:8px">${h.startLine + idx}</span><span style="color:var(--ok);font-weight:600">+ ${esc(l)}</span></div>`).join("")}
              </div>
            </div>
          </div>`).join("")}
      </div>`;
  }

  return `
    ${diffHtml}
    <div class="cm-editor-box fill-box">
      <div class="cm-toolbar" style="flex-shrink:0">
        <span class="mono" style="font-size:11.5px;color:#94a3b8">CodeMirror 6 (Real Bundle) · YAML · Fold &amp; Search (Ctrl+F)</span>
        <div style="display:flex;gap:6px">
          ${!editing
            ? `<button class="btn btn-sm btn-primary" id="btnEditYaml">Edit YAML</button>`
            : `<button class="btn btn-sm" id="btnSim409">Simulate 409</button><button class="btn btn-sm" id="btnCancelYaml">Cancel</button><button class="btn btn-sm btn-primary" id="btnSaveYaml">Review &amp; Save</button>`}
        </div>
      </div>
      <div id="cm6Mount"></div>
    </div>`;
};
