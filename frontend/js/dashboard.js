/**
 * Fresh Mart Dashboard Page Controller (Django API Integration)
 * Connects permitted live endpoints via window.FreshMartApi with resilient partial-failure handling.
 */
(function (window, document) {
  "use strict";

  const {
    escapeHtml,
    formatCurrency,
    formatUnit,
    formatDate,
    formatDateTime,
    animateCounter,
    renderIcons,
    showToast,
  } = window.FreshMartUtils;

  const api = window.FreshMartApi;
  const imageResolver = window.FreshMartProductImages;
  const DEFAULT_PRODUCT_IMAGE =
    (imageResolver && imageResolver.DEFAULT_FALLBACK_IMAGE) || "images/products/grocery-fallback.webp";

  const CATEGORY_CHART_COLORS = [
    "#10b981",
    "#34d399",
    "#84cc16",
    "#14b8a6",
    "#fbbf24",
    "#38bdf8",
  ];

  const state = {
    user: null,
    loading: true,
    period: "today",
    orderSearch: "",
    orderStatus: "",
    alertType: "",

    orders: [],
    products: [],
    categories: [],
    purchases: [],
    lowStockItems: [],
    lowStockCount: 0,
    expiryAlerts: {
      expiredCount: 0,
      expiringSoonCount: 0,
      expiredBatches: [],
      expiringSoonBatches: [],
    },
    customersCount: 0,
    suppliersCount: 0,

    errors: {
      orders: null,
      products: null,
      categories: null,
      purchases: null,
      lowStock: null,
      expiry: null,
    },
  };

  function can(perm) {
    return api && api.auth ? api.auth.hasPermission(state.user, perm) : false;
  }

  function localIsoDate(dt = new Date()) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function getPeriodMeta() {
    const now = new Date();
    const todayStr = localIsoDate(now);
    if (state.period === "week") {
      const startDt = new Date(now);
      startDt.setDate(startDt.getDate() - 6);
      return { key: "week", label: "Last 7 Days", startDate: localIsoDate(startDt), endDate: todayStr };
    }
    if (state.period === "month") {
      const monthStart = `${todayStr.slice(0, 7)}-01`;
      return { key: "month", label: "This Month", startDate: monthStart, endDate: todayStr };
    }
    if (state.period === "all") {
      return { key: "all", label: "All Time", startDate: "", endDate: "" };
    }
    return { key: "today", label: "Today", startDate: todayStr, endDate: todayStr };
  }

  function inPeriod(isoDateStr) {
    const p = getPeriodMeta();
    if (!p.startDate && !p.endDate) return true;
    const day = String(isoDateStr || "").slice(0, 10);
    if (!day) return false;
    if (p.startDate && day < p.startDate) return false;
    if (p.endDate && day > p.endDate) return false;
    return true;
  }

  function mapOrder(raw) {
    const o = api.keysToCamel(raw);
    return {
      orderId: Number(o.orderId),
      orderNumber: o.orderNumber || `ORD-${o.orderId}`,
      customerName: o.customerName || "Walk-in Customer",
      orderDate: o.orderDate || "",
      totalAmount: Number(o.totalAmount || 0),
      paymentMethod: o.paymentMethod || "—",
      paymentStatus: o.paymentStatus || "Pending",
      orderStatus: o.orderStatus || "Pending",
      items: Array.isArray(o.items)
        ? o.items.map((i) => ({
            productId: Number(i.productId),
            quantity: Number(i.quantity || 0),
            subtotal: Number(i.subtotal || Number(i.quantity || 0) * Number(i.unitPrice || 0)),
          }))
        : [],
    };
  }

  function mapPurchase(raw) {
    const p = api.keysToCamel(raw);
    return {
      purchaseId: Number(p.purchaseId),
      purchaseStatus: p.purchaseStatus || "Pending",
      totalAmount: Number(p.totalAmount || 0),
    };
  }

  function applyQuickActionPermissions() {
    document.getElementById("qaPosCol")?.classList.toggle("d-none", !can("products.add_order"));
    document.getElementById("qaInvCol")?.classList.toggle("d-none", !can("products.view_inventorybatch"));
    document.getElementById("qaProdCol")?.classList.toggle("d-none", !can("products.view_product"));
    document.getElementById("qaAlertsCol")?.classList.toggle("d-none", !can("products.view_inventorybatch"));
  }

  function setRestrictedCard(valueId, metaId, message) {
    const v = document.getElementById(valueId);
    const m = document.getElementById(metaId);
    if (v) v.textContent = "Restricted";
    if (m) m.textContent = message;
  }

  function setErrorCard(valueId, metaId, message) {
    const v = document.getElementById(valueId);
    const m = document.getElementById(metaId);
    if (v) v.textContent = "Error";
    if (m) m.textContent = message || "Failed to load";
  }

  function renderKpis() {
    const period = getPeriodMeta();
    const periodLabel = document.getElementById("kpiPeriodLabel");
    if (periodLabel) periodLabel.textContent = period.label;

    // 1 & 2. Sales & Orders
    if (!can("products.view_order")) {
      setRestrictedCard("kpiRevenue", "kpiRevenueMeta", "Requires view_order permission");
      setRestrictedCard("kpiOrders", "kpiOrdersMeta", "Requires view_order permission");
    } else if (state.errors.orders) {
      setErrorCard("kpiRevenue", "kpiRevenueMeta", state.errors.orders);
      setErrorCard("kpiOrders", "kpiOrdersMeta", state.errors.orders);
    } else {
      const periodOrders = state.orders.filter((o) => inPeriod(o.orderDate));
      const activeOrders = periodOrders.filter((o) => o.orderStatus !== "Cancelled");
      const cancelledCount = periodOrders.length - activeOrders.length;
      const totalSales = activeOrders.reduce((s, o) => s + o.totalAmount, 0);
      const paidSales = activeOrders
        .filter((o) => o.paymentStatus === "Paid")
        .reduce((s, o) => s + o.totalAmount, 0);
      const unpaidSales = totalSales - paidSales;

      animateCounter(document.getElementById("kpiRevenue"), totalSales, formatCurrency);
      document.getElementById("kpiRevenueMeta").textContent =
        activeOrders.length === 0
          ? "No active sales in period"
          : `Paid: ${formatCurrency(paidSales)} • Unpaid: ${formatCurrency(unpaidSales)}`;

      animateCounter(document.getElementById("kpiOrders"), activeOrders.length);
      document.getElementById("kpiOrdersMeta").textContent = `${cancelledCount} cancelled in ${period.label.toLowerCase()}`;
    }

    // 3. Active Products
    if (!can("products.view_product")) {
      setRestrictedCard("kpiProducts", "kpiProductsMeta", "Requires view_product permission");
    } else if (state.errors.products) {
      setErrorCard("kpiProducts", "kpiProductsMeta", state.errors.products);
    } else {
      const activeCount = state.products.filter((p) => p.isActive).length;
      animateCounter(document.getElementById("kpiProducts"), activeCount);
      const catPart = can("products.view_category") && !state.errors.categories
        ? `${state.categories.length} categories`
        : `${state.products.length} total SKUs`;
      const custPart = can("products.view_customer") ? ` • ${state.customersCount} customers` : "";
      document.getElementById("kpiProductsMeta").textContent = `${catPart}${custPart}`;
    }

    // 4 & 5. Low Stock & Expiry Alerts
    if (!can("products.view_inventorybatch")) {
      setRestrictedCard("kpiLowStock", "kpiLowStockMeta", "Requires inventory access");
      setRestrictedCard("kpiExpiry", "kpiExpiryMeta", "Requires inventory access");
    } else {
      if (state.errors.lowStock) {
        setErrorCard("kpiLowStock", "kpiLowStockMeta", state.errors.lowStock);
      } else {
        animateCounter(document.getElementById("kpiLowStock"), state.lowStockCount);
        const outCount = state.lowStockItems.filter((i) => Number(i.current_stock ?? i.currentStock ?? 0) <= 0).length;
        document.getElementById("kpiLowStockMeta").textContent = `${outCount} out of stock (<10 threshold)`;
      }

      if (state.errors.expiry) {
        setErrorCard("kpiExpiry", "kpiExpiryMeta", state.errors.expiry);
      } else {
        const expTotal = state.expiryAlerts.expiredCount + state.expiryAlerts.expiringSoonCount;
        animateCounter(document.getElementById("kpiExpiry"), expTotal);
        document.getElementById("kpiExpiryMeta").textContent =
          `${state.expiryAlerts.expiredCount} expired • ${state.expiryAlerts.expiringSoonCount} <=30d`;
      }
    }

    // 6. Pending Purchases & Total Expenditure
    if (!can("products.view_purchase")) {
      setRestrictedCard("kpiPurchases", "kpiPurchasesMeta", "Requires view_purchase permission");
    } else if (state.errors.purchases) {
      setErrorCard("kpiPurchases", "kpiPurchasesMeta", state.errors.purchases);
    } else {
      const pendingCount = state.purchases.filter((p) => p.purchaseStatus === "Pending").length;
      const nonCancelled = state.purchases.filter((p) => p.purchaseStatus !== "Cancelled");
      const totalExp = nonCancelled.reduce((s, p) => s + p.totalAmount, 0);
      animateCounter(document.getElementById("kpiPurchases"), pendingCount);
      document.getElementById("kpiPurchasesMeta").textContent =
        `Spend: ${formatCurrency(totalExp)} (${nonCancelled.length} active POs)`;
    }
  }

  function renderSalesChart() {
    const svg = document.getElementById("salesTrendSvg");
    const subtitleEl = document.getElementById("salesChartSubtitle");
    const peakEl = document.getElementById("chartPeakValue");
    const avgEl = document.getElementById("chartAvgValue");
    const tooltip = document.getElementById("salesChartTooltip");
    const wrap = document.getElementById("salesTrendChartWrap");
    if (!svg) return;

    const period = getPeriodMeta();
    if (subtitleEl) {
      subtitleEl.textContent = `Daily Revenue Trend (${period.label}, excl. cancelled)`;
    }

    if (!can("products.view_order")) {
      if (peakEl) peakEl.textContent = "—";
      if (avgEl) avgEl.textContent = "—";
      svg.innerHTML = '<text x="340" y="118" text-anchor="middle" fill="#64748b" font-size="13">Sales chart requires products.view_order permission.</text>';
      return;
    }

    if (state.loading) {
      svg.innerHTML = '<text x="340" y="118" text-anchor="middle" fill="#64748b" font-size="13">Loading sales trend...</text>';
      return;
    }

    if (state.errors.orders) {
      svg.innerHTML = `<text x="340" y="118" text-anchor="middle" fill="#dc2626" font-size="13">${escapeHtml(state.errors.orders)}</text>`;
      return;
    }

    const dayMap = new Map();
    state.orders
      .filter((o) => o.orderStatus !== "Cancelled" && inPeriod(o.orderDate))
      .forEach((o) => {
        const day = String(o.orderDate || "").slice(0, 10);
        if (!day) return;
        dayMap.set(day, (dayMap.get(day) || 0) + o.totalAmount);
      });

    const points = Array.from(dayMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, val]) => ({ label: formatDate(day), value: Math.round(val * 100) / 100 }));

    if (points.length === 0) {
      if (peakEl) peakEl.textContent = formatCurrency(0);
      if (avgEl) avgEl.textContent = formatCurrency(0);
      if (tooltip) tooltip.classList.remove("is-visible");
      svg.innerHTML = `<text x="340" y="118" text-anchor="middle" fill="#64748b" font-size="13">No non-cancelled orders in ${escapeHtml(period.label)}.</text>`;
      return;
    }

    const values = points.map((pt) => pt.value);
    const maxVal = Math.max(...values);
    const minVal = 0;
    const avgVal = values.reduce((a, b) => a + b, 0) / values.length;

    if (peakEl) peakEl.textContent = formatCurrency(maxVal);
    if (avgEl) avgEl.textContent = formatCurrency(avgVal);

    const width = 680;
    const height = 230;
    const padLeft = 56;
    const padRight = 20;
    const padTop = 18;
    const padBottom = 34;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const yCeiling = Math.ceil((maxVal * 1.15) / 500) * 500 || 500;

    const coords = points.map((pt, idx) => {
      const x =
        points.length === 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (points.length - 1)) * plotW;
      const ratio = (pt.value - minVal) / (yCeiling - minVal || 1);
      const y = padTop + plotH - ratio * plotH;
      return { x, y, label: pt.label, value: pt.value };
    });

    let gridHtml = "";
    for (let i = 0; i <= 4; i += 1) {
      const ratio = i / 4;
      const y = padTop + plotH - ratio * plotH;
      const val = Math.round(minVal + ratio * (yCeiling - minVal));
      const yLabel = val >= 1000 ? `₹${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : `₹${val}`;
      gridHtml += `
        <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="rgba(52, 211, 153, 0.14)" stroke-dasharray="3 3" />
        <text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#86b39c" font-size="11">${escapeHtml(yLabel)}</text>
      `;
    }

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(" ");

    const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(padTop + plotH).toFixed(1)} L${coords[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;

    const xLabelsHtml = coords
      .map(
        (c) => `<text x="${c.x.toFixed(1)}" y="${height - 8}" text-anchor="middle" fill="#86b39c" font-size="11">${escapeHtml(c.label)}</text>`
      )
      .join("");

    const pointsHtml = coords
      .map(
        (c, idx) => `
        <circle
          cx="${c.x.toFixed(1)}"
          cy="${c.y.toFixed(1)}"
          r="5"
          fill="#071911"
          stroke="${idx === coords.length - 1 ? "#fbbf24" : "#34d399"}"
          stroke-width="2.5"
          class="fm-chart-point"
          data-point-idx="${idx}"
          tabindex="0"
          aria-label="${escapeHtml(c.label)}: ${escapeHtml(formatCurrency(c.value))}"
        />
      `
      )
      .join("");

    svg.innerHTML = `
      <defs>
        <linearGradient id="fmAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#10b981" stop-opacity="0.38" />
          <stop offset="60%" stop-color="#34d399" stop-opacity="0.14" />
          <stop offset="100%" stop-color="#10b981" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      ${gridHtml}
      <path d="${areaPath}" fill="url(#fmAreaGrad)" />
      <path d="${linePath}" fill="none" stroke="#10b981" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />
      ${xLabelsHtml}
      ${pointsHtml}
    `;

    if (tooltip && wrap && typeof svg.querySelectorAll === "function") {
      const showTip = (circle) => {
        const idx = Number(circle.getAttribute("data-point-idx"));
        const pt = coords[idx];
        if (!pt) return;
        const rect = typeof svg.getBoundingClientRect === "function"
          ? svg.getBoundingClientRect()
          : { width, height };
        tooltip.textContent = `${pt.label}: ${formatCurrency(pt.value)}`;
        tooltip.style.left = `${(pt.x / width) * (rect.width || width)}px`;
        tooltip.style.top = `${(pt.y / height) * (rect.height || height)}px`;
        tooltip.classList.add("is-visible");
        circle.setAttribute("r", "7");
      };

      const hideTip = (circle) => {
        tooltip.classList.remove("is-visible");
        if (circle) circle.setAttribute("r", "5");
      };

      svg.querySelectorAll(".fm-chart-point").forEach((circle) => {
        circle.addEventListener("mouseenter", () => showTip(circle));
        circle.addEventListener("focus", () => showTip(circle));
        circle.addEventListener("mouseleave", () => hideTip(circle));
        circle.addEventListener("blur", () => hideTip(circle));
      });
    }
  }

  function renderCategoryDoughnut(svg, entries, totalRev) {
    if (!svg) return;
    if (!entries || entries.length === 0 || totalRev <= 0) {
      svg.innerHTML = `
        <circle cx="90" cy="90" r="64" fill="none" stroke="rgba(52, 211, 153, 0.16)" stroke-width="20" />
        <text x="90" y="87" text-anchor="middle" fill="#86b39c" font-size="11">Total Sales</text>
        <text x="90" y="105" text-anchor="middle" fill="#ecfdf5" font-size="13" font-weight="700">₹0.00</text>
      `;
      return;
    }

    const r = 64;
    const cx = 90;
    const cy = 90;
    const circumference = 2 * Math.PI * r;
    let offset = 0;

    const segments = entries.map((cat, idx) => {
      const frac = Math.max(0.01, cat.sales / totalRev);
      const dashLen = frac * circumference;
      const seg = `
        <circle
          cx="${cx}"
          cy="${cy}"
          r="${r}"
          fill="none"
          stroke="${CATEGORY_CHART_COLORS[idx % CATEGORY_CHART_COLORS.length]}"
          stroke-width="22"
          stroke-dasharray="${dashLen.toFixed(2)} ${circumference.toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})"
        />
      `;
      offset += dashLen;
      return seg;
    }).join("");

    const compactTotal = totalRev >= 1000
      ? `₹${(totalRev / 1000).toFixed(1)}k`
      : formatCurrency(totalRev);

    svg.innerHTML = `
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(52, 211, 153, 0.1)" stroke-width="22" />
      ${segments}
      <text x="${cx}" y="84" text-anchor="middle" fill="#86b39c" font-size="10">Category Sum</text>
      <text x="${cx}" y="103" text-anchor="middle" fill="#ffffff" font-size="14" font-weight="700">${escapeHtml(compactTotal)}</text>
    `;
  }

  function renderCategoryBreakdown() {
    const container = document.getElementById("categoryBreakdownList");
    const doughnutSvg = document.getElementById("categoryDoughnutSvg");
    const badge = document.getElementById("categoryBreakdownBadge");
    if (!container) return;

    const period = getPeriodMeta();
    if (badge) badge.textContent = period.label;

    if (!can("products.view_order") || !can("products.view_product")) {
      renderCategoryDoughnut(doughnutSvg, [], 0);
      container.innerHTML = '<div class="small text-muted text-center py-3">Category sales mix requires view_order and view_product permissions.</div>';
      return;
    }
    if (state.loading) {
      renderCategoryDoughnut(doughnutSvg, [], 0);
      container.innerHTML = '<div class="small text-muted text-center py-3">Loading category mix...</div>';
      return;
    }
    if (state.errors.orders || state.errors.products) {
      renderCategoryDoughnut(doughnutSvg, [], 0);
      container.innerHTML = '<div class="small text-danger text-center py-3">Unable to compute category breakdown due to API error.</div>';
      return;
    }

    const prodMap = new Map(state.products.map((p) => [p.productId, p]));
    const catMap = new Map(state.categories.map((c) => [c.categoryId, c.categoryName]));
    const totalsByCat = new Map();
    let totalRev = 0;

    state.orders
      .filter((o) => o.orderStatus !== "Cancelled" && inPeriod(o.orderDate))
      .forEach((o) => {
        (o.items || []).forEach((item) => {
          const prod = prodMap.get(item.productId);
          const catName = prod && prod.categoryId
            ? catMap.get(prod.categoryId) || `Category #${prod.categoryId}`
            : "Uncategorized";
          const val = Number(item.subtotal || 0);
          totalsByCat.set(catName, (totalsByCat.get(catName) || 0) + val);
          totalRev += val;
        });
      });

    const entries = Array.from(totalsByCat.entries())
      .map(([name, sales]) => ({
        name,
        sales: Math.round(sales * 100) / 100,
        share: totalRev > 0 ? Math.round((sales / totalRev) * 100) : 0,
      }))
      .sort((a, b) => b.sales - a.sales)
      .slice(0, 6);

    renderCategoryDoughnut(doughnutSvg, entries, totalRev);

    if (entries.length === 0) {
      container.innerHTML = `<div class="small text-muted text-center py-2">No category sales recorded in ${escapeHtml(period.label)}.</div>`;
      return;
    }

    container.innerHTML = entries
      .map(
        (cat, idx) => `
        <div class="d-flex align-items-center justify-content-between gap-2 small py-1 border-bottom" style="border-color: rgba(52, 211, 153, 0.1) !important;">
          <span class="d-inline-flex align-items-center gap-2 text-truncate">
            <span style="inline-size: 9px; block-size: 9px; border-radius: 50%; background-color: ${CATEGORY_CHART_COLORS[idx % CATEGORY_CHART_COLORS.length]}; flex-shrink: 0;"></span>
            <span class="text-truncate fw-medium">${escapeHtml(cat.name)}</span>
          </span>
          <span class="fm-tabular-nums text-nowrap">
            <strong class="text-success">${escapeHtml(formatCurrency(cat.sales))}</strong>
            <span class="text-muted ms-1">(${cat.share}%)</span>
          </span>
        </div>
      `
      )
      .join("");
  }

  function renderTopSellingProducts() {
    const listEl = document.getElementById("topSellingProductsList");
    const periodBadge = document.getElementById("topProductsPeriodBadge");
    if (!listEl) return;

    const period = getPeriodMeta();
    if (periodBadge) periodBadge.textContent = period.label;

    if (!can("products.view_order") || !can("products.view_product")) {
      listEl.innerHTML = '<div class="small text-muted text-center py-4">Top products require view_order and view_product permissions.</div>';
      return;
    }
    if (state.loading) {
      listEl.innerHTML = '<div class="small text-muted text-center py-4">Loading top products...</div>';
      return;
    }
    if (state.errors.orders || state.errors.products) {
      listEl.innerHTML = '<div class="small text-danger text-center py-4">Unable to compute top selling products.</div>';
      return;
    }

    const prodMap = new Map(state.products.map((p) => [p.productId, p]));
    const catMap = new Map(state.categories.map((c) => [c.categoryId, c.categoryName]));
    const agg = new Map();

    state.orders
      .filter((o) => o.orderStatus !== "Cancelled" && inPeriod(o.orderDate))
      .forEach((o) => {
        (o.items || []).forEach((item) => {
          const cur = agg.get(item.productId) || { productId: item.productId, units: 0, revenue: 0 };
          cur.units += Number(item.quantity || 0);
          cur.revenue += Number(item.subtotal || 0);
          agg.set(item.productId, cur);
        });
      });

    const topItems = Array.from(agg.values())
      .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
      .slice(0, 6);

    if (topItems.length === 0) {
      listEl.innerHTML = `<div class="small text-muted text-center py-4">No product sales in ${escapeHtml(period.label)}.</div>`;
      return;
    }

    listEl.innerHTML = topItems
      .map((entry) => {
        const prod = prodMap.get(entry.productId) || {
          productId: entry.productId,
          productName: `Product #${entry.productId}`,
          sku: "",
          categoryId: null,
          unit: "pcs",
        };
        const catName = prod.categoryId ? catMap.get(prod.categoryId) || "" : "";
        const imgSrc =
          imageResolver && typeof imageResolver.resolveProductImage === "function"
            ? imageResolver.resolveProductImage(prod, catName)
            : DEFAULT_PRODUCT_IMAGE;
        const unitLabel = typeof formatUnit === "function" ? formatUnit(prod.unit, entry.units) : prod.unit;

        return `
          <div class="d-flex align-items-center justify-content-between gap-2 p-2 rounded-3 border" style="background-color: rgba(6, 20, 14, 0.62);">
            <div class="d-flex align-items-center gap-2 min-w-0">
              <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(prod.productName)}" class="fm-mini-thumb" loading="lazy">
              <div class="min-w-0">
                <div class="fw-semibold small text-white text-truncate">${escapeHtml(prod.productName)}</div>
                <div class="small text-muted fm-tabular-nums" style="font-size: 0.72rem;">
                  ${entry.units} ${escapeHtml(unitLabel)} sold
                </div>
              </div>
            </div>
            <span class="fw-bold small text-success fm-tabular-nums text-nowrap">${escapeHtml(formatCurrency(entry.revenue))}</span>
          </div>
        `;
      })
      .join("");
  }

  function renderRecentOrders() {
    const tbody = document.getElementById("recentOrdersTableBody");
    if (!tbody) return;

    if (!can("products.view_order")) {
      tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-4">Recent orders require products.view_order permission.</td></tr>';
      return;
    }
    if (state.loading) {
      tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-4">Loading recent orders...</td></tr>';
      return;
    }
    if (state.errors.orders) {
      tbody.innerHTML = `<tr><td colspan="4" class="text-center text-danger py-4">${escapeHtml(state.errors.orders)}</td></tr>`;
      return;
    }

    const q = state.orderSearch.trim().toLowerCase();
    const filtered = state.orders
      .filter((order) => {
        if (state.orderStatus && order.orderStatus !== state.orderStatus) return false;
        if (q) {
          const hay = `${order.orderNumber} ${order.customerName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .slice(0, 8);

    if (filtered.length === 0) {
      const msg = state.orders.length === 0
        ? "No orders exist in the database yet."
        : "No matching orders found.";
      tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-4">${escapeHtml(msg)}</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((order) => {
        const itemsCount = (order.items || []).reduce((s, i) => s + Number(i.quantity || 0), 0);
        const statusCls =
          order.orderStatus === "Completed"
            ? "fm-badge-lime"
            : order.orderStatus === "Cancelled"
              ? "fm-badge-danger"
              : "fm-badge-harvest";

        return `
          <tr>
            <td>
              <div class="fw-semibold fm-tabular-nums text-truncate" style="max-width: 118px;" title="${escapeHtml(order.orderNumber)}">${escapeHtml(order.orderNumber)}</div>
              <div class="small text-muted">${escapeHtml(formatDateTime(order.orderDate))}</div>
            </td>
            <td>
              <div>${escapeHtml(order.customerName)}</div>
              <div class="small text-muted">${itemsCount} item(s) &bull; ${escapeHtml(order.paymentMethod)}</div>
            </td>
            <td><span class="badge ${statusCls}">${escapeHtml(order.orderStatus)}</span></td>
            <td class="text-end fw-semibold text-success fm-tabular-nums">${escapeHtml(formatCurrency(order.totalAmount))}</td>
          </tr>
        `;
      })
      .join("");
  }

  function renderAlerts() {
    const tbody = document.getElementById("alertsTableBody");
    if (!tbody) return;

    if (!can("products.view_inventorybatch")) {
      tbody.innerHTML = '<tr><td colspan="3" class="text-center text-muted py-4">Stock &amp; expiry alerts require products.view_inventorybatch permission.</td></tr>';
      return;
    }
    if (state.loading) {
      tbody.innerHTML = '<tr><td colspan="3" class="text-center text-muted py-4">Loading alerts...</td></tr>';
      return;
    }
    if (state.errors.lowStock && state.errors.expiry) {
      tbody.innerHTML = '<tr><td colspan="3" class="text-center text-danger py-4">Failed to load stock &amp; expiry alerts.</td></tr>';
      return;
    }

    const alerts = [];
    state.expiryAlerts.expiredBatches.forEach((b) => {
      alerts.push({
        type: "Expired",
        title: b.product_name || "Batch",
        subtitle: `Batch ${b.batch_number}`,
        detail: `Exp: ${formatDate(b.expiry_date)} • Qty: ${b.remaining_quantity}`,
      });
    });
    state.expiryAlerts.expiringSoonBatches.forEach((b) => {
      alerts.push({
        type: "Expiring Soon",
        title: b.product_name || "Batch",
        subtitle: `Batch ${b.batch_number}`,
        detail: `Exp: ${formatDate(b.expiry_date)} • Qty: ${b.remaining_quantity}`,
      });
    });
    state.lowStockItems.slice(0, 15).forEach((item) => {
      alerts.push({
        type: "Low Stock",
        title: item.product_name || "Product",
        subtitle: item.sku || `Product #${item.product_id}`,
        detail: `Stock: ${item.current_stock} (Min ${item.minimum_stock || 10})`,
      });
    });

    const filtered = alerts.filter((a) => !state.alertType || a.type === state.alertType).slice(0, 15);

    if (filtered.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="3" class="text-center text-success py-4">No matching stock or expiry alerts.</td></tr>';
      return;
    }

    const badgeFor = (type) => {
      if (type === "Expired") return "fm-badge-danger";
      return "fm-badge-harvest";
    };

    tbody.innerHTML = filtered
      .map(
        (alert) => `
        <tr>
          <td>
            <div class="fw-semibold">${escapeHtml(alert.title)}</div>
            <div class="small text-muted">${escapeHtml(alert.subtitle)}</div>
          </td>
          <td>
            <span class="badge ${badgeFor(alert.type)}">${escapeHtml(alert.type)}</span>
            <div class="small text-muted mt-1 fm-tabular-nums">${escapeHtml(alert.detail)}</div>
          </td>
          <td class="text-end">
            <a href="alerts.html" class="btn btn-outline-success btn-sm">View</a>
          </td>
        </tr>
      `
      )
      .join("");
  }

  function renderAll() {
    const totalAlerts = state.lowStockCount + state.expiryAlerts.expiredCount + state.expiryAlerts.expiringSoonCount;
    if (window.FreshMartLayout && typeof window.FreshMartLayout.setAlertBadge === "function" && can("products.view_inventorybatch")) {
      window.FreshMartLayout.setAlertBadge(
        totalAlerts,
        `${state.lowStockCount} low stock • ${state.expiryAlerts.expiredCount + state.expiryAlerts.expiringSoonCount} expiry warning(s)`
      );
    }

    applyQuickActionPermissions();
    renderKpis();
    renderSalesChart();
    renderCategoryBreakdown();
    renderRecentOrders();
    renderAlerts();
    renderTopSellingProducts();
    renderIcons();
  }

  async function loadDashboardData() {
    state.loading = true;
    state.errors = {
      orders: null,
      products: null,
      categories: null,
      purchases: null,
      lowStock: null,
      expiry: null,
    };
    renderAll();

    const tasks = [];
    const assign = (promise, onSuccess, onError) =>
      promise
        .then((res) => onSuccess(res))
        .catch((err) => onError(err && err.message ? err.message : "Request failed"));

    if (can("products.view_order")) {
      tasks.push(
        assign(
          api.get("/products/orders/", { silentErrors: true }),
          (r) => { state.orders = Array.isArray(r?.orders) ? r.orders.map(mapOrder) : []; },
          (msg) => { state.errors.orders = msg; }
        )
      );
    }
    if (can("products.view_product")) {
      tasks.push(
        assign(
          api.get("/products/", { silentErrors: true }),
          (r) => {
            state.products = Array.isArray(r?.products)
              ? r.products.map((p) => {
                  const c = api.keysToCamel(p);
                  return {
                    productId: Number(c.productId),
                    productName: c.productName || "",
                    brand: c.brand || "",
                    sku: c.sku || "",
                    unit: c.unit || "pcs",
                    categoryId: c.categoryId !== null && c.categoryId !== undefined ? Number(c.categoryId) : null,
                    isActive: c.isActive !== false,
                  };
                })
              : [];
          },
          (msg) => { state.errors.products = msg; }
        )
      );
    }
    if (can("products.view_category")) {
      tasks.push(
        assign(
          api.get("/products/categories/", { silentErrors: true }),
          (r) => {
            state.categories = Array.isArray(r?.categories)
              ? r.categories.map((c) => {
                  const m = api.keysToCamel(c);
                  return { categoryId: Number(m.categoryId), categoryName: m.categoryName || "" };
                })
              : [];
          },
          (msg) => { state.errors.categories = msg; }
        )
      );
    }
    if (can("products.view_customer")) {
      tasks.push(
        assign(
          api.get("/products/customers/", { silentErrors: true }),
          (r) => { state.customersCount = Number(r?.count ?? (Array.isArray(r?.customers) ? r.customers.length : 0)); },
          () => {}
        )
      );
    }
    if (can("products.view_supplier")) {
      tasks.push(
        assign(
          api.get("/products/suppliers/", { silentErrors: true }),
          (r) => { state.suppliersCount = Number(r?.count ?? (Array.isArray(r?.suppliers) ? r.suppliers.length : 0)); },
          () => {}
        )
      );
    }
    if (can("products.view_purchase")) {
      tasks.push(
        assign(
          api.get("/products/purchases/", { silentErrors: true }),
          (r) => { state.purchases = Array.isArray(r?.purchases) ? r.purchases.map(mapPurchase) : []; },
          (msg) => { state.errors.purchases = msg; }
        )
      );
    }
    if (can("products.view_inventorybatch")) {
      tasks.push(
        assign(
          api.get("/products/inventory/low-stock/", { silentErrors: true }),
          (r) => {
            state.lowStockCount = Number(r?.count || 0);
            state.lowStockItems = Array.isArray(r?.low_stock_products) ? r.low_stock_products : [];
          },
          (msg) => { state.errors.lowStock = msg; }
        )
      );
      tasks.push(
        assign(
          api.get("/products/inventory/expiry-alerts/", { silentErrors: true }),
          (r) => {
            state.expiryAlerts = {
              expiredCount: Number(r?.expired_count || 0),
              expiringSoonCount: Number(r?.expiring_soon_count || 0),
              expiredBatches: Array.isArray(r?.expired_batches) ? r.expired_batches : [],
              expiringSoonBatches: Array.isArray(r?.expiring_soon_batches) ? r.expiring_soon_batches : [],
            };
          },
          (msg) => { state.errors.expiry = msg; }
        )
      );
    }

    await Promise.allSettled(tasks);
    state.loading = false;
    renderAll();
  }

  function bindEvents() {
    document.querySelectorAll("[data-period]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.period = btn.getAttribute("data-period") || "today";
        document.querySelectorAll("[data-period]").forEach((other) => {
          const active = other === btn;
          other.classList.toggle("btn-fm-primary", active);
          other.classList.toggle("btn-fm-outline", !active);
        });
        renderKpis();
        renderSalesChart();
        renderCategoryBreakdown();
        renderTopSellingProducts();
      });
    });

    document.querySelectorAll("[data-quick-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-quick-action");
        if (target === "AlertsSection") {
          document.getElementById("alertsSectionCard")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
        }
      });
    });

    document.getElementById("dashRefreshBtn")?.addEventListener("click", async () => {
      await loadDashboardData();
      showToast("Dashboard data refreshed.", "success");
    });

    document.getElementById("orderSearchInput")?.addEventListener("input", (e) => {
      state.orderSearch = e.target.value;
      renderRecentOrders();
    });

    document.getElementById("orderStatusFilter")?.addEventListener("change", (e) => {
      state.orderStatus = e.target.value;
      renderRecentOrders();
    });

    document.getElementById("alertTypeFilter")?.addEventListener("change", (e) => {
      state.alertType = e.target.value;
      renderAlerts();
    });
  }

  let initialized = false;
  function bootstrapWithUser(user) {
    if (initialized) return;
    initialized = true;
    state.user = user;

    const heading = document.getElementById("dashWelcomeHeading");
    if (heading && user) {
      heading.textContent = `Welcome back, ${user.fullName || user.username || "Fresh Mart"}`;
    }

    bindEvents();
    loadDashboardData();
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
