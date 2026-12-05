"""
Django signal handlers for Fresh Mart authentication notifications.
Loaded from ProductsConfig.ready() without adding models or altering DB schema.
"""
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.signals import user_logged_in
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.utils.autoreload import autoreload_started

from .auth_emails import send_account_created_notification, send_login_notification

User = get_user_model()


@receiver(autoreload_started, dispatch_uid="freshmart_watch_dotenv")
def watch_dotenv_for_autoreload(sender, **kwargs):
    """Ensure Django runserver reloads whenever the root .env file is modified."""
    env_path = settings.BASE_DIR / ".env"
    if env_path.exists():
        sender.watch_dir(settings.BASE_DIR, ".env")


@receiver(user_logged_in, dispatch_uid="freshmart_auth_user_logged_in")
def handle_user_logged_in(sender, request, user, **kwargs):
    """Send a single login notification email to the logged-in user's registered address."""
    send_login_notification(request, user)


@receiver(post_save, sender=User, dispatch_uid="freshmart_auth_user_created")
def handle_user_created(sender, instance, created, **kwargs):
    """Send account-creation confirmation when a User is created with a registered email."""
    if getattr(instance, "_skip_created_email_signal", False):
        return
    if created and (getattr(instance, "email", "") or "").strip():
        send_account_created_notification(instance)
