/**
 * Fresh Mart Purchases Management Controller (Django API Integration)
 * Connects to /products/purchases/ with sequential two-stage creation and status PATCH updates.
 */
(function (window, document) {
  "use strict";

  const {
    escapeHtml,
    formatCurrency,
    formatDate,
    animateCounter,
    renderIcons,
    showToast,
    confirmAction,
  } = window.FreshMartUtils;

  const api = window.FreshMartApi;

  const state = {
    purchases: [],
    suppliers: [],
    products: [],
    loading: true,
    loadError: null,
    submitting: false,
    searchQuery: "",
    supplierFilter: "",
    dateFilter: "",
    payStatusFilter: "",
    statusFilter: "",
    sortBy: "date_desc",
    page: 1,
    pageSize: 6,
    inspectingPurchaseId: null,
    formItems: [],
    pendingHeader: null,
    user: null,
  };

  function can(perm) {
    return api && api.auth ? api.auth.hasPermission(state.user, perm) : false;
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
      items: Array.isArray(p.items)
        ? p.items.map((i) => ({
            purchaseItemId: Number(i.purchaseItemId),
            productId: Number(i.productId),
            quantity: Number(i.quantity || 0),
            unitCost: Number(i.unitCost || 0),
            taxRate: Number(i.taxRate || 0),
            discountAmount: Number(i.discountAmount || 0),
            lineTotal: Number(i.lineTotal || 0),
          }))
        : [],
    };
  }

  function mapSupplier(raw) {
    const s = api.keysToCamel(raw);
    return {
      supplierId: Number(s.supplierId),
      supplierCode: s.supplierCode || "",
      supplierName: s.supplierName || "",
      contactPerson: s.contactPerson || "",
      phone: s.phone || "",
      city: s.city || "",
      isActive: s.isActive !== false,
    };
  }

  function mapProduct(raw) {
    const p = api.keysToCamel(raw);
    return {
      productId: Number(p.productId),
      productName: p.productName || "",
      sku: p.sku || "",
      costPrice: Number(p.costPrice || 0),
      unit: p.unit || "",
      isActive: p.isActive !== false,
    };
  }

  function getSupplier(supplierId) {
    return state.suppliers.find((s) => Number(s.supplierId) === Number(supplierId)) || null;
  }

  function getProduct(productId) {
    return state.products.find((p) => Number(p.productId) === Number(productId)) || null;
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

  function applyPermissionControls() {
    const createBtn = document.getElementById("openCreatePurchaseBtn");
    const canCreate = can("products.add_purchase") && can("products.add_purchaseitem");
    if (createBtn) createBtn.classList.toggle("d-none", !canCreate);

    const statusPanel = document.getElementById("purDrawerStatusPanel");
    if (statusPanel) statusPanel.classList.toggle("d-none", !can("products.change_purchase"));
  }

  function renderKpis() {
    const totalCount = state.purchases.length;
    const nonCancelled = state.purchases.filter((p) => p.purchaseStatus !== "Cancelled");
    const totalAmount = nonCancelled.reduce((sum, p) => sum + Number(p.totalAmount || 0), 0);
    const pendingCount = state.purchases.filter((p) => p.purchaseStatus === "Pending").length;
    const completedCount = state.purchases.filter((p) => p.purchaseStatus === "Received").length;

    const nowPrefix = new Date().toISOString().slice(0, 7);
    const monthList = nonCancelled.filter((p) => String(p.purchaseDate || "").slice(0, 7) === nowPrefix);
    const monthAmount = monthList.reduce((sum, p) => sum + Number(p.totalAmount || 0), 0);

    animateCounter(document.getElementById("purKpiTotal"), totalCount);
    animateCounter(document.getElementById("purKpiAmount"), totalAmount, formatCurrency);
    animateCounter(document.getElementById("purKpiPending"), pendingCount);
    animateCounter(document.getElementById("purKpiCompleted"), completedCount);
    animateCounter(document.getElementById("purKpiMonth"), monthList.length);

    const monthMeta = document.getElementById("purKpiMonthMeta");
    if (monthMeta) {
      monthMeta.textContent = formatCurrency(monthAmount);
    }
  }

  function populateDropdowns() {
    const supOptions = state.suppliers
      .map((s) => `<option value="${s.supplierId}">${escapeHtml(s.supplierName)} (${escapeHtml(s.supplierCode)})</option>`)
      .join("");

    const supFilter = document.getElementById("purSupplierFilter");
    if (supFilter) {
      supFilter.innerHTML = `<option value="">All Suppliers</option>${supOptions}`;
      supFilter.value = state.supplierFilter;
    }

    const pfSupplier = document.getElementById("pfSupplier");
    if (pfSupplier) {
      const prev = pfSupplier.value;
      pfSupplier.innerHTML = state.suppliers.length > 0
        ? supOptions
        : '<option value="">No suppliers available</option>';
      if (prev && state.suppliers.some((s) => String(s.supplierId) === prev)) {
        pfSupplier.value = prev;
      }
    }
  }

  function getFilteredAndSortedPurchases() {
    const q = state.searchQuery.trim().toLowerCase();
    const list = state.purchases.filter((p) => {
      const sup = getSupplier(p.supplierId);
      if (state.supplierFilter && Number(p.supplierId) !== Number(state.supplierFilter)) {
        return false;
      }
      if (state.dateFilter && String(p.purchaseDate || "").slice(0, 10) !== state.dateFilter) {
        return false;
      }
      if (state.payStatusFilter && p.paymentStatus !== state.payStatusFilter) {
        return false;
      }
      if (state.statusFilter && p.purchaseStatus !== state.statusFilter) {
        return false;
      }
      if (q) {
        const hay = `${p.poNumber} ${sup ? sup.supplierName : ""} ${p.notes || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (state.sortBy) {
        case "date_asc":
          return String(a.purchaseDate || "").localeCompare(String(b.purchaseDate || ""));
        case "amount_desc":
          return b.totalAmount - a.totalAmount;
        case "amount_asc":
          return a.totalAmount - b.totalAmount;
        case "date_desc":
        default:
          return String(b.purchaseDate || "").localeCompare(String(a.purchaseDate || "")) || b.purchaseId - a.purchaseId;
      }
    });

    return list;
  }

  function renderTable() {
    const tbody = document.getElementById("purTableBody");
    const meta = document.getElementById("purTableMeta");
    const summary = document.getElementById("purPageSummary");
    const prevBtn = document.getElementById("purPrevPageBtn");
    const nextBtn = document.getElementById("purNextPageBtn");
    const pageBar = document.getElementById("purPaginationBar");
    if (!tbody) return;

    if (state.loading) {
      if (meta) meta.textContent = "Loading purchase orders from server...";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted py-4">Loading purchases...</td></tr>';
      return;
    }

    if (state.loadError) {
      if (meta) meta.textContent = "Failed to load purchases.";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = `<tr><td colspan="8" class="text-center py-4"><div class="text-danger mb-2">${escapeHtml(state.loadError)}</div><button type="button" class="btn btn-fm-primary btn-sm" id="retryPurchasesBtn">Retry</button></td></tr>`;
      document.getElementById("retryPurchasesBtn")?.addEventListener("click", loadPurchasesData);
      return;
    }

    const list = getFilteredAndSortedPurchases();
    const totalPages = Math.max(1, Math.ceil(list.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;

    const start = (state.page - 1) * state.pageSize;
    const rows = list.slice(start, start + state.pageSize);

    if (meta) {
      meta.textContent = `Showing ${rows.length} of ${list.length} purchase order(s)`;
    }
    if (summary) {
      summary.textContent = `Page ${state.page} of ${totalPages}`;
    }
    if (prevBtn) prevBtn.disabled = state.page <= 1;
    if (nextBtn) nextBtn.disabled = state.page >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", list.length === 0);

    if (rows.length === 0) {
      const msg = state.purchases.length === 0
        ? "No purchase orders exist in the database yet."
        : "No purchase orders match your search or filters.";
      tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted py-4">${escapeHtml(msg)}</td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map((p) => {
        const sup = getSupplier(p.supplierId);
        return `
          <tr>
            <td>
              <div class="fw-semibold text-white fm-tabular-nums">${escapeHtml(p.poNumber)}</div>
              <div class="small text-muted fm-tabular-nums">PO #${p.purchaseId}</div>
            </td>
            <td class="small fw-medium">${escapeHtml(sup ? sup.supplierName : `Supplier #${p.supplierId}`)}</td>
            <td class="small fm-tabular-nums">${escapeHtml(formatDate(p.purchaseDate))}</td>
            <td class="small text-muted" style="max-width: 190px;">${escapeHtml(p.notes || "—")}</td>
            <td class="text-end fw-bold text-success fm-tabular-nums">${escapeHtml(formatCurrency(p.totalAmount))}</td>
            <td>${renderPaymentBadge(p.paymentStatus)}</td>
            <td>${renderPurchaseStatusBadge(p.purchaseStatus)}</td>
            <td class="text-end">
              <button type="button" class="btn btn-fm-outline btn-sm d-inline-flex align-items-center gap-1" data-view-purchase="${p.purchaseId}" title="View purchase details">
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

  function renderDrawerContent(p) {
    const sup = getSupplier(p.supplierId);
    document.getElementById("purDrawerPo").textContent = p.poNumber;
    document.getElementById("purDrawerTitle").textContent = sup ? sup.supplierName : `Purchase #${p.purchaseId}`;
    document.getElementById("purDrawerPayStatus").innerHTML = renderPaymentBadge(p.paymentStatus);
    document.getElementById("purDrawerStatus").innerHTML = renderPurchaseStatusBadge(p.purchaseStatus);
    document.getElementById("purDrawerDates").textContent = `Purchased ${formatDate(p.purchaseDate)}`;

    document.getElementById("purDrawerSupplier").innerHTML = sup
      ? `<div class="text-white"><strong>${escapeHtml(sup.supplierName)}</strong> <span class="text-muted">(${escapeHtml(sup.supplierCode)})</span></div>
         <div class="text-muted">Contact: ${escapeHtml(sup.contactPerson || "—")} &bull; ${escapeHtml(sup.phone)} &bull; ${escapeHtml(sup.city || "—")}</div>`
      : `<div class="text-muted">Supplier #${p.supplierId}</div>`;

    document.getElementById("purDrawerSubtotal").textContent = formatCurrency(p.subtotal);
    document.getElementById("purDrawerTax").textContent = formatCurrency(p.taxAmount);
    document.getElementById("purDrawerDiscount").textContent = `-${formatCurrency(p.discountAmount)}`;
    document.getElementById("purDrawerTotal").textContent = formatCurrency(p.totalAmount);
    document.getElementById("purDrawerNotes").textContent = p.notes || "—";

    const paySelect = document.getElementById("purDrawerPaySelect");
    const statusSelect = document.getElementById("purDrawerStatusSelect");
    if (paySelect) paySelect.value = p.paymentStatus;
    if (statusSelect) statusSelect.value = p.purchaseStatus;

    const itemsBody = document.getElementById("purDrawerItemsBody");
    itemsBody.innerHTML = (p.items || []).length === 0
      ? '<tr><td colspan="4" class="text-center text-muted py-3">No line items recorded for this purchase.</td></tr>'
      : p.items
          .map((item) => {
            const prod = getProduct(item.productId);
            return `
              <tr>
                <td>
                  <div class="fw-semibold small text-white">${escapeHtml(prod ? prod.productName : `Product #${item.productId}`)}</div>
                  <div class="text-muted" style="font-size: 0.72rem;">
                    ${escapeHtml(prod ? prod.sku : `ID #${item.productId}`)}
                    ${item.taxRate ? ` &bull; Tax ${item.taxRate}%` : ""}
                    ${item.discountAmount ? ` &bull; Disc -${escapeHtml(formatCurrency(item.discountAmount))}` : ""}
                  </div>
                </td>
                <td class="text-center small fm-tabular-nums">${item.quantity}</td>
                <td class="text-end small fm-tabular-nums">${escapeHtml(formatCurrency(item.unitCost))}</td>
                <td class="text-end small fw-bold text-success fm-tabular-nums">${escapeHtml(formatCurrency(item.lineTotal))}</td>
              </tr>
            `;
          })
          .join("");

    applyPermissionControls();
    renderIcons();
  }

  async function openPurchaseDetails(purchaseId) {
    const id = Number(purchaseId);
    state.inspectingPurchaseId = id;

    const summary = state.purchases.find((p) => p.purchaseId === id);
    if (summary) {
      renderDrawerContent(summary);
    }
    const itemsBody = document.getElementById("purDrawerItemsBody");
    if (itemsBody) {
      itemsBody.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-3">Loading line items...</td></tr>';
    }

    const drawerEl = document.getElementById("purDetailDrawer");
    if (drawerEl && window.bootstrap) {
      window.bootstrap.Offcanvas.getOrCreateInstance(drawerEl).show();
    }

    try {
      const detailResp = await api.get(`/products/purchases/${id}/`);
      if (state.inspectingPurchaseId !== id) return;
      const detailed = mapPurchase(detailResp);
      const idx = state.purchases.findIndex((p) => p.purchaseId === id);
      if (idx !== -1) state.purchases[idx] = detailed;
      renderDrawerContent(detailed);
    } catch (err) {
      if (itemsBody) {
        itemsBody.innerHTML = '<tr><td colspan="4" class="text-center text-danger py-3">Unable to load purchase items.</td></tr>';
      }
    }
  }

  async function handleDrawerStatusUpdate() {
    if (!can("products.change_purchase")) {
      showToast("You do not have permission to update purchase status.", "danger");
      return;
    }
    const id = state.inspectingPurchaseId;
    if (!id) return;

    const payStatus = document.getElementById("purDrawerPaySelect").value;
    const purchaseStatus = document.getElementById("purDrawerStatusSelect").value;
    const current = state.purchases.find((p) => p.purchaseId === id);

    if (current && current.paymentStatus === payStatus && current.purchaseStatus === purchaseStatus) {
      showToast("No status changes selected.", "info");
      return;
    }

    const saveBtn = document.getElementById("purDrawerSaveStatusBtn");
    if (saveBtn) saveBtn.disabled = true;

    try {
      await api.patch(`/products/purchases/update-status/${id}/`, {
        payment_status: payStatus,
        purchase_status: purchaseStatus,
      });
      showToast("Purchase status updated.", "success");
      await loadPurchasesData();
      if (state.inspectingPurchaseId === id) {
        await openPurchaseDetails(id);
      }
    } catch (err) {
      // api.patch displays error toast
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  /* ======================================================================
   * TWO-STAGE PURCHASE CREATION WITH PARTIAL-FAILURE RECOVERY
   * ====================================================================== */
  function calculateFormTotals() {
    const subtotal = state.formItems.reduce(
      (sum, row) => sum + Math.max(0, Number(row.quantity || 0)) * Math.max(0, Number(row.unitCost || 0)),
      0
    );
    const rawTax = Number(document.getElementById("pfTaxRate").value);
    const rawDisc = Number(document.getElementById("pfDiscount").value);
    const taxRate = Number.isNaN(rawTax) ? 0 : Math.max(0, rawTax);
    const discountAmount = Number.isNaN(rawDisc) ? 0 : Math.max(0, rawDisc);
    const taxAmount = Math.round(subtotal * (taxRate / 100) * 100) / 100;
    const grandTotal = Math.round((subtotal + taxAmount - discountAmount) * 100) / 100;

    return {
      subtotal: Math.round(subtotal * 100) / 100,
      taxRate,
      taxAmount,
      discountAmount: Math.round(discountAmount * 100) / 100,
      grandTotal,
      rawTax,
      rawDisc,
    };
  }

  function renderFormTotals() {
    const t = calculateFormTotals();
    document.getElementById("pfSubtotalVal").textContent = formatCurrency(t.subtotal);
    document.getElementById("pfTaxVal").textContent = formatCurrency(t.taxAmount);
    document.getElementById("pfDiscountVal").textContent = `-${formatCurrency(t.discountAmount)}`;
    const gt = document.getElementById("pfGrandTotalVal");
    gt.textContent = formatCurrency(t.grandTotal);
    gt.classList.toggle("text-danger", t.grandTotal < 0);
    gt.classList.toggle("text-success", t.grandTotal >= 0);
  }

  function setHeaderLocked(locked) {
    ["pfSupplier", "pfPoNumber", "pfPurchaseDate", "pfPayStatus", "pfPurchaseStatus", "pfTaxRate", "pfDiscount", "pfNotes"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = locked;
    });
    const saveBtn = document.getElementById("purFormSaveBtn");
    if (saveBtn) {
      saveBtn.textContent = locked ? "Retry Failed Items" : "Save Purchase Order";
    }
  }

  function renderFormItems() {
    const tbody = document.getElementById("pfItemsBody");
    if (!tbody) return;

    const prodOptions = (selectedId) => {
      if (state.products.length === 0) return '<option value="">No products available</option>';
      return state.products
        .map(
          (p) =>
            `<option value="${p.productId}" ${Number(p.productId) === Number(selectedId) ? "selected" : ""}>${escapeHtml(p.productName)} (${escapeHtml(p.sku)})</option>`
        )
        .join("");
    };

    tbody.innerHTML = state.formItems
      .map((item, idx) => {
        const saved = Boolean(state.pendingHeader && state.pendingHeader.savedIndices.has(idx));
        const lineTotal = Number(item.quantity || 0) * Number(item.unitCost || 0);
        return `
          <tr>
            <td>
              <select class="form-select form-select-sm" data-item-prod-idx="${idx}" ${saved ? "disabled" : ""} aria-label="Select product">
                ${prodOptions(item.productId)}
              </select>
            </td>
            <td>
              <input type="number" class="form-control form-control-sm fm-tabular-nums" min="1" step="1" value="${item.quantity}" data-item-qty-idx="${idx}" ${saved ? "disabled" : ""} aria-label="Quantity">
            </td>
            <td>
              <input type="number" class="form-control form-control-sm fm-tabular-nums" min="0" step="0.01" value="${item.unitCost}" data-item-cost-idx="${idx}" ${saved ? "disabled" : ""} aria-label="Cost per unit">
            </td>
            <td class="text-end fw-semibold fm-tabular-nums" data-item-total-idx="${idx}">
              ${escapeHtml(formatCurrency(lineTotal))}
              ${saved ? '<div class="small text-success">Saved</div>' : ""}
            </td>
            <td class="text-end">
              <button type="button" class="btn btn-link btn-sm text-danger p-0" data-remove-item-idx="${idx}" ${saved || state.formItems.length <= 1 ? "disabled" : ""} aria-label="Remove item">
                <i data-lucide="x-circle" class="fm-icon"></i>
              </button>
            </td>
          </tr>
        `;
      })
      .join("");

    renderFormTotals();
    renderIcons();
  }

  function showFormError(msg) {
    const errEl = document.getElementById("purFormError");
    if (!errEl) return;
    if (!msg) {
      errEl.classList.add("d-none");
      errEl.textContent = "";
    } else {
      errEl.textContent = msg;
      errEl.classList.remove("d-none");
    }
  }

  function updatePartialBanner() {
    const banner = document.getElementById("purPartialBanner");
    const textEl = document.getElementById("purPartialText");
    if (!banner || !textEl) return;

    if (!state.pendingHeader) {
      banner.classList.add("d-none");
      textEl.textContent = "";
      return;
    }
    textEl.textContent = `Purchase header #${state.pendingHeader.purchaseId} (${state.pendingHeader.invoiceNumber}) was created, but ${state.formItems.length - state.pendingHeader.savedIndices.size} item(s) remain unsaved.`;
    banner.classList.remove("d-none");
  }

  function openPurchaseModal() {
    if (!can("products.add_purchase") || !can("products.add_purchaseitem")) {
      showToast("You do not have permission to create purchase orders.", "danger");
      return;
    }

    const modalEl = document.getElementById("purFormModal");
    showFormError("");
    state.pendingHeader = null;
    updatePartialBanner();
    setHeaderLocked(false);
    populateDropdowns();

    const todayStr = new Date().toISOString().slice(0, 10);
    document.getElementById("pfSupplier").value = state.suppliers[0] ? String(state.suppliers[0].supplierId) : "";
    document.getElementById("pfPoNumber").value = "";
    document.getElementById("pfPurchaseDate").value = todayStr;
    document.getElementById("pfPayStatus").value = "Pending";
    document.getElementById("pfPurchaseStatus").value = "Pending";
    document.getElementById("pfTaxRate").value = "5.00";
    document.getElementById("pfDiscount").value = "0.00";
    document.getElementById("pfNotes").value = "";

    const firstProd = state.products[0];
    state.formItems = [
      {
        productId: firstProd ? firstProd.productId : "",
        quantity: 10,
        unitCost: firstProd ? firstProd.costPrice : 0,
      },
    ];

    renderFormItems();
    if (modalEl && window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
  }

  async function handlePurchaseFormSubmit(event) {
    event.preventDefault();
    if (state.submitting) return;
    showFormError("");

    const supplierId = Number(document.getElementById("pfSupplier").value);
    const invoiceNumber = document.getElementById("pfPoNumber").value.trim();
    const purchaseDateVal = document.getElementById("pfPurchaseDate").value;
    const paymentStatus = document.getElementById("pfPayStatus").value;
    const purchaseStatus = document.getElementById("pfPurchaseStatus").value;
    const notes = document.getElementById("pfNotes").value.trim();

    if (!state.pendingHeader) {
      if (!supplierId || !invoiceNumber || !purchaseDateVal) {
        showFormError("Supplier, Invoice / PO Number, and Purchase Date are required.");
        return;
      }
    }

    if (state.formItems.length === 0) {
      showFormError("Add at least one product item to the purchase order.");
      return;
    }

    for (let idx = 0; idx < state.formItems.length; idx += 1) {
      const item = state.formItems[idx];
      if (!item.productId || Number(item.quantity) <= 0 || Number(item.unitCost) < 0) {
        showFormError("Each purchase item must select a product with quantity > 0 and non-negative unit cost.");
        return;
      }
    }

    const totals = calculateFormTotals();
    if (totals.rawTax < 0 || totals.rawDisc < 0 || totals.grandTotal < 0) {
      showFormError("Tax, discount, and grand total cannot be negative.");
      return;
    }

    const saveBtn = document.getElementById("purFormSaveBtn");
    state.submitting = true;
    if (saveBtn) saveBtn.disabled = true;

    try {
      // Stage A: Create Purchase Header ONLY if not already created on a prior attempt
      if (!state.pendingHeader) {
        const headerPayload = {
          invoice_number: invoiceNumber,
          supplier_id: supplierId,
          purchase_date: `${purchaseDateVal}T00:00:00`,
          subtotal: totals.subtotal.toFixed(2),
          tax_amount: totals.taxAmount.toFixed(2),
          discount_amount: totals.discountAmount.toFixed(2),
          total_amount: totals.grandTotal.toFixed(2),
          payment_status: paymentStatus,
          purchase_status: purchaseStatus,
          notes: notes || null,
        };

        const headerResp = await api.post("/products/purchases/create/", headerPayload, { silentErrors: true });
        state.pendingHeader = {
          purchaseId: Number(headerResp.purchase_id),
          invoiceNumber: headerResp.invoice_number || invoiceNumber,
          taxRate: totals.taxRate,
          savedIndices: new Set(),
        };
        setHeaderLocked(true);
        updatePartialBanner();
      }

      // Stage B: Sequentially create each unsaved PurchaseItem
      const purchaseId = state.pendingHeader.purchaseId;
      for (let idx = 0; idx < state.formItems.length; idx += 1) {
        if (state.pendingHeader.savedIndices.has(idx)) continue;

        const item = state.formItems[idx];
        const itemPayload = {
          purchase_id: purchaseId,
          product_id: Number(item.productId),
          quantity: Number(item.quantity),
          unit_cost: Number(item.unitCost).toFixed(2),
          tax_rate: state.pendingHeader.taxRate.toFixed(2),
          discount_amount: "0.00",
        };

        try {
          await api.post("/products/purchases/items/create/", itemPayload, { silentErrors: true });
          state.pendingHeader.savedIndices.add(idx);
        } catch (itemErr) {
          renderFormItems();
          updatePartialBanner();
          const detailMsg = itemErr && itemErr.message ? itemErr.message : "Item save failed.";
          const partialMsg = `Purchase header #${purchaseId} (${state.pendingHeader.invoiceNumber}) was created, but item #${idx + 1} failed: ${detailMsg}`;
          showFormError(partialMsg);
          showToast(partialMsg, "danger");
          await loadPurchasesData();
          return;
        }
      }

      // All stages succeeded
      const completedPo = state.pendingHeader.invoiceNumber;
      state.pendingHeader = null;
      updatePartialBanner();
      setHeaderLocked(false);

      const modalEl = document.getElementById("purFormModal");
      if (modalEl && window.bootstrap) {
        window.bootstrap.Modal.getOrCreateInstance(modalEl).hide();
      }

      showToast(`Created purchase order ${completedPo}.`, "success");
      await loadPurchasesData();
    } catch (headerErr) {
      const msg = headerErr && headerErr.message ? headerErr.message : "Failed to create purchase header.";
      showFormError(msg);
      showToast(msg, "danger");
    } finally {
      state.submitting = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function loadPurchasesData() {
    state.loading = true;
    state.loadError = null;
    renderTable();

    try {
      const canSup = can("products.view_supplier");
      const canProd = can("products.view_product");

      const reqs = [api.get("/products/purchases/", { silentErrors: true })];
      if (canSup) reqs.push(api.get("/products/suppliers/", { silentErrors: true }));
      if (canProd) reqs.push(api.get("/products/", { silentErrors: true }));

      const responses = await Promise.all(reqs);
      let rIdx = 0;
      const purResp = responses[rIdx++];
      const supResp = canSup ? responses[rIdx++] : null;
      const prodResp = canProd ? responses[rIdx++] : null;

      state.purchases = Array.isArray(purResp?.purchases) ? purResp.purchases.map(mapPurchase) : [];
      state.suppliers = supResp && Array.isArray(supResp.suppliers) ? supResp.suppliers.map(mapSupplier) : [];
      state.products = prodResp && Array.isArray(prodResp.products) ? prodResp.products.map(mapProduct) : [];

      state.loading = false;
      state.loadError = null;
    } catch (err) {
      state.loading = false;
      state.loadError = err && err.message ? err.message : "Failed to load purchases from Django API.";
      showToast(state.loadError, "danger");
    }

    applyPermissionControls();
    populateDropdowns();
    renderKpis();
    renderTable();
  }

  function bindEvents() {
    document.getElementById("openCreatePurchaseBtn")?.addEventListener("click", openPurchaseModal);
    document.getElementById("purForm")?.addEventListener("submit", handlePurchaseFormSubmit);
    document.getElementById("purDrawerSaveStatusBtn")?.addEventListener("click", handleDrawerStatusUpdate);

    document.getElementById("purInspectPartialBtn")?.addEventListener("click", () => {
      if (!state.pendingHeader) return;
      const pid = state.pendingHeader.purchaseId;
      const modalEl = document.getElementById("purFormModal");
      if (modalEl && window.bootstrap) {
        const inst = window.bootstrap.Modal.getInstance(modalEl);
        if (inst) inst.hide();
      }
      openPurchaseDetails(pid);
    });

    document.getElementById("purSearchInput")?.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      state.page = 1;
      renderTable();
    });
    document.getElementById("purSupplierFilter")?.addEventListener("change", (e) => {
      state.supplierFilter = e.target.value;
      state.page = 1;
      renderTable();
    });
    document.getElementById("purDateFilter")?.addEventListener("change", (e) => {
      state.dateFilter = e.target.value;
      state.page = 1;
      renderTable();
    });
    document.getElementById("purPayStatusFilter")?.addEventListener("change", (e) => {
      state.payStatusFilter = e.target.value;
      state.page = 1;
      renderTable();
    });
    document.getElementById("purStatusFilter")?.addEventListener("change", (e) => {
      state.statusFilter = e.target.value;
      state.page = 1;
      renderTable();
    });
    document.getElementById("purSortSelect")?.addEventListener("change", (e) => {
      state.sortBy = e.target.value;
      state.page = 1;
      renderTable();
    });
    document.getElementById("purPageSizeSelect")?.addEventListener("change", (e) => {
      state.pageSize = Number(e.target.value) || 6;
      state.page = 1;
      renderTable();
    });

    document.getElementById("purResetFiltersBtn")?.addEventListener("click", () => {
      state.searchQuery = "";
      state.supplierFilter = "";
      state.dateFilter = "";
      state.payStatusFilter = "";
      state.statusFilter = "";
      state.sortBy = "date_desc";
      state.page = 1;
      document.getElementById("purSearchInput").value = "";
      document.getElementById("purSupplierFilter").value = "";
      document.getElementById("purDateFilter").value = "";
      document.getElementById("purPayStatusFilter").value = "";
      document.getElementById("purStatusFilter").value = "";
      document.getElementById("purSortSelect").value = "date_desc";
      renderTable();
    });

    document.getElementById("purPrevPageBtn")?.addEventListener("click", () => {
      if (state.page > 1) {
        state.page -= 1;
        renderTable();
      }
    });
    document.getElementById("purNextPageBtn")?.addEventListener("click", () => {
      state.page += 1;
      renderTable();
    });

    document.getElementById("purTableBody")?.addEventListener("click", (e) => {
      const viewBtn = e.target.closest("[data-view-purchase]");
      if (viewBtn) {
        openPurchaseDetails(viewBtn.getAttribute("data-view-purchase"));
      }
    });

    const addItemBtn = document.getElementById("pfAddItemBtn");
    const itemsBody = document.getElementById("pfItemsBody");
    const taxInput = document.getElementById("pfTaxRate");
    const discInput = document.getElementById("pfDiscount");

    if (addItemBtn) {
      addItemBtn.addEventListener("click", () => {
        const prod = state.products[0];
        state.formItems.push({
          productId: prod ? prod.productId : "",
          quantity: 10,
          unitCost: prod ? prod.costPrice : 0,
        });
        renderFormItems();
      });
    }

    if (itemsBody) {
      itemsBody.addEventListener("change", (e) => {
        const prodSel = e.target.closest("[data-item-prod-idx]");
        if (prodSel) {
          const idx = Number(prodSel.getAttribute("data-item-prod-idx"));
          const prodId = Number(prodSel.value);
          const prod = getProduct(prodId);
          state.formItems[idx].productId = prodId;
          if (prod) state.formItems[idx].unitCost = prod.costPrice;
          renderFormItems();
        }
      });

      itemsBody.addEventListener("input", (e) => {
        const qtyInput = e.target.closest("[data-item-qty-idx]");
        if (qtyInput) {
          const idx = Number(qtyInput.getAttribute("data-item-qty-idx"));
          state.formItems[idx].quantity = Number(qtyInput.value || 0);
          const lineEl = itemsBody.querySelector(`[data-item-total-idx="${idx}"]`);
          if (lineEl) {
            lineEl.textContent = formatCurrency(state.formItems[idx].quantity * state.formItems[idx].unitCost);
          }
          renderFormTotals();
          return;
        }

        const costInput = e.target.closest("[data-item-cost-idx]");
        if (costInput) {
          const idx = Number(costInput.getAttribute("data-item-cost-idx"));
          state.formItems[idx].unitCost = Number(costInput.value || 0);
          const lineEl = itemsBody.querySelector(`[data-item-total-idx="${idx}"]`);
          if (lineEl) {
            lineEl.textContent = formatCurrency(state.formItems[idx].quantity * state.formItems[idx].unitCost);
          }
          renderFormTotals();
        }
      });

      itemsBody.addEventListener("click", (e) => {
        const remBtn = e.target.closest("[data-remove-item-idx]");
        if (remBtn && state.formItems.length > 1) {
          const idx = Number(remBtn.getAttribute("data-remove-item-idx"));
          if (state.pendingHeader && state.pendingHeader.savedIndices.has(idx)) return;
          state.formItems.splice(idx, 1);
          renderFormItems();
        }
      });
    }

    if (taxInput) taxInput.addEventListener("input", renderFormTotals);
    if (discInput) discInput.addEventListener("input", renderFormTotals);
  }

  let initialized = false;
  function bootstrapWithUser(user) {
    if (initialized) return;
    initialized = true;
    state.user = user;
    applyPermissionControls();
    bindEvents();
    if (can("products.view_purchase")) {
      loadPurchasesData();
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
