/**
 * Fresh Mart Login Page Controller (Django Session Authentication)
 */
(function (window, document) {
  "use strict";

  const { setSession, clearSession, renderIcons } = window.FreshMartUtils;
  const api = window.FreshMartApi;

  function showError(message) {
    const box = document.getElementById("loginAlertBox");
    if (!box) return;
    box.textContent = message;
    box.classList.remove("d-none");
  }

  function clearError() {
    const box = document.getElementById("loginAlertBox");
    if (!box) return;
    box.textContent = "";
    box.classList.add("d-none");
  }

  function cacheAuthenticatedUser(user) {
    setSession({
      authenticated: true,
      username: user.username,
      fullName: user.full_name || user.username,
      role: user.role || (user.is_superuser ? "Admin" : "Staff"),
      is_staff: Boolean(user.is_staff),
      is_superuser: Boolean(user.is_superuser),
      permissions: Array.isArray(user.permissions) ? user.permissions : [],
    });
  }

  async function restoreExistingSession() {
    if (!api || !api.auth) return;
    try {
      await api.ensureCsrfToken();
      const user = await api.auth.getCurrentUser();
      if (user && user.authenticated) {
        cacheAuthenticatedUser(user);
        window.location.href = "dashboard.html";
      } else {
        clearSession();
      }
    } catch (err) {
      // Allow manual login even if initial probe fails
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderIcons();
    restoreExistingSession();

    const form = document.getElementById("loginForm");
    const usernameInput = document.getElementById("loginUsername");
    const passwordInput = document.getElementById("loginPassword");
    const toggleBtn = document.getElementById("togglePasswordBtn");
    const submitBtn = document.getElementById("loginSubmitBtn");

    [usernameInput, passwordInput].forEach((input) => {
      if (!input) return;
      input.addEventListener("input", () => {
        input.classList.remove("is-invalid");
        clearError();
      });
    });

    if (toggleBtn && passwordInput) {
      toggleBtn.addEventListener("click", () => {
        const isPwd = passwordInput.type === "password";
        passwordInput.type = isPwd ? "text" : "password";
        toggleBtn.setAttribute("aria-label", isPwd ? "Hide password" : "Show password");
        toggleBtn.innerHTML = `<i data-lucide="${isPwd ? "eye-off" : "eye"}" class="fm-icon" aria-hidden="true"></i>`;
        renderIcons();
      });
    }

    if (form) {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        clearError();

        const username = (usernameInput ? usernameInput.value : "").trim();
        const password = passwordInput ? passwordInput.value : "";

        let hasError = false;
        if (!username) {
          if (usernameInput) usernameInput.classList.add("is-invalid");
          hasError = true;
        }
        if (!password) {
          if (passwordInput) passwordInput.classList.add("is-invalid");
          hasError = true;
        }

        if (hasError) {
          showError("Please fill in both username and password.");
          if (!username && usernameInput) usernameInput.focus();
          else if (!password && passwordInput) passwordInput.focus();
          return;
        }

        if (submitBtn) submitBtn.disabled = true;

        try {
          const user = await api.auth.login(username, password);
          cacheAuthenticatedUser(user);
          window.location.href = "dashboard.html";
        } catch (err) {
          showError(err && err.message ? err.message : "Sign in failed. Please try again.");
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
  });
})(window, document);
