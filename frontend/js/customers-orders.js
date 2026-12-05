/**
 * Fresh Mart Customers & Orders Management Controller (Django API Integration)
 * - Customers: /products/customers/*
 * - Orders: /products/orders/*
 */
(function (window, document) {
  "use strict";

  const {
    escapeHtml,
    formatDateTime,
    animateCounter,
    formatCurrency,
    renderIcons,
    showToast,
    confirmAction,
  } = window.FreshMartUtils;

  const api = window.FreshMartApi;

  const state = {
    activeTab: "customers",
    customers: [],
    customersLoading: false,
    customersError: null,
    submittingCustomer: false,

    orders: [],
    ordersLoading: false,
    ordersError: null,
    updatingOrderStatus: false,
    inspectedOrderDetail: null,

    custViewMode: "table",
    custSearch: "",
    custSortBy: "id_asc",
    custPage: 1,
    custPageSize: 6,
    ordSearch: "",
    ordDateFilter: "",
    ordMethodFilter: "",
    ordPayStatusFilter: "",
    ordStatusFilter: "",
    ordSortBy: "date_desc",
    ordPage: 1,
    ordPageSize: 6,
    editingCustomerId: null,
    inspectingCustomerId: null,
    inspectingOrderId: null,
    user: null,
  };

  function can(perm) {
    return api && api.auth ? api.auth.hasPermission(state.user, perm) : false;
  }

  function mapCustomer(raw) {
    const c = api.keysToCamel(raw);
    return {
      customerId: Number(c.customerId),
      customerCode: c.customerCode || "",
      customerName: c.customerName || "",
      phone: c.phone || "",
      email: c.email || "",
      address: c.address || "",
      city: c.city || "",
      state: c.state || "",
      pincode: c.pincode || "",
    };
  }

  function mapOrderItem(raw) {
    const i = api.keysToCamel(raw);
    return {
      orderItemId: Number(i.orderItemId),
      productId: Number(i.productId),
      productName: i.productName || `Product #${i.productId}`,
      quantity: Number(i.quantity || 0),
      unitPrice: Number(i.unitPrice || 0),
      taxRate: Number(i.taxRate || 0),
      discountAmount: Number(i.discountAmount || 0),
      subtotal: Number(i.subtotal || Number(i.quantity || 0) * Number(i.unitPrice || 0)),
    };
  }

  function mapOrder(raw) {
    const o = api.keysToCamel(raw);
    return {
      orderId: Number(o.orderId),
      orderNumber: o.orderNumber || `ORD-${o.orderId}`,
      customerId: o.customerId !== null && o.customerId !== undefined ? Number(o.customerId) : null,
      customerName: o.customerName || "",
      orderDate: o.orderDate || "",
      subtotal: Number(o.subtotal || 0),
      taxAmount: Number(o.taxAmount || 0),
      discountAmount: Number(o.discountAmount || 0),
      totalAmount: Number(o.totalAmount || 0),
      paymentMethod: o.paymentMethod || "—",
      paymentStatus: o.paymentStatus || "Pending",
      orderStatus: o.orderStatus || "Pending",
      items: Array.isArray(o.items) ? o.items.map(mapOrderItem) : [],
    };
  }

  function getCustomer(customerId) {
    if (customerId === null || customerId === undefined) return null;
    return state.customers.find((c) => Number(c.customerId) === Number(customerId)) || null;
  }

  function getOrder(orderId) {
    return state.orders.find((o) => Number(o.orderId) === Number(orderId)) || null;
  }

  function renderPaymentStatusBadge(status) {
    if (status === "Paid") return '<span class="badge fm-badge-lime">Paid</span>';
    if (status === "Partial") return '<span class="badge fm-badge-warning">Partial</span>';
    if (status === "Refunded") return '<span class="badge fm-badge-neutral">Refunded</span>';
    return '<span class="badge fm-badge-harvest">Pending</span>';
  }

  function renderOrderStatusBadge(status) {
    if (status === "Completed") return '<span class="badge fm-badge-lime">Completed</span>';
    if (status === "Cancelled") return '<span class="badge fm-badge-danger">Cancelled</span>';
    return '<span class="badge fm-badge-harvest">Pending</span>';
  }

  function formatLocationLabel(c) {
    const parts = [c.state, c.pincode].filter(Boolean);
    return parts.length > 0 ? parts.join(" • ") : "—";
  }

  function applyPermissionControls() {
    const addBtn = document.getElementById("openCreateCustomerBtn");
    const drawerEdit = document.getElementById("custDrawerEditBtn");
    const drawerDel = document.getElementById("custDrawerDeleteBtn");
    const ordStatusPanel = document.getElementById("ordDrawerStatusPanel");
    const tabBtnCust = document.getElementById("tabBtnCustomers");
    const tabBtnOrd = document.getElementById("tabBtnOrders");

    if (addBtn) addBtn.classList.toggle("d-none", !can("products.add_customer"));
    if (drawerEdit) drawerEdit.classList.toggle("d-none", !can("products.change_customer"));
    if (drawerDel) drawerDel.classList.toggle("d-none", !can("products.delete_customer"));
    if (ordStatusPanel) ordStatusPanel.classList.toggle("d-none", !can("products.change_order"));

    const canViewCust = can("products.view_customer");
    const canViewOrd = can("products.view_order");
    if (tabBtnCust) tabBtnCust.classList.toggle("d-none", !canViewCust);
    if (tabBtnOrd) tabBtnOrd.classList.toggle("d-none", !canViewOrd);
    if (!canViewCust && canViewOrd && state.activeTab === "customers") {
      setActiveTab("orders");
    }
  }

  function renderKpis() {
    const totalCustomers = state.customers.length;

    animateCounter(document.getElementById("coKpiTotalCustomers"), totalCustomers);

    const activeEl = document.getElementById("coKpiActiveCustomers");
    const inactiveMeta = document.getElementById("coKpiInactiveMeta");
    const newEl = document.getElementById("coKpiNewCustomers");
    const newMeta = document.getElementById("coKpiNewMeta");

    if (activeEl) activeEl.textContent = "—";
    if (inactiveMeta) inactiveMeta.textContent = "Status field unavailable";
    if (newEl) newEl.textContent = "—";
    if (newMeta) newMeta.textContent = "Join date unavailable";

    const totalOrders = state.orders.length;
    const completedOrders = state.orders.filter((o) => o.orderStatus === "Completed").length;
    const pendingOrders = state.orders.filter((o) => o.orderStatus === "Pending").length;
    const totalSales = state.orders
      .filter((o) => o.orderStatus !== "Cancelled")
      .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);

    animateCounter(document.getElementById("coKpiTotalOrders"), totalOrders);
    animateCounter(document.getElementById("coKpiTotalSales"), totalSales, formatCurrency);

    const ordersMeta = document.getElementById("coKpiOrdersMeta");
    if (ordersMeta) {
      ordersMeta.textContent = `${completedOrders} completed, ${pendingOrders} pending`;
    }
  }

  function setActiveTab(tab) {
    state.activeTab = tab === "orders" ? "orders" : "customers";
    const isCustomers = state.activeTab === "customers";

    const btnCust = document.getElementById("tabBtnCustomers");
    const btnOrd = document.getElementById("tabBtnOrders");
    const panelCust = document.getElementById("tabCustomersPanel");
    const panelOrd = document.getElementById("tabOrdersPanel");

    if (btnCust) {
      btnCust.classList.toggle("active", isCustomers);
      btnCust.setAttribute("aria-selected", String(isCustomers));
    }
    if (btnOrd) {
      btnOrd.classList.toggle("active", !isCustomers);
      btnOrd.setAttribute("aria-selected", String(!isCustomers));
    }
    if (panelCust) panelCust.classList.toggle("d-none", !isCustomers);
    if (panelOrd) panelOrd.classList.toggle("d-none", isCustomers);
  }

  /* ======================================================================
   * 1. LIVE CUSTOMER DIRECTORY (Django API)
   * ====================================================================== */
  function getFilteredAndSortedCustomers() {
    const q = state.custSearch.trim().toLowerCase();

    const list = state.customers.filter((c) => {
      if (!q) return true;
      const hay = [
        c.customerCode,
        c.customerName,
        c.phone,
        c.email,
        c.address,
        c.city,
        c.state,
        c.pincode,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });

    list.sort((a, b) => {
      switch (state.custSortBy) {
        case "name_asc":
          return (a.customerName || "").localeCompare(b.customerName || "");
        case "name_desc":
          return (b.customerName || "").localeCompare(a.customerName || "");
        case "city_asc":
          return (a.city || "").localeCompare(b.city || "") || (a.customerName || "").localeCompare(b.customerName || "");
        case "id_asc":
        default:
          return (a.customerCode || "").localeCompare(b.customerCode || "") || a.customerId - b.customerId;
      }
    });

    return list;
  }

  function renderCustomerActionButtons(c) {
    const editBtn = can("products.change_customer")
      ? `<button type="button" class="btn btn-fm-outline" data-edit-customer="${c.customerId}" title="Edit customer">
           <i data-lucide="pencil" class="fm-icon" aria-hidden="true"></i>
         </button>`
      : "";

    const delBtn = can("products.delete_customer")
      ? `<button type="button" class="btn btn-outline-danger" data-delete-customer="${c.customerId}" title="Delete customer">
           <i data-lucide="trash-2" class="fm-icon" aria-hidden="true"></i>
         </button>`
      : "";

    return `
      <div class="btn-group btn-group-sm" role="group" aria-label="Customer actions">
        <button type="button" class="btn btn-fm-outline" data-view-customer="${c.customerId}" title="View customer details">
          <i data-lucide="eye" class="fm-icon" aria-hidden="true"></i>
        </button>
        ${editBtn}
        ${delBtn}
      </div>
    `;
  }

  function renderCustomers() {
    const tbody = document.getElementById("custTableBody");
    const grid = document.getElementById("custCardsGrid");
    const meta = document.getElementById("custDirectoryMeta");
    const summary = document.getElementById("custPageSummary");
    const prevBtn = document.getElementById("custPrevPageBtn");
    const nextBtn = document.getElementById("custNextPageBtn");
    const pageBar = document.getElementById("custPaginationBar");
    const tableWrap = document.getElementById("custTableWrap");
    const cardsWrap = document.getElementById("custCardsWrap");

    if (state.customersLoading) {
      if (meta) meta.textContent = "Loading customers from server...";
      if (pageBar) pageBar.classList.add("d-none");
      if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Loading customers...</td></tr>';
      if (grid) grid.innerHTML = '<div class="col-12"><div class="text-center text-muted py-4">Loading customers...</div></div>';
      return;
    }

    if (state.customersError) {
      if (meta) meta.textContent = "Failed to load customers.";
      if (pageBar) pageBar.classList.add("d-none");
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center py-4"><div class="text-danger mb-2">${escapeHtml(state.customersError)}</div><button type="button" class="btn btn-fm-primary btn-sm" id="retryCustomersBtn">Retry</button></td></tr>`;
      }
      if (grid) {
        grid.innerHTML = `<div class="col-12"><div class="text-center py-4 text-danger">${escapeHtml(state.customersError)}</div></div>`;
      }
      document.getElementById("retryCustomersBtn")?.addEventListener("click", loadCustomersData);
      return;
    }

    const list = getFilteredAndSortedCustomers();
    const totalPages = Math.max(1, Math.ceil(list.length / state.custPageSize));
    if (state.custPage > totalPages) state.custPage = totalPages;

    const start = (state.custPage - 1) * state.custPageSize;
    const rows = list.slice(start, start + state.custPageSize);

    if (meta) meta.textContent = `Showing ${rows.length} of ${list.length} customer(s)`;
    if (summary) summary.textContent = `Page ${state.custPage} of ${totalPages}`;
    if (prevBtn) prevBtn.disabled = state.custPage <= 1;
    if (nextBtn) nextBtn.disabled = state.custPage >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", list.length === 0);

    const isCards = state.custViewMode === "cards";
    if (tableWrap) tableWrap.classList.toggle("d-none", isCards);
    if (cardsWrap) cardsWrap.classList.toggle("d-none", !isCards);

    const emptyText = state.customers.length === 0
      ? "No customers exist in the database yet."
      : "No customers match your search.";

    if (tbody) {
      tbody.innerHTML =
        rows.length === 0
          ? `<tr><td colspan="7" class="text-center text-muted py-4">${escapeHtml(emptyText)}</td></tr>`
          : rows
              .map(
                (c) => `
                <tr>
                  <td>
                    <div class="fw-semibold text-white fm-tabular-nums">${escapeHtml(c.customerCode)}</div>
                    <div class="small text-muted">ID #${c.customerId}</div>
                  </td>
                  <td>
                    <div class="fw-semibold text-white">${escapeHtml(c.customerName)}</div>
                  </td>
                  <td>
                    <div class="small fw-medium fm-tabular-nums">${escapeHtml(c.phone)}</div>
                    <div class="small text-muted text-break">${escapeHtml(c.email || "—")}</div>
                  </td>
                  <td class="small" style="max-width: 220px;">${escapeHtml(c.address || "—")}</td>
                  <td class="small">${escapeHtml(c.city || "—")}</td>
                  <td class="small fm-tabular-nums">${escapeHtml(formatLocationLabel(c))}</td>
                  <td class="text-end">${renderCustomerActionButtons(c)}</td>
                </tr>
              `
              )
              .join("");
    }

    if (grid) {
      grid.innerHTML =
        rows.length === 0
          ? `<div class="col-12"><div class="text-center text-muted py-4">${escapeHtml(emptyText)}</div></div>`
          : rows
              .map(
                (c) => `
                <div class="col">
                  <div class="fm-cat-card">
                    <div>
                      <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <span class="badge fm-badge-neutral fm-tabular-nums">${escapeHtml(c.customerCode)}</span>
                        <span class="small text-muted fm-tabular-nums">ID #${c.customerId}</span>
                      </div>
                      <h3 class="h6 fw-bold text-white mb-1">${escapeHtml(c.customerName)}</h3>
                      <div class="small text-muted mb-2 fm-tabular-nums">${escapeHtml(c.phone)} &bull; ${escapeHtml(c.city || "—")}</div>
                      <div class="small text-break mb-1"><span class="text-white fw-semibold">Email:</span> <span class="text-muted">${escapeHtml(c.email || "—")}</span></div>
                      <div class="small mb-1"><span class="text-white fw-semibold">Address:</span> <span class="text-muted">${escapeHtml(c.address || "—")}</span></div>
                      <div class="small fm-tabular-nums"><span class="text-white fw-semibold">State/PIN:</span> <span class="text-muted">${escapeHtml(formatLocationLabel(c))}</span></div>
                    </div>

                    <div class="pt-2 border-top d-flex justify-content-end">
                      ${renderCustomerActionButtons(c)}
                    </div>
                  </div>
                </div>
              `
              )
              .join("");
    }

    renderIcons();
  }

  function setCustomerViewMode(mode) {
    state.custViewMode = mode === "cards" ? "cards" : "table";
    document.getElementById("custViewTableBtn")?.classList.toggle("active", state.custViewMode === "table");
    document.getElementById("custViewCardsBtn")?.classList.toggle("active", state.custViewMode === "cards");
    renderCustomers();
  }

  function populateCustomerDrawer(customerId) {
    const c = getCustomer(customerId);
    if (!c) return false;
    state.inspectingCustomerId = c.customerId;

    document.getElementById("custDrawerCode").textContent = c.customerCode;
    document.getElementById("custDrawerStatus").innerHTML = '<span class="badge fm-badge-neutral">Customer Record</span>';
    document.getElementById("custDrawerName").textContent = c.customerName;
    document.getElementById("custDrawerJoined").textContent = `Customer ID #${c.customerId}`;

    const custOrders = state.orders.filter((o) => Number(o.customerId) === c.customerId);
    const validOrders = custOrders.filter((o) => o.orderStatus !== "Cancelled");
    const totalSpend = validOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
    const avgVal = validOrders.length > 0 ? totalSpend / validOrders.length : 0;

    if (can("products.view_order")) {
      document.getElementById("custDrawerOrdersCount").textContent = String(custOrders.length);
      document.getElementById("custDrawerTotalSpend").textContent = formatCurrency(totalSpend);
      document.getElementById("custDrawerAvgValue").textContent = formatCurrency(avgVal);
    } else {
      document.getElementById("custDrawerOrdersCount").textContent = "—";
      document.getElementById("custDrawerTotalSpend").textContent = "—";
      document.getElementById("custDrawerAvgValue").textContent = "—";
    }

    document.getElementById("custDrawerPhone").textContent = c.phone || "—";
    document.getElementById("custDrawerEmail").textContent = c.email || "—";
    document.getElementById("custDrawerAddress").textContent = c.address || "—";
    document.getElementById("custDrawerCity").textContent = [c.city, c.state].filter(Boolean).join(", ") || "—";
    document.getElementById("custDrawerPincode").textContent = c.pincode || "—";

    const historyBody = document.getElementById("custDrawerOrdersBody");
    if (!can("products.view_order")) {
      historyBody.innerHTML =
        '<tr><td colspan="5" class="text-center text-muted py-3">Order history requires view_order permission.</td></tr>';
    } else if (custOrders.length === 0) {
      historyBody.innerHTML =
        '<tr><td colspan="5" class="text-center text-muted py-3">No orders placed by this customer yet.</td></tr>';
    } else {
      historyBody.innerHTML = custOrders
        .slice(0, 10)
        .map(
          (o) => `
            <tr>
              <td class="fw-semibold small text-white fm-tabular-nums">${escapeHtml(o.orderNumber)}</td>
              <td class="small fm-tabular-nums">${escapeHtml(formatDateTime(o.orderDate))}</td>
              <td class="text-end small fw-bold text-success fm-tabular-nums">${escapeHtml(formatCurrency(o.totalAmount))}</td>
              <td>${renderOrderStatusBadge(o.orderStatus)}</td>
              <td class="text-end">
                <button type="button" class="btn btn-fm-outline btn-sm py-0 px-2" data-view-order="${o.orderId}" title="Inspect order">View</button>
              </td>
            </tr>
          `
        )
        .join("");
    }

    applyPermissionControls();
    renderIcons();
    return true;
  }

  function openCustomerDetails(customerId) {
    if (!populateCustomerDrawer(customerId)) return;
    const drawerEl = document.getElementById("custDetailDrawer");
    if (drawerEl && window.bootstrap) {
      window.bootstrap.Offcanvas.getOrCreateInstance(drawerEl).show();
    }
  }

  function showCustomerFormError(msg) {
    const errEl = document.getElementById("custFormError");
    if (!errEl) return;
    if (!msg) {
      errEl.classList.add("d-none");
      errEl.textContent = "";
    } else {
      errEl.textContent = msg;
      errEl.classList.remove("d-none");
    }
  }

  function openCustomerModal(customerId = null) {
    const isEdit = customerId !== null;
    if (isEdit && !can("products.change_customer")) {
      showToast("You do not have permission to edit customers.", "danger");
      return;
    }
    if (!isEdit && !can("products.add_customer")) {
      showToast("You do not have permission to add customers.", "danger");
      return;
    }

    const modalEl = document.getElementById("custFormModal");
    if (!modalEl) return;
    showCustomerFormError("");

    const existing = isEdit ? getCustomer(customerId) : null;
    if (isEdit && !existing) return;

    state.editingCustomerId = isEdit ? existing.customerId : null;
    document.getElementById("custFormModalLabel").textContent = isEdit
      ? `Edit Customer — ${existing.customerCode}`
      : "Add New Customer";
    document.getElementById("custFormSaveBtn").textContent = isEdit ? "Update Customer" : "Save Customer";

    document.getElementById("cfCode").value = existing ? existing.customerCode : "";
    document.getElementById("cfName").value = existing ? existing.customerName : "";
    document.getElementById("cfPhone").value = existing ? existing.phone : "";
    document.getElementById("cfEmail").value = existing ? existing.email || "" : "";
    document.getElementById("cfAddress").value = existing ? existing.address || "" : "";
    document.getElementById("cfCity").value = existing ? existing.city || "" : "";
    document.getElementById("cfState").value = existing ? existing.state || "" : "";
    document.getElementById("cfPincode").value = existing ? existing.pincode || "" : "";

    if (window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
  }

  async function handleCustomerFormSubmit(event) {
    event.preventDefault();
    if (state.submittingCustomer) return;
    showCustomerFormError("");

    const customerCode = document.getElementById("cfCode").value.trim().toUpperCase();
    const customerName = document.getElementById("cfName").value.trim();
    const phone = document.getElementById("cfPhone").value.trim();
    const email = document.getElementById("cfEmail").value.trim();
    const address = document.getElementById("cfAddress").value.trim();
    const city = document.getElementById("cfCity").value.trim();
    const stateName = document.getElementById("cfState").value.trim();
    const pincode = document.getElementById("cfPincode").value.trim();

    if (!customerCode || !customerName || !phone) {
      showCustomerFormError("Customer Code, Full Name, and Phone Number are required.");
      return;
    }

    const digitsOnly = phone.replace(/\D/g, "");
    if (digitsOnly.length < 7 || digitsOnly.length > 15) {
      showCustomerFormError("Please enter a valid phone number (7 to 15 digits).");
      return;
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showCustomerFormError("Please enter a valid email address.");
      return;
    }

    const payload = {
      customer_code: customerCode,
      customer_name: customerName,
      phone,
      email: email || null,
      address: address || null,
      city: city || null,
      state: stateName || null,
      pincode: pincode || null,
    };

    const saveBtn = document.getElementById("custFormSaveBtn");
    state.submittingCustomer = true;
    if (saveBtn) saveBtn.disabled = true;

    try {
      const isEdit = state.editingCustomerId !== null;
      if (isEdit) {
        await api.put(`/products/customers/update/${state.editingCustomerId}/`, payload, { silentErrors: true });
        showToast(`${customerName} updated.`, "success");
      } else {
        await api.post("/products/customers/create/", payload, { silentErrors: true });
        showToast(`${customerName} (${customerCode}) added.`, "success");
      }

      const modalEl = document.getElementById("custFormModal");
      if (modalEl && window.bootstrap) {
        const instance = window.bootstrap.Modal.getInstance(modalEl);
        if (instance) instance.hide();
      }

      await loadCustomersData();
      if (isEdit && state.inspectingCustomerId === state.editingCustomerId) {
        populateCustomerDrawer(state.inspectingCustomerId);
      }
    } catch (err) {
      const msg = err && err.message ? err.message : "Failed to save customer.";
      showCustomerFormError(msg);
      showToast(msg, "danger");
    } finally {
      state.submittingCustomer = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function deleteCustomer(customerId) {
    if (!can("products.delete_customer")) {
      showToast("You do not have permission to delete customers.", "danger");
      return;
    }
    const c = getCustomer(customerId);
    if (!c) return;

    const confirmed = await confirmAction({
      title: "Delete Customer",
      message: `Remove "${c.customerName}" (${c.customerCode}) from the database?`,
      confirmText: "Delete",
      confirmVariant: "danger",
    });
    if (!confirmed) return;

    try {
      await api.del(`/products/customers/delete/${c.customerId}/`);

      if (state.inspectingCustomerId === c.customerId) {
        state.inspectingCustomerId = null;
        const drawerEl = document.getElementById("custDetailDrawer");
        if (drawerEl && window.bootstrap) {
          const drawer = window.bootstrap.Offcanvas.getInstance(drawerEl);
          if (drawer) drawer.hide();
        }
      }

      showToast(`${c.customerName} removed.`, "success");
      await loadCustomersData();
    } catch (err) {
      // Backend error surfaced cleanly by api.del; customer stays in UI
    }
  }

  async function loadCustomersData() {
    if (!can("products.view_customer")) {
      state.customersLoading = false;
      state.customersError = "Permission required to view customers.";
      applyPermissionControls();
      renderKpis();
      renderCustomers();
      return;
    }

    state.customersLoading = true;
    state.customersError = null;
    renderCustomers();

    try {
      const resp = await api.get("/products/customers/", { silentErrors: true });
      state.customers = Array.isArray(resp?.customers) ? resp.customers.map(mapCustomer) : [];
      state.customersLoading = false;
      state.customersError = null;
    } catch (err) {
      state.customersLoading = false;
      state.customersError = err && err.message ? err.message : "Failed to load customers from Django API.";
      showToast(state.customersError, "danger");
    }

    applyPermissionControls();
    renderKpis();
    renderCustomers();
  }

  /* ======================================================================
   * 2. LIVE ORDER MANAGEMENT (/products/orders/*)
   * ====================================================================== */
  async function loadOrdersData() {
    if (!can("products.view_order")) {
      state.ordersLoading = false;
      state.ordersError = "Permission required to view orders.";
      applyPermissionControls();
      renderKpis();
      renderOrders();
      return;
    }

    state.ordersLoading = true;
    state.ordersError = null;
    renderOrders();

    try {
      const resp = await api.get("/products/orders/", { silentErrors: true });
      state.orders = Array.isArray(resp?.orders) ? resp.orders.map(mapOrder) : [];
      state.ordersLoading = false;
      state.ordersError = null;
    } catch (err) {
      state.ordersLoading = false;
      state.ordersError = err && err.message ? err.message : "Failed to load orders from Django API.";
      showToast(state.ordersError, "danger");
    }

    applyPermissionControls();
    renderKpis();
    renderOrders();
    if (state.inspectingCustomerId !== null) {
      populateCustomerDrawer(state.inspectingCustomerId);
    }
  }

  function getFilteredAndSortedOrders() {
    const q = state.ordSearch.trim().toLowerCase();

    const list = state.orders.filter((o) => {
      if (state.ordDateFilter && String(o.orderDate || "").slice(0, 10) !== state.ordDateFilter) {
        return false;
      }
      if (state.ordMethodFilter && o.paymentMethod !== state.ordMethodFilter) {
        return false;
      }
      if (state.ordPayStatusFilter && o.paymentStatus !== state.ordPayStatusFilter) {
        return false;
      }
      if (state.ordStatusFilter && o.orderStatus !== state.ordStatusFilter) {
        return false;
      }
      if (q) {
        const cust = getCustomer(o.customerId);
        const custCode = cust ? cust.customerCode : "";
        const custName = o.customerName || (cust ? cust.customerName : "Walk-in Customer");
        const hay = `${o.orderNumber} ${o.orderId} ${custName} ${custCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (state.ordSortBy) {
        case "date_asc":
          return (a.orderDate || "").localeCompare(b.orderDate || "") || a.orderId - b.orderId;
        case "total_desc":
          return b.totalAmount - a.totalAmount;
        case "total_asc":
          return a.totalAmount - b.totalAmount;
        case "date_desc":
        default:
          return (b.orderDate || "").localeCompare(a.orderDate || "") || b.orderId - a.orderId;
      }
    });

    return list;
  }

  function renderOrders() {
    const tbody = document.getElementById("ordTableBody");
    const meta = document.getElementById("ordTableMeta");
    const summary = document.getElementById("ordPageSummary");
    const prevBtn = document.getElementById("ordPrevPageBtn");
    const nextBtn = document.getElementById("ordNextPageBtn");
    const pageBar = document.getElementById("ordPaginationBar");
    if (!tbody) return;

    if (state.ordersLoading) {
      if (meta) meta.textContent = "Loading orders from server...";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = '<tr><td colspan="12" class="text-center text-muted py-4">Loading orders...</td></tr>';
      return;
    }

    if (state.ordersError) {
      if (meta) meta.textContent = "Failed to load orders.";
      if (pageBar) pageBar.classList.add("d-none");
      tbody.innerHTML = `<tr><td colspan="12" class="text-center py-4"><div class="text-danger mb-2">${escapeHtml(state.ordersError)}</div><button type="button" class="btn btn-fm-primary btn-sm" id="retryOrdersBtn">Retry</button></td></tr>`;
      document.getElementById("retryOrdersBtn")?.addEventListener("click", loadOrdersData);
      return;
    }

    const list = getFilteredAndSortedOrders();
    const totalPages = Math.max(1, Math.ceil(list.length / state.ordPageSize));
    if (state.ordPage > totalPages) state.ordPage = totalPages;

    const start = (state.ordPage - 1) * state.ordPageSize;
    const rows = list.slice(start, start + state.ordPageSize);

    if (meta) meta.textContent = `Showing ${rows.length} of ${list.length} order(s)`;
    if (summary) summary.textContent = `Page ${state.ordPage} of ${totalPages}`;
    if (prevBtn) prevBtn.disabled = state.ordPage <= 1;
    if (nextBtn) nextBtn.disabled = state.ordPage >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", list.length === 0);

    if (rows.length === 0) {
      const msg = state.orders.length === 0
        ? "No orders exist in the database yet."
        : "No orders match your search or filters.";
      tbody.innerHTML = `<tr><td colspan="12" class="text-center text-muted py-4">${escapeHtml(msg)}</td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map((o) => {
        const cust = getCustomer(o.customerId);
        const custName = o.customerName || (cust ? cust.customerName : "Walk-in Customer");
        const subLabel = cust ? cust.customerCode : o.customerId ? `ID #${o.customerId}` : "Walk-in";
        const itemsCount = (o.items || []).reduce((sum, i) => sum + Number(i.quantity || 0), 0);
        return `
          <tr>
            <td>
              <div class="fw-semibold text-white fm-tabular-nums">${escapeHtml(o.orderNumber)}</div>
              <div class="small text-muted fm-tabular-nums">ID #${o.orderId}</div>
            </td>
            <td>
              <div class="small fw-semibold text-white">${escapeHtml(custName)}</div>
              <div class="small text-muted">${escapeHtml(subLabel)}</div>
            </td>
            <td class="small fm-tabular-nums text-nowrap">${escapeHtml(formatDateTime(o.orderDate))}</td>
            <td class="text-center small fm-tabular-nums">${itemsCount}</td>
            <td class="text-end small fm-tabular-nums">${escapeHtml(formatCurrency(o.subtotal))}</td>
            <td class="text-end small fm-tabular-nums">${escapeHtml(formatCurrency(o.taxAmount))}</td>
            <td class="text-end small fm-tabular-nums" style="color: var(--fm-harvest-400);">-${escapeHtml(formatCurrency(o.discountAmount))}</td>
            <td class="text-end fw-bold text-success fm-tabular-nums">${escapeHtml(formatCurrency(o.totalAmount))}</td>
            <td class="small fw-medium">${escapeHtml(o.paymentMethod)}</td>
            <td>${renderPaymentStatusBadge(o.paymentStatus)}</td>
            <td>${renderOrderStatusBadge(o.orderStatus)}</td>
            <td class="text-end">
              <div class="btn-group btn-group-sm" role="group" aria-label="Order actions">
                <button type="button" class="btn btn-fm-outline" data-view-order="${o.orderId}" title="View order details">
                  <i data-lucide="eye" class="fm-icon" aria-hidden="true"></i>
                </button>
                <button type="button" class="btn btn-fm-outline" data-print-order="${o.orderId}" title="Generate invoice">
                  <i data-lucide="printer" class="fm-icon" aria-hidden="true"></i>
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    renderIcons();
  }

  function renderOrderDrawerContent(o) {
    state.inspectedOrderDetail = o;
    const cust = getCustomer(o.customerId);
    const custName = o.customerName || (cust ? cust.customerName : "Walk-in Customer");

    document.getElementById("ordDrawerNumber").textContent = o.orderNumber;
    document.getElementById("ordDrawerDate").textContent = `${formatDateTime(o.orderDate)} • Order #${o.orderId}`;
    document.getElementById("ordDrawerPayBadge").innerHTML = renderPaymentStatusBadge(o.paymentStatus);
    document.getElementById("ordDrawerStatusBadge").innerHTML = renderOrderStatusBadge(o.orderStatus);
    document.getElementById("ordDrawerPayMethod").textContent = o.paymentMethod;

    document.getElementById("ordDrawerCustomer").innerHTML = cust
      ? `<div class="fw-semibold text-white">${escapeHtml(cust.customerName)} <span class="text-muted">(${escapeHtml(cust.customerCode)})</span></div>
         <div class="text-muted">${escapeHtml(cust.phone)}${cust.email ? ` &bull; ${escapeHtml(cust.email)}` : ""}</div>
         ${cust.address || cust.city ? `<div class="text-muted">${escapeHtml([cust.address, cust.city].filter(Boolean).join(", "))}</div>` : ""}`
      : `<div class="fw-semibold text-white">${escapeHtml(custName)}</div><div class="text-muted">${o.customerId ? `Customer ID #${o.customerId}` : "Walk-in counter sale"}</div>`;

    document.getElementById("ordDrawerItemsBody").innerHTML =
      o.items && o.items.length > 0
        ? o.items
            .map(
              (item) => `
              <tr>
                <td>
                  <div class="fw-semibold small text-white">${escapeHtml(item.productName)}</div>
                  <div class="text-muted" style="font-size: 0.72rem;">Product #${item.productId}</div>
                </td>
                <td class="text-center small fm-tabular-nums">${item.quantity}</td>
                <td class="text-end small fm-tabular-nums">${escapeHtml(formatCurrency(item.unitPrice))}</td>
                <td class="text-end small fw-bold text-success fm-tabular-nums">${escapeHtml(formatCurrency(item.subtotal))}</td>
              </tr>
            `
            )
            .join("")
        : '<tr><td colspan="4" class="text-center text-muted py-3">No items found for this order.</td></tr>';

    document.getElementById("ordDrawerSubtotal").textContent = formatCurrency(o.subtotal);
    document.getElementById("ordDrawerTax").textContent = formatCurrency(o.taxAmount);
    document.getElementById("ordDrawerDiscount").textContent = `-${formatCurrency(o.discountAmount)}`;
    document.getElementById("ordDrawerTotal").textContent = formatCurrency(o.totalAmount);

    const statusSelect = document.getElementById("ordDrawerUpdateOrderStatus");
    if (statusSelect) {
      statusSelect.value = ["Pending", "Completed", "Cancelled"].includes(o.orderStatus)
        ? o.orderStatus
        : "Pending";
    }

    applyPermissionControls();
    renderIcons();
  }

  async function openOrderDetails(orderId) {
    const id = Number(orderId);
    if (!id || !can("products.view_order")) return;
    state.inspectingOrderId = id;

    const cached = getOrder(id);
    if (cached) {
      renderOrderDrawerContent(cached);
    } else {
      document.getElementById("ordDrawerNumber").textContent = `ORD #${id}`;
      document.getElementById("ordDrawerItemsBody").innerHTML =
        '<tr><td colspan="4" class="text-center text-muted py-3">Loading order details...</td></tr>';
    }

    const drawerEl = document.getElementById("ordDetailDrawer");
    if (drawerEl && window.bootstrap) {
      window.bootstrap.Offcanvas.getOrCreateInstance(drawerEl).show();
    }

    try {
      const detailResp = await api.get(`/products/orders/${id}/`, { silentErrors: true });
      const mapped = mapOrder(detailResp);
      if (state.inspectingOrderId === id) {
        renderOrderDrawerContent(mapped);
      }
    } catch (err) {
      showToast(err && err.message ? err.message : "Failed to fetch live order details.", "danger");
    }
  }

  async function updateOrderStatusFromDrawer() {
    if (state.inspectingOrderId === null || state.updatingOrderStatus) return;
    if (!can("products.change_order")) {
      showToast("You do not have permission to update order status.", "danger");
      return;
    }

    const current = state.inspectedOrderDetail || getOrder(state.inspectingOrderId);
    if (!current) return;

    const newOrderStatus = document.getElementById("ordDrawerUpdateOrderStatus").value;
    if (!["Pending", "Completed", "Cancelled"].includes(newOrderStatus)) {
      showToast("Invalid order status.", "danger");
      return;
    }

    if (newOrderStatus === current.orderStatus) {
      showToast("No status changes detected.", "info");
      return;
    }

    const confirmed = await confirmAction({
      title: "Update Order Status",
      message: `Change ${current.orderNumber} status from "${current.orderStatus}" to "${newOrderStatus}"? (FEFO batch allocations are unchanged.)`,
      confirmText: "Update Status",
      confirmVariant: newOrderStatus === "Cancelled" ? "danger" : "success",
    });
    if (!confirmed) return;

    const btn = document.getElementById("ordDrawerSaveStatusBtn");
    state.updatingOrderStatus = true;
    if (btn) btn.disabled = true;

    try {
      await api.patch(
        `/products/orders/update-status/${current.orderId}/`,
        { order_status: newOrderStatus },
        { silentErrors: true }
      );
      showToast(`${current.orderNumber} status updated to ${newOrderStatus}.`, "success");
      await loadOrdersData();
      const freshDetail = await api.get(`/products/orders/${current.orderId}/`, { silentErrors: true });
      renderOrderDrawerContent(mapOrder(freshDetail));
    } catch (err) {
      showToast(err && err.message ? err.message : "Failed to update order status.", "danger");
    } finally {
      state.updatingOrderStatus = false;
      if (btn) btn.disabled = false;
    }
  }

  async function openOrderInvoice(orderId) {
    const id = Number(orderId);
    if (!id || !can("products.view_order")) return;

    let order = state.inspectedOrderDetail && state.inspectedOrderDetail.orderId === id
      ? state.inspectedOrderDetail
      : getOrder(id);

    try {
      const detailResp = await api.get(`/products/orders/${id}/`, { silentErrors: true });
      order = mapOrder(detailResp);
    } catch (err) {
      if (!order) {
        showToast("Unable to load order invoice details.", "danger");
        return;
      }
    }

    const cust = getCustomer(order.customerId);
    const custName = order.customerName || (cust ? cust.customerName : "Walk-in Customer");

    document.getElementById("invOrderNumber").textContent = order.orderNumber;
    document.getElementById("invOrderDate").textContent = formatDateTime(order.orderDate);
    document.getElementById("invCustomerName").textContent = cust
      ? `${cust.customerName} (${cust.customerCode})`
      : custName;
    document.getElementById("invCustomerPhone").textContent = cust && cust.phone
      ? `Ph: ${cust.phone}`
      : order.customerId
        ? `Customer ID #${order.customerId}`
        : "Walk-in Counter Sale";
    document.getElementById("invCustomerAddress").textContent = cust
      ? [cust.address, cust.city, cust.state, cust.pincode].filter(Boolean).join(", ") || "—"
      : "—";
    document.getElementById("invPayMethod").textContent = order.paymentMethod;
    document.getElementById("invPayStatus").textContent = order.paymentStatus;
    document.getElementById("invOrderStatus").textContent = order.orderStatus;

    document.getElementById("invItemsBody").innerHTML = (order.items || [])
      .map(
        (item) => `
          <tr>
            <td class="text-white">${escapeHtml(item.productName)}</td>
            <td class="text-center fm-tabular-nums">${item.quantity}</td>
            <td class="text-end fm-tabular-nums">${escapeHtml(formatCurrency(item.unitPrice))}</td>
            <td class="text-end text-success fm-tabular-nums">${escapeHtml(formatCurrency(item.subtotal))}</td>
          </tr>
        `
      )
      .join("");

    document.getElementById("invSubtotal").textContent = formatCurrency(order.subtotal);
    document.getElementById("invTax").textContent = formatCurrency(order.taxAmount);
    document.getElementById("invDiscount").textContent = `-${formatCurrency(order.discountAmount)}`;
    document.getElementById("invTotal").textContent = formatCurrency(order.totalAmount);

    const modalEl = document.getElementById("coInvoiceModal");
    if (modalEl && window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
    renderIcons();
  }

  function resetCustomerFilters() {
    state.custSearch = "";
    state.custSortBy = "id_asc";
    state.custPage = 1;
    document.getElementById("custSearchInput").value = "";
    document.getElementById("custSortSelect").value = "id_asc";
    renderCustomers();
  }

  function resetOrderFilters() {
    state.ordSearch = "";
    state.ordDateFilter = "";
    state.ordMethodFilter = "";
    state.ordPayStatusFilter = "";
    state.ordStatusFilter = "";
    state.ordSortBy = "date_desc";
    state.ordPage = 1;
    document.getElementById("ordSearchInput").value = "";
    document.getElementById("ordDateFilter").value = "";
    document.getElementById("ordMethodFilter").value = "";
    document.getElementById("ordPayStatusFilter").value = "";
    document.getElementById("ordStatusFilter").value = "";
    document.getElementById("ordSortSelect").value = "date_desc";
    renderOrders();
  }

  function bindEvents() {
    document.getElementById("tabBtnCustomers")?.addEventListener("click", () => setActiveTab("customers"));
    document.getElementById("tabBtnOrders")?.addEventListener("click", () => setActiveTab("orders"));

    document.getElementById("openCreateCustomerBtn")?.addEventListener("click", () => openCustomerModal(null));
    document.getElementById("custForm")?.addEventListener("submit", handleCustomerFormSubmit);

    document.getElementById("custViewTableBtn")?.addEventListener("click", () => setCustomerViewMode("table"));
    document.getElementById("custViewCardsBtn")?.addEventListener("click", () => setCustomerViewMode("cards"));

    document.getElementById("custSearchInput")?.addEventListener("input", (e) => {
      state.custSearch = e.target.value;
      state.custPage = 1;
      renderCustomers();
    });
    document.getElementById("custSortSelect")?.addEventListener("change", (e) => {
      state.custSortBy = e.target.value;
      state.custPage = 1;
      renderCustomers();
    });
    document.getElementById("custPageSizeSelect")?.addEventListener("change", (e) => {
      state.custPageSize = Number(e.target.value) || 6;
      state.custPage = 1;
      renderCustomers();
    });
    document.getElementById("custResetFiltersBtn")?.addEventListener("click", resetCustomerFilters);

    document.getElementById("custPrevPageBtn")?.addEventListener("click", () => {
      if (state.custPage > 1) {
        state.custPage -= 1;
        renderCustomers();
      }
    });
    document.getElementById("custNextPageBtn")?.addEventListener("click", () => {
      state.custPage += 1;
      renderCustomers();
    });

    const handleCustomerAction = (e) => {
      const viewBtn = e.target.closest("[data-view-customer]");
      if (viewBtn) {
        openCustomerDetails(Number(viewBtn.getAttribute("data-view-customer")));
        return;
      }
      const editBtn = e.target.closest("[data-edit-customer]");
      if (editBtn) {
        openCustomerModal(Number(editBtn.getAttribute("data-edit-customer")));
        return;
      }
      const delBtn = e.target.closest("[data-delete-customer]");
      if (delBtn) {
        deleteCustomer(Number(delBtn.getAttribute("data-delete-customer")));
      }
    };
    document.getElementById("custTableBody")?.addEventListener("click", handleCustomerAction);
    document.getElementById("custCardsGrid")?.addEventListener("click", handleCustomerAction);

    document.getElementById("custDrawerEditBtn")?.addEventListener("click", () => {
      if (state.inspectingCustomerId !== null) openCustomerModal(state.inspectingCustomerId);
    });
    document.getElementById("custDrawerDeleteBtn")?.addEventListener("click", () => {
      if (state.inspectingCustomerId !== null) deleteCustomer(state.inspectingCustomerId);
    });

    document.getElementById("ordSearchInput")?.addEventListener("input", (e) => {
      state.ordSearch = e.target.value;
      state.ordPage = 1;
      renderOrders();
    });
    document.getElementById("ordDateFilter")?.addEventListener("change", (e) => {
      state.ordDateFilter = e.target.value;
      state.ordPage = 1;
      renderOrders();
    });
    document.getElementById("ordMethodFilter")?.addEventListener("change", (e) => {
      state.ordMethodFilter = e.target.value;
      state.ordPage = 1;
      renderOrders();
    });
    document.getElementById("ordPayStatusFilter")?.addEventListener("change", (e) => {
      state.ordPayStatusFilter = e.target.value;
      state.ordPage = 1;
      renderOrders();
    });
    document.getElementById("ordStatusFilter")?.addEventListener("change", (e) => {
      state.ordStatusFilter = e.target.value;
      state.ordPage = 1;
      renderOrders();
    });
    document.getElementById("ordSortSelect")?.addEventListener("change", (e) => {
      state.ordSortBy = e.target.value;
      state.ordPage = 1;
      renderOrders();
    });
    document.getElementById("ordPageSizeSelect")?.addEventListener("change", (e) => {
      state.ordPageSize = Number(e.target.value) || 6;
      state.ordPage = 1;
      renderOrders();
    });
    document.getElementById("ordResetFiltersBtn")?.addEventListener("click", resetOrderFilters);

    document.getElementById("ordPrevPageBtn")?.addEventListener("click", () => {
      if (state.ordPage > 1) {
        state.ordPage -= 1;
        renderOrders();
      }
    });
    document.getElementById("ordNextPageBtn")?.addEventListener("click", () => {
      state.ordPage += 1;
      renderOrders();
    });

    document.getElementById("ordTableBody")?.addEventListener("click", (e) => {
      const viewBtn = e.target.closest("[data-view-order]");
      if (viewBtn) {
        openOrderDetails(Number(viewBtn.getAttribute("data-view-order")));
        return;
      }
      const printBtn = e.target.closest("[data-print-order]");
      if (printBtn) {
        openOrderInvoice(Number(printBtn.getAttribute("data-print-order")));
      }
    });

    document.getElementById("custDrawerOrdersBody")?.addEventListener("click", (e) => {
      const viewBtn = e.target.closest("[data-view-order]");
      if (viewBtn) {
        openOrderDetails(Number(viewBtn.getAttribute("data-view-order")));
      }
    });

    document.getElementById("ordDrawerSaveStatusBtn")?.addEventListener("click", updateOrderStatusFromDrawer);
    document.getElementById("ordDrawerPrintInvoiceBtn")?.addEventListener("click", () => {
      if (state.inspectingOrderId !== null) openOrderInvoice(state.inspectingOrderId);
    });
    document.getElementById("coPrintInvoiceActionBtn")?.addEventListener("click", () => {
      window.print();
    });
  }

  let initialized = false;
  function bootstrapWithUser(user) {
    if (initialized) return;
    initialized = true;
    state.user = user;
    applyPermissionControls();
    bindEvents();
    if (can("products.view_customer")) {
      loadCustomersData();
    } else {
      renderCustomers();
    }
    if (can("products.view_order")) {
      loadOrdersData();
    } else {
      renderOrders();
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
