/**
 * Fresh Mart Stock & Expiry Alerts Controller (Django API Integration)
 * Connects to /products/inventory/low-stock/ and /products/inventory/expiry-alerts/.
 */
(function (window, document) {
  "use strict";

  const {
    escapeHtml,
    formatUnit,
    formatDate,
    animateCounter,
    renderIcons,
    showToast,
  } = window.FreshMartUtils;

  const api = window.FreshMartApi;

  const state = {
    user: null,
    activeTab: "lowstock",
    loading: true,
    loadError: null,

    products: [],
    categories: [],
    lowAlerts: [],
    expiryAlerts: [],
    safeBatches: [],
    expiredCount: 0,
    expiringSoonCount: 0,
    safeCount: 0,

    lowSearch: "",
    lowCategory: "",
    lowSeverity: "",
    lowSort: "stock_asc",
    lowPage: 1,
    lowPageSize: 10,

    expWindow: "all",
    expSearch: "",
    expSort: "days_asc",
    expPage: 1,
    expPageSize: 10,
  };

  function can(perm) {
    return api && api.auth ? api.auth.hasPermission(state.user, perm) : false;
  }

  function todayIsoDate() {
    return new Date().toISOString().slice(0, 10);
  }

  function computeDaysLeft(expiryDateStr) {
    if (!expiryDateStr) return null;
    const todayMs = new Date(`${todayIsoDate()}T00:00:00`).getTime();
    const expMs = new Date(`${String(expiryDateStr).slice(0, 10)}T00:00:00`).getTime();
    if (Number.isNaN(todayMs) || Number.isNaN(expMs)) return null;
    return Math.ceil((expMs - todayMs) / (1000 * 60 * 60 * 24));
  }

  function getProduct(productId) {
    return state.products.find((p) => Number(p.productId) === Number(productId)) || null;
  }

  function getCategoryName(categoryId) {
    if (!categoryId) return "—";
    const found = state.categories.find((c) => Number(c.categoryId) === Number(categoryId));
    return found ? found.categoryName : "—";
  }

  function mapLowAlert(raw) {
    const a = api.keysToCamel(raw);
    const currentStock = Number(a.currentStock || 0);
    const minimumStock = Number(a.minimumStock || 10);
    const prod = getProduct(a.productId);
    return {
      key: `LOW-${a.productId}`,
      kind: currentStock <= 0 ? "Out of Stock" : "Low Stock",
      productId: Number(a.productId),
      productName: a.productName || "",
      sku: a.sku || "",
      categoryId: prod ? prod.categoryId : null,
      unit: prod ? prod.unit : "units",
      currentStock,
      threshold: minimumStock,
      shortage: Math.max(0, minimumStock - currentStock),
      severity: currentStock <= 0 ? "critical" : currentStock <= 4 ? "high" : "warning",
      statusText: a.status || "Low Stock",
    };
  }

  function mapExpiryBatch(raw, bucketSeverity) {
    const b = api.keysToCamel(raw);
    const expiryDate = b.expiryDate ? String(b.expiryDate).slice(0, 10) : "";
    const daysLeft = computeDaysLeft(expiryDate);
    const prod = getProduct(b.productId);
    let severity = bucketSeverity;
    if (bucketSeverity !== "safe") {
      if (daysLeft !== null && daysLeft < 0) severity = "expired";
      else if (daysLeft !== null && daysLeft <= 7) severity = "urgent";
      else if (daysLeft !== null && daysLeft <= 15) severity = "warning";
      else severity = "watch";
    }

    return {
      key: `EXP-${b.batchId}`,
      kind: "Expiry",
      batchId: Number(b.batchId),
      batchNumber: b.batchNumber || "",
      productId: Number(b.productId),
      productName: b.productName || "",
      sku: prod ? prod.sku : `ID #${b.productId}`,
      unit: prod ? prod.unit : "units",
      remainingQty: Number(b.remainingQuantity || 0),
      expiryDate,
      daysLeft: daysLeft !== null ? daysLeft : 0,
      severity,
    };
  }

  function findAlertByKey(key) {
    return (
      state.lowAlerts.find((a) => a.key === key) ||
      state.expiryAlerts.find((a) => a.key === key) ||
      state.safeBatches.find((a) => a.key === key) ||
      null
    );
  }

  function renderKpis() {
    const lowCount = state.lowAlerts.filter((a) => a.currentStock > 0).length;
    const outCount = state.lowAlerts.filter((a) => a.currentStock <= 0).length;
    const totalActive = state.lowAlerts.length + state.expiredCount + state.expiringSoonCount;

    animateCounter(document.getElementById("altKpiTotal"), totalActive);
    animateCounter(document.getElementById("altKpiLowStock"), lowCount);
    animateCounter(document.getElementById("altKpiOutOfStock"), outCount);
    animateCounter(document.getElementById("altKpiExpiring"), state.expiringSoonCount);
    animateCounter(document.getElementById("altKpiExpired"), state.expiredCount);

    const safeBadge = document.getElementById("altSafeSummaryBadge");
    if (safeBadge) {
      safeBadge.textContent = `${state.safeCount} safe batch(es) (>30d)`;
    }

    if (window.FreshMartLayout && typeof window.FreshMartLayout.setAlertBadge === "function" && can("products.view_inventorybatch")) {
      window.FreshMartLayout.setAlertBadge(
        totalActive,
        `${state.lowAlerts.length} low/out stock • ${state.expiredCount + state.expiringSoonCount} expiry alert(s)`
      );
    }
  }

  function renderErrorRow(colspan) {
    return `<tr><td colspan="${colspan}" class="text-center py-4"><div class="text-danger mb-2">${escapeHtml(state.loadError)}</div><button type="button" class="btn btn-fm-primary btn-sm" data-retry-alerts="1">Retry</button></td></tr>`;
  }

  function renderLowStockTable() {
    const tbody = document.getElementById("lowTableBody");
    const meta = document.getElementById("lowResultsMeta");
    const summary = document.getElementById("lowPageSummary");
    const prevBtn = document.getElementById("lowPrevPageBtn");
    const nextBtn = document.getElementById("lowNextPageBtn");
    const pageBar = document.getElementById("lowPaginationBar");
    if (!tbody) return;

    if (state.loading) {
      if (meta) meta.textContent = "Loading low-stock alerts...";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Loading low-stock alerts...</td></tr>';
      return;
    }

    if (state.loadError) {
      if (meta) meta.textContent = "Failed to load alerts.";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = renderErrorRow(7);
      return;
    }

    const q = state.lowSearch.trim().toLowerCase();
    const list = state.lowAlerts.filter((a) => {
      if (state.lowCategory && Number(a.categoryId) !== Number(state.lowCategory)) return false;
      if (state.lowSeverity && a.severity !== state.lowSeverity) return false;
      if (q) {
        const hay = `${a.productName} ${a.sku}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (state.lowSort === "shortage_desc") return b.shortage - a.shortage || a.productName.localeCompare(b.productName);
      if (state.lowSort === "name_asc") return a.productName.localeCompare(b.productName);
      return a.currentStock - b.currentStock || a.productName.localeCompare(b.productName);
    });

    const totalPages = Math.max(1, Math.ceil(list.length / state.lowPageSize));
    if (state.lowPage > totalPages) state.lowPage = totalPages;
    const start = (state.lowPage - 1) * state.lowPageSize;
    const pageRows = list.slice(start, start + state.lowPageSize);

    if (meta) {
      meta.textContent = `Showing ${pageRows.length} of ${list.length} low-stock alert(s)`;
    }
    if (summary) {
      summary.textContent = `Page ${state.lowPage} of ${totalPages}`;
    }
    if (prevBtn) prevBtn.disabled = state.lowPage <= 1;
    if (nextBtn) nextBtn.disabled = state.lowPage >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", list.length === 0);

    if (pageRows.length === 0) {
      const msg = state.lowAlerts.length === 0
        ? "All products currently meet the minimum stock level."
        : "No low-stock alerts match your filters.";
      tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">${escapeHtml(msg)}</td></tr>`;
      return;
    }

    tbody.innerHTML = pageRows
      .map((a) => {
        const pct = Math.min(100, Math.round((a.currentStock / a.threshold) * 100));
        const barCls = a.severity === "critical" ? "bg-danger" : "bg-warning";
        const sevBadge =
          a.severity === "critical"
            ? '<span class="badge fm-badge-danger">Out of Stock</span>'
            : a.severity === "high"
              ? '<span class="badge fm-badge-harvest">High Shortage</span>'
              : '<span class="badge fm-badge-warning">Low Stock</span>';
        const displayUnit = typeof formatUnit === "function" ? formatUnit(a.unit, a.currentStock) : a.unit;

        return `
          <tr>
            <td>
              <div class="fw-semibold text-white">${escapeHtml(a.productName)}</div>
              <div class="small text-muted">${escapeHtml(a.sku)}</div>
            </td>
            <td><span class="badge fm-badge-neutral">${escapeHtml(getCategoryName(a.categoryId))}</span></td>
            <td class="text-center fw-bold fm-tabular-nums">${a.currentStock} ${escapeHtml(displayUnit)}</td>
            <td class="text-center small text-muted fm-tabular-nums">${a.threshold}</td>
            <td>
              <div class="small fw-semibold text-danger fm-tabular-nums mb-1">-${a.shortage} short</div>
              <div class="progress" style="height: 6px;">
                <div class="progress-bar ${barCls}" style="width: ${pct}%;"></div>
              </div>
            </td>
            <td>${sevBadge}</td>
            <td class="text-end">
              <button type="button" class="btn btn-fm-outline btn-sm d-inline-flex align-items-center gap-1" data-view-alert="${escapeHtml(a.key)}" title="View alert details">
                <i data-lucide="eye" class="fm-icon" aria-hidden="true"></i>
                <span>Details</span>
              </button>
            </td>
          </tr>
        `;
      })
      .join("");

    renderIcons();
  }

  function renderExpiryTable() {
    const tbody = document.getElementById("expTableBody");
    const meta = document.getElementById("expResultsMeta");
    const summary = document.getElementById("expPageSummary");
    const prevBtn = document.getElementById("expPrevPageBtn");
    const nextBtn = document.getElementById("expNextPageBtn");
    const pageBar = document.getElementById("expPaginationBar");
    if (!tbody) return;

    if (state.loading) {
      if (meta) meta.textContent = "Loading expiry alerts...";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Loading expiry alerts...</td></tr>';
      return;
    }

    if (state.loadError) {
      if (meta) meta.textContent = "Failed to load expiry alerts.";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = renderErrorRow(7);
      return;
    }

    const sourceList = state.expWindow === "safe" ? state.safeBatches : state.expiryAlerts;
    const q = state.expSearch.trim().toLowerCase();

    const list = sourceList.filter((a) => {
      if (state.expWindow === "expired" && a.daysLeft >= 0) return false;
      if (state.expWindow === "7" && (a.daysLeft < 0 || a.daysLeft > 7)) return false;
      if (state.expWindow === "15" && (a.daysLeft < 0 || a.daysLeft > 15)) return false;
      if (state.expWindow === "30" && (a.daysLeft < 0 || a.daysLeft > 30)) return false;
      if (q) {
        const hay = `${a.batchNumber} ${a.productName} ${a.sku}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (state.expSort === "days_desc") return b.daysLeft - a.daysLeft;
      if (state.expSort === "qty_desc") return b.remainingQty - a.remainingQty;
      return a.daysLeft - b.daysLeft;
    });

    const totalPages = Math.max(1, Math.ceil(list.length / state.expPageSize));
    if (state.expPage > totalPages) state.expPage = totalPages;
    const start = (state.expPage - 1) * state.expPageSize;
    const pageRows = list.slice(start, start + state.expPageSize);

    if (meta) {
      meta.textContent = `Showing ${pageRows.length} of ${list.length} batch(es)`;
    }
    if (summary) {
      summary.textContent = `Page ${state.expPage} of ${totalPages}`;
    }
    if (prevBtn) prevBtn.disabled = state.expPage <= 1;
    if (nextBtn) nextBtn.disabled = state.expPage >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", list.length === 0);

    if (pageRows.length === 0) {
      const msg = state.expWindow === "safe"
        ? "No safe (>30d) batches with remaining stock found."
        : "No expired or expiring-soon batches found.";
      tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">${escapeHtml(msg)}</td></tr>`;
      return;
    }

    tbody.innerHTML = pageRows
      .map((a) => {
        const daysLabel =
          a.daysLeft < 0
            ? `<span class="text-danger fw-bold">Expired ${Math.abs(a.daysLeft)}d ago</span>`
            : `<span class="fw-semibold text-success">${a.daysLeft}d remaining</span>`;

        const sevBadge =
          a.severity === "expired"
            ? '<span class="badge fm-badge-danger">Expired</span>'
            : a.severity === "urgent"
              ? '<span class="badge fm-badge-harvest">Urgent (&le;7d)</span>'
              : a.severity === "warning"
                ? '<span class="badge fm-badge-warning">Warning (&le;15d)</span>'
                : a.severity === "watch"
                  ? '<span class="badge fm-badge-lime">Watch (&le;30d)</span>'
                  : '<span class="badge fm-badge-lime">Safe (&gt;30d)</span>';
        const displayUnit = typeof formatUnit === "function" ? formatUnit(a.unit, a.remainingQty) : a.unit;

        return `
          <tr>
            <td>
              <div class="fw-semibold fm-tabular-nums text-success">${escapeHtml(a.batchNumber)}</div>
              <div class="small text-muted fm-tabular-nums">Batch #${a.batchId}</div>
            </td>
            <td>
              <div class="fw-semibold text-white">${escapeHtml(a.productName)}</div>
              <div class="small text-muted">${escapeHtml(a.sku)}</div>
            </td>
            <td class="small fm-tabular-nums">${escapeHtml(formatDate(a.expiryDate))}</td>
            <td class="small fm-tabular-nums">${daysLabel}</td>
            <td class="text-center fw-semibold fm-tabular-nums">${a.remainingQty} ${escapeHtml(displayUnit)}</td>
            <td>${sevBadge}</td>
            <td class="text-end">
              <button type="button" class="btn btn-fm-outline btn-sm d-inline-flex align-items-center gap-1" data-view-alert="${escapeHtml(a.key)}" title="View batch expiry details">
                <i data-lucide="eye" class="fm-icon" aria-hidden="true"></i>
                <span>Details</span>
              </button>
            </td>
          </tr>
        `;
      })
      .join("");

    renderIcons();
  }

  function renderAll() {
    renderKpis();
    renderLowStockTable();
    renderExpiryTable();
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll("[data-alt-tab]").forEach((btn) => {
      const active = btn.getAttribute("data-alt-tab") === tab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    document.getElementById("panelLowStock")?.classList.toggle("d-none", tab !== "lowstock");
    document.getElementById("panelExpiry")?.classList.toggle("d-none", tab !== "expiry");
  }

  function openAlertDetails(key) {
    const alert = findAlertByKey(key);
    if (!alert) return;

    document.getElementById("altDrawerTypeBadge").textContent = alert.kind.toUpperCase();
    document.getElementById("altDrawerTitle").textContent = alert.productName;
    document.getElementById("altDrawerSeverity").innerHTML = `<span class="badge fm-badge-harvest text-uppercase">${escapeHtml(alert.severity)}</span>`;

    const metaGrid = document.getElementById("altDrawerMetaGrid");
    if (alert.kind === "Expiry") {
      const unitLabel = typeof formatUnit === "function" ? formatUnit(alert.unit, alert.remainingQty) : alert.unit;
      metaGrid.innerHTML = `
        <div class="col-6"><div class="fm-detail-box"><div class="small text-muted">Batch #</div><div class="fw-bold small text-white">${escapeHtml(alert.batchNumber)}</div></div></div>
        <div class="col-6"><div class="fm-detail-box"><div class="small text-muted">Batch ID</div><div class="fw-bold small text-white">#${alert.batchId}</div></div></div>
        <div class="col-6"><div class="fm-detail-box"><div class="small text-muted">Expiry Date</div><div class="fw-bold small text-white">${escapeHtml(formatDate(alert.expiryDate))}</div></div></div>
        <div class="col-6"><div class="fm-detail-box"><div class="small text-muted">Remaining Qty</div><div class="fw-bold small text-white">${alert.remainingQty} ${escapeHtml(unitLabel)}</div></div></div>
        <div class="col-12"><div class="fm-detail-box"><div class="small text-muted">Days Status</div><div class="fw-semibold small text-white">${alert.daysLeft < 0 ? `Expired ${Math.abs(alert.daysLeft)} day(s) ago` : `${alert.daysLeft} day(s) remaining`}</div></div></div>
      `;
    } else {
      const unitLabel = typeof formatUnit === "function" ? formatUnit(alert.unit, alert.currentStock) : alert.unit;
      metaGrid.innerHTML = `
        <div class="col-6"><div class="fm-detail-box"><div class="small text-muted">SKU</div><div class="fw-bold small text-white">${escapeHtml(alert.sku)}</div></div></div>
        <div class="col-6"><div class="fm-detail-box"><div class="small text-muted">Category</div><div class="fw-semibold small text-white">${escapeHtml(getCategoryName(alert.categoryId))}</div></div></div>
        <div class="col-6"><div class="fm-detail-box"><div class="small text-muted">Current Stock</div><div class="fw-bold small text-danger">${alert.currentStock} ${escapeHtml(unitLabel)}</div></div></div>
        <div class="col-6"><div class="fm-detail-box"><div class="small text-muted">Shortage</div><div class="fw-bold small text-white">-${alert.shortage} (Min ${alert.threshold})</div></div></div>
      `;
    }

    const drawerEl = document.getElementById("altDetailDrawer");
    if (drawerEl && window.bootstrap) {
      window.bootstrap.Offcanvas.getOrCreateInstance(drawerEl).show();
    }
  }

  function populateCategories() {
    const lowCat = document.getElementById("lowCategoryFilter");
    if (!lowCat) return;
    lowCat.innerHTML = ['<option value="">All Categories</option>']
      .concat(
        state.categories.map(
          (c) => `<option value="${c.categoryId}">${escapeHtml(c.categoryName)}</option>`
        )
      )
      .join("");
    lowCat.value = state.lowCategory;
  }

  async function loadAlertsData() {
    if (!can("products.view_inventorybatch")) {
      state.loading = false;
      state.loadError = "Permission required to view stock and expiry alerts.";
      renderAll();
      return;
    }

    state.loading = true;
    state.loadError = null;
    renderAll();

    try {
      const canProd = can("products.view_product");
      const canCat = can("products.view_category");

      const reqs = [
        api.get("/products/inventory/low-stock/", { silentErrors: true }),
        api.get("/products/inventory/expiry-alerts/", { silentErrors: true }),
      ];
      if (canProd) reqs.push(api.get("/products/", { silentErrors: true }));
      if (canCat) reqs.push(api.get("/products/categories/", { silentErrors: true }));

      const res = await Promise.all(reqs);
      let idx = 0;
      const lowResp = res[idx++];
      const expResp = res[idx++];
      const prodResp = canProd ? res[idx++] : null;
      const catResp = canCat ? res[idx++] : null;

      state.products = prodResp && Array.isArray(prodResp.products)
        ? prodResp.products.map((r) => {
            const p = api.keysToCamel(r);
            return {
              productId: Number(p.productId),
              productName: p.productName || "",
              sku: p.sku || "",
              categoryId: p.categoryId !== null && p.categoryId !== undefined ? Number(p.categoryId) : null,
              unit: p.unit || "units",
            };
          })
        : [];

      state.categories = catResp && Array.isArray(catResp.categories)
        ? catResp.categories.map((r) => {
            const c = api.keysToCamel(r);
            return {
              categoryId: Number(c.categoryId),
              categoryName: c.categoryName || "",
            };
          })
        : [];

      state.lowAlerts = Array.isArray(lowResp?.low_stock_products)
        ? lowResp.low_stock_products.map(mapLowAlert)
        : [];

      state.expiredCount = Number(expResp?.expired_count || 0);
      state.expiringSoonCount = Number(expResp?.expiring_soon_count || 0);
      state.safeCount = Number(expResp?.safe_count || 0);

      const expiredList = Array.isArray(expResp?.expired_batches)
        ? expResp.expired_batches.map((b) => mapExpiryBatch(b, "expired"))
        : [];
      const soonList = Array.isArray(expResp?.expiring_soon_batches)
        ? expResp.expiring_soon_batches.map((b) => mapExpiryBatch(b, "watch"))
        : [];
      state.expiryAlerts = [...expiredList, ...soonList];
      state.safeBatches = Array.isArray(expResp?.safe_batches)
        ? expResp.safe_batches.map((b) => mapExpiryBatch(b, "safe"))
        : [];

      state.loading = false;
      state.loadError = null;
    } catch (err) {
      state.loading = false;
      state.loadError = err && err.message ? err.message : "Failed to load alerts from Django API.";
      showToast(state.loadError, "danger");
    }

    populateCategories();
    renderAll();
  }

  function bindEvents() {
    document.querySelectorAll("[data-alt-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-alt-tab")));
    });

    document.getElementById("refreshAlertsBtn")?.addEventListener("click", loadAlertsData);

    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-retry-alerts]")) {
        loadAlertsData();
        return;
      }
      const viewBtn = e.target.closest("[data-view-alert]");
      if (viewBtn) {
        openAlertDetails(viewBtn.getAttribute("data-view-alert"));
      }
    });

    // Low-stock filters & pagination
    document.getElementById("lowSearchInput")?.addEventListener("input", (e) => {
      state.lowSearch = e.target.value;
      state.lowPage = 1;
      renderLowStockTable();
    });
    document.getElementById("lowCategoryFilter")?.addEventListener("change", (e) => {
      state.lowCategory = e.target.value;
      state.lowPage = 1;
      renderLowStockTable();
    });
    document.getElementById("lowSeverityFilter")?.addEventListener("change", (e) => {
      state.lowSeverity = e.target.value;
      state.lowPage = 1;
      renderLowStockTable();
    });
    document.getElementById("lowSortSelect")?.addEventListener("change", (e) => {
      state.lowSort = e.target.value;
      state.lowPage = 1;
      renderLowStockTable();
    });
    document.getElementById("lowPageSizeSelect")?.addEventListener("change", (e) => {
      state.lowPageSize = Number(e.target.value) || 10;
      state.lowPage = 1;
      renderLowStockTable();
    });
    document.getElementById("lowPrevPageBtn")?.addEventListener("click", () => {
      if (state.lowPage > 1) {
        state.lowPage -= 1;
        renderLowStockTable();
      }
    });
    document.getElementById("lowNextPageBtn")?.addEventListener("click", () => {
      state.lowPage += 1;
      renderLowStockTable();
    });
    document.getElementById("lowResetBtn")?.addEventListener("click", () => {
      state.lowSearch = "";
      state.lowCategory = "";
      state.lowSeverity = "";
      state.lowSort = "stock_asc";
      state.lowPage = 1;
      document.getElementById("lowSearchInput").value = "";
      document.getElementById("lowCategoryFilter").value = "";
      document.getElementById("lowSeverityFilter").value = "";
      document.getElementById("lowSortSelect").value = "stock_asc";
      renderLowStockTable();
    });

    // Expiry filters & pagination
    const expButtons = document.getElementById("expWindowButtons");
    if (expButtons) {
      expButtons.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-exp-window]");
        if (!btn) return;
        state.expWindow = btn.getAttribute("data-exp-window") || "all";
        state.expPage = 1;
        expButtons.querySelectorAll("[data-exp-window]").forEach((el) => {
          el.classList.toggle("active", el === btn);
        });
        renderExpiryTable();
      });
    }
    document.getElementById("expSearchInput")?.addEventListener("input", (e) => {
      state.expSearch = e.target.value;
      state.expPage = 1;
      renderExpiryTable();
    });
    document.getElementById("expSortSelect")?.addEventListener("change", (e) => {
      state.expSort = e.target.value;
      state.expPage = 1;
      renderExpiryTable();
    });
    document.getElementById("expPrevPageBtn")?.addEventListener("click", () => {
      if (state.expPage > 1) {
        state.expPage -= 1;
        renderExpiryTable();
      }
    });
    document.getElementById("expNextPageBtn")?.addEventListener("click", () => {
      state.expPage += 1;
      renderExpiryTable();
    });
  }

  let initialized = false;
  function bootstrapWithUser(user) {
    if (initialized) return;
    initialized = true;
    state.user = user;
    bindEvents();
    if (can("products.view_inventorybatch")) {
      loadAlertsData();
    }
  }

  document.addEventListener("freshmart:session-ready", (event) => {
    bootstrapWithUser(event.detail);
  });

  document.addEventListener("DOMContentLoaded", () => {
    if (window.FreshMartSessionUser) {
      bootstrapWithUser(window.FreshMartSessionUser);
    }
  });
})(window, document);
