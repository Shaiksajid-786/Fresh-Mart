"""
URL configuration for config project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.1/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""




from django.contrib import admin
from django.urls import include, path, re_path

from . import auth_views, frontend_views

urlpatterns = [
    path('admin/', admin.site.urls),
    path('products/', include('products.urls')),

    # Session-based JSON authentication endpoints
    path('accounts/api/login/', auth_views.api_login, name='api_login'),
    path('accounts/api/me/', auth_views.api_current_user, name='api_current_user'),
    path('accounts/api/logout/', auth_views.api_logout, name='api_logout'),

    # Custom password reset views (failure-safe reset email & password-changed notice)
    path(
        'accounts/password_reset/',
        auth_views.FreshMartPasswordResetView.as_view(),
        name='password_reset',
    ),
    path(
        'accounts/reset/<uidb64>/<token>/',
        auth_views.FreshMartPasswordResetConfirmView.as_view(),
        name='password_reset_confirm',
    ),

    # Django Authentication URLs
    path('accounts/', include('django.contrib.auth.urls')),

    # Same-origin Fresh Mart frontend pages & static assets
    path('', frontend_views.frontend_login, name='frontend_login'),
    re_path(
        r'^(?P<asset_path>(?:[A-Za-z0-9_-]+\.html|(?:css|js|images)/[A-Za-z0-9_./-]+))$',
        frontend_views.frontend_asset,
        name='frontend_asset',
    ),
]
