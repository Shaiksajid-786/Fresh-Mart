
from django.db import models


class Category(models.Model):
    category_id = models.AutoField(primary_key=True)
    category_name = models.CharField(max_length=100, unique=True)
    description = models.TextField(null=True, blank=True)

    class Meta:
        db_table = 'categories'
        managed = False

    def __str__(self):
        return self.category_name


class Product(models.Model):
    product_id = models.AutoField(primary_key=True)
    product_name = models.CharField(max_length=150)
    brand = models.CharField(max_length=100, null=True, blank=True)
    sku = models.CharField(max_length=50, unique=True)

    category = models.ForeignKey(
        Category,
        on_delete=models.DO_NOTHING,
        db_column='category_id'
    )

    cost_price = models.DecimalField(max_digits=10, decimal_places=2)
    selling_price = models.DecimalField(max_digits=10, decimal_places=2)
    unit = models.CharField(max_length=20)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'products'
        managed = False

    def __str__(self):
        return self.product_name


class InventoryBatch(models.Model):
    batch_id = models.AutoField(primary_key=True)
    purchase_item_id = models.IntegerField()

    product = models.ForeignKey(
        Product,
        on_delete=models.DO_NOTHING,
        db_column='product_id'
    )

    batch_number = models.CharField(max_length=100, unique=True)
    quantity_received = models.IntegerField()
    remaining_quantity = models.IntegerField()
    manufacturing_date = models.DateField(null=True, blank=True)
    expiry_date = models.DateField(null=True, blank=True)
    received_date = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'inventory_batches'
        managed = False

    def __str__(self):
        return self.batch_number


class StockMovement(models.Model):
    movement_id = models.AutoField(primary_key=True)

    product = models.ForeignKey(
        Product,
        on_delete=models.DO_NOTHING,
        db_column='product_id'
    )

    batch = models.ForeignKey(
        InventoryBatch,
        on_delete=models.DO_NOTHING,
        db_column='batch_id'
    )

    movement_type = models.CharField(max_length=30)
    quantity = models.IntegerField()
    movement_date = models.DateTimeField(null=True, blank=True)
    reference_type = models.CharField(max_length=30, null=True, blank=True)
    reference_id = models.IntegerField(null=True, blank=True)
    notes = models.TextField(null=True, blank=True)

    class Meta:
        db_table = 'stock_movements'
        managed = False

    def __str__(self):
        return self.movement_type


class Purchase(models.Model):
    purchase_id = models.AutoField(primary_key=True)
    invoice_number = models.CharField(max_length=100, unique=True)
    supplier_id = models.IntegerField()
    purchase_date = models.DateTimeField()
    subtotal = models.DecimalField(max_digits=12, decimal_places=2)
    tax_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    total_amount = models.DecimalField(max_digits=12, decimal_places=2)
    payment_status = models.CharField(max_length=20)
    purchase_status = models.CharField(max_length=20)
    notes = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'purchases'
        managed = False


class PurchaseItem(models.Model):
    purchase_item_id = models.AutoField(primary_key=True)
    purchase_id = models.IntegerField()
    product_id = models.IntegerField()
    quantity = models.IntegerField()
    unit_cost = models.DecimalField(max_digits=10, decimal_places=2)
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    discount_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    line_total = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        db_table = 'purchase_items'
        managed = False


class Customer(models.Model):
    customer_id = models.AutoField(primary_key=True)
    customer_code = models.CharField(max_length=50, unique=True)
    customer_name = models.CharField(max_length=150)
    phone = models.CharField(max_length=20)
    email = models.CharField(max_length=254, null=True, blank=True)
    address = models.TextField(null=True, blank=True)
    city = models.CharField(max_length=100, null=True, blank=True)
    state = models.CharField(max_length=100, null=True, blank=True)
    pincode = models.CharField(max_length=10, null=True, blank=True)
    created_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'customers'
        managed = False

    def __str__(self):
        return self.customer_name


class Order(models.Model):
    order_id = models.AutoField(primary_key=True)
    order_number = models.CharField(max_length=100, unique=True)
    customer_id = models.IntegerField(null=True, blank=True)
    order_date = models.DateTimeField(null=True, blank=True)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2)
    tax_amount = models.DecimalField(
        max_digits=12, decimal_places=2,
        null=True, blank=True
    )
    discount_amount = models.DecimalField(
        max_digits=12, decimal_places=2,
        null=True, blank=True
    )
    total_amount = models.DecimalField(
        max_digits=12, decimal_places=2
    )
    payment_method = models.CharField(
        max_length=30, null=True, blank=True
    )
    payment_status = models.CharField(max_length=20)
    order_status = models.CharField(max_length=20)

    class Meta:
        db_table = 'orders'
        managed = False

    def __str__(self):
        return self.order_number


class OrderItem(models.Model):
    order_item_id = models.AutoField(primary_key=True)
    order_id = models.IntegerField()
    product_id = models.IntegerField()
    quantity = models.IntegerField()
    unit_price = models.DecimalField(
        max_digits=10, decimal_places=2
    )
    discount_amount = models.DecimalField(
        max_digits=10, decimal_places=2,
        null=True, blank=True
    )
    tax_rate = models.DecimalField(
        max_digits=5, decimal_places=2,
        null=True, blank=True
    )
    subtotal = models.DecimalField(
        max_digits=12, decimal_places=2
    )

    class Meta:
        db_table = 'order_items'
        managed = False

    def __str__(self):
        return f"Order Item {self.order_item_id}"


class BatchAllocation(models.Model):
    allocation_id = models.AutoField(primary_key=True)
    order_item_id = models.IntegerField()
    batch_id = models.IntegerField()
    quantity_allocated = models.IntegerField()
    allocated_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'batch_allocations'
        managed = False

    def __str__(self):
        return f"Allocation {self.allocation_id}"


class Supplier(models.Model):
    supplier_id = models.AutoField(primary_key=True)
    supplier_name = models.CharField(max_length=150)
    supplier_code = models.CharField(max_length=50, unique=True)
    contact_person = models.CharField(
        max_length=100, null=True, blank=True
    )
    phone = models.CharField(max_length=20)
    email = models.CharField(
        max_length=254, null=True, blank=True
    )
    address = models.TextField(null=True, blank=True)
    city = models.CharField(
        max_length=100, null=True, blank=True
    )
    state = models.CharField(
        max_length=100, null=True, blank=True
    )
    pincode = models.CharField(
        max_length=10, null=True, blank=True
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'suppliers'
        managed = False

    def __str__(self):
        return self.supplier_name
