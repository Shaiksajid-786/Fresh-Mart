/**
 * Fresh Mart Shared Django API Client
 * Handles same-origin session cookies, CSRF tokens, HTTP status errors, and case mapping.
 */
(function (window, document) {
  "use strict";

  const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

  const config = {
    apiBase: typeof window.FRESHMART_API_BASE === "string" ? window.FRESHMART_API_BASE : "",
    csrfPath: "/products/csrf/",
    loginPage: "login.html",
  };

  class ApiError extends Error {
    constructor(message, status = 0, data = null, isNetworkError = false) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.data = data;
      this.isNetworkError = isNetworkError;
    }
  }

  function configure(options = {}) {
    if (typeof options.apiBase === "string") {
      config.apiBase = options.apiBase.replace(/\/+$/, "");
    }
    if (typeof options.csrfPath === "string") {
      config.csrfPath = options.csrfPath;
    }
    if (typeof options.loginPage === "string") {
      config.loginPage = options.loginPage;
    }
  }

  function buildUrl(path) {
    if (/^https?:\/\//i.test(path)) return path;
    const base = config.apiBase.replace(/\/+$/, "");
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    return `${base}${cleanPath}`;
  }

  function getCookie(name) {
    if (!document || !document.cookie) return "";
    const prefix = `${name}=`;
    const parts = document.cookie.split(";");
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i].trim();
      if (part.startsWith(prefix)) {
        return decodeURIComponent(part.slice(prefix.length));
      }
    }
    return "";
  }

  async function ensureCsrfToken(forceRefresh = false) {
    let token = forceRefresh ? "" : getCookie("csrftoken");
    if (token) return token;

    const response = await fetch(buildUrl(config.csrfPath), {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      throw new ApiError("Unable to initialize CSRF protection.", response.status);
    }

    token = getCookie("csrftoken");
    return token;
  }

  async function parseResponseBody(response) {
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("application/json")) {
      try {
        return await response.json();
      } catch (err) {
        return null;
      }
    }
    try {
      const text = await response.text();
      return text ? { rawText: text } : null;
    } catch (err) {
      return null;
    }
  }

  function formatErrorMessage(status, data) {
    if (data && typeof data === "object") {
      const base = data.error || data.message || "";
      if (Array.isArray(data.missing_fields) && data.missing_fields.length > 0) {
        return `${base || "Missing required fields"}: ${data.missing_fields.join(", ")}`;
      }
      if (base) return String(base);
    }
    if (status === 400) return "Invalid request data. Please check your input.";
    if (status === 401) return "Authentication required. Please log in.";
    if (status === 403) return "You do not have permission to perform this action.";
    if (status === 404) return "Requested resource was not found.";
    if (status >= 500) return "Server error occurred. Please try again.";
    return "Request failed.";
  }

  function notifyError(message) {
    if (window.FreshMartUtils && typeof window.FreshMartUtils.showToast === "function") {
      window.FreshMartUtils.showToast(message, "danger");
    }
  }

  function redirectToLogin() {
    if (!window.location) return;
    const current = window.location.pathname || "";
    if (!current.endsWith(`/${config.loginPage}`) && current !== "/") {
      window.location.href = config.loginPage;
    }
  }

  async function request(path, options = {}) {
    const method = String(options.method || "GET").toUpperCase();
    const headers = {
      Accept: "application/json",
      ...(options.headers || {}),
    };

    const fetchOptions = {
      method,
      credentials: "same-origin",
      headers,
    };

    if (options.body !== undefined) {
      if (typeof options.body === "string") {
        fetchOptions.body = options.body;
      } else {
        fetchOptions.body = JSON.stringify(options.body);
        if (!headers["Content-Type"]) {
          headers["Content-Type"] = "application/json";
        }
      }
    }

    if (UNSAFE_METHODS.has(method)) {
      const csrfToken = await ensureCsrfToken();
      if (csrfToken) {
        headers["X-CSRFToken"] = csrfToken;
      }
    }

    let response;
    try {
      response = await fetch(buildUrl(path), fetchOptions);
    } catch (networkErr) {
      const msg = "Unable to connect to Fresh Mart server. Please verify Django is running.";
      if (!options.silentErrors) notifyError(msg);
      throw new ApiError(msg, 0, null, true);
    }

    const data = await parseResponseBody(response);

    if (!response.ok) {
      const message = formatErrorMessage(response.status, data);

      if (response.status === 401) {
        if (window.FreshMartUtils && typeof window.FreshMartUtils.clearSession === "function") {
          window.FreshMartUtils.clearSession();
        }
        if (!options.silentErrors) notifyError(message);
        if (!options.skipAuthRedirect) {
          redirectToLogin();
        }
      } else if (response.status === 403) {
        if (!options.silentErrors) notifyError(message);
      } else if (!options.silentErrors) {
        notifyError(message);
      }

      throw new ApiError(message, response.status, data, false);
    }

    return data;
  }

  function get(path, options = {}) {
    return request(path, { ...options, method: "GET" });
  }

  function post(path, body, options = {}) {
    return request(path, { ...options, method: "POST", body });
  }

  function put(path, body, options = {}) {
    return request(path, { ...options, method: "PUT", body });
  }

  function patch(path, body, options = {}) {
    return request(path, { ...options, method: "PATCH", body });
  }

  function del(path, options = {}) {
    return request(path, { ...options, method: "DELETE" });
  }

  function toCamelKey(key) {
    return String(key).replace(/_([a-z0-9])/g, (_, ch) => ch.toUpperCase());
  }

  function toSnakeKey(key) {
    return String(key)
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .replace(/-/g, "_")
      .toLowerCase();
  }

  function transformKeys(value, keyFn) {
    if (Array.isArray(value)) {
      return value.map((item) => transformKeys(item, keyFn));
    }
    if (value && typeof value === "object" && Object.prototype.toString.call(value) === "[object Object]") {
      const out = {};
      Object.keys(value).forEach((k) => {
        out[keyFn(k)] = transformKeys(value[k], keyFn);
      });
      return out;
    }
    return value;
  }

  function keysToCamel(value) {
    return transformKeys(value, toCamelKey);
  }

  function keysToSnake(value) {
    return transformKeys(value, toSnakeKey);
  }

  function hasPermission(user, perm) {
    if (!user || !user.authenticated) return false;
    if (user.is_superuser) return true;
    return Array.isArray(user.permissions) && user.permissions.includes(perm);
  }

  function hasAnyPermission(user, perms) {
    if (!Array.isArray(perms) || perms.length === 0) return Boolean(user && user.authenticated);
    return perms.some((perm) => hasPermission(user, perm));
  }

  const auth = {
    login(username, password) {
      return post(
        "/accounts/api/login/",
        { username, password },
        { skipAuthRedirect: true, silentErrors: true }
      );
    },
    getCurrentUser() {
      return get("/accounts/api/me/", { skipAuthRedirect: true, silentErrors: true });
    },
    logout() {
      return post("/accounts/api/logout/", {}, { skipAuthRedirect: true });
    },
    hasPermission,
    hasAnyPermission,
  };

  window.FreshMartApi = {
    ApiError,
    configure,
    getCookie,
    ensureCsrfToken,
    request,
    get,
    post,
    put,
    patch,
    del,
    delete: del,
    toCamelKey,
    toSnakeKey,
    keysToCamel,
    keysToSnake,
    auth,
  };
})(window, document);
