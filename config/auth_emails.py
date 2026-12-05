"""
Authentication and security notification email helpers for Fresh Mart.
Every notification is sent strictly to the registered email address of the relevant user.
Never includes plaintext passwords, session IDs, CSRF tokens, or auth secrets.
"""
from datetime import timezone as dt_timezone
import logging
from zoneinfo import ZoneInfo
from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.urls import reverse
from django.utils import timezone
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode

logger = logging.getLogger(__name__)

APP_NAME = "Fresh Mart Store Management"
IST_TIMEZONE = ZoneInfo("Asia/Kolkata")


def format_ist_timestamp(dt=None) -> str:
    """Convert an aware/UTC timestamp to Asia/Kolkata IST ('DD Month YYYY, HH:MM:SS AM/PM IST')."""
    target = dt if dt is not None else timezone.now()
    if timezone.is_naive(target):
        target = timezone.make_aware(target, dt_timezone.utc)
    ist_dt = timezone.localtime(target, IST_TIMEZONE)
    return ist_dt.strftime("%d %B %Y, %I:%M:%S %p %Z")


def get_user_role_label(user) -> str:
    """Return human-readable role label derived from Django flags."""
    if getattr(user, "is_superuser", False):
        return "Admin"
    if getattr(user, "is_staff", False):
        return "Staff"
    return "User"


def _resolve_registered_email(user) -> str:
    """Return normalized registered email address or empty string if unset."""
    return (getattr(user, "email", "") or "").strip()


def _send_user_email(user, subject: str, body: str, event_label: str) -> tuple[bool, str | None]:
    """
    Send a transactional auth email strictly to `user.email`.
    Returns `(sent_ok, error_reason)` without raising or falsely reporting delivery.
    """
    recipient = _resolve_registered_email(user)
    if not recipient:
        logger.info(
            "Skipped %s email for user_id=%s: no registered email address.",
            event_label,
            getattr(user, "pk", None),
        )
        return False, "missing_email"

    try:
        sent_count = send_mail(
            subject=subject,
            message=body,
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[recipient],
            fail_silently=False,
        )
    except Exception:
        logger.exception(
            "Failed sending %s email for user_id=%s.",
            event_label,
            getattr(user, "pk", None),
        )
        return False, "send_failed"

    if sent_count < 1:
        logger.warning(
            "Email backend reported 0 messages sent for %s (user_id=%s).",
            event_label,
            getattr(user, "pk", None),
        )
        return False, "not_accepted"

    return True, None


def build_password_setup_url(user, request=None) -> str:
    """Build a time-limited single-use password setup/reset URL for `user`."""
    uidb64 = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    path = reverse("password_reset_confirm", kwargs={"uidb64": uidb64, "token": token})

    if request is not None:
        protocol = "https" if request.is_secure() else "http"
        domain = request.get_host()
        return f"{protocol}://{domain}{path}"

    base_url = getattr(settings, "DEFAULT_APP_BASE_URL", "http://127.0.0.1:8000").rstrip("/")
    return f"{base_url}{path}"


def build_login_url(request=None) -> str:
    """Return the application login URL."""
    if request is not None:
        protocol = "https" if request.is_secure() else "http"
        domain = request.get_host()
        return f"{protocol}://{domain}/login.html"
    base_url = getattr(settings, "DEFAULT_APP_BASE_URL", "http://127.0.0.1:8000").rstrip("/")
    return f"{base_url}/login.html"


def send_login_notification(request, user) -> tuple[bool, str | None]:
    """
    Notify the authenticated user via their registered email upon successful login.
    Deduplicated per HTTP request to prevent duplicate alerts on a single login.
    """
    if request is not None:
        if getattr(request, "_freshmart_login_email_sent", False):
            return False, "duplicate_suppressed"
        request._freshmart_login_email_sent = True

    timestamp = format_ist_timestamp()
    role_label = get_user_role_label(user)
    subject = "Fresh Mart – Sign-In Confirmation"
    body = (
        f"Hello {user.get_username()},\n\n"
        f"This is a confirmation that your {APP_NAME} account ({role_label}) "
        f"signed in successfully.\n\n"
        f"Account: {user.get_username()}\n"
        f"Role: {role_label}\n"
        f"Date/Time: {timestamp}\n\n"
        f"If you did not perform this sign-in, please contact your Fresh Mart administrator "
        f"and reset your password immediately.\n\n"
        f"{APP_NAME}\n"
    )
    return _send_user_email(user, subject, body, event_label="login_notification")


def send_account_created_notification(user, request=None) -> tuple[bool, str | None]:
    """
    Notify a newly created Staff/User account via its registered email.
    Never includes a plaintext password; provides a time-limited password setup link.
    """
    timestamp = format_ist_timestamp()
    role_label = get_user_role_label(user)
    setup_url = build_password_setup_url(user, request=request)
    login_url = build_login_url(request=request)
    timeout_minutes = max(1, int(getattr(settings, "PASSWORD_RESET_TIMEOUT", 3600)) // 60)

    if not user.has_usable_password():
        password_section = (
            f"Your account does not have a password configured yet.\n"
            f"Please set your initial password using the secure, single-use, time-limited link below "
            f"(valid for {timeout_minutes} minutes):\n"
            f"{setup_url}\n"
        )
    else:
        password_section = (
            f"You can sign in to Fresh Mart at:\n"
            f"{login_url}\n\n"
            f"If you need to set or update your initial password, use this secure, single-use, "
            f"time-limited setup link (valid for {timeout_minutes} minutes):\n"
            f"{setup_url}\n"
        )

    subject = f"Welcome to {APP_NAME} – Account Created"
    body = (
        f"Hello {user.get_username()},\n\n"
        f"An administrator has created a {role_label} account for you on {APP_NAME}.\n\n"
        f"Application: {APP_NAME}\n"
        f"Username: {user.get_username()}\n"
        f"Role: {role_label}\n"
        f"Date/Time: {timestamp}\n\n"
        f"{password_section}\n"
        f"For security, passwords are never included in email messages.\n\n"
        f"{APP_NAME}\n"
    )
    return _send_user_email(user, subject, body, event_label="account_created")


def send_password_changed_notification(user) -> tuple[bool, str | None]:
    """
    Notify the user at their registered email address after a password change/reset.
    Never includes passwords, reset URLs, reset tokens, or session IDs.
    """
    timestamp = format_ist_timestamp()
    subject = "Fresh Mart – Password Changed Confirmation"
    body = (
        f"Hello {user.get_username()},\n\n"
        f"This is a confirmation that the password for your {APP_NAME} account "
        f"was changed successfully.\n\n"
        f"Username: {user.get_username()}\n"
        f"Date/Time: {timestamp}\n\n"
        f"If you did not make this change, please contact your Fresh Mart administrator immediately.\n\n"
        f"{APP_NAME}\n"
    )
    return _send_user_email(user, subject, body, event_label="password_changed")
