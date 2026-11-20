// Vela — Round 5: Custom Combobox, Split-Header Table, Sync Scroll & Resizable Columns
window.VelaPrimitives = {
  renderSplitTable({ id, columns, rowsHtml, density = "standard", sortKey = "", sortDir = "asc" }) {
    const colgroup = `<colgroup>${columns.map(c => `<col class="${c.cls || ""}" style="width:${c.w || "auto"}">`).join("")}</colgroup>`;
    const ths = columns.map(c => {
      const icon = c.sortKey ? (sortKey === c.sortKey ? (sortDir === "asc" ? "▲" : "▼") : "⇅") : "";
      const inner = c.sortKey
        ? `<button type="button" class="sort-th-btn ${sortKey === c.sortKey ? "is-sorted" : ""}" data-sort-table="${id}" data-sort-key="${c.sortKey}"><span>${c.label}</span><span class="sort-ind">${icon}</span></button>`
        : c.label;
      return `<th class="${c.resizable ? "resizable" : ""} ${c.cls || ""}">${inner}${c.resizable ? '<span class="col-resizer"></span>' : ""}</th>`;
    }).join("");
    return `<div class="card glass v-table-card ${density === "compact" ? "density-compact" : ""}" id="${id}">
      <div class="v-table-head-wrap"><table>${colgroup}<thead><tr>${ths}</tr></thead></table></div>
      <div class="v-table-body-wrap"><table>${colgroup}<tbody>${rowsHtml}</tbody></table></div>
    </div>`;
  },

  renderTableToolbar({ id, searchVal = "", searchPlaceholder = "Search...", filtersHtml = "", rightHtml = "", liveWatch = false, livePaused = false, exportBtnId = "", refreshBtnId = "", esc }) {
    const clearBtn = searchVal ? `<button type="button" class="v-search-clear" data-clear-search="${esc(id)}" title="Clear search" aria-label="Clear search">✕</button>` : `<kbd class="v-search-kbd">/</kbd>`;
    const liveHtml = liveWatch ? `<button type="button" class="btn btn-sm ${livePaused ? "" : "btn-toggle-on"}" data-live-toggle="${esc(id)}"><span class="status-dot ${livePaused ? "st-warn" : "st-ok"}"></span> ${livePaused ? "Paused" : "Live"}</button>` : "";
    const refreshHtml = refreshBtnId ? `<button type="button" class="btn btn-sm" id="${esc(refreshBtnId)}" title="Refresh">↻ Refresh</button>` : "";
    const exportHtml = exportBtnId ? `<button type="button" class="btn btn-sm" id="${esc(exportBtnId)}">Export CSV</button>` : "";
    return `<div class="toolbar v-toolbar" style="flex-shrink:0">
      <div class="v-search-wrap">
        <input class="input v-search-input" id="${esc(id)}Search" data-tbl-search="${esc(id)}" placeholder="${esc(searchPlaceholder)}" value="${esc(searchVal)}">
        ${clearBtn}
      </div>
      ${filtersHtml}
      <div style="margin-left:auto;display:flex;gap:6px;align-items:center;flex-wrap:wrap">
        ${rightHtml}${liveHtml}${refreshHtml}${exportHtml}
      </div>
    </div>`;
  },

  renderTableFooter({ id, total, page, pageSize, pageSizes = [10, 25, 50], openCombo = null, extraLeftHtml = "", esc = s => s }) {
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const start = total ? (safePage - 1) * pageSize + 1 : 0;
    const end = Math.min(safePage * pageSize, total);
    const comboId = `${id}PageSizeCombo`;
    return `<div class="v-table-footer">
      <div style="display:flex;align-items:center;gap:10px">
        <span>Showing <strong>${start}–${end}</strong> of <strong>${total}</strong></span>
        ${extraLeftHtml}
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        <div style="display:flex;align-items:center;gap:6px;font-size:12px"><span>Rows:</span>
          ${this.renderCombobox({ id: comboId, value: String(pageSize), open: openCombo === comboId, searchable: false, compact: true, menuUp: true, options: pageSizes.map(n => ({ value: String(n), label: String(n) })), esc })}
        </div>
        <div style="display:flex;gap:4px;align-items:center">
          <button type="button" class="btn btn-sm" data-page-prev="${id}" ${safePage <= 1 ? "disabled" : ""}>Prev</button>
          <span class="mono" style="padding:3px 8px;font-size:12px">${safePage} / ${totalPages}</span>
          <button type="button" class="btn btn-sm" data-page-next="${id}" ${safePage >= totalPages ? "disabled" : ""}>Next</button>
        </div>
      </div>
    </div>`;
  },

  renderDateRangePicker({ id, from, to, open = false, lang = "en", esc }) {
    const fmtDate = window.VELA_FMT_DATE || (d => d);
    const label = !from ? (lang === "vi" ? "Tất cả ngày" : "All dates")
      : (!to || from === to ? fmtDate(from, lang) : `${fmtDate(from, lang)} – ${fmtDate(to, lang)}`);
    const wd = lang === "vi" ? ["CN","T2","T3","T4","T5","T6","T7"] : ["Su","Mo","Tu","We","Th","Fr","Sa"];
    const monthTitle = lang === "vi" ? "Tháng 11, 2026" : "November 2026";
    // Nov 1, 2026 is Sunday (0 offset)
    const days = Array.from({ length: 30 }, (_, i) => {
      const d = `2026-11-${String(i + 1).padStart(2, "0")}`;
      const isEdge = d === from || d === to;
      const inRange = from && to && d >= from && d <= to;
      return `<button type="button" class="v-cal-day ${inRange ? "in-range" : ""} ${isEdge ? "is-edge" : ""}" data-cal-day="${d}">${i + 1}</button>`;
    }).join("");
    return `<div class="v-date-wrap" data-datepicker="${esc(id)}">
      <button type="button" class="btn btn-sm" id="${esc(id)}" aria-expanded="${open}" aria-haspopup="dialog">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        <span class="mono">${esc(label)}</span>
      </button>
      ${open ? `<div class="v-date-popover" role="dialog" aria-label="${lang === "vi" ? "Chọn khoảng ngày" : "Select date range"}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <strong style="font-size:12.5px">${monthTitle}</strong>
          <div style="display:flex;gap:4px">
            <button type="button" class="btn btn-sm" data-cal-preset="today">${lang === "vi" ? "Hôm nay" : "Today"}</button>
            <button type="button" class="btn btn-sm" data-cal-preset="7d">${lang === "vi" ? "7 ngày" : "Last 7d"}</button>
          </div>
        </div>
        <div class="v-cal-grid">${wd.map(w => `<div class="v-cal-wd">${w}</div>`).join("")}${days}</div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;padding-top:6px;border-top:1px solid var(--border)">
          <button type="button" class="btn btn-sm btn-ghost" data-cal-preset="clear">${lang === "vi" ? "Xóa" : "Clear"}</button>
          <button type="button" class="btn btn-sm btn-primary" id="btnCloseDatePop">${lang === "vi" ? "Áp dụng" : "Apply"}</button>
        </div>
      </div>` : ""}
    </div>`;
  },

  renderEmptyResult({ query = "", clearBtnId = "btnClearFilters", title = "No matching results", esc }) {
    return `<div class="card glass empty-state-card fill-card" style="flex:1;min-height:0;display:grid;place-items:center;text-align:center;padding:32px">
      <div style="max-width:380px;display:grid;gap:10px;justify-items:center">
        <div style="width:42px;height:42px;border-radius:12px;background:var(--accent-soft);color:var(--accent);display:grid;place-items:center;font-size:18px;font-weight:700">∅</div>
        <div style="font-size:15px;font-weight:700">${esc(title)}${query ? ` for "<span class="mono">${esc(query)}</span>"` : ""}</div>
        <div style="font-size:12.5px;color:var(--fg-muted)">Try adjusting your search query or clearing active filters.</div>
        <button type="button" class="btn btn-primary btn-sm" id="${esc(clearBtnId)}">Clear filters</button>
      </div>
    </div>`;
  },

  syncSplitTables() {
    document.querySelectorAll(".v-table-card").forEach(card => {
      const head = card.querySelector(".v-table-head-wrap");
      const body = card.querySelector(".v-table-body-wrap");
      if (head && body) {
        body.addEventListener("scroll", () => { head.scrollLeft = body.scrollLeft; });
      }
    });
  },

  renderCombobox(opts) {
    const { id, value, options, placeholder = "Select...", multi = false, searchable = true, loading = false, open = false, query = "", groups = false, compact = false, menuUp = false, esc } = opts;
    const selectedArr = multi ? (Array.isArray(value) ? value : []) : [value];
    const currentLabel = multi
      ? (selectedArr.length ? `${selectedArr.length} selected` : placeholder)
      : ((options.find(o => o.value === value) || {}).label || value || placeholder);

    const filtered = options.filter(o => !query || o.label.toLowerCase().includes(query.toLowerCase()));
    let listHtml = "";
    if (loading) listHtml = `<div style="padding:10px;font-size:12px;color:var(--fg-muted);display:flex;align-items:center;gap:8px"><span class="btn-spinner"></span> Loading...</div>`;
    else if (!filtered.length) listHtml = `<div style="padding:10px;font-size:12px;color:var(--fg-muted);text-align:center">No matching options</div>`;
    else if (groups) {
      const byG = {};
      filtered.forEach(o => { const g = o.group || "General"; (byG[g] = byG[g] || []).push(o); });
      listHtml = Object.entries(byG).map(([g, items]) =>
        `<div class="v-combo-group">${esc(g)}</div>` +
        items.map(o => `<button type="button" class="v-combo-opt" role="option" aria-selected="${selectedArr.includes(o.value)}" data-combo-opt="${esc(id)}" data-val="${esc(o.value)}"><span>${esc(o.label)}</span>${selectedArr.includes(o.value) ? "<span>✓</span>" : ""}</button>`).join("")
      ).join("");
    } else {
      listHtml = filtered.map(o => `<button type="button" class="v-combo-opt" role="option" aria-selected="${selectedArr.includes(o.value)}" data-combo-opt="${esc(id)}" data-val="${esc(o.value)}"><span>${esc(o.label)}</span>${selectedArr.includes(o.value) ? "<span>✓</span>" : ""}</button>`).join("");
    }

    return `<div class="v-combo ${compact ? "v-combo-compact" : ""}" data-combo="${esc(id)}">
      <button type="button" class="v-combo-btn" id="${esc(id)}" role="combobox" aria-expanded="${open}" aria-haspopup="listbox" aria-controls="${esc(id)}-list">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(currentLabel)}</span>
        <span aria-hidden="true" style="font-size:10px">▾</span>
      </button>
      ${open ? `<div class="v-combo-menu ${menuUp ? "menu-up" : ""}" id="${esc(id)}-menu">
        ${searchable ? `<input class="input v-combo-search" id="${esc(id)}-search" placeholder="Search..." value="${esc(query)}" autofocus>` : ""}
        <div class="v-combo-list" id="${esc(id)}-list" role="listbox" ${multi ? 'aria-multiselectable="true"' : ""}>${listHtml}</div>
      </div>` : ""}
    </div>`;
  },

  bindCombobox(id, stateObj, onSelect) {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener("click", e => { e.stopPropagation(); stateObj.openCombo = stateObj.openCombo === id ? null : id; stateObj.comboQuery = ""; onSelect("__toggle__"); });
    btn.addEventListener("keydown", e => { if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") { e.preventDefault(); stateObj.openCombo = id; onSelect("__toggle__"); } });
    const search = document.getElementById(id + "-search");
    if (search) {
      search.focus();
      search.addEventListener("input", e => { stateObj.comboQuery = e.target.value; onSelect("__search__"); });
      search.addEventListener("keydown", e => {
        const opts = Array.from(document.querySelectorAll(`[data-combo-opt="${id}"]`));
        if (!opts.length) return;
        const cur = opts.findIndex(x => x.classList.contains("is-focused"));
        if (e.key === "ArrowDown") { e.preventDefault(); opts.forEach(x => x.classList.remove("is-focused")); opts[(cur + 1) % opts.length].classList.add("is-focused"); }
        else if (e.key === "ArrowUp") { e.preventDefault(); opts.forEach(x => x.classList.remove("is-focused")); opts[(cur - 1 + opts.length) % opts.length].classList.add("is-focused"); }
        else if (e.key === "Home") { e.preventDefault(); opts.forEach(x => x.classList.remove("is-focused")); opts[0].classList.add("is-focused"); }
        else if (e.key === "End") { e.preventDefault(); opts.forEach(x => x.classList.remove("is-focused")); opts[opts.length - 1].classList.add("is-focused"); }
        else if (e.key === "Enter") { e.preventDefault(); const target = opts[cur >= 0 ? cur : 0]; if (target) target.click(); }
        else if (e.key === "Escape") { stateObj.openCombo = null; onSelect("__toggle__"); }
      });
    }
    document.querySelectorAll(`[data-combo-opt="${id}"]`).forEach(opt => opt.addEventListener("click", e => { e.stopPropagation(); onSelect(opt.dataset.val); }));
  },

  enableColumnResize(tableSelector) {
    document.querySelectorAll(`${tableSelector} th.resizable .col-resizer`).forEach(handle => {
      handle.addEventListener("mousedown", e => {
        e.preventDefault();
        const th = handle.parentElement;
        const idx = Array.from(th.parentElement.children).indexOf(th);
        const card = th.closest(".v-table-card");
        const cols = card ? card.querySelectorAll(`colgroup col:nth-child(${idx + 1})`) : [];
        const startX = e.clientX, startW = th.offsetWidth;
        const onMove = ev => {
          const w = Math.max(70, startW + (ev.clientX - startX)) + "px";
          cols.forEach(c => { c.style.width = w; });
        };
        const onUp = () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      });
    });
  }
};
