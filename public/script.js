document.addEventListener('DOMContentLoaded', () => {
    const state = {
        token: localStorage.getItem('homebudget_token') || '',
        user: null,
        authMode: 'login',
        categories: [],
        filters: {},
        report: null,
        pieMode: 'expense',
        histogramMode: 'week',
        histogramPeriod: {
            week: '',
            month: '',
        },
    };

    const authSection = document.getElementById('auth-section');
    const dashboard = document.getElementById('dashboard');
    const authForm = document.getElementById('auth-form');
    const authSubmit = document.getElementById('auth-submit');
    const authHint = document.getElementById('auth-hint');
    const authTabs = document.querySelectorAll('.tab-button[data-mode]');
    const transactionForm = document.getElementById('transaction-form');
    const filtersForm = document.getElementById('filters-form');
    const logoutBtn = document.getElementById('logout-btn');
    const resetFiltersBtn = document.getElementById('reset-filters-btn');
    const statusBanner = document.getElementById('status-banner');
    const welcomeText = document.getElementById('welcome-text');
    const categoryList = document.getElementById('categories-list');
    const filterCategory = document.getElementById('filter-category');
    const tableBody = document.querySelector('#operations-table tbody');
    const operationsCount = document.getElementById('operations-count');
    const historyCaption = document.getElementById('history-caption');
    const reportSummary = document.getElementById('report-summary');
    const pieChart = document.getElementById('pie-chart');
    const pieLegend = document.getElementById('pie-legend');
    const barChart = document.getElementById('bar-chart');
    const histogramChart = document.getElementById('histogram-chart');
    const presetButtons = document.querySelectorAll('.report-preset');
    const downloadReportBtn = document.getElementById('download-report-btn');
    const pieModeButtons = document.querySelectorAll('.pie-mode-button');
    const histogramModeButtons = document.querySelectorAll('.histogram-mode-button');
    const histogramPeriodInput = document.getElementById('histogram-period-input');
    const histogramPeriodLabel = document.getElementById('histogram-period-label');

    const chartPalette = ['#1f7a5d', '#b76138', '#d2a14b', '#5e7f6f', '#6c8da6', '#8f5c63', '#b6b051'];

    const statTargets = {
        total_income: document.getElementById('total-income'),
        total_expense: document.getElementById('total-expense'),
        median_income: document.getElementById('median-income'),
        avg_income: document.getElementById('avg-income'),
        avg_expense: document.getElementById('avg-expense'),
        median_expense: document.getElementById('median-expense'),
        mode_income: document.getElementById('mode-income'),
        mode_expense: document.getElementById('mode-expense'),
    };

    function setAuthMode(mode) {
        state.authMode = mode;
        authSubmit.textContent = mode === 'login' ? 'Войти' : 'Создать аккаунт';
        authHint.textContent = mode === 'login'
            ? 'Используй существующий аккаунт, чтобы продолжить.'
            : 'После регистрации вход выполнится автоматически.';

        authTabs.forEach((button) => {
            button.classList.toggle('active', button.dataset.mode === mode);
        });
    }

    function showStatus(message, variant = 'info') {
        statusBanner.textContent = message;
        statusBanner.className = `status-banner ${variant}`;
    }

    function hideStatus() {
        statusBanner.className = 'status-banner hidden';
        statusBanner.textContent = '';
    }

    function setAuthState(isAuthenticated) {
        authSection.classList.toggle('hidden', isAuthenticated);
        dashboard.classList.toggle('hidden', !isAuthenticated);
    }

    function saveToken(token) {
        state.token = token;
        localStorage.setItem('homebudget_token', token);
    }

    function clearToken() {
        state.token = '';
        localStorage.removeItem('homebudget_token');
    }

    function formatMoney(value) {
        const amount = Number(value || 0);
        return amount.toLocaleString('ru-RU', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
    }

    function formatDateLabel(value) {
        if (!value) {
            return 'не задан';
        }

        return new Date(value).toLocaleDateString('ru-RU');
    }

    function toIsoDate(date) {
        return new Date(date.getTime() - (date.getTimezoneOffset() * 60000))
            .toISOString()
            .slice(0, 10);
    }

    function startOfWeek(date) {
        const copy = new Date(date);
        const day = (copy.getDay() + 6) % 7;
        copy.setDate(copy.getDate() - day);
        copy.setHours(0, 0, 0, 0);
        return copy;
    }

    function getWeekInputValue(dateLike) {
        const date = startOfWeek(new Date(dateLike));
        const yearStart = new Date(date.getFullYear(), 0, 1);
        const firstThursday = new Date(yearStart);
        firstThursday.setDate(yearStart.getDate() + ((4 - ((yearStart.getDay() || 7))) + 7) % 7);
        const currentThursday = new Date(date);
        currentThursday.setDate(date.getDate() + 3);
        const weekNumber = 1 + Math.round((currentThursday - firstThursday) / 604800000);
        const week = String(weekNumber).padStart(2, '0');
        return `${currentThursday.getFullYear()}-W${week}`;
    }

    function parseWeekInput(value) {
        const match = /^(\d{4})-W(\d{2})$/.exec(value || '');
        if (!match) {
            return null;
        }

        const year = Number(match[1]);
        const week = Number(match[2]);
        const jan4 = new Date(year, 0, 4);
        const monday = startOfWeek(jan4);
        monday.setDate(monday.getDate() + ((week - 1) * 7));
        return monday;
    }

    function getMonthInputValue(dateLike) {
        const date = new Date(dateLike);
        const month = String(date.getMonth() + 1).padStart(2, '0');
        return `${date.getFullYear()}-${month}`;
    }

    function parseMonthInput(value) {
        const match = /^(\d{4})-(\d{2})$/.exec(value || '');
        if (!match) {
            return null;
        }

        return new Date(Number(match[1]), Number(match[2]) - 1, 1);
    }

    function buildQuery(filters) {
        const params = new URLSearchParams();
        Object.entries(filters).forEach(([key, value]) => {
            if (value) {
                params.set(key, value);
            }
        });

        const query = params.toString();
        return query ? `?${query}` : '';
    }

    async function apiFetch(url, options = {}) {
        const headers = {
            'Content-Type': 'application/json',
            ...(options.headers || {}),
        };

        if (state.token) {
            headers.Authorization = `Bearer ${state.token}`;
        }

        const response = await fetch(url, { ...options, headers });
        const isJson = response.headers.get('content-type')?.includes('application/json');
        const payload = isJson ? await response.json() : null;

        if (!response.ok) {
            throw new Error(payload?.error || 'Ошибка запроса.');
        }

        return payload;
    }

    function fillCategories(categories) {
        state.categories = categories;
        categoryList.innerHTML = categories
            .map((category) => `<option value="${category.name}"></option>`)
            .join('');

        filterCategory.innerHTML = '<option value="">Все категории</option>' + categories
            .map((category) => `<option value="${category.id}">${category.name}</option>`)
            .join('');

        if (state.filters.categoryId) {
            filterCategory.value = String(state.filters.categoryId);
        }
    }

    function getCurrentFilters() {
        return {
            startDate: document.getElementById('filter-start').value,
            endDate: document.getElementById('filter-end').value,
            type: document.getElementById('filter-type').value,
            categoryId: document.getElementById('filter-category').value,
        };
    }

    function renderTable(transactions) {
        tableBody.innerHTML = '';

        if (!transactions.length) {
            const row = document.createElement('tr');
            row.innerHTML = '<td colspan="5" class="empty-row">Операции по текущему фильтру не найдены.</td>';
            tableBody.appendChild(row);
        }

        transactions.forEach((transaction) => {
            const row = document.createElement('tr');
            const transactionDate = new Date(transaction.date);
            const typeLabel = transaction.type === 'income' ? 'Доход' : 'Расход';

            row.innerHTML = `
                <td>${transactionDate.toLocaleDateString('ru-RU')}</td>
                <td><span class="type-pill ${transaction.type}">${typeLabel}</span></td>
                <td>${transaction.category || 'Без категории'}</td>
                <td>${formatMoney(transaction.amount)}</td>
                <td><button type="button" class="danger-button" data-id="${transaction.id}">Удалить</button></td>
            `;
            tableBody.appendChild(row);
        });

        operationsCount.textContent = `${transactions.length} операций`;
        historyCaption.textContent = transactions.length
            ? 'История обновлена в соответствии с выбранными фильтрами.'
            : 'Попробуй изменить фильтр или добавить новую запись.';
    }

    function renderStats(stats) {
        Object.entries(statTargets).forEach(([key, node]) => {
            node.textContent = formatMoney(stats[key]);
        });
    }

    function polarToCartesian(centerX, centerY, radius, angleInDegrees) {
        const angleInRadians = ((angleInDegrees - 90) * Math.PI) / 180;
        return {
            x: centerX + (radius * Math.cos(angleInRadians)),
            y: centerY + (radius * Math.sin(angleInRadians)),
        };
    }

    function createArcPath(centerX, centerY, radius, startAngle, endAngle) {
        const start = polarToCartesian(centerX, centerY, radius, endAngle);
        const end = polarToCartesian(centerX, centerY, radius, startAngle);
        const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
        return [
            'M', centerX, centerY,
            'L', start.x, start.y,
            'A', radius, radius, 0, largeArcFlag, 0, end.x, end.y,
            'Z',
        ].join(' ');
    }

    function setPieMode(mode) {
        state.pieMode = mode;
        pieModeButtons.forEach((button) => {
            button.classList.toggle('active', button.dataset.pieMode === mode);
        });

        if (state.report) {
            renderPieChart(state.report);
        }
    }

    function renderPieChart(report) {
        const items = report.categoryBreakdown.filter((item) => item.type === state.pieMode);
        const total = items.reduce((sum, item) => sum + Number(item.amount), 0);
        const title = state.pieMode === 'income' ? 'Доходы' : 'Расходы';
        const centerX = 150;
        const centerY = 150;
        const outerRadius = 110;
        const innerRadius = 72;

        if (!items.length || total === 0) {
            pieChart.innerHTML = `<circle cx="${centerX}" cy="${centerY}" r="${outerRadius}" fill="#e9e3d8"></circle><text x="${centerX}" y="${centerY + 6}" text-anchor="middle" class="chart-empty-text">Нет данных</text>`;
            pieLegend.innerHTML = `<p class="chart-empty-note">Добавь ${state.pieMode === 'income' ? 'доходы' : 'расходы'}, чтобы увидеть структуру категорий.</p>`;
            return;
        }

        let currentAngle = 0;
        pieChart.innerHTML = '';

        items.forEach((item, index) => {
            const value = Number(item.amount);
            const sliceAngle = (value / total) * 360;
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', createArcPath(centerX, centerY, outerRadius, currentAngle, currentAngle + sliceAngle));
            path.setAttribute('fill', chartPalette[index % chartPalette.length]);
            pieChart.appendChild(path);
            currentAngle += sliceAngle;
        });

        const centerCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        centerCircle.setAttribute('cx', String(centerX));
        centerCircle.setAttribute('cy', String(centerY));
        centerCircle.setAttribute('r', String(innerRadius));
        centerCircle.setAttribute('fill', '#fff9f1');
        pieChart.appendChild(centerCircle);

        const centerText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        centerText.setAttribute('x', String(centerX));
        centerText.setAttribute('y', String(centerY - 12));
        centerText.setAttribute('text-anchor', 'middle');
        centerText.setAttribute('class', 'chart-center-label');
        centerText.textContent = title;
        pieChart.appendChild(centerText);

        const amountText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        amountText.setAttribute('x', String(centerX));
        amountText.setAttribute('y', String(centerY + 14));
        amountText.setAttribute('text-anchor', 'middle');
        amountText.setAttribute('class', 'chart-center-value');
        amountText.textContent = formatMoney(total);
        pieChart.appendChild(amountText);

        pieLegend.innerHTML = items
            .map((item, index) => {
                const share = ((Number(item.amount) / total) * 100).toFixed(1);
                return `
                    <div class="legend-item">
                        <span class="legend-swatch" style="background:${chartPalette[index % chartPalette.length]}"></span>
                        <span>${item.category}</span>
                        <strong>${share}%</strong>
                    </div>
                `;
            })
            .join('');
    }

    function renderBarChart(transactions) {
        const BUCKETS = [
            { label: '0–500',         sublabel: 'Мелкие',       from: 0,     to: 500 },
            { label: '501–2 000',     sublabel: 'Повседневные',  from: 501,   to: 2000 },
            { label: '2 001–5 000',   sublabel: 'Средние',       from: 2001,  to: 5000 },
            { label: '5 001–10 000',  sublabel: 'Крупные',       from: 5001,  to: 10000 },
            { label: '10 000+',       sublabel: 'Значительные',  from: 10001, to: Infinity },
        ];

        const expenses = transactions.filter((t) => t.type === 'expense');

        if (!expenses.length) {
            barChart.innerHTML = '<p class="chart-empty-note">Нет данных для гистограммы расходов.</p>';
            return;
        }

        const counts = BUCKETS.map((bucket) => ({
            ...bucket,
            count: expenses.filter((t) => {
                const amount = Number(t.amount);
                return amount >= bucket.from && amount <= bucket.to;
            }).length,
        }));

        const maxCount = Math.max(...counts.map((b) => b.count), 1);

        const chartHeight = 180;
        const baseY = 220;
        const leftPadding = 50;
        const topPadding = 20;
        const innerWidth = 390;
        const fullWidth = leftPadding + innerWidth + 20;
        const step = innerWidth / BUCKETS.length;
        const barWidth = step * 0.6;
        const gridSteps = 4;

        const gridLines = Array.from({ length: gridSteps + 1 }, (_, i) => {
            const val = Math.round((maxCount / gridSteps) * (gridSteps - i));
            const y = topPadding + (chartHeight / gridSteps) * i;
            return `
                <line x1="${leftPadding}" y1="${y}" x2="${leftPadding + innerWidth}" y2="${y}" class="histogram-grid-line"></line>
                <text x="${leftPadding - 8}" y="${y + 4}" text-anchor="end" class="histogram-axis-label">${val}</text>
            `;
        }).join('');

        const bars = counts.map((bucket, i) => {
            const height = (bucket.count / maxCount) * chartHeight;
            const x = leftPadding + step * i + (step - barWidth) / 2;
            const y = baseY - height;
            const cx = x + barWidth / 2;
            return `
                <g class="histogram-bar-group">
                    <rect x="${x}" y="${height > 0 ? y : baseY}" width="${barWidth}" height="${height > 0 ? height : 0}"
                        rx="6" ry="6" class="histogram-bar" style="fill:${chartPalette[i % chartPalette.length]}"></rect>
                    ${bucket.count > 0 ? `<text x="${cx}" y="${y - 6}" text-anchor="middle" class="histogram-count-label">${bucket.count}</text>` : ''}
                    <text x="${cx}" y="${baseY + 16}" text-anchor="middle" class="histogram-bar-label">${bucket.label}</text>
                    <text x="${cx}" y="${baseY + 30}" text-anchor="middle" class="histogram-axis-label">${bucket.sublabel}</text>
                </g>
            `;
        }).join('');

        barChart.innerHTML = `
            <svg viewBox="0 0 ${fullWidth} 270" class="histogram-svg" aria-label="Гистограмма расходов по диапазонам сумм">
                ${gridLines}
                <line x1="${leftPadding}" y1="${baseY}" x2="${leftPadding + innerWidth}" y2="${baseY}" class="histogram-axis-line"></line>
                <line x1="${leftPadding}" y1="${baseY}" x2="${leftPadding}" y2="${topPadding}" class="histogram-axis-line"></line>
                ${bars}
                <text x="${leftPadding + innerWidth / 2}" y="268" text-anchor="middle" class="histogram-title">Диапазон суммы (₽)</text>
                <text x="14" y="${topPadding + chartHeight / 2}" text-anchor="middle"
                    class="histogram-title histogram-title-vertical"
                    transform="rotate(-90, 14, ${topPadding + chartHeight / 2})">Кол-во операций</text>
            </svg>
        `;
    }

    function setHistogramMode(mode) {
        state.histogramMode = mode;
        histogramModeButtons.forEach((button) => {
            button.classList.toggle('active', button.dataset.histogramMode === mode);
        });

        histogramPeriodInput.type = mode === 'week' ? 'week' : 'month';
        histogramPeriodLabel.textContent = mode === 'week' ? 'Неделя' : 'Месяц';

        if (state.report) {
            ensureHistogramDefaults(state.report);
            histogramPeriodInput.value = state.histogramPeriod[mode];
            renderHistogram(state.report);
        }
    }

    function ensureHistogramDefaults(report) {
        const dailySeries = report.dailySeries || [];
        if (!dailySeries.length) {
            state.histogramPeriod.week = '';
            state.histogramPeriod.month = '';
            histogramPeriodInput.value = '';
            return;
        }

        const latestDate = new Date(dailySeries[dailySeries.length - 1].date);
        if (!state.histogramPeriod.week) {
            state.histogramPeriod.week = getWeekInputValue(latestDate);
        }
        if (!state.histogramPeriod.month) {
            state.histogramPeriod.month = getMonthInputValue(latestDate);
        }
    }

    function buildHistogramSeries(report) {
        const dailySeries = report.dailySeries || [];
        if (!dailySeries.length) {
            return [];
        }

        const expenseByDate = new Map(
            dailySeries.map((item) => [item.date, Number(item.expense || 0)])
        );

        if (state.histogramMode === 'week') {
            const weekStart = parseWeekInput(state.histogramPeriod.week) || startOfWeek(new Date(dailySeries[dailySeries.length - 1].date));
            return Array.from({ length: 7 }, (_, index) => {
                const date = new Date(weekStart);
                date.setDate(weekStart.getDate() + index);
                const isoDate = toIsoDate(date);
                return {
                    label: date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }),
                    amount: expenseByDate.get(isoDate) || 0,
                    date: isoDate,
                };
            });
        }

        const monthStart = parseMonthInput(state.histogramPeriod.month) || new Date(dailySeries[dailySeries.length - 1].date);
        const daysInMonth = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate();
        return Array.from({ length: daysInMonth }, (_, index) => {
            const date = new Date(monthStart.getFullYear(), monthStart.getMonth(), index + 1);
            const isoDate = toIsoDate(date);
            return {
                label: String(index + 1),
                amount: expenseByDate.get(isoDate) || 0,
                date: isoDate,
            };
        });
    }

    function renderHistogram(report) {
        ensureHistogramDefaults(report);
        histogramPeriodInput.value = state.histogramPeriod[state.histogramMode];

        const points = buildHistogramSeries(report);
        if (!points.length) {
            histogramChart.innerHTML = '<p class="chart-empty-note">Нет данных для графика расходов.</p>';
            return;
        }

        const maxAmount = Math.max(...points.map((item) => item.amount), 0);
        if (maxAmount === 0) {
            histogramChart.innerHTML = '<p class="chart-empty-note">В выбранном периоде нет расходов.</p>';
            return;
        }

        const scaleMax = maxAmount * 1.12;
        const chartHeight = 220;
        const baseY = 250;
        const leftPadding = 86;
        const rightPadding = 24;
        const topPadding = 24;
        const innerWidth = Math.max(420, points.length * 26);
        const fullWidth = leftPadding + innerWidth + rightPadding;
        const step = innerWidth / points.length;
        const barWidth = Math.max(10, step - 6);
        const gridSteps = 4;

        const gridLines = Array.from({ length: gridSteps + 1 }, (_, index) => {
            const amount = (scaleMax / gridSteps) * (gridSteps - index);
            const y = topPadding + ((chartHeight / gridSteps) * index);
            return `
                <line x1="${leftPadding}" y1="${y}" x2="${leftPadding + innerWidth}" y2="${y}" class="histogram-grid-line"></line>
                <text x="${leftPadding - 12}" y="${y + 4}" text-anchor="end" class="histogram-axis-label">${formatMoney(amount)}</text>
            `;
        }).join('');

        const bars = points
            .map((item, index) => {
                const height = (item.amount / scaleMax) * chartHeight;
                const x = leftPadding + (step * index) + ((step - barWidth) / 2);
                const y = baseY - height;
                const labelX = x + (barWidth / 2);
                const showLabel = points.length <= 12 || index % Math.ceil(points.length / 8) === 0;
                return `
                    <g class="histogram-bar-group">
                        <rect x="${x}" y="${y}" width="${barWidth}" height="${height}" rx="8" ry="8" class="histogram-bar"></rect>
                        ${item.amount > 0 ? `<text x="${labelX}" y="${y - 8}" text-anchor="middle" class="histogram-count-label">${formatMoney(item.amount)}</text>` : ''}
                        ${showLabel ? `<text x="${labelX}" y="${baseY + 18}" text-anchor="middle" class="histogram-bar-label">${item.label}</text>` : ''}
                    </g>
                `;
            })
            .join('');

        histogramChart.innerHTML = `
            <svg viewBox="0 0 ${fullWidth} 300" class="histogram-svg" aria-label="Распределение ежедневных расходов">
                ${gridLines}
                <line x1="${leftPadding}" y1="${baseY}" x2="${leftPadding + innerWidth}" y2="${baseY}" class="histogram-axis-line"></line>
                <line x1="${leftPadding}" y1="${baseY}" x2="${leftPadding}" y2="${topPadding}" class="histogram-axis-line"></line>
                ${bars}
                <text x="${leftPadding + (innerWidth / 2)}" y="292" text-anchor="middle" class="histogram-title">Дата</text>
                <text x="20" y="${topPadding + (chartHeight / 2)}" text-anchor="middle" class="histogram-title histogram-title-vertical" transform="rotate(-90, 20, ${topPadding + (chartHeight / 2)})">Сумма расходов за день</text>
            </svg>
        `;
    }

    function renderReportSummary(report) {
        const periodText = report.period.startDate || report.period.endDate
            ? `${formatDateLabel(report.period.startDate)} - ${formatDateLabel(report.period.endDate)}`
            : 'все доступные даты';

        reportSummary.innerHTML = `
            <div class="report-pill">Период: ${periodText}</div>
            <div class="report-grid">
                <div class="report-item">
                    <span>Операций</span>
                    <strong>${report.totals.operationsCount}</strong>
                </div>
                <div class="report-item">
                    <span>Баланс</span>
                    <strong>${formatMoney(report.totals.balance)}</strong>
                </div>
                <div class="report-item">
                    <span>Средний доход</span>
                    <strong>${formatMoney(report.totals.avgIncome)}</strong>
                </div>
                <div class="report-item">
                    <span>Средний расход</span>
                    <strong>${formatMoney(report.totals.avgExpense)}</strong>
                </div>
                <div class="report-item">
                    <span>Мода дохода</span>
                    <strong>${formatMoney(report.totals.modeIncome)}</strong>
                </div>
                <div class="report-item">
                    <span>Мода расхода</span>
                    <strong>${formatMoney(report.totals.modeExpense)}</strong>
                </div>
            </div>
        `;
    }

    function renderAnalytics(report, transactions) {
        state.report = report;
        renderReportSummary(report);
        renderPieChart(report);
        renderBarChart(transactions);
        renderHistogram(report);
    }

    async function refreshDashboard() {
        const query = buildQuery(state.filters);
        const [categories, transactions, stats, report] = await Promise.all([
            apiFetch('/api/categories', { method: 'GET' }),
            apiFetch(`/api/transactions${query}`, { method: 'GET' }),
            apiFetch(`/api/stats${query}`, { method: 'GET' }),
            apiFetch(`/api/report${query}`, { method: 'GET' }),
        ]);

        fillCategories(categories);
        renderTable(transactions);
        renderStats(stats);
        renderAnalytics(report, transactions);
    }

    async function loadProfile() {
        const payload = await apiFetch('/api/auth/me', { method: 'GET' });
        state.user = payload.user;
        welcomeText.textContent = `Пользователь: ${payload.user.username}`;
    }

    async function handleAuthSubmit(event) {
        event.preventDefault();
        hideStatus();

        // Очищаем предыдущую ошибку
        const authError = document.getElementById('auth-error');
        if (authError) authError.textContent = '';

        const username = document.getElementById('auth-username').value.trim();
        const password = document.getElementById('auth-password').value;
        const endpoint = state.authMode === 'login' ? '/api/auth/login' : '/api/auth/register';

        try {
            const payload = await apiFetch(endpoint, {
                method: 'POST',
                body: JSON.stringify({ username, password }),
            });

            saveToken(payload.token);
            state.user = payload.user;
            setAuthState(true);
            welcomeText.textContent = `Пользователь: ${payload.user.username}`;
            document.getElementById('date').valueAsDate = new Date();
            await refreshDashboard();
            showStatus(
                state.authMode === 'login'
                    ? 'Вход выполнен успешно.'
                    : 'Аккаунт создан, вход выполнен автоматически.',
                'success'
            );
        } catch (error) {
            // Показываем ошибку И в баннере, И прямо под формой
            showStatus(error.message, 'error');
            if (authError) {
                authError.textContent = error.message;
            }
        }
    }

    async function handleTransactionSubmit(event) {
        event.preventDefault();
        hideStatus();

        const payload = {
            type: document.getElementById('type').value,
            amount: document.getElementById('amount').value,
            categoryName: document.getElementById('category').value.trim(),
            date: document.getElementById('date').value,
        };

        try {
            await apiFetch('/api/transactions', {
                method: 'POST',
                body: JSON.stringify(payload),
            });

            transactionForm.reset();
            document.getElementById('date').valueAsDate = new Date();
            await refreshDashboard();
            showStatus('Операция сохранена.', 'success');
        } catch (error) {
            showStatus(error.message, 'error');
        }
    }

    async function handleDelete(transactionId) {
        hideStatus();
        if (!window.confirm('Удалить эту операцию?')) {
            return;
        }

        try {
            await apiFetch(`/api/transactions/${transactionId}`, { method: 'DELETE' });
            await refreshDashboard();
            showStatus('Операция удалена.', 'success');
        } catch (error) {
            showStatus(error.message, 'error');
        }
    }

    function validateDateRange() {
        const start = document.getElementById('filter-start').value;
        const end = document.getElementById('filter-end').value;
        const errEl = document.getElementById('date-range-error');
        if (start && end && start > end) {
            if (errEl) errEl.textContent = 'Дата начала не может быть позже даты окончания';
            return false;
        }
        if (errEl) errEl.textContent = '';
        return true;
    }

    async function handleFiltersSubmit(event) {
        event.preventDefault();
        hideStatus();
        state.filters = getCurrentFilters();
        if (!validateDateRange()) return;
        try {
            await refreshDashboard();
        } catch (error) {
            showStatus(error.message, 'error');
        }
    }

    async function handleLogout() {
        try {
            await apiFetch('/api/auth/logout', { method: 'POST' });
        } catch (error) {
            // Игнорируем сбой запроса на logout и всё равно очищаем локальное состояние.
        }

        clearToken();
        state.user = null;
        state.report = null;
        setAuthState(false);
        authForm.reset();
        transactionForm.reset();
        filtersForm.reset();
        tableBody.innerHTML = '';
        reportSummary.innerHTML = '';
        pieChart.innerHTML = '';
        pieLegend.innerHTML = '';
        barChart.innerHTML = '';
        histogramChart.innerHTML = '';
        hideStatus();
    }

    function resetFilters() {
        filtersForm.reset();
        state.filters = {};
        refreshDashboard().catch((error) => {
            showStatus(error.message, 'error');
        });
    }

    function applyPreset(period) {
        const now = new Date();
        const startInput = document.getElementById('filter-start');
        const endInput = document.getElementById('filter-end');
        let start = null;

        if (period === 'month') {
            start = new Date(now.getFullYear(), now.getMonth(), 1);
        } else if (period === 'quarter') {
            start = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
        } else if (period === 'year') {
            start = new Date(now.getFullYear(), 0, 1);
        }

        if (period === 'all') {
            startInput.value = '';
            endInput.value = '';
        } else {
            startInput.value = toIsoDate(start);
            endInput.value = toIsoDate(now);
        }

        state.filters = getCurrentFilters();
        refreshDashboard().catch((error) => showStatus(error.message, 'error'));
    }

    async function downloadPdfReport() {
        hideStatus();

        try {
            const query = buildQuery(state.filters);
            const response = await fetch(`/api/report/pdf${query}`, {
                headers: {
                    Authorization: `Bearer ${state.token}`,
                },
            });

            if (!response.ok) {
                const payload = await response.json().catch(() => ({}));
                throw new Error(payload.error || 'Не удалось сформировать PDF-отчёт.');
            }

            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;

            // --- ВОТ ЗДЕСЬ ИЗМЕНЕНИЯ ---
            // Получаем текущую дату в формате ГГГГ-ММ-ДД
            const date = new Date().toISOString().split('T')[0];
            // Устанавливаем имя файла с датой
            anchor.download = `homebudget-report-${date}.pdf`;
            // ---------------------------

            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
            showStatus('PDF-отчёт сохранён.', 'success');
        } catch (error) {
            showStatus(error.message, 'error');
        }
    }

    function handleHistogramPeriodChange() {
        state.histogramPeriod[state.histogramMode] = histogramPeriodInput.value;
        if (state.report) {
            renderHistogram(state.report);
        }
    }

    authTabs.forEach((button) => {
        button.addEventListener('click', () => setAuthMode(button.dataset.mode));
    });

    pieModeButtons.forEach((button) => {
        button.addEventListener('click', () => setPieMode(button.dataset.pieMode));
    });

    histogramModeButtons.forEach((button) => {
        button.addEventListener('click', () => setHistogramMode(button.dataset.histogramMode));
    });

    histogramPeriodInput.addEventListener('change', handleHistogramPeriodChange);
    authForm.addEventListener('submit', handleAuthSubmit);
    transactionForm.addEventListener('submit', handleTransactionSubmit);
    filtersForm.addEventListener('submit', handleFiltersSubmit);
    logoutBtn.addEventListener('click', handleLogout);
    resetFiltersBtn.addEventListener('click', resetFilters);
    downloadReportBtn.addEventListener('click', downloadPdfReport);

    document.getElementById('filter-start').addEventListener('change', validateDateRange);
    document.getElementById('filter-end').addEventListener('change', validateDateRange);

    presetButtons.forEach((button) => {
        button.addEventListener('click', () => applyPreset(button.dataset.period));
    });

    tableBody.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-id]');
        if (!button) {
            return;
        }

        handleDelete(button.dataset.id);
    });

    setAuthMode('login');
    setPieMode('expense');
    setHistogramMode('week');
    document.getElementById('date').valueAsDate = new Date();

    if (state.token) {
        setAuthState(true);
        loadProfile()
            .then(refreshDashboard)
            .catch(() => {
                clearToken();
                setAuthState(false);
            });
    } else {
        setAuthState(false);
    }
});