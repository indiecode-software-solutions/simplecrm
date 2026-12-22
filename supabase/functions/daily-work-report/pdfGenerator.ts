import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "https://esm.sh/pdf-lib@1.17.1";
import { countLabel, formatActivityType, formatDateTime, formatTime } from "./reportBuilder.ts";

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN_X = 36;
const MARGIN_TOP = 38;
const FOOTER_Y = 26;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const MIN_Y = 50;

const INK = rgb(0.059, 0.09, 0.165); // #0f172a
const BORDER_DARK = rgb(0.2, 0.255, 0.333); // #334155
const BORDER_LIGHT = rgb(0.886, 0.91, 0.941); // #e2e8f0
const MUTED = rgb(0.392, 0.455, 0.545); // #64748b
const BODY_TEXT = rgb(0.118, 0.161, 0.231); // #1e293b
const HEADER_BG = rgb(0.973, 0.98, 0.988); // #f8fafc
const DANGER = rgb(0.863, 0.149, 0.149); // #dc2626
const AMBER = rgb(0.706, 0.325, 0.035); // #b45309
const WHITE = rgb(1, 1, 1);

function sanitizePdfText(input: unknown): string {
  return String(input ?? "")
    .replace(/→/g, "->")
    .replace(/←/g, "<-")
    .replace(/₹/g, "INR ")
    .replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wrapLines(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = sanitizePdfText(text);
  if (!clean) return [""];
  const words = clean.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        line = word;
      } else {
        // Hard-break overly long token
        let chunk = "";
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, size) <= maxWidth) chunk += ch;
          else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        line = chunk;
      }
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [""];
}

function truncateText(text: string, font: PDFFont, size: number, maxWidth: number): string {
  const clean = sanitizePdfText(text);
  if (!clean) return "";
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  let out = clean;
  while (out.length > 1 && font.widthOfTextAtSize(`${out}...`, size) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

class DocWriter {
  doc!: PDFDocument;
  font!: PDFFont;
  fontBold!: PDFFont;
  pages: PDFPage[] = [];
  page!: PDFPage;
  y = PAGE_H - MARGIN_TOP;
  titleText = "WORK REPORT";

  async init(titleText: string) {
    this.titleText = sanitizePdfText(titleText || "WORK REPORT");
    this.doc = await PDFDocument.create();
    this.font = await this.doc.embedFont(StandardFonts.Helvetica);
    this.fontBold = await this.doc.embedFont(StandardFonts.HelveticaBold);
    this.addPage();
  }

  addPage() {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.pages.push(this.page);
    this.y = PAGE_H - MARGIN_TOP;
    return this.page;
  }

  ensureSpace(neededHeight: number) {
    if (this.y - neededHeight < MIN_Y) {
      this.addPage();
      return true;
    }
    return false;
  }

  drawSectionTitle(title: string) {
    this.ensureSpace(44);
    this.y -= 10;
    this.page.drawText(sanitizePdfText(title).toUpperCase(), {
      x: MARGIN_X,
      y: this.y,
      size: 9.5,
      font: this.fontBold,
      color: INK
    });
    this.y -= 8;
  }

  drawEmptyBox(message: string) {
    const h = 28;
    this.ensureSpace(h + 8);
    this.page.drawRectangle({
      x: MARGIN_X,
      y: this.y - h,
      width: CONTENT_W,
      height: h,
      color: WHITE,
      borderColor: BORDER_DARK,
      borderWidth: 0.75
    });
    this.page.drawText(sanitizePdfText(message), {
      x: MARGIN_X + 10,
      y: this.y - 17,
      size: 9,
      font: this.font,
      color: MUTED
    });
    this.y -= h + 8;
  }

  drawTable(
    title: string,
    columns: Array<{ label: string; width: number; align?: "left" | "right" }>,
    rows: Array<Array<{ text: string; bold?: boolean; color?: any }>>,
    emptyText: string
  ) {
    this.drawSectionTitle(title);
    if (rows.length === 0) {
      this.drawEmptyBox(emptyText);
      return;
    }

    const rowH = 19;
    const headH = 20;

    const drawHeader = () => {
      this.ensureSpace(headH + rowH + 6);
      this.page.drawRectangle({
        x: MARGIN_X,
        y: this.y - headH,
        width: CONTENT_W,
        height: headH,
        color: HEADER_BG,
        borderColor: BORDER_DARK,
        borderWidth: 0.75
      });
      let cx = MARGIN_X;
      for (const col of columns) {
        const lbl = sanitizePdfText(col.label).toUpperCase();
        const tx =
          col.align === "right"
            ? cx + col.width - 7 - this.fontBold.widthOfTextAtSize(lbl, 7.5)
            : cx + 7;
        this.page.drawText(lbl, {
          x: tx,
          y: this.y - 13,
          size: 7.5,
          font: this.fontBold,
          color: MUTED
        });
        cx += col.width;
      }
      this.y -= headH;
    };

    drawHeader();

    for (let idx = 0; idx < rows.length; idx++) {
      if (this.y - rowH < MIN_Y) {
        this.addPage();
        this.drawSectionTitle(`${title} (continued)`);
        drawHeader();
      }
      const row = rows[idx];
      this.page.drawRectangle({
        x: MARGIN_X,
        y: this.y - rowH,
        width: CONTENT_W,
        height: rowH,
        color: WHITE,
        borderColor: BORDER_LIGHT,
        borderWidth: 0.5
      });
      // Outer left & right crisp strokes
      this.page.drawLine({
        start: { x: MARGIN_X, y: this.y },
        end: { x: MARGIN_X, y: this.y - rowH },
        thickness: 0.75,
        color: BORDER_DARK
      });
      this.page.drawLine({
        start: { x: MARGIN_X + CONTENT_W, y: this.y },
        end: { x: MARGIN_X + CONTENT_W, y: this.y - rowH },
        thickness: 0.75,
        color: BORDER_DARK
      });

      let cx = MARGIN_X;
      for (let c = 0; c < columns.length; c++) {
        const col = columns[c];
        const cell = row[c] || { text: "" };
        const cellFont = cell.bold ? this.fontBold : this.font;
        const txt = truncateText(cell.text, cellFont, 8.5, col.width - 14);
        const tx =
          col.align === "right"
            ? cx + col.width - 7 - cellFont.widthOfTextAtSize(txt, 8.5)
            : cx + 7;
        this.page.drawText(txt, {
          x: tx,
          y: this.y - 13,
          size: 8.5,
          font: cellFont,
          color: cell.color || BODY_TEXT
        });
        cx += col.width;
      }
      this.y -= rowH;
    }

    this.page.drawLine({
      start: { x: MARGIN_X, y: this.y },
      end: { x: MARGIN_X + CONTENT_W, y: this.y },
      thickness: 0.75,
      color: BORDER_DARK
    });
    this.y -= 8;
  }

  finalizeFooters(): Promise<Uint8Array> {
    const total = this.pages.length;
    for (let i = 0; i < total; i++) {
      const p = this.pages[i];
      p.drawLine({
        start: { x: MARGIN_X, y: FOOTER_Y + 13 },
        end: { x: PAGE_W - MARGIN_X, y: FOOTER_Y + 13 },
        thickness: 0.75,
        color: BORDER_DARK
      });
      p.drawText(`${this.titleText} - Page ${i + 1} of ${total}`, {
        x: MARGIN_X,
        y: FOOTER_Y,
        size: 8,
        font: this.font,
        color: MUTED
      });
    }
    return this.doc.save();
  }
}

export async function generateWorkReportPdf(report: any): Promise<Uint8Array> {
  const writer = new DocWriter();
  const docTitle = report?.meta?.title || "WORK REPORT";
  await writer.init(docTitle);

  // 1. Centered Document Title
  const titleStr = sanitizePdfText(docTitle);
  const titleW = writer.fontBold.widthOfTextAtSize(titleStr, 15);
  writer.page.drawText(titleStr, {
    x: (PAGE_W - titleW) / 2,
    y: writer.y - 4,
    size: 15,
    font: writer.fontBold,
    color: INK
  });
  writer.y -= 26;

  // 2. 2x2 Meta Grid
  const metaH = 48;
  const colHalf = CONTENT_W / 2;
  writer.page.drawRectangle({
    x: MARGIN_X,
    y: writer.y - metaH,
    width: CONTENT_W,
    height: metaH,
    color: WHITE,
    borderColor: BORDER_DARK,
    borderWidth: 0.75
  });
  writer.page.drawLine({
    start: { x: MARGIN_X + colHalf, y: writer.y },
    end: { x: MARGIN_X + colHalf, y: writer.y - metaH },
    thickness: 0.75,
    color: BORDER_DARK
  });
  writer.page.drawLine({
    start: { x: MARGIN_X, y: writer.y - 24 },
    end: { x: MARGIN_X + CONTENT_W, y: writer.y - 24 },
    thickness: 0.75,
    color: BORDER_DARK
  });

  const dateRangeText =
    report.startDate === report.endDate ? report.startDate : `${report.startDate} -> ${report.endDate}`;
  const metaCells = [
    { x: MARGIN_X + 10, y: writer.y - 15, key: "REPORT FOR : ", val: report.reportForText },
    { x: MARGIN_X + colHalf + 10, y: writer.y - 15, key: "PERIOD : ", val: report.periodLabel },
    { x: MARGIN_X + 10, y: writer.y - 39, key: "DATE RANGE : ", val: dateRangeText },
    { x: MARGIN_X + colHalf + 10, y: writer.y - 39, key: "ACTIVITIES IN PERIOD : ", val: String(report.activitiesCount) }
  ];
  for (const cell of metaCells) {
    const keyW = writer.fontBold.widthOfTextAtSize(cell.key, 8.5);
    writer.page.drawText(cell.key, { x: cell.x, y: cell.y, size: 8.5, font: writer.fontBold, color: INK });
    writer.page.drawText(truncateText(cell.val, writer.font, 8.5, colHalf - keyW - 18), {
      x: cell.x + keyW,
      y: cell.y,
      size: 8.5,
      font: writer.font,
      color: BODY_TEXT
    });
  }
  writer.y -= metaH + 8;

  // 3. Executive Summary
  const mode = report?.meta?.mode || "basic";
  let summaryText = "";
  if (mode === "performance") {
    const rows = report.teamPerformance || [];
    const totalAct = rows.reduce((s: number, r: any) => s + r.activities, 0);
    const totalNew = rows.reduce((s: number, r: any) => s + r.newLeads, 0);
    const totalComp = rows.reduce((s: number, r: any) => s + r.completedFollowUps, 0);
    const top = rows[0];
    const topStr = top && top.activities > 0 ? ` Top activity volume: ${top.name} (${countLabel(top.activities, "interaction", "interactions")}).` : "";
    summaryText = `${countLabel(totalNew, "new lead", "new leads")} added, ${countLabel(totalAct, "interaction", "interactions")} logged, and ${countLabel(totalComp, "follow-up", "follow-ups")} completed across ${countLabel(rows.length, "team member", "team members")}.${topStr}`;
  } else {
    summaryText = `${countLabel(report.newLeadsCount, "new lead", "new leads")} added, ${countLabel(report.activitiesCount, "interaction", "interactions")} logged, ${countLabel(report.completedCount, "follow-up", "follow-ups")} completed, and ${countLabel(report.overdueCount, "overdue follow-up", "overdue follow-ups")} across ${countLabel(report.totalLeads, "active lead", "active leads")}.`;
  }

  writer.drawSectionTitle("Executive Summary");
  const summaryLines = wrapLines(summaryText, writer.font, 9.5, CONTENT_W - 20);
  const summaryBoxH = summaryLines.length * 14 + 16;
  writer.ensureSpace(summaryBoxH + 8);
  writer.page.drawRectangle({
    x: MARGIN_X,
    y: writer.y - summaryBoxH,
    width: CONTENT_W,
    height: summaryBoxH,
    color: WHITE,
    borderColor: BORDER_DARK,
    borderWidth: 0.75
  });
  summaryLines.forEach((line, idx) => {
    writer.page.drawText(line, {
      x: MARGIN_X + 10,
      y: writer.y - 16 - idx * 14,
      size: 9.5,
      font: writer.font,
      color: BODY_TEXT
    });
  });
  writer.y -= summaryBoxH + 8;

  // 4. Key Metrics 4x2 Grid
  writer.drawSectionTitle("Key Metrics");
  const kpiW = CONTENT_W / 4;
  const kpiH = 42;
  const totalKpiH = kpiH * 2;
  writer.ensureSpace(totalKpiH + 8);
  writer.page.drawRectangle({
    x: MARGIN_X,
    y: writer.y - totalKpiH,
    width: CONTENT_W,
    height: totalKpiH,
    color: WHITE,
    borderColor: BORDER_DARK,
    borderWidth: 0.75
  });
  for (let c = 1; c < 4; c++) {
    writer.page.drawLine({
      start: { x: MARGIN_X + kpiW * c, y: writer.y },
      end: { x: MARGIN_X + kpiW * c, y: writer.y - totalKpiH },
      thickness: 0.75,
      color: BORDER_DARK
    });
  }
  writer.page.drawLine({
    start: { x: MARGIN_X, y: writer.y - kpiH },
    end: { x: MARGIN_X + CONTENT_W, y: writer.y - kpiH },
    thickness: 0.75,
    color: BORDER_DARK
  });

  const isCurrentFallback = report.snapshotMode === "current_fallback";
  const isHistoricalSnapshot = report.snapshotMode === "snapshot" && Boolean(report.snapshotDate);
  const pipelineSectionTitle = isHistoricalSnapshot
    ? `Pipeline Breakdown (As of ${report.snapshotDate})`
    : isCurrentFallback
      ? "Pipeline Breakdown (Current Snapshot)"
      : "Pipeline Breakdown";

  const kpis = [
    { label: "NEW LEADS", value: String(report.newLeadsCount) },
    { label: "ACTIVITIES", value: String(report.activitiesCount) },
    { label: "COMPLETED", value: String(report.completedCount) },
    { label: isCurrentFallback ? "OVERDUE (NOW)" : "OVERDUE", value: String(report.overdueCount), danger: report.overdueCount > 0 },
    { label: isCurrentFallback ? "TOTAL LEADS (NOW)" : "TOTAL LEADS", value: String(report.totalLeads) },
    { label: isCurrentFallback ? "UNTOUCHED >24H (NOW)" : "UNTOUCHED >24H", value: String(report.untouchedCount) },
    { label: "DUE IN PERIOD", value: String(report.dueInRangeCount) },
    { label: "STAGE MOVES", value: String(report.stageChangesCount) }
  ];
  kpis.forEach((kpi, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const cx = MARGIN_X + col * kpiW + kpiW / 2;
    const topY = writer.y - row * kpiH;
    const valW = writer.fontBold.widthOfTextAtSize(kpi.value, 14);
    writer.page.drawText(kpi.value, {
      x: cx - valW / 2,
      y: topY - 21,
      size: 14,
      font: writer.fontBold,
      color: kpi.danger ? DANGER : INK
    });
    const lblW = writer.font.widthOfTextAtSize(kpi.label, 7.2);
    writer.page.drawText(kpi.label, {
      x: cx - lblW / 2,
      y: topY - 33,
      size: 7.2,
      font: writer.font,
      color: MUTED
    });
  });
  writer.y -= totalKpiH + 8;

  // 5. Team Performance (if performance mode)
  if (mode === "performance") {
    const perfRows = (report.teamPerformance || []).map((r: any, idx: number) => [
      { text: String(idx + 1), color: MUTED },
      { text: r.name, bold: true },
      { text: String(r.activeLeads) },
      { text: String(r.newLeads) },
      { text: String(r.activities), bold: true },
      { text: String(r.stageChanges) },
      { text: String(r.completedFollowUps) },
      { text: String(r.overdueFollowUps), color: r.overdueFollowUps > 0 ? DANGER : INK },
      { text: `${r.completionRate}%`, bold: true }
    ]);
    writer.drawTable(
      report.scopeAll ? "Team Performance" : "Employee Performance",
      [
        { label: "#", width: 24, align: "right" },
        { label: "Employee", width: 134 },
        { label: "Active", width: 48, align: "right" },
        { label: "New", width: 44, align: "right" },
        { label: "Activity", width: 54, align: "right" },
        { label: "Moves", width: 48, align: "right" },
        { label: "Done", width: 48, align: "right" },
        { label: "Overdue", width: 56, align: "right" },
        { label: "Rate", width: CONTENT_W - 456, align: "right" }
      ],
      perfRows,
      "No employee performance data for this period."
    );
  }

  // 6. Pipeline Breakdown (2-col cards)
  const pipelines = report.pipelineBreakdowns || [];
  writer.drawSectionTitle(pipelineSectionTitle);
  if (pipelines.length === 0) {
    writer.drawEmptyBox("No active pipelines allocated.");
  } else {
    const gap = 12;
    const cardW = (CONTENT_W - gap) / 2;
    for (let i = 0; i < pipelines.length; i += 2) {
      const left = pipelines[i];
      const right = pipelines[i + 1];
      const cardHeight = (pl: any) => 24 + Math.max(1, pl.stages.length) * 16 + 8;
      const rowHeight = Math.max(cardHeight(left), right ? cardHeight(right) : 0);
      writer.ensureSpace(rowHeight + 10);

      const drawCard = (pl: any, x: number) => {
        const h = cardHeight(pl);
        writer.page.drawRectangle({
          x,
          y: writer.y - h,
          width: cardW,
          height: h,
          color: WHITE,
          borderColor: BORDER_DARK,
          borderWidth: 0.75
        });
        writer.page.drawRectangle({
          x,
          y: writer.y - 24,
          width: cardW,
          height: 24,
          color: HEADER_BG,
          borderColor: BORDER_DARK,
          borderWidth: 0.75
        });
        const totalStr = String(pl.total);
        const totalW = writer.fontBold.widthOfTextAtSize(totalStr, 9.5);
        writer.page.drawText(truncateText(pl.name, writer.fontBold, 9.5, cardW - totalW - 24), {
          x: x + 9,
          y: writer.y - 15,
          size: 9.5,
          font: writer.fontBold,
          color: INK
        });
        writer.page.drawText(totalStr, {
          x: x + cardW - 9 - totalW,
          y: writer.y - 15,
          size: 9.5,
          font: writer.fontBold,
          color: INK
        });
        if (pl.stages.length === 0) {
          writer.page.drawText("No leads in this pipeline.", {
            x: x + 9,
            y: writer.y - 40,
            size: 8.5,
            font: writer.font,
            color: MUTED
          });
        } else {
          pl.stages.forEach(([stageName, count]: [string, number], sIdx: number) => {
            const ry = writer.y - 24 - 14 - sIdx * 16;
            const cStr = String(count);
            const cW = writer.fontBold.widthOfTextAtSize(cStr, 8.5);
            writer.page.drawText(truncateText(stageName, writer.font, 8.5, cardW - cW - 24), {
              x: x + 9,
              y: ry,
              size: 8.5,
              font: writer.font,
              color: MUTED
            });
            writer.page.drawText(cStr, {
              x: x + cardW - 9 - cW,
              y: ry,
              size: 8.5,
              font: writer.fontBold,
              color: INK
            });
          });
        }
      };

      drawCard(left, MARGIN_X);
      if (right) drawCard(right, MARGIN_X + cardW + gap);
      writer.y -= rowHeight + 10;
    }
  }

  // 7. Activity Breakdown
  writer.drawTable(
    "Activity Breakdown",
    [
      { label: "#", width: 24, align: "right" },
      { label: "Activity Type", width: CONTENT_W - 104 },
      { label: "Count", width: 80, align: "right" }
    ],
    (report.activityBreakdown || []).map((a: any, idx: number) => [
      { text: String(idx + 1), color: MUTED },
      { text: formatActivityType(a.type) },
      { text: String(a.count), bold: true }
    ]),
    "No activities logged in this period."
  );

  // 8. Priority Follow-ups
  const priorityLimit = mode === "basic" ? 8 : 25;
  writer.drawTable(
    "Priority Follow-ups",
    [
      { label: "#", width: 24, align: "right" },
      { label: "Lead", width: 156 },
      { label: "Task", width: 165 },
      { label: "Due", width: 112 },
      { label: "Status", width: CONTENT_W - 457, align: "right" }
    ],
    (report.priorityFollowUps || []).slice(0, priorityLimit).map((f: any, idx: number) => [
      { text: String(idx + 1), color: MUTED },
      { text: f.leadName, bold: true },
      { text: f.title },
      { text: formatDateTime(f.dueDate, report.timeZone) },
      { text: f.status === "overdue" ? "Overdue" : "Pending", bold: true, color: f.status === "overdue" ? DANGER : AMBER }
    ]),
    "No overdue or due follow-ups in this period."
  );

  // 9. Detailed Sections (when detailed mode)
  if (mode === "detailed") {
    const isDaily = report?.meta?.granularity === "daily";
    if (!isDaily && (report.dailyBreakdown || []).length > 0) {
      writer.drawTable(
        "Daily Breakdown",
        [
          { label: "#", width: 24, align: "right" },
          { label: "Date", width: CONTENT_W - 294 },
          { label: "New Leads", width: 90, align: "right" },
          { label: "Activities", width: 90, align: "right" },
          { label: "Completed", width: 90, align: "right" }
        ],
        report.dailyBreakdown.map((d: any, idx: number) => [
          { text: String(idx + 1), color: MUTED },
          { text: d.date, bold: true },
          { text: String(d.newLeads) },
          { text: String(d.activities) },
          { text: String(d.completedFollowUps) }
        ]),
        "No daily breakdown data."
      );
    }

    writer.drawTable(
      "New Leads in Period",
      [
        { label: "#", width: 24, align: "right" },
        { label: "Lead", width: 106 },
        { label: "Pipeline", width: 92 },
        { label: "Stage", width: 93 },
        { label: "Contact", width: report.scopeAll ? 125 : CONTENT_W - 315 },
        ...(report.scopeAll ? [{ label: "Assigned", width: CONTENT_W - 440 }] : [])
      ],
      (report.newLeadsList || []).map((l: any, idx: number) => [
        { text: String(idx + 1), color: MUTED },
        { text: l.name, bold: true },
        { text: l.pipelineName },
        { text: l.stageLabel },
        { text: l.contact },
        ...(report.scopeAll ? [{ text: l.assignedTo }] : [])
      ]),
      "No new leads added in this period."
    );

    writer.drawTable(
      "Activity Log",
      [
        { label: "#", width: 24, align: "right" },
        { label: isDaily ? "Time" : "Date / Time", width: 94 },
        ...(report.scopeAll ? [{ label: "User", width: 82 }] : []),
        { label: "Activity", width: 96 },
        { label: "Lead", width: 97 },
        { label: "Details", width: CONTENT_W - (report.scopeAll ? 393 : 311) }
      ],
      (report.activitiesList || []).map((a: any, idx: number) => [
        { text: String(idx + 1), color: MUTED },
        { text: isDaily ? formatTime(a.createdAt, report.timeZone) : formatDateTime(a.createdAt, report.timeZone) },
        ...(report.scopeAll ? [{ text: a.userName }] : []),
        { text: formatActivityType(a.type) },
        { text: a.leadName, bold: true },
        { text: a.details }
      ]),
      "No activities logged in this period."
    );
  }

  // 10. Next-Period Focus
  const focusTitle =
    report?.meta?.granularity === "daily"
      ? "Next-Day Focus"
      : report?.meta?.granularity === "weekly"
        ? "Next-Week Focus"
        : "Next-Month Focus";
  const focusText =
    report.overdueCount > 0
      ? `Prioritize ${countLabel(report.overdueCount, "overdue follow-up", "overdue follow-ups")} first${report.untouchedCount > 0 ? ` and reach out to ${countLabel(report.untouchedCount, "untouched lead", "untouched leads")} waiting over 24h` : ""}.`
      : report.untouchedCount > 0
        ? `Follow up with ${countLabel(report.untouchedCount, "untouched lead", "untouched leads")} waiting over 24h to keep response times fast.`
        : "Pipeline is up to date. Focus on advancing active prospects to the next stage.";

  writer.drawSectionTitle(focusTitle);
  const focusLines = wrapLines(focusText, writer.font, 9.5, CONTENT_W - 20);
  const focusH = focusLines.length * 14 + 16;
  writer.ensureSpace(focusH + 8);
  writer.page.drawRectangle({
    x: MARGIN_X,
    y: writer.y - focusH,
    width: CONTENT_W,
    height: focusH,
    color: WHITE,
    borderColor: BORDER_DARK,
    borderWidth: 0.75
  });
  focusLines.forEach((line, idx) => {
    writer.page.drawText(line, {
      x: MARGIN_X + 10,
      y: writer.y - 16 - idx * 14,
      size: 9.5,
      font: writer.font,
      color: BODY_TEXT
    });
  });
  writer.y -= focusH + 8;

  return writer.finalizeFooters();
}
