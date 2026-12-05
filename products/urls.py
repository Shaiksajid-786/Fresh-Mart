
from django.urls import path
from . import views

urlpatterns = [
    # Product APIs
    path('', views.product_list, name='product_list'),
    path('create/', views.create_product, name='create_product'),
    path('update/<int:product_id>/', views.update_product, name='update_product'),
    path('delete/<int:product_id>/', views.delete_product, name='delete_product'),

    # Category APIs
    path('categories/', views.category_list, name='category_list'),
    path('categories/<int:category_id>/', views.category_detail, name='category_detail'),
    path('categories/create/', views.create_category, name='create_category'),
    path('categories/update/<int:category_id>/', views.update_category, name='update_category'),
    path('categories/delete/<int:category_id>/', views.delete_category, name='delete_category'),

    # Inventory APIs
    path('inventory/batches/', views.inventory_batch_list, name='inventory_batch_list'),
    path('inventory/batches/create/', views.create_inventory_batch, name='create_inventory_batch'),
    path('inventory/stock-summary/', views.stock_summary, name='stock_summary'),
    path('inventory/low-stock/', views.low_stock_alert, name='low_stock_alert'),
    path('inventory/expiry-alerts/', views.inventory_expiry_alerts, name='inventory_expiry_alerts'),
    path('inventory/stock-movements/', views.stock_movement_list, name='stock_movement_list'),
    path('inventory/stock-movements/create/', views.create_stock_movement, name='create_stock_movement'),

    # Purchase APIs
    path('purchases/create/', views.create_purchase, name='create_purchase'),
    path('purchases/items/create/', views.create_purchase_item, name='create_purchase_item'),

    # Customer APIs
    path('customers/', views.customer_list, name='customer_list'),
    path('customers/create/', views.create_customer, name='create_customer'),
    path('customers/update/<int:customer_id>/', views.update_customer, name='update_customer'),
    path('customers/delete/<int:customer_id>/', views.delete_customer, name='delete_customer'),
    path('orders/create/',views.create_order,name='create_order'),
    path('orders/',views.order_list,name='order_list'),
    path('orders/<int:order_id>/',views.order_detail,name='order_detail'),
    path('orders/update-status/<int:order_id>/',views.update_order_status,name='update_order_status'),
    path('suppliers/',views.supplier_list,name='supplier_list'),
    path('suppliers/create/',views.create_supplier,name='create_supplier'),
    path('suppliers/update/<int:supplier_id>/',views.update_supplier,name='update_supplier'),
    path('suppliers/delete/<int:supplier_id>/',views.delete_supplier,name='delete_supplier'),
    path('purchases/',views.purchase_list,name='purchase_list'),
    path('purchases/<int:purchase_id>/',views.purchase_detail,name='purchase_detail'),
    path('purchases/update-status/<int:purchase_id>/',views.update_purchase_status,name='update_purchase_status'),
    path('csrf/', views.get_csrf_token, name='get_csrf_token'),
]
