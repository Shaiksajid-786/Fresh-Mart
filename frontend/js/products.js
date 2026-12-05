/**
 * Fresh Mart Products & Categories Management Controller (Django API Integration)
 * Connects to /products/, /products/categories/, and /products/inventory/stock-summary/.
 */
(function (window, document) {
  "use strict";

  const {
    escapeHtml,
    formatCurrency,
    formatUnit,
    animateCounter,
    renderIcons,
    showToast,
    confirmAction,
  } = window.FreshMartUtils;

  const api = window.FreshMartApi;
  const imageResolver = window.FreshMartProductImages;
  const DEFAULT_PRODUCT_IMAGE =
    (imageResolver && imageResolver.DEFAULT_FALLBACK_IMAGE) || "images/products/grocery-fallback.webp";

  const state = {
    activeTab: "products",
    categories: [],
    products: [],
    stockByProductId: new Map(),
    hasStockSummaryAccess: false,
    loading: true,
    loadError: null,
    submitting: false,
    searchQuery: "",
    categoryFilter: "",
    brandFilter: "",
    sortBy: "name_asc",
    page: 1,
    pageSize: 6,
    categorySearch: "",
    editingProductId: null,
    editingCategoryId: null,
    inspectingProductId: null,
    user: null,
  };

  function can(perm) {
    return api && api.auth ? api.auth.hasPermission(state.user, perm) : false;
  }

  function getCategory(categoryId) {
    return state.categories.find((c) => Number(c.categoryId) === Number(categoryId)) || null;
  }

  function getCategoryName(categoryId) {
    const found = getCategory(categoryId);
    return found ? found.categoryName : "Uncategorized";
  }

  function resolveCategoryVisual(categoryName) {
    if (imageResolver && typeof imageResolver.resolveCategoryVisual === "function") {
      return imageResolver.resolveCategoryVisual(categoryName);
    }
    return { icon: "package", image: DEFAULT_PRODUCT_IMAGE };
  }

  function resolveProductImage(product) {
    const catName = getCategoryName(product ? product.categoryId : null);
    if (imageResolver && typeof imageResolver.resolveProductImage === "function") {
      return imageResolver.resolveProductImage(product, catName);
    }
    return DEFAULT_PRODUCT_IMAGE;
  }

  function mapCategory(raw) {
    const c = api.keysToCamel(raw);
    const vis = resolveCategoryVisual(c.categoryName);
    return {
      categoryId: Number(c.categoryId),
      categoryName: c.categoryName || "",
      description: c.description || "",
      icon: vis.icon,
      image: vis.image,
    };
  }

  function mapProduct(raw) {
    const p = api.keysToCamel(raw);
    const id = Number(p.productId);
    const stockVal = state.stockByProductId.has(id) ? state.stockByProductId.get(id) : null;
    const mapped = {
      productId: id,
      productName: p.productName || "",
      brand: p.brand || "",
      sku: p.sku || "",
      categoryId: Number(p.categoryId),
      costPrice: Number(p.costPrice || 0),
      sellingPrice: Number(p.sellingPrice || 0),
      unit: p.unit || "",
      isActive: p.isActive !== false,
      stockQuantity: stockVal,
    };
    mapped.image = resolveProductImage(mapped);
    return mapped;
  }

  function applyPermissionControls() {
    const addProdBtn = document.getElementById("openAddProductBtn");
    const addCatBtn = document.getElementById("openAddCategoryBtn");
    const drawerEditBtn = document.getElementById("prodDrawerEditBtn");
    const drawerDelBtn = document.getElementById("prodDrawerDeleteBtn");

    if (addProdBtn) addProdBtn.classList.toggle("d-none", !can("products.add_product"));
    if (addCatBtn) addCatBtn.classList.toggle("d-none", !can("products.add_category"));
    if (drawerEditBtn) drawerEditBtn.classList.toggle("d-none", !can("products.change_product"));
    if (drawerDelBtn) drawerDelBtn.classList.toggle("d-none", !can("products.delete_product"));
  }

  function renderStatistics() {
    const totalProducts = state.products.length;
    const activeProducts = state.products.filter((p) => p.isActive).length;
    const totalCategories = state.categories.length;

    animateCounter(document.getElementById("statTotalProducts"), totalProducts);
    animateCounter(document.getElementById("statActiveProducts"), activeProducts);
    animateCounter(document.getElementById("statTotalCategories"), totalCategories);

    const lowStockEl = document.getElementById("statLowStockProducts");
    const lowStockMeta = document.getElementById("statLowStockMeta");
    if (state.hasStockSummaryAccess) {
      const lowStockProducts = state.products.filter((p) => (p.stockQuantity ?? 0) < 10).length;
      animateCounter(lowStockEl, lowStockProducts);
      if (lowStockMeta) lowStockMeta.textContent = "Below 10 units";
    } else {
      if (lowStockEl) lowStockEl.textContent = "—";
      if (lowStockMeta) lowStockMeta.textContent = "Requires inventory access";
    }
  }

  function populateFilterDropdowns() {
    const catSelect = document.getElementById("prodCategoryFilter");
    if (catSelect) {
      const prev = catSelect.value;
      catSelect.innerHTML = ['<option value="">All Categories</option>']
        .concat(
          state.categories.map(
            (c) => `<option value="${c.categoryId}">${escapeHtml(c.categoryName)}</option>`
          )
        )
        .join("");
      catSelect.value = state.categories.some((c) => String(c.categoryId) === prev) ? prev : "";
      state.categoryFilter = catSelect.value;
    }

    const brandSelect = document.getElementById("prodBrandFilter");
    if (brandSelect) {
      const prevBrand = brandSelect.value;
      const brands = Array.from(
        new Set(state.products.map((p) => (p.brand || "").trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b));

      brandSelect.innerHTML = ['<option value="">All Brands</option>']
        .concat(brands.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`))
        .join("");
      brandSelect.value = brands.includes(prevBrand) ? prevBrand : "";
      state.brandFilter = brandSelect.value;
    }

    const pfCat = document.getElementById("pfCategory");
    if (pfCat) {
      pfCat.innerHTML = state.categories
        .map((c) => `<option value="${c.categoryId}">${escapeHtml(c.categoryName)}</option>`)
        .join("");
    }
  }

  function getFilteredAndSortedProducts() {
    const q = state.searchQuery.trim().toLowerCase();
    const list = state.products.filter((p) => {
      if (state.categoryFilter && Number(p.categoryId) !== Number(state.categoryFilter)) {
        return false;
      }
      if (state.brandFilter && (p.brand || "").trim() !== state.brandFilter) {
        return false;
      }
      if (q) {
        const hay = `${p.productName} ${p.sku} ${p.brand || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (state.sortBy) {
        case "name_desc":
          return b.productName.localeCompare(a.productName);
        case "price_asc":
          return a.sellingPrice - b.sellingPrice;
        case "price_desc":
          return b.sellingPrice - a.sellingPrice;
        case "stock_asc":
          return (a.stockQuantity ?? -1) - (b.stockQuantity ?? -1);
        case "stock_desc":
          return (b.stockQuantity ?? -1) - (a.stockQuantity ?? -1);
        case "name_asc":
        default:
          return a.productName.localeCompare(b.productName);
      }
    });

    return list;
  }

  function renderProductsGrid() {
    const grid = document.getElementById("prodGrid");
    const meta = document.getElementById("prodResultsMeta");
    const pageSummary = document.getElementById("prodPageSummary");
    const prevBtn = document.getElementById("prodPrevPageBtn");
    const nextBtn = document.getElementById("prodNextPageBtn");
    const pageBar = document.getElementById("prodPaginationBar");
    if (!grid) return;

    if (state.loading) {
      if (meta) meta.textContent = "Loading products from server...";
      if (pageBar) pageBar.classList.add("d-none");
      grid.innerHTML = `
        <div class="col-12">
          <div class="fm-card p-5 text-center text-muted">
            Loading catalog data...
          </div>
        </div>
      `;
      return;
    }

    if (state.loadError) {
      if (meta) meta.textContent = "Failed to load catalog.";
      if (pageBar) pageBar.classList.add("d-none");
      grid.innerHTML = `
        <div class="col-12">
          <div class="fm-card p-5 text-center">
            <div class="text-danger fw-semibold mb-2">${escapeHtml(state.loadError)}</div>
            <button type="button" class="btn btn-fm-primary btn-sm" id="retryCatalogBtn">Retry</button>
          </div>
        </div>
      `;
      document.getElementById("retryCatalogBtn")?.addEventListener("click", loadCatalogData);
      return;
    }

    const list = getFilteredAndSortedProducts();
    const totalPages = Math.max(1, Math.ceil(list.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;

    const start = (state.page - 1) * state.pageSize;
    const pageItems = list.slice(start, start + state.pageSize);

    if (meta) {
      meta.textContent = `Showing ${pageItems.length} of ${list.length} products`;
    }
    if (pageSummary) {
      pageSummary.textContent = `Page ${state.page} of ${totalPages}`;
    }
    if (prevBtn) prevBtn.disabled = state.page <= 1;
    if (nextBtn) nextBtn.disabled = state.page >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", list.length === 0);

    if (pageItems.length === 0) {
      grid.innerHTML = `
        <div class="col-12">
          <div class="fm-card p-5 text-center">
            <div class="text-muted mb-2">
              ${state.products.length === 0 ? "No products exist in the catalog yet." : "No products matched your current search or filters."}
            </div>
            ${
              state.products.length > 0
                ? '<button type="button" class="btn btn-fm-outline btn-sm" id="emptyResetProdBtn">Clear Filters</button>'
                : ""
            }
          </div>
        </div>
      `;
      document.getElementById("emptyResetProdBtn")?.addEventListener("click", resetProductFilters);
      return;
    }

    const allowEdit = can("products.change_product");
    const allowDelete = can("products.delete_product");

    grid.innerHTML = pageItems
      .map((p) => {
        const displayUnit = typeof formatUnit === "function" ? formatUnit(p.unit, p.stockQuantity) : p.unit;
        let stockBadge;
        if (p.stockQuantity === null) {
          stockBadge = `<span class="badge fm-badge-neutral">Unit: ${escapeHtml(displayUnit)}</span>`;
        } else if (p.stockQuantity <= 0) {
          stockBadge = '<span class="badge fm-badge-danger">Out (0)</span>';
        } else if (p.stockQuantity < 10) {
          stockBadge = `<span class="badge fm-badge-harvest">Low (${p.stockQuantity} ${escapeHtml(displayUnit)})</span>`;
        } else {
          stockBadge = `<span class="badge fm-badge-lime">${p.stockQuantity} ${escapeHtml(displayUnit)}</span>`;
        }

        const statusBadge = p.isActive
          ? '<span class="badge fm-badge-lime">Active</span>'
          : '<span class="badge fm-badge-muted">Inactive</span>';

        const editBtnHtml = allowEdit
          ? `<button type="button" class="btn btn-fm-outline" data-edit-product-id="${p.productId}" title="Edit product">
               <i data-lucide="pencil" class="fm-icon" aria-hidden="true"></i>
             </button>`
          : "";

        const deleteBtnHtml = allowDelete
          ? `<button type="button" class="btn btn-outline-danger" data-delete-product-id="${p.productId}" title="Delete product">
               <i data-lucide="trash-2" class="fm-icon" aria-hidden="true"></i>
             </button>`
          : "";

        return `
          <div class="col-sm-6 col-xl-4">
            <div class="fm-pos-product-card">
              <div class="fm-pos-img-wrap">
                <img
                  src="${escapeHtml(p.image || DEFAULT_PRODUCT_IMAGE)}"
                  alt="${escapeHtml(p.productName)}"
                  class="fm-pos-img"
                  loading="lazy"
                >
                <span class="fm-pos-img-sku">${escapeHtml(p.sku)}</span>
              </div>

              <div>
                <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                  <span class="small fw-semibold text-truncate" style="color: #86b39c;">${escapeHtml(getCategoryName(p.categoryId))}</span>
                  <div class="d-flex gap-1 flex-shrink-0">${statusBadge} ${stockBadge}</div>
                </div>
                <h3 class="h6 fw-bold mb-1 text-white">${escapeHtml(p.productName)}</h3>
                <div class="small text-muted">${escapeHtml(p.brand || "Generic Brand")}</div>
              </div>

              <div class="d-flex justify-content-between align-items-center small pt-2 border-top" style="border-color: rgba(52, 211, 153, 0.14) !important;">
                <div>
                  <span class="text-muted d-block" style="font-size: 0.72rem;">Cost: <span class="fm-tabular-nums">${escapeHtml(formatCurrency(p.costPrice))}</span></span>
                  <span class="fw-bold fs-6 text-success fm-tabular-nums">${escapeHtml(formatCurrency(p.sellingPrice))}</span>
                  <span class="text-muted">/ ${escapeHtml(displayUnit)}</span>
                </div>
                <div class="btn-group btn-group-sm" role="group" aria-label="Product actions">
                  <button type="button" class="btn btn-fm-outline" data-detail-product-id="${p.productId}" title="View details">
                    <i data-lucide="eye" class="fm-icon" aria-hidden="true"></i>
                  </button>
                  ${editBtnHtml}
                  ${deleteBtnHtml}
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    renderIcons();
  }

  function renderCategoriesGrid() {
    const grid = document.getElementById("catGrid");
    const meta = document.getElementById("catResultsMeta");
    if (!grid) return;

    if (state.loading) {
      if (meta) meta.textContent = "Loading categories...";
      grid.innerHTML = '<div class="col-12"><div class="fm-card p-5 text-center text-muted">Loading categories...</div></div>';
      return;
    }

    if (state.loadError) {
      if (meta) meta.textContent = "Failed to load categories.";
      grid.innerHTML = `<div class="col-12"><div class="fm-card p-5 text-center text-danger">${escapeHtml(state.loadError)}</div></div>`;
      return;
    }

    const q = state.categorySearch.trim().toLowerCase();
    const filtered = state.categories.filter((c) => {
      if (!q) return true;
      const hay = `${c.categoryName} ${c.description || ""}`.toLowerCase();
      return hay.includes(q);
    });

    if (meta) {
      meta.textContent = `Showing ${filtered.length} of ${state.categories.length} categories`;
    }

    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="col-12">
          <div class="fm-card p-5 text-center text-muted">
            ${state.categories.length === 0 ? "No categories have been created yet." : "No categories matched your search."}
          </div>
        </div>
      `;
      return;
    }

    const allowEditCat = can("products.change_category");
    const allowDelCat = can("products.delete_category");

    grid.innerHTML = filtered
      .map((cat) => {
        const count = state.products.filter((p) => Number(p.categoryId) === Number(cat.categoryId)).length;
        const editBtn = allowEditCat
          ? `<button type="button" class="btn btn-fm-outline btn-sm d-inline-flex align-items-center gap-1" data-edit-cat-id="${cat.categoryId}">
               <i data-lucide="pencil" class="fm-icon" aria-hidden="true"></i>
               <span>Edit</span>
             </button>`
          : "";
        const delBtn = allowDelCat
          ? `<button type="button" class="btn btn-outline-danger btn-sm d-inline-flex align-items-center gap-1" data-delete-cat-id="${cat.categoryId}">
               <i data-lucide="trash-2" class="fm-icon" aria-hidden="true"></i>
               <span>Delete</span>
             </button>`
          : "";
        const actionsFooter =
          editBtn || delBtn
            ? `<div class="d-flex justify-content-end gap-2 pt-2 border-top" style="border-color: rgba(52, 211, 153, 0.14) !important;">${editBtn}${delBtn}</div>`
            : "";

        return `
          <div class="col-sm-6 col-lg-4 col-xl-3">
            <div class="fm-cat-card">
              <div>
                <div class="d-flex align-items-start justify-content-between gap-2 mb-3">
                  <img
                    src="${escapeHtml(cat.image || DEFAULT_PRODUCT_IMAGE)}"
                    alt="${escapeHtml(cat.categoryName)}"
                    class="fm-cat-photo"
                    loading="lazy"
                  >
                  <span class="badge fm-badge-lime fm-tabular-nums">${count} product${count === 1 ? "" : "s"}</span>
                </div>
                <h3 class="h6 fw-bold mb-1 text-white">${escapeHtml(cat.categoryName)}</h3>
                <p class="small text-muted mb-0">${escapeHtml(cat.description || "No description provided.")}</p>
              </div>
              ${actionsFooter}
            </div>
          </div>
        `;
      })
      .join("");

    renderIcons();
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    const isProducts = tabName === "products";
    document.getElementById("tabBtnProducts").classList.toggle("active", isProducts);
    document.getElementById("tabBtnProducts").setAttribute("aria-selected", String(isProducts));
    document.getElementById("tabBtnCategories").classList.toggle("active", !isProducts);
    document.getElementById("tabBtnCategories").setAttribute("aria-selected", String(!isProducts));

    document.getElementById("tabProductsPanel").classList.toggle("d-none", !isProducts);
    document.getElementById("tabCategoriesPanel").classList.toggle("d-none", isProducts);
  }

  function resetProductFilters() {
    state.searchQuery = "";
    state.categoryFilter = "";
    state.brandFilter = "";
    state.sortBy = "name_asc";
    state.page = 1;

    const searchEl = document.getElementById("prodSearchInput");
    const catEl = document.getElementById("prodCategoryFilter");
    const brandEl = document.getElementById("prodBrandFilter");
    const sortEl = document.getElementById("prodSortSelect");

    if (searchEl) searchEl.value = "";
    if (catEl) catEl.value = "";
    if (brandEl) brandEl.value = "";
    if (sortEl) sortEl.value = "name_asc";

    renderProductsGrid();
  }

  function openProductDetails(productId) {
    const p = state.products.find((item) => item.productId === Number(productId));
    if (!p) return;
    state.inspectingProductId = p.productId;

    const marginPct =
      p.sellingPrice > 0
        ? (((p.sellingPrice - p.costPrice) / p.sellingPrice) * 100).toFixed(1)
        : "0.0";

    document.getElementById("prodDrawerSku").textContent = p.sku;
    document.getElementById("prodDrawerTitle").textContent = p.productName;
    document.getElementById("prodDrawerImg").src = p.image || DEFAULT_PRODUCT_IMAGE;
    document.getElementById("prodDrawerImg").alt = p.productName;
    document.getElementById("prodDrawerCategory").textContent = getCategoryName(p.categoryId);

    const statusEl = document.getElementById("prodDrawerStatus");
    statusEl.textContent = p.isActive ? "Active" : "Inactive";
    statusEl.className = p.isActive ? "badge fm-badge-lime" : "badge fm-badge-muted";

    const unitLabel = typeof formatUnit === "function" ? formatUnit(p.unit, p.stockQuantity) : p.unit;
    document.getElementById("prodDrawerBrand").textContent = p.brand || "—";
    document.getElementById("prodDrawerStock").textContent =
      p.stockQuantity === null ? `Unit: ${unitLabel} (stock restricted)` : `${p.stockQuantity} ${unitLabel}`;
    document.getElementById("prodDrawerCost").textContent = formatCurrency(p.costPrice);
    document.getElementById("prodDrawerPrice").textContent = formatCurrency(p.sellingPrice);
    document.getElementById("prodDrawerMargin").textContent = `${marginPct}%`;

    applyPermissionControls();

    const drawerEl = document.getElementById("prodDetailDrawer");
    if (drawerEl && window.bootstrap) {
      window.bootstrap.Offcanvas.getOrCreateInstance(drawerEl).show();
    }
  }

  function openProductModal(productId = null) {
    const isEdit = productId !== null;
    if (isEdit && !can("products.change_product")) {
      showToast("You do not have permission to edit products.", "danger");
      return;
    }
    if (!isEdit && !can("products.add_product")) {
      showToast("You do not have permission to add products.", "danger");
      return;
    }

    const modalEl = document.getElementById("prodFormModal");
    const errEl = document.getElementById("prodFormError");
    if (errEl) {
      errEl.classList.add("d-none");
      errEl.textContent = "";
    }

    populateFilterDropdowns();
    state.editingProductId = isEdit ? Number(productId) : null;

    const existing = isEdit
      ? state.products.find((p) => p.productId === state.editingProductId)
      : null;
    if (isEdit && !existing) return;

    document.getElementById("prodFormModalLabel").textContent = isEdit ? "Edit Product" : "Add Product";
    document.getElementById("prodFormSaveBtn").textContent = isEdit ? "Update Product" : "Save Product";

    const catGroup = document.getElementById("pfCategoryGroup");
    const catReadOnlyGroup = document.getElementById("pfCategoryReadOnlyGroup");
    const pfCatSelect = document.getElementById("pfCategory");
    const pfCatReadOnly = document.getElementById("pfCategoryReadOnly");

    if (catGroup) catGroup.classList.toggle("d-none", isEdit);
    if (catReadOnlyGroup) catReadOnlyGroup.classList.toggle("d-none", !isEdit);
    if (pfCatSelect) pfCatSelect.disabled = isEdit;

    document.getElementById("pfName").value = existing ? existing.productName : "";
    document.getElementById("pfSku").value = existing ? existing.sku : "";
    if (pfCatSelect) {
      pfCatSelect.value = existing
        ? String(existing.categoryId)
        : state.categories[0]
          ? String(state.categories[0].categoryId)
          : "";
    }
    if (pfCatReadOnly) {
      pfCatReadOnly.value = existing ? getCategoryName(existing.categoryId) : "";
    }
    document.getElementById("pfBrand").value = existing ? existing.brand || "" : "";
    document.getElementById("pfCost").value = existing ? String(existing.costPrice) : "";
    document.getElementById("pfPrice").value = existing ? String(existing.sellingPrice) : "";
    document.getElementById("pfUnit").value = existing ? existing.unit : "pack";

    const preview = document.getElementById("pfImagePreview");
    if (preview) {
      preview.src = existing
        ? existing.image
        : resolveProductImage({
            sku: "",
            productName: "",
            categoryId: state.categories[0] ? state.categories[0].categoryId : null,
          });
    }

    if (modalEl && window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
  }

  async function handleProductFormSubmit(event) {
    event.preventDefault();
    if (state.submitting) return;

    const errEl = document.getElementById("prodFormError");
    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove("d-none");
      }
    };
    if (errEl) errEl.classList.add("d-none");

    const name = document.getElementById("pfName").value.trim();
    const sku = document.getElementById("pfSku").value.trim();
    const categoryId = Number(document.getElementById("pfCategory").value);
    const brand = document.getElementById("pfBrand").value.trim();
    const costRaw = document.getElementById("pfCost").value.trim();
    const priceRaw = document.getElementById("pfPrice").value.trim();
    const costPrice = Number(costRaw);
    const sellingPrice = Number(priceRaw);
    const unit = document.getElementById("pfUnit").value.trim();
    const isEdit = state.editingProductId !== null;

    if (!name || !sku || !unit || (!isEdit && !categoryId)) {
      showErr("Please fill in Product Name, SKU, Category, and Unit.");
      return;
    }
    if (costRaw === "" || priceRaw === "" || Number.isNaN(costPrice) || costPrice < 0 || Number.isNaN(sellingPrice) || sellingPrice < 0) {
      showErr("Cost price and selling price must be valid non-negative numbers.");
      return;
    }

    const saveBtn = document.getElementById("prodFormSaveBtn");
    state.submitting = true;
    if (saveBtn) saveBtn.disabled = true;

    try {
      if (isEdit) {
        const payload = {
          product_name: name,
          brand: brand || null,
          sku,
          cost_price: costPrice.toFixed(2),
          selling_price: sellingPrice.toFixed(2),
          unit,
        };
        await api.put(`/products/update/${state.editingProductId}/`, payload, { silentErrors: true });
        showToast(`Updated "${name}".`, "success");
      } else {
        const payload = {
          product_name: name,
          brand: brand || null,
          sku,
          category_id: categoryId,
          cost_price: costPrice.toFixed(2),
          selling_price: sellingPrice.toFixed(2),
          unit,
        };
        await api.post("/products/create/", payload, { silentErrors: true });
        showToast(`Created "${name}".`, "success");
      }

      const modalEl = document.getElementById("prodFormModal");
      if (modalEl && window.bootstrap) {
        window.bootstrap.Modal.getOrCreateInstance(modalEl).hide();
      }

      await loadCatalogData();
    } catch (err) {
      const msg = err && err.message ? err.message : "Failed to save product.";
      showErr(msg);
      showToast(msg, "danger");
    } finally {
      state.submitting = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function handleDeleteProduct(productId) {
    if (!can("products.delete_product")) {
      showToast("You do not have permission to delete products.", "danger");
      return;
    }
    const prod = state.products.find((p) => p.productId === Number(productId));
    if (!prod) return;

    const ok = await confirmAction({
      title: "Delete Product",
      message: `Delete "${prod.productName}" (${prod.sku}) from the database?`,
      confirmText: "Delete Product",
      confirmVariant: "danger",
    });
    if (!ok) return;

    try {
      await api.del(`/products/delete/${prod.productId}/`);

      const drawerEl = document.getElementById("prodDetailDrawer");
      if (drawerEl && window.bootstrap && state.inspectingProductId === prod.productId) {
        const inst = window.bootstrap.Offcanvas.getInstance(drawerEl);
        if (inst) inst.hide();
      }
      if (state.inspectingProductId === prod.productId) {
        state.inspectingProductId = null;
      }

      showToast(`Deleted "${prod.productName}".`, "success");
      await loadCatalogData();
    } catch (err) {
      // api.del displays server error toast and prevents removal from UI
    }
  }

  function openCategoryModal(categoryId = null) {
    const isEdit = categoryId !== null;
    if (isEdit && !can("products.change_category")) {
      showToast("You do not have permission to edit categories.", "danger");
      return;
    }
    if (!isEdit && !can("products.add_category")) {
      showToast("You do not have permission to create categories.", "danger");
      return;
    }

    const modalEl = document.getElementById("catFormModal");
    const errEl = document.getElementById("catFormError");
    if (errEl) {
      errEl.classList.add("d-none");
      errEl.textContent = "";
    }

    state.editingCategoryId = isEdit ? Number(categoryId) : null;
    const existing = isEdit
      ? state.categories.find((c) => c.categoryId === state.editingCategoryId)
      : null;
    if (isEdit && !existing) return;

    document.getElementById("catFormModalLabel").textContent = isEdit ? "Edit Category" : "Add Category";
    document.getElementById("catFormSaveBtn").textContent = isEdit ? "Update Category" : "Save Category";

    document.getElementById("cfName").value = existing ? existing.categoryName : "";
    document.getElementById("cfDesc").value = existing ? existing.description || "" : "";

    if (modalEl && window.bootstrap) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
  }

  async function handleCategoryFormSubmit(event) {
    event.preventDefault();
    if (state.submitting) return;

    const errEl = document.getElementById("catFormError");
    const showErr = (msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove("d-none");
      }
    };
    if (errEl) errEl.classList.add("d-none");

    const name = document.getElementById("cfName").value.trim();
    const description = document.getElementById("cfDesc").value.trim();
    const isEdit = state.editingCategoryId !== null;

    if (!name) {
      showErr("Category name is required.");
      return;
    }

    const saveBtn = document.getElementById("catFormSaveBtn");
    state.submitting = true;
    if (saveBtn) saveBtn.disabled = true;

    try {
      const payload = {
        category_name: name,
        description: description || null,
      };
      if (isEdit) {
        await api.put(`/products/categories/update/${state.editingCategoryId}/`, payload, { silentErrors: true });
        showToast(`Updated category "${name}".`, "success");
      } else {
        await api.post("/products/categories/create/", payload, { silentErrors: true });
        showToast(`Created category "${name}".`, "success");
      }

      const modalEl = document.getElementById("catFormModal");
      if (modalEl && window.bootstrap) {
        window.bootstrap.Modal.getOrCreateInstance(modalEl).hide();
      }

      await loadCatalogData();
    } catch (err) {
      const msg = err && err.message ? err.message : "Failed to save category.";
      showErr(msg);
      showToast(msg, "danger");
    } finally {
      state.submitting = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function handleDeleteCategory(categoryId) {
    if (!can("products.delete_category")) {
      showToast("You do not have permission to delete categories.", "danger");
      return;
    }
    const cat = state.categories.find((c) => c.categoryId === Number(categoryId));
    if (!cat) return;

    const assignedCount = state.products.filter(
      (p) => Number(p.categoryId) === Number(cat.categoryId)
    ).length;

    const assocNote = assignedCount > 0
      ? ` Currently ${assignedCount} product(s) belong to this category.`
      : "";

    const ok = await confirmAction({
      title: "Delete Category",
      message: `Delete category "${cat.categoryName}"?${assocNote}`,
      confirmText: "Delete Category",
      confirmVariant: "danger",
    });
    if (!ok) return;

    try {
      await api.del(`/products/categories/delete/${cat.categoryId}/`);
      showToast(`Deleted category "${cat.categoryName}".`, "success");
      await loadCatalogData();
    } catch (err) {
      // Backend FK constraint error or permission error is surfaced cleanly via api.del
    }
  }

  async function loadCatalogData() {
    state.loading = true;
    state.loadError = null;
    renderProductsGrid();
    renderCategoriesGrid();

    try {
      const stockAllowed = can("products.view_inventorybatch");
      state.hasStockSummaryAccess = stockAllowed;

      const requests = [
        api.get("/products/", { silentErrors: true }),
        api.get("/products/categories/", { silentErrors: true }),
      ];
      if (stockAllowed) {
        requests.push(api.get("/products/inventory/stock-summary/", { silentErrors: true }));
      }

      const [prodResp, catResp, stockResp] = await Promise.all(requests);

      state.stockByProductId = new Map();
      if (stockResp && Array.isArray(stockResp.stock_summary)) {
        stockResp.stock_summary.forEach((row) => {
          state.stockByProductId.set(Number(row.product_id), Number(row.total_stock || 0));
        });
      }

      state.categories = Array.isArray(catResp?.categories)
        ? catResp.categories.map(mapCategory)
        : [];

      state.products = Array.isArray(prodResp?.products)
        ? prodResp.products.map(mapProduct)
        : [];

      state.loading = false;
      state.loadError = null;
    } catch (err) {
      state.loading = false;
      state.loadError = err && err.message ? err.message : "Failed to load catalog from Django API.";
      showToast(state.loadError, "danger");
    }

    applyPermissionControls();
    populateFilterDropdowns();
    renderStatistics();
    renderProductsGrid();
    renderCategoriesGrid();
  }

  function bindEvents() {
    document.querySelectorAll("[data-tab-target]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-tab-target")));
    });

    document.getElementById("openAddProductBtn")?.addEventListener("click", () => openProductModal(null));
    document.getElementById("openAddCategoryBtn")?.addEventListener("click", () => openCategoryModal(null));

    document.getElementById("prodSearchInput")?.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      state.page = 1;
      renderProductsGrid();
    });
    document.getElementById("prodCategoryFilter")?.addEventListener("change", (e) => {
      state.categoryFilter = e.target.value;
      state.page = 1;
      renderProductsGrid();
    });
    document.getElementById("prodBrandFilter")?.addEventListener("change", (e) => {
      state.brandFilter = e.target.value;
      state.page = 1;
      renderProductsGrid();
    });
    document.getElementById("prodSortSelect")?.addEventListener("change", (e) => {
      state.sortBy = e.target.value;
      state.page = 1;
      renderProductsGrid();
    });
    document.getElementById("prodPageSizeSelect")?.addEventListener("change", (e) => {
      state.pageSize = Number(e.target.value) || 6;
      state.page = 1;
      renderProductsGrid();
    });
    document.getElementById("prodResetFiltersBtn")?.addEventListener("click", resetProductFilters);

    document.getElementById("prodPrevPageBtn")?.addEventListener("click", () => {
      if (state.page > 1) {
        state.page -= 1;
        renderProductsGrid();
      }
    });
    document.getElementById("prodNextPageBtn")?.addEventListener("click", () => {
      state.page += 1;
      renderProductsGrid();
    });

    document.getElementById("prodGrid")?.addEventListener("click", (e) => {
      const detBtn = e.target.closest("[data-detail-product-id]");
      if (detBtn) {
        openProductDetails(detBtn.getAttribute("data-detail-product-id"));
        return;
      }
      const editBtn = e.target.closest("[data-edit-product-id]");
      if (editBtn) {
        openProductModal(editBtn.getAttribute("data-edit-product-id"));
        return;
      }
      const delBtn = e.target.closest("[data-delete-product-id]");
      if (delBtn) {
        handleDeleteProduct(delBtn.getAttribute("data-delete-product-id"));
      }
    });

    document.getElementById("catSearchInput")?.addEventListener("input", (e) => {
      state.categorySearch = e.target.value;
      renderCategoriesGrid();
    });

    document.getElementById("catGrid")?.addEventListener("click", (e) => {
      const editBtn = e.target.closest("[data-edit-cat-id]");
      if (editBtn) {
        openCategoryModal(editBtn.getAttribute("data-edit-cat-id"));
        return;
      }
      const delBtn = e.target.closest("[data-delete-cat-id]");
      if (delBtn) {
        handleDeleteCategory(delBtn.getAttribute("data-delete-cat-id"));
      }
    });

    const refreshFormImagePreview = () => {
      const previewEl = document.getElementById("pfImagePreview");
      if (!previewEl) return;
      const existing = state.editingProductId !== null
        ? state.products.find((p) => p.productId === state.editingProductId)
        : null;
      const catId = existing
        ? existing.categoryId
        : Number(document.getElementById("pfCategory")?.value || 0);
      previewEl.src = resolveProductImage({
        sku: document.getElementById("pfSku")?.value || "",
        productName: document.getElementById("pfName")?.value || "",
        brand: document.getElementById("pfBrand")?.value || "",
        categoryId: catId || null,
      });
    };

    ["pfName", "pfBrand", "pfSku"].forEach((id) => {
      document.getElementById(id)?.addEventListener("input", refreshFormImagePreview);
    });
    document.getElementById("pfCategory")?.addEventListener("change", refreshFormImagePreview);

    document.getElementById("prodForm")?.addEventListener("submit", handleProductFormSubmit);
    document.getElementById("catForm")?.addEventListener("submit", handleCategoryFormSubmit);

    document.getElementById("prodDrawerEditBtn")?.addEventListener("click", () => {
      if (!state.inspectingProductId) return;
      const drawerEl = document.getElementById("prodDetailDrawer");
      if (drawerEl && window.bootstrap) {
        const inst = window.bootstrap.Offcanvas.getInstance(drawerEl);
        if (inst) inst.hide();
      }
      openProductModal(state.inspectingProductId);
    });

    document.getElementById("prodDrawerDeleteBtn")?.addEventListener("click", () => {
      if (state.inspectingProductId) {
        handleDeleteProduct(state.inspectingProductId);
      }
    });
  }

  let initialized = false;
  function bootstrapWithUser(user) {
    if (initialized) return;
    initialized = true;
    state.user = user;

    const initialQ = new URLSearchParams(window.location.search).get("q");
    if (initialQ) {
      state.searchQuery = initialQ.trim();
      const searchEl = document.getElementById("prodSearchInput");
      if (searchEl) searchEl.value = state.searchQuery;
    }

    applyPermissionControls();
    bindEvents();
    loadCatalogData();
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
