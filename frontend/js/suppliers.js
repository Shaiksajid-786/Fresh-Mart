/**
 * Fresh Mart Suppliers Management Controller (Django API Integration)
 * Connects to /products/suppliers/ and conditionally loads /products/purchases/ when permitted.
 */
(function (window, document) {
  "use strict";

  const {
    escapeHtml,
    formatCurrency,
    formatDate,
    formatUnit,
    animateCounter,
    renderIcons,
    showToast,
    confirmAction,
  } = window.FreshMartUtils;

  const api = window.FreshMartApi;

  const state = {
    suppliers: [],
    purchases: [],
    productsById: new Map(),
    purchaseItemsCache: new Map(),
    hasPurchaseAccess: false,
    loading: true,
    loadError: null,
    submitting: false,
    viewMode: "table",
    searchQuery: "",
    statusFilter: "",
    cityFilter: "",
    sortBy: "id_asc",
    page: 1,
    pageSize: 6,
    editingSupplierId: null,
    inspectingSupplierId: null,
    user: null,
  };

  function can(perm) {
    return api && api.auth ? api.auth.hasPermission(state.user, perm) : false;
  }

  function mapSupplier(raw) {
    const s = api.keysToCamel(raw);
    return {
      supplierId: Number(s.supplierId),
      supplierCode: s.supplierCode || "",
      supplierName: s.supplierName || "",
      contactPerson: s.contactPerson || "",
      phone: s.phone || "",
      email: s.email || "",
      address: s.address || "",
      city: s.city || "",
      state: s.state || "",
      pincode: s.pincode || "",
      isActive: s.isActive !== false,
    };
  }

  function mapPurchase(raw) {
    const p = api.keysToCamel(raw);
    return {
      purchaseId: Number(p.purchaseId),
      poNumber: p.invoiceNumber || "",
      supplierId: Number(p.supplierId),
      purchaseDate: p.purchaseDate || "",
      subtotal: Number(p.subtotal || 0),
      taxAmount: Number(p.taxAmount || 0),
      discountAmount: Number(p.discountAmount || 0),
      totalAmount: Number(p.totalAmount || 0),
      paymentStatus: p.paymentStatus || "Pending",
      purchaseStatus: p.purchaseStatus || "Pending",
      notes: p.notes || "",
    };
  }

  function getSupplier(supplierId) {
    return state.suppliers.find((s) => Number(s.supplierId) === Number(supplierId)) || null;
  }

  function renderStatusBadge(isActive) {
    return isActive
      ? '<span class="badge fm-badge-lime">Active</span>'
      : '<span class="badge fm-badge-muted">Inactive</span>';
  }

  function renderPaymentBadge(status) {
    if (status === "Paid") return '<span class="badge fm-badge-lime">Paid</span>';
    if (status === "Partial") return '<span class="badge fm-badge-warning">Partial</span>';
    return '<span class="badge fm-badge-harvest">Pending</span>';
  }

  function renderPurchaseStatusBadge(status) {
    if (status === "Received") return '<span class="badge fm-badge-lime">Received</span>';
    if (status === "Cancelled") return '<span class="badge fm-badge-danger">Cancelled</span>';
    return '<span class="badge fm-badge-harvest">Pending</span>';
  }

  function getSupplierMetrics(supplierId) {
    const orders = state.purchases
      .filter((p) => Number(p.supplierId) === Number(supplierId))
      .sort((a, b) => String(b.purchaseDate || "").localeCompare(String(a.purchaseDate || "")) || b.purchaseId - a.purchaseId);

    const nonCancelled = orders.filter((p) => p.purchaseStatus !== "Cancelled");
    const totalValue = nonCancelled.reduce((sum, p) => sum + Number(p.totalAmount || 0), 0);
    const averageValue = nonCancelled.length > 0 ? totalValue / nonCancelled.length : 0;

    return {
      orders,
      nonCancelledCount: nonCancelled.length,
      totalOrders: orders.length,
      totalValue,
      averageValue,
      lastOrderDate: orders[0] ? orders[0].purchaseDate : null,
    };
  }

  function applyPermissionControls() {
    const addBtn = document.getElementById("openCreateSupplierBtn");
    const drawerEditBtn = document.getElementById("supDrawerEditBtn");
    const drawerToggleBtn = document.getElementById("supDrawerToggleBtn");
    const drawerDelBtn = document.getElementById("supDrawerDeleteBtn");

    if (addBtn) addBtn.classList.toggle("d-none", !can("products.add_supplier"));
    if (drawerEditBtn) drawerEditBtn.classList.toggle("d-none", !can("products.change_supplier"));
    if (drawerToggleBtn) drawerToggleBtn.classList.toggle("d-none", !can("products.change_supplier"));
    if (drawerDelBtn) drawerDelBtn.classList.toggle("d-none", !can("products.delete_supplier"));
  }

  function renderKpis() {
    const totalSuppliers = state.suppliers.length;
    const activeSuppliers = state.suppliers.filter((s) => s.isActive).length;
    const inactiveSuppliers = totalSuppliers - activeSuppliers;

    animateCounter(document.getElementById("supKpiTotal"), totalSuppliers);
    animateCounter(document.getElementById("supKpiActive"), activeSuppliers);
    animateCounter(document.getElementById("supKpiInactive"), inactiveSuppliers);

    const ordersEl = document.getElementById("supKpiOrders");
    const ordersMeta = document.getElementById("supKpiOrdersMeta");
    const valEl = document.getElementById("supKpiValue");
    const valMeta = document.getElementById("supKpiValueMeta");

    if (state.hasPurchaseAccess) {
      const totalOrders = state.purchases.length;
      const nonCancelled = state.purchases.filter((p) => p.purchaseStatus !== "Cancelled");
      const cancelledCount = totalOrders - nonCancelled.length;
      const totalValue = nonCancelled.reduce((sum, p) => sum + Number(p.totalAmount || 0), 0);

      animateCounter(ordersEl, totalOrders);
      animateCounter(valEl, totalValue, formatCurrency);
      if (ordersMeta) {
        ordersMeta.textContent = cancelledCount > 0
          ? `${nonCancelled.length} active/received, ${cancelledCount} cancelled`
          : `${nonCancelled.length} active/received POs`;
      }
      if (valMeta) valMeta.textContent = "Excl. cancelled POs";
    } else {
      if (ordersEl) ordersEl.textContent = "—";
      if (valEl) valEl.textContent = "—";
      if (ordersMeta) ordersMeta.textContent = "Requires purchase access";
      if (valMeta) valMeta.textContent = "Requires purchase access";
    }
  }

  function populateCityFilter() {
    const citySelect = document.getElementById("supCityFilter");
    if (!citySelect) return;

    const cities = Array.from(
      new Set(state.suppliers.map((s) => (s.city || "").trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));

    const options = cities
      .map((city) => `<option value="${escapeHtml(city)}">${escapeHtml(city)}</option>`)
      .join("");

    citySelect.innerHTML = `<option value="">All Cities</option>${options}`;
    if (cities.includes(state.cityFilter)) {
      citySelect.value = state.cityFilter;
    } else {
      state.cityFilter = "";
      citySelect.value = "";
    }
  }

  function getFilteredAndSortedSuppliers() {
    const q = state.searchQuery.trim().toLowerCase();

    const enriched = state.suppliers
      .filter((s) => {
        if (state.statusFilter === "Active" && !s.isActive) return false;
        if (state.statusFilter === "Inactive" && s.isActive) return false;
        if (state.cityFilter && (s.city || "").trim() !== state.cityFilter) return false;

        if (q) {
          const hay = [
            s.supplierCode,
            s.supplierName,
            s.contactPerson,
            s.phone,
            s.email,
            s.city,
            s.state,
            s.pincode,
            s.address,
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((s) => ({
        supplier: s,
        metrics: getSupplierMetrics(s.supplierId),
      }));

    enriched.sort((a, b) => {
      switch (state.sortBy) {
        case "name_asc":
          return (a.supplier.supplierName || "").localeCompare(b.supplier.supplierName || "");
        case "name_desc":
          return (b.supplier.supplierName || "").localeCompare(a.supplier.supplierName || "");
        case "orders_desc":
          return b.metrics.totalOrders - a.metrics.totalOrders || b.metrics.totalValue - a.metrics.totalValue;
        case "value_desc":
          return b.metrics.totalValue - a.metrics.totalValue || b.metrics.totalOrders - a.metrics.totalOrders;
        case "id_asc":
        default:
          return (a.supplier.supplierCode || "").localeCompare(b.supplier.supplierCode || "");
      }
    });

    return enriched;
  }

  function renderActionButtonsHtml(supplier) {
    const allowChange = can("products.change_supplier");
    const allowDelete = can("products.delete_supplier");
    const toggleIcon = supplier.isActive ? "power-off" : "power";
    const toggleTitle = supplier.isActive ? "Deactivate supplier" : "Activate supplier";
    const toggleClass = supplier.isActive ? "btn-fm-outline" : "btn-outline-success";

    const editBtn = allowChange
      ? `<button type="button" class="btn btn-fm-outline" data-edit-supplier="${supplier.supplierId}" title="Edit supplier">
           <i data-lucide="pencil" class="fm-icon" aria-hidden="true"></i>
         </button>
         <button type="button" class="btn ${toggleClass}" data-toggle-supplier="${supplier.supplierId}" title="${toggleTitle}">
           <i data-lucide="${toggleIcon}" class="fm-icon" aria-hidden="true"></i>
         </button>`
      : "";

    const deleteBtn = allowDelete
      ? `<button type="button" class="btn btn-outline-danger" data-delete-supplier="${supplier.supplierId}" title="Delete supplier">
           <i data-lucide="trash-2" class="fm-icon" aria-hidden="true"></i>
         </button>`
      : "";

    return `
      <div class="btn-group btn-group-sm" role="group" aria-label="Supplier actions">
        <button type="button" class="btn btn-fm-outline" data-view-supplier="${supplier.supplierId}" title="View details">
          <i data-lucide="eye" class="fm-icon" aria-hidden="true"></i>
        </button>
        ${editBtn}
        ${deleteBtn}
      </div>
    `;
  }

  function formatLocationLabel(s) {
    const parts = [s.state, s.pincode].filter(Boolean);
    return parts.length > 0 ? parts.join(" • ") : "—";
  }

  function renderTableRows(rows) {
    const tbody = document.getElementById("supTableBody");
    if (!tbody) return;

    if (rows.length === 0) {
      const msg = state.suppliers.length === 0
        ? "No suppliers exist in the database yet."
        : "No suppliers match your search or filters.";
      tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted py-4">${escapeHtml(msg)}</td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map(({ supplier: s, metrics: m }) => {
        const poSubtext = state.hasPurchaseAccess
          ? `${m.totalOrders} PO(s) &bull; ${escapeHtml(formatCurrency(m.totalValue))}`
          : "Directory record";
        return `
          <tr>
            <td>
              <div class="fw-semibold text-white fm-tabular-nums">${escapeHtml(s.supplierCode)}</div>
              <div class="small text-muted">${escapeHtml(s.city || "—")}</div>
            </td>
            <td>
              <div class="fw-semibold text-white">${escapeHtml(s.supplierName)}</div>
              <div class="small text-muted fm-tabular-nums">${poSubtext}</div>
            </td>
            <td class="small fw-medium">${escapeHtml(s.contactPerson || "—")}</td>
            <td>
              <div class="small fw-medium fm-tabular-nums">${escapeHtml(s.phone)}</div>
              <div class="small text-muted text-break">${escapeHtml(s.email || "—")}</div>
            </td>
            <td>
              <div class="small" style="max-width: 210px;">${escapeHtml(s.address || "—")}</div>
            </td>
            <td class="small fm-tabular-nums fw-medium">${escapeHtml(formatLocationLabel(s))}</td>
            <td>${renderStatusBadge(s.isActive)}</td>
            <td class="text-end">${renderActionButtonsHtml(s)}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderCardGrid(rows) {
    const grid = document.getElementById("supCardsGrid");
    if (!grid) return;

    if (rows.length === 0) {
      const msg = state.suppliers.length === 0
        ? "No suppliers exist in the database yet."
        : "No suppliers match your search or filters.";
      grid.innerHTML = `<div class="col-12"><div class="text-center text-muted py-4">${escapeHtml(msg)}</div></div>`;
      return;
    }

    grid.innerHTML = rows
      .map(({ supplier: s, metrics: m }) => {
        const summaryStrip = state.hasPurchaseAccess
          ? `<div class="fm-pos-billing-summary d-flex justify-content-between align-items-center small mb-2 py-2">
               <div>
                 <span class="text-muted">POs:</span>
                 <strong class="text-white fm-tabular-nums">${m.totalOrders}</strong>
               </div>
               <div>
                 <span class="text-muted">Value:</span>
                 <strong class="text-success fm-tabular-nums">${escapeHtml(formatCurrency(m.totalValue))}</strong>
               </div>
             </div>`
          : "";

        return `
          <div class="col">
            <div class="fm-cat-card">
              <div>
                <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                  <span class="badge fm-badge-neutral fm-tabular-nums">${escapeHtml(s.supplierCode)}</span>
                  ${renderStatusBadge(s.isActive)}
                </div>
                <h4 class="h6 fw-bold text-white mb-1">${escapeHtml(s.supplierName)}</h4>
                <div class="small text-muted mb-2">${escapeHtml(s.contactPerson || "—")} &bull; ${escapeHtml(s.phone)}</div>
                <div class="small text-break mb-1"><span class="text-white fw-semibold">Email:</span> <span class="text-muted">${escapeHtml(s.email || "—")}</span></div>
                <div class="small mb-1"><span class="text-white fw-semibold">Address:</span> <span class="text-muted">${escapeHtml(s.address || "—")}, ${escapeHtml(s.city || "—")}</span></div>
                <div class="small fm-tabular-nums"><span class="text-white fw-semibold">State/PIN:</span> <span class="text-muted">${escapeHtml(formatLocationLabel(s))}</span></div>
              </div>

              <div>
                ${summaryStrip}
                <div class="d-flex justify-content-end">
                  ${renderActionButtonsHtml(s)}
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderDirectory() {
    const meta = document.getElementById("supDirectoryMeta");
    const summary = document.getElementById("supPageSummary");
    const prevBtn = document.getElementById("supPrevPageBtn");
    const nextBtn = document.getElementById("supNextPageBtn");
    const pageBar = document.getElementById("supPaginationBar");
    const tableWrap = document.getElementById("supTableWrap");
    const cardsWrap = document.getElementById("supCardsWrap");
    const tbody = document.getElementById("supTableBody");
    const grid = document.getElementById("supCardsGrid");

    if (state.loading) {
      if (meta) meta.textContent = "Loading suppliers from server...";
      if (pageBar) pageBar.classList.add("d-none");
      if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted py-4">Loading suppliers...</td></tr>';
      if (grid) grid.innerHTML = '<div class="col-12"><div class="text-center text-muted py-4">Loading suppliers...</div></div>';
      return;
    }

    if (state.loadError) {
      if (meta) meta.textContent = "Failed to load suppliers.";
      if (pageBar) pageBar.classList.add("d-none");
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center py-4"><div class="text-danger mb-2">${escapeHtml(state.loadError)}</div><button type="button" class="btn btn-fm-primary btn-sm" id="retrySuppliersBtn">Retry</button></td></tr>`;
      }
      if (grid) {
        grid.innerHTML = `<div class="col-12"><div class="text-center py-4 text-danger">${escapeHtml(state.loadError)}</div></div>`;
      }
      document.getElementById("retrySuppliersBtn")?.addEventListener("click", loadSuppliersData);
      return;
    }

    const list = getFilteredAndSortedSuppliers();
    const totalPages = Math.max(1, Math.ceil(list.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;

    const start = (state.page - 1) * state.pageSize;
    const rows = list.slice(start, start + state.pageSize);

    if (meta) {
      meta.textContent = `Showing ${rows.length} of ${list.length} supplier(s)`;
    }
    if (summary) {
      summary.textContent = `Page ${state.page} of ${totalPages}`;
    }
    if (prevBtn) prevBtn.disabled = state.page <= 1;
    if (nextBtn) nextBtn.disabled = state.page >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", list.length === 0);

    const isCards = state.viewMode === "cards";
    if (tableWrap) tableWrap.classList.toggle("d-none", isCards);
    if (cardsWrap) cardsWrap.classList.toggle("d-none", !isCards);

    renderTableRows(rows);
    renderCardGrid(rows);
    renderIcons();
  }

  function setViewMode(mode) {
    state.viewMode = mode === "cards" ? "cards" : "table";
    const tableBtn = document.getElementById("supViewTableBtn");
    const cardsBtn = document.getElementById("supViewCardsBtn");
    if (tableBtn) tableBtn.classList.toggle("active", state.viewMode === "table");
    if (cardsBtn) cardsBtn.classList.toggle("active", state.viewMode === "cards");
    renderDirectory();
  }

  async function loadSuppliedProductsForDrawer(supplierId, nonCancelledOrders) {
    const productsBody = document.getElementById("supDrawerProductsBody");
    if (!productsBody) return;

    if (!state.hasPurchaseAccess) {
      productsBody.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-3">Requires purchase view permission.</td></tr>';
      return;
    }
    if (nonCancelledOrders.length === 0) {
      productsBody.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-3">No recently supplied products recorded.</td></tr>';
      return;
    }

    const latestOrders = nonCancelledOrders.slice(0, 3);
    try {
      const details = await Promise.all(
        latestOrders.map(async (po) => {
          if (state.purchaseItemsCache.has(po.purchaseId)) {
            return { po, items: state.purchaseItemsCache.get(po.purchaseId) };
          }
          const resp = await api.get(`/products/purchases/${po.purchaseId}/`, { silentErrors: true });
          const items = Array.isArray(resp?.items) ? resp.items : [];
          state.purchaseItemsCache.set(po.purchaseId, items);
          return { po, items };
        })
      );

      if (state.inspectingSupplierId !== Number(supplierId)) return;

      const seen = new Set();
      const recent = [];
      details.forEach(({ po, items }) => {
        items.forEach((item) => {
          const pid = Number(item.product_id);
          if (seen.has(pid) || recent.length >= 5) return;
          seen.add(pid);
          const prod = state.productsById.get(pid);
          recent.push({
            productName: prod ? prod.product_name : `Product #${pid}`,
            sku: prod ? prod.sku : "—",
            unit: prod ? prod.unit : "unit",
            quantity: Number(item.quantity || 0),
            unitCost: Number(item.unit_cost || 0),
            lastDate: po.purchaseDate,
            poNumber: po.poNumber,
          });
        });
      });

      productsBody.innerHTML = recent.length === 0
        ? '<tr><td colspan="4" class="text-center text-muted py-3">No purchase line items found for recent POs.</td></tr>'
        : recent
            .map(
              (item) => `
              <tr>
                <td>
                  <div class="fw-semibold small text-white">${escapeHtml(item.productName)}</div>
                  <div class="text-muted" style="font-size: 0.72rem;">${escapeHtml(item.sku)} &bull; ${escapeHtml(item.poNumber)}</div>
                </td>
                <td class="text-center small fm-tabular-nums">${item.quantity} ${escapeHtml(typeof formatUnit === "function" ? formatUnit(item.unit, item.quantity) : item.unit)}</td>
                <td class="text-end small fm-tabular-nums">${escapeHtml(formatCurrency(item.unitCost))}</td>
                <td class="text-end small fm-tabular-nums">${escapeHtml(formatDate(item.lastDate))}</td>
              </tr>
            `
            )
            .join("");
    } catch (err) {
      productsBody.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-3">Unable to load purchase item details.</td></tr>';
    }
  }

  function populateSupplierDrawer(supplierId) {
    const s = getSupplier(supplierId);
    if (!s) return false;
    state.inspectingSupplierId = s.supplierId;

    const m = getSupplierMetrics(s.supplierId);

    document.getElementById("supDrawerCode").textContent = s.supplierCode;
    document.getElementById("supDrawerStatus").innerHTML = renderStatusBadge(s.isActive);
    document.getElementById("supDrawerName").textContent = s.supplierName;
    document.getElementById("supDrawerCity").textContent = `${s.city || "—"}${s.state ? `, ${s.state}` : ""}`;

    if (state.hasPurchaseAccess) {
      document.getElementById("supDrawerOrdersCount").textContent = String(m.totalOrders);
      document.getElementById("supDrawerTotalValue").textContent = formatCurrency(m.totalValue);
      document.getElementById("supDrawerAvgValue").textContent = formatCurrency(m.averageValue);
      document.getElementById("supDrawerLastOrder").textContent = m.lastOrderDate
        ? `Last PO: ${formatDate(m.lastOrderDate)}`
        : "No purchase orders yet";
    } else {
      document.getElementById("supDrawerOrdersCount").textContent = "—";
      document.getElementById("supDrawerTotalValue").textContent = "—";
      document.getElementById("supDrawerAvgValue").textContent = "—";
      document.getElementById("supDrawerLastOrder").textContent = "Requires purchase permission";
    }

    document.getElementById("supDrawerContact").textContent = s.contactPerson || "—";
    document.getElementById("supDrawerPhone").textContent = s.phone || "—";
    document.getElementById("supDrawerEmail").textContent = s.email || "—";
    document.getElementById("supDrawerAddress").textContent = s.address || "—";
    document.getElementById("supDrawerAddressCity").textContent = [s.city, s.state].filter(Boolean).join(", ") || "—";
    document.getElementById("supDrawerPincode").textContent = s.pincode || "—";

    const toggleLabel = document.getElementById("supDrawerToggleLabel");
    if (toggleLabel) {
      toggleLabel.textContent = s.isActive ? "Deactivate" : "Activate";
    }

    const historyBody = document.getElementById("supDrawerHistoryBody");
    if (!state.hasPurchaseAccess) {
      historyBody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-3">Purchase history requires purchase view permission.</td></tr>';
    } else {
      historyBody.innerHTML = m.orders.length === 0
        ? '<tr><td colspan="5" class="text-center text-muted py-3">No purchase orders recorded for this supplier.</td></tr>'
        : m.orders
            .map(
              (po) => `
              <tr>
                <td>
                  <div class="fw-semibold small text-white fm-tabular-nums">${escapeHtml(po.poNumber)}</div>
                </td>
                <td class="small fm-tabular-nums">${escapeHtml(formatDate(po.purchaseDate))}</td>
                <td class="text-end small fw-bold text-success fm-tabular-nums">${escapeHtml(formatCurrency(po.totalAmount))}</td>
                <td>${renderPaymentBadge(po.paymentStatus)}</td>
                <td>${renderPurchaseStatusBadge(po.purchaseStatus)}</td>
              </tr>
            `
            )
            .join("");
    }

    const txContainer = document.getElementById("supDrawerTransactions");
    if (!state.hasPurchaseAccess) {
      txContainer.innerHTML = '<div class="text-muted text-center">Purchase activity requires purchase view permission.</div>';
    } else {
      txContainer.innerHTML = m.orders.length === 0
        ? '<div class="text-muted text-center">No recent supplier purchases logged.</div>'
        : m.orders
            .slice(0, 6)
            .map(
              (po) => `
              <div class="d-flex justify-content-between align-items-start gap-2 py-2 border-bottom">
                <div>
                  <div class="fw-semibold text-white">
                    ${escapeHtml(po.poNumber)} &bull; ${escapeHtml(po.purchaseStatus)}
                    <span class="text-muted fw-normal">(${escapeHtml(po.paymentStatus)})</span>
                  </div>
                  <div class="text-muted">${escapeHtml(po.notes || "Purchase order recorded")}</div>
                </div>
                <div class="text-end text-nowrap">
                  <div class="fw-semibold text-success fm-tabular-nums">${escapeHtml(formatCurrency(po.totalAmount))}</div>
                  <div class="text-muted fm-tabular-nums" style="font-size: 0.72rem;">${escapeHtml(formatDate(po.purchaseDate))}</div>
                </div>
              </div>
            `
            )
            .join("");
    }

    const productsBody = document.getElementById("supDrawerProductsBody");
    if (productsBody) {
      productsBody.innerHTML = state.hasPurchaseAccess && m.nonCancelledCount > 0
        ? '<tr><td colspan="4" class="text-center text-muted py-3">Loading supplied items...</td></tr>'
        : '<tr><td colspan="4" class="text-center text-muted py-3">No recently supplied products recorded.</td></tr>';
    }

    if (state.hasPurchaseAccess && m.nonCancelledCount > 0) {
      loadSuppliedProductsForDrawer(s.supplierId, m.orders.filter((p) => p.purchaseStatus !== "Cancelled"));
    }

    applyPermissionControls();
    renderIcons();
    return true;
  }

  function openSupplierDetails(supplierId) {
    if (!populateSupplierDrawer(supplierId)) return;
    const drawerEl = document.getElementById("supDetailDrawer");
    if (drawerEl && window.bootstrap) {
      window.bootstrap.Offcanvas.getOrCreateInstance(drawerEl).show();
    }
  }

  function showFormError(msg) {
    const errEl = document.getElementById("supFormError");
    if (!errEl) return;
    if (!msg) {
      errEl.classList.add("d-none");
      errEl.textContent = "";
    } else {
      errEl.textContent = msg;
      errEl.classList.remove("d-none");
    }
  }

  function openSupplierModal(supplierId = null) {
    const isEdit = supplierId !== null;
    if (isEdit && !can("products.change_supplier")) {
      showToast("You do not have permission to edit suppliers.", "danger");
      return;
    }
    if (!isEdit && !can("products.add_supplier")) {
      showToast("You do not have permission to add suppliers.", "danger");
      return;
    }

    const modalEl = document.getElementById("supFormModal");
    if (!modalEl) return;
    showFormError("");

    const existing = isEdit ? getSupplier(supplierId) : null;
    if (isEdit && !existing) return;

    state.editingSupplierId = isEdit ? existing.supplierId : null;
    document.getElementById("supFormModalLabel").textContent = isEdit
      ? `Edit Supplier — ${existing.supplierCode}`
      : "Add New Supplier";
    document.getElementById("supFormSaveBtn").textContent = isEdit ? "Update Supplier" : "Save Supplier";

    document.getElementById("sfCode").value = existing ? existing.supplierCode : "";
    document.getElementById("sfName").value = existing ? existing.supplierName : "";
    document.getElementById("sfContact").value = existing ? existing.contactPerson || "" : "";
    document.getElementById("sfPhone").value = existing ? existing.phone : "";
    document.getElementById("sfEmail").value = existing ? existing.email || "" : "";
    document.getElementById("sfStatus").value = existing && !existing.isActive ? "Inactive" : "Active";
    document.getElementById("sfAddress").value = existing ? existing.address || "" : "";
    document.getElementById("sfCity").value = existing ? existing.city || "" : "";
    document.getElementById("sfState").value = existing ? existing.state || "" : "";
    document.getElementById("sfPincode").value = existing ? existing.pincode || "" : "";

    if (window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    if (state.submitting) return;
    showFormError("");

    const supplierCode = document.getElementById("sfCode").value.trim().toUpperCase();
    const supplierName = document.getElementById("sfName").value.trim();
    const contactPerson = document.getElementById("sfContact").value.trim();
    const phone = document.getElementById("sfPhone").value.trim();
    const email = document.getElementById("sfEmail").value.trim();
    const isActive = document.getElementById("sfStatus").value !== "Inactive";
    const address = document.getElementById("sfAddress").value.trim();
    const city = document.getElementById("sfCity").value.trim();
    const stateName = document.getElementById("sfState").value.trim();
    const pincode = document.getElementById("sfPincode").value.trim();

    if (!supplierCode || !supplierName || !phone) {
      showFormError("Supplier ID, Supplier Name, and Phone Number are required.");
      return;
    }

    const digitsOnly = phone.replace(/\D/g, "");
    if (digitsOnly.length < 7 || digitsOnly.length > 15) {
      showFormError("Please enter a valid phone number (7 to 15 digits).");
      return;
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showFormError("Please enter a valid email address.");
      return;
    }

    const payload = {
      supplier_name: supplierName,
      supplier_code: supplierCode,
      phone,
      contact_person: contactPerson || null,
      email: email || null,
      address: address || null,
      city: city || null,
      state: stateName || null,
      pincode: pincode || null,
      is_active: isActive,
    };

    const saveBtn = document.getElementById("supFormSaveBtn");
    state.submitting = true;
    if (saveBtn) saveBtn.disabled = true;

    try {
      const isEdit = state.editingSupplierId !== null;
      if (isEdit) {
        await api.put(`/products/suppliers/update/${state.editingSupplierId}/`, payload, { silentErrors: true });
        showToast(`${supplierName} updated.`, "success");
      } else {
        await api.post("/products/suppliers/create/", payload, { silentErrors: true });
        showToast(`${supplierName} (${supplierCode}) added.`, "success");
      }

      const modalEl = document.getElementById("supFormModal");
      if (modalEl && window.bootstrap) {
        const instance = window.bootstrap.Modal.getInstance(modalEl);
        if (instance) instance.hide();
      }

      await loadSuppliersData();
      if (isEdit && state.inspectingSupplierId === state.editingSupplierId) {
        populateSupplierDrawer(state.inspectingSupplierId);
      }
    } catch (err) {
      const msg = err && err.message ? err.message : "Failed to save supplier.";
      showFormError(msg);
      showToast(msg, "danger");
    } finally {
      state.submitting = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function toggleSupplierStatus(supplierId) {
    if (!can("products.change_supplier")) {
      showToast("You do not have permission to change supplier status.", "danger");
      return;
    }
    const s = getSupplier(supplierId);
    if (!s) return;

    const nextActive = !s.isActive;
    const actionLabel = nextActive ? "Activate" : "Deactivate";

    const confirmed = await confirmAction({
      title: `${actionLabel} Supplier`,
      message: nextActive
        ? `Activate "${s.supplierName}" (${s.supplierCode}) so it is marked active in MySQL?`
        : `Deactivate "${s.supplierName}" (${s.supplierCode})? Existing purchase records remain intact.`,
      confirmText: actionLabel,
      confirmVariant: nextActive ? "success" : "warning",
    });
    if (!confirmed) return;

    try {
      await api.put(`/products/suppliers/update/${s.supplierId}/`, { is_active: nextActive });
      showToast(`${s.supplierName} is now ${nextActive ? "Active" : "Inactive"}.`, "success");
      await loadSuppliersData();
      if (state.inspectingSupplierId === s.supplierId) {
        populateSupplierDrawer(s.supplierId);
      }
    } catch (err) {
      // api.put surfaces server error; state stays unchanged
    }
  }

  async function deleteSupplier(supplierId) {
    if (!can("products.delete_supplier")) {
      showToast("You do not have permission to delete suppliers.", "danger");
      return;
    }
    const s = getSupplier(supplierId);
    if (!s) return;

    const confirmed = await confirmAction({
      title: "Delete Supplier",
      message: `Remove "${s.supplierName}" (${s.supplierCode}) from the database?`,
      confirmText: "Delete",
      confirmVariant: "danger",
    });
    if (!confirmed) return;

    try {
      await api.del(`/products/suppliers/delete/${s.supplierId}/`);

      if (state.inspectingSupplierId === s.supplierId) {
        state.inspectingSupplierId = null;
        const drawerEl = document.getElementById("supDetailDrawer");
        if (drawerEl && window.bootstrap) {
          const drawer = window.bootstrap.Offcanvas.getInstance(drawerEl);
          if (drawer) drawer.hide();
        }
      }

      showToast(`${s.supplierName} removed.`, "success");
      await loadSuppliersData();
    } catch (err) {
      // Server errors (e.g. FK protection or 403) keep supplier in UI
    }
  }

  async function loadSuppliersData() {
    state.loading = true;
    state.loadError = null;
    renderDirectory();

    try {
      const canPurchases = can("products.view_purchase");
      const canProducts = can("products.view_product");
      state.hasPurchaseAccess = canPurchases;

      const reqs = [api.get("/products/suppliers/", { silentErrors: true })];
      if (canPurchases) reqs.push(api.get("/products/purchases/", { silentErrors: true }));
      if (canPurchases && canProducts) reqs.push(api.get("/products/", { silentErrors: true }));

      const [supResp, purResp, prodResp] = await Promise.all(reqs);

      state.purchaseItemsCache.clear();
      state.suppliers = Array.isArray(supResp?.suppliers) ? supResp.suppliers.map(mapSupplier) : [];
      state.purchases = canPurchases && Array.isArray(purResp?.purchases)
        ? purResp.purchases.map(mapPurchase)
        : [];

      state.productsById = new Map();
      if (canPurchases && canProducts && Array.isArray(prodResp?.products)) {
        prodResp.products.forEach((p) => {
          state.productsById.set(Number(p.product_id), p);
        });
      }

      state.loading = false;
      state.loadError = null;
    } catch (err) {
      state.loading = false;
      state.loadError = err && err.message ? err.message : "Failed to load suppliers from Django API.";
      showToast(state.loadError, "danger");
    }

    applyPermissionControls();
    renderKpis();
    populateCityFilter();
    renderDirectory();
  }

  function resetFilters() {
    state.searchQuery = "";
    state.statusFilter = "";
    state.cityFilter = "";
    state.sortBy = "id_asc";
    state.page = 1;

    document.getElementById("supSearchInput").value = "";
    document.getElementById("supStatusFilter").value = "";
    document.getElementById("supCityFilter").value = "";
    document.getElementById("supSortSelect").value = "id_asc";
    renderDirectory();
  }

  function bindEvents() {
    document.getElementById("openCreateSupplierBtn")?.addEventListener("click", () => openSupplierModal(null));
    document.getElementById("supForm")?.addEventListener("submit", handleFormSubmit);

    document.getElementById("supViewTableBtn")?.addEventListener("click", () => setViewMode("table"));
    document.getElementById("supViewCardsBtn")?.addEventListener("click", () => setViewMode("cards"));

    document.getElementById("supSearchInput")?.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      state.page = 1;
      renderDirectory();
    });
    document.getElementById("supStatusFilter")?.addEventListener("change", (e) => {
      state.statusFilter = e.target.value;
      state.page = 1;
      renderDirectory();
    });
    document.getElementById("supCityFilter")?.addEventListener("change", (e) => {
      state.cityFilter = e.target.value;
      state.page = 1;
      renderDirectory();
    });
    document.getElementById("supSortSelect")?.addEventListener("change", (e) => {
      state.sortBy = e.target.value;
      state.page = 1;
      renderDirectory();
    });
    document.getElementById("supPageSizeSelect")?.addEventListener("change", (e) => {
      state.pageSize = Number(e.target.value) || 6;
      state.page = 1;
      renderDirectory();
    });
    document.getElementById("supResetFiltersBtn")?.addEventListener("click", resetFilters);

    document.getElementById("supPrevPageBtn")?.addEventListener("click", () => {
      if (state.page > 1) {
        state.page -= 1;
        renderDirectory();
      }
    });
    document.getElementById("supNextPageBtn")?.addEventListener("click", () => {
      state.page += 1;
      renderDirectory();
    });

    const handleDirectoryClick = (e) => {
      const viewBtn = e.target.closest("[data-view-supplier]");
      if (viewBtn) {
        openSupplierDetails(Number(viewBtn.getAttribute("data-view-supplier")));
        return;
      }
      const editBtn = e.target.closest("[data-edit-supplier]");
      if (editBtn) {
        openSupplierModal(Number(editBtn.getAttribute("data-edit-supplier")));
        return;
      }
      const toggleBtn = e.target.closest("[data-toggle-supplier]");
      if (toggleBtn) {
        toggleSupplierStatus(Number(toggleBtn.getAttribute("data-toggle-supplier")));
        return;
      }
      const delBtn = e.target.closest("[data-delete-supplier]");
      if (delBtn) {
        deleteSupplier(Number(delBtn.getAttribute("data-delete-supplier")));
      }
    };

    document.getElementById("supTableBody")?.addEventListener("click", handleDirectoryClick);
    document.getElementById("supCardsGrid")?.addEventListener("click", handleDirectoryClick);

    document.getElementById("supDrawerEditBtn")?.addEventListener("click", () => {
      if (state.inspectingSupplierId !== null) {
        openSupplierModal(state.inspectingSupplierId);
      }
    });
    document.getElementById("supDrawerToggleBtn")?.addEventListener("click", () => {
      if (state.inspectingSupplierId !== null) {
        toggleSupplierStatus(state.inspectingSupplierId);
      }
    });
    document.getElementById("supDrawerDeleteBtn")?.addEventListener("click", () => {
      if (state.inspectingSupplierId !== null) {
        deleteSupplier(state.inspectingSupplierId);
      }
    });
  }

  let initialized = false;
  function bootstrapWithUser(user) {
    if (initialized) return;
    initialized = true;
    state.user = user;
    applyPermissionControls();
    bindEvents();
    if (can("products.view_supplier")) {
      loadSuppliersData();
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
