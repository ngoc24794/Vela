// Rebuilt Categorized Component Library (/components) using Part 1 Primitives Kit (Viewport-Locked)
window.renderComponentsPage = function (state, esc, badge, sparklineSvg) {
  const P = window.VelaPrimitives;
  return `<div class="main-scroll">
    <div class="page-head">
      <div>
        <h1 class="page-title">Aurora Component Library</h1>
        <div style="font-size:12.5px;color:var(--fg-muted)">WCAG AA contrast-verified primitives powering Vela</div>
      </div>
      <span class="badge b-ok"><span class="pulse-dot"></span>Primitives v2 · Unified Check/Radio</span>
    </div>

    <!-- 1. Buttons & State Matrix -->
    <div class="card glass aurora-tilt" style="margin-bottom:14px">
      <h2 style="font-size:15px;margin-bottom:6px">1. Buttons (Variants &amp; Measured States)</h2>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px" id="cmpBtnMatrix">
        <button class="btn btn-primary" id="cmpBtnCelebrate">Primary</button>
        <button class="btn btn-primary is-hover">Primary Hover</button>
        <button class="btn btn-primary is-active">Primary Active</button>
        <button class="btn btn-primary is-focus">Primary Focus</button>
        <button class="btn btn-primary" disabled>Primary Disabled</button>
        <button class="btn btn-primary"><span class="btn-spinner"></span> Loading</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <button class="btn">Secondary</button>
        <button class="btn is-hover">Secondary Hover</button>
        <button class="btn btn-ghost">Ghost</button>
        <button class="btn btn-ghost is-hover">Ghost Hover</button>
        <button class="btn btn-danger">Danger</button>
        <button class="btn btn-danger is-hover">Danger Hover</button>
        <button class="btn btn-icon" aria-label="Refresh cluster" title="Icon Button">↻</button>
        <button class="btn btn-toggle" id="cmpToggleBtn" aria-pressed="${!!state.cmpToggle}">Toggle: ${state.cmpToggle ? "ON" : "OFF"}</button>
        <div class="btn-split">
          <button class="btn btn-primary">Deploy</button>
          <button class="btn btn-primary" aria-label="More deploy options">▾</button>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
        <div class="segmented" role="group" aria-label="Density"><button class="seg-btn active" data-seg>Compact</button><button class="seg-btn" data-seg>Standard</button></div>
        <button class="btn btn-sm" id="cmpUndoToastBtn">Undo Toast</button>
        <button class="btn btn-sm" id="cmpShortcutsBtn">Shortcuts (?)</button>
        <button class="btn btn-sm" id="cmpCoachBtn">Coach Mark</button>
      </div>
    </div>

    <!-- 2. Custom Combobox, Tag Input, Unified Checkbox/Radio, Switch -->
    <div class="grid-2">
      <div class="card glass aurora-tilt">
        <h2 style="font-size:15px;margin-bottom:8px">2. Custom ARIA Combobox, Tag Input &amp; Unified Check/Radio</h2>
        <div class="grid-2" style="margin-bottom:10px">
          <div class="field">
            <label for="cmpComboSingle">Grouped Searchable Combobox</label>
            ${P.renderCombobox({
              id: "cmpComboSingle",
              value: state.cmpComboVal || "prod",
              open: state.openCombo === "cmpComboSingle",
              query: state.comboQuery || "",
              groups: true,
              options: [
                { value: "prod", label: "prod", group: "Namespaces" },
                { value: "staging", label: "staging", group: "Namespaces" },
                { value: "kube-system", label: "kube-system", group: "System" }
              ],
              esc
            })}
          </div>
          <div class="field">
            <label for="cmpComboMulti">Multi-Select Combobox</label>
            ${P.renderCombobox({
              id: "cmpComboMulti",
              value: state.cmpMultiVal || ["vela:users"],
              multi: true,
              open: state.openCombo === "cmpComboMulti",
              query: state.comboQuery || "",
              options: [
                { value: "vela:users", label: "vela:users" },
                { value: "vela:dev-team", label: "vela:dev-team" },
                { value: "vela:cluster-admin", label: "vela:cluster-admin" }
              ],
              esc
            })}
          </div>
        </div>
        <div class="field">
          <label>Tag Input (Kubernetes Groups)</label>
          <div class="v-tags">
            ${(state.cmpTags || ["vela:dev-team", "vela:users"]).map((tg, i) => `<span class="v-tag-chip">${esc(tg)}<button type="button" data-rm-tag="${i}" aria-label="Remove ${esc(tg)}">×</button></span>`).join("")}
            <input id="cmpTagInput" class="input" style="border:none;padding:2px 4px;width:120px;background:transparent" placeholder="Add group...">
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:14px">
          <label style="display:flex;align-items:center;gap:7px;font-size:12.5px">
            <button type="button" class="v-switch" id="cmpSwitch" role="switch" aria-checked="${!!state.cmpSwitch}" aria-label="Auto follow"><span class="v-switch-thumb"></span></button>
            Switch
          </label>
          <label style="display:flex;align-items:center;gap:6px;font-size:12.5px"><input type="checkbox" class="v-check" checked> Checked</label>
          <label style="display:flex;align-items:center;gap:6px;font-size:12.5px"><input type="checkbox" class="v-check" id="cmpIndetCheck"> Indeterminate</label>
          <label style="display:flex;align-items:center;gap:6px;font-size:12.5px"><input type="radio" class="v-radio" name="cmpRad" checked> Radio A</label>
          <label style="display:flex;align-items:center;gap:6px;font-size:12.5px"><input type="radio" class="v-radio" name="cmpRad"> Radio B</label>
        </div>
      </div>

      <!-- 3. Scrollable Area with Fade Edges + Custom Scrollbar + Stepper -->
      <div class="card glass aurora-tilt">
        <h2 style="font-size:15px;margin-bottom:8px">3. Custom Scrollbar, Fade Edges &amp; Stepper</h2>
        <div class="scroll-fade-y" style="max-height:130px;overflow-y:auto;padding:8px 10px;border:1px solid var(--border);border-radius:8px;margin-bottom:12px">
          ${Array.from({ length: 12 }, (_, i) => `<div class="mono" style="font-size:12px;padding:3px 0;border-bottom:1px solid var(--border)">2026-11-19T23:${30 + i}:00Z INFO Pod/prod/api-gateway-${i} Ready</div>`).join("")}
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between">
          <div style="display:flex;align-items:center;gap:6px">
            <span style="font-size:12px;color:var(--fg-muted)">Scale Stepper:</span>
            <button class="btn btn-sm" id="cmpStepDec">-</button>
            <span class="mono" id="cmpStepVal" style="min-width:22px;text-align:center;font-weight:700">3</span>
            <button class="btn btn-sm" id="cmpStepInc">+</button>
          </div>
          <span class="badge b-ok mono">TLS Expires: 64d</span>
        </div>
      </div>
    </div>

    <!-- 4. Operational Banners -->
    <div class="card glass aurora-tilt" style="margin-bottom:14px">
      <h2 style="font-size:15px;margin-bottom:8px">4. Operational Banners (WS, 403)</h2>
      <div class="banner alert-warn"><span><strong>WebSocket Reconnecting:</strong> Live watch stream interrupted — retrying...</span><button class="btn btn-sm">Reconnect</button></div>
      <div class="banner alert-err" style="margin-bottom:0"><span><strong>403 Permission Denied:</strong> <span class="mono">vela:bob</span> lacks <span class="mono">delete pods</span> in <span class="mono">kube-system</span>.</span><button class="btn btn-sm">View Matrix</button></div>
    </div>

    <!-- 5. Split-Header Resizable Data-Grid -->
    <div class="card glass" style="display:flex;flex-direction:column;height:240px">
      <h2 style="font-size:15px;margin-bottom:8px">5. Split-Header Data-Grid (Body Scrolls Below Header)</h2>
      ${P.renderSplitTable({
        id: "cmpTable",
        columns: [
          { label: '<input type="checkbox" class="v-check" checked aria-label="Select all">', w: "42px" },
          { label: "Workload", w: "32%", resizable: true },
          { label: "Status", w: "20%", resizable: true },
          { label: "CPU Trend", w: "18%" },
          { label: "Restarts", w: "12%" },
          { label: "Details", w: "18%" }
        ],
        rowsHtml: [1, 2, 3, 4, 5].map(i => `<tr>
          <td><input type="checkbox" class="v-check" ${i === 1 ? "checked" : ""} aria-label="Select row ${i}"></td>
          <td class="mono">api-gateway-7f9b8c-${i}</td>
          <td>${badge(i === 3 ? "Pending" : "Running")}</td>
          <td>${sparklineSvg([22,25,21,28,26,24,29,27],"#34d399")}</td>
          <td class="mono">${i === 3 ? 2 : 0}</td>
          <td><button class="btn btn-sm" id="${i === 1 ? "cmpExpandBtn" : ""}">Inspect</button></td>
        </tr>`).join("")
      })}
    </div>
  </div>`;
};
