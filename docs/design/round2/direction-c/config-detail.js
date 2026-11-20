// Master-Detail ConfigMap & Secret Detail Screen (Round 7 Polish)
window.VELA_CONFIG_DETAIL = {
  detectType(key, val) {
    if (String(val).startsWith("__BINARY__::")) return "binary";
    if (key.endsWith(".json") || (val.trim().startsWith("{") && val.trim().endsWith("}"))) return "json";
    if (key.endsWith(".yaml") || key.endsWith(".yml")) return "yaml";
    if (String(val).includes("\n")) return "multiline";
    return "text";
  },

  formatBytes(n) {
    return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
  },

  trashIcon() {
    return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`;
  },

  renderKeyContextAndUsage({ isSecret, item, selKey, val, usedBy, D, state, esc }) {
    const fmt = window.VELA_FMT_TIME || (t => t);
    const rel = window.VELA_REL_TIME || (t => t);
    const lastAud = (D.audit || []).find(a => a.target && a.target.includes(item.name));
    const mountPath = isSecret ? `/var/run/secrets/${item.name}` : `/etc/vela/${item.name}`;
    const rotNote = isSecret
      ? (item.certDaysLeft != null ? `${item.certDaysLeft}d remaining` : `Age ${item.age} (rotate every 90d)`)
      : (item.immutable ? "Immutable (locked)" : `Mutable · Age ${item.age}`);
    return `
      <div class="card" style="padding:14px;background:var(--glass-subtle);border:1px solid var(--border)">
        <div style="font-size:12px;font-weight:700;color:var(--fg-muted);text-transform:uppercase;margin-bottom:8px">${isSecret ? "Key Context &amp; Security Checks" : "Key Info &amp; Validation"}</div>
        <div style="display:grid;gap:7px;font-size:12.5px">
          <div style="display:flex;justify-content:space-between"><span>Key Validation</span><span class="badge b-ok">Valid k8s key</span></div>
          <div style="display:flex;justify-content:space-between"><span>${isSecret ? "Secret Type / Encoding" : "Format / Size"}</span><span class="mono">${isSecret ? `${esc(item.type)} · ${state.secretBase64Mode ? "Base64" : "UTF-8"}` : `TEXT · ${this.formatBytes(String(val).length)}`}</span></div>
          <div style="display:flex;justify-content:space-between"><span>${isSecret ? "Rotation / Expiry" : "Mutability / Age"}</span><span class="mono">${esc(rotNote)}</span></div>
          <div style="display:flex;justify-content:space-between"><span>Last Modified</span><span class="mono" title="${lastAud ? esc(fmt(lastAud.time, state.lang)) : ""}">${lastAud ? `${esc(lastAud.actor)} (${esc(rel(lastAud.time, state.lang))})` : `system (${esc(item.age)})`}</span></div>
        </div>
      </div>
      <div class="card" style="padding:14px;background:var(--glass-subtle);border:1px solid var(--border)">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <span style="font-size:12px;font-weight:700;color:var(--fg-muted);text-transform:uppercase">Pod &amp; Env Reference Usage (${usedBy.length})</span>
          <span class="mono" style="font-size:11px;color:var(--fg-muted)">${esc(mountPath)}</span>
        </div>
        ${usedBy.length
          ? `<div style="display:grid;gap:6px">${usedBy.map((pod, idx) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 10px;border-radius:6px;background:var(--overlay-elevated);border:1px solid var(--border);font-size:12px">
              <button type="button" class="link-btn mono" data-pod="${esc(pod)}" style="font-size:12px">${esc(pod)}</button>
              <span class="mono" style="color:var(--fg-muted)">${idx % 2 === 0 ? `envFrom → ${esc(selKey)}` : `volumeMount`}</span>
            </div>`).join("")}</div>`
          : `<div style="font-size:12px;color:var(--fg-muted)">Not currently mounted by any active Pod in ${esc(item.ns)}.</div>`}
      </div>`;
  },

  render(D, state, esc, badge) {
    const isSecret = state.route === "secret-detail";
    const item = isSecret
      ? (D.secrets.find(s => s.name === state.selectedSecret) || D.secrets[0])
      : (D.configmaps.find(c => c.name === state.selectedCm) || D.configmaps[0]);

    const origData = item.data || {};
    const draftData = state.cfgDraft && state.cfgDraft.name === item.name ? state.cfgDraft.data : { ...origData };
    const keys = Object.keys(draftData).filter(k => !state.cfgKeySearch || k.toLowerCase().includes(state.cfgKeySearch.toLowerCase()));
    const selKey = draftData.hasOwnProperty(state.cfgSelectedKey) ? state.cfgSelectedKey : (keys[0] || null);

    const added = Object.keys(draftData).filter(k => !origData.hasOwnProperty(k));
    const removed = Object.keys(origData).filter(k => !draftData.hasOwnProperty(k));
    const modified = Object.keys(draftData).filter(k => origData.hasOwnProperty(k) && draftData[k] !== origData[k]);
    const dirtyCount = added.length + removed.length + modified.length;

    const totalBytes = Object.values(draftData).reduce((acc, v) => acc + String(v).length, 0);
    const pctExact = (totalBytes / 1048576) * 100;
    const quotaBarWidth = Math.max(6, Math.min(100, pctExact)); // Always visibly rendered slim gauge
    const quotaColor = pctExact > 85 ? "var(--err)" : pctExact > 60 ? "var(--warn)" : "var(--ok)";
    const usedBy = item.usedByPods || ["api-gateway-7f9b8c-x2k9p"];
    const tab = state.cfgTab || "data";
    const plural = window.VELA_PLURAL;

    let tabBody = "";
    if (tab === "data") {
      let rightHtml = "";
      if (!selKey) {
        rightHtml = `<div style="flex:1;display:grid;place-items:center;text-align:center;padding:30px">
          <div>
            <svg width="96" height="72" viewBox="0 0 96 72" fill="none" style="margin:0 auto 10px;display:block"><rect x="14" y="10" width="68" height="52" rx="8" stroke="var(--border-strong)" stroke-dasharray="4 4"/><path d="M40 36h16M48 28v16" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/></svg>
            <div style="font-weight:700;font-size:15px;margin-bottom:6px">No keys in this ${isSecret ? "Secret" : "ConfigMap"}</div>
            <p style="font-size:12.5px;color:var(--fg-muted);margin-bottom:12px">Add a configuration key to get started.</p>
            <button class="btn btn-primary btn-sm" id="btnCfgShowAdd">+ Add Key</button>
          </div>
        </div>`;
      } else {
        const val = draftData[selKey];
        const kind = this.detectType(selKey, val);
        if (isSecret) {
          const rem = state.revealedSecrets[selKey];
          const disp = state.secretBase64Mode ? btoa(unescape(encodeURIComponent(val))) : val;
          let typedExtra = "";
          if (item.type === "kubernetes.io/tls") {
            typedExtra = `<div class="banner alert-ok" style="margin-bottom:10px;flex-shrink:0"><span><strong>TLS Certificate:</strong> SANs <span class="mono">${esc(item.certCn || "*.vela.example.com")}</span> · Expires in <strong>${plural(state.lang, item.certDaysLeft || 64, "day", "days", "ngày")}</strong></span></div>`;
          } else if (item.type === "kubernetes.io/dockerconfigjson") {
            typedExtra = `<div class="banner alert-info" style="margin-bottom:10px;flex-shrink:0"><span><strong>Docker Registry Builder:</strong> Server <span class="mono">ghcr.io</span> · User <span class="mono">ci-bot</span></span></div>`;
          }
          rightHtml = `
            <div class="cfg-right-head">
              <div style="display:flex;align-items:center;gap:8px"><strong class="mono" style="font-size:14px">${esc(selKey)}</strong><span class="badge b-neu mono">${this.formatBytes(String(val).length)}</span></div>
              <div style="display:flex;gap:6px">
                <button class="btn btn-sm" id="btnToggleB64">${state.secretBase64Mode ? "Decoded" : "Base64"}</button>
                ${rem ? `<button class="btn btn-sm" data-hide-key="${esc(selKey)}">Hide (${rem}s)</button>` : `<button class="btn btn-sm btn-primary" data-reveal-key="${esc(selKey)}">Reveal</button>`}
                <button class="btn btn-sm" data-copy-key="${esc(selKey)}">Copy</button>
              </div>
            </div>
            ${typedExtra}
            <div class="banner alert-warn" style="flex-shrink:0"><span>Masked by default. Revealing logs a <span class="mono">secret_reveal</span> audit event (value never logged).</span></div>
            <div class="tab-panel-scroll" style="display:grid;gap:12px;align-content:start">
              ${rem
                ? `<div class="field" style="margin:0"><label class="mono" for="secValArea">Revealed Value (auto-hides in ${rem}s)</label><textarea id="secValArea" class="textarea cfg-key-input" data-k="${esc(selKey)}" style="min-height:110px">${esc(disp)}</textarea></div>`
                : `<div class="card" style="padding:14px 16px;background:var(--term-bg);border:1px solid var(--border-strong);border-radius:8px;display:flex;justify-content:space-between;align-items:center;gap:12px">
                    <div>
                      <div class="mono" style="font-size:16px;letter-spacing:3px;color:#e2e8f0" aria-label="Secret value hidden">••••••••••••••••••••</div>
                      <div style="font-size:11.5px;color:#94a3b8;margin-top:4px">${this.formatBytes(String(val).length)} · Base64-encoded in Kubernetes · Use <strong>Reveal</strong> above to inspect</div>
                    </div>
                  </div>`}
              ${this.renderKeyContextAndUsage({ isSecret: true, item, selKey, val, usedBy, D, state, esc })}
            </div>`;
        } else if (kind === "binary") {
          const parts = String(val).split("::");
          rightHtml = `
            <div class="cfg-right-head"><strong class="mono" style="font-size:14px">${esc(selKey)}</strong><span class="badge b-neu mono">binary</span></div>
            <div class="card" style="flex:1;display:grid;place-items:center;background:var(--glass-subtle);border:1px solid var(--border-strong);border-radius:8px">
              <div style="text-align:center">
                <div style="font-weight:700;font-size:15px;margin-bottom:6px">Binary Payload (${this.formatBytes(Number(parts[1] || 4096))})</div>
                <div class="mono" style="font-size:12px;color:var(--fg-muted);margin-bottom:14px">${esc(parts[2] || "sha256:9f86d081...")}</div>
                <button class="btn btn-primary btn-sm" id="btnCfgDownloadBin">Download Binary</button>
              </div>
            </div>`;
        } else {
          const isShort = kind === "text" && !state.cfgExpandEditor;
          rightHtml = `
            <div class="cfg-right-head">
              <div style="display:flex;align-items:center;gap:8px">
                <strong class="mono" style="font-size:14px">${esc(selKey)}</strong>
                <span class="badge b-ok mono">${kind.toUpperCase()}</span>
                <span class="mono" style="font-size:11.5px;color:var(--fg-muted)">${this.formatBytes(String(val).length)}</span>
              </div>
              <div style="display:flex;gap:6px">
                ${kind === "json" ? `<button class="btn btn-sm" id="btnCfgFmtJson">Format JSON</button><button class="btn btn-sm" id="btnCfgMinJson">Minify</button>` : ""}
                ${isShort ? `<button class="btn btn-sm" id="btnCfgExpand">Expand to Editor</button>` : `<button class="btn btn-sm" id="btnCfgWrap">${state.cfgWrap ? "No-Wrap" : "Wrap"}</button>`}
                <button class="btn btn-sm" id="btnCfgCopyVal">Copy</button>
              </div>
            </div>
            ${isShort
              ? `<div class="tab-panel-scroll" style="display:grid;gap:12px;align-content:start">
                  <div class="field" style="margin:0"><label for="cfgSingleInp">Value (Single-line)</label><input id="cfgSingleInp" class="input mono cfg-key-input" data-k="${esc(selKey)}" value="${esc(val)}"></div>
                  ${this.renderKeyContextAndUsage({ isSecret: false, item, selKey, val, usedBy, D, state, esc })}
                </div>`
              : `<div class="cm-editor-box fill-box"><div id="cm6MountKey" style="flex:1;min-height:0;display:flex;flex-direction:column"></div></div>`}`;
        }
      }

      tabBody = `
        <div class="cfg-master-detail">
          <div class="cfg-left-pane">
            <div style="display:flex;gap:6px;margin-bottom:8px;flex-shrink:0">
              <input id="cfgKeySearchInp" class="input" style="padding:5px 8px;font-size:12.5px" placeholder="Filter keys (${Object.keys(draftData).length})..." value="${esc(state.cfgKeySearch || "")}">
              <button class="btn btn-sm btn-primary" id="btnCfgShowAdd">+ Add</button>
            </div>
            ${state.cfgAddingKey ? `<div class="card" style="padding:10px;margin-bottom:8px;border:1px solid var(--accent);background:var(--overlay-elevated);flex-shrink:0">
              <input id="cfgNewKeyName" class="input mono" style="padding:5px 8px;font-size:12px;margin-bottom:6px" placeholder="e.g. APP_MODE or config.json" value="${esc(state.cfgNewKeyName || "")}">
              ${state.cfgNewKeyErr ? `<div style="font-size:11.5px;color:var(--err);margin-bottom:6px">${esc(state.cfgNewKeyErr)}</div>` : ""}
              <div style="display:flex;gap:6px;justify-content:flex-end"><button class="btn btn-sm" id="btnCfgCancelAdd">Cancel</button><button class="btn btn-sm btn-primary" id="btnCfgConfirmAdd">Add Key</button></div>
            </div>` : ""}
            <div class="cfg-key-list" role="listbox" aria-label="Configuration keys">
              ${keys.map(k => {
                const kType = isSecret ? "secret" : this.detectType(k, draftData[k]);
                const isDirty = added.includes(k) || modified.includes(k);
                return `<div class="cfg-key-row ${k === selKey ? "active" : ""}" role="option" aria-selected="${k === selKey}" data-cfgkey="${esc(k)}" tabindex="0">
                  <div style="min-width:0;flex:1">
                    <div style="display:flex;align-items:center;gap:6px">
                      <span class="mono" style="font-size:12.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(k)}</span>
                      ${isDirty ? `<span style="width:6px;height:6px;border-radius:50%;background:var(--warn);flex-shrink:0" title="Modified"></span>` : ""}
                    </div>
                    <div style="font-size:11px;color:var(--fg-muted)" class="mono">${kType} · ${this.formatBytes(String(draftData[k]).length)}</div>
                  </div>
                  <div class="cfg-row-acts">
                    <button class="btn btn-sm btn-ghost btn-icon" style="min-width:26px;min-height:26px;padding:4px" data-cfg-del="${esc(k)}" title="Delete key ${esc(k)}" aria-label="Delete key ${esc(k)}">${this.trashIcon()}</button>
                  </div>
                </div>`;
              }).join("")}
            </div>
          </div>
          <div class="cfg-right-pane">${rightHtml}</div>
        </div>
        <div class="cfg-sticky-foot">
          <div style="display:flex;align-items:center;gap:8px;font-size:12.5px">
            ${dirtyCount > 0 ? `<span class="badge b-warn">${plural(state.lang, dirtyCount, "unsaved change", "unsaved changes", "thay đổi chưa lưu")}</span><span class="mono" style="font-size:11.5px;color:var(--fg-muted)">+${added.length} ~${modified.length} -${removed.length}</span>` : `<span style="color:var(--fg-muted)">No unsaved changes</span>`}
          </div>
          <div style="display:flex;gap:8px">
            <button class="btn btn-sm" id="btnCfgDiscard" ${dirtyCount === 0 ? "disabled" : ""}>Discard</button>
            <button class="btn btn-sm" id="btnCfgReviewDiff" ${dirtyCount === 0 ? "disabled" : ""}>Review Changes</button>
            <button class="btn btn-sm btn-primary" id="btnCfgSave" ${dirtyCount === 0 ? "disabled" : ""}>Save</button>
          </div>
        </div>`;
    } else if (tab === "yaml") {
      const yamlDoc = `apiVersion: v1\nkind: ${isSecret ? "Secret" : "ConfigMap"}\nmetadata:\n  name: ${item.name}\n  namespace: ${item.ns}\n${isSecret ? `type: ${item.type}\ndata:\n` : "data:\n"}${Object.entries(draftData).map(([k, v]) => `  ${k}: ${isSecret ? '"•••••••• (masked)"' : JSON.stringify(String(v).slice(0, 60))}`).join("\n")}`;
      state._cfgYamlDoc = yamlDoc;
      tabBody = window.renderYamlEditor({ editing: false, conflict: false, hunks: [], esc });
    } else if (tab === "usedby") {
      tabBody = window.VelaPrimitives.renderSplitTable({
        id: "cfgUsedByTbl",
        columns: [{ label: "Pod", w: "45%" }, { label: "Namespace", w: "25%" }, { label: "Mount Type", w: "30%" }],
        rowsHtml: usedBy.map(pn => `<tr><td><button class="link-btn" data-pod="${esc(pn)}">${esc(pn)}</button></td><td class="mono">${esc(item.ns)}</td><td class="mono">envFrom / volume</td></tr>`).join("")
      });
    } else if (tab === "events") {
      tabBody = window.VelaPrimitives.renderSplitTable({
        id: "cfgEventsTbl",
        columns: [{ label: "Age", w: "14%" }, { label: "Type", w: "16%" }, { label: "Reason", w: "20%" }, { label: "Message", w: "50%" }],
        rowsHtml: D.events.slice(0, 2).map(e => `<tr><td class="mono">${esc(e.age)}</td><td>${badge(e.type)}</td><td class="mono">${esc(e.reason)}</td><td>${esc(e.msg)}</td></tr>`).join("")
      });
    } else {
      tabBody = `<div class="tab-panel-scroll"><div class="card glass"><h3>Metadata</h3><div style="display:grid;gap:8px;margin-top:10px;font-size:13px">
        <div>Name: <strong class="mono">${esc(item.name)}</strong></div>
        <div>Namespace: <strong class="mono">${esc(item.ns)}</strong></div>
        <div>Immutable: <strong class="mono">${!!item.immutable}</strong></div>
        <div>Age: <strong class="mono">${esc(item.age)}</strong></div>
        <div class="chip-row">${Object.entries(item.labels || { app: item.name }).map(([k, v]) => `<span class="badge b-neu mono">${esc(k)}=${esc(v)}</span>`).join("")}</div>
      </div></div></div>`;
    }

    return `<div class="page-shell-col">
      <div class="breadcrumb" style="flex-shrink:0"><button data-nav="${isSecret ? "secrets" : "configmaps"}">${isSecret ? "Secrets" : "ConfigMaps"}</button> / <span class="mono">${esc(item.ns)}</span> / <span>${esc(item.name)}</span></div>
      <div class="page-head" style="flex-shrink:0;margin-bottom:10px">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <h1 class="page-title mono">${esc(item.name)}</h1>
          <span class="badge b-neu mono">${esc(item.ns)}</span>
          ${isSecret ? `<span class="badge b-neu mono">${esc(item.type)}</span>` : ""}
          ${item.immutable ? `<span class="badge b-warn">Immutable</span>` : ""}
          <button class="link-btn" id="btnCfgUsedByLink" style="font-size:12px">Used by ${plural(state.lang, usedBy.length, "pod", "pods", "pod")}</button>
        </div>
        <div style="display:flex;align-items:center;gap:12px">
          <div style="width:170px">
            <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--fg-muted);margin-bottom:3px"><span>Quota</span><span class="mono">${this.formatBytes(totalBytes)} / 1 MiB</span></div>
            <div style="height:8px;border-radius:99px;background:var(--glass-subtle);border:1px solid var(--border-strong);overflow:hidden"><div style="width:${quotaBarWidth}%;height:100%;background:${quotaColor};border-radius:99px"></div></div>
          </div>
          <button class="btn btn-danger btn-sm" id="${isSecret ? "btnDeleteSecret" : "btnDeleteCm"}">Delete</button>
        </div>
      </div>
      <div class="tabs" style="flex-shrink:0;margin-bottom:10px">
        ${[["data","DATA"],["yaml","YAML"],["usedby",`USED BY (${usedBy.length})`],["events","EVENTS"],["metadata","METADATA"]].map(([id, lbl]) => `<button class="tab ${tab === id ? "active" : ""}" data-cfgtab="${id}">${lbl}</button>`).join("")}
      </div>
      <div class="tab-panel-fill">${tabBody}</div>
    </div>`;
  }
};
