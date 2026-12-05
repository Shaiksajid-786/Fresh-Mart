
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import (
    require_GET,
    require_POST,
    require_http_methods
)
from django.db import transaction
from django.db.models import Sum, Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from datetime import date, timedelta
from decimal import Decimal
import json
from .models import (
    Product, Category, InventoryBatch,
    Purchase, PurchaseItem, StockMovement, Customer
)

from .models import (
    Product,
    Category,
    InventoryBatch,
    Purchase,
    PurchaseItem,
    StockMovement
)
from .models import (
    Product, Category, InventoryBatch,
    Purchase, PurchaseItem, StockMovement,
    Customer, Order, OrderItem, BatchAllocation
)
from django.db.models import Sum
from .models import (
    Product, Category, InventoryBatch,
    Purchase, PurchaseItem, StockMovement,
    Customer, Order, OrderItem,
    BatchAllocation, Supplier
)

from django.views.decorators.csrf import ensure_csrf_cookie
from functools import wraps
@ensure_csrf_cookie
def get_csrf_token(request):
    return JsonResponse({
        'message': 'CSRF cookie set successfully'
    })


# =====================================================
# API AUTHENTICATION AND PERMISSION CHECK
# =====================================================

def api_permission_required(permission):
    def decorator(view_func):

        @wraps(view_func)
        def wrapper(request, *args, **kwargs):

            # Check whether the user is logged in
            if not request.user.is_authenticated:
                return JsonResponse({
                    'error': 'Authentication required. Please log in.'
                }, status=401)

            # Check whether the user has the required permission
            if not request.user.has_perm(permission):
                return JsonResponse({
                    'error': 'You do not have permission to access this API.'
                }, status=403)

            return view_func(request, *args, **kwargs)

        return wrapper

    return decorator

# =====================================================
# PRODUCT MANAGEMENT
# =====================================================

@api_permission_required('products.view_product')
@require_GET
def product_list(request):
    products = Product.objects.all()

    data = list(products.values(
        'product_id',
        'product_name',
        'brand',
        'sku',
        'category_id',
        'cost_price',
        'selling_price',
        'unit',
        'is_active'
    ))

    return JsonResponse({
        'count': len(data),
        'products': data
    })



@api_permission_required('products.add_product')
@require_POST
def create_product(request):
    try:
        data = json.loads(request.body)

        if not isinstance(data, dict):
            return JsonResponse({
                'error': 'Invalid JSON data'
            }, status=400)

        required_fields = [
            'product_name',
            'sku',
            'category_id',
            'cost_price',
            'selling_price',
            'unit'
        ]

        missing_fields = [
            field for field in required_fields
            if data.get(field) is None or data.get(field) == ''
        ]

        if missing_fields:
            return JsonResponse({
                'error': 'Missing required fields',
                'missing_fields': missing_fields
            }, status=400)

        category_id = int(data['category_id'])

        if not Category.objects.filter(category_id=category_id).exists():
            return JsonResponse({
                'error': 'Category not found'
            }, status=404)

        product = Product.objects.create(
            product_name=data['product_name'].strip(),
            brand=data.get('brand') or None,
            sku=data['sku'].strip(),
            category_id=category_id,
            cost_price=data['cost_price'],
            selling_price=data['selling_price'],
            unit=data['unit'].strip()
        )

        return JsonResponse({
            'message': 'Product created successfully',
            'product_id': product.product_id
        }, status=201)

    except json.JSONDecodeError:
        return JsonResponse({
            'error': 'Invalid JSON format'
        }, status=400)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)


@api_permission_required('products.change_product')
@require_http_methods(["PUT"])
def update_product(request, product_id):
    try:
        data = json.loads(request.body)

        product = Product.objects.get(product_id=product_id)

        product.product_name = data.get(
            'product_name', product.product_name
        )
        product.brand = data.get('brand', product.brand)
        product.sku = data.get('sku', product.sku)
        product.cost_price = data.get(
            'cost_price', product.cost_price
        )
        product.selling_price = data.get(
            'selling_price', product.selling_price
        )
        product.unit = data.get('unit', product.unit)

        product.save()

        return JsonResponse({
            'message': 'Product updated successfully',
            'product_id': product.product_id
        })

    except Product.DoesNotExist:
        return JsonResponse({
            'error': 'Product not found'
        }, status=404)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)


@api_permission_required('products.delete_product')
@require_http_methods(["DELETE"])
def delete_product(request, product_id):
    try:
        product = Product.objects.get(product_id=product_id)
        product.delete()

        return JsonResponse({
            'message': 'Product deleted successfully'
        })

    except Product.DoesNotExist:
        return JsonResponse({
            'error': 'Product not found'
        }, status=404)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)


# =====================================================
# CATEGORY MANAGEMENT
# =====================================================
@api_permission_required('products.view_category')
@require_GET
def category_list(request):
    categories = Category.objects.all().values(
        'category_id',
        'category_name',
        'description'
    )

    data = list(categories)

    return JsonResponse({
        'count': len(data),
        'categories': data
    })


@api_permission_required('products.view_category')
@require_GET
def category_detail(request, category_id):
    try:
        category = Category.objects.get(category_id=category_id)

        return JsonResponse({
            'category_id': category.category_id,
            'category_name': category.category_name,
            'description': category.description
        })

    except Category.DoesNotExist:
        return JsonResponse({
            'error': 'Category not found'
        }, status=404)


@api_permission_required('products.add_category')
@require_POST
def create_category(request):
    try:
        data = json.loads(request.body)

        if not isinstance(data, dict):
            return JsonResponse({
                'error': 'Invalid JSON data'
            }, status=400)

        category_name = data.get('category_name')

        if not category_name or not category_name.strip():
            return JsonResponse({
                'error': 'Category name is required'
            }, status=400)

        category = Category.objects.create(
            category_name=category_name.strip(),
            description=data.get('description')
        )

        return JsonResponse({
            'message': 'Category created successfully',
            'category_id': category.category_id
        }, status=201)

    except json.JSONDecodeError:
        return JsonResponse({
            'error': 'Invalid JSON format'
        }, status=400)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)


@api_permission_required('products.change_category')
@require_http_methods(["PUT"])
def update_category(request, category_id):
    try:
        data = json.loads(request.body)
        category = Category.objects.get(category_id=category_id)

        category.category_name = data.get(
            'category_name', category.category_name
        )
        category.description = data.get(
            'description', category.description
        )

        category.save()

        return JsonResponse({
            'message': 'Category updated successfully',
            'category_id': category.category_id
        })

    except Category.DoesNotExist:
        return JsonResponse({
            'error': 'Category not found'
        }, status=404)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)

@api_permission_required('products.delete_category')
@require_http_methods(["DELETE"])
def delete_category(request, category_id):
    try:
        category = Category.objects.get(category_id=category_id)
        category.delete()

        return JsonResponse({
            'message': 'Category deleted successfully'
        })

    except Category.DoesNotExist:
        return JsonResponse({
            'error': 'Category not found'
        }, status=404)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)


# =====================================================
# INVENTORY BATCH MANAGEMENT
# =====================================================

@api_permission_required('products.view_inventorybatch')
@require_GET
def inventory_batch_list(request):
    batches = InventoryBatch.objects.select_related(
        'product'
    ).all()

    data = []

    for batch in batches:
        data.append({
            'batch_id': batch.batch_id,
            'batch_number': batch.batch_number,
            'product_id': batch.product.product_id,
            'product_name': batch.product.product_name,
            'quantity_received': batch.quantity_received,
            'remaining_quantity': batch.remaining_quantity,
            'manufacturing_date': batch.manufacturing_date,
            'expiry_date': batch.expiry_date,
            'received_date': batch.received_date
        })

    return JsonResponse({
        'count': len(data),
        'batches': data
    })

@api_permission_required('products.add_inventorybatch')
@require_POST
def create_inventory_batch(request):
    try:
        data = json.loads(request.body)

        product_id = int(data.get('product_id'))
        purchase_item_id = int(data.get('purchase_item_id'))
        batch_number = data.get('batch_number')
        quantity_received = int(data.get('quantity_received', 0))

        manufacturing_date = date.fromisoformat(
            data.get('manufacturing_date')
        )
        expiry_date = date.fromisoformat(
            data.get('expiry_date')
        )

        if not batch_number:
            return JsonResponse({
                'error': 'Batch number is required'
            }, status=400)

        if quantity_received <= 0:
            return JsonResponse({
                'error': 'Quantity must be greater than zero'
            }, status=400)

        if expiry_date < manufacturing_date:
            return JsonResponse({
                'error': 'Expiry date cannot be before manufacturing date'
            }, status=400)

        with transaction.atomic():

            product = Product.objects.get(
                product_id=product_id
            )

            purchase_item = PurchaseItem.objects.select_for_update().get(
                purchase_item_id=purchase_item_id
            )

            if purchase_item.product_id != product_id:
                return JsonResponse({
                    'error': 'Purchase item does not belong to this product'
                }, status=400)

            existing_quantity = sum(
                InventoryBatch.objects.filter(
                    purchase_item_id=purchase_item_id
                ).values_list('quantity_received', flat=True)
            )

            if existing_quantity + quantity_received > purchase_item.quantity:
                return JsonResponse({
                    'error': 'Batch quantity exceeds purchased quantity'
                }, status=400)

            batch = InventoryBatch.objects.create(
                purchase_item_id=purchase_item_id,
                product=product,
                batch_number=batch_number,
                quantity_received=quantity_received,
                remaining_quantity=quantity_received,
                manufacturing_date=manufacturing_date,
                expiry_date=expiry_date,
                received_date=timezone.now()
            )

            # Automatically record stock IN
            movement = StockMovement.objects.create(
                product=product,
                batch=batch,
                movement_type='IN',
                quantity=quantity_received,
                movement_date=timezone.now(),
                reference_type='Purchase',
                reference_id=purchase_item.purchase_id,
                notes='Stock received through purchase'
            )

        return JsonResponse({
            'message': 'Inventory batch and stock movement created successfully',
            'batch_id': batch.batch_id,
            'batch_number': batch.batch_number,
            'product_name': product.product_name,
            'quantity_received': batch.quantity_received,
            'remaining_quantity': batch.remaining_quantity,
            'movement_id': movement.movement_id,
            'movement_type': movement.movement_type
        }, status=201)

    except Product.DoesNotExist:
        return JsonResponse({
            'error': 'Product not found'
        }, status=404)

    except PurchaseItem.DoesNotExist:
        return JsonResponse({
            'error': 'Purchase item not found'
        }, status=404)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)


# =====================================================
# STOCK SUMMARY AND LOW STOCK ALERTS
# =====================================================
@api_permission_required('products.view_inventorybatch')
@require_GET
def stock_summary(request):
    products = Product.objects.annotate(
        total_stock=Sum('inventorybatch__remaining_quantity')
    )

    data = []

    for product in products:
        data.append({
            'product_id': product.product_id,
            'product_name': product.product_name,
            'sku': product.sku,
            'total_stock': product.total_stock or 0
        })

    return JsonResponse({
        'count': len(data),
        'stock_summary': data
    })

@api_permission_required('products.view_inventorybatch')
@require_GET
def low_stock_alert(request):
    products = Product.objects.annotate(
        total_stock=Sum('inventorybatch__remaining_quantity')
    ).filter(
        Q(total_stock__lt=10) | Q(total_stock__isnull=True)
    )

    data = []

    for product in products:
        data.append({
            'product_id': product.product_id,
            'product_name': product.product_name,
            'sku': product.sku,
            'current_stock': product.total_stock or 0,
            'minimum_stock': 10,
            'status': 'Low Stock'
        })

    return JsonResponse({
        'count': len(data),
        'low_stock_products': data
    })


# =====================================================
# PURCHASE MANAGEMENT
# =====================================================

@api_permission_required('products.add_purchase')
@require_POST
def create_purchase(request):
    from django.db import connection

    try:
        data = json.loads(request.body)

        invoice_number = data.get('invoice_number')
        supplier_id = data.get('supplier_id')
        purchase_date = parse_datetime(
            data.get('purchase_date', '')
        )

        subtotal = Decimal(str(data.get('subtotal', 0)))
        tax_amount = Decimal(str(data.get('tax_amount', 0)))
        discount_amount = Decimal(str(data.get('discount_amount', 0)))
        total_amount = Decimal(str(data.get('total_amount', 0)))

        payment_status = data.get('payment_status')
        purchase_status = data.get('purchase_status')

        if not invoice_number or not supplier_id or not purchase_date:
            return JsonResponse({
                'error': 'Invoice number, supplier ID and valid purchase date are required'
            }, status=400)

        if min(subtotal, tax_amount, discount_amount, total_amount) < 0:
            return JsonResponse({
                'error': 'Purchase amounts cannot be negative'
            }, status=400)

        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT supplier_id FROM suppliers WHERE supplier_id = %s",
                [supplier_id]
            )

            if not cursor.fetchone():
                return JsonResponse({
                    'error': 'Supplier not found'
                }, status=404)

        with transaction.atomic():
            purchase = Purchase.objects.create(
                invoice_number=invoice_number,
                supplier_id=supplier_id,
                purchase_date=purchase_date,
                subtotal=subtotal,
                tax_amount=tax_amount,
                discount_amount=discount_amount,
                total_amount=total_amount,
                payment_status=payment_status,
                purchase_status=purchase_status,
                notes=data.get('notes')
            )

        return JsonResponse({
            'message': 'Purchase created successfully',
            'purchase_id': purchase.purchase_id,
            'invoice_number': purchase.invoice_number,
            'supplier_id': purchase.supplier_id,
            'total_amount': str(purchase.total_amount)
        }, status=201)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)

@api_permission_required('products.add_purchaseitem')
@require_POST
def create_purchase_item(request):
    from django.db import connection

    try:
        data = json.loads(request.body)

        purchase_id = int(data.get('purchase_id'))
        product_id = int(data.get('product_id'))
        quantity = int(data.get('quantity'))

        unit_cost = Decimal(str(data.get('unit_cost')))
        tax_rate = Decimal(str(data.get('tax_rate', 0)))
        discount_amount = Decimal(str(data.get('discount_amount', 0)))

        if quantity <= 0:
            return JsonResponse({
                'error': 'Quantity must be greater than zero'
            }, status=400)

        if unit_cost < 0 or tax_rate < 0 or discount_amount < 0:
            return JsonResponse({
                'error': 'Cost, tax rate and discount cannot be negative'
            }, status=400)

        subtotal = quantity * unit_cost
        tax_amount = subtotal * tax_rate / Decimal('100')
        line_total = subtotal + tax_amount - discount_amount

        if line_total < 0:
            return JsonResponse({
                'error': 'Discount cannot exceed subtotal plus tax'
            }, status=400)

        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT purchase_id FROM purchases WHERE purchase_id = %s",
                [purchase_id]
            )

            if not cursor.fetchone():
                return JsonResponse({
                    'error': 'Purchase not found'
                }, status=404)

            cursor.execute(
                "SELECT product_id FROM products WHERE product_id = %s",
                [product_id]
            )

            if not cursor.fetchone():
                return JsonResponse({
                    'error': 'Product not found'
                }, status=404)

        with transaction.atomic():
            item = PurchaseItem.objects.create(
                purchase_id=purchase_id,
                product_id=product_id,
                quantity=quantity,
                unit_cost=unit_cost,
                tax_rate=tax_rate,
                discount_amount=discount_amount,
                line_total=line_total
            )

        return JsonResponse({
            'message': 'Purchase item created successfully',
            'purchase_item_id': item.purchase_item_id,
            'purchase_id': item.purchase_id,
            'product_id': item.product_id,
            'quantity': item.quantity,
            'subtotal': str(subtotal),
            'tax_amount': str(tax_amount),
            'discount_amount': str(discount_amount),
            'line_total': str(item.line_total)
        }, status=201)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)


# =====================================================
# INVENTORY EXPIRY ALERTS
# =====================================================
@api_permission_required('products.view_inventorybatch')
@require_GET
def inventory_expiry_alerts(request):
    today = timezone.localdate()
    alert_date = today + timedelta(days=30)

    batches = InventoryBatch.objects.select_related(
        'product'
    ).filter(
        remaining_quantity__gt=0
    ).order_by('expiry_date')

    expired_batches = []
    expiring_soon_batches = []
    safe_batches = []

    for batch in batches:
        batch_data = {
            'batch_id': batch.batch_id,
            'batch_number': batch.batch_number,
            'product_id': batch.product.product_id,
            'product_name': batch.product.product_name,
            'remaining_quantity': batch.remaining_quantity,
            'expiry_date': batch.expiry_date
        }

        if batch.expiry_date < today:
            expired_batches.append(batch_data)

        elif batch.expiry_date <= alert_date:
            expiring_soon_batches.append(batch_data)

        else:
            safe_batches.append(batch_data)

    return JsonResponse({
        'expired_count': len(expired_batches),
        'expiring_soon_count': len(expiring_soon_batches),
        'safe_count': len(safe_batches),
        'expired_batches': expired_batches,
        'expiring_soon_batches': expiring_soon_batches,
        'safe_batches': safe_batches
    })


# =====================================================
# STOCK MOVEMENT MANAGEMENT
# =====================================================
@api_permission_required('products.view_stockmovement')
@require_GET
def stock_movement_list(request):
    movements = StockMovement.objects.select_related(
        'product',
        'batch'
    ).all().order_by('-movement_date')

    data = []

    for movement in movements:
        data.append({
            'movement_id': movement.movement_id,
            'product_id': movement.product.product_id,
            'product_name': movement.product.product_name,
            'batch_id': movement.batch.batch_id if movement.batch else None,
            'batch_number': movement.batch.batch_number if movement.batch else None,
            'movement_type': movement.movement_type,
            'quantity': movement.quantity,
            'movement_date': movement.movement_date,
            'reference_type': movement.reference_type,
            'reference_id': movement.reference_id,
            'notes': movement.notes
        })

    return JsonResponse({
        'count': len(data),
        'stock_movements': data
    })

@api_permission_required('products.add_stockmovement')
@require_POST
def create_stock_movement(request):
    try:
        data = json.loads(request.body)

        product_id = int(data.get('product_id'))
        batch_id = data.get('batch_id')
        movement_type = data.get('movement_type')
        quantity = int(data.get('quantity'))

        reference_type = data.get('reference_type', 'Manual')
        reference_id = data.get('reference_id')
        notes = data.get('notes', '')

        if quantity <= 0:
            return JsonResponse({
                'error': 'Quantity must be greater than zero'
            }, status=400)

        if movement_type not in ['IN', 'OUT', 'ADJUSTMENT']:
            return JsonResponse({
                'error': 'Invalid movement type'
            }, status=400)

        product = Product.objects.get(product_id=product_id)

        with transaction.atomic():

            batch = None

            if batch_id is not None:
                batch = InventoryBatch.objects.select_for_update().get(
                    batch_id=batch_id,
                    product=product
                )

            if movement_type == 'IN':
                if batch is None:
                    return JsonResponse({
                        'error': 'A batch is required for stock IN'
                    }, status=400)

                batch.remaining_quantity += quantity
                batch.save(update_fields=['remaining_quantity'])

            elif movement_type in ['OUT', 'ADJUSTMENT']:
                if batch is None:
                    return JsonResponse({
                        'error': 'A batch is required for stock reduction'
                    }, status=400)

                if batch.remaining_quantity < quantity:
                    return JsonResponse({
                        'error': 'Insufficient stock in this batch'
                    }, status=400)

                batch.remaining_quantity -= quantity
                batch.save(update_fields=['remaining_quantity'])

            movement = StockMovement.objects.create(
                product=product,
                batch=batch,
                movement_type=movement_type,
                quantity=quantity,
                movement_date=timezone.now(),
                reference_type=reference_type,
                reference_id=reference_id,
                notes=notes
            )

        return JsonResponse({
            'message': 'Stock movement recorded successfully',
            'movement_id': movement.movement_id,
            'product_name': product.product_name,
            'movement_type': movement.movement_type,
            'quantity': movement.quantity,
            'batch_number': batch.batch_number if batch else None,
            'remaining_stock': batch.remaining_quantity if batch else None
        }, status=201)

    except Product.DoesNotExist:
        return JsonResponse({
            'error': 'Product not found'
        }, status=404)

    except InventoryBatch.DoesNotExist:
        return JsonResponse({
            'error': 'Inventory batch not found for this product'
        }, status=404)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)


@api_permission_required('products.view_customer')
@require_GET
def customer_list(request):
    customers = Customer.objects.all().order_by('customer_id')

    customer_data = []

    for customer in customers:
        customer_data.append({
            'customer_id': customer.customer_id,
            'customer_code': customer.customer_code,
            'customer_name': customer.customer_name,
            'phone': customer.phone,
            'email': customer.email,
            'address': customer.address,
            'city': customer.city,
            'state': customer.state,
            'pincode': customer.pincode,
        })

    return JsonResponse({
        'count': len(customer_data),
        'customers': customer_data
    })

@api_permission_required('products.add_customer')
@require_POST
def create_customer(request):
    try:
        data = json.loads(request.body)

        customer = Customer.objects.create(
            customer_code=data['customer_code'],
            customer_name=data['customer_name'],
            phone=data['phone'],
            email=data.get('email'),
            address=data.get('address'),
            city=data.get('city'),
            state=data.get('state'),
            pincode=data.get('pincode')
        )

        return JsonResponse({
            'message': 'Customer created successfully',
            'customer_id': customer.customer_id,
            'customer_code': customer.customer_code,
            'customer_name': customer.customer_name
        }, status=201)

    except KeyError as e:
        return JsonResponse({
            'error': f'Missing required field: {e}'
        }, status=400)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)

@api_permission_required('products.change_customer')
@require_http_methods(["PUT"])
def update_customer(request, customer_id):
    try:
        data = json.loads(request.body)

        customer = Customer.objects.get(
            customer_id=customer_id
        )

        customer.customer_code = data.get(
            'customer_code', customer.customer_code
        )
        customer.customer_name = data.get(
            'customer_name', customer.customer_name
        )
        customer.phone = data.get(
            'phone', customer.phone
        )
        customer.email = data.get(
            'email', customer.email
        )
        customer.address = data.get(
            'address', customer.address
        )
        customer.city = data.get(
            'city', customer.city
        )
        customer.state = data.get(
            'state', customer.state
        )
        customer.pincode = data.get(
            'pincode', customer.pincode
        )

        customer.save()

        return JsonResponse({
            'message': 'Customer updated successfully',
            'customer_id': customer.customer_id,
            'customer_name': customer.customer_name
        })

    except Customer.DoesNotExist:
        return JsonResponse({
            'error': 'Customer not found'
        }, status=404)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)

@api_permission_required('products.delete_customer')
@require_http_methods(["DELETE"])
def delete_customer(request, customer_id):
    try:
        customer = Customer.objects.get(
            customer_id=customer_id
        )

        customer.delete()

        return JsonResponse({
            'message': 'Customer deleted successfully',
            'customer_id': customer_id
        })

    except Customer.DoesNotExist:
        return JsonResponse({
            'error': 'Customer not found'
        }, status=404)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)

@api_permission_required('products.add_order')
@require_POST
def create_order(request):
    try:
        data = json.loads(request.body)

        customer_id = data.get('customer_id')
        items = data.get('items', [])

        tax_rate = Decimal(str(data.get('tax_rate', '5.00')))
        order_discount = Decimal(str(data.get('discount_amount', '0.00')))

        if not items:
            return JsonResponse({
                'error': 'At least one product is required'
            }, status=400)

        if tax_rate < 0 or order_discount < 0:
            return JsonResponse({
                'error': 'Tax and discount cannot be negative'
            }, status=400)

        # Validate customer
        if customer_id is not None:
            if not Customer.objects.filter(
                customer_id=customer_id
            ).exists():
                return JsonResponse({
                    'error': 'Customer not found'
                }, status=404)

        # Validate items and calculate subtotal
        validated_items = []
        subtotal = Decimal('0.00')

        for item in items:
            product_id = int(item['product_id'])
            quantity = int(item['quantity'])

            if quantity <= 0:
                return JsonResponse({
                    'error': 'Quantity must be greater than zero'
                }, status=400)

            product = Product.objects.get(
                product_id=product_id,
                is_active=True
            )

            unit_price = product.selling_price
            line_total = unit_price * quantity

            subtotal += line_total

            validated_items.append({
                'product': product,
                'quantity': quantity,
                'unit_price': unit_price,
                'line_total': line_total
            })

        tax_amount = (
            subtotal * tax_rate / Decimal('100')
        ).quantize(Decimal('0.01'))

        total_amount = (
            subtotal + tax_amount - order_discount
        )

        if total_amount < 0:
            return JsonResponse({
                'error': 'Discount cannot exceed subtotal and tax'
            }, status=400)

        # Create order and update inventory atomically
        with transaction.atomic():

            order = Order.objects.create(
                order_number=f"ORD-{timezone.now():%Y%m%d%H%M%S%f}",
                customer_id=customer_id,
                order_date=timezone.now(),
                subtotal=subtotal,
                tax_amount=tax_amount,
                discount_amount=order_discount,
                total_amount=total_amount,
                payment_method=data.get('payment_method', 'Cash'),
                payment_status=data.get('payment_status', 'Paid'),
                order_status='Completed'
            )

            created_items = []

            for item in validated_items:

                product = item['product']
                quantity_needed = item['quantity']

                # Lock available batches in FEFO order
                batches = list(
                    InventoryBatch.objects
                    .select_for_update()
                    .filter(
                        product=product,
                        remaining_quantity__gt=0,
                        expiry_date__gte=timezone.localdate()
                    )
                    .order_by('expiry_date', 'batch_id')
                )

                available_stock = sum(
                    batch.remaining_quantity
                    for batch in batches
                )

                if available_stock < quantity_needed:
                    raise ValueError(
                        f"Insufficient stock for {product.product_name}. "
                        f"Available: {available_stock}, "
                        f"Requested: {quantity_needed}"
                    )

                order_item = OrderItem.objects.create(
                    order_id=order.order_id,
                    product_id=product.product_id,
                    quantity=quantity_needed,
                    unit_price=item['unit_price'],
                    discount_amount=Decimal('0.00'),
                    tax_rate=tax_rate,
                    subtotal=item['line_total']
                )

                created_items.append(order_item)

                remaining_to_allocate = quantity_needed

                for batch in batches:
                    if remaining_to_allocate == 0:
                        break

                    allocated_quantity = min(
                        batch.remaining_quantity,
                        remaining_to_allocate
                    )

                    batch.remaining_quantity -= allocated_quantity

                    batch.save(
                        update_fields=['remaining_quantity']
                    )

                    # Record batch allocation
                    BatchAllocation.objects.create(
                        order_item_id=order_item.order_item_id,
                        batch_id=batch.batch_id,
                        quantity_allocated=allocated_quantity
                    )

                    # Record stock OUT movement
                    StockMovement.objects.create(
                        product=product,
                        batch=batch,
                        movement_type='OUT',
                        quantity=allocated_quantity,
                        movement_date=timezone.now(),
                        reference_type='Order',
                        reference_id=order.order_id,
                        notes=f'Stock sold through {order.order_number}'
                    )

                    remaining_to_allocate -= allocated_quantity

        return JsonResponse({
            'message': 'Order created successfully',
            'order_id': order.order_id,
            'order_number': order.order_number,
            'subtotal': str(subtotal),
            'tax_amount': str(tax_amount),
            'discount_amount': str(order_discount),
            'total_amount': str(total_amount),
            'items_count': len(created_items)
        }, status=201)

    except Product.DoesNotExist:
        return JsonResponse({
            'error': 'Product not found or inactive'
        }, status=404)

    except ValueError as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)

@api_permission_required('products.view_order')
@require_GET
def order_list(request):
    orders = Order.objects.all().order_by('-order_id')

    order_data = []

    for order in orders:
        customer_name = None

        if order.customer_id:
            customer = Customer.objects.filter(
                customer_id=order.customer_id
            ).first()

            if customer:
                customer_name = customer.customer_name

        items = OrderItem.objects.filter(
            order_id=order.order_id
        )

        item_data = []

        for item in items:
            product = Product.objects.filter(
                product_id=item.product_id
            ).first()

            item_data.append({
                'order_item_id': item.order_item_id,
                'product_id': item.product_id,
                'product_name': (
                    product.product_name if product else None
                ),
                'quantity': item.quantity,
                'unit_price': str(item.unit_price),
                'tax_rate': str(item.tax_rate or 0),
                'discount_amount': str(item.discount_amount or 0),
                'subtotal': str(item.subtotal)
            })

        order_data.append({
            'order_id': order.order_id,
            'order_number': order.order_number,
            'customer_id': order.customer_id,
            'customer_name': customer_name,
            'order_date': (
                order.order_date.isoformat()
                if order.order_date else None
            ),
            'subtotal': str(order.subtotal),
            'tax_amount': str(order.tax_amount or 0),
            'discount_amount': str(order.discount_amount or 0),
            'total_amount': str(order.total_amount),
            'payment_method': order.payment_method,
            'payment_status': order.payment_status,
            'order_status': order.order_status,
            'items': item_data
        })

    return JsonResponse({
        'count': len(order_data),
        'orders': order_data
    })

@api_permission_required('products.view_order')
@require_GET
def order_detail(request, order_id):
    try:
        order = Order.objects.get(order_id=order_id)

        customer_name = None

        if order.customer_id:
            customer = Customer.objects.filter(
                customer_id=order.customer_id
            ).first()

            if customer:
                customer_name = customer.customer_name

        items = OrderItem.objects.filter(
            order_id=order.order_id
        )

        item_data = []

        for item in items:
            product = Product.objects.filter(
                product_id=item.product_id
            ).first()

            item_data.append({
                'order_item_id': item.order_item_id,
                'product_id': item.product_id,
                'product_name': (
                    product.product_name if product else None
                ),
                'quantity': item.quantity,
                'unit_price': str(item.unit_price),
                'subtotal': str(item.subtotal)
            })

        return JsonResponse({
            'order_id': order.order_id,
            'order_number': order.order_number,
            'customer_id': order.customer_id,
            'customer_name': customer_name,
            'order_date': (
                order.order_date.isoformat()
                if order.order_date else None
            ),
            'subtotal': str(order.subtotal),
            'tax_amount': str(order.tax_amount or 0),
            'discount_amount': str(order.discount_amount or 0),
            'total_amount': str(order.total_amount),
            'payment_method': order.payment_method,
            'payment_status': order.payment_status,
            'order_status': order.order_status,
            'items': item_data
        })

    except Order.DoesNotExist:
        return JsonResponse({
            'error': 'Order not found'
        }, status=404)

@api_permission_required('products.change_order')
@require_http_methods(["PATCH"])
def update_order_status(request, order_id):
    try:
        data = json.loads(request.body)

        new_status = data.get('order_status')

        allowed_statuses = [
            'Pending',
            'Completed',
            'Cancelled'
        ]

        if new_status not in allowed_statuses:
            return JsonResponse({
                'error': 'Invalid order status'
            }, status=400)

        order = Order.objects.get(order_id=order_id)

        order.order_status = new_status
        order.save(update_fields=['order_status'])

        return JsonResponse({
            'message': 'Order status updated successfully',
            'order_id': order.order_id,
            'order_status': order.order_status
        })

    except Order.DoesNotExist:
        return JsonResponse({
            'error': 'Order not found'
        }, status=404)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)

@api_permission_required('products.view_supplier')
@require_GET
def supplier_list(request):
    suppliers = Supplier.objects.all().order_by('supplier_id')

    supplier_data = []

    for supplier in suppliers:
        supplier_data.append({
            'supplier_id': supplier.supplier_id,
            'supplier_name': supplier.supplier_name,
            'supplier_code': supplier.supplier_code,
            'contact_person': supplier.contact_person,
            'phone': supplier.phone,
            'email': supplier.email,
            'address': supplier.address,
            'city': supplier.city,
            'state': supplier.state,
            'pincode': supplier.pincode,
            'is_active': supplier.is_active
        })

    return JsonResponse({
        'count': len(supplier_data),
        'suppliers': supplier_data
    })

@api_permission_required('products.add_supplier')
@require_POST
def create_supplier(request):
    try:
        data = json.loads(request.body)

        supplier = Supplier.objects.create(
            supplier_name=data['supplier_name'],
            supplier_code=data['supplier_code'],
            phone=data['phone'],
            contact_person=data.get('contact_person'),
            email=data.get('email'),
            address=data.get('address'),
            city=data.get('city'),
            state=data.get('state'),
            pincode=data.get('pincode'),
            is_active=data.get('is_active', True)
        )

        return JsonResponse({
            'message': 'Supplier created successfully',
            'supplier_id': supplier.supplier_id,
            'supplier_name': supplier.supplier_name,
            'supplier_code': supplier.supplier_code
        }, status=201)

    except KeyError as e:
        return JsonResponse({
            'error': f'Missing required field: {e}'
        }, status=400)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)

@api_permission_required('products.change_supplier')
@require_http_methods(["PUT"])
def update_supplier(request, supplier_id):
    try:
        data = json.loads(request.body)

        supplier = Supplier.objects.get(
            supplier_id=supplier_id
        )

        allowed_fields = [
            'supplier_name',
            'supplier_code',
            'contact_person',
            'phone',
            'email',
            'address',
            'city',
            'state',
            'pincode',
            'is_active'
        ]

        for field in allowed_fields:
            if field in data:
                setattr(supplier, field, data[field])

        supplier.save()

        return JsonResponse({
            'message': 'Supplier updated successfully',
            'supplier_id': supplier.supplier_id,
            'supplier_name': supplier.supplier_name,
            'supplier_code': supplier.supplier_code
        })

    except Supplier.DoesNotExist:
        return JsonResponse({
            'error': 'Supplier not found'
        }, status=404)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)

@api_permission_required('products.delete_supplier')
@require_http_methods(["DELETE"])
def delete_supplier(request, supplier_id):
    try:
        supplier = Supplier.objects.get(
            supplier_id=supplier_id
        )

        supplier.delete()

        return JsonResponse({
            'message': 'Supplier deleted successfully',
            'supplier_id': supplier_id
        })

    except Supplier.DoesNotExist:
        return JsonResponse({
            'error': 'Supplier not found'
        }, status=404)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)

@api_permission_required('products.view_purchase')
@require_GET
def purchase_list(request):
    purchases = Purchase.objects.all().order_by('-purchase_id')

    purchase_data = []

    for purchase in purchases:
        purchase_data.append({
            'purchase_id': purchase.purchase_id,
            'invoice_number': purchase.invoice_number,
            'supplier_id': purchase.supplier_id,
            'purchase_date': purchase.purchase_date,
            'subtotal': str(purchase.subtotal),
            'tax_amount': str(purchase.tax_amount),
            'discount_amount': str(purchase.discount_amount),
            'total_amount': str(purchase.total_amount),
            'payment_status': purchase.payment_status,
            'purchase_status': purchase.purchase_status,
            'notes': purchase.notes
        })

    return JsonResponse({
        'count': len(purchase_data),
        'purchases': purchase_data
    })

@api_permission_required('products.view_purchase')
@require_GET
def purchase_detail(request, purchase_id):
    try:
        purchase = Purchase.objects.get(
            purchase_id=purchase_id
        )

        purchase_data = {
            'purchase_id': purchase.purchase_id,
            'invoice_number': purchase.invoice_number,
            'supplier_id': purchase.supplier_id,
            'purchase_date': purchase.purchase_date,
            'subtotal': str(purchase.subtotal),
            'tax_amount': str(purchase.tax_amount),
            'discount_amount': str(purchase.discount_amount),
            'total_amount': str(purchase.total_amount),
            'payment_status': purchase.payment_status,
            'purchase_status': purchase.purchase_status,
            'notes': purchase.notes
        }

        items = PurchaseItem.objects.filter(
            purchase_id=purchase_id
        )

        item_data = []

        for item in items:
            item_data.append({
                'purchase_item_id': item.purchase_item_id,
                'product_id': item.product_id,
                'quantity': item.quantity,
                'unit_cost': str(item.unit_cost),
                'tax_rate': str(item.tax_rate),
                'discount_amount': str(item.discount_amount),
                'line_total': str(item.line_total)
            })

        purchase_data['items'] = item_data

        return JsonResponse(purchase_data)

    except Purchase.DoesNotExist:
        return JsonResponse({
            'error': 'Purchase not found'
        }, status=404)

@api_permission_required('products.change_purchase')
@require_http_methods(["PATCH"])
def update_purchase_status(request, purchase_id):
    try:
        data = json.loads(request.body)

        purchase = Purchase.objects.get(
            purchase_id=purchase_id
        )

        allowed_payment_status = [
            'Pending', 'Paid', 'Partial'
        ]

        allowed_purchase_status = [
            'Pending', 'Received', 'Cancelled'
        ]

        if 'payment_status' in data:
            if data['payment_status'] not in allowed_payment_status:
                return JsonResponse({
                    'error': 'Invalid payment status'
                }, status=400)

            purchase.payment_status = data['payment_status']

        if 'purchase_status' in data:
            if data['purchase_status'] not in allowed_purchase_status:
                return JsonResponse({
                    'error': 'Invalid purchase status'
                }, status=400)

            purchase.purchase_status = data['purchase_status']

        purchase.save()

        return JsonResponse({
            'message': 'Purchase status updated successfully',
            'purchase_id': purchase.purchase_id,
            'payment_status': purchase.payment_status,
            'purchase_status': purchase.purchase_status
        })

    except Purchase.DoesNotExist:
        return JsonResponse({
            'error': 'Purchase not found'
        }, status=404)

    except Exception as e:
        return JsonResponse({
            'error': str(e)
        }, status=400)
