"""Makes the sample files in public/samples, which the page offers to visitors who have no file at hand.

The bakery and all its numbers are made up.

    uv run --with python-docx --with python-pptx --with openpyxl --with reportlab --with pillow scripts/samples.py
"""
from datetime import date
from pathlib import Path

from docx import Document
from openpyxl import Workbook
from openpyxl.styles import Font
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.util import Inches
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import ListFlowable, ListItem, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

OUT = Path(__file__).resolve().parent.parent / "public" / "samples"
OUT.mkdir(parents=True, exist_ok=True)

WEEKS = [
    ("Week 1", 412, 186, 1794.0),
    ("Week 2", 438, 203, 1922.5),
    ("Week 3", 397, 241, 1916.5),
    ("Week 4", 455, 268, 2168.5),
]


def pdf():
    styles = getSampleStyleSheet()
    body = ParagraphStyle("body", parent=styles["BodyText"], fontSize=10.5, leading=15, spaceAfter=8)
    h1 = ParagraphStyle("h1", parent=styles["Title"], alignment=0, fontSize=24, leading=28, spaceAfter=4)
    h2 = ParagraphStyle("h2", parent=styles["Heading2"], fontSize=15, leading=19, spaceBefore=12, spaceAfter=6)

    def edges(canvas, doc):
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(colors.grey)
        canvas.drawString(22 * mm, 285 * mm, "Rye & Sons, monthly report")
        canvas.drawRightString(188 * mm, 12 * mm, f"Page {doc.page}")

    data = [["Week", "Loaves", "Buns", "Sales"]] + [[w, str(a), str(b), f"${s:,.2f}"] for w, a, b, s in WEEKS]
    table = Table(data, colWidths=[36 * mm] * 4)
    table.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
        ("LINEBELOW", (0, 0), (-1, 0), 0.8, colors.black),
        ("LINEBELOW", (0, 1), (-1, -1), 0.25, colors.lightgrey),
    ]))
    story = [
        Paragraph("Rye &amp; Sons: March report", h1),
        Paragraph("Written for the owners. All figures are for the shop on Mill Lane.", body),
        Paragraph("What happened", h2),
        Paragraph(
            "March was the bakery's best month so far. Sales of buns grew every week, mostly because of the "
            "<b>cardamom bun</b> that joined the counter in the second week. Bread stayed level, with a dip in the third "
            "week when the big oven was closed for two days of repairs.", body),
        Paragraph(
            "Mornings are now full. On most days the queue reaches the door by half past eight, and the last sourdough is "
            "sold before eleven. Afternoons are still quiet, so there is room to grow without a second oven.", body),
        Paragraph("Sales by week", h2),
        table,
        Spacer(1, 10),
        Paragraph("What we suggest for April", h2),
        ListFlowable([ListItem(Paragraph(t, body)) for t in [
            "Bake a second batch of sourdough at ten, and see whether it sells by three.",
            "Offer the cardamom bun with coffee for a fixed price after two in the afternoon.",
            "Ask the supplier for a better price on rye flour, now that we order twice as much.",
        ]], bulletType="1", start=1, bulletFormat="%s.", bulletFontSize=10.5, leftIndent=18),
        PageBreak(),
        Paragraph("Costs", h2),
        Paragraph(
            "Flour cost a little more than in February. The repair of the oven came to $340 and will not come back next "
            "month. Everything else stayed the same.", body),
        Paragraph(
            "We will look at the numbers again in the first week of May. Until then, please write down what is left on the "
            "shelves at closing time each day, because that is the one number we still guess.", body),
    ]
    SimpleDocTemplate(str(OUT / "report.pdf"), pagesize=A4, leftMargin=22 * mm, rightMargin=22 * mm, topMargin=24 * mm, bottomMargin=22 * mm, title="Rye & Sons: March report", author="Rye & Sons").build(story, onFirstPage=edges, onLaterPages=edges)


def xlsx():
    book = Workbook()
    sheet = book.active
    sheet.title = "Sales"
    sheet.append(["Week", "Starts", "Loaves", "Buns", "Sales", "Growth"])
    before = None
    for i, (week, loaves, buns, sales) in enumerate(WEEKS):
        sheet.append([week, date(2026, 3, 2 + 7 * i), loaves, buns, sales, None if before is None else sales / before - 1])
        before = sales
    for row in sheet.iter_rows(min_row=2):
        row[1].number_format, row[4].number_format, row[5].number_format = "yyyy-mm-dd", '"$"#,##0.00', "0.0%"
    prices = book.create_sheet("Prices")
    for row in [("Item", "Price", "Vegan"), ("Sourdough loaf", 3.0, True), ("Rye loaf", 3.5, True), ("Cardamom bun", 3.0, False), ("Raisin bun", 2.5, False)]:
        prices.append(row)
    for row in prices.iter_rows(min_row=2):
        row[1].number_format = '"$"0.00'
    for page in book:
        for box in page[1]:
            box.font = Font(bold=True)
    book.save(OUT / "sales.xlsx")


def pptx():
    deck = Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[0])
    slide.shapes.title.text = "Plan for April"
    slide.placeholders[1].text = "Rye & Sons, Mill Lane"
    slide = deck.slides.add_slide(deck.slide_layouts[1])
    slide.shapes.title.text = "Three things to try"
    frame = slide.placeholders[1].text_frame
    frame.text = "A second batch of sourdough at ten"
    for level, words in [(1, "Sold out before eleven on most days"), (0, "Bun and coffee for one price after two"), (0, "A better price on rye flour")]:
        p = frame.add_paragraph()
        p.text, p.level = words, level
    slide.notes_slide.notes_text_frame.text = "Start with the sourdough. It needs no new equipment."
    slide = deck.slides.add_slide(deck.slide_layouts[5])
    slide.shapes.title.text = "Buns grew every week"
    data = CategoryChartData()
    data.categories = [w[0] for w in WEEKS]
    data.add_series("Loaves", [w[1] for w in WEEKS])
    data.add_series("Buns", [w[2] for w in WEEKS])
    slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(1), Inches(1.8), Inches(8), Inches(4.8), data)
    deck.save(OUT / "plan.pptx")


def docx():
    doc = Document()
    doc.add_heading("How we bake the rye loaf", 0)
    p = doc.add_paragraph("This is the recipe for ")
    p.add_run("twelve loaves").bold = True
    p.add_run(". Start the evening before.")
    doc.add_heading("What you need", 1)
    table = doc.add_table(rows=1, cols=2)
    table.rows[0].cells[0].text, table.rows[0].cells[1].text = "Ingredient", "Amount"
    for name, amount in [("Rye flour", "6 kg"), ("Water", "4.8 l"), ("Salt", "120 g"), ("Starter", "1.5 kg")]:
        cells = table.add_row().cells
        cells[0].text, cells[1].text = name, amount
    doc.add_heading("Steps", 1)
    for step in ["Mix the flour, the water and the starter.", "Let the dough rest overnight.", "Add the salt and shape the loaves.", "Bake for 55 minutes."]:
        doc.add_paragraph(step, style="List Number")
    doc.save(OUT / "recipe.docx")


def receipt():
    image = Image.new("RGB", (760, 900), "#fbfaf6")
    draw = ImageDraw.Draw(image)
    big = ImageFont.truetype("/System/Library/Fonts/Supplemental/Courier New Bold.ttf", 46)
    font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Courier New.ttf", 32)
    draw.text((70, 60), "RYE & SONS", big_ink := "#26231c", font=big)
    lines = ["Mill Lane 4", "March 27, 2026", "", "2 Sourdough loaf      $6.00", "4 Cardamom bun       $12.00", "1 Rye loaf            $3.50", "", "Total                $21.50", "Paid by card", "", "Thank you, see you soon."]
    for i, words in enumerate(lines):
        draw.text((70, 150 + i * 58), words, big_ink, font=font)
    image.save(OUT / "receipt.png", optimize=True)


for make in (pdf, xlsx, pptx, docx, receipt):
    make()
print(*(f"{f.name} {f.stat().st_size // 1024} KB" for f in sorted(OUT.iterdir())), sep="\n")
