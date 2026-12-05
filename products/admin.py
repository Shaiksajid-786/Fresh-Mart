from django import forms
from django.contrib import admin, messages
from django.contrib.auth import get_user_model
from django.contrib.auth.admin import UserAdmin

from config.auth_emails import send_account_created_notification

from .models import (
    BatchAllocation,
    Category,
    Customer,
    InventoryBatch,
    Order,
    OrderItem,
    Product,
    Purchase,
    PurchaseItem,
    StockMovement,
    Supplier,
)

User = get_user_model()


class FreshMartUserCreationForm(UserAdmin.add_form):
    """Extend Django Admin user creation form with optional email and Staff status."""

    email = forms.EmailField(required=False, help_text="Registered email address for Fresh Mart notifications.")
    is_staff = forms.BooleanField(
        required=False,
        label="Staff status",
        help_text="Designates whether this user can access Fresh Mart Staff features.",
    )

    class Meta(UserAdmin.add_form.Meta):
        model = User
        fields = tuple(UserAdmin.add_form.Meta.fields) + ("email", "is_staff")


class FreshMartUserAdmin(UserAdmin):
    """Django Admin integration that dispatches account-created emails once to the new user's email."""

    add_form = FreshMartUserCreationForm
    add_fieldsets = UserAdmin.add_fieldsets + (
        (
            "Fresh Mart Account Details (Optional)",
            {
                "classes": ("wide",),
                "fields": ("email", "is_staff"),
            },
        ),
    )

    def save_model(self, request, obj, form, change):
        old_email = (form.initial.get("email") or "").strip() if change else ""
        obj._skip_created_email_signal = True
        super().save_model(request, obj, form, change)

        new_email = (obj.email or "").strip()
        should_notify_new_account = (not change) or (change and not old_email and bool(new_email) and obj.last_login is None)
        if not should_notify_new_account:
            return

        if not new_email:
            messages.warning(
                request,
                f"User '{obj.username}' was created without a registered email address; confirmation email was not sent.",
            )
            return

        sent, reason = send_account_created_notification(obj, request=request)
        if sent:
            messages.info(request, f"Account confirmation email sent to {new_email}.")
        else:
            messages.warning(
                request,
                f"User '{obj.username}' was saved, but confirmation email delivery failed ({reason}).",
            )


if admin.site.is_registered(User):
    admin.site.unregister(User)
admin.site.register(User, FreshMartUserAdmin)

admin.site.register(Product)
admin.site.register(Category)
admin.site.register(Customer)
admin.site.register(Order)
admin.site.register(OrderItem)
admin.site.register(Supplier)
admin.site.register(Purchase)
admin.site.register(PurchaseItem)
admin.site.register(InventoryBatch)
admin.site.register(StockMovement)
admin.site.register(BatchAllocation)
