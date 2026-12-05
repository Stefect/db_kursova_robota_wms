# Документація схеми бази даних WMS

## Діаграма сутність-зв'язок (ERD)

```mermaid
erDiagram
    SUPPLIER {
        int supplier_id PK
        string company_name
    }
    SUPPLY_ORDER {
        int order_id PK
        int supplier_id FK
        string order_number UK
        order_status status
    }
    SUPPLY_ITEM {
        int order_id PK, FK
        int product_id PK, FK
        int location_id FK
        int quantity
    }
    PRODUCT {
        int product_id PK
        string sku_code UK
        string name
        int min_stock_level
    }
    WAREHOUSE_LOCATION {
        int location_id PK
        string location_code UK
        string zone
        string shelf_number
        string cell_number
    }
    INVENTORY_STOCK {
        int product_id PK, FK
        int location_id PK, FK
        int quantity
    }
    INVENTORY_MOVEMENT {
        int movement_id PK
        movement_kind movement_type
        int product_id FK
        int from_location_id FK
        int to_location_id FK
        int quantity
        timestamp movement_date
        string created_by
    }

    SUPPLIER ||--o{ SUPPLY_ORDER : "supplies"
    SUPPLY_ORDER ||--o{ SUPPLY_ITEM : "contains"
    PRODUCT ||--o{ SUPPLY_ITEM : "included_in"
    WAREHOUSE_LOCATION ||--o{ SUPPLY_ITEM : "receiving_location"
    PRODUCT ||--o{ INVENTORY_STOCK : "has_stock_in"
    WAREHOUSE_LOCATION ||--o{ INVENTORY_STOCK : "holds_stock"
    PRODUCT ||--o{ INVENTORY_MOVEMENT : "moves"
    WAREHOUSE_LOCATION ||--o{ INVENTORY_MOVEMENT : "from_location"
    WAREHOUSE_LOCATION |o--o{ INVENTORY_MOVEMENT : "to_location (NULL при списанні)"
```

У `SUPPLY_ITEM` та `INVENTORY_STOCK` первинні ключі складені з двох FK. Для руху комірка-відправник обов'язкова; комірка-отримувач потрібна для `transfer` і відсутня для `write_off`.

## Опис таблиць

### Таблиця: `supplier`
Призначення: постачальники товарів.

| Стовпець | Тип | Обмеження | Опис |
|----------|-----|-----------|------|
| supplier_id | INTEGER | PRIMARY KEY, IDENTITY | Ідентифікатор постачальника |
| company_name | VARCHAR(100) | NOT NULL | Назва компанії |
| contact_person | VARCHAR(100) | NOT NULL | Контактна особа |
| phone | VARCHAR(20) | NOT NULL, CHECK (LIKE '+%') | Телефон |
| email | VARCHAR(100) | NOT NULL, UNIQUE | Email |
| address | VARCHAR(255) | NOT NULL | Адреса |
| version | INTEGER | NOT NULL, DEFAULT 1 | Версія для оптимістичного блокування |
| deleted_at | TIMESTAMP | NULL | Мітка м'якого видалення (NULL = активний) |

Індекси: PK `supplier_pkey`, UNIQUE `supplier_email_key`, `idx_supplier_deleted_at`.  
Зв'язки: один-до-багатьох з `supply_order`.

### Таблиця: `product`
Призначення: каталог товарів.

| Стовпець | Тип | Обмеження | Опис |
|----------|-----|-----------|------|
| product_id | INTEGER | PRIMARY KEY, IDENTITY | Ідентифікатор товару |
| sku_code | VARCHAR(50) | NOT NULL, UNIQUE | Артикул |
| name | VARCHAR(100) | NOT NULL | Назва |
| description | TEXT | NULL | Опис |
| unit | unit_type (ENUM) | NOT NULL, DEFAULT 'piece' | Одиниця виміру |
| min_stock_level | INTEGER | NOT NULL, DEFAULT 0, CHECK (>=0) | Мінімальний залишок |
| deleted_at | TIMESTAMP | NULL | Мітка м'якого видалення (NULL = активний) |

Індекси: PK `product_pkey`, UNIQUE `product_sku_code_key`.  
Зв'язки: один-до-багатьох з `supply_item`, `inventory_stock`, `inventory_movement`.

### Таблиця: `warehouse_location`
Призначення: комірки складу.

| Стовпець | Тип | Обмеження | Опис |
|----------|-----|-----------|------|
| location_id | INTEGER | PRIMARY KEY, IDENTITY | Ідентифікатор комірки |
| location_code | VARCHAR(50) | NOT NULL, UNIQUE | Код комірки |
| zone | VARCHAR(50) | NOT NULL | Зона |
| shelf_number | VARCHAR(50) | NOT NULL | Стелаж |
| max_capacity | INTEGER | NOT NULL, CHECK (>0) | Місткість |
| cell_number | VARCHAR(50) | NOT NULL, DEFAULT '1' | Номер комірки на стелажі |

Обмеження: `uk_zone_shelf_cell UNIQUE (zone, shelf_number, cell_number)` — на стелажі може бути кілька комірок, але не дві за однією адресою.  
Індекси: PK `warehouse_location_pkey`, UNIQUE `warehouse_location_location_code_key`, UNIQUE `uk_zone_shelf_cell`.  
Зв'язки: один-до-багатьох з `supply_item`, `inventory_stock`, `inventory_movement`.

### Таблиця: `supply_order`
Призначення: накладні постачання.

| Стовпець | Тип | Обмеження | Опис |
|----------|-----|-----------|------|
| order_id | INTEGER | PRIMARY KEY, IDENTITY | Ідентифікатор накладної |
| order_number | VARCHAR(50) | NOT NULL, UNIQUE | Номер накладної |
| supplier_id | INTEGER | NOT NULL, FK → supplier | Постачальник |
| supply_date | TIMESTAMP | NOT NULL, DEFAULT now() | Дата постачання |
| total_cost | NUMERIC(10,2) | NOT NULL, DEFAULT 0, CHECK (>=0) | Сума (денормалізований кеш) |
| status | order_status (ENUM) | NOT NULL, DEFAULT 'draft' | Статус |

Індекси: PK `supply_order_pkey`, UNIQUE `supply_order_order_number_key`, `idx_supply_order_supplier`.  
Зв'язки: багато-до-одного з `supplier`; один-до-багатьох з `supply_item`.

### Таблиця: `supply_item`
Призначення: позиції накладної.

| Стовпець | Тип | Обмеження | Опис |
|----------|-----|-----------|------|
| order_id | INTEGER | NOT NULL, FK → supply_order | Накладна |
| product_id | INTEGER | NOT NULL, FK → product | Товар |
| location_id | INTEGER | NOT NULL, FK → warehouse_location | Комірка приймання |
| quantity | INTEGER | NOT NULL, CHECK (>0) | Кількість |
| unit_price | NUMERIC(10,2) | NOT NULL, CHECK (>=0) | Ціна за одиницю |
| batch_number | VARCHAR(50) | NOT NULL | Номер партії |
| expiry_date | DATE | NULL | Термін придатності |

PK: складений `(order_id, product_id)`.  
Індекси: PK `supply_item_pkey`, `idx_supply_item_product`, `idx_supply_item_location`.  
Зв'язки: багато-до-одного з `supply_order`, `product` і `warehouse_location`; разом із `supply_order` реалізує зв'язок M:N між накладними та товарами.

### Таблиця: `inventory_stock`
Призначення: поточні залишки по комірках.

| Стовпець | Тип | Обмеження | Опис |
|----------|-----|-----------|------|
| product_id | INTEGER | NOT NULL, FK → product | Товар |
| location_id | INTEGER | NOT NULL, FK → warehouse_location | Комірка |
| quantity | INTEGER | NOT NULL, CHECK (>=0) | Кількість |

PK: складений `(product_id, location_id)`.  
Індекси: PK `inventory_stock_pkey`, `idx_inventory_stock_location`.  
Зв'язки: багато-до-одного з `product` і `warehouse_location`; разом реалізує зв'язок M:N між товарами та комірками.

### Таблиця: `inventory_movement`
Призначення: журнал переміщень і списань.

| Стовпець | Тип | Обмеження | Опис |
|----------|-----|-----------|------|
| movement_id | INTEGER | PRIMARY KEY, IDENTITY | Ідентифікатор руху |
| movement_type | movement_kind (ENUM) | NOT NULL | Тип (transfer/write_off) |
| product_id | INTEGER | NOT NULL, FK → product | Товар |
| from_location_id | INTEGER | NOT NULL, FK → warehouse_location | Звідки |
| to_location_id | INTEGER | NULL (FK) | Куди (NULL для списання) |
| quantity | INTEGER | NOT NULL, CHECK (>0) | Кількість |
| reason | VARCHAR(255) | NULL | Причина |
| movement_date | TIMESTAMP | NOT NULL, DEFAULT now() | Дата руху |
| created_by | VARCHAR(100) | NOT NULL | Автор |

Обмеження: `chk_different_locations`, `chk_movement_target`.  
Індекси: PK `inventory_movement_pkey`, `idx_inventory_movement_product_date`, `idx_inventory_movement_from`, `idx_inventory_movement_to`.  
Зв'язки: багато-до-одного з `product`; двічі з `warehouse_location` (через `from_location_id` і `to_location_id`).

### Матеріалізоване представлення: `mv_product_stock_summary`
Призначення: денормалізоване зведення для всіх товарів, включно з товарами без залишку (`total_qty = 0`, `locations_cnt = 0`); у суму та кількість комірок входять лише додатні залишки. Деактивовані товари в представленні присутні; звіт `/reports` відфільтровує їх при читанні.

Стовпці: `product_id`, `sku_code`, `name`, `total_qty`, `locations_cnt`.  
Індекси: `idx_mv_product_stock_summary_pk` (UNIQUE), `idx_mv_product_stock_summary_qty`.  
Оновлюється застосунком (`REFRESH ... CONCURRENTLY`) після оприбуткування та переміщення/списання; помилки оновлення ігноруються.

## Рішення щодо дизайну

- **Нормалізація:** схема приведена до 3НФ. Виняток — `total_cost` у `supply_order` зберігається як денормалізований кеш суми позицій для швидкого читання; перераховується застосунком при додаванні/видаленні позицій. `inventory_stock` — матеріалізований оперативний стан залишків (інакше кожен запит залишків вимагав би агрегації всієї історії рухів).
- **Ключі:** сутності з власним ідентифікатором використовують `INTEGER GENERATED ALWAYS AS IDENTITY`. Таблиці сполучення `supply_item` та `inventory_stock` мають складений PK з двох FK.
- **Тригери:** свідомо не використовуються — цілісність стану (залишки, статуси, сума) забезпечується застосунком у транзакціях.
- **Індексування:** додано індекси на FK і поля, що часто використовуються у фільтрах/JOIN/сортуванні (supplier_id, product_id, location_id, movement_date, deleted_at). PK/UNIQUE створюють власні індекси автоматично.
- **Оптимістичне блокування:** колонка `version` у `supplier` для сценарію оновлення постачальника; при застарілій версії повертається HTTP 409.
- **Видалення:** жорстке видалення (hard delete) для комірок і накладних (оприбуткована накладна не видаляється) та маршрути жорсткого видалення для товарів і постачальників з обробкою FK-помилок; м'яке видалення (soft delete) для товарів і постачальників через колонку `deleted_at` (деактивація без втрати історії). Обидва підходи реалізовані.
