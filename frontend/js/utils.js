/**
 * Fresh Mart Reusable Frontend Utilities
 * Pure client-side helpers (no backend API calls).
 */
(function (window, document) {
  "use strict";

  const SESSION_KEY = "freshmart_demo_session";

  const DEFAULT_SESSION = {
    authenticated: false,
    username: "Guest",
    fullName: "Guest",
    role: "Staff",
    is_staff: false,
    is_superuser: false,
    permissions: [],
  };

  function getSession() {
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.username) {
          return parsed;
        }
      }
    } catch (err) {
      // Fallback safely when localStorage is unavailable
    }
    return { ...DEFAULT_SESSION };
  }

  function setSession(session) {
    try {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (err) {
      // Ignore storage quota / privacy mode errors
    }
  }

  function clearSession() {
    try {
      window.localStorage.removeItem(SESSION_KEY);
    } catch (err) {
      // Ignore storage errors
    }
  }

  function escapeHtml(value) {
    if (value === null || value === undefined) {
      return "";
    }
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatCurrency(value) {
    const num = Number(value || 0);
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number.isNaN(num) ? 0 : num);
  }

  function formatUnit(unit, qty = null) {
    const raw = String(unit || "").trim();
    if (!raw) return "pcs";
    const lower = raw.toLowerCase();
    const map = {
      ltr: "L",
      liter: "L",
      liters: "L",
      litre: "L",
      litres: "L",
      l: "L",
      kilogram: "kg",
      kilograms: "kg",
      kg: "kg",
      gram: "g",
      grams: "g",
      gm: "g",
      gms: "g",
      g: "g",
      ml: "ml",
      milliliter: "ml",
      millilitre: "ml",
      piece: "pieces",
      pieces: "pieces",
      pc: "pieces",
      pcs: "pieces",
      pkt: "pack",
      pk: "pack",
      packet: qty === 1 ? "pack" : "packs",
      packets: "packs",
      pack: qty === 1 ? "pack" : "packs",
      packs: "packs",
    };
    return map[lower] || raw;
  }

  function getTimeGreeting(date = new Date()) {
    const hr = date.getHours();
    if (hr < 12) return "Good morning";
    if (hr < 17) return "Good afternoon";
    return "Good evening";
  }

  function formatDate(value) {
    if (!value) {
      return "—";
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return String(value);
    }
    return parsed.toLocaleDateString("en-IN", {
      year: "numeric",
      month: "short",
      day: "2-digit",
    });
  }

  function formatDateTime(value) {
    if (!value) {
      return "—";
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return String(value);
    }
    return parsed.toLocaleString("en-IN", {
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function renderIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons();
    }
  }

  function animateCounter(el, targetValue, formatter = (v) => String(Math.round(v)), duration = 420) {
    if (!el) return;
    const end = Number(targetValue || 0);
    const reducedMotion =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion || typeof window.requestAnimationFrame !== "function") {
      el.textContent = formatter(end);
      return;
    }

    const startTime = performance.now();
    function step(now) {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = formatter(end * eased);
      if (progress < 1) {
        window.requestAnimationFrame(step);
      } else {
        el.textContent = formatter(end);
      }
    }
    window.requestAnimationFrame(step);
  }

  function showToast(message, variant = "success") {
    const container = document.getElementById("fmToastContainer");
    if (!container || !window.bootstrap) {
      return;
    }

    const bgMap = {
      success: "text-bg-success",
      danger: "text-bg-danger",
      warning: "text-bg-warning",
      info: "text-bg-dark",
    };

    const toastEl = document.createElement("div");
    toastEl.className = `toast align-items-center border-0 shadow ${bgMap[variant] || "text-bg-success"}`;
    toastEl.setAttribute("role", "status");
    toastEl.innerHTML = `
      <div class="d-flex">
        <div class="toast-body fw-medium">${escapeHtml(message)}</div>
        <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button>
      </div>
    `;

    container.appendChild(toastEl);
    const toast = new window.bootstrap.Toast(toastEl, { delay: 3200 });
    toastEl.addEventListener("hidden.bs.toast", () => toastEl.remove());
    toast.show();
  }

  function confirmAction({
    title = "Confirm Action",
    message = "Are you sure you want to proceed?",
    confirmText = "Confirm",
    confirmVariant = "danger",
  } = {}) {
    return new Promise((resolve) => {
      const modalEl = document.getElementById("fmConfirmModal");
      if (!modalEl || !window.bootstrap) {
        resolve(window.confirm(message));
        return;
      }

      const titleEl = document.getElementById("fmConfirmModalLabel");
      const bodyEl = document.getElementById("fmConfirmModalBody");
      const okBtn = document.getElementById("fmConfirmModalOkBtn");

      titleEl.textContent = title;
      bodyEl.textContent = message;
      okBtn.textContent = confirmText;
      okBtn.className = `btn btn-${confirmVariant}`;

      const modal = window.bootstrap.Modal.getOrCreateInstance(modalEl);
      let settled = false;

      const onConfirm = () => {
        settled = true;
        cleanup();
        modal.hide();
        resolve(true);
      };

      const onHidden = () => {
        if (!settled) {
          cleanup();
          resolve(false);
        }
      };

      function cleanup() {
        okBtn.removeEventListener("click", onConfirm);
        modalEl.removeEventListener("hidden.bs.modal", onHidden);
      }

      okBtn.addEventListener("click", onConfirm);
      modalEl.addEventListener("hidden.bs.modal", onHidden);
      modal.show();
    });
  }

  window.FreshMartUtils = {
    getSession,
    setSession,
    clearSession,
    escapeHtml,
    formatCurrency,
    formatUnit,
    getTimeGreeting,
    formatDate,
    formatDateTime,
    renderIcons,
    animateCounter,
    showToast,
    confirmAction,
  };
})(window, document);
