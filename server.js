require('dotenv').config();

const crypto = require('crypto');
const express = require('express');
const fsSync = require('fs');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { initDb, pool } = require('./db');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const sessions = new Map();
const bundledPython = path.join(
  process.env.USERPROFILE || '',
  '.cache',
  'codex-runtimes',
  'codex-primary-runtime',
  'dependencies',
  'python',
  'python.exe'
);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function createPasswordHash(password, salt = crypto.randomBytes(16).toString('hex')) {
  const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, passwordHash };
}

function verifyPassword(password, salt, expectedHash) {
  const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(passwordHash, 'hex'), Buffer.from(expectedHash, 'hex'));
}

function issueToken(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { userId, createdAt: Date.now() });
  return token;
}

function sendError(res, status, message) {
  res.status(status).json({ error: message });
}

function parseDate(value) {
  if (!value) {
    return null;
  }

  const isValid = /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (!isValid) {
    return null;
  }

  return value;
}

function parsePositiveAmount(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) {
    return null;
  }

  return amount.toFixed(2);
}

function buildTransactionFilters(userId, query, tableAlias = 't') {
  const { startDate, endDate, type, categoryId } = query;
  const values = [userId];
  const prefix = tableAlias ? `${tableAlias}.` : '';
  const where = [`${prefix}user_id = $1`];

  const normalizedStartDate = parseDate(startDate);
  const normalizedEndDate = parseDate(endDate);

  if (startDate && !normalizedStartDate) {
    return { error: 'Некорректная дата начала периода.' };
  }

  if (endDate && !normalizedEndDate) {
    return { error: 'Некорректная дата конца периода.' };
  }

  if (normalizedStartDate) {
    values.push(normalizedStartDate);
    where.push(`${prefix}operation_date >= $${values.length}`);
  }

  if (normalizedEndDate) {
    values.push(normalizedEndDate);
    where.push(`${prefix}operation_date <= $${values.length}`);
  }

  if (type) {
    if (!['income', 'expense'].includes(type)) {
      return { error: 'Некорректный тип операции.' };
    }

    values.push(type);
    where.push(`${prefix}type = $${values.length}`);
  }

  if (categoryId) {
    const numericCategoryId = Number(categoryId);
    if (!Number.isInteger(numericCategoryId) || numericCategoryId <= 0) {
      return { error: 'Некорректная категория.' };
    }

    values.push(numericCategoryId);
    where.push(`${prefix}category_id = $${values.length}`);
  }

  return {
    values,
    where,
    normalizedStartDate,
    normalizedEndDate,
  };
}

function computeMode(values) {
  if (!values.length) {
    return '0.00';
  }

  const counts = new Map();
  values.forEach((value) => {
    const normalized = Number(value).toFixed(2);
    counts.set(normalized, (counts.get(normalized) || 0) + 1);
  });

  let selected = '0.00';
  let bestCount = 0;

  counts.forEach((count, value) => {
    if (count > bestCount || (count === bestCount && Number(value) < Number(selected))) {
      selected = value;
      bestCount = count;
    }
  });

  return selected;
}

function buildHistogram(dailyExpenses, bucketCount = 6) {
  if (!dailyExpenses.length) {
    return [];
  }

  const amounts = dailyExpenses.map((item) => Number(item.amount));
  const min = Math.min(...amounts);
  const max = Math.max(...amounts);

  if (min === max) {
    return [{
      label: `${min.toFixed(2)}-${max.toFixed(2)}`,
      count: dailyExpenses.length,
    }];
  }

  const size = (max - min) / bucketCount;
  const buckets = Array.from({ length: bucketCount }, (_, index) => {
    const from = min + size * index;
    const to = index === bucketCount - 1 ? max : min + size * (index + 1);
    return {
      from,
      to,
      label: `${from.toFixed(0)}-${to.toFixed(0)}`,
      count: 0,
    };
  });

  dailyExpenses.forEach(({ amount }) => {
    const numericAmount = Number(amount);
    const rawIndex = Math.floor((numericAmount - min) / size);
    const index = Math.min(rawIndex, bucketCount - 1);
    buckets[index].count += 1;
  });

  return buckets.map(({ label, count }) => ({ label, count }));
}

function summarizeTransactions(transactions, filters) {
  const income = transactions.filter((transaction) => transaction.type === 'income');
  const expense = transactions.filter((transaction) => transaction.type === 'expense');

  const totalIncome = income.reduce((sum, transaction) => sum + Number(transaction.amount), 0);
  const totalExpense = expense.reduce((sum, transaction) => sum + Number(transaction.amount), 0);
  const avgIncome = income.length ? totalIncome / income.length : 0;
  const avgExpense = expense.length ? totalExpense / expense.length : 0;

  const categoryMap = new Map();
  const dailyMap = new Map();

  transactions.forEach((transaction) => {
    const amount = Number(transaction.amount);
    const categoryKey = `${transaction.type}:${transaction.categoryId || 'none'}`;
    const category = categoryMap.get(categoryKey) || {
      type: transaction.type,
      categoryId: transaction.categoryId,
      category: transaction.category || 'Без категории',
      amount: 0,
      operationsCount: 0,
    };

    category.amount += amount;
    category.operationsCount += 1;
    categoryMap.set(categoryKey, category);

    const dateKey = transaction.date;
    const day = dailyMap.get(dateKey) || { date: dateKey, income: 0, expense: 0 };
    day[transaction.type] += amount;
    dailyMap.set(dateKey, day);
  });

  const categoryBreakdown = Array.from(categoryMap.values())
    .map((item) => ({
      ...item,
      amount: item.amount.toFixed(2),
    }))
    .sort((left, right) => Number(right.amount) - Number(left.amount));

  const dailySeries = Array.from(dailyMap.values())
    .sort((left, right) => left.date.localeCompare(right.date))
    .map((item) => ({
      ...item,
      income: item.income.toFixed(2),
      expense: item.expense.toFixed(2),
    }));

  const dailyExpenseSeries = dailySeries
    .map((item) => ({
      date: item.date,
      amount: Number(item.expense),
    }))
    .filter((item) => item.amount > 0);

  const histogram = buildHistogram(dailyExpenseSeries);

  return {
    period: {
      startDate: filters.normalizedStartDate || null,
      endDate: filters.normalizedEndDate || null,
    },
    totals: {
      totalIncome: totalIncome.toFixed(2),
      totalExpense: totalExpense.toFixed(2),
      balance: (totalIncome - totalExpense).toFixed(2),
      avgIncome: avgIncome.toFixed(2),
      avgExpense: avgExpense.toFixed(2),
      modeIncome: computeMode(income.map((transaction) => transaction.amount)),
      modeExpense: computeMode(expense.map((transaction) => transaction.amount)),
      operationsCount: transactions.length,
    },
    categoryBreakdown,
    dailySeries,
    histogram,
  };
}

async function fetchTransactionsForReport(filters) {
  const result = await pool.query(
    `SELECT
       t.id,
       t.type,
       t.amount,
       t.operation_date::text AS date,
       t.category_id AS "categoryId",
       c.name AS category
     FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE ${filters.where.join(' AND ')}
     ORDER BY t.operation_date ASC, t.id ASC`,
    filters.values
  );

  function median(arr) {
    if (!arr.length) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}


  return result.rows;
}

function getPythonExecutable() {
  const candidates = [];

  if (process.env.REPORT_PYTHON) {
    candidates.push(process.env.REPORT_PYTHON);
  }

  // Windows: "py" launcher usually exists if Python is installed.
  candidates.push('py');
  candidates.push('python');

  if (bundledPython && fsSync.existsSync(bundledPython)) {
    candidates.push(bundledPython);
  }

  return candidates;
}

async function generatePdfReport(payload) {
  const tempFile = path.join(os.tmpdir(), `homebudget-report-${Date.now()}.pdf`);
  const scriptPath = path.join(__dirname, 'generate_pdf_report.py');
  const pythonCandidates = getPythonExecutable();

  const lastErrors = [];
  let succeeded = false;

  for (const pythonExecutable of pythonCandidates) {
    try {
      await new Promise((resolve, reject) => {
        const child = spawn(pythonExecutable, [scriptPath], {
          stdio: ['pipe', 'pipe', 'pipe'],
          env: {
            ...process.env,
            PYTHONUTF8: '1',
          },
        });

        let stderr = '';
        child.stderr.on('data', (chunk) => {
          stderr += chunk.toString();
        });

        child.on('error', reject);
        child.on('close', (code) => {
          if (code === 0) {
            resolve();
          } else {
            reject(new Error(stderr || `Не удалось сформировать PDF, код ${code}`));
          }
        });

        child.stdin.write(JSON.stringify({
          ...payload,
          outputPath: tempFile,
        }));
        child.stdin.end();
      });

      succeeded = true;
      break;
    } catch (error) {
      lastErrors.push(`${pythonExecutable}: ${error?.message || String(error)}`);
    }
  }

  if (!succeeded) {
    throw new Error(
      'Не удалось запустить генерацию PDF. Установите Python и reportlab, либо задайте REPORT_PYTHON.\n' +
      `Пробовали: ${pythonCandidates.join(', ')}\n` +
      `Ошибки:\n- ${lastErrors.join('\n- ')}`
    );
  }

  return tempFile;
}

async function getOrCreateCategory(userId, categoryName) {
  const trimmedName = String(categoryName || '').trim();
  if (!trimmedName) {
    throw new Error('Укажите категорию.');
  }

  const existing = await pool.query(
    `SELECT id, name
     FROM categories
     WHERE user_id = $1 AND LOWER(name) = LOWER($2)
     LIMIT 1`,
    [userId, trimmedName]
  );

  if (existing.rows[0]) {
    return existing.rows[0];
  }

  const created = await pool.query(
    `INSERT INTO categories (name, user_id)
     VALUES ($1, $2)
     RETURNING id, name`,
    [trimmedName, userId]
  );

  return created.rows[0];
}

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token || !sessions.has(token)) {
    return sendError(res, 401, 'Нужна авторизация.');
  }

  const session = sessions.get(token);
  const result = await pool.query(
    'SELECT id, username FROM users WHERE id = $1 LIMIT 1',
    [session.userId]
  );

  if (!result.rows[0]) {
    sessions.delete(token);
    return sendError(res, 401, 'Сессия больше не действует.');
  }

  req.user = result.rows[0];
  req.token = token;
  next();
}

app.post('/api/auth/register', async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  if (username.length < 3) {
    return sendError(res, 400, 'Логин должен содержать минимум 3 символа.');
  }

  if (password.length < 6) {
    return sendError(res, 400, 'Пароль должен содержать минимум 6 символов.');
  }

  try {
    const existing = await pool.query(
      'SELECT id FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1',
      [username]
    );

    if (existing.rows[0]) {
      return sendError(res, 409, 'Такой пользователь уже существует.');
    }

    const { salt, passwordHash } = createPasswordHash(password);
    const created = await pool.query(
      `INSERT INTO users (username, password_hash, password_salt)
       VALUES ($1, $2, $3)
       RETURNING id, username`,
      [username, passwordHash, salt]
    );

    const user = created.rows[0];
    const token = issueToken(user.id);
    res.status(201).json({ token, user });
  } catch (error) {
    console.error('Ошибка регистрации:', error);
    sendError(res, 500, 'Не удалось зарегистрировать пользователя.');
  }
});

app.post('/api/auth/login', async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  try {
    const result = await pool.query(
      `SELECT id, username, password_hash, password_salt
       FROM users
       WHERE LOWER(username) = LOWER($1)
       LIMIT 1`,
      [username]
    );

    const user = result.rows[0];
    if (!user || !verifyPassword(password, user.password_salt, user.password_hash)) {
      return sendError(res, 401, 'Неверный логин или пароль.');
    }

    const token = issueToken(user.id);
    res.json({ token, user: { id: user.id, username: user.username } });
  } catch (error) {
    console.error('Ошибка входа:', error);
    sendError(res, 500, 'Не удалось выполнить вход.');
  }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  res.json({ user: req.user });
});

app.post('/api/auth/logout', requireAuth, async (req, res) => {
  sessions.delete(req.token);
  res.json({ ok: true });
});

app.get('/api/categories', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name
       FROM categories
       WHERE user_id = $1
       ORDER BY LOWER(name)`,
      [req.user.id]
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Ошибка загрузки категорий:', error);
    sendError(res, 500, 'Не удалось получить категории.');
  }
});

app.post('/api/categories', requireAuth, async (req, res) => {
  try {
    const category = await getOrCreateCategory(req.user.id, req.body.name);
    res.status(201).json(category);
  } catch (error) {
    if (error.message === 'Укажите категорию.') {
      return sendError(res, 400, error.message);
    }

    console.error('Ошибка сохранения категории:', error);
    sendError(res, 500, 'Не удалось сохранить категорию.');
  }
});

app.get('/api/transactions', requireAuth, async (req, res) => {
  const filters = buildTransactionFilters(req.user.id, req.query, 't');
  if (filters.error) {
    return sendError(res, 400, filters.error);
  }

  try {
    const result = await pool.query(
      `SELECT
         t.id,
         t.type,
         t.amount,
         t.operation_date AS date,
         t.category_id AS "categoryId",
         c.name AS category
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE ${filters.where.join(' AND ')}
       ORDER BY t.operation_date DESC, t.id DESC`,
      filters.values
    );

    res.json(result.rows);
  } catch (error) {
    console.error('Ошибка загрузки операций:', error);
    sendError(res, 500, 'Не удалось получить операции.');
  }
});

app.post('/api/transactions', requireAuth, async (req, res) => {
  const type = String(req.body.type || '').trim();
  const amount = parsePositiveAmount(req.body.amount);
  const date = parseDate(req.body.date);

  if (!['income', 'expense'].includes(type)) {
    return sendError(res, 400, 'Тип операции должен быть income или expense.');
  }

  if (!amount) {
    return sendError(res, 400, 'Сумма должна быть положительным числом.');
  }

  if (!date) {
    return sendError(res, 400, 'Укажите корректную дату операции.');
  }

  try {
    const category = await getOrCreateCategory(req.user.id, req.body.categoryName);
    const result = await pool.query(
      `INSERT INTO transactions (user_id, type, amount, category_id, operation_date)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, type, amount, operation_date AS date, category_id AS "categoryId"`,
      [req.user.id, type, amount, category.id, date]
    );

    res.status(201).json({
      ...result.rows[0],
      category: category.name,
    });
  } catch (error) {
    if (error.message === 'Укажите категорию.') {
      return sendError(res, 400, error.message);
    }

    console.error('Ошибка сохранения операции:', error);
    sendError(res, 500, 'Не удалось сохранить операцию.');
  }
});

app.delete('/api/transactions/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return sendError(res, 400, 'Некорректный идентификатор операции.');
  }

  try {
    const result = await pool.query(
      'DELETE FROM transactions WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, req.user.id]
    );

    if (!result.rows[0]) {
      return sendError(res, 404, 'Операция не найдена.');
    }

    res.json({ ok: true });
  } catch (error) {
    console.error('Ошибка удаления операции:', error);
    sendError(res, 500, 'Не удалось удалить операцию.');
  }
});

app.get('/api/stats', requireAuth, async (req, res) => {
  const filters = buildTransactionFilters(req.user.id, req.query, '');
  if (filters.error) {
    return sendError(res, 400, filters.error);
  }

  try {
    const result = await pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0)::numeric(15, 2) AS total_income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0)::numeric(15, 2) AS total_expense,
         COALESCE(AVG(CASE WHEN type = 'income' THEN amount END), 0)::numeric(15, 2) AS avg_income,
         COALESCE(AVG(CASE WHEN type = 'expense' THEN amount END), 0)::numeric(15, 2) AS avg_expense,
         COALESCE(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY CASE WHEN type = 'income' THEN amount END), 0)::numeric(15, 2) AS median_income,
         COALESCE(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY CASE WHEN type = 'expense' THEN amount END), 0)::numeric(15, 2) AS median_expense,
         COUNT(*)::int AS operations_count
       FROM transactions
       WHERE ${filters.where.join(' AND ')}`,
      filters.values
    );

    const stats = result.rows[0];
    const balance = (Number(stats.total_income) - Number(stats.total_expense)).toFixed(2);
    const transactions = await pool.query(
      `SELECT amount, type
       FROM transactions
       WHERE ${filters.where.join(' AND ')}`,
      filters.values
    );

    const incomeValues = transactions.rows
      .filter((transaction) => transaction.type === 'income')
      .map((transaction) => transaction.amount);
    const expenseValues = transactions.rows
      .filter((transaction) => transaction.type === 'expense')
      .map((transaction) => transaction.amount);

    res.json({
      ...stats,
      balance,
      mode_income: computeMode(incomeValues),
      mode_expense: computeMode(expenseValues),
    });
  } catch (error) {
    console.error('Ошибка расчета статистики:', error);
    sendError(res, 500, 'Не удалось рассчитать статистику.');
  }
});

app.get('/api/report', requireAuth, async (req, res) => {
  const filters = buildTransactionFilters(req.user.id, req.query, 't');
  if (filters.error) {
    return sendError(res, 400, filters.error);
  }

  try {
    const transactions = await fetchTransactionsForReport(filters);
    res.json(summarizeTransactions(transactions, filters));
  } catch (error) {
    console.error('Ошибка построения отчета:', error);
    sendError(res, 500, 'Не удалось построить отчет.');
  }
});

app.get('/api/report/pdf', requireAuth, async (req, res) => {
  const filters = buildTransactionFilters(req.user.id, req.query, 't');
  if (filters.error) {
    return sendError(res, 400, filters.error);
  }

  try {
    const transactions = await fetchTransactionsForReport(filters);
    const report = summarizeTransactions(transactions, filters);
    const pdfPath = await generatePdfReport({
      username: req.user.username,
      report,
      transactions,
    });

    const date = new Date().toISOString().split('T')[0];
    const fileName = `homebudget-report-${date}.pdf`;

    // Кодируем имя файла, чтобы избежать проблем с символами
    const encodedName = encodeURIComponent(fileName);

    res.setHeader('Content-Disposition', `attachment; filename="${encodedName}"; filename*=UTF-8''${encodedName}`);
    res.download(pdfPath, fileName, async (err) => {
      if (err) {
        console.error('Ошибка при скачивании:', err);
      }
      await fs.unlink(pdfPath).catch(() => {});
    });
  } catch (error) {
    console.error('Ошибка формирования PDF отчета:', error);
    sendError(res, 500, 'Не удалось сформировать PDF отчет.');
  }
});

app.get(/.*/, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

async function start() {
  try {
    await initDb();
    app.listen(PORT, () => {
      console.log(`HomeBudget запущен на http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Сервер не запущен:', error);
    process.exit(1);
  }
}

start();
