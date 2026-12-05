/**
 * Fresh Mart Shared Application Layout (Layered Background, Sidebar, Topbar & Auth Guard)
 * Verifies real Django session authentication and permissions before displaying protected modules.
 */
(function (window, document) {
  "use strict";

  const NAV_SECTIONS = [
    {
      section: "Core",
      items: [
        { id: "dashboard", label: "Dashboard", icon: "layout-dashboard", href: "dashboard.html", ready: true, requiredPerm: null },
        { id: "pos", label: "POS & Billing", icon: "receipt", href: "pos.html", ready: true, requiredPerm: "products.add_order" },
      ],
    },
    {
      section: "Catalog & Stock",
      items: [
        { id: "products", label: "Products & Categories", icon: "package", href: "products.html", ready: true, requiredPerm: "products.view_product" },
        { id: "inventory", label: "Inventory", icon: "boxes", href: "inventory.html", ready: true, requiredPerm: "products.view_inventorybatch" },
        { id: "alerts", label: "Stock & Expiry Alerts", icon: "alert-triangle", href: "alerts.html", ready: true, requiredPerm: "products.view_inventorybatch" },
      ],
    },
    {
      section: "Operations",
      items: [
        { id: "purchases", label: "Purchases", icon: "shopping-bag", href: "purchases.html", ready: true, requiredPerm: "products.view_purchase" },
        { id: "suppliers", label: "Suppliers", icon: "truck", href: "suppliers.html", ready: true, requiredPerm: "products.view_supplier" },
        { id: "customers_orders", label: "Customers & Orders", icon: "users", href: "customers-orders.html", ready: true, requiredPerm: "products.view_order" },
      ],
    },
    {
      section: "Analytics",
      items: [
        { id: "reports", label: "Sales Reports", icon: "bar-chart-3", href: "reports.html", ready: true, requiredPerm: "products.view_purchase" },
      ],
    },
  ];

  function hasRequiredPerm(session, requiredPerm) {
    if (!requiredPerm) return true;
    if (!session || !session.authenticated) return false;
    if (window.FreshMartApi && window.FreshMartApi.auth) {
      return window.FreshMartApi.auth.hasPermission(session, requiredPerm);
    }
    if (session.is_superuser) return true;
    return Array.isArray(session.permissions) && session.permissions.includes(requiredPerm);
  }

  function findNavItem(pageId) {
    for (let i = 0; i < NAV_SECTIONS.length; i += 1) {
      const found = NAV_SECTIONS[i].items.find((item) => item.id === pageId);
      if (found) return found;
    }
    return null;
  }

  function buildAmbientLayerHtml() {
    const leafSvg = `
      <svg viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M22 98C22 52 54 20 100 18C98 64 66 96 22 98Z" fill="currentColor"/>
        <path d="M22 98C46 74 72 48 100 18" stroke="#ffffff" stroke-width="2" stroke-opacity="0.35"/>
      </svg>
    `;
    return `
      <div class="fm-ambient-canvas" aria-hidden="true">
        <div class="fm-bg-orb fm-bg-orb--1"></div>
        <div class="fm-bg-orb fm-bg-orb--2"></div>
        <div class="fm-bg-orb fm-bg-orb--3"></div>
        <div class="fm-botanical-accent fm-botanical-accent--tr">${leafSvg}</div>
        <div class="fm-botanical-accent fm-botanical-accent--bl">${leafSvg}</div>
      </div>
    `;
  }

  function buildSidebarHtml(activePage, session) {
    const isAdmin = Boolean(session.is_superuser || session.role === "Admin");
    const esc = window.FreshMartUtils.escapeHtml;

    const navHtml = NAV_SECTIONS.map((group) => {
      const visibleItems = group.items.filter((item) => hasRequiredPerm(session, item.requiredPerm));
      if (visibleItems.length === 0) return "";

      const linksHtml = visibleItems
        .map((item) => {
          const isActive = item.id === activePage;
          const badgeHtml = item.ready ? "" : '<span class="fm-nav-badge">Soon</span>';
          const comingAttr = item.ready ? "" : `data-coming-soon="${esc(item.label)}"`;
          return `
            <a
              href="${item.href}"
              class="fm-nav-link ${isActive ? "active" : ""}"
              data-nav-item="${item.id}"
              ${comingAttr}
            >
              <i data-lucide="${item.icon}" class="fm-icon" aria-hidden="true"></i>
              <span>${esc(item.label)}</span>
              ${badgeHtml}
            </a>
          `;
        })
        .join("");

      return `
        <div class="fm-nav-section-label">${esc(group.section)}</div>
        ${linksHtml}
      `;
    }).join("");

    return `
      <div id="fmSidebarBackdrop" class="fm-sidebar-backdrop" aria-hidden="true"></div>
      <aside id="fmSidebar" class="fm-sidebar" aria-label="Primary Navigation">
        <div class="fm-sidebar-header">
          <a href="dashboard.html" class="fm-brand">
            <span class="fm-brand-icon" aria-hidden="true">
              <i data-lucide="shopping-basket" class="fm-icon"></i>
            </span>
            <span>
              <span class="fm-brand-title d-block">Fresh Mart</span>
              <span class="fm-brand-subtitle d-block">Retail Suite</span>
            </span>
          </a>
          <button
            id="fmSidebarCloseBtn"
            type="button"
            class="btn btn-sm btn-outline-light border-0 d-lg-none"
            aria-label="Close navigation menu"
          >
            <i data-lucide="x" class="fm-icon"></i>
          </button>
        </div>

        <nav class="fm-sidebar-nav" aria-label="Store Modules">
          ${navHtml}
        </nav>

        <div class="fm-sidebar-footer">
          <div class="d-flex align-items-center justify-content-between small">
            <span class="text-muted">Workspace Role</span>
            <span class="fm-role-badge ${isAdmin ? "fm-role-badge--admin" : "fm-role-badge--staff"}">
              ${esc(session.role || "Staff")}
            </span>
          </div>
        </div>
      </aside>
    `;
  }

  function buildTopbarHtml(pageTitle, session) {
    const isAdmin = Boolean(session.is_superuser || session.role === "Admin");
    const esc = window.FreshMartUtils.escapeHtml;
    const greeting =
      typeof window.FreshMartUtils.getTimeGreeting === "function"
        ? window.FreshMartUtils.getTimeGreeting()
        : "Welcome back";
    const displayName = session.fullName || session.username || "Team Member";
    const canViewAlerts = hasRequiredPerm(session, "products.view_inventorybatch");

    const notifItemHtml = canViewAlerts
      ? `<li class="px-3 py-2 small">
           <div class="fw-semibold text-white mb-1">Inventory &amp; Expiry Watch</div>
           <div id="fmTopbarNotifSummary" class="text-muted mb-2">Open Stock &amp; Expiry Alerts to review flagged items.</div>
           <a href="alerts.html" class="btn btn-fm-primary btn-sm w-100">Open Alerts Center</a>
         </li>`
      : `<li class="px-3 py-2 small">
           <div class="fw-semibold text-white mb-1">Store Notifications</div>
           <div class="text-muted mb-0">Signed in as ${esc(session.role || "Staff")}. POS &amp; order workflows active.</div>
         </li>`;

    return `
      <header class="fm-topbar">
        <div class="d-flex align-items-center gap-3 min-w-0">
          <button
            id="fmSidebarToggleBtn"
            type="button"
            class="btn btn-fm-outline btn-sm d-lg-none"
            aria-controls="fmSidebar"
            aria-expanded="false"
            aria-label="Open navigation menu"
          >
            <i data-lucide="menu" class="fm-icon"></i>
          </button>
          <div class="fm-topbar-title-group">
            <span id="fmTopbarGreeting" class="fm-topbar-greeting">${esc(greeting)}, ${esc(displayName)}</span>
            <div class="d-flex align-items-center gap-2 flex-wrap">
              <h1 class="fm-page-heading">${esc(pageTitle)}</h1>
              <span class="fm-prototype-pill d-none d-sm-inline-block">Forest Glass</span>
            </div>
          </div>
        </div>

        <div class="d-flex align-items-center gap-2 flex-grow-1 justify-content-end">
          <form id="fmTopbarSearchForm" class="fm-topbar-search d-none d-md-block" role="search">
            <i data-lucide="search" class="fm-icon fm-topbar-search-icon" aria-hidden="true"></i>
            <label for="fmTopbarSearchInput" class="visually-hidden">Quick search workspace</label>
            <input
              id="fmTopbarSearchInput"
              type="search"
              class="form-control form-control-sm"
              placeholder="Search items, orders, SKUs..."
            >
          </form>

          <div class="dropdown">
            <button
              id="fmTopbarNotifBtn"
              type="button"
              class="fm-topbar-icon-btn"
              data-bs-toggle="dropdown"
              aria-expanded="false"
              aria-label="Notifications"
            >
              <i data-lucide="bell" class="fm-icon" aria-hidden="true"></i>
              <span id="fmTopbarNotifDot" class="fm-notif-dot d-none" aria-hidden="true"></span>
            </button>
            <ul id="fmNotifDropdownMenu" class="dropdown-menu dropdown-menu-end" style="min-width: 260px;">
              ${notifItemHtml}
            </ul>
          </div>

          <div class="dropdown">
            <button
              type="button"
              class="fm-user-chip dropdown-toggle"
              data-bs-toggle="dropdown"
              aria-expanded="false"
            >
              <i data-lucide="user-circle" class="fm-icon" style="color: #34d399;" aria-hidden="true"></i>
              <span id="fmTopbarUsername" class="small fw-semibold d-none d-sm-inline">${esc(session.username)}</span>
              <span id="fmTopbarRole" class="fm-role-badge ${isAdmin ? "fm-role-badge--admin" : "fm-role-badge--staff"}">
                ${esc(session.role || "Staff")}
              </span>
            </button>
            <ul class="dropdown-menu dropdown-menu-end">
              <li class="px-3 py-1 small text-muted">${esc(displayName)}</li>
              <li><hr class="dropdown-divider my-1"></li>
              <li>
                <button type="button" class="dropdown-item text-danger d-flex align-items-center gap-2" id="fmLogoutBtn">
                  <i data-lucide="log-out" class="fm-icon"></i>
                  <span>Sign Out</span>
                </button>
              </li>
            </ul>
          </div>
        </div>
      </header>
    `;
  }

  function buildGlobalOverlaysHtml() {
    return `
      <div id="fmToastContainer" class="toast-container position-fixed bottom-0 end-0 p-3" aria-live="polite" aria-atomic="true"></div>
      <div class="modal fade" id="fmConfirmModal" tabindex="-1" aria-labelledby="fmConfirmModalLabel" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content border-0 shadow">
            <div class="modal-header border-bottom">
              <h2 class="modal-title fs-5 fw-bold" id="fmConfirmModalLabel">Confirm Action</h2>
              <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
            </div>
            <div class="modal-body" id="fmConfirmModalBody">Are you sure?</div>
            <div class="modal-footer border-top">
              <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
              <button type="button" class="btn btn-danger" id="fmConfirmModalOkBtn">Confirm</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderRestrictedPanel(mainSlot, pageTitle) {
    const esc = window.FreshMartUtils.escapeHtml;
    mainSlot.innerHTML = `
      <div class="fm-card p-4 text-center mx-auto my-4" style="max-width: 520px;">
        <div class="mb-2 text-danger">
          <i data-lucide="shield-alert" style="width: 40px; height: 40px;"></i>
        </div>
        <h2 class="h5 fw-bold mb-2 text-white">Permission Required</h2>
        <p class="small text-muted mb-3">
          Your Django account does not have permission to view <strong>${esc(pageTitle)}</strong>.
        </p>
        <a href="dashboard.html" class="btn btn-fm-primary btn-sm">Return to Dashboard</a>
      </div>
    `;
  }

  function bindShellEvents(shell, mainSlot) {
    const sidebar = document.getElementById("fmSidebar");
    const backdrop = document.getElementById("fmSidebarBackdrop");
    const toggleBtn = document.getElementById("fmSidebarToggleBtn");
    const closeBtn = document.getElementById("fmSidebarCloseBtn");
    const logoutBtn = document.getElementById("fmLogoutBtn");

    function setSidebarOpen(open) {
      if (!sidebar || !backdrop) return;
      sidebar.classList.toggle("is-open", open);
      backdrop.classList.toggle("is-open", open);
      if (toggleBtn) {
        toggleBtn.setAttribute("aria-expanded", String(open));
      }
    }

    if (toggleBtn) toggleBtn.addEventListener("click", () => setSidebarOpen(true));
    if (closeBtn) closeBtn.addEventListener("click", () => setSidebarOpen(false));
    if (backdrop) backdrop.addEventListener("click", () => setSidebarOpen(false));

    const findLocalSearchInput = () => {
      const ids = [
        "prodSearchInput",
        "posSearchInput",
        "orderSearchInput",
        "supSearchInput",
        "custSearchInput",
        "ordSearchInput",
        "purSearchInput",
        "batchSearchInput",
        "lowSearchInput",
      ];
      for (let i = 0; i < ids.length; i += 1) {
        const el = document.getElementById(ids[i]);
        if (el) return el;
      }
      return null;
    };

    const topSearchInput = document.getElementById("fmTopbarSearchInput");
    const topSearchForm = document.getElementById("fmTopbarSearchForm");
    if (topSearchInput) {
      topSearchInput.addEventListener("input", () => {
        const localInput = findLocalSearchInput();
        if (localInput) {
          localInput.value = topSearchInput.value;
          localInput.dispatchEvent(new window.Event("input", { bubbles: true }));
        }
      });
    }
    if (topSearchForm && topSearchInput) {
      topSearchForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const localInput = findLocalSearchInput();
        if (localInput) {
          localInput.value = topSearchInput.value;
          localInput.dispatchEvent(new window.Event("input", { bubbles: true }));
          localInput.focus();
          return;
        }
        const term = topSearchInput.value.trim();
        if (term) {
          window.location.href = `products.html?q=${encodeURIComponent(term)}`;
        }
      });
    }

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        setSidebarOpen(false);
      }
    });

    if (logoutBtn) {
      logoutBtn.addEventListener("click", async () => {
        const ok = await window.FreshMartUtils.confirmAction({
          title: "Sign Out",
          message: "End your Fresh Mart session and return to the sign-in page?",
          confirmText: "Sign Out",
          confirmVariant: "danger",
        });
        if (!ok) return;

        try {
          if (window.FreshMartApi && window.FreshMartApi.auth) {
            await window.FreshMartApi.auth.logout();
          }
        } catch (err) {
          // Even if session already expired, clear local cache and redirect
        }
        window.FreshMartUtils.clearSession();
        window.location.href = "login.html";
      });
    }
  }

  async function initLayout() {
    const shell = document.getElementById("appShell");
    const mainSlot = document.getElementById("appMainContent");
    if (!shell || !mainSlot) {
      return;
    }

    // Keep shell hidden until Django session verification completes
    shell.style.visibility = "hidden";

    const api = window.FreshMartApi;
    if (!api || !api.auth) {
      window.location.href = "login.html";
      return;
    }

    let user;
    try {
      user = await api.auth.getCurrentUser();
    } catch (err) {
      window.FreshMartUtils.clearSession();
      window.location.href = "login.html";
      return;
    }

    if (!user || !user.authenticated) {
      window.FreshMartUtils.clearSession();
      window.location.href = "login.html";
      return;
    }

    const session = {
      authenticated: true,
      username: user.username,
      fullName: user.full_name || user.username,
      role: user.role || (user.is_superuser ? "Admin" : "Staff"),
      is_staff: Boolean(user.is_staff),
      is_superuser: Boolean(user.is_superuser),
      permissions: Array.isArray(user.permissions) ? user.permissions : [],
    };
    window.FreshMartUtils.setSession(session);
    window.FreshMartSessionUser = session;

    const activePage = shell.getAttribute("data-active-page") || "dashboard";
    const pageTitle = shell.getAttribute("data-page-title") || "Dashboard";
    const navMeta = findNavItem(activePage);
    const allowed = !navMeta || hasRequiredPerm(session, navMeta.requiredPerm);

    document.body.insertAdjacentHTML("afterbegin", buildAmbientLayerHtml());
    mainSlot.classList.add("fm-fade-up");

    if (!allowed) {
      renderRestrictedPanel(mainSlot, pageTitle);
    }

    const wrapper = document.createElement("div");
    wrapper.className = "fm-main-wrapper";
    wrapper.innerHTML = buildTopbarHtml(pageTitle, session);
    wrapper.appendChild(mainSlot);

    shell.innerHTML = buildSidebarHtml(activePage, session);
    shell.appendChild(wrapper);
    document.body.insertAdjacentHTML("beforeend", buildGlobalOverlaysHtml());

    shell.style.visibility = "";
    window.FreshMartUtils.renderIcons();
    bindShellEvents(shell, mainSlot);

    document.dispatchEvent(new CustomEvent("freshmart:session-ready", { detail: session }));
  }

  window.FreshMartLayout = {
    setAlertBadge(count, summaryText) {
      const dot = document.getElementById("fmTopbarNotifDot");
      const summary = document.getElementById("fmTopbarNotifSummary");
      if (dot) dot.classList.toggle("d-none", !(Number(count) > 0));
      if (summary && summaryText) summary.textContent = summaryText;
    },
  };

  document.addEventListener("DOMContentLoaded", initLayout);
})(window, document);
