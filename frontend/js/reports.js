/**
 * Fresh Mart Reports & Analytics Controller (Django API Integration)
 * Connects to permitted live Django APIs via window.FreshMartApi with CSV export and print support.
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
  } = window.FreshMartUtils;

  const api = window.FreshMartApi;
  const MIN_STOCK_THRESHOLD = 10;

  const state = {
    user: null,
    loading: true,
    activeTab: "sales",
    period: "all",
    startDate: "",
    endDate: "",
    categoryId: "",

    prodSearch: "",
    prodSort: "revenue_desc",
    prodPage: 1,
    prodPageSize: 25,

    invSearch: "",
    invSort: "val_desc",
    invPage: 1,
    invPageSize: 25,

    purSearch: "",
    purSort: "date_desc",
    custSearch: "",
    custSort: "spend_desc",
    csvPayloads: {},

    products: [],
    categories: [],
    orders: [],
    purchases: [],
    suppliers: [],
    customers: [],
    batches: [],
    stockSummary: [],
    lowStockCount: 0,
    expiryAlerts: {
      expiredCount: 0,
      expiringSoonCount: 0,
      safeCount: 0,
    },
    stockMovements: [],

    errors: {},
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

  function getProduct(id) {
    return state.products.find((p) => Number(p.productId) === Number(id)) || null;
  }

  function getCategory(id) {
    return state.categories.find((c) => Number(c.categoryId) === Number(id)) || null;
  }

  function getSupplier(id) {
    return state.suppliers.find((s) => Number(s.supplierId) === Number(id)) || null;
  }

  function inDateRange(dateStr) {
    if (!state.startDate && !state.endDate) return true;
    const day = String(dateStr || "").slice(0, 10);
    if (!day) return false;
    if (state.startDate && day < state.startDate) return false;
    if (state.endDate && day > state.endDate) return false;
    return true;
  }

  function matchesCategory(productId) {
    if (!state.categoryId) return true;
    const p = getProduct(productId);
    return p ? Number(p.categoryId) === Number(state.categoryId) : false;
  }

  /* ======================================================================
   * 1. FILTERED AGGREGATORS
   * ====================================================================== */
  function getFilteredOrders() {
    return state.orders.filter((o) => {
      if (!inDateRange(o.orderDate)) return false;
      if (!state.categoryId) return true;
      return (o.items || []).some((item) => matchesCategory(item.productId));
    });
  }

  function getFilteredPurchases() {
    // Purchase list endpoint returns PO headers without nested item categories, so filter by date cleanly
    return state.purchases.filter((po) => inDateRange(po.purchaseDate));
  }

  function getOrderMetricValues(order) {
    const matchingItems = (order.items || []).filter((item) => matchesCategory(item.productId));
    const units = matchingItems.reduce((sum, i) => sum + Number(i.quantity || 0), 0);
    const itemRevenue = matchingItems.reduce(
      (sum, i) => sum + Number(i.subtotal || Number(i.quantity || 0) * Number(i.unitPrice || 0)),
      0
    );
    const itemCost = matchingItems.reduce((sum, i) => {
      const prod = getProduct(i.productId);
      return sum + Number(i.quantity || 0) * Number(prod ? prod.costPrice : 0);
    }, 0);

    if (!state.categoryId) {
      const revenue = Number(order.totalAmount || 0);
      const profit = Math.round((itemRevenue - itemCost - Number(order.discountAmount || 0)) * 100) / 100;
      return { revenue, units, profit };
    }
    return {
      revenue: Math.round(itemRevenue * 100) / 100,
      units,
      profit: Math.round((itemRevenue - itemCost) * 100) / 100,
    };
  }

  function getProductSalesStats(activeOrders) {
    const map = new Map();
    state.products.forEach((p) => {
      if (state.categoryId && Number(p.categoryId) !== Number(state.categoryId)) return;
      const cat = getCategory(p.categoryId);
      map.set(p.productId, {
        productId: p.productId,
        sku: p.sku,
        productName: p.productName,
        categoryName: cat ? cat.categoryName : "General",
        costPrice: Number(p.costPrice || 0),
        qtySold: 0,
        revenue: 0,
        estProfit: 0,
      });
    });

    activeOrders.forEach((o) => {
      (o.items || []).forEach((item) => {
        if (!matchesCategory(item.productId)) return;
        let entry = map.get(item.productId);
        if (!entry && !state.categoryId) {
          entry = {
            productId: item.productId,
            sku: `ID #${item.productId}`,
            productName: item.productName || `Product #${item.productId}`,
            categoryName: "General",
            costPrice: 0,
            qtySold: 0,
            revenue: 0,
            estProfit: 0,
          };
          map.set(item.productId, entry);
        }
        if (!entry) return;
        const qty = Number(item.quantity || 0);
        const rev = Number(item.subtotal || qty * Number(item.unitPrice || 0));
        const cost = qty * entry.costPrice;
        entry.qtySold += qty;
        entry.revenue = Math.round((entry.revenue + rev) * 100) / 100;
        entry.estProfit = Math.round((entry.estProfit + (rev - cost)) * 100) / 100;
      });
    });

    return Array.from(map.values());
  }

  /* ======================================================================
   * 2. LIGHTWEIGHT RESPONSIVE SVG CHARTS
   * ====================================================================== */
  function renderLineTrendSvg(svgEl, tooltipEl, wrapEl, points, emptyText) {
    if (!svgEl) return;
    if (!points || points.length === 0) {
      svgEl.innerHTML = `<text x="340" y="118" text-anchor="middle" fill="#86b39c" font-size="13">${escapeHtml(emptyText)}</text>`;
      if (tooltipEl) tooltipEl.classList.remove("is-visible");
      return;
    }

    const width = 680;
    const height = 230;
    const padLeft = 58;
    const padRight = 22;
    const padTop = 18;
    const padBottom = 34;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const maxVal = Math.max(...points.map((pt) => pt.value), 100);
    const yCeiling = Math.ceil((maxVal * 1.15) / 500) * 500 || 500;

    const coords = points.map((pt, idx) => {
      const x =
        points.length === 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (points.length - 1)) * plotW;
      const y = padTop + plotH - (pt.value / (yCeiling || 1)) * plotH;
      return { x, y, label: pt.label, value: pt.value };
    });

    let gridHtml = "";
    for (let i = 0; i <= 4; i += 1) {
      const ratio = i / 4;
      const y = padTop + plotH - ratio * plotH;
      const val = Math.round(ratio * yCeiling);
      const yLabel = val >= 1000 ? `₹${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : `₹${val}`;
      gridHtml += `
        <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="rgba(52, 211, 153, 0.14)" stroke-dasharray="3 3" />
        <text x="${padLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#86b39c" font-size="11">${escapeHtml(yLabel)}</text>
      `;
    }

    const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(padTop + plotH).toFixed(1)} L${coords[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;

    const labelsHtml = coords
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
          data-pt-idx="${idx}"
          tabindex="0"
          aria-label="${escapeHtml(c.label)}: ${escapeHtml(formatCurrency(c.value))}"
        />
      `
      )
      .join("");

    svgEl.innerHTML = `
      <defs>
        <linearGradient id="repAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#10b981" stop-opacity="0.38" />
          <stop offset="60%" stop-color="#34d399" stop-opacity="0.14" />
          <stop offset="100%" stop-color="#10b981" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      ${gridHtml}
      <path d="${areaPath}" fill="url(#repAreaGrad)" />
      <path d="${linePath}" fill="none" stroke="#10b981" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />
      ${labelsHtml}
      ${pointsHtml}
    `;

    if (tooltipEl && wrapEl && typeof svgEl.querySelectorAll === "function") {
      const showTip = (circle) => {
        const pt = coords[Number(circle.getAttribute("data-pt-idx"))];
        if (!pt) return;
        const rect = typeof svgEl.getBoundingClientRect === "function"
          ? svgEl.getBoundingClientRect()
          : { width, height };
        tooltipEl.textContent = `${pt.label}: ${formatCurrency(pt.value)}`;
        tooltipEl.style.left = `${(pt.x / width) * (rect.width || width)}px`;
        tooltipEl.style.top = `${(pt.y / height) * (rect.height || height)}px`;
        tooltipEl.classList.add("is-visible");
        circle.setAttribute("r", "7");
      };
      const hideTip = (circle) => {
        tooltipEl.classList.remove("is-visible");
        circle.setAttribute("r", "5");
      };
      svgEl.querySelectorAll(".fm-chart-point").forEach((circle) => {
        circle.addEventListener("mouseenter", () => showTip(circle));
        circle.addEventListener("focus", () => showTip(circle));
        circle.addEventListener("mouseleave", () => hideTip(circle));
        circle.addEventListener("blur", () => hideTip(circle));
      });
    }
  }

  function renderHorizontalBarSvg(svgEl, entries, { width = 540, height = 230, labelWidth = 148, barColor = "#10b981", accentColor = "#fbbf24", valueFormatter = formatCurrency, emptyText = "No matching data" } = {}) {
    if (!svgEl) return;
    const rows = (entries || []).filter((r) => r.value > 0).slice(0, 6);
    if (rows.length === 0) {
      svgEl.innerHTML = `<text x="${width / 2}" y="${height / 2}" text-anchor="middle" fill="#86b39c" font-size="13">${escapeHtml(emptyText)}</text>`;
      return;
    }

    const padTop = 14;
    const padRight = 84;
    const plotW = Math.max(80, width - labelWidth - padRight);
    const rowStep = Math.floor((height - padTop - 10) / rows.length);
    const barH = Math.min(20, Math.max(12, rowStep - 12));
    const maxVal = Math.max(...rows.map((r) => r.value), 1);

    svgEl.innerHTML = rows
      .map((row, idx) => {
        const y = padTop + idx * rowStep;
        const barW = Math.max(4, (row.value / maxVal) * plotW);
        const shortLabel = row.label.length > 20 ? `${row.label.slice(0, 19)}…` : row.label;
        const fill = idx === 0 ? accentColor : barColor;
        return `
          <text x="${labelWidth - 10}" y="${y + barH * 0.78}" text-anchor="end" fill="#cbd5e1" font-size="11.5" font-weight="600">${escapeHtml(shortLabel)}</text>
          <rect x="${labelWidth}" y="${y}" width="${plotW}" height="${barH}" rx="5" fill="rgba(52, 211, 153, 0.12)" />
          <rect x="${labelWidth}" y="${y}" width="${barW.toFixed(1)}" height="${barH}" rx="5" fill="${fill}" />
          <text x="${(labelWidth + plotW + 8).toFixed(1)}" y="${y + barH * 0.78}" text-anchor="start" fill="#6ee7b7" font-size="11" font-weight="700">${escapeHtml(valueFormatter(row.value))}</text>
        `;
      })
      .join("");
  }

  function renderDoughnutSvg(svgEl, legendEl, slices, { valueFormatter = formatCurrency, centerLabel = "Total", emptyText = "No records" } = {}) {
    if (!svgEl || !legendEl) return;
    const total = slices.reduce((sum, s) => sum + Number(s.value || 0), 0);
    const cx = 90;
    const cy = 90;
    const r = 64;
    const circumference = 2 * Math.PI * r;

    if (total <= 0) {
      svgEl.innerHTML = `
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(52, 211, 153, 0.16)" stroke-width="22" />
        <text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="#86b39c" font-size="11.5">${escapeHtml(emptyText)}</text>
      `;
    } else {
      let offset = 0;
      const arcs = slices
        .filter((s) => s.value > 0)
        .map((s) => {
          const len = (s.value / total) * circumference;
          const dashArray = `${len.toFixed(2)} ${(circumference - len).toFixed(2)}`;
          const arcHtml = `
            <circle
              cx="${cx}"
              cy="${cy}"
              r="${r}"
              fill="none"
              stroke="${s.color}"
              stroke-width="22"
              stroke-dasharray="${dashArray}"
              stroke-dashoffset="${(-offset).toFixed(2)}"
              transform="rotate(-90 ${cx} ${cy})"
            />
          `;
          offset += len;
          return arcHtml;
        })
        .join("");

      svgEl.innerHTML = `
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(52, 211, 153, 0.12)" stroke-width="22" />
        ${arcs}
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="#86b39c" font-size="10">${escapeHtml(centerLabel)}</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="#ffffff" font-size="13" font-weight="700">${escapeHtml(valueFormatter(total))}</text>
      `;
    }

    legendEl.innerHTML = slices
      .map((s) => {
        const pct = total > 0 ? Math.round((s.value / total) * 100) : 0;
        return `
          <div class="d-flex justify-content-between align-items-center py-1 border-bottom">
            <div class="d-flex align-items-center gap-2">
              <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background-color:${s.color};"></span>
              <span class="fw-medium text-white">${escapeHtml(s.label)}</span>
              ${s.count !== undefined ? `<span class="text-muted">(${s.count})</span>` : ""}
            </div>
            <div class="fw-semibold text-white fm-tabular-nums">
              ${escapeHtml(valueFormatter(s.value))} <span class="text-muted fw-normal">(${pct}%)</span>
            </div>
          </div>
        `;
      })
      .join("");
  }

  /* ======================================================================
   * 3. PERMISSION & TAB CONTROLS
   * ====================================================================== */
  function getAvailableReportTabs() {
    const tabs = [];
    if (can("products.view_order")) tabs.push("sales");
    if (can("products.view_product") && can("products.view_order")) tabs.push("products");
    if (can("products.view_inventorybatch")) tabs.push("inventory");
    if (can("products.view_purchase")) tabs.push("purchases");
    if (can("products.view_customer")) tabs.push("customers");
    return tabs;
  }

  function applyPermissionControls() {
    const map = [
      ["sales", "repTabBtnSales", can("products.view_order")],
      ["products", "repTabBtnProducts", can("products.view_product") && can("products.view_order")],
      ["inventory", "repTabBtnInventory", can("products.view_inventorybatch")],
      ["purchases", "repTabBtnPurchases", can("products.view_purchase")],
      ["customers", "repTabBtnCustomers", can("products.view_customer")],
    ];
    const selectEl = document.getElementById("repReportTypeSelect");

    map.forEach(([key, btnId, allowed]) => {
      document.getElementById(btnId)?.classList.toggle("d-none", !allowed);
      if (selectEl) {
        const opt = selectEl.querySelector(`option[value="${key}"]`);
        if (opt) opt.hidden = !allowed;
      }
    });

    const allowedTabs = getAvailableReportTabs();
    if (allowedTabs.length > 0 && !allowedTabs.includes(state.activeTab)) {
      setActiveReportTab(allowedTabs[0]);
    }
  }

  /* ======================================================================
   * 4. RENDER KPIs & LIVE REPORTS
   * ====================================================================== */
  function renderKpis(filteredOrders, activeOrders, filteredPurchases) {
    const catObj = state.categoryId ? getCategory(state.categoryId) : null;

    if (!can("products.view_order")) {
      document.getElementById("repKpiSales").textContent = "Restricted";
      document.getElementById("repKpiSalesMeta").textContent = "Requires view_order";
      document.getElementById("repKpiOrders").textContent = "Restricted";
      document.getElementById("repKpiOrdersMeta").textContent = "Requires view_order";
      document.getElementById("repKpiUnitsSold").textContent = "Restricted";
      document.getElementById("repKpiAov").textContent = "Restricted";
      document.getElementById("repKpiGrossProfit").textContent = "Restricted";
      document.getElementById("repKpiProfitMeta").textContent = "Requires view_order";
    } else if (state.errors.orders) {
      document.getElementById("repKpiSales").textContent = "Error";
      document.getElementById("repKpiSalesMeta").textContent = state.errors.orders;
      document.getElementById("repKpiOrders").textContent = "Error";
      document.getElementById("repKpiUnitsSold").textContent = "Error";
      document.getElementById("repKpiAov").textContent = "Error";
      document.getElementById("repKpiGrossProfit").textContent = "Error";
    } else {
      const totalSales = activeOrders.reduce((sum, o) => sum + getOrderMetricValues(o).revenue, 0);
      const totalUnits = activeOrders.reduce((sum, o) => sum + getOrderMetricValues(o).units, 0);
      const totalProfit = activeOrders.reduce((sum, o) => sum + getOrderMetricValues(o).profit, 0);
      const aov = activeOrders.length > 0 ? totalSales / activeOrders.length : 0;
      const paidAmt = activeOrders
        .filter((o) => o.paymentStatus === "Paid")
        .reduce((sum, o) => sum + getOrderMetricValues(o).revenue, 0);

      animateCounter(document.getElementById("repKpiSales"), totalSales, formatCurrency);
      animateCounter(document.getElementById("repKpiOrders"), filteredOrders.length);
      animateCounter(document.getElementById("repKpiUnitsSold"), totalUnits);
      animateCounter(document.getElementById("repKpiAov"), aov, formatCurrency);

      document.getElementById("repKpiSalesMeta").textContent = catObj
        ? `${catObj.categoryName} item sales`
        : `Paid: ${formatCurrency(paidAmt)} • Excl. cancelled`;
      document.getElementById("repKpiOrdersMeta").textContent =
        `${activeOrders.length} active • ${filteredOrders.length - activeOrders.length} cancelled`;

      if (!can("products.view_product")) {
        document.getElementById("repKpiGrossProfit").textContent = "Restricted";
        document.getElementById("repKpiProfitMeta").textContent = "Requires view_product";
      } else {
        animateCounter(document.getElementById("repKpiGrossProfit"), totalProfit, formatCurrency);
        const marginPct = totalSales > 0 ? ((totalProfit / totalSales) * 100).toFixed(1) : "0.0";
        document.getElementById("repKpiProfitMeta").textContent = `~${marginPct}% est. gross margin`;
      }
    }

    if (!can("products.view_purchase")) {
      document.getElementById("repKpiPurchases").textContent = "Restricted";
      document.getElementById("repKpiPurchasesMeta").textContent = "Requires view_purchase";
    } else if (state.errors.purchases) {
      document.getElementById("repKpiPurchases").textContent = "Error";
      document.getElementById("repKpiPurchasesMeta").textContent = state.errors.purchases;
    } else {
      const activePurchases = filteredPurchases.filter((p) => p.purchaseStatus !== "Cancelled");
      const totalPurchaseAmt = activePurchases.reduce((sum, p) => sum + p.totalAmount, 0);
      animateCounter(document.getElementById("repKpiPurchases"), totalPurchaseAmt, formatCurrency);
      document.getElementById("repKpiPurchasesMeta").textContent =
        `${activePurchases.length} active/received PO(s)`;
    }

    const rangeLabel = state.startDate || state.endDate
      ? `${state.startDate || "Start"} to ${state.endDate || "Latest"}`
      : "All available dates";
    document.getElementById("repActiveRangeSummary").textContent = state.loading
      ? "Loading live store analytics from Django..."
      : `Live scope: ${rangeLabel} • ${catObj ? catObj.categoryName : "All categories"}`;
  }

  function renderSalesReport(filteredOrders, activeOrders) {
    const body = document.getElementById("repSalesBestBody");
    if (!can("products.view_order")) {
      if (body) body.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Sales report requires products.view_order permission.</td></tr>';
      return;
    }
    if (state.loading) {
      if (body) body.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Loading sales data...</td></tr>';
      return;
    }
    if (state.errors.orders) {
      if (body) {
        body.innerHTML = `<tr><td colspan="6" class="text-center py-4"><div class="text-danger mb-2">${escapeHtml(state.errors.orders)}</div><button type="button" class="btn btn-fm-primary btn-sm" data-retry-reports="1">Retry</button></td></tr>`;
      }
      return;
    }

    // 1. Trend grouped by YYYY-MM-DD ascending
    const dayMap = new Map();
    activeOrders.forEach((o) => {
      const day = String(o.orderDate || "").slice(0, 10);
      if (!day) return;
      dayMap.set(day, (dayMap.get(day) || 0) + getOrderMetricValues(o).revenue);
    });
    const trendPoints = Array.from(dayMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, val]) => ({ label: formatDate(day), value: Math.round(val * 100) / 100 }));

    const peak = trendPoints.length > 0 ? Math.max(...trendPoints.map((p) => p.value)) : 0;
    const avg = trendPoints.length > 0 ? trendPoints.reduce((s, p) => s + p.value, 0) / trendPoints.length : 0;
    document.getElementById("repSalesPeakVal").textContent = formatCurrency(peak);
    document.getElementById("repSalesAvgVal").textContent = formatCurrency(avg);
    renderLineTrendSvg(
      document.getElementById("repSalesTrendSvg"),
      document.getElementById("repSalesChartTooltip"),
      document.getElementById("repSalesChartWrap"),
      trendPoints,
      "No active sales in selected date range"
    );

    // 2. Sales by Category
    const catRevenue = new Map();
    activeOrders.forEach((o) => {
      (o.items || []).forEach((item) => {
        if (!matchesCategory(item.productId)) return;
        const p = getProduct(item.productId);
        const cat = p ? getCategory(p.categoryId) : null;
        const catName = cat ? cat.categoryName : "Uncategorized";
        const rev = Number(item.subtotal || Number(item.quantity || 0) * Number(item.unitPrice || 0));
        catRevenue.set(catName, (catRevenue.get(catName) || 0) + rev);
      });
    });
    const catEntries = Array.from(catRevenue.entries())
      .map(([label, value]) => ({ label, value: Math.round(value * 100) / 100 }))
      .sort((a, b) => b.value - a.value);
    renderHorizontalBarSvg(document.getElementById("repCatSalesSvg"), catEntries, {
      width: 360,
      height: 230,
      labelWidth: 122,
      emptyText: can("products.view_product") ? "No category sales" : "Requires view_product",
    });

    // 3. Payment Methods Doughnut (Cash, Card, UPI, Net Banking)
    const methodColors = {
      UPI: "#10b981",
      Card: "#34d399",
      Cash: "#fbbf24",
      "Net Banking": "#38bdf8",
    };
    const methodSlices = ["UPI", "Card", "Cash", "Net Banking"].map((method) => {
      const matched = activeOrders.filter((o) => o.paymentMethod === method);
      const val = matched.reduce((sum, o) => sum + getOrderMetricValues(o).revenue, 0);
      return { label: method, count: matched.length, value: Math.round(val * 100) / 100, color: methodColors[method] };
    });
    renderDoughnutSvg(
      document.getElementById("repPayMethodSvg"),
      document.getElementById("repPayMethodLegend"),
      methodSlices,
      { centerLabel: "Sales", emptyText: "No sales" }
    );

    // 4. Order Status Doughnut (Only real backend statuses: Completed, Pending, Cancelled)
    const statusSpecs = [
      { label: "Completed", color: "#10b981" },
      { label: "Pending", color: "#fbbf24" },
      { label: "Cancelled", color: "#f87171" },
    ];
    const statusSlices = statusSpecs.map((spec) => ({
      label: spec.label,
      value: filteredOrders.filter((o) => o.orderStatus === spec.label).length,
      color: spec.color,
    }));
    renderDoughnutSvg(
      document.getElementById("repOrderStatusSvg"),
      document.getElementById("repOrderStatusLegend"),
      statusSlices,
      { valueFormatter: (v) => String(Math.round(v)), centerLabel: "Orders", emptyText: "No orders" }
    );

    // 5. Best-Selling Products Table
    const best = getProductSalesStats(activeOrders)
      .filter((p) => p.qtySold > 0)
      .sort((a, b) => b.revenue - a.revenue || b.qtySold - a.qtySold);

    document.getElementById("repSalesBestMeta").textContent = `${best.length} product(s) sold in selected scope`;
    body.innerHTML = best.length === 0
      ? '<tr><td colspan="6" class="text-center text-muted py-4">No product sales match the selected date or category filters.</td></tr>'
      : best
          .map(
            (p) => `
            <tr>
              <td class="small fw-semibold text-white fm-tabular-nums">${escapeHtml(p.sku)}</td>
              <td class="small fw-semibold text-white">${escapeHtml(p.productName)}</td>
              <td class="small text-muted">${escapeHtml(p.categoryName)}</td>
              <td class="text-center small fw-semibold fm-tabular-nums">${p.qtySold}</td>
              <td class="text-end small fw-bold text-success fm-tabular-nums">${escapeHtml(formatCurrency(p.revenue))}</td>
              <td class="text-end small fm-tabular-nums text-success">${can("products.view_product") ? escapeHtml(formatCurrency(p.estProfit)) : "—"}</td>
            </tr>
          `
          )
          .join("");

    state.csvPayloads.sales = {
      filename: "fresh-mart-sales-report.csv",
      headers: ["SKU", "Product Name", "Category", "Units Sold", "Revenue (INR)", "Est. Gross Profit (INR)"],
      rows: best.map((p) => [p.sku, p.productName, p.categoryName, p.qtySold, p.revenue.toFixed(2), p.estProfit.toFixed(2)]),
    };
  }

  function renderProductsReport(activeOrders) {
    const tbody = document.getElementById("repProdTableBody");
    const pageBar = document.getElementById("repProdPaginationBar");
    if (!can("products.view_product") || !can("products.view_order")) {
      if (pageBar) pageBar.classList.add("d-none");
      if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Product performance requires view_product and view_order permissions.</td></tr>';
      return;
    }
    if (state.loading) {
      if (pageBar) pageBar.classList.add("d-none");
      if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Loading product performance...</td></tr>';
      return;
    }

    const allStats = getProductSalesStats(activeOrders);
    const sortedByRev = [...allStats].sort((a, b) => b.revenue - a.revenue || b.qtySold - a.qtySold);
    const topBarEntries = sortedByRev.slice(0, 6).map((p) => ({ label: p.productName, value: p.revenue }));
    renderHorizontalBarSvg(document.getElementById("repProductBarSvg"), topBarEntries, {
      width: 540,
      height: 240,
      labelWidth: 165,
      emptyText: "No product sales in selected scope",
    });

    const topProduct = sortedByRev[0];
    const leastActive = [...allStats]
      .filter((p) => p.qtySold > 0)
      .sort((a, b) => a.revenue - b.revenue || a.qtySold - b.qtySold)[0];
    const zeroSoldCount = allStats.filter((p) => p.qtySold === 0).length;

    document.getElementById("repProductHighlights").innerHTML = allStats.length === 0
      ? '<div class="text-muted text-center py-4">No products available for this filter.</div>'
      : `
        <div class="fm-pos-billing-summary mb-2">
          <div class="text-muted">Top-Selling Product</div>
          <div class="fw-bold text-white">${topProduct && topProduct.qtySold > 0 ? escapeHtml(topProduct.productName) : "None in period"}</div>
          <div class="fm-tabular-nums text-success">${topProduct && topProduct.qtySold > 0 ? `${topProduct.qtySold} units • ${escapeHtml(formatCurrency(topProduct.revenue))}` : "—"}</div>
        </div>
        <div class="fm-pos-billing-summary mb-2">
          <div class="text-muted">Least-Selling (With Sales)</div>
          <div class="fw-bold text-white">${leastActive ? escapeHtml(leastActive.productName) : "—"}</div>
          <div class="fm-tabular-nums text-muted">${leastActive ? `${leastActive.qtySold} units • ${escapeHtml(formatCurrency(leastActive.revenue))}` : "—"}</div>
        </div>
        <div class="fm-detail-box">
          <strong class="text-white">Zero-Sale Products in Period:</strong>
          <span class="badge fm-badge-harvest ms-1 fm-tabular-nums">${zeroSoldCount}</span>
        </div>
      `;

    const q = state.prodSearch.trim().toLowerCase();
    const filtered = allStats.filter((p) => {
      if (!q) return true;
      return `${p.sku} ${p.productName} ${p.categoryName}`.toLowerCase().includes(q);
    });

    filtered.sort((a, b) => {
      switch (state.prodSort) {
        case "revenue_asc":
          return a.revenue - b.revenue || a.qtySold - b.qtySold;
        case "qty_desc":
          return b.qtySold - a.qtySold || b.revenue - a.revenue;
        case "qty_asc":
          return a.qtySold - b.qtySold || a.revenue - b.revenue;
        case "name_asc":
          return a.productName.localeCompare(b.productName);
        case "revenue_desc":
        default:
          return b.revenue - a.revenue || b.qtySold - a.qtySold;
      }
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / state.prodPageSize));
    if (state.prodPage > totalPages) state.prodPage = totalPages;
    const start = (state.prodPage - 1) * state.prodPageSize;
    const pageRows = filtered.slice(start, start + state.prodPageSize);

    document.getElementById("repProdTableMeta").textContent = `Showing ${pageRows.length} of ${filtered.length} product(s)`;
    const summaryEl = document.getElementById("repProdPageSummary");
    const prevBtn = document.getElementById("repProdPrevBtn");
    const nextBtn = document.getElementById("repProdNextBtn");
    if (summaryEl) summaryEl.textContent = `Page ${state.prodPage} of ${totalPages}`;
    if (prevBtn) prevBtn.disabled = state.prodPage <= 1;
    if (nextBtn) nextBtn.disabled = state.prodPage >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", filtered.length <= state.prodPageSize);

    tbody.innerHTML = pageRows.length === 0
      ? '<tr><td colspan="7" class="text-center text-muted py-4">No products match your search or category filter.</td></tr>'
      : pageRows
          .map((p) => {
            let perfBadge = '<span class="badge fm-badge-muted">No Sales</span>';
            if (p.qtySold >= 4) perfBadge = '<span class="badge fm-badge-lime">Top Mover</span>';
            else if (p.qtySold > 0) perfBadge = '<span class="badge fm-badge-harvest">Steady / Low</span>';
            return `
              <tr>
                <td class="small fw-semibold text-white fm-tabular-nums">${escapeHtml(p.sku)}</td>
                <td class="small fw-semibold text-white">${escapeHtml(p.productName)}</td>
                <td class="small text-muted">${escapeHtml(p.categoryName)}</td>
                <td class="text-center small fw-semibold fm-tabular-nums">${p.qtySold}</td>
                <td class="text-end small fw-bold text-success fm-tabular-nums">${escapeHtml(formatCurrency(p.revenue))}</td>
                <td class="text-end small fm-tabular-nums text-success">${escapeHtml(formatCurrency(p.estProfit))}</td>
                <td>${perfBadge}</td>
              </tr>
            `;
          })
          .join("");

    state.csvPayloads.products = {
      filename: "fresh-mart-product-performance.csv",
      headers: ["SKU", "Product Name", "Category", "Qty Sold", "Revenue (INR)", "Est. Profit (INR)"],
      rows: filtered.map((p) => [p.sku, p.productName, p.categoryName, p.qtySold, p.revenue.toFixed(2), p.estProfit.toFixed(2)]),
    };
  }

  function renderInventoryReport() {
    const tbody = document.getElementById("repInvTableBody");
    const pageBar = document.getElementById("repInvPaginationBar");

    if (!can("products.view_inventorybatch")) {
      if (pageBar) pageBar.classList.add("d-none");
      if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Inventory report requires products.view_inventorybatch permission.</td></tr>';
      return;
    }
    if (state.loading) {
      if (pageBar) pageBar.classList.add("d-none");
      if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Loading inventory report...</td></tr>';
      return;
    }

    const batchCountsByProd = new Map();
    state.batches.forEach((b) => {
      batchCountsByProd.set(b.productId, (batchCountsByProd.get(b.productId) || 0) + 1);
    });

    let totalStockQty = 0;
    let totalInventoryVal = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    const catValMap = new Map();

    const rows = state.stockSummary
      .filter((s) => matchesCategory(s.productId))
      .map((s) => {
        const prod = getProduct(s.productId);
        const cat = prod && prod.categoryId ? getCategory(prod.categoryId) : null;
        const catName = cat ? cat.categoryName : "General";
        const stockQty = Number(s.totalStock || 0);
        const costPrice = prod ? Number(prod.costPrice || 0) : 0;
        const stockVal = Math.round(stockQty * costPrice * 100) / 100;

        totalStockQty += stockQty;
        totalInventoryVal = Math.round((totalInventoryVal + stockVal) * 100) / 100;
        catValMap.set(catName, Math.round(((catValMap.get(catName) || 0) + stockVal) * 100) / 100);

        let stockStatus = "Healthy";
        if (stockQty <= 0) {
          outOfStockCount += 1;
          stockStatus = "Out of Stock";
        } else if (stockQty < MIN_STOCK_THRESHOLD) {
          lowStockCount += 1;
          stockStatus = "Low Stock";
        }

        return {
          sku: s.sku || (prod ? prod.sku : `ID #${s.productId}`),
          productName: s.productName || (prod ? prod.productName : "Product"),
          categoryName: catName,
          batchCount: batchCountsByProd.get(s.productId) || 0,
          stockQty,
          stockVal,
          stockStatus,
        };
      });

    document.getElementById("repInvTotalVal").textContent = can("products.view_product")
      ? formatCurrency(totalInventoryVal)
      : "—";
    document.getElementById("repInvTotalQty").textContent = String(totalStockQty);
    document.getElementById("repInvLowCount").textContent = String(lowStockCount);
    document.getElementById("repInvOutCount").textContent = String(outOfStockCount);
    document.getElementById("repInvExpiringCount").textContent = String(state.expiryAlerts.expiringSoonCount);
    document.getElementById("repInvExpiredCount").textContent = String(state.expiryAlerts.expiredCount);

    const catEntries = Array.from(catValMap.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
    renderHorizontalBarSvg(document.getElementById("repInvCategorySvg"), catEntries, {
      width: 540,
      height: 230,
      labelWidth: 155,
      emptyText: "No inventory valuation data",
    });

    const movBox = document.getElementById("repInvMovementsSummary");
    if (!can("products.view_stockmovement")) {
      movBox.innerHTML = '<div class="text-muted text-center py-4">Stock movement summary requires view_stockmovement permission.</div>';
    } else {
      const filteredMovements = state.stockMovements.filter(
        (m) => inDateRange(m.movementDate) && matchesCategory(m.productId)
      );
      const inQty = filteredMovements.filter((m) => m.movementType === "IN").reduce((s, m) => s + Number(m.quantity || 0), 0);
      const outQty = filteredMovements.filter((m) => m.movementType === "OUT").reduce((s, m) => s + Number(m.quantity || 0), 0);
      const adjQty = filteredMovements.filter((m) => m.movementType === "ADJUSTMENT").reduce((s, m) => s + Number(m.quantity || 0), 0);

      movBox.innerHTML = `
        <div class="d-flex gap-2 mb-3">
          <div class="fm-pos-billing-summary flex-fill text-center">
            <div class="text-muted">Stock IN</div>
            <div class="fs-5 fw-bold text-success fm-tabular-nums">+${inQty}</div>
          </div>
          <div class="fm-pos-billing-summary flex-fill text-center">
            <div class="text-muted">Stock OUT</div>
            <div class="fs-5 fw-bold fm-tabular-nums" style="color: var(--fm-harvest-400);">-${outQty}</div>
          </div>
          <div class="fm-pos-billing-summary flex-fill text-center">
            <div class="text-muted">Adjustments</div>
            <div class="fs-5 fw-bold text-white fm-tabular-nums">-${adjQty}</div>
          </div>
        </div>
        <div class="small text-muted">
          <strong>${filteredMovements.length}</strong> stock movement event(s) in selected date &amp; category filter.
        </div>
      `;
    }

    const q = state.invSearch.trim().toLowerCase();
    const filteredRows = rows.filter((r) => {
      if (!q) return true;
      return `${r.sku} ${r.productName} ${r.categoryName}`.toLowerCase().includes(q);
    });

    filteredRows.sort((a, b) => {
      switch (state.invSort) {
        case "stock_asc":
          return a.stockQty - b.stockQty || a.stockVal - b.stockVal;
        case "stock_desc":
          return b.stockQty - a.stockQty || b.stockVal - a.stockVal;
        case "name_asc":
          return a.productName.localeCompare(b.productName);
        case "val_desc":
        default:
          return b.stockVal - a.stockVal || b.stockQty - a.stockQty;
      }
    });

    const totalPages = Math.max(1, Math.ceil(filteredRows.length / state.invPageSize));
    if (state.invPage > totalPages) state.invPage = totalPages;
    const start = (state.invPage - 1) * state.invPageSize;
    const pageRows = filteredRows.slice(start, start + state.invPageSize);

    document.getElementById("repInvTableMeta").textContent = `Showing ${pageRows.length} of ${filteredRows.length} item(s)`;
    const summaryEl = document.getElementById("repInvPageSummary");
    const prevBtn = document.getElementById("repInvPrevBtn");
    const nextBtn = document.getElementById("repInvNextBtn");
    if (summaryEl) summaryEl.textContent = `Page ${state.invPage} of ${totalPages}`;
    if (prevBtn) prevBtn.disabled = state.invPage <= 1;
    if (nextBtn) nextBtn.disabled = state.invPage >= totalPages;
    if (pageBar) pageBar.classList.toggle("d-none", filteredRows.length <= state.invPageSize);

    tbody.innerHTML = pageRows.length === 0
      ? '<tr><td colspan="7" class="text-center text-muted py-4">No inventory records match your search or category filter.</td></tr>'
      : pageRows
          .map((r) => {
            let statusBadge = '<span class="badge fm-badge-lime">Healthy</span>';
            if (r.stockStatus === "Out of Stock") statusBadge = '<span class="badge fm-badge-danger">Out of Stock</span>';
            else if (r.stockStatus === "Low Stock") statusBadge = '<span class="badge fm-badge-harvest">Low Stock</span>';
            return `
              <tr>
                <td class="small fw-semibold text-white fm-tabular-nums">${escapeHtml(r.sku)}</td>
                <td class="small fw-semibold text-white">${escapeHtml(r.productName)}</td>
                <td class="small text-muted">${escapeHtml(r.categoryName)}</td>
                <td class="text-center small fm-tabular-nums">${r.batchCount}</td>
                <td class="text-center small fw-semibold fm-tabular-nums">${r.stockQty}</td>
                <td class="text-end small fw-bold text-success fm-tabular-nums">${escapeHtml(formatCurrency(r.stockVal))}</td>
                <td>${statusBadge}</td>
              </tr>
            `;
          })
          .join("");

    state.csvPayloads.inventory = {
      filename: "fresh-mart-inventory-report.csv",
      headers: ["SKU", "Product", "Category", "Batches", "Stock Qty", "Est. Stock Value (INR)", "Stock Status"],
      rows: filteredRows.map((r) => [r.sku, r.productName, r.categoryName, r.batchCount, r.stockQty, r.stockVal.toFixed(2), r.stockStatus]),
    };
  }

  function renderPurchasesReport(filteredPurchases) {
    const tbody = document.getElementById("repPurTableBody");
    if (!can("products.view_purchase")) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Purchase report requires products.view_purchase permission.</td></tr>';
      return;
    }
    if (state.loading) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Loading purchases...</td></tr>';
      return;
    }

    const statusSlices = [
      { label: "Received", color: "#10b981" },
      { label: "Pending", color: "#fbbf24" },
      { label: "Cancelled", color: "#f87171" },
    ].map((s) => ({
      label: s.label,
      value: filteredPurchases.filter((p) => p.purchaseStatus === s.label).length,
      color: s.color,
    }));

    renderDoughnutSvg(
      document.getElementById("repPurchaseStatusSvg"),
      document.getElementById("repPurchaseStatusLegend"),
      statusSlices,
      { valueFormatter: (v) => String(Math.round(v)), centerLabel: "POs", emptyText: "No POs" }
    );

    const activePOs = filteredPurchases.filter((p) => p.purchaseStatus !== "Cancelled");
    const supMap = new Map();
    activePOs.forEach((po) => {
      const sup = getSupplier(po.supplierId);
      const name = po.supplierName || (sup ? sup.supplierName : `Supplier #${po.supplierId}`);
      supMap.set(name, Math.round(((supMap.get(name) || 0) + po.totalAmount) * 100) / 100);
    });
    const supEntries = Array.from(supMap.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
    renderHorizontalBarSvg(document.getElementById("repSupplierPurSvg"), supEntries, {
      width: 540,
      height: 210,
      labelWidth: 165,
      emptyText: "No supplier purchases in period",
    });

    const monthMap = new Map();
    activePOs.forEach((po) => {
      const ym = String(po.purchaseDate || "").slice(0, 7);
      if (!ym) return;
      monthMap.set(ym, Math.round(((monthMap.get(ym) || 0) + po.totalAmount) * 100) / 100);
    });
    const monthPoints = Array.from(monthMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([ym, value]) => ({ label: ym, value }));
    renderHorizontalBarSvg(document.getElementById("repPurchaseTrendSvg"), monthPoints, {
      width: 680,
      height: 190,
      labelWidth: 110,
      barColor: "#10b981",
      accentColor: "#34d399",
      emptyText: "No monthly purchase trends for selected range",
    });

    const q = state.purSearch.trim().toLowerCase();
    const list = filteredPurchases.filter((po) => {
      if (!q) return true;
      const sup = getSupplier(po.supplierId);
      const supName = po.supplierName || (sup ? sup.supplierName : "");
      return `${po.poNumber} ${supName}`.toLowerCase().includes(q);
    });

    list.sort((a, b) => {
      switch (state.purSort) {
        case "amount_desc":
          return b.totalAmount - a.totalAmount;
        case "amount_asc":
          return a.totalAmount - b.totalAmount;
        case "date_desc":
        default:
          return (b.purchaseDate || "").localeCompare(a.purchaseDate || "");
      }
    });

    const catNote = state.categoryId ? " (filtered by date range; category filter applies to product sales & inventory)" : "";
    document.getElementById("repPurTableMeta").textContent = `Showing ${list.length} purchase order(s)${catNote}`;
    tbody.innerHTML = list.length === 0
      ? '<tr><td colspan="6" class="text-center text-muted py-4">No purchase orders match your filters.</td></tr>'
      : list
          .map((po) => {
            const sup = getSupplier(po.supplierId);
            const supName = po.supplierName || (sup ? sup.supplierName : `Supplier #${po.supplierId}`);
            const badge = po.purchaseStatus === "Received"
              ? '<span class="badge fm-badge-lime">Received</span>'
              : po.purchaseStatus === "Cancelled"
                ? '<span class="badge fm-badge-danger">Cancelled</span>'
                : '<span class="badge fm-badge-harvest">Pending</span>';
            return `
              <tr>
                <td class="small fw-semibold text-white fm-tabular-nums">${escapeHtml(po.poNumber)}</td>
                <td class="small fw-medium">${escapeHtml(supName)}</td>
                <td class="small fm-tabular-nums">${escapeHtml(formatDate(po.purchaseDate))}</td>
                <td class="small">${escapeHtml(po.paymentStatus)}</td>
                <td>${badge}</td>
                <td class="text-end small fw-bold text-success fm-tabular-nums">${escapeHtml(formatCurrency(po.totalAmount))}</td>
              </tr>
            `;
          })
          .join("");

    state.csvPayloads.purchases = {
      filename: "fresh-mart-purchase-report.csv",
      headers: ["PO Number", "Supplier", "Purchase Date", "Payment Status", "Purchase Status", "Total Amount (INR)"],
      rows: list.map((po) => {
        const sup = getSupplier(po.supplierId);
        const supName = po.supplierName || (sup ? sup.supplierName : `Supplier #${po.supplierId}`);
        return [po.poNumber, supName, po.purchaseDate, po.paymentStatus, po.purchaseStatus, po.totalAmount.toFixed(2)];
      }),
    };
  }

  function renderCustomersReport(activeOrders) {
    const tbody = document.getElementById("repCustTableBody");
    if (!can("products.view_customer")) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Customer report requires products.view_customer permission.</td></tr>';
      return;
    }
    if (state.loading) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Loading customers...</td></tr>';
      return;
    }

    const stats = state.customers.map((c) => {
      const custOrders = can("products.view_order")
        ? activeOrders.filter((o) => o.customerId !== null && Number(o.customerId) === Number(c.customerId))
        : [];
      const spend = Math.round(custOrders.reduce((s, o) => s + getOrderMetricValues(o).revenue, 0) * 100) / 100;
      const aov = custOrders.length > 0 ? Math.round((spend / custOrders.length) * 100) / 100 : 0;
      return {
        customerCode: c.customerCode,
        customerName: c.customerName,
        phone: c.phone || "—",
        city: c.city || "—",
        orderCount: custOrders.length,
        totalSpend: spend,
        aov,
      };
    });

    const topSpendEntries = [...stats]
      .sort((a, b) => b.totalSpend - a.totalSpend)
      .filter((c) => c.totalSpend > 0)
      .map((c) => ({ label: c.customerName, value: c.totalSpend }));
    renderHorizontalBarSvg(document.getElementById("repCustomerBarSvg"), topSpendEntries, {
      width: 540,
      height: 230,
      labelWidth: 145,
      emptyText: "No customer spending in selected period",
    });

    const orderingCustomers = stats.filter((c) => c.orderCount > 0).length;
    const walkInOrders = can("products.view_order")
      ? activeOrders.filter((o) => o.customerId === null).length
      : 0;
    document.getElementById("repCustomerCohortBox").innerHTML = `
      <div class="row g-2 mb-2">
        <div class="col-4">
          <div class="fm-pos-billing-summary text-center">
            <div class="text-muted">Total</div>
            <div class="fs-5 fw-bold text-white fm-tabular-nums">${stats.length}</div>
          </div>
        </div>
        <div class="col-4">
          <div class="fm-pos-billing-summary text-center">
            <div class="text-muted">With Orders</div>
            <div class="fs-5 fw-bold text-success fm-tabular-nums">${can("products.view_order") ? orderingCustomers : "—"}</div>
          </div>
        </div>
        <div class="col-4">
          <div class="fm-pos-billing-summary text-center">
            <div class="text-muted">Walk-In Sales</div>
            <div class="fs-5 fw-bold fm-tabular-nums" style="color: var(--fm-harvest-400);">${can("products.view_order") ? walkInOrders : "—"}</div>
          </div>
        </div>
      </div>
      <div class="fm-detail-box text-muted">
        Customer spending reflects live non-cancelled orders in the selected date range &amp; category filter.
      </div>
    `;

    const q = state.custSearch.trim().toLowerCase();
    const filtered = stats.filter((c) => {
      if (!q) return true;
      return `${c.customerCode} ${c.customerName} ${c.phone} ${c.city}`.toLowerCase().includes(q);
    });

    filtered.sort((a, b) => {
      switch (state.custSort) {
        case "orders_desc":
          return b.orderCount - a.orderCount || b.totalSpend - a.totalSpend;
        case "aov_desc":
          return b.aov - a.aov;
        case "name_asc":
          return a.customerName.localeCompare(b.customerName);
        case "spend_desc":
        default:
          return b.totalSpend - a.totalSpend || b.orderCount - a.orderCount;
      }
    });

    document.getElementById("repCustTableMeta").textContent = `Showing ${filtered.length} customer(s)`;
    tbody.innerHTML = filtered.length === 0
      ? '<tr><td colspan="7" class="text-center text-muted py-4">No customers match your search.</td></tr>'
      : filtered
          .map(
            (c) => `
            <tr>
              <td class="small fw-semibold text-white fm-tabular-nums">${escapeHtml(c.customerCode)}</td>
              <td class="small fw-semibold text-white">${escapeHtml(c.customerName)}</td>
              <td class="small fm-tabular-nums">${escapeHtml(c.phone)}</td>
              <td class="small">${escapeHtml(c.city)}</td>
              <td class="text-center small fw-semibold fm-tabular-nums">${c.orderCount}</td>
              <td class="text-end small fw-bold text-success fm-tabular-nums">${escapeHtml(formatCurrency(c.totalSpend))}</td>
              <td class="text-end small fm-tabular-nums">${escapeHtml(formatCurrency(c.aov))}</td>
            </tr>
          `
          )
          .join("");

    state.csvPayloads.customers = {
      filename: "fresh-mart-customer-report.csv",
      headers: ["Customer ID", "Customer Name", "Phone", "City", "Orders", "Total Spend (INR)", "Avg Order Value (INR)"],
      rows: filtered.map((c) => [c.customerCode, c.customerName, c.phone, c.city, c.orderCount, c.totalSpend.toFixed(2), c.aov.toFixed(2)]),
    };
  }

  /* ======================================================================
   * 5. CSV EXPORT ENGINE & NAVIGATION
   * ====================================================================== */
  function escapeCsvCell(value) {
    const str = String(value ?? "");
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function buildCsvString(headers, rows) {
    const lines = [headers.map(escapeCsvCell).join(",")];
    rows.forEach((row) => lines.push(row.map(escapeCsvCell).join(",")));
    return lines.join("\r\n");
  }

  function exportCsvForSection(sectionKey) {
    const payload = state.csvPayloads[sectionKey];
    if (!payload) {
      showToast("This report section is unavailable for export.", "warning");
      return "";
    }
    if (!payload.rows || payload.rows.length === 0) {
      showToast("No filtered rows to export for this report.", "warning");
      return "";
    }

    const csvContent = buildCsvString(payload.headers, payload.rows);
    if (typeof window.Blob === "function" && window.URL && typeof window.URL.createObjectURL === "function") {
      const blob = new window.Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", payload.filename);
      if (link.style) link.style.display = "none";
      document.body?.appendChild?.(link);
      link.click?.();
      document.body?.removeChild?.(link);
      window.URL.revokeObjectURL?.(url);
    }

    showToast(`Exported ${payload.rows.length} row(s) to ${payload.filename}`, "success");
    return csvContent;
  }

  function setActiveReportTab(tab) {
    const valid = ["sales", "products", "inventory", "purchases", "customers"];
    state.activeTab = valid.includes(tab) ? tab : "sales";

    const pairs = [
      ["sales", "repTabBtnSales", "repPanelSales"],
      ["products", "repTabBtnProducts", "repPanelProducts"],
      ["inventory", "repTabBtnInventory", "repPanelInventory"],
      ["purchases", "repTabBtnPurchases", "repPanelPurchases"],
      ["customers", "repTabBtnCustomers", "repPanelCustomers"],
    ];

    pairs.forEach(([key, btnId, panelId]) => {
      const active = key === state.activeTab;
      const btn = document.getElementById(btnId);
      const panel = document.getElementById(panelId);
      if (btn) {
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-selected", String(active));
      }
      if (panel) {
        panel.classList.toggle("d-none", !active);
      }
    });

    const selectEl = document.getElementById("repReportTypeSelect");
    if (selectEl) selectEl.value = state.activeTab;
  }

  function applyPeriodPreset(period) {
    state.period = period;
    const now = new Date();
    const todayStr = localIsoDate(now);

    if (period === "daily") {
      state.startDate = todayStr;
      state.endDate = todayStr;
    } else if (period === "weekly") {
      const startDt = new Date(now);
      startDt.setDate(startDt.getDate() - 6);
      state.startDate = localIsoDate(startDt);
      state.endDate = todayStr;
    } else if (period === "monthly") {
      state.startDate = `${todayStr.slice(0, 7)}-01`;
      state.endDate = todayStr;
    } else if (period === "yearly") {
      state.startDate = `${todayStr.slice(0, 4)}-01-01`;
      state.endDate = todayStr;
    } else if (period === "all") {
      state.startDate = "";
      state.endDate = "";
    }

    const startEl = document.getElementById("repStartDate");
    const endEl = document.getElementById("repEndDate");
    if (startEl) startEl.value = state.startDate;
    if (endEl) endEl.value = state.endDate;
  }

  function refreshAllReports() {
    const filteredOrders = getFilteredOrders();
    const activeOrders = filteredOrders.filter((o) => o.orderStatus !== "Cancelled");
    const filteredPurchases = getFilteredPurchases();

    renderKpis(filteredOrders, activeOrders, filteredPurchases);
    renderSalesReport(filteredOrders, activeOrders);
    renderProductsReport(activeOrders);
    renderInventoryReport();
    renderPurchasesReport(filteredPurchases);
    renderCustomersReport(activeOrders);
    renderIcons();
  }

  function populateCategoryFilter() {
    const select = document.getElementById("repCategoryFilter");
    if (!select) return;
    const opts = state.categories
      .map((c) => `<option value="${c.categoryId}">${escapeHtml(c.categoryName)}</option>`)
      .join("");
    select.innerHTML = `<option value="">All Categories</option>${opts}`;
    select.value = state.categoryId;
  }

  function resetAllFilters() {
    state.period = "all";
    state.startDate = "";
    state.endDate = "";
    state.categoryId = "";
    state.prodSearch = "";
    state.prodSort = "revenue_desc";
    state.prodPage = 1;
    state.invSearch = "";
    state.invSort = "val_desc";
    state.invPage = 1;
    state.purSearch = "";
    state.purSort = "date_desc";
    state.custSearch = "";
    state.custSort = "spend_desc";

    document.getElementById("repPeriodFilter").value = "all";
    document.getElementById("repStartDate").value = "";
    document.getElementById("repEndDate").value = "";
    document.getElementById("repCategoryFilter").value = "";
    document.getElementById("repProdSearchInput").value = "";
    document.getElementById("repProdSortSelect").value = "revenue_desc";
    document.getElementById("repInvSearchInput").value = "";
    document.getElementById("repInvSortSelect").value = "val_desc";
    document.getElementById("repPurSearchInput").value = "";
    document.getElementById("repPurSortSelect").value = "date_desc";
    document.getElementById("repCustSearchInput").value = "";
    document.getElementById("repCustSortSelect").value = "spend_desc";

    refreshAllReports();
    showToast("Report filters reset.", "info");
  }

  async function loadReportsData() {
    state.loading = true;
    state.errors = {};
    state.csvPayloads = {};
    refreshAllReports();

    const tasks = [];
    const runTask = (promise, onSuccess, errKey) =>
      promise
        .then(onSuccess)
        .catch((err) => {
          state.errors[errKey] = err && err.message ? err.message : "Failed to load data.";
        });

    if (can("products.view_product")) {
      tasks.push(
        runTask(
          api.get("/products/", { silentErrors: true }),
          (r) => {
            state.products = Array.isArray(r?.products)
              ? r.products.map((raw) => {
                  const p = api.keysToCamel(raw);
                  return {
                    productId: Number(p.productId),
                    productName: p.productName || "",
                    sku: p.sku || "",
                    categoryId: p.categoryId !== null && p.categoryId !== undefined ? Number(p.categoryId) : null,
                    costPrice: Number(p.costPrice || 0),
                    sellingPrice: Number(p.sellingPrice || 0),
                  };
                })
              : [];
          },
          "products"
        )
      );
    }

    if (can("products.view_category")) {
      tasks.push(
        runTask(
          api.get("/products/categories/", { silentErrors: true }),
          (r) => {
            state.categories = Array.isArray(r?.categories)
              ? r.categories.map((raw) => {
                  const c = api.keysToCamel(raw);
                  return { categoryId: Number(c.categoryId), categoryName: c.categoryName || "" };
                })
              : [];
          },
          "categories"
        )
      );
    }

    if (can("products.view_order")) {
      tasks.push(
        runTask(
          api.get("/products/orders/", { silentErrors: true }),
          (r) => {
            state.orders = Array.isArray(r?.orders)
              ? r.orders.map((raw) => {
                  const o = api.keysToCamel(raw);
                  return {
                    orderId: Number(o.orderId),
                    orderNumber: o.orderNumber || `ORD-${o.orderId}`,
                    customerId: o.customerId !== null && o.customerId !== undefined ? Number(o.customerId) : null,
                    orderDate: o.orderDate || "",
                    subtotal: Number(o.subtotal || 0),
                    taxAmount: Number(o.taxAmount || 0),
                    discountAmount: Number(o.discountAmount || 0),
                    totalAmount: Number(o.totalAmount || 0),
                    paymentMethod: o.paymentMethod || "—",
                    paymentStatus: o.paymentStatus || "Pending",
                    orderStatus: o.orderStatus || "Pending",
                    items: Array.isArray(o.items)
                      ? o.items.map((i) => ({
                          productId: Number(i.productId),
                          productName: i.productName || `Product #${i.productId}`,
                          quantity: Number(i.quantity || 0),
                          unitPrice: Number(i.unitPrice || 0),
                          subtotal: Number(i.subtotal || 0),
                        }))
                      : [],
                  };
                })
              : [];
          },
          "orders"
        )
      );
    }

    if (can("products.view_purchase")) {
      tasks.push(
        runTask(
          api.get("/products/purchases/", { silentErrors: true }),
          (r) => {
            state.purchases = Array.isArray(r?.purchases)
              ? r.purchases.map((raw) => {
                  const p = api.keysToCamel(raw);
                  return {
                    purchaseId: Number(p.purchaseId),
                    poNumber: p.invoiceNumber || `PO #${p.purchaseId}`,
                    supplierId: Number(p.supplierId),
                    supplierName: p.supplierName || "",
                    purchaseDate: p.purchaseDate || "",
                    totalAmount: Number(p.totalAmount || 0),
                    paymentStatus: p.paymentStatus || "Pending",
                    purchaseStatus: p.purchaseStatus || "Pending",
                  };
                })
              : [];
          },
          "purchases"
        )
      );
    }

    if (can("products.view_supplier")) {
      tasks.push(
        runTask(
          api.get("/products/suppliers/", { silentErrors: true }),
          (r) => {
            state.suppliers = Array.isArray(r?.suppliers)
              ? r.suppliers.map((raw) => {
                  const s = api.keysToCamel(raw);
                  return { supplierId: Number(s.supplierId), supplierName: s.supplierName || "" };
                })
              : [];
          },
          "suppliers"
        )
      );
    }

    if (can("products.view_customer")) {
      tasks.push(
        runTask(
          api.get("/products/customers/", { silentErrors: true }),
          (r) => {
            state.customers = Array.isArray(r?.customers)
              ? r.customers.map((raw) => {
                  const c = api.keysToCamel(raw);
                  return {
                    customerId: Number(c.customerId),
                    customerCode: c.customerCode || "",
                    customerName: c.customerName || "",
                    phone: c.phone || "",
                    city: c.city || "",
                  };
                })
              : [];
          },
          "customers"
        )
      );
    }

    if (can("products.view_inventorybatch")) {
      tasks.push(
        runTask(
          api.get("/products/inventory/batches/", { silentErrors: true }),
          (r) => {
            state.batches = Array.isArray(r?.batches)
              ? r.batches.map((b) => ({ productId: Number(b.product_id), batchId: Number(b.batch_id) }))
              : [];
          },
          "batches"
        )
      );
      tasks.push(
        runTask(
          api.get("/products/inventory/stock-summary/", { silentErrors: true }),
          (r) => {
            state.stockSummary = Array.isArray(r?.stock_summary)
              ? r.stock_summary.map((s) => ({
                  productId: Number(s.product_id),
                  productName: s.product_name || "",
                  sku: s.sku || "",
                  totalStock: Number(s.total_stock || 0),
                }))
              : [];
          },
          "stockSummary"
        )
      );
      tasks.push(
        runTask(
          api.get("/products/inventory/low-stock/", { silentErrors: true }),
          (r) => { state.lowStockCount = Number(r?.count || 0); },
          "lowStock"
        )
      );
      tasks.push(
        runTask(
          api.get("/products/inventory/expiry-alerts/", { silentErrors: true }),
          (r) => {
            state.expiryAlerts = {
              expiredCount: Number(r?.expired_count || 0),
              expiringSoonCount: Number(r?.expiring_soon_count || 0),
              safeCount: Number(r?.safe_count || 0),
            };
          },
          "expiryAlerts"
        )
      );
    }

    if (can("products.view_stockmovement")) {
      tasks.push(
        runTask(
          api.get("/products/inventory/stock-movements/", { silentErrors: true }),
          (r) => {
            state.stockMovements = Array.isArray(r?.stock_movements)
              ? r.stock_movements.map((m) => ({
                  productId: Number(m.product_id),
                  movementType: m.movement_type || "",
                  quantity: Number(m.quantity || 0),
                  movementDate: m.movement_date || "",
                }))
              : [];
          },
          "stockMovements"
        )
      );
    }

    await Promise.allSettled(tasks);
    state.loading = false;
    applyPermissionControls();
    populateCategoryFilter();
    refreshAllReports();
  }

  function bindEvents() {
    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-retry-reports]")) {
        loadReportsData();
      }
    });

    document.getElementById("repRefreshBtn")?.addEventListener("click", async () => {
      await loadReportsData();
      showToast("Analytics reports refreshed.", "success");
    });

    document.getElementById("repPeriodFilter")?.addEventListener("change", (e) => {
      applyPeriodPreset(e.target.value);
      refreshAllReports();
    });

    const handleCustomDate = () => {
      state.period = "custom";
      state.startDate = document.getElementById("repStartDate").value;
      state.endDate = document.getElementById("repEndDate").value;
      document.getElementById("repPeriodFilter").value = "custom";
      refreshAllReports();
    };
    document.getElementById("repStartDate")?.addEventListener("change", handleCustomDate);
    document.getElementById("repEndDate")?.addEventListener("change", handleCustomDate);

    document.getElementById("repCategoryFilter")?.addEventListener("change", (e) => {
      state.categoryId = e.target.value;
      state.prodPage = 1;
      state.invPage = 1;
      refreshAllReports();
    });

    document.getElementById("repReportTypeSelect")?.addEventListener("change", (e) => {
      setActiveReportTab(e.target.value);
    });

    ["repTabBtnSales", "repTabBtnProducts", "repTabBtnInventory", "repTabBtnPurchases", "repTabBtnCustomers"].forEach((btnId) => {
      document.getElementById(btnId)?.addEventListener("click", (e) => {
        const target = e.currentTarget?.getAttribute?.("data-rep-tab") || btnId.replace("repTabBtn", "").toLowerCase();
        setActiveReportTab(target);
      });
    });

    document.getElementById("repResetFiltersBtn")?.addEventListener("click", resetAllFilters);

    document.getElementById("repProdSearchInput")?.addEventListener("input", (e) => {
      state.prodSearch = e.target.value;
      state.prodPage = 1;
      renderProductsReport(getFilteredOrders().filter((o) => o.orderStatus !== "Cancelled"));
    });
    document.getElementById("repProdSortSelect")?.addEventListener("change", (e) => {
      state.prodSort = e.target.value;
      state.prodPage = 1;
      renderProductsReport(getFilteredOrders().filter((o) => o.orderStatus !== "Cancelled"));
    });
    document.getElementById("repProdPrevBtn")?.addEventListener("click", () => {
      if (state.prodPage > 1) {
        state.prodPage -= 1;
        renderProductsReport(getFilteredOrders().filter((o) => o.orderStatus !== "Cancelled"));
      }
    });
    document.getElementById("repProdNextBtn")?.addEventListener("click", () => {
      state.prodPage += 1;
      renderProductsReport(getFilteredOrders().filter((o) => o.orderStatus !== "Cancelled"));
    });

    document.getElementById("repInvSearchInput")?.addEventListener("input", (e) => {
      state.invSearch = e.target.value;
      state.invPage = 1;
      renderInventoryReport();
    });
    document.getElementById("repInvSortSelect")?.addEventListener("change", (e) => {
      state.invSort = e.target.value;
      state.invPage = 1;
      renderInventoryReport();
    });
    document.getElementById("repInvPrevBtn")?.addEventListener("click", () => {
      if (state.invPage > 1) {
        state.invPage -= 1;
        renderInventoryReport();
      }
    });
    document.getElementById("repInvNextBtn")?.addEventListener("click", () => {
      state.invPage += 1;
      renderInventoryReport();
    });

    document.getElementById("repPurSearchInput")?.addEventListener("input", (e) => {
      state.purSearch = e.target.value;
      renderPurchasesReport(getFilteredPurchases());
    });
    document.getElementById("repPurSortSelect")?.addEventListener("change", (e) => {
      state.purSort = e.target.value;
      renderPurchasesReport(getFilteredPurchases());
    });

    document.getElementById("repCustSearchInput")?.addEventListener("input", (e) => {
      state.custSearch = e.target.value;
      renderCustomersReport(getFilteredOrders().filter((o) => o.orderStatus !== "Cancelled"));
    });
    document.getElementById("repCustSortSelect")?.addEventListener("change", (e) => {
      state.custSort = e.target.value;
      renderCustomersReport(getFilteredOrders().filter((o) => o.orderStatus !== "Cancelled"));
    });

    document.getElementById("repExportActiveCsvBtn")?.addEventListener("click", () => exportCsvForSection(state.activeTab));
    document.getElementById("exportSalesCsvBtn")?.addEventListener("click", () => exportCsvForSection("sales"));
    document.getElementById("exportProductsCsvBtn")?.addEventListener("click", () => exportCsvForSection("products"));
    document.getElementById("exportInventoryCsvBtn")?.addEventListener("click", () => exportCsvForSection("inventory"));
    document.getElementById("exportPurchasesCsvBtn")?.addEventListener("click", () => exportCsvForSection("purchases"));
    document.getElementById("exportCustomersCsvBtn")?.addEventListener("click", () => exportCsvForSection("customers"));

    document.getElementById("repPrintBtn")?.addEventListener("click", () => {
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
    setActiveReportTab(getAvailableReportTabs()[0] || "sales");
    if (can("products.view_purchase")) {
      loadReportsData();
    } else {
      state.loading = false;
      refreshAllReports();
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
