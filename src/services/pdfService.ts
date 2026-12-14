import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CompanySettings, Estimate, Invoice, InvoicePayment } from '../types';
import { formatDisplayDate, formatMoney } from '../utils/formatters';
import type { AppLanguage } from '../i18n';
import { getDocumentTheme } from '../themes/documentThemes';

const DEFAULT_BOLI_LOGO = '/assets/boli-logo.svg';
const PT_TO_MM = 25.4 / 72;

interface RasterLogo {
  dataUrl: string;
  width: number;
  height: number;
}

interface RenderedTextImg {
  dataUrl: string;
  widthMm: number;
  heightMm: number;
  lineCount: number;
}

function hasThaana(text: string): boolean {
  return /[\u0780-\u07BF]/.test(text);
}

async function ensureThaanaFontLoaded(): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await Promise.all([
        document.fonts.load('400 16px Dhanbumaa'),
        document.fonts.load('700 16px Dhanbumaa'),
        document.fonts.ready,
      ]);
    } catch {
      // Ignore font loading warnings
    }
  }
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidthPx?: number
): string[] {
  const rawParagraphs = text.split('\n');
  if (!maxWidthPx || maxWidthPx <= 0) return rawParagraphs;

  const lines: string[] = [];
  for (const para of rawParagraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidthPx || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

function renderTextAsPng(
  text: string,
  opts: {
    fontSizePt: number;
    color: [number, number, number];
    bold?: boolean;
    maxWidthMm?: number;
    align?: 'left' | 'right' | 'center';
  }
): RenderedTextImg | null {
  if (!text) return null;
  const pxPerMm = 12;
  const fontPx = opts.fontSizePt * PT_TO_MM * pxPerMm;
  const lineHeightPx = fontPx * 1.45;
  const fontFamily = `'Dhanbumaa', 'MV Boli', 'Faruma', 'Plus Jakarta Sans', sans-serif`;
  const fontStr = `${opts.bold ? 'bold ' : ''}${fontPx.toFixed(1)}px ${fontFamily}`;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return null;
  mCtx.font = fontStr;

  const maxWpx = opts.maxWidthMm ? opts.maxWidthMm * pxPerMm : undefined;
  const lines = wrapCanvasLines(mCtx, text, maxWpx);
  const measuredWidths = lines.map((l) => mCtx.measureText(l).width);
  const padX = Math.ceil(fontPx * 0.25);
  const canvasW = Math.max(8, Math.ceil(Math.max(...measuredWidths, 4) + padX * 2));
  const canvasH = Math.max(8, Math.ceil(lines.length * lineHeightPx + fontPx * 0.25));

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.font = fontStr;
  ctx.direction = hasThaana(text) ? 'rtl' : 'ltr';
  ctx.fillStyle = `rgb(${opts.color[0]}, ${opts.color[1]}, ${opts.color[2]})`;
  ctx.textBaseline = 'alphabetic';

  const align = opts.align || 'left';
  ctx.textAlign = align;
  const drawX =
    align === 'right' ? canvasW - padX : align === 'center' ? canvasW / 2 : padX;

  lines.forEach((line, idx) => {
    const baselineY = fontPx * 0.98 + idx * lineHeightPx;
    ctx.fillText(line, drawX, baselineY);
  });

  return {
    dataUrl: canvas.toDataURL('image/png'),
    widthMm: canvasW / pxPerMm,
    heightMm: canvasH / pxPerMm,
    lineCount: lines.length,
  };
}

function drawSmartText(
  pdf: jsPDF,
  text: string,
  x: number,
  y: number,
  opts: {
    fontSizePt: number;
    color: [number, number, number];
    bold?: boolean;
    align?: 'left' | 'right' | 'center';
    maxWidthMm?: number;
    lineHeightMm?: number;
  }
): number {
  const align = opts.align || 'left';
  const lineH = opts.lineHeightMm ?? Math.max(4, opts.fontSizePt * PT_TO_MM * 1.4);

  if (!hasThaana(text)) {
    pdf.setFont('helvetica', opts.bold ? 'bold' : 'normal');
    pdf.setFontSize(opts.fontSizePt);
    pdf.setTextColor(opts.color[0], opts.color[1], opts.color[2]);
    if (opts.maxWidthMm) {
      const split = pdf.splitTextToSize(text, opts.maxWidthMm) as string[];
      pdf.text(split, x, y, { align });
      return split.length * lineH;
    }
    pdf.text(text, x, y, { align });
    return lineH;
  }

  const rendered = renderTextAsPng(text, {
    fontSizePt: opts.fontSizePt,
    color: opts.color,
    bold: opts.bold,
    maxWidthMm: opts.maxWidthMm,
    align,
  });
  if (!rendered) return lineH;

  const imgX =
    align === 'right'
      ? x - rendered.widthMm
      : align === 'center'
        ? x - rendered.widthMm / 2
        : x;
  const ascentMm = opts.fontSizePt * PT_TO_MM * 0.92;
  const imgY = y - ascentMm;

  pdf.addImage(rendered.dataUrl, 'PNG', imgX, imgY, rendered.widthMm, rendered.heightMm);
  return Math.max(lineH, rendered.heightMm);
}

interface PendingThaanaCell {
  img: RenderedTextImg;
  align: 'left' | 'right' | 'center';
}

function createThaanaTableHooks(params: {
  head: string[][];
  body: string[][];
  headColor: [number, number, number];
  bodyColor: [number, number, number];
  headFontSizePt: number;
  bodyFontSizePt: number;
  colWidthsMm?: Record<number, number>;
  colAligns?: Record<number, 'left' | 'right' | 'center'>;
}) {
  const cache = new Map<string, PendingThaanaCell>();
  const cellMap = new WeakMap<object, PendingThaanaCell>();

  const makeKey = (
    section: 'head' | 'body',
    colIdx: number,
    text: string,
    bold: boolean,
    align: 'left' | 'right' | 'center'
  ) => `${section}:${colIdx}:${bold ? 'b' : 'n'}:${align}:${text}`;

  const preRender = (
    rows: string[][],
    section: 'head' | 'body',
    color: [number, number, number],
    fontSizePt: number,
    defaultBold: boolean
  ) => {
    rows.forEach((row) => {
      row.forEach((cellVal, colIdx) => {
        const str = String(cellVal ?? '');
        if (!hasThaana(str)) return;
        const align = params.colAligns?.[colIdx] || 'left';
        const maxW = params.colWidthsMm?.[colIdx]
          ? Math.max(8, params.colWidthsMm[colIdx] - 4)
          : undefined;
        const key = makeKey(section, colIdx, str, defaultBold, align);
        if (!cache.has(key)) {
          const img = renderTextAsPng(str, {
            fontSizePt,
            color,
            bold: defaultBold,
            maxWidthMm: maxW,
            align,
          });
          if (img) cache.set(key, { img, align });
        }
      });
    });
  };

  preRender(params.head, 'head', params.headColor, params.headFontSizePt, true);
  preRender(params.body, 'body', params.bodyColor, params.bodyFontSizePt, false);

  return {
    onParseCell: (data: any) => {
      const section = data.section as 'head' | 'body';
      if (section !== 'head' && section !== 'body') return;
      const rawText = Array.isArray(data.cell.text)
        ? data.cell.text.join('\n')
        : String(data.cell.raw ?? '');
      if (!hasThaana(rawText)) return;

      const align: 'left' | 'right' | 'center' =
        (data.cell.styles?.halign as 'left' | 'right' | 'center') ||
        params.colAligns?.[data.column.index] ||
        'left';
      const bold = section === 'head' || data.cell.styles?.fontStyle === 'bold';
      const key = makeKey(section, data.column.index, rawText, bold, align);
      let entry = cache.get(key);
      if (!entry) {
        const fontSizePt =
          section === 'head' ? params.headFontSizePt : params.bodyFontSizePt;
        const color = section === 'head' ? params.headColor : params.bodyColor;
        const img = renderTextAsPng(rawText, {
          fontSizePt,
          color,
          bold,
          maxWidthMm: params.colWidthsMm?.[data.column.index]
            ? Math.max(8, params.colWidthsMm[data.column.index] - 4)
            : undefined,
          align,
        });
        if (img) {
          entry = { img, align };
          cache.set(key, entry);
        }
      }
      if (entry) {
        cellMap.set(data.cell, entry);
        data.cell.text = Array(Math.max(1, entry.img.lineCount)).fill(' ');
      }
    },
    onDrawCell: (data: any) => {
      const entry = cellMap.get(data.cell);
      if (!entry) return;
      const padLeft = typeof data.cell.padding === 'function' ? data.cell.padding('left') : 2;
      const padRight = typeof data.cell.padding === 'function' ? data.cell.padding('right') : 2;
      const padTop = typeof data.cell.padding === 'function' ? data.cell.padding('top') : 2;
      const padBottom = typeof data.cell.padding === 'function' ? data.cell.padding('bottom') : 2;

      const availW = Math.max(4, data.cell.width - padLeft - padRight);
      const availH = Math.max(4, data.cell.height - padTop - padBottom);
      const scale = Math.min(
        1,
        availW / entry.img.widthMm,
        availH / entry.img.heightMm
      );
      const drawW = entry.img.widthMm * scale;
      const drawH = entry.img.heightMm * scale;

      const align =
        (data.cell.styles?.halign as 'left' | 'right' | 'center') || entry.align;
      const imgX =
        align === 'right'
          ? data.cell.x + data.cell.width - padRight - drawW
          : align === 'center'
            ? data.cell.x + (data.cell.width - drawW) / 2
            : data.cell.x + padLeft;
      const imgY = data.cell.y + (data.cell.height - drawH) / 2;

      data.doc.addImage(entry.img.dataUrl, 'PNG', imgX, imgY, drawW, drawH);
    },
  };
}

async function loadLogoAsPng(logoSrc: string): Promise<RasterLogo | null> {
  if (!logoSrc) return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to load logo image'));
      img.src = logoSrc;
    });
    const natW = img.naturalWidth || 400;
    const natH = img.naturalHeight || 130;
    const scale = 3;
    const targetW = Math.min(natW * scale, 900);
    const targetH = Math.round((targetW / natW) * natH);
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return {
      dataUrl: canvas.toDataURL('image/png'),
      width: targetW,
      height: targetH,
    };
  } catch {
    return null;
  }
}

const DV_STATUS_MAP: Record<string, string> = {
  Paid: 'ފައިސާ ދައްކާފައި',
  'Partially Paid': 'ބައެއް ދައްކާފައި',
  Unpaid: 'ފައިސާ ނުދައްކާ',
  Overdue: 'މުއްދަތު ހަމަވެފައި',
  Draft: 'ޑްރާފްޓް',
  Sent: 'ފޮނުވާފައި',
  Accepted: 'ޤަބޫލުކޮށްފައި',
  Rejected: 'ރިޖެކްޓް',
  Expired: 'މުއްދަތު ހަމަވެފައި',
  'Converted to Invoice': 'ބަދަލުކޮށްފައި',
};

const DV_METHOD_MAP: Record<string, string> = {
  'Bank Transfer': 'ބޭންކް ޓްރާންސްފަރ',
  Cash: 'ނަގުދު ފައިސާ',
  Card: 'ކާޑު',
  Other: 'އެހެނިހެން',
};

export async function generateDocumentPdf(
  kind: 'INVOICE' | 'ESTIMATE',
  docData: Invoice | Estimate,
  settings: CompanySettings,
  lang: AppLanguage = 'en'
): Promise<{ blob: Blob; filename: string; pdf: jsPDF }> {
  const isDv = lang === 'dv';
  await ensureThaanaFontLoaded();

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 15;
  const contentWidth = pageWidth - margin * 2; // 180mm

  const isInvoice = kind === 'INVOICE';
  const invoice = isInvoice ? (docData as Invoice) : null;
  const estimate = !isInvoice ? (docData as Estimate) : null;
  const docNumber = isInvoice ? invoice!.invoice_number : estimate!.estimate_number;
  const issueDate = isInvoice ? invoice!.invoice_date : estimate!.estimate_date;
  const dueDate = isInvoice ? invoice!.due_date : estimate!.valid_until;

  const theme = getDocumentTheme(isInvoice ? settings.invoice_theme : settings.estimate_theme);

  const safeCompanySlug = (settings.company_name || 'Boli')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9-]/g, '');
  const filename = `${safeCompanySlug || 'Boli'}-${docNumber}.pdf`;

  const [logo, seal] = await Promise.all([
    loadLogoAsPng(settings.logo_data_url || DEFAULT_BOLI_LOGO),
    isInvoice && settings.seal_data_url
      ? loadLogoAsPng(settings.seal_data_url)
      : Promise.resolve(null),
  ]);

  const lbl = isDv
    ? {
        docTitle: isInvoice ? 'އިންވޮއިސް' : 'އެސްޓިމޭޓް',
        regNo: 'ރަޖިސްޓްރީ ނަންބަރު',
        taxRegNo: 'ޓެކްސް ރަޖިސްޓްރީ',
        tel: 'ފޯނު',
        email: 'އީމެއިލް',
        web: 'ވެބްސައިޓް',
        issueDate: isInvoice ? 'އިންވޮއިސް ތާރީޚު:' : 'އެސްޓިމޭޓް ތާރީޚު:',
        dueDate: isInvoice ? 'މުއްދަތު ހަމަވާ ތާރީޚު:' : 'މުއްދަތު:',
        refPo: 'ރެފަރެންސް / ޕީއޯ:',
        fromEst: 'އެސްޓިމޭޓް ނަންބަރު:',
        status: 'ޙާލަތު:',
        customerHeading: isInvoice ? 'ބިލް ފޮނުވަނީ' : 'ތައްޔާރުކުރެވުނީ',
        tableHead: ['ނަންބަރު', 'ތަފްޞީލު', 'ޢަދަދު', 'ޔުނިޓް', 'ޔުނިޓް އަގު', 'ޑިސްކައުންޓް', 'ޖުމްލަ'],
        noItems: 'އައިޓަމެއް ނެތް',
        bankHeader: 'ބޭންކް އަދި ފައިސާ ދެއްކުމުގެ މަޢުލޫމާތު',
        bank: 'ބޭންކް',
        accountName: 'އެކައުންޓް ނަން',
        accountNo: 'އެކައުންޓް ނަންބަރު',
        branch: 'ބްރާންޗް',
        subtotal: 'ސަބްޓޯޓަލް:',
        discount: 'ޑިސްކައުންޓް:',
        additionalCharges: 'އިތުރު ޚަރަދު:',
        grandTotal: 'ޖުމްލަ އަގު:',
        amountPaid: 'ދެއްކި ފައިސާ:',
        balanceDue: 'ބާކީ ދައްކަންޖެހޭ:',
        notes: 'ނޯޓްސް',
        terms: 'ޝަރުޠުތައް',
        authSig: 'ހުއްދަ ލިބިފައިވާ ސޮއި',
        thankYou: 'ވިޔަފާރި ކުރެއްވީތީ ޝުކުރިއްޔާ!',
        pageOf: (i: number, total: number) => `ޞަފްޙާ ${i} / ${total}`,
      }
    : {
        docTitle: kind,
        regNo: 'Reg. No',
        taxRegNo: 'Tax Reg. No',
        tel: 'Tel',
        email: 'Email',
        web: 'Web',
        issueDate: isInvoice ? 'Invoice Date:' : 'Estimate Date:',
        dueDate: isInvoice ? 'Due Date:' : 'Valid Until:',
        refPo: 'Reference / PO:',
        fromEst: 'From Estimate:',
        status: 'Status:',
        customerHeading: isInvoice ? 'BILL TO' : 'PREPARED FOR',
        tableHead: ['No.', 'Description', 'Qty', 'Unit', 'Unit Price', 'Discount', 'Total'],
        noItems: 'No items',
        bankHeader: 'PAYMENT & BANK DETAILS',
        bank: 'Bank',
        accountName: 'Account Name',
        accountNo: 'Account Number',
        branch: 'Branch',
        subtotal: 'Subtotal:',
        discount: 'Discount:',
        additionalCharges: 'Additional Charges:',
        grandTotal: 'Grand Total:',
        amountPaid: 'Amount Paid:',
        balanceDue: 'Balance Due:',
        notes: 'NOTES',
        terms: 'TERMS & CONDITIONS',
        authSig: 'Authorized Signature',
        thankYou: 'Thank you for your business!',
        pageOf: (i: number, total: number) => `Page ${i} of ${total}`,
      };

  // Top theme accent bar
  if (theme.headerStyle === 'top-stripe' || theme.headerStyle === 'framed-band') {
    pdf.setFillColor(theme.primaryRgb[0], theme.primaryRgb[1], theme.primaryRgb[2]);
    pdf.rect(0, 0, pageWidth, theme.headerStyle === 'framed-band' ? 5 : 3.5, 'F');
    if (theme.headerStyle === 'top-stripe') {
      pdf.setFillColor(theme.accentRgb[0], theme.accentRgb[1], theme.accentRgb[2]);
      pdf.rect(pageWidth * 0.55, 0, pageWidth * 0.45, 3.5, 'F');
    }
  }

  // Header band
  let y = 15;
  let logoDrawH = 0;
  if (logo) {
    const maxLogoW = 72;
    const maxLogoH = 26;
    const ratio = Math.min(maxLogoW / logo.width, maxLogoH / logo.height);
    const drawW = logo.width * ratio;
    const drawH = logo.height * ratio;
    logoDrawH = drawH;
    pdf.addImage(logo.dataUrl, 'PNG', margin, y, drawW, drawH);
  }

  // Right side document title & metadata
  drawSmartText(pdf, lbl.docTitle, pageWidth - margin, y + 7, {
    fontSizePt: 20,
    color: theme.primaryRgb,
    bold: true,
    align: 'right',
  });

  drawSmartText(pdf, docNumber, pageWidth - margin, y + 13, {
    fontSizePt: 10,
    color: theme.accentRgb,
    bold: true,
    align: 'right',
  });

  // Company details on left below logo
  let companyY = y + (logo ? logoDrawH + 4 : 4);
  companyY += drawSmartText(pdf, settings.company_name || 'Boli', margin, companyY, {
    fontSizePt: 11,
    color: [15, 23, 42],
    bold: true,
    lineHeightMm: 4.5,
  });

  const infoColor: [number, number, number] = [71, 85, 105];
  if (settings.slogan) {
    companyY += drawSmartText(pdf, settings.slogan, margin, companyY, {
      fontSizePt: 8.5,
      color: infoColor,
      maxWidthMm: 95,
      lineHeightMm: 4,
    });
  }
  if (settings.registration_number) {
    companyY += drawSmartText(pdf, `${lbl.regNo}: ${settings.registration_number}`, margin, companyY, {
      fontSizePt: 8.5,
      color: infoColor,
      lineHeightMm: 4,
    });
  }
  if (settings.tax_registration_number) {
    companyY += drawSmartText(
      pdf,
      `${lbl.taxRegNo}: ${settings.tax_registration_number}`,
      margin,
      companyY,
      { fontSizePt: 8.5, color: infoColor, lineHeightMm: 4 }
    );
  }
  if (settings.address) {
    companyY += drawSmartText(pdf, settings.address, margin, companyY, {
      fontSizePt: 8.5,
      color: infoColor,
      maxWidthMm: 95,
      lineHeightMm: 4,
    });
  }
  if (settings.contact_number) {
    companyY += drawSmartText(pdf, `${lbl.tel}: ${settings.contact_number}`, margin, companyY, {
      fontSizePt: 8.5,
      color: infoColor,
      lineHeightMm: 4,
    });
  }
  if (settings.email) {
    companyY += drawSmartText(pdf, `${lbl.email}: ${settings.email}`, margin, companyY, {
      fontSizePt: 8.5,
      color: infoColor,
      lineHeightMm: 4,
    });
  }
  if (settings.website) {
    companyY += drawSmartText(pdf, `${lbl.web}: ${settings.website}`, margin, companyY, {
      fontSizePt: 8.5,
      color: infoColor,
      lineHeightMm: 4,
    });
  }

  // Document dates & status on right
  let metaY = y + 20;
  const rawStatus = isInvoice ? invoice!.payment_status : estimate!.status;
  const statusVal = isDv ? DV_STATUS_MAP[rawStatus] || rawStatus : rawStatus;
  const metaRows: Array<[string, string]> = [
    [lbl.issueDate, formatDisplayDate(issueDate)],
    [lbl.dueDate, formatDisplayDate(dueDate)],
  ];
  if (isInvoice && invoice!.reference_po) {
    metaRows.push([lbl.refPo, invoice!.reference_po]);
  }
  if (isInvoice && invoice!.source_estimate_number) {
    metaRows.push([lbl.fromEst, invoice!.source_estimate_number]);
  }
  metaRows.push([lbl.status, statusVal]);

  metaRows.forEach(([label, val]) => {
    drawSmartText(pdf, label, pageWidth - margin - 42, metaY, {
      fontSizePt: 8.5,
      color: [100, 116, 139],
      align: 'right',
    });
    drawSmartText(pdf, val, pageWidth - margin, metaY, {
      fontSizePt: 8.5,
      color: [15, 23, 42],
      bold: true,
      align: 'right',
    });
    metaY += 4.6;
  });

  // Divider line
  y = Math.max(companyY, metaY) + 4;
  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.4);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 6;

  // Bill To / Customer Section
  y += drawSmartText(pdf, lbl.customerHeading, margin, y, {
    fontSizePt: 8.5,
    color: [100, 116, 139],
    bold: true,
    lineHeightMm: 4.5,
  });
  y += drawSmartText(pdf, docData.customer_name || 'Customer', margin, y, {
    fontSizePt: 10.5,
    color: [15, 23, 42],
    bold: true,
    lineHeightMm: 4.5,
  });

  if (docData.customer_reg_no) {
    y += drawSmartText(pdf, `${lbl.regNo}: ${docData.customer_reg_no}`, margin, y, {
      fontSizePt: 8.5,
      color: infoColor,
      lineHeightMm: 4,
    });
  }
  if (docData.customer_address) {
    y += drawSmartText(pdf, docData.customer_address, margin, y, {
      fontSizePt: 8.5,
      color: infoColor,
      maxWidthMm: 110,
      lineHeightMm: 4,
    });
  }
  const contactParts = [
    docData.customer_contact ? `${lbl.tel}: ${docData.customer_contact}` : '',
    docData.customer_email ? `${lbl.email}: ${docData.customer_email}` : '',
  ].filter(Boolean);
  if (contactParts.length > 0) {
    y += drawSmartText(pdf, contactParts.join('  |  '), margin, y, {
      fontSizePt: 8.5,
      color: infoColor,
      lineHeightMm: 4,
    });
  }

  y += 4;

  // Items Table (widths sum strictly to 180mm so zero horizontal overflow)
  const currency = docData.currency || settings.default_currency || 'MVR';
  const tableRows = docData.items.map((item, index) => [
    String(index + 1),
    item.description,
    String(item.quantity),
    item.unit || 'Unit',
    formatMoney(item.unit_price, currency),
    item.discount > 0 ? formatMoney(item.discount, currency) : '—',
    formatMoney(item.line_total, currency),
  ]);

  const finalBody =
    tableRows.length > 0 ? tableRows : [['1', lbl.noItems, '0', '—', '0.00', '—', '0.00']];
  const colWidths = { 0: 9, 1: 54, 2: 12, 3: 15, 4: 30, 5: 27, 6: 33 };
  const colAligns: Record<number, 'left' | 'right' | 'center'> = {
    0: 'center',
    1: 'left',
    2: 'right',
    3: 'center',
    4: 'right',
    5: 'right',
    6: 'right',
  };

  const headTextRgb: [number, number, number] = theme.solidTableHead
    ? [255, 255, 255]
    : theme.primaryRgb;

  const thaanaHooks = createThaanaTableHooks({
    head: [lbl.tableHead],
    body: finalBody,
    headColor: headTextRgb,
    bodyColor: [15, 23, 42],
    headFontSizePt: 8.5,
    bodyFontSizePt: 8.5,
    colWidthsMm: colWidths,
    colAligns,
  });

  autoTable(pdf, {
    startY: y,
    margin: { top: 20, right: margin, bottom: 22, left: margin },
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    head: [lbl.tableHead],
    body: finalBody,
    theme: theme.solidTableHead ? 'grid' : 'plain',
    headStyles: {
      fillColor: theme.solidTableHead ? theme.primaryRgb : theme.surfaceRgb,
      textColor: headTextRgb,
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'left',
      cellPadding: { top: 2.6, right: 2, bottom: 2.6, left: 2 },
    },
    bodyStyles: {
      fontSize: 8.5,
      textColor: [15, 23, 42],
      cellPadding: { top: 2.5, right: 2, bottom: 2.5, left: 2 },
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    alternateRowStyles: {
      fillColor: theme.altRowRgb,
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 54, halign: 'left' },
      2: { cellWidth: 12, halign: 'right' },
      3: { cellWidth: 15, halign: 'center' },
      4: { cellWidth: 30, halign: 'right' },
      5: { cellWidth: 27, halign: 'right' },
      6: { cellWidth: 33, halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.section === 'head') {
        if (data.column.index === 0 || data.column.index === 3) {
          data.cell.styles.halign = 'center';
        } else if (data.column.index === 2 || data.column.index >= 4) {
          data.cell.styles.halign = 'right';
        }
      }
      thaanaHooks.onParseCell(data);
    },
    didDrawCell: thaanaHooks.onDrawCell,
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let finalY = ((pdf as any).lastAutoTable?.finalY || y + 20) + 6;

  // Check page space for summary + payment details + signature
  if (finalY > pageHeight - 85) {
    pdf.addPage();
    finalY = 20;
  }

  // Left column: Bank / Payment Details (Invoices only, if configured)
  const hasBankInfo =
    settings.bank_name ||
    settings.bank_account_name ||
    settings.bank_account_number ||
    settings.bank_branch ||
    settings.payment_instructions;

  let leftBlockY = finalY;
  if (isInvoice && hasBankInfo) {
    leftBlockY += drawSmartText(pdf, lbl.bankHeader, margin, leftBlockY, {
      fontSizePt: 8.5,
      color: theme.primaryRgb,
      bold: true,
      lineHeightMm: 4.5,
    });

    const bankColor: [number, number, number] = [51, 65, 85];
    if (settings.bank_name) {
      leftBlockY += drawSmartText(pdf, `${lbl.bank}: ${settings.bank_name}`, margin, leftBlockY, {
        fontSizePt: 8.5,
        color: bankColor,
        lineHeightMm: 4,
      });
    }
    if (settings.bank_account_name) {
      leftBlockY += drawSmartText(
        pdf,
        `${lbl.accountName}: ${settings.bank_account_name}`,
        margin,
        leftBlockY,
        { fontSizePt: 8.5, color: bankColor, lineHeightMm: 4 }
      );
    }
    if (settings.bank_account_number) {
      leftBlockY += drawSmartText(
        pdf,
        `${lbl.accountNo}: ${settings.bank_account_number}`,
        margin,
        leftBlockY,
        { fontSizePt: 8.5, color: bankColor, lineHeightMm: 4 }
      );
    }
    if (settings.bank_branch) {
      leftBlockY += drawSmartText(
        pdf,
        `${lbl.branch}: ${settings.bank_branch}`,
        margin,
        leftBlockY,
        { fontSizePt: 8.5, color: bankColor, lineHeightMm: 4 }
      );
    }
    if (settings.payment_instructions) {
      leftBlockY += drawSmartText(pdf, settings.payment_instructions, margin, leftBlockY, {
        fontSizePt: 8.5,
        color: bankColor,
        maxWidthMm: 95,
        lineHeightMm: 4,
      });
    }
  }

  // Right column: Financial Summary
  let rightY = finalY;
  const labelX = pageWidth - margin - 48;
  const valX = pageWidth - margin;

  const drawSummaryRow = (label: string, val: string, bold = false, accent = false) => {
    const labelColor: [number, number, number] = accent ? theme.primaryRgb : [71, 85, 105];
    const valColor: [number, number, number] = accent ? theme.primaryRgb : [15, 23, 42];
    const fSize = bold ? 9.5 : 8.5;
    drawSmartText(pdf, label, labelX, rightY, {
      fontSizePt: fSize,
      color: labelColor,
      bold,
      align: 'right',
    });
    drawSmartText(pdf, val, valX, rightY, {
      fontSizePt: fSize,
      color: valColor,
      bold,
      align: 'right',
    });
    rightY += bold ? 5.5 : 4.6;
  };

  drawSummaryRow(lbl.subtotal, formatMoney(docData.subtotal, currency));
  if (docData.overall_discount > 0) {
    drawSummaryRow(lbl.discount, `- ${formatMoney(docData.overall_discount, currency)}`);
  }
  if (docData.tax_enabled && docData.tax_amount > 0) {
    drawSummaryRow(
      `${settings.tax_label || 'Tax'} (${docData.tax_rate}%):`,
      formatMoney(docData.tax_amount, currency)
    );
  }
  if (docData.additional_charges > 0) {
    drawSummaryRow(lbl.additionalCharges, formatMoney(docData.additional_charges, currency));
  }

  pdf.setDrawColor(203, 213, 225);
  pdf.line(pageWidth - margin - 72, rightY - 1.5, pageWidth - margin, rightY - 1.5);
  rightY += 2.5;
  drawSummaryRow(lbl.grandTotal, formatMoney(docData.grand_total, currency), true, true);

  if (isInvoice && invoice) {
    drawSummaryRow(lbl.amountPaid, formatMoney(invoice.amount_paid, currency));
    pdf.setFillColor(theme.surfaceRgb[0], theme.surfaceRgb[1], theme.surfaceRgb[2]);
    pdf.rect(pageWidth - margin - 82, rightY - 3.5, 82, 7, 'F');
    drawSummaryRow(lbl.balanceDue, formatMoney(invoice.balance_due, currency), true, true);
  }

  // Notes, Terms, Signature
  let bottomY = Math.max(leftBlockY, rightY) + 8;
  if (bottomY > pageHeight - 45) {
    pdf.addPage();
    bottomY = 20;
  }

  if (docData.notes) {
    bottomY += drawSmartText(pdf, lbl.notes, margin, bottomY, {
      fontSizePt: 8.5,
      color: [15, 39, 68],
      bold: true,
      lineHeightMm: 4,
    });
    bottomY +=
      drawSmartText(pdf, docData.notes, margin, bottomY, {
        fontSizePt: 8.5,
        color: infoColor,
        maxWidthMm: contentWidth,
        lineHeightMm: 4,
      }) + 3;
  }

  if (docData.terms) {
    bottomY += drawSmartText(pdf, lbl.terms, margin, bottomY, {
      fontSizePt: 8.5,
      color: [15, 39, 68],
      bold: true,
      lineHeightMm: 4,
    });
    bottomY +=
      drawSmartText(pdf, docData.terms, margin, bottomY, {
        fontSizePt: 8.5,
        color: infoColor,
        maxWidthMm: contentWidth,
        lineHeightMm: 4,
      }) + 6;
  }

  const minSpaceForSignature = isInvoice && seal ? 54 : 32;
  if (bottomY > pageHeight - minSpaceForSignature) {
    pdf.addPage();
    bottomY = 25;
  }

  // Signature block with optional company seal (Invoices only) & thank-you note
  const sigY =
    isInvoice && seal
      ? Math.max(bottomY + 28, pageHeight - 24)
      : Math.max(bottomY + (isInvoice ? 14 : 4), pageHeight - 36);
  if (isInvoice) {
    if (seal) {
      const maxSealSize = 25;
      const sealRatio = Math.min(maxSealSize / seal.width, maxSealSize / seal.height);
      const drawW = seal.width * sealRatio;
      const drawH = seal.height * sealRatio;
      const sealX = margin + (55 - drawW) / 2;
      const sealY = sigY - drawH - 1.5;
      pdf.addImage(seal.dataUrl, 'PNG', sealX, sealY, drawW, drawH);
    }
    pdf.setDrawColor(148, 163, 184);
    pdf.line(margin, sigY, margin + 55, sigY);
    drawSmartText(pdf, lbl.authSig, margin, sigY + 4, {
      fontSizePt: 8,
      color: [100, 116, 139],
    });
  }

  drawSmartText(pdf, lbl.thankYou, pageWidth - margin, sigY, {
    fontSizePt: 9,
    color: theme.primaryRgb,
    bold: true,
    align: 'right',
  });

  // Page numbering footer on every page
  const totalPages = pdf.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    pdf.setPage(i);
    drawSmartText(
      pdf,
      `${settings.company_name || 'Boli'}  ·  ${docNumber}`,
      margin,
      pageHeight - 10,
      { fontSizePt: 7.5, color: [148, 163, 184] }
    );
    drawSmartText(pdf, lbl.pageOf(i, totalPages), pageWidth - margin, pageHeight - 10, {
      fontSizePt: 7.5,
      color: [148, 163, 184],
      align: 'right',
    });
  }

  const blob = pdf.output('blob');
  return { blob, filename, pdf };
}

export async function generateFinancialReportPdf(params: {
  settings: CompanySettings;
  dateRangeLabel: string;
  totalInvoiced: number;
  totalReceived: number;
  totalOutstanding: number;
  overdueCount: number;
  conversionRate: number;
  monthlyRows: Array<{ month: string; invoiced: number; received: number; outstanding: number }>;
  customerRows: Array<{ customer: string; invoices: number; invoiced: number; paid: number; balance: number }>;
  lang?: AppLanguage;
}): Promise<{ blob: Blob; filename: string }> {
  const isDv = params.lang === 'dv';
  await ensureThaanaFontLoaded();

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const margin = 15;
  const pageWidth = 210;
  const currency = params.settings.default_currency || 'MVR';
  const companyName = params.settings.company_name || 'Boli';

  const lbl = isDv
    ? {
        title: `${companyName} — މާލީ ރިޕޯޓް`,
        period: `މުއްދަތު: ${params.dateRangeLabel}  ·  ތައްޔާރުކުރެވުނީ ${new Date().toLocaleDateString('en-GB')}`,
        kpiHead: ['ޖުމްލަ އިންވޮއިސް', 'ލިބުނު ފައިސާ', 'ބާކީ', 'މުއްދަތު ހަމަވި', 'ބަދަލުވި ނިސްބަތް'],
        monthlyTitle: 'މަހުން މަހަށް އާމްދަނީ އަދި ލިބުނު ފައިސާ',
        monthlyHead: ['މަސް', 'އިންވޮއިސް', 'ލިބުނު ފައިސާ', 'ބާކީ'],
        customerTitle: 'ކަސްޓަމަރުންގެ ވިޔަފާރި ތަފްޞީލު',
        customerHead: ['ކަސްޓަމަރު', 'އިންވޮއިސް', 'ޖުމްލަ އިންވޮއިސް', 'ދެއްކި', 'ބާކީ'],
        footer: `${companyName} މާލީ ރިޕޯޓް`,
        pageOf: (i: number, total: number) => `ޞަފްޙާ ${i} / ${total}`,
      }
    : {
        title: `${companyName} — Financial Report`,
        period: `Period: ${params.dateRangeLabel}  ·  Generated ${new Date().toLocaleDateString('en-GB')}`,
        kpiHead: ['Total Invoiced', 'Payments Received', 'Outstanding Balance', 'Overdue Invoices', 'Estimate Conversion'],
        monthlyTitle: 'Monthly Revenue & Collection Summary',
        monthlyHead: ['Month', 'Invoiced', 'Payments Received', 'Outstanding'],
        customerTitle: 'Customer Sales Breakdown',
        customerHead: ['Customer', 'Invoices', 'Total Invoiced', 'Paid', 'Outstanding'],
        footer: `${companyName} Financial Report`,
        pageOf: (i: number, total: number) => `Page ${i} of ${total}`,
      };

  drawSmartText(pdf, lbl.title, margin, 18, {
    fontSizePt: 16,
    color: [11, 60, 93],
    bold: true,
  });

  drawSmartText(pdf, lbl.period, margin, 24, {
    fontSizePt: 9,
    color: [100, 116, 139],
  });

  const kpiBody = [[
    formatMoney(params.totalInvoiced, currency),
    formatMoney(params.totalReceived, currency),
    formatMoney(params.totalOutstanding, currency),
    String(params.overdueCount),
    `${params.conversionRate.toFixed(1)}%`,
  ]];
  const kpiHooks = createThaanaTableHooks({
    head: [lbl.kpiHead],
    body: kpiBody,
    headColor: [255, 255, 255],
    bodyColor: [15, 23, 42],
    headFontSizePt: 8.5,
    bodyFontSizePt: 9,
  });

  autoTable(pdf, {
    startY: 30,
    margin: { left: margin, right: margin },
    head: [lbl.kpiHead],
    body: kpiBody,
    headStyles: { fillColor: [11, 60, 93], fontSize: 8.5 },
    bodyStyles: { fontSize: 9, fontStyle: 'bold' },
    didParseCell: kpiHooks.onParseCell,
    didDrawCell: kpiHooks.onDrawCell,
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let y = ((pdf as any).lastAutoTable?.finalY || 48) + 8;

  drawSmartText(pdf, lbl.monthlyTitle, margin, y, {
    fontSizePt: 11,
    color: [15, 23, 42],
    bold: true,
  });

  const monthlyBody = params.monthlyRows.map((r) => [
    r.month,
    formatMoney(r.invoiced, currency),
    formatMoney(r.received, currency),
    formatMoney(r.outstanding, currency),
  ]);
  const monthlyHooks = createThaanaTableHooks({
    head: [lbl.monthlyHead],
    body: monthlyBody,
    headColor: [255, 255, 255],
    bodyColor: [15, 23, 42],
    headFontSizePt: 8.5,
    bodyFontSizePt: 8.5,
    colAligns: { 0: 'left', 1: 'right', 2: 'right', 3: 'right' },
  });

  autoTable(pdf, {
    startY: y + 3,
    margin: { left: margin, right: margin },
    showHead: 'everyPage',
    head: [lbl.monthlyHead],
    body: monthlyBody,
    headStyles: { fillColor: [11, 60, 93], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
    },
    didParseCell: monthlyHooks.onParseCell,
    didDrawCell: monthlyHooks.onDrawCell,
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((pdf as any).lastAutoTable?.finalY || y + 30) + 8;
  drawSmartText(pdf, lbl.customerTitle, margin, y, {
    fontSizePt: 11,
    color: [15, 23, 42],
    bold: true,
  });

  const customerBody = params.customerRows.map((c) => [
    c.customer,
    String(c.invoices),
    formatMoney(c.invoiced, currency),
    formatMoney(c.paid, currency),
    formatMoney(c.balance, currency),
  ]);
  const customerHooks = createThaanaTableHooks({
    head: [lbl.customerHead],
    body: customerBody,
    headColor: [255, 255, 255],
    bodyColor: [15, 23, 42],
    headFontSizePt: 8.5,
    bodyFontSizePt: 8.5,
    colAligns: { 0: 'left', 1: 'right', 2: 'right', 3: 'right', 4: 'right' },
  });

  autoTable(pdf, {
    startY: y + 3,
    margin: { left: margin, right: margin },
    showHead: 'everyPage',
    head: [lbl.customerHead],
    body: customerBody,
    headStyles: { fillColor: [11, 60, 93], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
    },
    didParseCell: customerHooks.onParseCell,
    didDrawCell: customerHooks.onDrawCell,
  });

  const totalPages = pdf.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    pdf.setPage(i);
    drawSmartText(pdf, lbl.footer, margin, 287, {
      fontSizePt: 7.5,
      color: [148, 163, 184],
    });
    drawSmartText(pdf, lbl.pageOf(i, totalPages), pageWidth - margin, 287, {
      fontSizePt: 7.5,
      color: [148, 163, 184],
      align: 'right',
    });
  }

  return {
    blob: pdf.output('blob'),
    filename: `Boli-Financial-Report-${new Date().toISOString().slice(0, 10)}.pdf`,
  };
}

export async function generatePaymentReceiptPdf(
  invoice: Invoice,
  payment: InvoicePayment,
  settings: CompanySettings,
  lang: AppLanguage = 'en'
): Promise<{ blob: Blob; filename: string }> {
  const isDv = lang === 'dv';
  await ensureThaanaFontLoaded();

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const margin = 15;
  const currency = invoice.currency || settings.default_currency || 'MVR';
  const companyName = settings.company_name || 'Boli';
  const safeCompanySlug = companyName
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9-]/g, '');
  const receiptNumber = `RCP-${payment.payment_id.slice(0, 8).toUpperCase()}`;
  const filename = `${safeCompanySlug || 'Boli'}-Receipt-${invoice.invoice_number}-${payment.payment_date}.pdf`;

  const [logo, seal] = await Promise.all([
    loadLogoAsPng(settings.logo_data_url || DEFAULT_BOLI_LOGO),
    settings.seal_data_url ? loadLogoAsPng(settings.seal_data_url) : Promise.resolve(null),
  ]);

  const lbl = isDv
    ? {
        title: 'ފައިސާގެ ރަސީދު',
        regNo: 'ރަޖިސްޓްރީ ނަންބަރު',
        tel: 'ފޯނު',
        email: 'އީމެއިލް',
        payDate: 'ފައިސާ ދެއްކި ތާރީޚު:',
        invNo: 'އިންވޮއިސް ނަންބަރު:',
        payMethod: 'ފައިސާ ދެއްކި ގޮތް:',
        reference: 'ރެފަރެންސް:',
        receivedFrom: 'ފައިސާ ލިބުނީ',
        tableHead: ['ތަފްޞީލު', 'އިންވޮއިސް ޖުމްލަ', 'ދެއްކި ފައިސާ', 'ބާކީ'],
        payDesc: `އިންވޮއިސް ${invoice.invoice_number} ގެ ފައިސާ${payment.notes ? ` (${payment.notes})` : ''}`,
        authSig: 'ހުއްދަ ލިބިފައިވާ ސޮއި',
        thankYou: 'ފައިސާ ދެއްކެވީތީ ޝުކުރިއްޔާ!',
      }
    : {
        title: 'PAYMENT RECEIPT',
        regNo: 'Reg. No',
        tel: 'Tel',
        email: 'Email',
        payDate: 'Payment Date:',
        invNo: 'Invoice Number:',
        payMethod: 'Payment Method:',
        reference: 'Reference:',
        receivedFrom: 'RECEIVED FROM',
        tableHead: ['Description', 'Invoice Total', 'Amount Received', 'Remaining Balance'],
        payDesc: `Payment for Invoice ${invoice.invoice_number}${payment.notes ? ` (${payment.notes})` : ''}`,
        authSig: 'Authorized Signature',
        thankYou: 'Thank you for your payment!',
      };

  let y = 15;
  let receiptLogoDrawH = 0;
  if (logo) {
    const ratio = Math.min(72 / logo.width, 26 / logo.height);
    const drawW = logo.width * ratio;
    const drawH = logo.height * ratio;
    receiptLogoDrawH = drawH;
    pdf.addImage(logo.dataUrl, 'PNG', margin, y, drawW, drawH);
  }

  drawSmartText(pdf, lbl.title, pageWidth - margin, y + 7, {
    fontSizePt: 19,
    color: [11, 60, 93],
    bold: true,
    align: 'right',
  });

  drawSmartText(pdf, receiptNumber, pageWidth - margin, y + 13, {
    fontSizePt: 10,
    color: [31, 181, 176],
    bold: true,
    align: 'right',
  });

  let companyY = y + (logo ? receiptLogoDrawH + 4 : 4);
  companyY += drawSmartText(pdf, companyName, margin, companyY, {
    fontSizePt: 11,
    color: [15, 23, 42],
    bold: true,
    lineHeightMm: 4.5,
  });

  const infoColor: [number, number, number] = [71, 85, 105];
  if (settings.registration_number) {
    companyY += drawSmartText(pdf, `${lbl.regNo}: ${settings.registration_number}`, margin, companyY, {
      fontSizePt: 8.5,
      color: infoColor,
      lineHeightMm: 4,
    });
  }
  if (settings.address) {
    companyY += drawSmartText(pdf, settings.address, margin, companyY, {
      fontSizePt: 8.5,
      color: infoColor,
      maxWidthMm: 95,
      lineHeightMm: 4,
    });
  }
  if (settings.contact_number) {
    companyY += drawSmartText(pdf, `${lbl.tel}: ${settings.contact_number}`, margin, companyY, {
      fontSizePt: 8.5,
      color: infoColor,
      lineHeightMm: 4,
    });
  }

  let metaY = y + 20;
  const methodVal = isDv ? DV_METHOD_MAP[payment.method] || payment.method : payment.method;
  const metaRows: Array<[string, string]> = [
    [lbl.payDate, formatDisplayDate(payment.payment_date)],
    [lbl.invNo, invoice.invoice_number],
    [lbl.payMethod, methodVal],
  ];
  if (payment.reference) {
    metaRows.push([lbl.reference, payment.reference]);
  }
  metaRows.forEach(([label, val]) => {
    drawSmartText(pdf, label, pageWidth - margin - 45, metaY, {
      fontSizePt: 8.5,
      color: [100, 116, 139],
      align: 'right',
    });
    drawSmartText(pdf, val, pageWidth - margin, metaY, {
      fontSizePt: 8.5,
      color: [15, 23, 42],
      bold: true,
      align: 'right',
    });
    metaY += 4.6;
  });

  y = Math.max(companyY, metaY) + 6;
  pdf.setDrawColor(226, 232, 240);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 8;

  y += drawSmartText(pdf, lbl.receivedFrom, margin, y, {
    fontSizePt: 8.5,
    color: [100, 116, 139],
    bold: true,
    lineHeightMm: 5,
  });
  y += drawSmartText(pdf, invoice.customer_name || 'Customer', margin, y, {
    fontSizePt: 11,
    color: [15, 23, 42],
    bold: true,
    lineHeightMm: 4.5,
  });

  if (invoice.customer_address) {
    y += drawSmartText(pdf, invoice.customer_address, margin, y, {
      fontSizePt: 8.5,
      color: infoColor,
      maxWidthMm: 120,
      lineHeightMm: 4,
    });
  }
  const contactLine = [
    invoice.customer_contact ? `${lbl.tel}: ${invoice.customer_contact}` : '',
    invoice.customer_email ? `${lbl.email}: ${invoice.customer_email}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  if (contactLine) {
    y +=
      drawSmartText(pdf, contactLine, margin, y, {
        fontSizePt: 8.5,
        color: infoColor,
        lineHeightMm: 4,
      }) + 2;
  } else {
    y += 4;
  }

  const receiptBody = [[
    lbl.payDesc,
    formatMoney(invoice.grand_total, currency),
    formatMoney(payment.amount, currency),
    formatMoney(invoice.balance_due, currency),
  ]];
  const receiptHooks = createThaanaTableHooks({
    head: [lbl.tableHead],
    body: receiptBody,
    headColor: [255, 255, 255],
    bodyColor: [15, 23, 42],
    headFontSizePt: 8.5,
    bodyFontSizePt: 9,
    colAligns: { 0: 'left', 1: 'right', 2: 'right', 3: 'right' },
  });

  autoTable(pdf, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [lbl.tableHead],
    body: receiptBody,
    headStyles: { fillColor: [11, 60, 93], fontSize: 8.5 },
    bodyStyles: { fontSize: 9 },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right', fontStyle: 'bold' },
      3: { halign: 'right' },
    },
    didParseCell: receiptHooks.onParseCell,
    didDrawCell: receiptHooks.onDrawCell,
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tableEndY = (pdf as any).lastAutoTable?.finalY || y + 25;
  const finalY = tableEndY + (seal ? 34 : 18);
  if (seal) {
    const maxSealSize = 25;
    const sealRatio = Math.min(maxSealSize / seal.width, maxSealSize / seal.height);
    const drawW = seal.width * sealRatio;
    const drawH = seal.height * sealRatio;
    const sealX = margin + (55 - drawW) / 2;
    const sealY = finalY - drawH - 1.5;
    pdf.addImage(seal.dataUrl, 'PNG', sealX, sealY, drawW, drawH);
  }
  pdf.setDrawColor(148, 163, 184);
  pdf.line(margin, finalY, margin + 55, finalY);
  drawSmartText(pdf, lbl.authSig, margin, finalY + 4, {
    fontSizePt: 8,
    color: [100, 116, 139],
  });

  drawSmartText(pdf, lbl.thankYou, pageWidth - margin, finalY, {
    fontSizePt: 9,
    color: [11, 60, 93],
    bold: true,
    align: 'right',
  });

  return { blob: pdf.output('blob'), filename };
}
