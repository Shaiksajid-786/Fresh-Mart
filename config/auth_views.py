"""
Session-based JSON authentication endpoints and password reset views for Fresh Mart.
Uses Django's built-in authentication, session middleware, and CSRF protection.
"""
import json
import logging
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth import views as django_auth_views
from django.contrib.auth.forms import PasswordResetForm
from django.core.mail import EmailMultiAlternatives
from django.http import JsonResponse
from django.template import loader
from django.views.decorators.http import require_GET, require_POST

from .auth_emails import send_password_changed_notification

logger = logging.getLogger(__name__)


def _serialize_user(user) -> dict:
    """Return non-sensitive user metadata, derived role, and product permissions."""
    if not user or not user.is_authenticated:
        return {
            "authenticated": False,
            "username": None,
            "full_name": None,
            "role": None,
            "is_staff": False,
            "is_superuser": False,
            "permissions": [],
        }

    role = "Admin" if user.is_superuser else ("Staff" if user.is_staff else "User")
    full_name = user.get_full_name().strip() or user.username
    perms = sorted(p for p in user.get_all_permissions() if p.startswith("products."))

    return {
        "authenticated": True,
        "username": user.username,
        "full_name": full_name,
        "role": role,
        "is_staff": bool(user.is_staff),
        "is_superuser": bool(user.is_superuser),
        "permissions": perms,
    }


@require_POST
def api_login(request):
    """Authenticate credentials via JSON POST and establish a Django session."""
    try:
        data = json.loads(request.body or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON format"}, status=400)

    if not isinstance(data, dict):
        return JsonResponse({"error": "Invalid JSON payload"}, status=400)

    username = str(data.get("username") or "").strip()
    password = str(data.get("password") or "")

    if not username or not password:
        return JsonResponse({"error": "Username and password are required."}, status=400)

    user = authenticate(request, username=username, password=password)
    if user is None:
        return JsonResponse({"error": "Invalid username or password."}, status=401)

    if not user.is_active:
        return JsonResponse({"error": "This user account is inactive."}, status=403)

    login(request, user)
    payload = _serialize_user(user)
    payload["message"] = "Signed in successfully."
    return JsonResponse(payload, status=200)


@require_GET
def api_current_user(request):
    """Return current session authentication status, role, and permissions."""
    return JsonResponse(_serialize_user(request.user), status=200)


@require_POST
def api_logout(request):
    """End an authenticated Django session via CSRF-protected POST."""
    if not request.user.is_authenticated:
        return JsonResponse(
            {"error": "Authentication required. Please log in."},
            status=401,
        )

    logout(request)
    return JsonResponse({"message": "Logged out successfully."}, status=200)


class FreshMartPasswordResetForm(PasswordResetForm):
    """PasswordResetForm that tracks delivery failures instead of silently claiming success."""

    def send_mail(
        self,
        subject_template_name,
        email_template_name,
        context,
        from_email,
        to_email,
        html_email_template_name=None,
    ):
        self._email_send_failed = False
        subject = loader.render_to_string(subject_template_name, context)
        subject = "".join(subject.splitlines())
        body = loader.render_to_string(email_template_name, context)

        email_message = EmailMultiAlternatives(subject, body, from_email, [to_email])
        if html_email_template_name is not None:
            html_email = loader.render_to_string(html_email_template_name, context)
            email_message.attach_alternative(html_email, "text/html")

        try:
            sent_count = email_message.send()
            if sent_count < 1:
                self._email_send_failed = True
        except Exception:
            logger.exception(
                "Failed sending Fresh Mart password reset email for user_id=%s.",
                getattr(context.get("user"), "pk", None),
            )
            self._email_send_failed = True


class FreshMartPasswordResetView(django_auth_views.PasswordResetView):
    """Password reset view that reports delivery failures without falsely claiming email was sent."""

    form_class = FreshMartPasswordResetForm

    def form_valid(self, form):
        response = super().form_valid(form)
        if getattr(form, "_email_send_failed", False):
            form.add_error(
                None,
                "Unable to send the password reset email right now. Please check email configuration or try again later.",
            )
            return self.form_invalid(form)
        return response


class FreshMartPasswordResetConfirmView(django_auth_views.PasswordResetConfirmView):
    """Password reset confirmation view that emails a security confirmation after password change."""

    def form_valid(self, form):
        target_user = form.user
        response = super().form_valid(form)
        send_password_changed_notification(target_user)
        return response
