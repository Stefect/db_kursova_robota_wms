# Документація складних аналітичних запитів (OLAP)

## Запит 1: Залишки по товарах

Бізнес-питання: Скільки одиниць кожного товару є на складі (з урахуванням усіх комірок)?

SQL-запит:
```sql
SELECT p.sku_code, p.name,
       COALESCE(SUM(st.quantity), 0)::int AS total_qty
FROM product p
LEFT JOIN inventory_stock st ON st.product_id = p.product_id AND st.quantity > 0
WHERE p.deleted_at IS NULL
GROUP BY p.product_id, p.sku_code, p.name
ORDER BY total_qty DESC;
```

Пояснення:
- LEFT JOIN з умовою в ON додає всі активні товари, а до суми входять лише комірки з додатним залишком.
- COALESCE показує 0 для товарів без додатного залишку.
- WHERE p.deleted_at IS NULL виключає деактивовані (soft delete) товари.

Приклад виводу:
| sku_code | name | total_qty |
|---|---|---|
| SKU-PATCH-1M | Патчкорд UTP 1м | 495 |
| SKU-RJ45-100 | Конектори RJ-45 | 100 |
| SKU-UTP-5E | Кабель вита пара UTP Cat5e | 30 |
| SKU-SWITCH-8P | Комутатор 8 портів Gigabit | 20 |
| SKU-ROUTER-AC | Маршрутизатор Wi-Fi AC1200 | 10 |

---

## Запит 2: Товари нижче мінімального залишку

Бізнес-питання: Які товари мають залишок менший за встановлений мінімум?

SQL-запит:
```sql
SELECT p.sku_code, p.name, p.min_stock_level,
       COALESCE(SUM(st.quantity), 0)::int AS total_qty
FROM product p
LEFT JOIN inventory_stock st ON st.product_id = p.product_id
WHERE p.deleted_at IS NULL
GROUP BY p.product_id, p.sku_code, p.name, p.min_stock_level
HAVING COALESCE(SUM(st.quantity), 0) < p.min_stock_level
ORDER BY total_qty;
```

Пояснення:
- HAVING фільтрує групи за умовою порівняння суми залишків з мінімумом.
- Використовується у звіті "Товари нижче мінімуму".
- Деактивовані товари виключено до групування (WHERE p.deleted_at IS NULL).

Приклад виводу:
На демо-даних із `db/schema.sql` запит повертає 0 рядків: усі товари мають залишок не нижче мінімального.

---

## Запит 3: Вартість постачань за постачальниками (лише отримані)

Бізнес-питання: Які постачальники принесли найбільшу вартість отриманих накладних?

SQL-запит:
```sql
SELECT s.company_name,
       COUNT(DISTINCT o.order_id)::int AS orders_cnt,
       COALESCE(SUM(si.quantity * si.unit_price), 0)::numeric AS total_value
FROM supplier s
JOIN supply_order o ON o.supplier_id = s.supplier_id AND o.status = 'received'
JOIN supply_item si ON si.order_id = o.order_id
GROUP BY s.supplier_id, s.company_name
ORDER BY total_value DESC;
```

Пояснення:
- JOIN трьох таблиць (supplier, supply_order, supply_item).
- Фільтр за статусом 'received' у JOIN-умові.
- Агрегація SUM(quantity * unit_price) за постачальником.

Приклад виводу:
| company_name | orders_cnt | total_value |
|---|---|---|
| ТОВ ЕлектроПостач | 1 | 105000.00 |
| ТОВ КабельТрейд | 1 | 42000.00 |
| ПрАТ ТехноСвіт | 1 | 18500.00 |

---

## Запит 4: Частка товару у загальному залишку (віконна функція)

Бізнес-питання: Яку частку загального залишку складає кожен товар?

SQL-запит:
```sql
SELECT p.sku_code, p.name,
       COALESCE(SUM(st.quantity), 0)::int AS total_qty,
       ROUND(100.0 * COALESCE(SUM(st.quantity), 0)
             / NULLIF((SELECT SUM(st2.quantity)
                       FROM inventory_stock st2
                       JOIN product p2 ON p2.product_id = st2.product_id
                       WHERE p2.deleted_at IS NULL AND st2.quantity > 0), 0), 2) AS share_pct
FROM product p
LEFT JOIN inventory_stock st ON st.product_id = p.product_id AND st.quantity > 0
WHERE p.deleted_at IS NULL
GROUP BY p.product_id, p.sku_code, p.name
ORDER BY share_pct DESC NULLS LAST;
```

Пояснення:
- Показуються всі активні товари; нульовий залишок має частку 0, коли загальний залишок додатний.
- У чисельнику та знаменнику враховуються лише додатні залишки.
- NULLIF захищає від ділення на нуль.
- Результат — відсоток частки кожного товару.

Приклад виводу:
| sku_code | name | total_qty | share_pct |
|---|---|---|---|
| SKU-PATCH-1M | Патчкорд UTP 1м | 495 | 75.57 |
| SKU-RJ45-100 | Конектори RJ-45 | 100 | 15.27 |
| SKU-UTP-5E | Кабель вита пара UTP Cat5e | 30 | 4.58 |
| SKU-SWITCH-8P | Комутатор 8 портів Gigabit | 20 | 3.05 |
| SKU-ROUTER-AC | Маршрутизатор Wi-Fi AC1200 | 10 | 1.53 |

---

## Запит 5: Товари, що зберігаються у кількох комірках (з середнім залишком)

Бізнес-питання: Які товари розміщені більше ніж в одній комірці і який їхній середній залишок на комірку?

SQL-запит:
```sql
SELECT sku_code, name, locs_cnt, avg_qty
FROM (
  SELECT p.sku_code, p.name,
         COUNT(st.location_id)::int AS locs_cnt,
         ROUND(AVG(st.quantity)::numeric, 2) AS avg_qty
  FROM product p
  JOIN inventory_stock st ON st.product_id = p.product_id AND st.quantity > 0
  WHERE p.deleted_at IS NULL
  GROUP BY p.product_id, p.sku_code, p.name
) x
WHERE locs_cnt > 1
ORDER BY locs_cnt DESC, sku_code;
```

Пояснення:
- Підзапит (derived table) агрегує за товаром, не враховуючи порожні комірки.
- Зовнішній запит фільтрує товари з більш ніж однією коміркою.
- Деактивовані товари виключено у вкладеному запиті (WHERE p.deleted_at IS NULL).
- Використовується для аналізу розподілу запасів.

Приклад виводу:
| sku_code | name | locs_cnt | avg_qty |
|---|---|---|---|
| SKU-PATCH-1M | Патчкорд UTP 1м | 2 | 247.50 |
| SKU-RJ45-100 | Конектори RJ-45 | 2 | 50.00 |
| SKU-SWITCH-8P | Комутатор 8 портів Gigabit | 2 | 10.00 |
| SKU-UTP-5E | Кабель вита пара UTP Cat5e | 2 | 15.00 |

---

## Запит 6: Рейтинг товарів за залишком (DENSE_RANK)

Бізнес-питання: Як ранжуються товари за загальним залишком?

SQL-запит:
```sql
SELECT p.sku_code, p.name,
       COALESCE(SUM(st.quantity), 0)::int AS total_qty,
       DENSE_RANK() OVER (ORDER BY COALESCE(SUM(st.quantity), 0) DESC)::int AS rnk
FROM product p
LEFT JOIN inventory_stock st ON st.product_id = p.product_id AND st.quantity > 0
WHERE p.deleted_at IS NULL
GROUP BY p.product_id, p.sku_code, p.name
ORDER BY rnk, p.sku_code;
```

Пояснення:
- Віконна функція DENSE_RANK присвоює ранг без пропусків.
- Агрегація виконується в GROUP BY, ранжування — поверх результату.
- До рейтингу потрапляють усі активні товари, зокрема з нульовим залишком; такі товари мають останній ранг.
- Деактивовані товари відфільтровано до групування, тому ранги рахуються лише по активних.

Приклад виводу:
| sku_code | name | total_qty | rnk |
|---|---|---|---|
| SKU-PATCH-1M | Патчкорд UTP 1м | 495 | 1 |
| SKU-RJ45-100 | Конектори RJ-45 | 100 | 2 |
| SKU-UTP-5E | Кабель вита пара UTP Cat5e | 30 | 3 |
| SKU-SWITCH-8P | Комутатор 8 портів Gigabit | 20 | 4 |
| SKU-ROUTER-AC | Маршрутизатор Wi-Fi AC1200 | 10 | 5 |

---

## Запит 7: Щомісячна вартість отриманих постачань (CTE)

Бізнес-питання: Яка щомісячна вартість отриманих постачань за постачальниками?

SQL-запит:
```sql
WITH monthly AS (
  SELECT o.supplier_id,
         DATE_TRUNC('month', o.supply_date) AS month,
         SUM(si.quantity * si.unit_price) AS total_value
  FROM supply_order o
  JOIN supply_item si ON si.order_id = o.order_id
  WHERE o.status = 'received'
  GROUP BY o.supplier_id, DATE_TRUNC('month', o.supply_date)
)
SELECT s.company_name, m.month, m.total_value
FROM monthly m
JOIN supplier s ON s.supplier_id = m.supplier_id
ORDER BY m.month DESC, m.total_value DESC;
```

Пояснення:
- CTE `monthly` обчислює агрегат по місяцях і постачальниках.
- Зовнішній запит приєднує назву постачальника.
- Демонструє використання `WITH` (Common Table Expression).

Приклад виводу:
| company_name | month | total_value |
|---|---|---|
| ТОВ ЕлектроПостач | 2026-12-01 00:00:00 | 105000.00 |
| ТОВ КабельТрейд | 2026-12-01 00:00:00 | 42000.00 |
| ПрАТ ТехноСвіт | 2026-12-01 00:00:00 | 18500.00 |

Значення `month` залежить від дати завантаження демо-даних.

---

## Запит 8: Товари з рухами або залишками (UNION)

Бізнес-питання: Які товари мають або залишки, або рухи по складу?

SQL-запит:
```sql
SELECT p.sku_code, p.name
FROM product p
JOIN inventory_stock st ON st.product_id = p.product_id AND st.quantity > 0
UNION
SELECT p.sku_code, p.name
FROM product p
JOIN inventory_movement m ON m.product_id = p.product_id
ORDER BY sku_code;
```

Пояснення:
- UNION об'єднує результати двох запитів без дублікатів.
- Демонструє операцію над множинами (set operation).

Приклад виводу:
| sku_code | name |
|---|---|
| SKU-PATCH-1M | Патчкорд UTP 1м |
| SKU-RJ45-100 | Конектори RJ-45 |
| SKU-ROUTER-AC | Маршрутизатор Wi-Fi AC1200 |
| SKU-SWITCH-8P | Комутатор 8 портів Gigabit |
| SKU-UTP-5E | Кабель вита пара UTP Cat5e |

---

## Запит 9: Рейтинг постачальників за вартістю отриманих накладних

Бізнес-питання: Хто з постачальників дає найбільшу частку отриманих постачань?

SQL-запит:
```sql
WITH supplier_totals AS (
  SELECT s.supplier_id, s.company_name,
         COUNT(DISTINCT o.order_id)::int AS orders_cnt,
         SUM(si.quantity * si.unit_price) AS total_value
  FROM supplier s
  JOIN supply_order o ON o.supplier_id = s.supplier_id AND o.status = 'received'
  JOIN supply_item si ON si.order_id = o.order_id
  GROUP BY s.supplier_id, s.company_name
)
SELECT company_name, orders_cnt, total_value,
       RANK() OVER (ORDER BY total_value DESC)::int AS rnk,
       ROUND(100.0 * total_value / NULLIF(SUM(total_value) OVER (), 0), 2) AS share_pct
FROM supplier_totals
ORDER BY rnk, company_name;
```

Пояснення:
- CTE `supplier_totals` рахує кількість і вартість отриманих накладних за постачальником.
- `RANK()` визначає місце, `SUM(...) OVER ()` дає загальну суму для обчислення частки.

Приклад виводу:
| company_name | orders_cnt | total_value | rnk | share_pct |
|---|---|---|---|---|
| ТОВ ЕлектроПостач | 1 | 105000.00 | 1 | 63.44 |
| ТОВ КабельТрейд | 1 | 42000.00 | 2 | 25.38 |
| ПрАТ ТехноСвіт | 1 | 18500.00 | 3 | 11.18 |

---

## Запит 10: Список залишків по комірках

Бізнес-питання: Яка кількість кожного товару є в кожній комірці?

SQL-запит:
```sql
SELECT p.sku_code, p.name, l.location_code, st.quantity
FROM inventory_stock st
JOIN product p ON p.product_id = st.product_id
JOIN warehouse_location l ON l.location_id = st.location_id
WHERE st.quantity > 0
ORDER BY p.sku_code, l.location_code;
```

Пояснення:
- Список не показує рядки з нульовою кількістю.
- У вебзастосунку доступний пошук за артикулом, назвою товару або кодом комірки та посторінковий перегляд.

---

## Запит 11: Журнал рухів з фільтром за типом

Бізнес-питання: Які переміщення або списання виконувалися, і що було найновішим?

SQL-запит:
```sql
SELECT m.movement_id, m.movement_type, p.sku_code,
       fl.location_code AS from_loc, tl.location_code AS to_loc,
       m.quantity, m.reason, m.movement_date, m.created_by
FROM inventory_movement m
JOIN product p ON p.product_id = m.product_id
JOIN warehouse_location fl ON fl.location_id = m.from_location_id
LEFT JOIN warehouse_location tl ON tl.location_id = m.to_location_id
WHERE m.movement_type = 'transfer' -- необов'язковий фільтр: 'transfer' або 'write_off'
ORDER BY m.movement_date DESC, m.movement_id DESC;
```

Пояснення:
- Фільтр типу необов'язковий: без нього показуються обидва типи — `transfer` і `write_off`.
- Для списання `to_location_id` відсутній, тому цільова комірка приєднана через `LEFT JOIN`.
- Новіші рухи показуються першими; `movement_id DESC` задає стабільний порядок для однакової дати.
- У вебзастосунку журнал також підтримує пошук за артикулом, автором або причиною та посторінковий перегляд.
