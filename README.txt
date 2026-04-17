HomeBudget
Инструкция по запуску проекта на другом устройстве

1. Что нужно установить заранее

Для запуска проекта на другом компьютере должны быть установлены:

- Node.js 18+ (лучше актуальная LTS-версия)
- PostgreSQL 14+ или новее
- Python 3.10+ (нужен для генерации PDF-отчёта)
- npm (обычно идёт вместе с Node.js)


2. Какие зависимости нужны проекту

Node.js-зависимости устанавливаются из файла `package.json`.
Основные библиотеки:

- `express` — сервер
- `pg` — подключение к PostgreSQL

Python-зависимость для PDF:

- `reportlab`

Если проект переносится на другой компьютер, нужно установить:

- Node.js-пакеты:
  `npm install`
- Python-библиотеку:
  `pip install reportlab`

Если на компьютере несколько версий Python, можно использовать:

`py -m pip install reportlab`

или

`python -m pip install reportlab`


3. Какую базу данных создать

По умолчанию проект ожидает базу данных с именем:

`homebudget`

Рекомендуемый пользователь PostgreSQL:

- пользователь: `postgres`
- пароль: `123`

Это значения по умолчанию, которые сейчас указаны в проекте.
При желании можно использовать свои логин и пароль, но тогда нужно изменить настройки подключения.


4. Как создать базу данных

Вариант 1. Через pgAdmin:

- открыть pgAdmin
- подключиться к серверу PostgreSQL
- создать новую базу данных
- имя базы указать: `homebudget`

Вариант 2. Через SQL:

`CREATE DATABASE homebudget;`


5. Какие таблицы должны быть в базе данных

Проект создаёт таблицы автоматически при первом запуске сервера.
То есть вручную создавать таблицы не обязательно.

Автоматически создаются таблицы:

- `users`
- `categories`
- `transactions`

Также создаются индексы:

- `transactions_user_date_idx`
- `categories_user_idx`

Если преподавателю или проверяющему нужно знать структуру таблиц, то она такая:

Таблица `users`
- `id SERIAL PRIMARY KEY`
- `username VARCHAR(50) UNIQUE NOT NULL`
- `password_hash TEXT NOT NULL`
- `password_salt TEXT NOT NULL`
- `created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`

Таблица `categories`
- `id SERIAL PRIMARY KEY`
- `name VARCHAR(100) NOT NULL`
- `user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- `created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`
- уникальность пары `(user_id, name)`

Таблица `transactions`
- `id SERIAL PRIMARY KEY`
- `user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- `type VARCHAR(10) NOT NULL CHECK (type IN ('income', 'expense'))`
- `amount NUMERIC(15, 2) NOT NULL CHECK (amount > 0)`
- `category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT`
- `operation_date DATE NOT NULL DEFAULT CURRENT_DATE`
- `created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`


6. Где менять подключение к базе данных

Настройки подключения находятся в файле:

`db.js`

Сейчас там используется такой блок:

- `host: process.env.PGHOST || 'localhost'`
- `port: process.env.PGPORT || 5432`
- `database: process.env.PGDATABASE || 'homebudget'`
- `user: process.env.PGUSER || 'postgres'`
- `password: process.env.PGPASSWORD || '123'`

Если нужно изменить пользователя, пароль, имя базы или порт, это делается именно в файле `db.js`.

Можно:

- либо поменять значения прямо в `db.js`
- либо задать переменные окружения:
  `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`


7. Как настроить Python для PDF-отчётов

Файл генерации PDF:

`generate_pdf_report.py`

На текущем компьютере проект может использовать встроенный путь к Python, но на другом устройстве безопаснее явно указать Python через переменную окружения:

`REPORT_PYTHON`

Пример:

Windows PowerShell:
`$env:REPORT_PYTHON="C:\Python311\python.exe"`

После этого сервер будет использовать именно этот Python для формирования PDF.

Важно:

- в этом Python должен быть установлен пакет `reportlab`


8. Как установить проект после копирования на другой компьютер

Порядок действий:

1. Скопировать папку проекта.
2. Убедиться, что установлен PostgreSQL.
3. Создать базу данных `homebudget`.
4. Открыть терминал в папке проекта.
5. Установить Node.js-зависимости:
   `npm install`
6. Установить Python-библиотеку:
   `pip install reportlab`
7. При необходимости отредактировать файл `db.js`.
8. При необходимости указать переменную `REPORT_PYTHON`.
9. Запустить сервер:
   `npm start`


9. Как запускается проект

Команда запуска:

`npm start`

Она запускает:

`node server.js`

По умолчанию сервер стартует на порту:

`3000`

Если нужно поменять порт, можно задать переменную окружения:

`PORT`

Пример:

`$env:PORT=4000`


10. Как открыть проект в браузере

После запуска сервера нужно открыть браузер и перейти по адресу:

`http://localhost:3000`

Если был изменён порт, то использовать нужный порт.


11. Что делает проект при первом запуске

При старте сервера автоматически вызывается инициализация базы данных.
Она:

- создаёт таблицы, если их ещё нет
- добавляет недостающие поля
- создаёт индексы

То есть вручную выполнять SQL-скрипт для создания таблиц не требуется.


12. Какие основные файлы важны для запуска

- `server.js` — основной сервер
- `db.js` — подключение к PostgreSQL и создание таблиц
- `generate_pdf_report.py` — генерация PDF-отчёта
- `package.json` — Node.js-зависимости и команда запуска
- `public/index.html` — интерфейс
- `public/script.js` — логика интерфейса
- `public/style.css` — стили


13. Возможные ошибки и что проверить

Если сервер не запускается:

- проверить, установлен ли Node.js
- выполнить `npm install`
- проверить, существует ли база `homebudget`
- проверить логин и пароль в `db.js`

Если не работает PDF:

- проверить, установлен ли Python
- проверить, установлен ли `reportlab`
- при необходимости указать `REPORT_PYTHON`

Если не удаётся подключиться к базе:

- проверить, что PostgreSQL запущен
- проверить порт PostgreSQL, обычно `5432`
- проверить пользователя, пароль и имя базы в `db.js`


14. Короткая инструкция в одном блоке

- Установить Node.js, PostgreSQL и Python
- Создать базу `homebudget`
- При необходимости изменить настройки в `db.js`
- Выполнить `npm install`
- Выполнить `pip install reportlab`
- Запустить проект командой `npm start`
- Открыть `http://localhost:3000`
