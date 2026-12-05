/**
 * Fresh Mart Inventory Management Controller (Django API Integration)
 * Connects to /products/inventory/* endpoints via window.FreshMartApi.
 */
(function (window, document) {
  "use strict";

  const {
    escapeHtml,
    formatUnit,
    formatDate,
    formatDateTime,
    animateCounter,
    renderIcons,
    showToast,
  } = window.FreshMartUtils;

  const api = window.FreshMartApi;

  const state = {
    user: null,
    activeTab: "batches",
    loading: true,
    loadError: null,
    submittingBatch: false,
    submittingMovement: false,

    batches: [],
    batchesCount: 0,
    stockSummary: [],
    lowStockItems: [],
    lowStockCount: 0,
    expiryAlerts: {
      expiredCount: 0,
      expiringSoonCount: 0,
      safeCount: 0,
      expiredBatches: [],
      expiringSoonBatches: [],
      safeBatches: [],
    },
    movements: [],
    products: [],
    categories: [],
    purchaseOrders: [],
    purchaseDetailsCache: {},

    batchSearch: "",
    batchProductFilter: "",
    batchStatusFilter: "",
    batchSort: "expiry_asc",
    batchPage: 1,
    batchPageSize: 6,

    monFilter: "all",
    monSearch: "",
    monPage: 1,
    monPageSize: 10,

    movSearch: "",
    movTypeFilter: "",
    movProductFilter: "",
    movPage: 1,
    movPageSize: 12,

    inspectingBatchId: null,
  };

  function can(perm) {
    return api && api.auth ? api.auth.hasPermission(state.user, perm) : false;
  }

  function todayIsoDate() {
    return new Date().toISOString().slice(0, 10);
  }

  function getExpiryDays(expiryDateStr) {
    if (!expiryDateStr) return null;
    const todayStr = todayIsoDate();
    const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
    const expMs = new Date(`${String(expiryDateStr).slice(0, 10)}T00:00:00`).getTime();
    if (Number.isNaN(expMs) || Number.isNaN(todayMs)) return null;
    return Math.ceil((expMs - todayMs) / (1000 * 60 * 60 * 24));
  }

  function getProduct(productId) {
    return state.products.find((p) => Number(p.productId) === Number(productId)) || null;
  }

  function getCategoryName(categoryId) {
    if (!categoryId) return "General";
    const c = state.categories.find((cat) => Number(cat.categoryId) === Number(categoryId));
    return c ? c.categoryName : "General";
  }

  function mapBatch(raw) {
    const b = api.keysToCamel(raw);
    return {
      batchId: Number(b.batchId),
      batchNumber: b.batchNumber || "",
      productId: Number(b.productId),
      productName: b.productName || "",
      quantityReceived: Number(b.quantityReceived || 0),
      remainingQty: Number(b.remainingQuantity || 0),
      manufacturingDate: b.manufacturingDate ? String(b.manufacturingDate).slice(0, 10) : "",
      expiryDate: b.expiryDate ? String(b.expiryDate).slice(0, 10) : "",
      receivedDate: b.receivedDate || "",
    };
  }

  function mapSummaryItem(raw) {
    const s = api.keysToCamel(raw);
    return {
      productId: Number(s.productId),
      productName: s.productName || "",
      sku: s.sku || "",
      totalStock: Number(s.totalStock || 0),
    };
  }

  function mapMovement(raw) {
    const m = api.keysToCamel(raw);
    return {
      movementId: Number(m.movementId),
      productId: Number(m.productId),
      productName: m.productName || "",
      batchId: m.batchId !== null && m.batchId !== undefined ? Number(m.batchId) : null,
      batchNumber: m.batchNumber || "—",
      movementType: m.movementType || "IN",
      quantity: Number(m.quantity || 0),
      movementDate: m.movementDate || "",
      referenceType: m.referenceType || "Manual",
      referenceId: m.referenceId !== null && m.referenceId !== undefined ? Number(m.referenceId) : null,
      notes: m.notes || "",
    };
  }

  function mapProduct(raw) {
    const p = api.keysToCamel(raw);
    return {
      productId: Number(p.productId),
      productName: p.productName || "",
      sku: p.sku || "",
      brand: p.brand || "",
      categoryId: p.categoryId !== null && p.categoryId !== undefined ? Number(p.categoryId) : null,
      unit: p.unit || "units",
      costPrice: Number(p.costPrice || 0),
      isActive: p.isActive !== false,
    };
  }

  function mapCategory(raw) {
    const c = api.keysToCamel(raw);
    return {
      categoryId: Number(c.categoryId),
      categoryName: c.categoryName || "",
    };
  }

  function mapPurchase(raw) {
    const p = api.keysToCamel(raw);
    return {
      purchaseId: Number(p.purchaseId),
      invoiceNumber: p.invoiceNumber || `PO #${p.purchaseId}`,
      purchaseDate: p.purchaseDate || "",
      purchaseStatus: p.purchaseStatus || "",
      items: Array.isArray(p.items)
        ? p.items.map((i) => ({
            purchaseItemId: Number(i.purchaseItemId),
            productId: Number(i.productId),
            productName: i.productName || "",
            quantity: Number(i.quantity || 0),
            unitCost: Number(i.unitCost || 0),
          }))
        : [],
    };
  }

  function getBatchStatus(batch) {
    if (Number(batch.remainingQty) <= 0) return "depleted";
    const diff = getExpiryDays(batch.expiryDate);
    if (diff !== null && diff < 0) return "expired";
    if (diff !== null && diff <= 30) return "expiring";
    return "active";
  }

  function renderCountdownBadge(expiryDateStr, remainingQty) {
    const diff = getExpiryDays(expiryDateStr);
    if (diff === null) return '<span class="badge fm-badge-neutral">No expiry</span>';
    if (remainingQty <= 0) {
      return '<span class="badge fm-badge-muted">Depleted</span>';
    }
    if (diff < 0) {
      return `<span class="badge fm-badge-danger">Expired ${Math.abs(diff)}d ago</span>`;
    }
    if (diff <= 30) {
      return `<span class="badge fm-badge-harvest">${diff}d left</span>`;
    }
    return `<span class="badge fm-badge-lime">${diff}d left</span>`;
  }

  function renderStatusBadge(status) {
    if (status === "expired") {
      return '<span class="badge fm-badge-danger">Expired</span>';
    }
    if (status === "expiring") {
      return '<span class="badge fm-badge-harvest">Expiring Soon</span>';
    }
    if (status === "depleted") {
      return '<span class="badge fm-badge-muted">Depleted</span>';
    }
    return '<span class="badge fm-badge-lime">Active</span>';
  }

  function applyPermissionControls() {
    const addBatchBtn = document.getElementById("openAddBatchBtn");
    if (addBatchBtn) {
      addBatchBtn.classList.toggle("d-none", !can("products.add_inventorybatch"));
    }

    const addMovBtn = document.getElementById("openAddMovementBtn");
    if (addMovBtn) {
      const canAddMov = can("products.add_stockmovement");
      addMovBtn.classList.toggle("d-none", !canAddMov);
    }

    const tabMovBtn = document.getElementById("tabMovementsBtn");
    if (tabMovBtn) {
      const canViewMov = can("products.view_stockmovement");
      tabMovBtn.classList.toggle("d-none", !canViewMov);
      if (!canViewMov && state.activeTab === "movements") {
        switchTab("batches");
      }
    }
  }

  function renderDashboardKpis() {
    const totalBatches = state.batchesCount || state.batches.length;
    const totalUnits = state.stockSummary.reduce((sum, s) => sum + Number(s.totalStock || 0), 0);
    const availableProducts = state.stockSummary.filter((s) => Number(s.totalStock) > 0).length;
    const outOfStockProducts = state.stockSummary.filter((s) => Number(s.totalStock) <= 0).length;
    const lowStockProducts = state.lowStockCount || state.lowStockItems.length;

    animateCounter(document.getElementById("invKpiBatches"), totalBatches);
    animateCounter(document.getElementById("invKpiUnits"), totalUnits);
    animateCounter(document.getElementById("invKpiAvailableProducts"), availableProducts);
    animateCounter(document.getElementById("invKpiLowProducts"), lowStockProducts);
    animateCounter(document.getElementById("invKpiOutProducts"), outOfStockProducts);
  }

  function buildProductOptionsList() {
    if (state.products.length > 0) {
      return state.products.map((p) => ({
        productId: p.productId,
        label: `${p.productName}${p.sku ? ` (${p.sku})` : ""}`,
      }));
    }
    return state.stockSummary.map((s) => ({
      productId: s.productId,
      label: `${s.productName}${s.sku ? ` (${s.sku})` : ""}`,
    }));
  }

  function populateDropdowns() {
    const allProds = buildProductOptionsList();
    const allProdOptions = allProds
      .map((p) => `<option value="${p.productId}">${escapeHtml(p.label)}</option>`)
      .join("");

    // For batchProductFilter & movProductFilter, prioritize products represented or show full list
    const batchProdFilter = document.getElementById("batchProductFilter");
    if (batchProdFilter) {
      batchProdFilter.innerHTML = `<option value="">All Products</option>${allProdOptions}`;
      batchProdFilter.value = state.batchProductFilter;
    }

    const movProdFilter = document.getElementById("movProductFilter");
    if (movProdFilter) {
      movProdFilter.innerHTML = `<option value="">All Products</option>${allProdOptions}`;
      movProdFilter.value = state.movProductFilter;
    }

    const bfProduct = document.getElementById("bfProduct");
    if (bfProduct) {
      bfProduct.innerHTML = allProds.length > 0
        ? allProdOptions
        : '<option value="">No products loaded (view_product permission required)</option>';
    }

    // For Stock Movement creation, list products that have existing inventory batches first
    const batchProductIds = new Set(state.batches.map((b) => Number(b.productId)));
    const movProducts = allProds.filter((p) => batchProductIds.has(Number(p.productId)));
    const mfProduct = document.getElementById("mfProduct");
    if (mfProduct) {
      const source = movProducts.length > 0 ? movProducts : allProds;
      mfProduct.innerHTML = source.length > 0
        ? source.map((p) => `<option value="${p.productId}">${escapeHtml(p.label)}</option>`).join("")
        : '<option value="">No products with batches available</option>';
    }
  }

  function getFilteredAndSortedBatches() {
    const q = state.batchSearch.trim().toLowerCase();
    const list = state.batches.filter((b) => {
      const prod = getProduct(b.productId);
      const status = getBatchStatus(b);

      if (state.batchProductFilter && Number(b.productId) !== Number(state.batchProductFilter)) {
        return false;
      }
      if (state.batchStatusFilter && status !== state.batchStatusFilter) {
        return false;
      }
      if (q) {
        const hay = `${b.batchNumber} ${b.productName} ${prod ? prod.sku : ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (state.batchSort) {
        case "expiry_desc":
          return (b.expiryDate || "").localeCompare(a.expiryDate || "");
        case "qty_asc":
          return a.remainingQty - b.remainingQty;
        case "qty_desc":
          return b.remainingQty - a.remainingQty;
        case "received_desc":
          return String(b.receivedDate || "").localeCompare(String(a.receivedDate || "")) || b.batchId - a.batchId;
        case "expiry_asc":
        default:
          return (a.expiryDate || "9999-12-31").localeCompare(b.expiryDate || "9999-12-31");
      }
    });

    return list;
  }

  function renderErrorRow(colspan) {
    return `<tr><td colspan="${colspan}" class="text-center py-4"><div class="text-danger mb-2">${escapeHtml(state.loadError)}</div><button type="button" class="btn btn-fm-primary btn-sm" data-retry-inventory="1">Retry</button></td></tr>`;
  }

  function renderBatchTable() {
    const tbody = document.getElementById("batchTableBody");
    const meta = document.getElementById("batchTableMeta");
    const summary = document.getElementById("batchPageSummary");
    const prevBtn = document.getElementById("batchPrevPageBtn");
    const nextBtn = document.getElementById("batchNextPageBtn");
    const pageBar = document.getElementById("batchPaginationBar");
    if (!tbody) return;

    if (state.loading) {
      if (meta) meta.textContent = "Loading inventory batches from server...";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted py-4">Loading inventory batches...</td></tr>';
      return;
    }

    if (state.loadError) {
      if (meta) meta.textContent = "Failed to load inventory data.";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = renderErrorRow(9);
      return;
    }

    const list = getFilteredAndSortedBatches();
    const totalPages = Math.max(1, Math.ceil(list.length / state.batchPageSize));
    if (state.batchPage > totalPages) state.batchPage = totalPages;

    const start = (state.batchPage - 1) * state.batchPageSize;
    const rows = list.slice(start, start + state.batchPageSize);

    if (meta) {
      meta.textContent = `Showing ${rows.length} of ${list.length} batch(es)`;
    }
    if (summary) {
      summary.textContent = `Page ${state.batchPage} of ${totalPages}`;
    }
    if (prevBtn) prevBtn.disabled = state.batchPage <= 1;
    if (nextBtn) nextBtn.disabled = state.batchPage >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", list.length === 0);

    if (rows.length === 0) {
      const emptyMsg = state.batches.length === 0
        ? "No inventory batches exist in the database yet."
        : "No inventory batches match your search or filters.";
      tbody.innerHTML = `<tr><td colspan="9" class="text-center text-muted py-4">${escapeHtml(emptyMsg)}</td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map((b) => {
        const prod = getProduct(b.productId);
        const status = getBatchStatus(b);
        const pct = b.quantityReceived > 0 ? Math.min(100, Math.round((b.remainingQty / b.quantityReceived) * 100)) : 0;
        const barCls = b.remainingQty <= 0 ? "bg-danger" : b.remainingQty < 10 ? "bg-warning" : "bg-fm-green";
        const rawUnit = prod ? prod.unit : "units";
        const displayRemUnit = typeof formatUnit === "function" ? formatUnit(rawUnit, b.remainingQty) : rawUnit;

        return `
          <tr>
            <td>
              <div class="fw-semibold fm-tabular-nums text-success">${escapeHtml(b.batchNumber)}</div>
              <div class="small text-muted fm-tabular-nums">Batch #${b.batchId}</div>
            </td>
            <td>
              <div class="fw-semibold text-white">${escapeHtml(b.productName || (prod ? prod.productName : "Unknown"))}</div>
              <div class="small text-muted">${escapeHtml(prod ? prod.sku : `ID #${b.productId}`)}</div>
            </td>
            <td class="small fm-tabular-nums">${escapeHtml(formatDate(b.manufacturingDate))}</td>
            <td class="small fm-tabular-nums">${escapeHtml(formatDate(b.receivedDate))}</td>
            <td>
              <div class="small fm-tabular-nums">${escapeHtml(formatDate(b.expiryDate))}</div>
              ${renderCountdownBadge(b.expiryDate, b.remainingQty)}
            </td>
            <td class="text-center small fm-tabular-nums">${b.quantityReceived}</td>
            <td>
              <div class="small fw-semibold fm-tabular-nums mb-1">${b.remainingQty} ${escapeHtml(displayRemUnit)}</div>
              <div class="progress" style="height: 5px;">
                <div class="progress-bar ${barCls}" style="width: ${pct}%;"></div>
              </div>
            </td>
            <td>${renderStatusBadge(status)}</td>
            <td class="text-end">
              <button type="button" class="btn btn-fm-outline btn-sm d-inline-flex align-items-center gap-1" data-view-batch-id="${b.batchId}" title="View batch details">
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

  function renderStockMonitoring() {
    const tbody = document.getElementById("monTableBody");
    const meta = document.getElementById("monResultsMeta");
    const summary = document.getElementById("monPageSummary");
    const prevBtn = document.getElementById("monPrevPageBtn");
    const nextBtn = document.getElementById("monNextPageBtn");
    const pageBar = document.getElementById("monPaginationBar");
    if (!tbody) return;

    if (state.loading) {
      if (meta) meta.textContent = "Loading stock summary...";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Loading stock monitoring...</td></tr>';
      return;
    }

    if (state.loadError) {
      if (meta) meta.textContent = "Failed to load stock summary.";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = renderErrorRow(6);
      return;
    }

    const lowIds = new Set(state.lowStockItems.map((i) => Number(i.product_id ?? i.productId)));
    const expiredProdIds = new Set(state.expiryAlerts.expiredBatches.map((b) => Number(b.productId)));
    const expiringProdIds = new Set(state.expiryAlerts.expiringSoonBatches.map((b) => Number(b.productId)));

    // Map active expiry batches from /products/inventory/expiry-alerts/ for nearest expiry date
    const nearestExpiryByProd = {};
    [
      ...state.expiryAlerts.expiredBatches,
      ...state.expiryAlerts.expiringSoonBatches,
      ...state.expiryAlerts.safeBatches,
    ].forEach((b) => {
      const pid = Number(b.productId);
      if (b.expiryDate && (!nearestExpiryByProd[pid] || b.expiryDate < nearestExpiryByProd[pid])) {
        nearestExpiryByProd[pid] = b.expiryDate;
      }
    });

    const q = state.monSearch.trim().toLowerCase();
    const enriched = state.stockSummary.map((item) => {
      const prod = getProduct(item.productId);
      const totalStock = Number(item.totalStock || 0);
      return {
        productId: item.productId,
        productName: item.productName,
        sku: item.sku,
        brand: prod ? prod.brand : "",
        unit: prod ? prod.unit : "units",
        categoryName: prod ? getCategoryName(prod.categoryId) : "—",
        totalStock,
        isLow: lowIds.has(item.productId) || totalStock < 10,
        hasExpired: expiredProdIds.has(item.productId),
        hasExpiring: expiringProdIds.has(item.productId),
        nearestExpiry: nearestExpiryByProd[item.productId] || null,
      };
    });

    const filtered = enriched.filter((p) => {
      if (state.monFilter === "available" && p.totalStock <= 0) return false;
      if (state.monFilter === "low" && (p.totalStock <= 0 || p.totalStock >= 10)) return false;
      if (state.monFilter === "out" && p.totalStock > 0) return false;
      if (state.monFilter === "expiring" && !p.hasExpiring) return false;
      if (state.monFilter === "expired" && !p.hasExpired) return false;
      if (q) {
        const hay = `${p.productName} ${p.sku} ${p.brand}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / state.monPageSize));
    if (state.monPage > totalPages) state.monPage = totalPages;
    const start = (state.monPage - 1) * state.monPageSize;
    const pageRows = filtered.slice(start, start + state.monPageSize);

    if (meta) {
      meta.textContent = `Showing ${pageRows.length} of ${filtered.length} product(s)`;
    }
    if (summary) {
      summary.textContent = `Page ${state.monPage} of ${totalPages}`;
    }
    if (prevBtn) prevBtn.disabled = state.monPage <= 1;
    if (nextBtn) nextBtn.disabled = state.monPage >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", filtered.length === 0);

    if (pageRows.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="6" class="text-center text-muted py-4">No products match this monitoring filter.</td></tr>';
      return;
    }

    const canAddBatch = can("products.add_inventorybatch");
    tbody.innerHTML = pageRows
      .map((p) => {
        const pct = Math.min(100, Math.round((p.totalStock / 50) * 100));
        const barCls = p.totalStock <= 0 ? "bg-danger" : p.totalStock < 10 ? "bg-warning" : "bg-fm-green";
        const badges = [];
        if (p.totalStock <= 0) {
          badges.push('<span class="badge fm-badge-danger">Out of Stock</span>');
        } else if (p.isLow) {
          badges.push('<span class="badge fm-badge-harvest">Low Stock</span>');
        } else {
          badges.push('<span class="badge fm-badge-lime">Available</span>');
        }
        if (p.hasExpired) {
          badges.push('<span class="badge fm-badge-danger">Expired Batch</span>');
        } else if (p.hasExpiring) {
          badges.push('<span class="badge fm-badge-harvest">Expiring Soon</span>');
        }
        const displayStockUnit = typeof formatUnit === "function" ? formatUnit(p.unit, p.totalStock) : p.unit;

        return `
          <tr>
            <td>
              <div class="fw-semibold text-white">${escapeHtml(p.productName)}</div>
              <div class="small text-muted">${escapeHtml(p.sku)}</div>
            </td>
            <td><span class="badge fm-badge-neutral">${escapeHtml(p.categoryName)}</span></td>
            <td>
              <div class="small fw-semibold fm-tabular-nums mb-1">${p.totalStock} ${escapeHtml(displayStockUnit)}</div>
              <div class="progress" style="height: 6px;">
                <div class="progress-bar ${barCls}" style="width: ${pct}%;"></div>
              </div>
            </td>
            <td>
              <div class="small fm-tabular-nums">${escapeHtml(formatDate(p.nearestExpiry))}</div>
              ${p.nearestExpiry ? renderCountdownBadge(p.nearestExpiry, p.totalStock) : ""}
            </td>
            <td><div class="d-flex flex-wrap gap-1">${badges.join("")}</div></td>
            <td class="text-end">
              ${
                canAddBatch
                  ? `<button type="button" class="btn btn-fm-outline btn-sm" data-quick-add-batch="${p.productId}">+ Add Batch</button>`
                  : '<span class="small text-muted">Read-only</span>'
              }
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function renderMovementHistory() {
    const tbody = document.getElementById("movTableBody");
    const meta = document.getElementById("movResultsMeta");
    const summary = document.getElementById("movPageSummary");
    const prevBtn = document.getElementById("movPrevPageBtn");
    const nextBtn = document.getElementById("movNextPageBtn");
    const pageBar = document.getElementById("movPaginationBar");
    if (!tbody) return;

    if (!can("products.view_stockmovement")) {
      if (meta) meta.textContent = "Permission required";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">You do not have permission to view stock movements.</td></tr>';
      return;
    }

    if (state.loading) {
      if (meta) meta.textContent = "Loading stock movements...";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Loading movements...</td></tr>';
      return;
    }

    if (state.loadError) {
      if (meta) meta.textContent = "Failed to load stock movements.";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = renderErrorRow(7);
      return;
    }

    const q = state.movSearch.trim().toLowerCase();
    const filtered = state.movements.filter((m) => {
      const prod = getProduct(m.productId);
      if (state.movTypeFilter && m.movementType !== state.movTypeFilter) return false;
      if (state.movProductFilter && Number(m.productId) !== Number(state.movProductFilter)) return false;
      if (q) {
        const refText = m.referenceId !== null ? `#${m.referenceId}` : "";
        const hay = `${m.productName} ${prod ? prod.sku : ""} ${m.batchNumber} ${m.referenceType} ${refText} ${m.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / state.movPageSize));
    if (state.movPage > totalPages) state.movPage = totalPages;
    const start = (state.movPage - 1) * state.movPageSize;
    const pageRows = filtered.slice(start, start + state.movPageSize);

    if (meta) {
      meta.textContent = `Showing ${pageRows.length} of ${filtered.length} movement(s)`;
    }
    if (summary) {
      summary.textContent = `Page ${state.movPage} of ${totalPages}`;
    }
    if (prevBtn) prevBtn.disabled = state.movPage <= 1;
    if (nextBtn) nextBtn.disabled = state.movPage >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", filtered.length === 0);

    if (pageRows.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="7" class="text-center text-muted py-4">No stock movements match your filters.</td></tr>';
      return;
    }

    tbody.innerHTML = pageRows
      .map((m) => {
        const prod = getProduct(m.productId);
        const typeBadge =
          m.movementType === "IN"
            ? '<span class="badge fm-badge-lime">IN</span>'
            : m.movementType === "OUT"
              ? '<span class="badge fm-badge-harvest">OUT</span>'
              : '<span class="badge fm-badge-warning">ADJUSTMENT</span>';

        const sign = m.movementType === "IN" ? "+" : "-";
        return `
          <tr>
            <td class="small fm-tabular-nums">${escapeHtml(formatDateTime(m.movementDate))}</td>
            <td>
              <div class="fw-semibold">${escapeHtml(m.productName || (prod ? prod.productName : "Unknown"))}</div>
              <div class="small text-muted">${escapeHtml(prod ? prod.sku : `ID #${m.productId}`)}</div>
            </td>
            <td class="small fw-semibold fm-tabular-nums">${escapeHtml(m.batchNumber)}</td>
            <td>${typeBadge}</td>
            <td class="text-end fw-bold fm-tabular-nums">${sign}${m.quantity}</td>
            <td class="small">
              <span class="fw-semibold">${escapeHtml(m.referenceType)}</span>
              ${m.referenceId !== null ? `<div class="text-muted fm-tabular-nums">Ref #${m.referenceId}</div>` : ""}
            </td>
            <td class="small text-muted">${escapeHtml(m.notes || "—")}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderAll() {
    renderDashboardKpis();
    renderBatchTable();
    renderStockMonitoring();
    renderMovementHistory();
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll("[data-inv-tab]").forEach((btn) => {
      const active = btn.getAttribute("data-inv-tab") === tab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    document.getElementById("panelBatches")?.classList.toggle("d-none", tab !== "batches");
    document.getElementById("panelMonitor")?.classList.toggle("d-none", tab !== "monitor");
    document.getElementById("panelMovements")?.classList.toggle("d-none", tab !== "movements");
  }

  function openBatchDetails(batchId) {
    const batch = state.batches.find((b) => b.batchId === Number(batchId));
    if (!batch) return;
    state.inspectingBatchId = batch.batchId;

    const prod = getProduct(batch.productId);
    const status = getBatchStatus(batch);
    const rawUnit = prod ? prod.unit : "units";
    const unitRec = typeof formatUnit === "function" ? formatUnit(rawUnit, batch.quantityReceived) : rawUnit;
    const unitRem = typeof formatUnit === "function" ? formatUnit(rawUnit, batch.remainingQty) : rawUnit;

    document.getElementById("batchDrawerNumber").textContent = batch.batchNumber;
    document.getElementById("batchDrawerTitle").textContent = batch.productName || (prod ? prod.productName : "Batch Details");
    document.getElementById("batchDrawerStatus").innerHTML = renderStatusBadge(status);
    document.getElementById("batchDrawerCountdown").innerHTML = renderCountdownBadge(batch.expiryDate, batch.remainingQty);
    document.getElementById("batchDrawerBatchId").textContent = `#${batch.batchId}`;
    document.getElementById("batchDrawerReceivedDate").textContent = formatDateTime(batch.receivedDate);
    document.getElementById("batchDrawerMfgDate").textContent = formatDate(batch.manufacturingDate);
    document.getElementById("batchDrawerExpiryDate").textContent = formatDate(batch.expiryDate);
    document.getElementById("batchDrawerPurchased").textContent = `${batch.quantityReceived} ${unitRec}`;
    document.getElementById("batchDrawerRemaining").textContent = `${batch.remainingQty} ${unitRem}`;

    const movBox = document.getElementById("batchDrawerMovements");
    if (movBox) {
      if (!can("products.view_stockmovement")) {
        movBox.innerHTML = '<div class="text-muted text-center py-2">Stock movement history requires view_stockmovement permission.</div>';
      } else {
        const relatedMovs = state.movements.filter((m) => Number(m.batchId) === batch.batchId || m.batchNumber === batch.batchNumber);
        if (relatedMovs.length === 0) {
          movBox.innerHTML = '<div class="text-muted text-center py-2">No movements recorded for this batch.</div>';
        } else {
          movBox.innerHTML = relatedMovs
            .map(
              (m) => `
              <div class="d-flex justify-content-between align-items-center py-1 border-bottom">
                <div>
                  <span class="fw-semibold">${escapeHtml(m.movementType)}</span>
                  <span class="text-muted ms-1">${escapeHtml(m.referenceType)}${m.referenceId !== null ? ` #${m.referenceId}` : ""}</span>
                </div>
                <span class="fw-bold fm-tabular-nums">${m.movementType === "IN" ? "+" : "-"}${m.quantity}</span>
              </div>
            `
            )
            .join("");
        }
      }
    }

    const drawerEl = document.getElementById("batchDetailDrawer");
    if (drawerEl && window.bootstrap) {
      window.bootstrap.Offcanvas.getOrCreateInstance(drawerEl).show();
    }
  }

  async function ensurePurchaseDetail(purchaseId) {
    const id = Number(purchaseId);
    if (!id) return null;
    if (state.purchaseDetailsCache[id]) {
      return state.purchaseDetailsCache[id];
    }
    const resp = await api.get(`/products/purchases/${id}/`, { silentErrors: true });
    const mapped = mapPurchase(resp);
    state.purchaseDetailsCache[id] = mapped;
    return mapped;
  }

  async function populatePurchaseItemsForOrder(purchaseId, preferredProductId = null) {
    const itemSelect = document.getElementById("bfPurchaseItem");
    const hintEl = document.getElementById("bfPurchaseItemHint");
    if (!itemSelect) return;

    if (!purchaseId) {
      itemSelect.innerHTML = '<option value="">Select a Purchase Order first</option>';
      if (hintEl) hintEl.textContent = "";
      return;
    }

    itemSelect.innerHTML = '<option value="">Loading purchase items...</option>';
    try {
      const detail = await ensurePurchaseDetail(purchaseId);
      const items = detail ? detail.items : [];
      if (items.length === 0) {
        itemSelect.innerHTML = '<option value="">No items in this PO</option>';
        if (hintEl) hintEl.textContent = "This purchase order has no line items.";
        return;
      }

      itemSelect.innerHTML = items
        .map(
          (i) =>
            `<option value="${i.purchaseItemId}" data-product-id="${i.productId}" data-max-qty="${i.quantity}">Item #${i.purchaseItemId} — ${escapeHtml(i.productName || `Product #${i.productId}`)} (Qty: ${i.quantity})</option>`
        )
        .join("");

      const matching = preferredProductId
        ? items.find((i) => Number(i.productId) === Number(preferredProductId))
        : items[0];
      const chosen = matching || items[0];
      itemSelect.value = String(chosen.purchaseItemId);
      syncProductAndQtyFromPurchaseItem(chosen);
    } catch (err) {
      itemSelect.innerHTML = '<option value="">Failed to load purchase items</option>';
      if (hintEl) hintEl.textContent = err && err.message ? err.message : "Could not load items.";
    }
  }

  function syncProductAndQtyFromPurchaseItem(item) {
    const hintEl = document.getElementById("bfPurchaseItemHint");
    const prodSelect = document.getElementById("bfProduct");
    const qtyInput = document.getElementById("bfPurchasedQty");
    if (!item) return;

    if (prodSelect) {
      prodSelect.value = String(item.productId);
    }
    if (qtyInput && (!qtyInput.value || Number(qtyInput.value) > item.quantity)) {
      qtyInput.value = String(item.quantity);
    }
    if (hintEl) {
      hintEl.textContent = `Purchased Qty: ${item.quantity} (backend enforces total batched qty <= ${item.quantity}).`;
    }
  }

  async function openBatchModal(presetProductId = null) {
    if (!can("products.add_inventorybatch")) {
      showToast("You do not have permission to add inventory batches.", "danger");
      return;
    }

    const modalEl = document.getElementById("batchFormModal");
    const errEl = document.getElementById("batchFormError");
    if (errEl) errEl.classList.add("d-none");

    populateDropdowns();

    const today = todayIsoDate();
    const sixMonths = new Date();
    sixMonths.setMonth(sixMonths.getMonth() + 6);
    const defaultExp = sixMonths.toISOString().slice(0, 10);

    document.getElementById("bfBatchNumber").value = "";
    document.getElementById("bfMfgDate").value = today;
    document.getElementById("bfExpiryDate").value = defaultExp;
    document.getElementById("bfPurchasedQty").value = "10";

    const bfProduct = document.getElementById("bfProduct");
    if (bfProduct && presetProductId) {
      bfProduct.value = String(presetProductId);
    }

    const canViewPo = can("products.view_purchase");
    const poWrap = document.getElementById("bfPurchaseOrderWrap");
    const itemWrap = document.getElementById("bfPurchaseItemWrap");
    const manualWrap = document.getElementById("bfManualPurchaseItemWrap");
    const usePoSelector = canViewPo && state.purchaseOrders.length > 0;

    if (poWrap) poWrap.classList.toggle("d-none", !usePoSelector);
    if (itemWrap) itemWrap.classList.toggle("d-none", !usePoSelector);
    if (manualWrap) manualWrap.classList.toggle("d-none", usePoSelector);

    if (modalEl && window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }

    if (usePoSelector) {
      const poSelect = document.getElementById("bfPurchaseOrder");
      poSelect.innerHTML = state.purchaseOrders
        .map(
          (p) =>
            `<option value="${p.purchaseId}">${escapeHtml(p.invoiceNumber)} (${escapeHtml(p.purchaseStatus || "PO")})</option>`
        )
        .join("");
      const firstPoId = state.purchaseOrders[0].purchaseId;
      poSelect.value = String(firstPoId);
      await populatePurchaseItemsForOrder(firstPoId, presetProductId);
    } else {
      const manualInput = document.getElementById("bfManualPurchaseItemId");
      if (manualInput) manualInput.value = "";
    }
  }

  async function handleBatchSubmit(event) {
    event.preventDefault();
    if (state.submittingBatch) return;

    const errEl = document.getElementById("batchFormError");
    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove("d-none");
      }
    };
    if (errEl) errEl.classList.add("d-none");

    const usePoSelector = !document.getElementById("bfPurchaseItemWrap")?.classList.contains("d-none");
    const purchaseItemId = usePoSelector
      ? Number(document.getElementById("bfPurchaseItem").value)
      : Number(document.getElementById("bfManualPurchaseItemId").value);
    const productId = Number(document.getElementById("bfProduct").value);
    const batchNumber = document.getElementById("bfBatchNumber").value.trim();
    const quantityReceived = Number.parseInt(document.getElementById("bfPurchasedQty").value, 10);
    const manufacturingDate = document.getElementById("bfMfgDate").value;
    const expiryDate = document.getElementById("bfExpiryDate").value;

    if (!purchaseItemId || Number.isNaN(purchaseItemId) || purchaseItemId <= 0) {
      showErr("A valid purchase line item is required by the backend.");
      return;
    }
    if (!productId || !batchNumber || !manufacturingDate || !expiryDate) {
      showErr("Product, batch number, manufacturing date, and expiry date are required.");
      return;
    }
    if (Number.isNaN(quantityReceived) || quantityReceived <= 0) {
      showErr("Quantity received must be greater than zero.");
      return;
    }
    if (expiryDate < manufacturingDate) {
      showErr("Expiry date cannot be earlier than manufacturing date.");
      return;
    }

    const saveBtn = document.getElementById("batchFormSaveBtn");
    state.submittingBatch = true;
    if (saveBtn) saveBtn.disabled = true;

    try {
      const payload = {
        product_id: productId,
        purchase_item_id: purchaseItemId,
        batch_number: batchNumber,
        quantity_received: quantityReceived,
        manufacturing_date: manufacturingDate,
        expiry_date: expiryDate,
      };
      const resp = await api.post("/products/inventory/batches/create/", payload, { silentErrors: true });

      const modalEl = document.getElementById("batchFormModal");
      if (modalEl && window.bootstrap) {
        window.bootstrap.Modal.getOrCreateInstance(modalEl).hide();
      }

      showToast(
        `Created batch ${resp.batch_number || batchNumber} and logged IN movement #${resp.movement_id || "—"}.`,
        "success"
      );
      await loadInventoryData();
    } catch (err) {
      const msg = err && err.message ? err.message : "Failed to create inventory batch.";
      showErr(msg);
      showToast(msg, "danger");
    } finally {
      state.submittingBatch = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  function populateMovementBatchSelect(productId) {
    const batchSelect = document.getElementById("mfBatch");
    if (!batchSelect) return;
    const batches = state.batches.filter((b) => Number(b.productId) === Number(productId));
    if (batches.length === 0) {
      batchSelect.innerHTML = '<option value="">No batches for this product</option>';
      return;
    }
    batchSelect.innerHTML = batches
      .map(
        (b) =>
          `<option value="${b.batchId}">${escapeHtml(b.batchNumber)} (Rem: ${b.remainingQty} / Rcvd: ${b.quantityReceived})</option>`
      )
      .join("");
  }

  function updateAdjustmentNotice() {
    const typeEl = document.getElementById("mfType");
    const noticeEl = document.getElementById("mfAdjustmentNotice");
    if (typeEl && noticeEl) {
      noticeEl.classList.toggle("d-none", typeEl.value !== "ADJUSTMENT");
    }
  }

  function openMovementModal() {
    if (!can("products.add_stockmovement")) {
      showToast("You do not have permission to record stock movements.", "danger");
      return;
    }

    const modalEl = document.getElementById("movFormModal");
    const errEl = document.getElementById("movFormError");
    if (errEl) errEl.classList.add("d-none");

    populateDropdowns();
    const mfProduct = document.getElementById("mfProduct");
    if (mfProduct && mfProduct.value) {
      populateMovementBatchSelect(mfProduct.value);
    }
    document.getElementById("mfType").value = "IN";
    document.getElementById("mfQty").value = "1";
    document.getElementById("mfRefType").value = "Manual";
    document.getElementById("mfRefId").value = "";
    document.getElementById("mfNotes").value = "";
    updateAdjustmentNotice();

    if (modalEl && window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
  }

  async function handleMovementSubmit(event) {
    event.preventDefault();
    if (state.submittingMovement) return;

    const errEl = document.getElementById("movFormError");
    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove("d-none");
      }
    };
    if (errEl) errEl.classList.add("d-none");

    const productId = Number(document.getElementById("mfProduct").value);
    const batchId = Number(document.getElementById("mfBatch").value);
    const movementType = document.getElementById("mfType").value;
    const quantity = Number.parseInt(document.getElementById("mfQty").value, 10);
    const referenceType = document.getElementById("mfRefType").value || "Manual";
    const refIdRaw = document.getElementById("mfRefId").value.trim();
    const referenceId = refIdRaw ? Number.parseInt(refIdRaw, 10) : null;
    const notes = document.getElementById("mfNotes").value.trim();

    if (!productId || !batchId) {
      showErr("Please select a valid product and batch.");
      return;
    }
    if (!["IN", "OUT", "ADJUSTMENT"].includes(movementType)) {
      showErr("Invalid movement type selected.");
      return;
    }
    if (Number.isNaN(quantity) || quantity <= 0) {
      showErr("Movement quantity must be greater than zero.");
      return;
    }
    if (refIdRaw && (Number.isNaN(referenceId) || referenceId <= 0)) {
      showErr("Reference ID must be a positive integer when provided.");
      return;
    }

    const batch = state.batches.find((b) => b.batchId === batchId);
    if (movementType === "IN" && batch && batch.remainingQty + quantity > batch.quantityReceived) {
      showErr(
        `Cannot add ${quantity} units: batch ${batch.batchNumber} remaining stock (${batch.remainingQty} + ${quantity}) cannot exceed Qty Received (${batch.quantityReceived}).`
      );
      return;
    }
    if ((movementType === "OUT" || movementType === "ADJUSTMENT") && batch && batch.remainingQty < quantity) {
      showErr(`Insufficient remaining stock in ${batch.batchNumber} (${batch.remainingQty} available).`);
      return;
    }

    const saveBtn = document.getElementById("movFormSaveBtn");
    state.submittingMovement = true;
    if (saveBtn) saveBtn.disabled = true;

    try {
      const payload = {
        product_id: productId,
        batch_id: batchId,
        movement_type: movementType,
        quantity,
        reference_type: referenceType,
        reference_id: referenceId,
        notes,
      };
      const resp = await api.post("/products/inventory/stock-movements/create/", payload, { silentErrors: true });

      const modalEl = document.getElementById("movFormModal");
      if (modalEl && window.bootstrap) {
        window.bootstrap.Modal.getOrCreateInstance(modalEl).hide();
      }

      showToast(
        `Recorded ${resp.movement_type || movementType} (${resp.quantity || quantity}) for ${resp.batch_number || (batch ? batch.batchNumber : "batch")}.`,
        "success"
      );
      await loadInventoryData();
    } catch (err) {
      const msg = err && err.message ? err.message : "Failed to record stock movement.";
      showErr(msg);
      showToast(msg, "danger");
    } finally {
      state.submittingMovement = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function loadInventoryData() {
    if (!can("products.view_inventorybatch")) {
      state.loading = false;
      state.loadError = "Permission required to view inventory batches.";
      applyPermissionControls();
      renderAll();
      return;
    }

    state.loading = true;
    state.loadError = null;
    renderAll();

    try {
      const canMov = can("products.view_stockmovement");
      const canProd = can("products.view_product");
      const canCat = can("products.view_category");
      const canPo = can("products.view_purchase");

      const reqs = [
        api.get("/products/inventory/batches/", { silentErrors: true }),
        api.get("/products/inventory/stock-summary/", { silentErrors: true }),
        api.get("/products/inventory/low-stock/", { silentErrors: true }),
        api.get("/products/inventory/expiry-alerts/", { silentErrors: true }),
      ];
      if (canMov) reqs.push(api.get("/products/inventory/stock-movements/", { silentErrors: true }));
      if (canProd) reqs.push(api.get("/products/", { silentErrors: true }));
      if (canCat) reqs.push(api.get("/products/categories/", { silentErrors: true }));
      if (canPo) reqs.push(api.get("/products/purchases/", { silentErrors: true }));

      const res = await Promise.all(reqs);
      let idx = 0;
      const batchesResp = res[idx++];
      const summaryResp = res[idx++];
      const lowResp = res[idx++];
      const expResp = res[idx++];
      const movResp = canMov ? res[idx++] : null;
      const prodResp = canProd ? res[idx++] : null;
      const catResp = canCat ? res[idx++] : null;
      const poResp = canPo ? res[idx++] : null;

      state.batchesCount = Number(batchesResp?.count || 0);
      state.batches = Array.isArray(batchesResp?.batches) ? batchesResp.batches.map(mapBatch) : [];
      state.stockSummary = Array.isArray(summaryResp?.stock_summary) ? summaryResp.stock_summary.map(mapSummaryItem) : [];
      state.lowStockCount = Number(lowResp?.count || 0);
      state.lowStockItems = Array.isArray(lowResp?.low_stock_products) ? lowResp.low_stock_products : [];
      state.expiryAlerts = {
        expiredCount: Number(expResp?.expired_count || 0),
        expiringSoonCount: Number(expResp?.expiring_soon_count || 0),
        safeCount: Number(expResp?.safe_count || 0),
        expiredBatches: Array.isArray(expResp?.expired_batches) ? expResp.expired_batches.map(mapBatch) : [],
        expiringSoonBatches: Array.isArray(expResp?.expiring_soon_batches) ? expResp.expiring_soon_batches.map(mapBatch) : [],
        safeBatches: Array.isArray(expResp?.safe_batches) ? expResp.safe_batches.map(mapBatch) : [],
      };
      state.movements = movResp && Array.isArray(movResp.stock_movements) ? movResp.stock_movements.map(mapMovement) : [];
      state.products = prodResp && Array.isArray(prodResp.products) ? prodResp.products.map(mapProduct) : [];
      state.categories = catResp && Array.isArray(catResp.categories) ? catResp.categories.map(mapCategory) : [];
      state.purchaseOrders = poResp && Array.isArray(poResp.purchases) ? poResp.purchases.map(mapPurchase) : [];
      state.purchaseDetailsCache = {};

      state.loading = false;
      state.loadError = null;
    } catch (err) {
      state.loading = false;
      state.loadError = err && err.message ? err.message : "Failed to load inventory data from Django API.";
      showToast(state.loadError, "danger");
    }

    applyPermissionControls();
    populateDropdowns();
    renderAll();
  }

  function bindEvents() {
    document.querySelectorAll("[data-inv-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-inv-tab")));
    });

    document.getElementById("openAddBatchBtn")?.addEventListener("click", () => openBatchModal(null));
    document.getElementById("openAddMovementBtn")?.addEventListener("click", openMovementModal);

    // Retry handler across all three tables
    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-retry-inventory]")) {
        loadInventoryData();
      }
    });

    // Batches Tab filters & pagination
    document.getElementById("batchSearchInput")?.addEventListener("input", (e) => {
      state.batchSearch = e.target.value;
      state.batchPage = 1;
      renderBatchTable();
    });
    document.getElementById("batchProductFilter")?.addEventListener("change", (e) => {
      state.batchProductFilter = e.target.value;
      state.batchPage = 1;
      renderBatchTable();
    });
    document.getElementById("batchStatusFilter")?.addEventListener("change", (e) => {
      state.batchStatusFilter = e.target.value;
      state.batchPage = 1;
      renderBatchTable();
    });
    document.getElementById("batchSortSelect")?.addEventListener("change", (e) => {
      state.batchSort = e.target.value;
      state.batchPage = 1;
      renderBatchTable();
    });
    document.getElementById("batchPageSizeSelect")?.addEventListener("change", (e) => {
      state.batchPageSize = Number(e.target.value) || 6;
      state.batchPage = 1;
      renderBatchTable();
    });
    document.getElementById("batchResetFiltersBtn")?.addEventListener("click", () => {
      state.batchSearch = "";
      state.batchProductFilter = "";
      state.batchStatusFilter = "";
      state.batchSort = "expiry_asc";
      state.batchPage = 1;
      document.getElementById("batchSearchInput").value = "";
      document.getElementById("batchProductFilter").value = "";
      document.getElementById("batchStatusFilter").value = "";
      document.getElementById("batchSortSelect").value = "expiry_asc";
      renderBatchTable();
    });
    document.getElementById("batchPrevPageBtn")?.addEventListener("click", () => {
      if (state.batchPage > 1) {
        state.batchPage -= 1;
        renderBatchTable();
      }
    });
    document.getElementById("batchNextPageBtn")?.addEventListener("click", () => {
      state.batchPage += 1;
      renderBatchTable();
    });
    document.getElementById("batchTableBody")?.addEventListener("click", (e) => {
      const viewBtn = e.target.closest("[data-view-batch-id]");
      if (viewBtn) {
        openBatchDetails(viewBtn.getAttribute("data-view-batch-id"));
      }
    });

    // Monitoring Tab filters & pagination
    const monPills = document.getElementById("monStatusPills");
    if (monPills) {
      monPills.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-mon-filter]");
        if (!btn) return;
        state.monFilter = btn.getAttribute("data-mon-filter") || "all";
        state.monPage = 1;
        monPills.querySelectorAll("[data-mon-filter]").forEach((el) => {
          el.classList.toggle("active", el === btn);
        });
        renderStockMonitoring();
      });
    }
    document.getElementById("monSearchInput")?.addEventListener("input", (e) => {
      state.monSearch = e.target.value;
      state.monPage = 1;
      renderStockMonitoring();
    });
    document.getElementById("monPageSizeSelect")?.addEventListener("change", (e) => {
      state.monPageSize = Number(e.target.value) || 10;
      state.monPage = 1;
      renderStockMonitoring();
    });
    document.getElementById("monPrevPageBtn")?.addEventListener("click", () => {
      if (state.monPage > 1) {
        state.monPage -= 1;
        renderStockMonitoring();
      }
    });
    document.getElementById("monNextPageBtn")?.addEventListener("click", () => {
      state.monPage += 1;
      renderStockMonitoring();
    });
    document.getElementById("monTableBody")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-quick-add-batch]");
      if (btn) {
        openBatchModal(btn.getAttribute("data-quick-add-batch"));
      }
    });

    // Movements Tab filters & pagination
    document.getElementById("movSearchInput")?.addEventListener("input", (e) => {
      state.movSearch = e.target.value;
      state.movPage = 1;
      renderMovementHistory();
    });
    document.getElementById("movTypeFilter")?.addEventListener("change", (e) => {
      state.movTypeFilter = e.target.value;
      state.movPage = 1;
      renderMovementHistory();
    });
    document.getElementById("movProductFilter")?.addEventListener("change", (e) => {
      state.movProductFilter = e.target.value;
      state.movPage = 1;
      renderMovementHistory();
    });
    document.getElementById("movPrevPageBtn")?.addEventListener("click", () => {
      if (state.movPage > 1) {
        state.movPage -= 1;
        renderMovementHistory();
      }
    });
    document.getElementById("movNextPageBtn")?.addEventListener("click", () => {
      state.movPage += 1;
      renderMovementHistory();
    });

    // Batch form listeners
    document.getElementById("bfPurchaseOrder")?.addEventListener("change", (e) => {
      populatePurchaseItemsForOrder(e.target.value);
    });
    document.getElementById("bfPurchaseItem")?.addEventListener("change", (e) => {
      const poId = Number(document.getElementById("bfPurchaseOrder").value);
      const itemId = Number(e.target.value);
      const detail = state.purchaseDetailsCache[poId];
      const item = detail && Array.isArray(detail.items)
        ? detail.items.find((i) => Number(i.purchaseItemId) === itemId)
        : null;
      syncProductAndQtyFromPurchaseItem(item);
    });
    document.getElementById("batchForm")?.addEventListener("submit", handleBatchSubmit);

    // Movement form listeners
    document.getElementById("mfProduct")?.addEventListener("change", (e) => {
      populateMovementBatchSelect(e.target.value);
    });
    document.getElementById("mfType")?.addEventListener("change", updateAdjustmentNotice);
    document.getElementById("movForm")?.addEventListener("submit", handleMovementSubmit);
  }

  let initialized = false;
  function bootstrapWithUser(user) {
    if (initialized) return;
    initialized = true;
    state.user = user;
    applyPermissionControls();
    bindEvents();
    if (can("products.view_inventorybatch")) {
      loadInventoryData();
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
