/**
 * Fresh Mart POS & Billing Controller (Django API Integration)
 * Connects to /products/, /products/categories/, /products/customers/,
 * optional /products/inventory/stock-summary/, and POST /products/orders/create/.
 */
(function (window, document) {
  "use strict";

  const {
    escapeHtml,
    formatCurrency,
    formatDateTime,
    formatUnit,
    renderIcons,
    showToast,
    confirmAction,
  } = window.FreshMartUtils;

  const api = window.FreshMartApi;

  const state = {
    user: null,
    loading: true,
    loadError: null,
    submittingCheckout: false,
    hasInventoryAccess: false,

    products: [],
    categories: [],
    customers: [],
    stockByProduct: {},
    cart: [],

    searchQuery: "",
    selectedProductId: null,
    activeSuggestionIndex: -1,
    categoryId: "",
    inStockOnly: true,
    page: 1,
    pageSize: 18,
  };

  function can(perm) {
    return api && api.auth ? api.auth.hasPermission(state.user, perm) : false;
  }

  function mapProduct(raw) {
    const p = api.keysToCamel(raw);
    return {
      productId: Number(p.productId),
      productName: p.productName || "",
      brand: p.brand || "",
      sku: p.sku || "",
      categoryId: p.categoryId !== null && p.categoryId !== undefined ? Number(p.categoryId) : null,
      costPrice: Number(p.costPrice || 0),
      sellingPrice: Number(p.sellingPrice || 0),
      unit: p.unit || "units",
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

  function mapCustomer(raw) {
    const c = api.keysToCamel(raw);
    return {
      customerId: Number(c.customerId),
      customerCode: c.customerCode || "",
      customerName: c.customerName || "",
      phone: c.phone || "",
    };
  }

  function getCategoryName(categoryId) {
    if (!categoryId) return "General";
    const found = state.categories.find((c) => Number(c.categoryId) === Number(categoryId));
    return found ? found.categoryName : "General";
  }

  function getKnownStock(productId) {
    if (!state.hasInventoryAccess) return null;
    if (!Object.prototype.hasOwnProperty.call(state.stockByProduct, productId)) return 0;
    return Number(state.stockByProduct[productId] || 0);
  }

  function getFilteredProducts() {
    const q = state.searchQuery.trim().toLowerCase();
    return state.products.filter((p) => {
      if (!p.isActive) return false;
      if (state.categoryId && Number(p.categoryId) !== Number(state.categoryId)) return false;
      if (state.hasInventoryAccess && state.inStockOnly) {
        const stock = getKnownStock(p.productId);
        if (stock !== null && stock <= 0) return false;
      }
      if (state.selectedProductId !== null && p.productId !== Number(state.selectedProductId)) {
        return false;
      }
      if (q) {
        const hay = `${p.productName} ${p.sku} ${p.brand}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function hideSearchSuggestions() {
    const container = document.getElementById("posSearchSuggestions");
    const searchInput = document.getElementById("posSearchInput");
    if (container) {
      container.innerHTML = "";
      container.classList.add("d-none");
    }
    if (searchInput) {
      searchInput.setAttribute("aria-expanded", "false");
      searchInput.removeAttribute("aria-activedescendant");
    }
    state.activeSuggestionIndex = -1;
  }

  function getSearchSuggestions(query) {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];

    return state.products
      .filter((product) => {
        if (!product.isActive) return false;

        if (
          state.categoryId &&
          Number(product.categoryId) !== Number(state.categoryId)
        ) {
          return false;
        }

        if (state.hasInventoryAccess && state.inStockOnly) {
          const stock = getKnownStock(product.productId);
          if (stock !== null && stock <= 0) return false;
        }

        const searchableText =
          `${product.productName} ${product.sku} ${product.brand}`.toLowerCase();

        return searchableText.includes(q);
      })
      .slice(0, 8);
  }

  function renderSearchSuggestions() {
    const container = document.getElementById("posSearchSuggestions");
    const searchInput = document.getElementById("posSearchInput");
    if (!container || !searchInput) return;

    const suggestions = getSearchSuggestions(state.searchQuery);

    if (suggestions.length === 0) {
      hideSearchSuggestions();
      return;
    }

    state.activeSuggestionIndex = -1;
    container.innerHTML = suggestions
      .map(
        (product) => `
          <button
            type="button"
            class="list-group-item list-group-item-action text-start"
            id="posSearchSuggestion-${product.productId}"
            role="option"
            aria-selected="false"
            data-suggestion-product-id="${product.productId}"
          >
            <div class="d-flex justify-content-between align-items-center gap-2">
              <div>
                <div class="fw-semibold">${escapeHtml(product.productName)}</div>
                <small class="text-muted">
                  ${escapeHtml(product.brand || "No brand")}
                  ${product.sku ? ` · ${escapeHtml(product.sku)}` : ""}
                </small>
              </div>
              <span class="fw-semibold text-success">
                ${escapeHtml(formatCurrency(product.sellingPrice))}
              </span>
            </div>
          </button>
        `
      )
      .join("");

    container.classList.remove("d-none");
    searchInput.setAttribute("aria-expanded", "true");
  }

  function setActiveSearchSuggestion(nextIndex) {
    const container = document.getElementById("posSearchSuggestions");
    const searchInput = document.getElementById("posSearchInput");
    if (!container || !searchInput || container.classList.contains("d-none")) return;

    const options = Array.from(
      container.querySelectorAll("[data-suggestion-product-id]")
    );
    if (options.length === 0) return;

    state.activeSuggestionIndex =
      (nextIndex + options.length) % options.length;

    options.forEach((option, index) => {
      const isActive = index === state.activeSuggestionIndex;
      option.classList.toggle("active", isActive);
      option.setAttribute("aria-selected", String(isActive));
    });

    const activeOption = options[state.activeSuggestionIndex];
    searchInput.setAttribute("aria-activedescendant", activeOption.id);
    activeOption.scrollIntoView({ block: "nearest" });
  }

  function selectSearchSuggestion(productId) {
    const product = state.products.find(
      (item) => item.productId === Number(productId)
    );
    const searchInput = document.getElementById("posSearchInput");
    if (!product || !searchInput) return;

    state.selectedProductId = product.productId;
    state.searchQuery = product.productName;
    state.page = 1;
    searchInput.value = product.productName;

    hideSearchSuggestions();
    renderProducts();
  }

  function triggerCartFeedback() {
    const panel = document.getElementById("posCartPanel");
    if (!panel) return;
    panel.classList.remove("fm-pulse-feedback");
    void panel.offsetWidth;
    panel.classList.add("fm-pulse-feedback");
  }

  function applyPermissionControls() {
    state.hasInventoryAccess = can("products.view_inventorybatch");
    const stockWrap = document.getElementById("posStockFilterWrap");
    const staffNote = document.getElementById("posStaffStockNote");
    if (stockWrap) stockWrap.classList.toggle("d-none", !state.hasInventoryAccess);
    if (staffNote) staffNote.classList.toggle("d-none", state.hasInventoryAccess);

    const checkoutBtn = document.getElementById("posCheckoutBtn");
    if (checkoutBtn) {
      checkoutBtn.classList.toggle("d-none", !can("products.add_order"));
    }
  }

  function renderCategoryButtons() {
    const container = document.getElementById("posCategoryButtons");
    if (!container) return;

    const buttons = [
      `<button type="button" class="fm-pos-cat-btn ${state.categoryId === "" ? "active" : ""}" data-cat-id="">All Categories</button>`,
    ].concat(
      state.categories.map((c) => {
        const active = Number(state.categoryId) === Number(c.categoryId);
        return `<button type="button" class="fm-pos-cat-btn ${active ? "active" : ""}" data-cat-id="${c.categoryId}">${escapeHtml(c.categoryName)}</button>`;
      })
    );

    container.innerHTML = buttons.join("");
  }

  function renderProducts() {
    const grid = document.getElementById("posProductGrid");
    const meta = document.getElementById("posResultsMeta");
    const pageBar = document.getElementById("posPaginationBar");
    const pageSummary = document.getElementById("posPageSummary");
    const prevBtn = document.getElementById("posPrevPageBtn");
    const nextBtn = document.getElementById("posNextPageBtn");
    if (!grid) return;

    if (state.loading) {
      if (meta) meta.textContent = "Loading live catalog...";
      if (pageBar) pageBar.classList.add("d-none");
      grid.innerHTML = `
        <div class="col-12">
          <div class="fm-card p-4 text-center text-muted">Loading products from server...</div>
        </div>
      `;
      return;
    }

    if (state.loadError) {
      if (meta) meta.textContent = "Failed to load catalog.";
      if (pageBar) pageBar.classList.add("d-none");
      grid.innerHTML = `
        <div class="col-12">
          <div class="fm-card p-4 text-center">
            <div class="text-danger mb-2">${escapeHtml(state.loadError)}</div>
            <button type="button" class="btn btn-fm-primary btn-sm" id="retryPosCatalogBtn">Retry</button>
          </div>
        </div>
      `;
      document.getElementById("retryPosCatalogBtn")?.addEventListener("click", loadPosData);
      return;
    }

    const filtered = getFilteredProducts();
    const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;

    const start = (state.page - 1) * state.pageSize;
    const rows = filtered.slice(start, start + state.pageSize);

    if (meta) {
      const activeTotal = state.products.filter((p) => p.isActive).length;
      meta.textContent = `Showing ${rows.length} of ${filtered.length} matching item(s) (${activeTotal} active)`;
    }
    if (pageSummary) pageSummary.textContent = `Page ${state.page} of ${totalPages}`;
    if (prevBtn) prevBtn.disabled = state.page <= 1;
    if (nextBtn) nextBtn.disabled = state.page >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", filtered.length <= state.pageSize);

    if (rows.length === 0) {
      const msg = state.products.length === 0
        ? "No products available in catalog."
        : 'No matching products found. Adjust your search, category filter, or "In stock only" toggle.';
      grid.innerHTML = `
        <div class="col-12">
          <div class="fm-card p-4 text-center text-muted">${escapeHtml(msg)}</div>
        </div>
      `;
      return;
    }

    grid.innerHTML = rows
      .map((product) => {
        const stock = getKnownStock(product.productId);
        const inCart = state.cart.find((c) => c.productId === product.productId);
        const isOut = stock !== null && stock <= 0;

        let stockBadge = '<span class="badge fm-badge-neutral">Live Stock (FEFO)</span>';
        if (stock !== null) {
          stockBadge =
            stock <= 0
              ? '<span class="badge fm-badge-danger">Out of Stock</span>'
              : stock < 10
                ? `<span class="badge fm-badge-harvest">Low Stock: ${stock}</span>`
                : `<span class="badge fm-badge-lime">In Stock: ${stock}</span>`;
        }

        const resolvedImg =
          window.FreshMartProductImages &&
          typeof window.FreshMartProductImages.resolveProductImage === "function"
            ? window.FreshMartProductImages.resolveProductImage(product, getCategoryName(product.categoryId))
            : "images/products/grocery-fallback.webp";

        return `
          <div class="col-sm-6 col-xl-4">
            <div class="fm-pos-product-card h-100 d-flex flex-column justify-content-between">
              <div>
                <div class="fm-pos-img-wrap mb-2">
                  <img
                    src="${escapeHtml(resolvedImg)}"
                    alt="${escapeHtml(product.productName)}"
                    class="fm-pos-img"
                    loading="lazy"
                  >
                  <span class="fm-pos-img-sku">${escapeHtml(product.sku)}</span>
                </div>
                <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                  <span class="small fw-semibold text-success">${escapeHtml(getCategoryName(product.categoryId))}</span>
                  ${stockBadge}
                </div>
                <h3 class="h6 fw-bold text-white mb-1">${escapeHtml(product.productName)}</h3>
                ${product.brand ? `<div class="small text-muted mb-2">${escapeHtml(product.brand)}</div>` : ""}
              </div>

              <div class="d-flex align-items-center justify-content-between pt-2 mt-2 border-top">
                <div>
                  <span class="fw-bold fs-6 text-success fm-tabular-nums">${escapeHtml(formatCurrency(product.sellingPrice))}</span>
                  <span class="small text-muted">/ ${escapeHtml(typeof formatUnit === "function" ? formatUnit(product.unit, 1) : product.unit)}</span>
                </div>
                <button
                  type="button"
                  class="btn btn-sm ${isOut ? "btn-outline-secondary" : "btn-fm-primary"} d-inline-flex align-items-center gap-1"
                  data-add-product-id="${product.productId}"
                  ${isOut ? "disabled" : ""}
                >
                  <i data-lucide="plus" class="fm-icon" aria-hidden="true"></i>
                  <span>${inCart ? `Add (${inCart.quantity})` : "Add to Cart"}</span>
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    renderIcons();
  }

  function getBillingTotals() {
    const taxInput = document.getElementById("posTaxRateInput");
    const discountInput = document.getElementById("posDiscountInput");

    const rawTax = Number(taxInput ? taxInput.value : 5);
    const rawDiscount = Number(discountInput ? discountInput.value : 0);

    const subtotal = state.cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    const taxRate = Number.isNaN(rawTax) ? 0 : Math.max(0, rawTax);
    const discount = Number.isNaN(rawDiscount) ? 0 : Math.max(0, rawDiscount);
    const taxAmount = Math.round(subtotal * (taxRate / 100) * 100) / 100;
    const total = Math.round((subtotal + taxAmount - discount) * 100) / 100;

    return { subtotal, taxRate, taxAmount, discount, total, rawTax, rawDiscount };
  }

  function renderTotals() {
    const totals = getBillingTotals();
    const subEl = document.getElementById("posSubtotalValue");
    const taxPctEl = document.getElementById("posTaxLabelPct");
    const taxEl = document.getElementById("posTaxValue");
    const discEl = document.getElementById("posDiscountValue");
    const totalEl = document.getElementById("posTotalValue");
    const checkoutBtn = document.getElementById("posCheckoutBtn");
    const countBadge = document.getElementById("posCartCountBadge");

    if (subEl) subEl.textContent = formatCurrency(totals.subtotal);
    if (taxPctEl) taxPctEl.textContent = totals.taxRate.toFixed(2);
    if (taxEl) taxEl.textContent = formatCurrency(totals.taxAmount);
    if (discEl) discEl.textContent = `-${formatCurrency(totals.discount)}`;
    if (totalEl) {
      totalEl.textContent = formatCurrency(totals.total);
      totalEl.classList.toggle("text-danger", totals.total < 0);
      totalEl.classList.toggle("text-success", totals.total >= 0);
    }
    if (checkoutBtn) {
      checkoutBtn.disabled = state.cart.length === 0 || state.submittingCheckout || !can("products.add_order");
    }
    if (countBadge) {
      const totalItems = state.cart.reduce((s, i) => s + i.quantity, 0);
      countBadge.textContent = String(totalItems);
    }
  }

  function renderCart() {
    const container = document.getElementById("posCartContainer");
    const clearBtn = document.getElementById("posClearCartBtn");
    if (!container) return;

    if (clearBtn) {
      clearBtn.disabled = state.cart.length === 0 || state.submittingCheckout;
    }

    if (state.cart.length === 0) {
      container.innerHTML = `
        <div class="text-center text-muted small py-4">
          Cart is empty. Click "Add to Cart" on any product to begin billing.
        </div>
      `;
      renderTotals();
      return;
    }

    container.innerHTML = state.cart
      .map((item) => {
        const lineTotal = item.unitPrice * item.quantity;
        return `
          <div class="fm-pos-cart-item">
            <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
              <div>
                <div class="fw-semibold small text-white">${escapeHtml(item.productName)}</div>
                <div class="text-muted" style="font-size: 0.74rem;">
                  ${escapeHtml(formatCurrency(item.unitPrice))} / ${escapeHtml(typeof formatUnit === "function" ? formatUnit(item.unit, item.quantity) : item.unit)}
                </div>
              </div>
              <button
                type="button"
                class="btn btn-link btn-sm text-danger p-0"
                data-remove-product-id="${item.productId}"
                aria-label="Remove ${escapeHtml(item.productName)}"
              >
                <i data-lucide="x-circle" class="fm-icon"></i>
              </button>
            </div>
            <div class="d-flex justify-content-between align-items-center">
              <div class="input-group input-group-sm" style="width: 112px;">
                <button
                  type="button"
                  class="btn btn-outline-secondary"
                  data-dec-product-id="${item.productId}"
                  aria-label="Decrease quantity"
                >-</button>
                <input
                  type="number"
                  class="form-control text-center fm-tabular-nums"
                  min="1"
                  value="${item.quantity}"
                  data-qty-product-id="${item.productId}"
                  aria-label="Quantity for ${escapeHtml(item.productName)}"
                >
                <button
                  type="button"
                  class="btn btn-outline-secondary"
                  data-inc-product-id="${item.productId}"
                  aria-label="Increase quantity"
                >+</button>
              </div>
              <span class="fw-bold small text-success fm-tabular-nums">${escapeHtml(formatCurrency(lineTotal))}</span>
            </div>
          </div>
        `;
      })
      .join("");

    renderTotals();
    renderIcons();
  }

  function addToCart(productId) {
    const product = state.products.find((p) => p.productId === Number(productId));
    if (!product) return;

    const knownStock = getKnownStock(product.productId);
    if (knownStock !== null && knownStock <= 0) {
      showToast("Product is currently out of stock.", "warning");
      return;
    }

    const existing = state.cart.find((item) => item.productId === product.productId);
    if (existing) {
      if (knownStock !== null && existing.quantity + 1 > knownStock) {
        showToast(
          `Maximum available stock reached for ${product.productName} (${knownStock} ${product.unit}).`,
          "warning"
        );
        return;
      }
      existing.quantity += 1;
    } else {
      state.cart.push({
        productId: product.productId,
        productName: product.productName,
        unit: product.unit,
        unitPrice: product.sellingPrice,
        quantity: 1,
      });
    }

    clearError();
    triggerCartFeedback();
    renderCart();
    renderProducts();
    showToast(`Added ${product.productName} to cart.`, "success");
  }

  function updateQuantity(productId, nextQty) {
    const idx = state.cart.findIndex((i) => i.productId === Number(productId));
    if (idx === -1) return;

    const parsed = Number.parseInt(nextQty, 10);
    if (Number.isNaN(parsed) || parsed <= 0) {
      const removedName = state.cart[idx].productName;
      state.cart.splice(idx, 1);
      showToast(`Removed ${removedName} from cart.`, "info");
    } else {
      const product = state.products.find((p) => p.productId === Number(productId));
      const knownStock = product ? getKnownStock(product.productId) : null;
      if (knownStock !== null && parsed > knownStock) {
        showToast(`Only ${knownStock} ${product ? product.unit : "unit(s)"} available in stock.`, "warning");
        state.cart[idx].quantity = Math.max(1, knownStock);
      } else {
        state.cart[idx].quantity = parsed;
      }
    }

    clearError();
    renderCart();
    renderProducts();
  }

  function removeFromCart(productId) {
    const target = state.cart.find((i) => i.productId === Number(productId));
    state.cart = state.cart.filter((i) => i.productId !== Number(productId));
    clearError();
    renderCart();
    renderProducts();
    if (target) {
      showToast(`Removed ${target.productName} from cart.`, "info");
    }
  }

  function showError(msg) {
    const el = document.getElementById("posCheckoutError");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("d-none");
  }

  function clearError() {
    const el = document.getElementById("posCheckoutError");
    if (!el) return;
    el.textContent = "";
    el.classList.add("d-none");
  }

  function populateCustomers() {
    const custSelect = document.getElementById("posCustomerSelect");
    if (!custSelect) return;

    custSelect.innerHTML = ['<option value="">Walk-in Customer</option>']
      .concat(
        state.customers.map(
          (c) =>
            `<option value="${c.customerId}">${escapeHtml(c.customerName)}${c.phone ? ` (${escapeHtml(c.phone)})` : ""}</option>`
        )
      )
      .join("");
  }

  function showReceipt(receipt) {
    const modalEl = document.getElementById("posReceiptModal");
    if (!modalEl) return;

    document.getElementById("rcptOrderNumber").textContent = receipt.orderNumber;
    document.getElementById("rcptOrderDate").textContent = formatDateTime(receipt.orderDate);
    document.getElementById("rcptCustomer").textContent = receipt.customerName;
    document.getElementById("rcptPaymentMethod").textContent = receipt.paymentMethod;
    document.getElementById("rcptPaymentStatus").textContent = receipt.paymentStatus;
    document.getElementById("rcptOrderStatus").textContent = receipt.orderStatus;
    document.getElementById("rcptSubtotal").textContent = formatCurrency(receipt.subtotal);
    document.getElementById("rcptTaxPct").textContent = Number(receipt.taxRate || 0).toFixed(2);
    document.getElementById("rcptTax").textContent = formatCurrency(receipt.taxAmount);
    document.getElementById("rcptDiscount").textContent = `-${formatCurrency(receipt.discount)}`;
    document.getElementById("rcptTotal").textContent = formatCurrency(receipt.total);

    document.getElementById("rcptItemsBody").innerHTML = receipt.items
      .map(
        (item) => `
        <tr>
          <td class="text-white">${escapeHtml(item.productName)}</td>
          <td class="text-center fm-tabular-nums">${escapeHtml(item.quantity)}</td>
          <td class="text-end fm-tabular-nums">${escapeHtml(formatCurrency(item.unitPrice))}</td>
          <td class="text-end text-success fm-tabular-nums">${escapeHtml(formatCurrency(item.unitPrice * item.quantity))}</td>
        </tr>
      `
      )
      .join("");

    if (window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
  }

  function resetForNewSale() {
    state.cart = [];
    const taxEl = document.getElementById("posTaxRateInput");
    const discountEl = document.getElementById("posDiscountInput");
    const custSelect = document.getElementById("posCustomerSelect");
    const methodSelect = document.getElementById("posPaymentMethodSelect");
    const statusSelect = document.getElementById("posPaymentStatusSelect");

    if (taxEl) taxEl.value = "5.00";
    if (discountEl) discountEl.value = "0.00";
    if (custSelect) custSelect.value = "";
    if (methodSelect) methodSelect.value = "Cash";
    if (statusSelect) statusSelect.value = "Paid";

    clearError();
    renderCart();
    renderProducts();
  }

  async function refreshStockSummaryIfAllowed() {
    if (!state.hasInventoryAccess) return;
    try {
      const resp = await api.get("/products/inventory/stock-summary/", { silentErrors: true });
      const map = {};
      if (Array.isArray(resp?.stock_summary)) {
        resp.stock_summary.forEach((s) => {
          map[Number(s.product_id)] = Number(s.total_stock || 0);
        });
      }
      state.stockByProduct = map;
      renderProducts();
    } catch (err) {
      // Do not fail checkout confirmation if optional stock refresh encounters an error
    }
  }

  async function handleCheckout(event) {
    event.preventDefault();
    if (state.submittingCheckout) return;
    clearError();

    if (!can("products.add_order")) {
      showError("You do not have permission to create orders.");
      return;
    }

    if (state.cart.length === 0) {
      showError("Add at least one product to the cart before checkout.");
      return;
    }

    const totals = getBillingTotals();
    if (totals.rawTax < 0 || totals.rawDiscount < 0) {
      showError("Tax rate and discount amount cannot be negative.");
      showToast("Please enter valid non-negative tax and discount values.", "danger");
      return;
    }
    if (totals.total < 0) {
      showError("Discount cannot exceed subtotal plus tax.");
      showToast("Discount cannot exceed subtotal plus tax.", "danger");
      return;
    }

    const custSelect = document.getElementById("posCustomerSelect");
    const methodSelect = document.getElementById("posPaymentMethodSelect");
    const statusSelect = document.getElementById("posPaymentStatusSelect");

    const customerIdVal = custSelect ? custSelect.value : "";
    const customerObj = customerIdVal
      ? state.customers.find((c) => Number(c.customerId) === Number(customerIdVal))
      : null;
    const customerName = customerObj ? customerObj.customerName : "Walk-in Customer";
    const paymentMethod = methodSelect ? methodSelect.value : "Cash";
    const paymentStatus = statusSelect ? statusSelect.value : "Paid";

    const payload = {
      customer_id: customerIdVal ? Number(customerIdVal) : null,
      items: state.cart.map((item) => ({
        product_id: Number(item.productId),
        quantity: Number(item.quantity),
      })),
      tax_rate: totals.taxRate.toFixed(2),
      discount_amount: totals.discount.toFixed(2),
      payment_method: paymentMethod,
      payment_status: paymentStatus,
    };

    const checkoutBtn = document.getElementById("posCheckoutBtn");
    state.submittingCheckout = true;
    if (checkoutBtn) checkoutBtn.disabled = true;
    renderCart();

    try {
      const resp = await api.post("/products/orders/create/", payload, { silentErrors: true });

      const receipt = {
        orderId: Number(resp.order_id),
        orderNumber: resp.order_number || `ORD-${resp.order_id}`,
        orderDate: new Date().toISOString(),
        customerName,
        paymentMethod,
        paymentStatus,
        orderStatus: "Completed",
        subtotal: Number(resp.subtotal ?? totals.subtotal),
        taxRate: totals.taxRate,
        taxAmount: Number(resp.tax_amount ?? totals.taxAmount),
        discount: Number(resp.discount_amount ?? totals.discount),
        total: Number(resp.total_amount ?? totals.total),
        items: state.cart.map((i) => ({ ...i })),
      };

      resetForNewSale();
      showToast(`Order ${receipt.orderNumber} created (${formatCurrency(receipt.total)}).`, "success");
      showReceipt(receipt);
      await refreshStockSummaryIfAllowed();
    } catch (err) {
      // Preserve cart & form values cleanly when checkout fails (e.g., FEFO insufficient stock)
      const msg = err && err.message ? err.message : "Failed to complete order checkout.";
      showError(msg);
      showToast(msg, "danger");
    } finally {
      state.submittingCheckout = false;
      renderCart();
      renderTotals();
    }
  }

  async function loadPosData() {
    state.loading = true;
    state.loadError = null;
    renderProducts();

    try {
      const canProd = can("products.view_product");
      const canCat = can("products.view_category");
      const canCust = can("products.view_customer");
      const canInv = can("products.view_inventorybatch");

      if (!canProd) {
        state.loading = false;
        state.loadError = "Product catalog access requires view_product permission.";
        renderProducts();
        return;
      }

      const reqs = [api.get("/products/", { silentErrors: true })];
      if (canCat) reqs.push(api.get("/products/categories/", { silentErrors: true }));
      if (canCust) reqs.push(api.get("/products/customers/", { silentErrors: true }));
      if (canInv) reqs.push(api.get("/products/inventory/stock-summary/", { silentErrors: true }));

      const res = await Promise.all(reqs);
      let idx = 0;
      const prodResp = res[idx++];
      const catResp = canCat ? res[idx++] : null;
      const custResp = canCust ? res[idx++] : null;
      const stockResp = canInv ? res[idx++] : null;

      state.products = Array.isArray(prodResp?.products) ? prodResp.products.map(mapProduct) : [];
      state.categories = catResp && Array.isArray(catResp.categories) ? catResp.categories.map(mapCategory) : [];
      state.customers = custResp && Array.isArray(custResp.customers) ? custResp.customers.map(mapCustomer) : [];

      const stockMap = {};
      if (stockResp && Array.isArray(stockResp.stock_summary)) {
        stockResp.stock_summary.forEach((s) => {
          stockMap[Number(s.product_id)] = Number(s.total_stock || 0);
        });
      }
      state.stockByProduct = stockMap;

      state.loading = false;
      state.loadError = null;
    } catch (err) {
      state.loading = false;
      state.loadError = err && err.message ? err.message : "Failed to load POS data from Django API.";
      showToast(state.loadError, "danger");
    }

    populateCustomers();
    renderCategoryButtons();
    renderProducts();
    renderCart();
  }

  function bindEvents() {
    const searchInput = document.getElementById("posSearchInput");
    const catButtons = document.getElementById("posCategoryButtons");
    const stockToggle = document.getElementById("posInStockOnlyToggle");
    const resetBtn = document.getElementById("posResetFiltersBtn");
    const grid = document.getElementById("posProductGrid");
    const cartBox = document.getElementById("posCartContainer");
    const clearBtn = document.getElementById("posClearCartBtn");
    const taxInput = document.getElementById("posTaxRateInput");
    const discInput = document.getElementById("posDiscountInput");
    const checkoutForm = document.getElementById("posCheckoutForm");
    const printBtn = document.getElementById("posPrintReceiptBtn");
    const newSaleBtn = document.getElementById("posNewSaleBtn");

    if (searchInput) {
      searchInput.setAttribute("aria-expanded", "false");

      searchInput.addEventListener("input", (e) => {
        state.searchQuery = e.target.value;
        state.selectedProductId = null;
        state.page = 1;
        renderProducts();
        renderSearchSuggestions();
      });

      searchInput.addEventListener("keydown", (e) => {
        const suggestionsOpen = document
          .getElementById("posSearchSuggestions")
          ?.classList.contains("d-none") === false;

        if (e.key === "ArrowDown" && suggestionsOpen) {
          e.preventDefault();
          setActiveSearchSuggestion(state.activeSuggestionIndex + 1);
        } else if (e.key === "ArrowUp" && suggestionsOpen) {
          e.preventDefault();
          const options = document.querySelectorAll(
            "#posSearchSuggestions [data-suggestion-product-id]"
          );
          const nextIndex =
            state.activeSuggestionIndex <= 0
              ? options.length - 1
              : state.activeSuggestionIndex - 1;
          setActiveSearchSuggestion(nextIndex);
        } else if (e.key === "Enter" && suggestionsOpen) {
          const activeOption = document.querySelector(
            "#posSearchSuggestions [data-suggestion-product-id].active"
          );
          if (activeOption) {
            e.preventDefault();
            selectSearchSuggestion(
              activeOption.getAttribute("data-suggestion-product-id")
            );
          }
        } else if (e.key === "Escape" && suggestionsOpen) {
          e.preventDefault();
          hideSearchSuggestions();
        }
      });
    }

    const suggestionsBox = document.getElementById("posSearchSuggestions");
    if (suggestionsBox) {
      suggestionsBox.addEventListener("click", (e) => {
        const option = e.target.closest("[data-suggestion-product-id]");
        if (option) {
          selectSearchSuggestion(
            option.getAttribute("data-suggestion-product-id")
          );
        }
      });
    }

    document.addEventListener("click", (e) => {
      if (
        !e.target.closest("#posSearchInput") &&
        !e.target.closest("#posSearchSuggestions")
      ) {
        hideSearchSuggestions();
      }
    });

    if (catButtons) {
      catButtons.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-cat-id]");
        if (!btn) return;
        state.categoryId = btn.getAttribute("data-cat-id") || "";
        state.selectedProductId = null;
        state.page = 1;
        renderCategoryButtons();
        renderProducts();
        renderSearchSuggestions();
      });
    }

    if (stockToggle) {
      stockToggle.addEventListener("change", (e) => {
        state.inStockOnly = e.target.checked;
        state.page = 1;
        renderProducts();
        renderSearchSuggestions();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        state.searchQuery = "";
        state.selectedProductId = null;
        state.categoryId = "";
        state.inStockOnly = true;
        state.page = 1;
        hideSearchSuggestions();
        if (searchInput) searchInput.value = "";
        if (stockToggle) stockToggle.checked = true;
        renderCategoryButtons();
        renderProducts();
      });
    }

    document.getElementById("posPrevPageBtn")?.addEventListener("click", () => {
      if (state.page > 1) {
        state.page -= 1;
        renderProducts();
      }
    });
    document.getElementById("posNextPageBtn")?.addEventListener("click", () => {
      state.page += 1;
      renderProducts();
    });

    if (grid) {
      grid.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-add-product-id]");
        if (btn) addToCart(btn.getAttribute("data-add-product-id"));
      });
    }

    if (cartBox) {
      cartBox.addEventListener("click", (e) => {
        const dec = e.target.closest("[data-dec-product-id]");
        if (dec) {
          const pid = Number(dec.getAttribute("data-dec-product-id"));
          const item = state.cart.find((i) => i.productId === pid);
          if (item) updateQuantity(pid, item.quantity - 1);
          return;
        }
        const inc = e.target.closest("[data-inc-product-id]");
        if (inc) {
          const pid = Number(inc.getAttribute("data-inc-product-id"));
          const item = state.cart.find((i) => i.productId === pid);
          if (item) updateQuantity(pid, item.quantity + 1);
          return;
        }
        const rem = e.target.closest("[data-remove-product-id]");
        if (rem) removeFromCart(rem.getAttribute("data-remove-product-id"));
      });
      cartBox.addEventListener("change", (e) => {
        const qtyInput = e.target.closest("[data-qty-product-id]");
        if (qtyInput) updateQuantity(qtyInput.getAttribute("data-qty-product-id"), qtyInput.value);
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", async () => {
        const ok = await confirmAction({
          title: "Clear Cart",
          message: "Remove all items from the shopping cart?",
          confirmText: "Clear Cart",
          confirmVariant: "danger",
        });
        if (ok) {
          state.cart = [];
          clearError();
          renderCart();
          renderProducts();
          showToast("Shopping cart cleared.", "info");
        }
      });
    }

    if (taxInput) taxInput.addEventListener("input", renderTotals);
    if (discInput) discInput.addEventListener("input", renderTotals);
    if (checkoutForm) checkoutForm.addEventListener("submit", handleCheckout);
    if (printBtn) printBtn.addEventListener("click", () => window.print());
    if (newSaleBtn) {
      newSaleBtn.addEventListener("click", () => {
        resetForNewSale();
        showToast("Ready for a new sale.", "info");
      });
    }
  }

  let initialized = false;
  function bootstrapWithUser(user) {
    if (initialized) return;
    initialized = true;
    state.user = user;
    applyPermissionControls();
    bindEvents();
    if (can("products.add_order")) {
      loadPosData();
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
