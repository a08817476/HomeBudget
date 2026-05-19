# -*- coding: utf-8 -*-
import json
import os
import sys
from pathlib import Path

from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.charts.piecharts import Pie
from reportlab.graphics.shapes import Drawing, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from datetime import datetime

PALETTE = [
    colors.HexColor("#1f7a5d"),
    colors.HexColor("#b76138"),
    colors.HexColor("#d2a14b"),
    colors.HexColor("#5e7f6f"),
    colors.HexColor("#6c8da6"),
    colors.HexColor("#8f5c63"),
    colors.HexColor("#b6b051"),
]


def register_fonts():
    fonts_dir = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts"
    pdfmetrics.registerFont(TTFont("HBArial", str(fonts_dir / "arial.ttf")))
    pdfmetrics.registerFont(TTFont("HBArial-Bold", str(fonts_dir / "arialbd.ttf")))


def load_payload():
    raw = sys.stdin.buffer.read()
    return json.loads(raw.decode("utf-8"))


def money(value):
    return f"{float(value):,.2f}".replace(",", " ")


def short_label(text, limit=24):
    text = str(text or "")
    return text if len(text) <= limit else f"{text[:limit - 1]}..."


def build_styles():
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(
        name="HBTitle",
        parent=styles["Title"],
        fontName="HBArial-Bold",
        fontSize=20,
        leading=24,
        textColor=colors.HexColor("#203128"),
        spaceAfter=10,
    ))
    styles.add(ParagraphStyle(
        name="HBHeading",
        parent=styles["Heading2"],
        fontName="HBArial-Bold",
        fontSize=13,
        leading=16,
        textColor=colors.HexColor("#203128"),
        spaceBefore=6,
        spaceAfter=6,
    ))
    styles.add(ParagraphStyle(
        name="HBFigureTitle",
        parent=styles["Heading3"],
        fontName="HBArial-Bold",
        fontSize=11,
        leading=14,
        textColor=colors.HexColor("#203128"),
        spaceBefore=4,
        spaceAfter=4,
    ))
    styles.add(ParagraphStyle(
        name="HBBody",
        parent=styles["BodyText"],
        fontName="HBArial",
        fontSize=10,
        leading=14,
        textColor=colors.HexColor("#203128"),
    ))
    styles.add(ParagraphStyle(
        name="HBSmall",
        parent=styles["BodyText"],
        fontName="HBArial",
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#5a6a62"),
    ))
    return styles


def summary_table(report):
    totals = report["totals"]
    period_start = report["period"].get("startDate") or "начало не задано"
    period_end = report["period"].get("endDate") or "конец не задан"
    rows = [
        ["Показатель", "Значение"],
        ["Период", f"{period_start} - {period_end}"],
        ["Количество операций", str(totals["operationsCount"])],
        ["Доходы", money(totals["totalIncome"])],
        ["Расходы", money(totals["totalExpense"])],
        ["Баланс", money(totals["balance"])],
        ["Средний доход", money(totals["avgIncome"])],
        ["Средний расход", money(totals["avgExpense"])],
        ["Мода дохода", money(totals["modeIncome"])],
        ["Мода расхода", money(totals["modeExpense"])],
    ]
    table = Table(rows, colWidths=[75 * mm, 95 * mm], repeatRows=1)
    table.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, 0), "HBArial-Bold"),
        ("FONTNAME", (0, 1), (-1, -1), "HBArial"),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#d8e4dc")),
        ("TEXTCOLOR", (0, 0), (-1, -1), colors.HexColor("#203128")),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#c9d2cc")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f7f3ec")]),
        ("PADDING", (0, 0), (-1, -1), 6),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    return table


def transactions_table(transactions):
    rows = [["Дата", "Тип", "Категория", "Сумма"]]
    for item in transactions:
        rows.append([
            item.get("date", ""),
            "Доход" if item.get("type") == "income" else "Расход",
            item.get("category") or "Без категории",
            money(item.get("amount", 0)),
        ])

    table = Table(rows, colWidths=[28 * mm, 28 * mm, 84 * mm, 30 * mm], repeatRows=1)
    table.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, 0), "HBArial-Bold"),
        ("FONTNAME", (0, 1), (-1, -1), "HBArial"),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e7eee9")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#fbf8f2")]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#d7ded9")),
        ("TEXTCOLOR", (0, 0), (-1, -1), colors.HexColor("#203128")),
        ("PADDING", (0, 0), (-1, -1), 5),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    return table


def pie_chart(report, transaction_type):
    data = [item for item in report["categoryBreakdown"] if item["type"] == transaction_type]
    drawing = Drawing(180 * mm, 82 * mm)

    if not data:
        drawing.add(String(10, 36, "Нет данных для диаграммы", fontName="HBArial", fontSize=10))
        return drawing

    pie = Pie()
    pie.x = 8
    pie.y = 4
    pie.width = 68 * mm
    pie.height = 68 * mm
    pie.data = [float(item["amount"]) for item in data]
    pie.labels = ["" for _ in data]
    pie.slices.strokeWidth = 0.5
    pie.slices.strokeColor = colors.white

    for index, _ in enumerate(data):
        pie.slices[index].fillColor = PALETTE[index % len(PALETTE)]

    drawing.add(pie)

    legend_y = 62
    for index, item in enumerate(data[:6]):
        color = PALETTE[index % len(PALETTE)]
        drawing.add(Rect(92 * mm, legend_y - index * 10, 8, 8, fillColor=color, strokeColor=color))
        drawing.add(String(
            92 * mm + 12,
            legend_y - index * 10 + 1,
            f"{short_label(item['category'], 26)}: {money(item['amount'])}",
            fontName="HBArial",
            fontSize=8.5,
            fillColor=colors.HexColor("#203128"),
        ))

    return drawing


def category_bar_chart(transactions):
    BUCKETS = [
        {"label": "0–500",        "sublabel": "Мелкие",       "from": 0,     "to": 500},
        {"label": "501–2 000",    "sublabel": "Повседневные",  "from": 501,   "to": 2000},
        {"label": "2 001–5 000",  "sublabel": "Средние",       "from": 2001,  "to": 5000},
        {"label": "5 001–10 000", "sublabel": "Крупные",       "from": 5001,  "to": 10000},
        {"label": "10 000+",      "sublabel": "Значительные",  "from": 10001, "to": float("inf")},
    ]

    expenses = [t for t in transactions if t.get("type") == "expense"]
    drawing = Drawing(180 * mm, 82 * mm)

    if not expenses:
        drawing.add(String(10, 35, "Нет данных для гистограммы расходов", fontName="HBArial", fontSize=10))
        return drawing

    counts = []
    for bucket in BUCKETS:
        count = sum(
            1 for t in expenses
            if bucket["from"] <= float(t.get("amount", 0)) <= bucket["to"]
        )
        counts.append(count)

    chart = VerticalBarChart()
    chart.x = 18
    chart.y = 14
    chart.height = 50 * mm
    chart.width = 146 * mm
    chart.data = [counts]
    chart.categoryAxis.categoryNames = [b["label"] for b in BUCKETS]
    chart.categoryAxis.labels.fontName = "HBArial"
    chart.categoryAxis.labels.fontSize = 8
    chart.categoryAxis.labels.boxAnchor = "n"
    chart.valueAxis.labels.fontName = "HBArial"
    chart.valueAxis.labels.fontSize = 8
    chart.valueAxis.valueMin = 0
    chart.bars[0].fillColor = colors.HexColor("#1f7a5d")
    chart.bars[0].strokeColor = colors.HexColor("#14533f")
    chart.barSpacing = 6
    chart.groupSpacing = 10

    drawing.add(chart)
    return drawing


def histogram_chart(report):
    daily_series = report.get("dailySeries") or []
    points = [
        {"label": item["date"][5:], "amount": float(item.get("expense") or 0)}
        for item in daily_series
    ]

    drawing = Drawing(180 * mm, 90 * mm)

    if not points or all(p["amount"] == 0 for p in points):
        drawing.add(String(10, 35, "Нет данных о расходах по дням", fontName="HBArial", fontSize=10))
        return drawing

    amounts = [p["amount"] for p in points]
    labels = [p["label"] for p in points]

    n = len(points)
    step = max(1, (n + 7) // 8)
    sparse_labels = [lbl if i % step == 0 else "" for i, lbl in enumerate(labels)]

    chart = VerticalBarChart()
    chart.x = 18
    chart.y = 18
    chart.height = 48 * mm
    chart.width = 150 * mm
    chart.data = [amounts]
    chart.categoryAxis.categoryNames = sparse_labels
    chart.categoryAxis.labels.fontName = "HBArial"
    chart.categoryAxis.labels.fontSize = 7
    chart.categoryAxis.labels.boxAnchor = "n"
    chart.valueAxis.labels.fontName = "HBArial"
    chart.valueAxis.labels.fontSize = 7
    chart.valueAxis.valueMin = 0
    chart.bars[0].fillColor = colors.HexColor("#d2a14b")
    chart.bars[0].strokeColor = colors.HexColor("#b76138")
    chart.barSpacing = 1
    chart.groupSpacing = 2

    drawing.add(chart)
    return drawing


def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont("HBArial", 9)
    canvas.setFillColor(colors.HexColor("#5a6a62"))
    canvas.drawString(20 * mm, 10 * mm, "HomeBudget - отчёт по доходам и расходам")
    canvas.drawRightString(190 * mm, 10 * mm, f"Страница {doc.page}")
    canvas.restoreState()


def figure_group(title, body, styles, subtitle=None):
    content = [Paragraph(title, styles["HBFigureTitle"])]
    if subtitle:
        content.append(Paragraph(subtitle, styles["HBSmall"]))
    content.append(body)
    return KeepTogether(content)


from datetime import datetime


def main():
    payload = load_payload()
    # ОСТАВЛЯЕМ ОРИГИНАЛЬНЫЙ ПУТЬ (не меняем его!)
    output_path = payload["outputPath"]
    report = payload["report"]
    transactions = payload["transactions"]
    username = payload["username"]

    # 1. Готовим дату только для текста
    current_date = datetime.now().strftime("%d.%m.%Y")

    register_fonts()
    styles = build_styles()

    # 2. Используем дату в заголовке PDF (метаданные)
    doc = SimpleDocTemplate(
        output_path, # Используем системный путь
        pagesize=A4,
        rightMargin=16 * mm,
        leftMargin=16 * mm,
        topMargin=14 * mm,
        bottomMargin=16 * mm,
        title=f"Отчёт по доходам и расходам от {current_date}",
        author=username
    )

    story = [
        Paragraph("Отчёт по доходам и расходам домохозяйства", styles["HBTitle"]),
        Paragraph(f"Пользователь: {username}", styles["HBBody"]),
        Spacer(1, 4 * mm),
        summary_table(report),
        Spacer(1, 6 * mm),
        figure_group("Круговая диаграмма расходов", pie_chart(report, "expense"), styles),
        Spacer(1, 4 * mm),
        figure_group("Круговая диаграмма доходов", pie_chart(report, "income"), styles),
        PageBreak(),
        figure_group("Распределение расходов по суммам", category_bar_chart(transactions), styles,
                     "0–500 · 501–2 000 · 2 001–5 000 · 5 001–10 000 · 10 000+"),
        Spacer(1, 4 * mm),
        figure_group(
            "Распределение ежедневных расходов",
            histogram_chart(report),
            styles,
            "Сумма расходов по каждому дню отчётного периода.",
        ),
        PageBreak(),
        Paragraph("Список доходов и расходов", styles["HBHeading"]),
        Paragraph("Ниже приведены все операции, вошедшие в отчётный период.", styles["HBSmall"]),
        Spacer(1, 4 * mm),
        transactions_table(transactions),
    ]

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    print(output_path)


if __name__ == "__main__":
    main()