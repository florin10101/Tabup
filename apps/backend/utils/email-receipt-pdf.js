const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - (MARGIN * 2);
const FOOTER_HEIGHT = 42;

const COLORS = {
  ink: rgb(0.10, 0.15, 0.22),
  muted: rgb(0.40, 0.45, 0.52),
  border: rgb(0.88, 0.90, 0.93),
  panel: rgb(0.97, 0.98, 0.99),
  primary: rgb(0.08, 0.32, 0.28),
  primarySoft: rgb(0.89, 0.96, 0.93),
  white: rgb(1, 1, 1),
};

function toPdfText(value) {
  return String(value ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, '?');
}

function wrapLine(text, font, size, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];

  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) lines.push(current);
    current = '';

    if (font.widthOfTextAtSize(word, size) <= maxWidth) {
      current = word;
      continue;
    }

    let segment = '';
    for (const character of word) {
      const next = segment + character;
      if (segment && font.widthOfTextAtSize(next, size) > maxWidth) {
        lines.push(segment);
        segment = character;
      } else {
        segment = next;
      }
    }
    current = segment;
  }

  if (current) lines.push(current);
  return lines;
}

function wrapText(value, font, size, maxWidth) {
  return toPdfText(value)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .flatMap((line) => wrapLine(line, font, size, maxWidth));
}

function formatReceivedAt(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return toPdfText(value) || 'Not provided';
  return date.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

function formatAmount(amount, currency) {
  if (amount == null || !Number.isFinite(Number(amount))) return 'Not provided';
  return `${toPdfText(currency || '')}${currency ? ' ' : ''}${Number(amount).toFixed(2)}`;
}

async function createEmailReceiptPdf(details) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = [];
  let page;
  let y;

  const addPage = () => {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    pages.push(page);
    page.drawRectangle({ x: 0, y: PAGE_HEIGHT - 88, width: PAGE_WIDTH, height: 88, color: COLORS.primary });
    page.drawText('Tab Up', { x: MARGIN, y: PAGE_HEIGHT - 43, size: 11, font: bold, color: COLORS.primarySoft });
    page.drawText(pages.length === 1 ? 'Email receipt' : 'Email receipt - continued', {
      x: MARGIN,
      y: PAGE_HEIGHT - 68,
      size: 22,
      font: bold,
      color: COLORS.white,
    });
    y = PAGE_HEIGHT - 122;
  };

  const ensureSpace = (height) => {
    if (y - height < FOOTER_HEIGHT + 10) addPage();
  };

  const drawSectionTitle = (title) => {
    ensureSpace(30);
    page.drawText(toPdfText(title).toUpperCase(), { x: MARGIN, y, size: 9, font: bold, color: COLORS.primary });
    y -= 22;
  };

  const drawMetadata = (label, value) => {
    const lines = wrapText(value || 'Not provided', regular, 10.5, CONTENT_WIDTH - 92);
    const height = Math.max(28, lines.length * 15 + 10);
    ensureSpace(height);
    page.drawText(toPdfText(label), { x: MARGIN, y, size: 9, font: bold, color: COLORS.muted });
    lines.forEach((line, index) => {
      page.drawText(line, { x: MARGIN + 92, y: y - (index * 15), size: 10.5, font: regular, color: COLORS.ink });
    });
    y -= height;
    page.drawLine({ start: { x: MARGIN, y: y + 7 }, end: { x: PAGE_WIDTH - MARGIN, y: y + 7 }, thickness: 0.6, color: COLORS.border });
  };

  addPage();
  drawSectionTitle('Email details');
  drawMetadata('From', details.sender);
  drawMetadata('To', details.recipient);
  drawMetadata('Subject', details.subject || '(No subject)');
  drawMetadata('Received', formatReceivedAt(details.receivedAt));

  drawSectionTitle('Expense summary');
  ensureSpace(78);
  page.drawRectangle({ x: MARGIN, y: y - 61, width: CONTENT_WIDTH, height: 72, color: COLORS.panel, borderColor: COLORS.border, borderWidth: 0.8 });
  page.drawText('Vendor', { x: MARGIN + 16, y: y - 12, size: 8.5, font: bold, color: COLORS.muted });
  page.drawText(toPdfText(details.vendorName || 'Not provided').slice(0, 60), { x: MARGIN + 16, y: y - 31, size: 12, font: bold, color: COLORS.ink });
  page.drawText('Total', { x: MARGIN + 310, y: y - 12, size: 8.5, font: bold, color: COLORS.muted });
  page.drawText(formatAmount(details.totalAmount, details.currency), { x: MARGIN + 310, y: y - 31, size: 12, font: bold, color: COLORS.ink });
  page.drawText(`Purchase date: ${toPdfText(details.receiptDate || 'Not provided')}`, { x: MARGIN + 16, y: y - 50, size: 9, font: regular, color: COLORS.muted });
  y -= 88;

  if (Array.isArray(details.lineItems) && details.lineItems.length > 0) {
    drawSectionTitle('Items');
    for (const item of details.lineItems) {
      const nameLines = wrapText(item.name || 'Item', regular, 10, CONTENT_WIDTH - 150);
      const rowHeight = Math.max(24, nameLines.length * 14 + 8);
      ensureSpace(rowHeight);
      nameLines.forEach((line, index) => {
        page.drawText(line, { x: MARGIN, y: y - (index * 14), size: 10, font: regular, color: COLORS.ink });
      });
      const quantity = item.quantity == null ? '' : `${item.quantity} ${toPdfText(item.quantityUnit || '')}`.trim();
      page.drawText(quantity, { x: PAGE_WIDTH - MARGIN - 135, y, size: 9, font: regular, color: COLORS.muted });
      const itemTotal = item.total == null ? '' : Number(item.total).toFixed(2);
      page.drawText(itemTotal, {
        x: PAGE_WIDTH - MARGIN - regular.widthOfTextAtSize(itemTotal, 10),
        y,
        size: 10,
        font: regular,
        color: COLORS.ink,
      });
      y -= rowHeight;
      page.drawLine({ start: { x: MARGIN, y: y + 7 }, end: { x: PAGE_WIDTH - MARGIN, y: y + 7 }, thickness: 0.5, color: COLORS.border });
    }
    y -= 5;
  }

  drawSectionTitle('Original message');
  const bodyLines = wrapText(details.body || '(No message body)', regular, 10.5, CONTENT_WIDTH - 28);
  let bodyPanelStart = y + 10;
  let bodyPanelPage = page;
  for (const line of bodyLines) {
    if (y - 17 < FOOTER_HEIGHT + 10) {
      bodyPanelPage.drawRectangle({
        x: MARGIN,
        y: y + 4,
        width: CONTENT_WIDTH,
        height: bodyPanelStart - y,
        borderColor: COLORS.border,
        borderWidth: 0.8,
      });
      addPage();
      bodyPanelPage = page;
      bodyPanelStart = y + 10;
    }
    page.drawText(line || ' ', { x: MARGIN + 14, y, size: 10.5, font: regular, color: COLORS.ink });
    y -= 17;
  }
  bodyPanelPage.drawRectangle({
    x: MARGIN,
    y: y + 4,
    width: CONTENT_WIDTH,
    height: Math.max(28, bodyPanelStart - y),
    borderColor: COLORS.border,
    borderWidth: 0.8,
  });

  pages.forEach((currentPage, index) => {
    const footer = `Generated by Tab Up  |  Page ${index + 1} of ${pages.length}`;
    currentPage.drawText(footer, {
      x: MARGIN,
      y: 24,
      size: 8.5,
      font: regular,
      color: COLORS.muted,
    });
  });

  pdf.setTitle(toPdfText(details.subject || 'Email receipt'));
  pdf.setAuthor('Tab Up');
  pdf.setSubject('Receipt generated from an inbound email');
  pdf.setCreator('Tab Up');
  return Buffer.from(await pdf.save());
}

module.exports = {
  createEmailReceiptPdf,
  toPdfText,
  wrapText,
};
