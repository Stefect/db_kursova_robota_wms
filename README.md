# WMS — система адресного складського обліку (курсова робота)

Node.js (Express) + PostgreSQL. Система складського обліку (WMS): довідники, накладні постачання,
залишки по комірках, переміщення та аналітичні звіти.

## Команда

- Бенедюк Ярослав Миколайович
- Прасол Максим Олександрович

### Спільна робота

- проєктування схеми БД, нормалізація та індекси;
- міграції, Docker Compose, Dockerfile;
- інтеграційні та модульні тести: валідація рухів, HTTP-помилки, пошук і пагінація;
- документація: README, `docs/schema.md`, `docs/queries.md`, `docs/normalization.md`.

### Відповідальність за обов'язкові сценарії

| Сценарій | Бенедюк Ярослав Миколайович | Прасол Максим Олександрович |
|---|---|---|
| Комплексне створення | накладна з позиціями: `createOrderWithItems`, `POST /orders/with-items` | переміщення/списання із записом у журнал і зміною залишків: `createMovement`, `POST /movements` |
| Оновлення з блокуванням | оприбуткування накладної: `receiveOrder`, `POST /orders/:id/receive` | оновлення комірки з перевіркою місткості: `updateLocation`, `POST /locations/:id` |
| Видалення | hard delete накладної: `POST /orders/:id/delete`; soft delete постачальника: `POST /suppliers/:id/soft-delete` | soft delete товару: `POST /products/:id/soft-delete`; hard delete комірки: `POST /locations/:id/delete` |
| Прості SELECT (2) | списки накладних і постачальників: `GET /orders`, `GET /suppliers` | списки залишків і журналу рухів: `GET /stock`, `GET /movements` |
| Аналітичний запит | рейтинг постачальників: `getSupplierRanking`, `/reports` | рейтинг товарів за залишком (DENSE_RANK): `getProductStockRanking`, `/reports` |

Деталі внесків — у `CONTRIBUTIONS.md`.

## Технологічний стек

- Мова: Node.js 20 (JavaScript)
- Веб-фреймворк: Express 4
- БД: PostgreSQL 16
- SQL Builder: Knex.js 3 (параметризовані запити, транзакції через `db.transaction()`)
- Шаблонізатор: EJS 3
- Тести: Jest 29
- Контейнеризація: Docker / Docker Compose

Використано Knex.js як SQL builder: CRUD і транзакції реалізовані через builder API,
складні аналітичні запити (OLAP) — через `knex.raw()` з параметризованим SQL.
Це забезпечує захист від SQL-ін'єкцій і контроль над запитами.

## Налаштування

1. Клонувати репозиторій:

```bash
git clone https://github.com/Stefect/db_kursova_robota_wms.git
cd db_kursova_robota_wms
```

2. Запустити сервіси: через Docker Compose (рекомендовано, див. нижче) або локально (див. «Запуск (локально)»).

## Запуск (Docker Compose — рекомендовано)

```bash
docker-compose up -d
```

Сервіси:
- Додаток: http://localhost:3000
- pgAdmin: http://localhost:8080 (root@kpi.edu / password123)
- PostgreSQL: localhost:5432 (postgres / password123, БД `logistics`)

Схема та тестові дані завантажуються автоматично з `db/schema.sql` лише на порожньому томі.
Щоб перестворити БД, виконайте `docker-compose down -v` (видаляє всі дані).

## Запуск (локально)

1. Встановити залежності: `npm install`
2. Створити базу `logistics` і виконати `db/schema.sql`.
3. Скопіювати `.env.example` → `.env`, вказати `DATABASE_URL`.
4. Запустити: `npm start` (або `npm run dev`).

## Запуск тестів

Запустити всі тести (послідовно, з покриттям):

```bash
npm test
```

Запустити окремий каталог:

```bash
npx jest test/unit
```

Запустити конкретний тестовий файл:

```bash
npx jest test/integration/services.test.js
```

Тести використовують `TEST_DATABASE_URL`, а якщо її не задано, то `DATABASE_URL`.
Інтеграційним тестам потрібна жива БД із завантаженою схемою `db/schema.sql`.
Тести в `db.test.js` відкочують зміни через `ROLLBACK`, тести в `services.test.js` і `http.test.js`
самі видаляють створені дані. Файли інтеграційних тестів ділять одну БД, тому запускаються з `--runInBand`.

## Міграції

Для порожньої бази (замість `db/schema.sql`) адреса береться з `DATABASE_URL`. Міграції створюють схему без даних,
а `npm run seed` додає окремий набір демо-даних:

```bash
npx knex migrate:latest
npm run seed
```

## Структура проєкту

- `docker-compose.yml`, `Dockerfile` — контейнеризація (PostgreSQL 16, застосунок, pgAdmin)
- `.env.example` — шаблон змінних середовища (`DATABASE_URL`, `TEST_DATABASE_URL`)
- `knexfile.js` — конфігурація Knex (підключення, каталоги міграцій і seed)
- `db/schema.sql` — агрегована схема БД + тестові дані
- `migrations/` — інкрементальні міграції Knex
- `seeds/` — окремий набір демо-даних (`npm run seed`)
- `docs/schema.md` — документація схеми БД
- `docs/queries.md` — запити списків і складна аналітика
- `docs/normalization.md` — нормалізація
- `src/server.js` — Express-сервер (списки, CRUD, накладні, переміщення/списання, звіти `/reports`)
- `src/services/` — бізнес-логіка накладних і рухів, операції з комірками та деактивація товарів
- `src/queries/` — запити списків залишків і рухів, рейтинги постачальників і товарів за залишком
- `src/validators/` — валідація вхідних даних
- `src/db.js` — підключення до PostgreSQL
- `src/constants.js` — спільні константи (граничне значення INTEGER)
- `src/errors.js` — допоміжна функція помилок з HTTP-статусом
- `views/` — EJS-шаблони
- `public/` — статичні файли (стилі)
- `test/integration/` — інтеграційні тести (БД, сервіси, HTTP)
- `test/unit/` — модульні тести

## Функціонал

- Довідники: товари, постачальники, комірки складу (CRUD).
- Накладні постачання: створення, позиції, оприбуткування, скасування, видалення.
- Залишки по комірках (без нульових рядків), пошук і пагінація; звіти по товарах показують також нульові залишки.
- Журнал переміщень і списань із найновішими записами зверху, фільтром за типом, пошуком і пагінацією.
- Аналітичні звіти (OLAP): агрегація, GROUP BY, HAVING, JOIN, підзапити,
  багатотаблична агрегація, віконні функції, товари нижче мінімуму.
- Контроль місткості комірок і наявності залишку на рівні застосунку (транзакції).
- Оптимістичне блокування при оновленні постачальників (колонка `version`).
- Soft delete для постачальників і товарів (колонка `deleted_at`, кнопка "Деактивувати").

## Приклади використання

1. Відкрити http://localhost:3000 — дашборд з показниками.
2. `/products`, `/suppliers`, `/locations` — довідники (CRUD).
3. `/orders` → "Нова накладна" → додати позиції → "Оприбуткувати" (оновлює залишки). Кнопка "Накладна з позиціями" створює чернетку одразу з позиціями у формі (`/orders/new-with-items`); порожні рядки ігноруються.
4. `/movements/new` — переміщення/списання з перевіркою залишку і місткості; журнал можна фільтрувати через `?type=transfer` або `?type=write_off`.
5. `/reports` — аналітичні звіти (OLAP).

### Створення накладної з позиціями (JSON API)

```bash
curl -X POST http://localhost:3000/orders/with-items \
  -H "Content-Type: application/json" \
  -d '{"order_number":"ORD-API-1","supplier_id":1,"items":[{"product_id":1,"location_id":1,"quantity":2,"unit_price":100,"batch_number":"B-1"}]}'
```

Відповідь `201` містить створену накладну разом з масивом `items`.
Помилки: `400` (некоректні дані, неіснуючий або деактивований запис), `409` (дубль номера чи позиції).

### Переміщення та списання (JSON API)

```bash
curl -X POST http://localhost:3000/movements \
  -H "Content-Type: application/json" \
  -d '{"movement_type":"transfer","product_id":1,"from_location_id":1,"to_location_id":3,"quantity":5,"reason":"Поповнення","created_by":"Петренко А."}'
```

Відповідь `201`:

```json
{
  "movement_id": 6,
  "movement_type": "transfer",
  "quantity": 5,
  "reason": "Поповнення",
  "movement_date": "2026-12-03T10:00:00.000Z",
  "created_by": "Петренко А.",
  "product": { "id": 1, "sku_code": "SKU-UTP-5E", "name": "Кабель вита пара UTP Cat5e" },
  "from_location": { "id": 1, "location_code": "LOC-A-1", "stock_after": 5 },
  "to_location": { "id": 3, "location_code": "LOC-B-1", "stock_after": 25 }
}
```

Для списання (`write_off`) поле `to_location_id` не передається, а `to_location` у відповіді має значення `null`.
Залишки `stock_after` показують стан комірки після операції. Деактивований товар можна переміщувати і списувати.
Помилки: `400` з полем `error` (неіснуючий товар або комірка, недостатній залишок, перевищення місткості).
