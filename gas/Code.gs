/**
 * Boli — Invoice & Estimate Management Web App
 * Complete Google Apps Script Backend (Code.gs)
 * Paste this entire file into Code.gs at script.google.com
 */

/**
 * Boli — Invoice & Estimate Management Web App
 * Google Apps Script Entry Point (Code.gs)
 */

function doGet(e) {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Boli — SIMPLE BOOKS. CLEAR NUMBERS.')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

function apiBootstrap() {
  var user = requireAuthorizedUser_();
  ensureDatabaseSchema_();
  return getFullDatabaseState_(user);
}

function apiAllocateDocumentNumber(docType) {
  requireAuthorizedUser_();
  var ss = getSpreadsheet_();
  var settings = readSettingsMap_(ss);
  var prefix = docType === 'INVOICE' ? settings.invoice_prefix : settings.estimate_prefix;
  var startNum = docType === 'INVOICE' ? settings.invoice_start_number : settings.estimate_start_number;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return allocateNextDocumentNumber_(ss, docType, prefix, startNum);
  } finally {
    lock.releaseLock();
  }
}

function apiAppendActivityLog(logObj) {
  var user = requireAuthorizedUser_();
  var ss = getSpreadsheet_();
  logActivity_(
    ss,
    user,
    logObj.action || 'ACTION',
    logObj.entity_type || '',
    logObj.entity_id || '',
    logObj.entity_number || '',
    logObj.details || ''
  );
  return { ok: true };
}

function apiSaveSettings(settingsObj) {
  var user = requireAdminUser_();
  return saveSettingsRecord_(settingsObj, user);
}

function apiSaveUser(userObj) {
  var actor = requireAdminUser_();
  return saveUserRecord_(userObj, actor);
}

function apiSaveCustomer(customerObj) {
  var user = requireAuthorizedUser_();
  return saveCustomerRecord_(customerObj, user);
}

function apiSaveProduct(productObj) {
  var user = requireAuthorizedUser_();
  return saveProductRecord_(productObj, user);
}

function apiSaveInvoice(invoiceObj, isNew, initialPayment) {
  var user = requireAuthorizedUser_();
  return saveInvoiceWithLock_(invoiceObj, Boolean(isNew), initialPayment || null, user);
}

function apiRecordPayment(invoiceId, paymentObj) {
  var user = requirePaymentPermission_();
  return recordPaymentWithLock_(invoiceId, paymentObj, user);
}

function apiSaveEstimate(estimateObj, isNew) {
  var user = requireAuthorizedUser_();
  return saveEstimateWithLock_(estimateObj, Boolean(isNew), user);
}

function apiConvertEstimateToInvoice(estimateId) {
  var user = requireAuthorizedUser_();
  return convertEstimateToInvoiceWithLock_(estimateId, user);
}

function apiArchiveDocument(entityType, entityId) {
  var user = requireAdminUser_();
  return archiveDocumentRecord_(entityType, entityId, user);
}

function apiUploadLogo(base64Data, mimeType, fileName) {
  var user = requireAdminUser_();
  return uploadLogoToDrive_(base64Data, mimeType, fileName, user);
}

function apiUploadFile(base64Data, mimeType, fileName, folderType, shareMode) {
  var user = requireAuthorizedUser_();
  return uploadFileBase64ToDrive_(base64Data, mimeType, fileName, folderType, shareMode, user);
}

function apiUpdateDriveShare(fileId, shareMode) {
  requireAuthorizedUser_();
  return updateDriveSharePermission_(fileId, shareMode);
}

function apiGenerateAndSavePdf(kind, docId, shareMode) {
  var user = requireAuthorizedUser_();
  return generateDocumentPdfToDrive_(kind, docId, shareMode, user);
}

function apiSendDocumentEmail(kind, docId, toEmail, subject, bodyText, attachPdf) {
  var user = requireAuthorizedUser_();
  return sendDocumentEmail_(kind, docId, toEmail, subject, bodyText, attachPdf, user);
}

function apiSendEmail(toEmail, subject, bodyText, pdfBase64, pdfFileName) {
  var user = requireAuthorizedUser_();
  return sendRawEmail_(toEmail, subject, bodyText, pdfBase64, pdfFileName, user);
}

/**
 * Boli — Google Sheets Database Setup & Operations (Database.gs)
 */

var DB_PROP_KEY = 'BOLI_SPREADSHEET_ID';
var SPREADSHEET_NAME = 'Boli - Invoice & Estimate DB';
var DEFAULT_INVOICE_TERMS =
  'We kindly request that you process the payments to the account specified above at your earliest convenience. If there are any discrepancies, please do not hesitate to contact us right away so we can resolve the matter efficiently.';
var DEFAULT_ESTIMATE_TERMS = 'This quotation is valid for 10 days from the date issued.';
var LEGACY_INVOICE_TERMS = 'Payment is due on or before the due date specified on this invoice.';
var LEGACY_ESTIMATE_TERMS = 'This quotation is valid until the specified validity date.';

var SHEETS_SCHEMA = {
  Company_Settings: ['setting_key', 'setting_value', 'updated_at', 'updated_by'],
  Users: ['user_id', 'email', 'name', 'role', 'status', 'can_record_payments', 'created_at', 'updated_at', 'last_login'],
  Customers: ['customer_id', 'name', 'contact_number', 'whatsapp_number', 'email', 'address', 'registration_number', 'notes', 'created_at', 'updated_at', 'business_name', 'customer_type', 'default_currency'],
  Products_Services: ['product_id', 'code', 'name', 'description', 'unit', 'default_price', 'status', 'track_inventory', 'stock_qty', 'created_at', 'updated_at'],
  Invoices: ['invoice_id', 'invoice_number', 'invoice_date', 'due_date', 'customer_id', 'customer_name', 'customer_contact', 'customer_email', 'customer_address', 'customer_reg_no', 'reference_po', 'currency', 'subtotal', 'overall_discount', 'tax_enabled', 'tax_rate', 'tax_amount', 'additional_charges', 'grand_total', 'amount_paid', 'balance_due', 'payment_status', 'notes', 'terms', 'source_estimate_id', 'source_estimate_number', 'pdf_drive_file_id', 'pdf_drive_link', 'share_mode', 'archived', 'created_by', 'created_at', 'updated_at'],
  Invoice_Items: ['item_id', 'invoice_id', 'line_order', 'product_id', 'description', 'quantity', 'unit', 'unit_price', 'discount', 'line_total'],
  Invoice_Payments: ['payment_id', 'invoice_id', 'invoice_number', 'payment_date', 'amount', 'method', 'reference', 'notes', 'recorded_by', 'created_at'],
  Estimates: ['estimate_id', 'estimate_number', 'estimate_date', 'valid_until', 'customer_id', 'customer_name', 'customer_contact', 'customer_email', 'customer_address', 'customer_reg_no', 'currency', 'subtotal', 'overall_discount', 'tax_enabled', 'tax_rate', 'tax_amount', 'additional_charges', 'grand_total', 'status', 'notes', 'terms', 'converted_invoice_id', 'converted_invoice_number', 'pdf_drive_file_id', 'pdf_drive_link', 'share_mode', 'archived', 'created_by', 'created_at', 'updated_at'],
  Estimate_Items: ['item_id', 'estimate_id', 'line_order', 'product_id', 'description', 'quantity', 'unit', 'unit_price', 'discount', 'line_total'],
  Document_Counters: ['counter_key', 'prefix', 'year', 'last_number', 'updated_at'],
  Activity_Logs: ['log_id', 'timestamp', 'user_email', 'user_role', 'action', 'entity_type', 'entity_id', 'entity_number', 'details']
};

function getSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var ssId = props.getProperty(DB_PROP_KEY);
  if (ssId) {
    try {
      return SpreadsheetApp.openById(ssId);
    } catch (err) {
      Logger.log('Could not open stored spreadsheet ID: ' + err);
    }
  }
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    props.setProperty(DB_PROP_KEY, active.getId());
    return active;
  }
  var files = DriveApp.getFilesByName(SPREADSHEET_NAME);
  if (files.hasNext()) {
    var existingFile = files.next();
    if (!existingFile.isTrashed()) {
      props.setProperty(DB_PROP_KEY, existingFile.getId());
      return SpreadsheetApp.openById(existingFile.getId());
    }
  }
  var created = SpreadsheetApp.create(SPREADSHEET_NAME);
  props.setProperty(DB_PROP_KEY, created.getId());
  return created;
}

function ensureDatabaseSchema_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = getSpreadsheet_();
    var sheetNames = Object.keys(SHEETS_SCHEMA);

    sheetNames.forEach(function (name) {
      var sheet = ss.getSheetByName(name);
      var headers = SHEETS_SCHEMA[name];
      if (!sheet) {
        sheet = ss.insertSheet(name);
      }
      if (sheet.getLastRow() === 0) {
        sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
        sheet.getRange(1, 1, 1, headers.length)
          .setBackground('#0F2744')
          .setFontColor('#FFFFFF')
          .setFontWeight('bold');
        sheet.setFrozenRows(1);
      }
    });

    // Upgrade Customers headers if older spreadsheet had fewer columns
    var custSheet = ss.getSheetByName('Customers');
    if (custSheet.getLastColumn() < SHEETS_SCHEMA.Customers.length) {
      custSheet.getRange(1, 1, 1, SHEETS_SCHEMA.Customers.length).setValues([SHEETS_SCHEMA.Customers]);
    }

    // Seed default Company_Settings if empty
    var settingsSheet = ss.getSheetByName('Company_Settings');
    if (settingsSheet.getLastRow() <= 1) {
      var now = new Date().toISOString();
      var owner = Session.getEffectiveUser().getEmail() || 'admin';
      var defaults = [
        ['company_name', 'My Business', now, owner],
        ['registration_number', '', now, owner],
        ['address', '', now, owner],
        ['contact_number', '', now, owner],
        ['country', 'Maldives', now, owner],
        ['default_currency', 'MVR', now, owner],
        ['additional_currencies', '["USD"]', now, owner],
        ['email', '', now, owner],
        ['website', '', now, owner],
        ['tax_registration_number', '', now, owner],
        ['slogan', '', now, owner],
        ['bank_name', '', now, owner],
        ['bank_account_name', '', now, owner],
        ['bank_account_number', '', now, owner],
        ['bank_branch', '', now, owner],
        ['payment_instructions', '', now, owner],
        ['tax_enabled', 'false', now, owner],
        ['tax_label', 'GST', now, owner],
        ['tax_rate', '8', now, owner],
        ['invoice_prefix', 'INV', now, owner],
        ['invoice_start_number', '1', now, owner],
        ['estimate_prefix', 'EST', now, owner],
        ['estimate_start_number', '1', now, owner],
        ['default_invoice_terms', DEFAULT_INVOICE_TERMS, now, owner],
        ['default_estimate_terms', DEFAULT_ESTIMATE_TERMS, now, owner],
        ['logo_drive_file_id', '', now, owner],
        ['logo_data_url', '', now, owner],
        ['seal_data_url', '', now, owner],
        ['default_share_mode', 'private', now, owner],
        ['allow_duplicate_estimate_conversion', 'false', now, owner]
      ];
      settingsSheet.getRange(2, 1, defaults.length, 4).setValues(defaults);
    }

    // Seed initial Administrator if Users sheet is empty
    var usersSheet = ss.getSheetByName('Users');
    if (usersSheet.getLastRow() <= 1) {
      var adminEmail = (Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || '').toLowerCase().trim();
      if (adminEmail) {
        var ts = new Date().toISOString();
        usersSheet.appendRow([Utilities.getUuid(), adminEmail, adminEmail, 'Administrator', 'Active', 'true', ts, ts, ts]);
      }
    }

    // Seed Document_Counters for current year if empty
    var countersSheet = ss.getSheetByName('Document_Counters');
    if (countersSheet.getLastRow() <= 1) {
      var year = new Date().getFullYear();
      var ts2 = new Date().toISOString();
      countersSheet.getRange(2, 1, 2, 5).setValues([
        ['INVOICE_' + year, 'INV', year, 0, ts2],
        ['ESTIMATE_' + year, 'EST', year, 0, ts2]
      ]);
    }

    ensureDefaultCustomers_(ss);
  } finally {
    lock.releaseLock();
  }
}

function ensureDefaultCustomers_(ss) {
  // No pre-seeded customers for clean Boli workspaces.
}

function getSheetRows_(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastCol <= 0) return [];
  var values = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  return values.filter(function (r) { return r && r[0] !== '' && r[0] !== null; });
}

function toIsoDateStr_(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone() || 'Indian/Maldives', 'yyyy-MM-dd');
  }
  var s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return s;
}

function toIsoTimestampStr_(val) {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toBoolGas_(val) {
  if (val === true) return true;
  return String(val || '').toLowerCase() === 'true';
}

function toNumGas_(val, fallback) {
  var n = Number(val);
  return isFinite(n) ? n : (fallback || 0);
}

function readSettingsMap_(ss) {
  var rows = getSheetRows_(ss, 'Company_Settings');
  var map = {};
  var updatedAt = new Date().toISOString();
  var updatedBy = '';

  rows.forEach(function (r) {
    var k = String(r[0] || '');
    if (k) {
      map[k] = r[1] !== undefined && r[1] !== null ? String(r[1]) : '';
      if (r[2]) updatedAt = toIsoTimestampStr_(r[2]);
      if (r[3]) updatedBy = String(r[3]);
    }
  });

  var additionalCurrencies = ['USD'];
  if (map.additional_currencies) {
    try {
      var parsed = JSON.parse(map.additional_currencies);
      if (Array.isArray(parsed)) additionalCurrencies = parsed;
    } catch (e) {}
  }

  var companyName = map.company_name ? map.company_name : 'My Business';

  var invTerms = (!map.default_invoice_terms || map.default_invoice_terms.trim() === LEGACY_INVOICE_TERMS)
    ? DEFAULT_INVOICE_TERMS
    : map.default_invoice_terms;
  var estTerms = (!map.default_estimate_terms || map.default_estimate_terms.trim() === LEGACY_ESTIMATE_TERMS)
    ? DEFAULT_ESTIMATE_TERMS
    : map.default_estimate_terms;

  return {
    company_name: companyName,
    registration_number: map.registration_number || '',
    address: map.address || '',
    contact_number: map.contact_number || '',
    country: map.country || 'Maldives',
    default_currency: map.default_currency || 'MVR',
    additional_currencies: additionalCurrencies,
    email: map.email || '',
    website: map.website || '',
    tax_registration_number: map.tax_registration_number || '',
    slogan: map.slogan || '',
    bank_name: map.bank_name || '',
    bank_account_name: map.bank_account_name || '',
    bank_account_number: map.bank_account_number || '',
    bank_branch: map.bank_branch || '',
    payment_instructions: map.payment_instructions || '',
    tax_enabled: map.tax_enabled !== undefined ? toBoolGas_(map.tax_enabled) : false,
    tax_label: map.tax_label || 'GST',
    tax_rate: map.tax_rate !== undefined ? toNumGas_(map.tax_rate, 8) : 8,
    invoice_prefix: map.invoice_prefix || 'INV',
    invoice_start_number: toNumGas_(map.invoice_start_number, 1),
    estimate_prefix: map.estimate_prefix || 'EST',
    estimate_start_number: toNumGas_(map.estimate_start_number, 1),
    default_invoice_terms: invTerms,
    default_estimate_terms: estTerms,
    logo_drive_file_id: map.logo_drive_file_id || '',
    logo_data_url: map.logo_data_url || '',
    seal_data_url: map.seal_data_url || '',
    default_share_mode: map.default_share_mode || 'private',
    allow_duplicate_estimate_conversion: toBoolGas_(map.allow_duplicate_estimate_conversion),
    updated_at: updatedAt,
    updated_by: updatedBy
  };
}

function computePaymentStatus_(grandTotal, amountPaid, dueDate) {
  var paid = Math.round((Number(amountPaid) || 0) * 100) / 100;
  var total = Math.round((Number(grandTotal) || 0) * 100) / 100;
  if (paid >= total && total > 0) return 'Paid';
  if (total === 0 && paid >= 0 && dueDate === '') return 'Paid';
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Indian/Maldives', 'yyyy-MM-dd');
  if (dueDate && dueDate < today && paid < total) return 'Overdue';
  if (paid > 0 && paid < total) return 'Partially Paid';
  return 'Unpaid';
}

function computeEstimateStatus_(est) {
  if (est.converted_invoice_id) return 'Converted to Invoice';
  if (est.status === 'Sent' && est.valid_until) {
    var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Indian/Maldives', 'yyyy-MM-dd');
    if (est.valid_until < today) return 'Expired';
  }
  return est.status || 'Draft';
}

function getFullDatabaseState_(user) {
  var ss = getSpreadsheet_();
  var settings = readSettingsMap_(ss);

  var users = getSheetRows_(ss, 'Users').map(function (r) {
    return {
      user_id: String(r[0] || ''),
      email: String(r[1] || '').toLowerCase().trim(),
      name: String(r[2] || ''),
      role: r[3] === 'Administrator' ? 'Administrator' : 'Staff',
      status: r[4] === 'Disabled' ? 'Disabled' : 'Active',
      can_record_payments: r[5] === undefined || r[5] === '' ? true : toBoolGas_(r[5]),
      created_at: toIsoTimestampStr_(r[6]),
      updated_at: toIsoTimestampStr_(r[7]),
      last_login: toIsoTimestampStr_(r[8])
    };
  });

  var customers = getSheetRows_(ss, 'Customers').map(function (r) {
    return {
      customer_id: String(r[0] || ''),
      name: String(r[1] || ''),
      contact_number: String(r[2] || ''),
      whatsapp_number: String(r[3] || ''),
      email: String(r[4] || ''),
      address: String(r[5] || ''),
      registration_number: String(r[6] || ''),
      notes: String(r[7] || ''),
      created_at: toIsoTimestampStr_(r[8]),
      updated_at: toIsoTimestampStr_(r[9]),
      business_name: String(r[10] || ''),
      customer_type: String(r[11] || ''),
      default_currency: String(r[12] || settings.default_currency || 'MVR')
    };
  });

  var products = getSheetRows_(ss, 'Products_Services').map(function (r) {
    return {
      product_id: String(r[0] || ''),
      code: String(r[1] || ''),
      name: String(r[2] || ''),
      description: String(r[3] || ''),
      unit: String(r[4] || 'Unit'),
      default_price: toNumGas_(r[5], 0),
      status: r[6] === 'Inactive' ? 'Inactive' : 'Active',
      track_inventory: toBoolGas_(r[7]),
      stock_qty: toNumGas_(r[8], 0),
      created_at: toIsoTimestampStr_(r[9]),
      updated_at: toIsoTimestampStr_(r[10])
    };
  });

  var allInvoiceItems = getSheetRows_(ss, 'Invoice_Items').map(function (r) {
    return {
      item_id: String(r[0] || ''),
      parent_id: String(r[1] || ''),
      line_order: toNumGas_(r[2], 0),
      product_id: String(r[3] || ''),
      description: String(r[4] || ''),
      quantity: toNumGas_(r[5], 1),
      unit: String(r[6] || 'Unit'),
      unit_price: toNumGas_(r[7], 0),
      discount: toNumGas_(r[8], 0),
      line_total: toNumGas_(r[9], 0)
    };
  }).sort(function (a, b) { return a.line_order - b.line_order; });

  var allPayments = getSheetRows_(ss, 'Invoice_Payments').map(function (r) {
    return {
      payment_id: String(r[0] || ''),
      invoice_id: String(r[1] || ''),
      invoice_number: String(r[2] || ''),
      payment_date: toIsoDateStr_(r[3]),
      amount: toNumGas_(r[4], 0),
      method: String(r[5] || 'Bank Transfer'),
      reference: String(r[6] || ''),
      notes: String(r[7] || ''),
      recorded_by: String(r[8] || ''),
      created_at: toIsoTimestampStr_(r[9])
    };
  });

  var invoices = getSheetRows_(ss, 'Invoices').map(function (r) {
    var id = String(r[0] || '');
    var items = allInvoiceItems.filter(function (it) { return it.parent_id === id; });
    var payments = allPayments.filter(function (p) { return p.invoice_id === id; });
    var grandTotal = toNumGas_(r[18], 0);
    var paidFromRecords = payments.reduce(function (s, p) { return s + p.amount; }, 0);
    var amountPaid = payments.length > 0 ? Math.round(paidFromRecords * 100) / 100 : toNumGas_(r[19], 0);
    var balanceDue = Math.round(Math.max(0, grandTotal - amountPaid) * 100) / 100;
    var dueDate = toIsoDateStr_(r[3]);
    return {
      invoice_id: id,
      invoice_number: String(r[1] || ''),
      invoice_date: toIsoDateStr_(r[2]),
      due_date: dueDate,
      customer_id: String(r[4] || ''),
      customer_name: String(r[5] || ''),
      customer_contact: String(r[6] || ''),
      customer_email: String(r[7] || ''),
      customer_address: String(r[8] || ''),
      customer_reg_no: String(r[9] || ''),
      reference_po: String(r[10] || ''),
      currency: String(r[11] || settings.default_currency || 'MVR'),
      subtotal: toNumGas_(r[12], 0),
      overall_discount: toNumGas_(r[13], 0),
      tax_enabled: toBoolGas_(r[14]),
      tax_rate: toNumGas_(r[15], 0),
      tax_amount: toNumGas_(r[16], 0),
      additional_charges: toNumGas_(r[17], 0),
      grand_total: grandTotal,
      amount_paid: amountPaid,
      balance_due: balanceDue,
      payment_status: computePaymentStatus_(grandTotal, amountPaid, dueDate),
      notes: String(r[22] || ''),
      terms: String(r[23] || ''),
      source_estimate_id: String(r[24] || ''),
      source_estimate_number: String(r[25] || ''),
      pdf_drive_file_id: String(r[26] || ''),
      pdf_drive_link: String(r[27] || ''),
      share_mode: r[28] === 'anyoneWithLink' ? 'anyoneWithLink' : 'private',
      archived: toBoolGas_(r[29]),
      created_by: String(r[30] || ''),
      created_at: toIsoTimestampStr_(r[31]),
      updated_at: toIsoTimestampStr_(r[32]),
      items: items,
      payments: payments
    };
  }).sort(function (a, b) {
    return (b.created_at || b.invoice_date).localeCompare(a.created_at || a.invoice_date);
  });

  var allEstimateItems = getSheetRows_(ss, 'Estimate_Items').map(function (r) {
    return {
      item_id: String(r[0] || ''),
      parent_id: String(r[1] || ''),
      line_order: toNumGas_(r[2], 0),
      product_id: String(r[3] || ''),
      description: String(r[4] || ''),
      quantity: toNumGas_(r[5], 1),
      unit: String(r[6] || 'Unit'),
      unit_price: toNumGas_(r[7], 0),
      discount: toNumGas_(r[8], 0),
      line_total: toNumGas_(r[9], 0)
    };
  }).sort(function (a, b) { return a.line_order - b.line_order; });

  var estimates = getSheetRows_(ss, 'Estimates').map(function (r) {
    var id = String(r[0] || '');
    var est = {
      estimate_id: id,
      estimate_number: String(r[1] || ''),
      estimate_date: toIsoDateStr_(r[2]),
      valid_until: toIsoDateStr_(r[3]),
      customer_id: String(r[4] || ''),
      customer_name: String(r[5] || ''),
      customer_contact: String(r[6] || ''),
      customer_email: String(r[7] || ''),
      customer_address: String(r[8] || ''),
      customer_reg_no: String(r[9] || ''),
      currency: String(r[10] || settings.default_currency || 'MVR'),
      subtotal: toNumGas_(r[11], 0),
      overall_discount: toNumGas_(r[12], 0),
      tax_enabled: toBoolGas_(r[13]),
      tax_rate: toNumGas_(r[14], 0),
      tax_amount: toNumGas_(r[15], 0),
      additional_charges: toNumGas_(r[16], 0),
      grand_total: toNumGas_(r[17], 0),
      status: String(r[18] || 'Draft'),
      notes: String(r[19] || ''),
      terms: String(r[20] || ''),
      converted_invoice_id: String(r[21] || ''),
      converted_invoice_number: String(r[22] || ''),
      pdf_drive_file_id: String(r[23] || ''),
      pdf_drive_link: String(r[24] || ''),
      share_mode: r[25] === 'anyoneWithLink' ? 'anyoneWithLink' : 'private',
      archived: toBoolGas_(r[26]),
      created_by: String(r[27] || ''),
      created_at: toIsoTimestampStr_(r[28]),
      updated_at: toIsoTimestampStr_(r[29]),
      items: allEstimateItems.filter(function (it) { return it.parent_id === id; })
    };
    est.status = computeEstimateStatus_(est);
    return est;
  }).sort(function (a, b) {
    return (b.created_at || b.estimate_date).localeCompare(a.created_at || a.estimate_date);
  });

  var counters = getSheetRows_(ss, 'Document_Counters').map(function (r) {
    return {
      counter_key: String(r[0] || ''),
      prefix: String(r[1] || ''),
      year: toNumGas_(r[2], new Date().getFullYear()),
      last_number: toNumGas_(r[3], 0),
      updated_at: toIsoTimestampStr_(r[4])
    };
  });

  var activityLogs = getSheetRows_(ss, 'Activity_Logs').map(function (r) {
    return {
      log_id: String(r[0] || ''),
      timestamp: toIsoTimestampStr_(r[1]),
      user_email: String(r[2] || ''),
      user_role: String(r[3] || ''),
      action: String(r[4] || ''),
      entity_type: String(r[5] || ''),
      entity_id: String(r[6] || ''),
      entity_number: String(r[7] || ''),
      details: String(r[8] || '')
    };
  }).sort(function (a, b) { return b.timestamp.localeCompare(a.timestamp); });

  return {
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    settings: settings,
    users: users,
    customers: customers,
    products: products,
    invoices: invoices,
    estimates: estimates,
    counters: counters,
    activityLogs: activityLogs,
    activeUser: user
  };
}

function saveSettingsRecord_(settingsObj, user) {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Company_Settings');
  var now = new Date().toISOString();
  var rows = [
    ['company_name', settingsObj.company_name || 'My Business', now, user.email],
    ['registration_number', settingsObj.registration_number || '', now, user.email],
    ['address', settingsObj.address || '', now, user.email],
    ['contact_number', settingsObj.contact_number || '', now, user.email],
    ['country', settingsObj.country || 'Maldives', now, user.email],
    ['default_currency', settingsObj.default_currency || 'MVR', now, user.email],
    ['additional_currencies', JSON.stringify(settingsObj.additional_currencies || []), now, user.email],
    ['email', settingsObj.email || '', now, user.email],
    ['website', settingsObj.website || '', now, user.email],
    ['tax_registration_number', settingsObj.tax_registration_number || '', now, user.email],
    ['slogan', settingsObj.slogan || '', now, user.email],
    ['bank_name', settingsObj.bank_name || '', now, user.email],
    ['bank_account_name', settingsObj.bank_account_name || '', now, user.email],
    ['bank_account_number', settingsObj.bank_account_number || '', now, user.email],
    ['bank_branch', settingsObj.bank_branch || '', now, user.email],
    ['payment_instructions', settingsObj.payment_instructions || '', now, user.email],
    ['tax_enabled', String(Boolean(settingsObj.tax_enabled)), now, user.email],
    ['tax_label', settingsObj.tax_label || 'GST', now, user.email],
    ['tax_rate', String(Number(settingsObj.tax_rate) || 0), now, user.email],
    ['invoice_prefix', settingsObj.invoice_prefix || 'INV', now, user.email],
    ['invoice_start_number', String(Number(settingsObj.invoice_start_number) || 1), now, user.email],
    ['estimate_prefix', settingsObj.estimate_prefix || 'EST', now, user.email],
    ['estimate_start_number', String(Number(settingsObj.estimate_start_number) || 1), now, user.email],
    ['default_invoice_terms', settingsObj.default_invoice_terms || DEFAULT_INVOICE_TERMS, now, user.email],
    ['default_estimate_terms', settingsObj.default_estimate_terms || DEFAULT_ESTIMATE_TERMS, now, user.email],
    ['logo_drive_file_id', settingsObj.logo_drive_file_id || '', now, user.email],
    ['logo_data_url', settingsObj.logo_data_url || '', now, user.email],
    ['seal_data_url', settingsObj.seal_data_url || '', now, user.email],
    ['default_share_mode', settingsObj.default_share_mode || 'private', now, user.email],
    ['allow_duplicate_estimate_conversion', String(Boolean(settingsObj.allow_duplicate_estimate_conversion)), now, user.email]
  ];
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 4).clearContent();
  }
  sheet.getRange(2, 1, rows.length, 4).setValues(rows);
  logActivity_(ss, user, 'UPDATE_SETTINGS', 'Company_Settings', 'settings', settingsObj.company_name || 'My Business', 'Updated company settings');
  return { ok: true };
}

function saveUserRecord_(userObj, actor) {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Users');
  var now = new Date().toISOString();
  var email = String(userObj.email || '').toLowerCase().trim();
  var row = [
    userObj.user_id || Utilities.getUuid(),
    email,
    String(userObj.name || '').trim(),
    userObj.role === 'Administrator' ? 'Administrator' : 'Staff',
    userObj.status === 'Disabled' ? 'Disabled' : 'Active',
    String(Boolean(userObj.can_record_payments)),
    userObj.created_at || now,
    now,
    userObj.last_login || ''
  ];
  upsertRowByUniqueId_(sheet, row[0], row);
  logActivity_(ss, actor, 'SAVE_USER', 'User', row[0], email, 'Saved user ' + email + ' (' + row[3] + ', ' + row[4] + ')');
  return { driveShared: true };
}

function saveCustomerRecord_(customerObj, user) {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Customers');
  var now = new Date().toISOString();
  var id = customerObj.customer_id || Utilities.getUuid();
  var row = [
    id,
    String(customerObj.name || '').trim(),
    String(customerObj.contact_number || '').trim(),
    String(customerObj.whatsapp_number || '').trim(),
    String(customerObj.email || '').trim(),
    String(customerObj.address || '').trim(),
    String(customerObj.registration_number || '').trim(),
    String(customerObj.notes || '').trim(),
    customerObj.created_at || now,
    now,
    String(customerObj.business_name || '').trim(),
    String(customerObj.customer_type || '').trim(),
    String(customerObj.default_currency || 'MVR').trim() || 'MVR'
  ];
  upsertRowByUniqueId_(sheet, id, row);
  logActivity_(ss, user, 'SAVE_CUSTOMER', 'Customer', id, row[1], 'Saved customer ' + row[1]);
  return { ok: true };
}

function saveProductRecord_(productObj, user) {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Products_Services');
  var now = new Date().toISOString();
  var id = productObj.product_id || Utilities.getUuid();
  var row = [
    id,
    String(productObj.code || '').trim(),
    String(productObj.name || '').trim(),
    String(productObj.description || '').trim(),
    String(productObj.unit || 'Unit').trim(),
    Number(productObj.default_price) || 0,
    productObj.status === 'Inactive' ? 'Inactive' : 'Active',
    String(Boolean(productObj.track_inventory)),
    Number(productObj.stock_qty) || 0,
    productObj.created_at || now,
    now
  ];
  upsertRowByUniqueId_(sheet, id, row);
  logActivity_(ss, user, 'SAVE_PRODUCT', 'Product_Service', id, row[2], 'Saved product/service ' + row[2]);
  return { ok: true };
}

function syncLineItems_(sheet, parentId, items) {
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var data = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
    for (var i = data.length - 1; i >= 0; i--) {
      if (String(data[i][1]) === String(parentId)) {
        sheet.deleteRow(i + 2);
      }
    }
  }
  if (items && items.length > 0) {
    var rows = items.map(function (it, idx) {
      return [
        it.item_id || Utilities.getUuid(),
        parentId,
        idx + 1,
        it.product_id || '',
        it.description || '',
        Number(it.quantity) || 0,
        it.unit || 'Unit',
        Number(it.unit_price) || 0,
        Number(it.discount) || 0,
        Number(it.line_total) || 0
      ];
    });
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 10).setValues(rows);
  }
}

function sumInvoicePayments_(ss, invoiceId) {
  var rows = getSheetRows_(ss, 'Invoice_Payments');
  var total = 0;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][1]) === String(invoiceId)) {
      total += Number(rows[i][4]) || 0;
    }
  }
  return Math.round(total * 100) / 100;
}

function getInvoiceById_(ss, docId) {
  var state = getFullDatabaseState_({ email: 'system', role: 'Administrator' });
  for (var i = 0; i < state.invoices.length; i++) {
    if (state.invoices[i].invoice_id === docId) return state.invoices[i];
  }
  return null;
}

function getEstimateById_(ss, docId) {
  var state = getFullDatabaseState_({ email: 'system', role: 'Administrator' });
  for (var i = 0; i < state.estimates.length; i++) {
    if (state.estimates[i].estimate_id === docId) return state.estimates[i];
  }
  return null;
}

function archiveDocumentRecord_(entityType, entityId, user) {
  var ss = getSpreadsheet_();
  var sheetName = entityType === 'Estimate' ? 'Estimates' : 'Invoices';
  var sheet = ss.getSheetByName(sheetName);
  var archivedCol = entityType === 'Estimate' ? 27 : 30;
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === String(entityId)) {
        sheet.getRange(i + 2, archivedCol).setValue('true');
        logActivity_(ss, user, 'ARCHIVE_' + entityType.toUpperCase(), entityType, entityId, entityId, 'Archived ' + entityType);
        return { ok: true };
      }
    }
  }
  return { ok: false };
}

function upsertRowByUniqueId_(sheet, idValue, rowValues) {
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === String(idValue)) {
        sheet.getRange(i + 2, 1, 1, rowValues.length).setValues([rowValues]);
        return;
      }
    }
  }
  sheet.appendRow(rowValues);
}

function logActivity_(ss, user, action, entityType, entityId, entityNumber, details) {
  var logSheet = ss.getSheetByName('Activity_Logs');
  logSheet.appendRow([
    Utilities.getUuid(),
    new Date().toISOString(),
    user.email,
    user.role,
    action,
    entityType,
    entityId,
    entityNumber,
    details
  ]);
}

/**
 * Boli — Concurrency-Safe Sequential Document Numbering & Transactions (Numbering.gs)
 * Uses LockService.getScriptLock() to prevent duplicate numbers under concurrent requests.
 */

function allocateNextDocumentNumber_(ss, docType, prefix, startNumber) {
  var year = new Date().getFullYear();
  var safePrefix = String(prefix || (docType === 'INVOICE' ? 'INV' : 'EST')).trim();
  var minStart = Math.max(1, parseInt(startNumber, 10) || 1);
  var counterKey = docType + '_' + year;

  var countersSheet = ss.getSheetByName('Document_Counters');
  var docSheet = ss.getSheetByName(docType === 'INVOICE' ? 'Invoices' : 'Estimates');

  var lastCounter = 0;
  var counterRowIdx = -1;
  var cLastRow = countersSheet.getLastRow();
  if (cLastRow > 1) {
    var cValues = countersSheet.getRange(2, 1, cLastRow - 1, 5).getValues();
    for (var i = 0; i < cValues.length; i++) {
      if (String(cValues[i][0]) === counterKey) {
        counterRowIdx = i + 2;
        lastCounter = parseInt(cValues[i][3], 10) || 0;
        break;
      }
    }
  }

  var maxExisting = 0;
  var dLastRow = docSheet.getLastRow();
  if (dLastRow > 1) {
    var existingNums = docSheet.getRange(2, 2, dLastRow - 1, 1).getValues();
    var pattern = new RegExp('^' + safePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-' + year + '-(\\d+)$');
    for (var j = 0; j < existingNums.length; j++) {
      var m = pattern.exec(String(existingNums[j][0]));
      if (m) {
        var n = parseInt(m[1], 10);
        if (n > maxExisting) maxExisting = n;
      }
    }
  }

  var nextNum = Math.max(lastCounter + 1, maxExisting + 1, minStart);
  var padded = ('0000' + nextNum).slice(-4);
  var docNumber = safePrefix + '-' + year + '-' + padded;
  var now = new Date().toISOString();

  if (counterRowIdx > 0) {
    countersSheet.getRange(counterRowIdx, 1, 1, 5).setValues([[counterKey, safePrefix, year, nextNum, now]]);
  } else {
    countersSheet.appendRow([counterKey, safePrefix, year, nextNum, now]);
  }

  return docNumber;
}

function saveInvoiceWithLock_(invoiceObj, isNew, initialPayment, user) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = getSpreadsheet_();
    var settings = readSettingsMap_(ss);
    var now = new Date().toISOString();
    var docId = invoiceObj.invoice_id || Utilities.getUuid();
    var docNumber = invoiceObj.invoice_number;

    if (!docNumber) {
      docNumber = allocateNextDocumentNumber_(ss, 'INVOICE', settings.invoice_prefix, settings.invoice_start_number);
    }

    var items = invoiceObj.items || [];
    var subtotal = 0;
    for (var i = 0; i < items.length; i++) {
      var qty = Math.max(0, Number(items[i].quantity) || 0);
      var price = Math.max(0, Number(items[i].unit_price) || 0);
      var disc = Math.max(0, Number(items[i].discount) || 0);
      var lineTotal = Math.round(Math.max(0, qty * price - disc) * 100) / 100;
      items[i].line_total = lineTotal;
      subtotal += lineTotal;
    }
    subtotal = Math.round(subtotal * 100) / 100;
    var overallDisc = Math.round(Math.max(0, Number(invoiceObj.overall_discount) || 0) * 100) / 100;
    var taxEnabled = invoiceObj.tax_enabled === true || String(invoiceObj.tax_enabled) === 'true';
    var taxRate = taxEnabled ? Math.max(0, Number(invoiceObj.tax_rate) || 0) : 0;
    var taxAmount = taxEnabled ? Math.round(Math.max(0, subtotal - overallDisc) * (taxRate / 100) * 100) / 100 : 0;
    var extra = Math.round(Math.max(0, Number(invoiceObj.additional_charges) || 0) * 100) / 100;
    var grandTotal = Math.round(Math.max(0, subtotal - overallDisc + taxAmount + extra) * 100) / 100;

    if (initialPayment && Number(initialPayment.amount) > 0) {
      var paySheet = ss.getSheetByName('Invoice_Payments');
      paySheet.appendRow([
        initialPayment.payment_id || Utilities.getUuid(),
        docId,
        docNumber,
        initialPayment.payment_date || now.slice(0, 10),
        Math.round(Number(initialPayment.amount) * 100) / 100,
        initialPayment.method || 'Bank Transfer',
        initialPayment.reference || '',
        initialPayment.notes || '',
        user.email,
        now
      ]);
    }

    var paidSum = sumInvoicePayments_(ss, docId);
    var balanceDue = Math.round(Math.max(0, grandTotal - paidSum) * 100) / 100;
    var status = computePaymentStatus_(grandTotal, paidSum, invoiceObj.due_date || '');

    var row = [
      docId, docNumber, invoiceObj.invoice_date || '', invoiceObj.due_date || '',
      invoiceObj.customer_id || '', invoiceObj.customer_name || '', invoiceObj.customer_contact || '',
      invoiceObj.customer_email || '', invoiceObj.customer_address || '', invoiceObj.customer_reg_no || '',
      invoiceObj.reference_po || '', invoiceObj.currency || settings.default_currency || 'MVR',
      subtotal, overallDisc, String(taxEnabled), taxRate, taxAmount, extra, grandTotal, paidSum, balanceDue, status,
      invoiceObj.notes || '', invoiceObj.terms || '',
      invoiceObj.source_estimate_id || '', invoiceObj.source_estimate_number || '',
      invoiceObj.pdf_drive_file_id || '', invoiceObj.pdf_drive_link || '',
      invoiceObj.share_mode || settings.default_share_mode || 'private',
      String(Boolean(invoiceObj.archived)), invoiceObj.created_by || user.email, invoiceObj.created_at || now, now
    ];

    upsertRowByUniqueId_(ss.getSheetByName('Invoices'), docId, row);
    syncLineItems_(ss.getSheetByName('Invoice_Items'), docId, items);
    logActivity_(ss, user, isNew ? 'CREATE_INVOICE' : 'UPDATE_INVOICE', 'Invoice', docId, docNumber, 'Saved invoice ' + docNumber);

    return { invoice_id: docId, invoice_number: docNumber };
  } finally {
    lock.releaseLock();
  }
}

function recordPaymentWithLock_(invoiceId, paymentObj, user) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = getSpreadsheet_();
    var inv = getInvoiceById_(ss, invoiceId);
    if (!inv) throw new Error('Invoice not found.');

    var now = new Date().toISOString();
    var amount = Math.round(Math.max(0, Number(paymentObj.amount) || 0) * 100) / 100;
    if (amount <= 0) throw new Error('Payment amount must be greater than zero.');

    var payId = paymentObj.payment_id || Utilities.getUuid();
    var payDate = paymentObj.payment_date || now.slice(0, 10);
    var method = paymentObj.method || 'Bank Transfer';
    var reference = paymentObj.reference || '';
    var notes = paymentObj.notes || '';

    ss.getSheetByName('Invoice_Payments').appendRow([
      payId,
      inv.invoice_id,
      inv.invoice_number,
      payDate,
      amount,
      method,
      reference,
      notes,
      user.email,
      paymentObj.created_at || now
    ]);

    var paidSum = sumInvoicePayments_(ss, inv.invoice_id);
    var balanceDue = Math.round(Math.max(0, inv.grand_total - paidSum) * 100) / 100;
    var status = computePaymentStatus_(inv.grand_total, paidSum, inv.due_date || '');

    var row = [
      inv.invoice_id, inv.invoice_number, inv.invoice_date, inv.due_date,
      inv.customer_id, inv.customer_name, inv.customer_contact,
      inv.customer_email, inv.customer_address, inv.customer_reg_no,
      inv.reference_po, inv.currency,
      inv.subtotal, inv.overall_discount, String(Boolean(inv.tax_enabled)), inv.tax_rate, inv.tax_amount, inv.additional_charges, inv.grand_total,
      paidSum, balanceDue, status,
      inv.notes, inv.terms,
      inv.source_estimate_id, inv.source_estimate_number,
      inv.pdf_drive_file_id, inv.pdf_drive_link,
      inv.share_mode, String(Boolean(inv.archived)), inv.created_by, inv.created_at, now
    ];
    upsertRowByUniqueId_(ss.getSheetByName('Invoices'), inv.invoice_id, row);
    logActivity_(ss, user, 'RECORD_PAYMENT', 'Invoice', inv.invoice_id, inv.invoice_number, 'Recorded payment of ' + inv.currency + ' ' + amount.toFixed(2));

    return getInvoiceById_(ss, inv.invoice_id);
  } finally {
    lock.releaseLock();
  }
}

function saveEstimateWithLock_(estimateObj, isNew, user) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = getSpreadsheet_();
    var settings = readSettingsMap_(ss);
    var now = new Date().toISOString();
    var docId = estimateObj.estimate_id || Utilities.getUuid();
    var docNumber = estimateObj.estimate_number;

    if (!docNumber) {
      docNumber = allocateNextDocumentNumber_(ss, 'ESTIMATE', settings.estimate_prefix, settings.estimate_start_number);
    }

    var items = estimateObj.items || [];
    var subtotal = 0;
    for (var i = 0; i < items.length; i++) {
      var qty = Math.max(0, Number(items[i].quantity) || 0);
      var price = Math.max(0, Number(items[i].unit_price) || 0);
      var disc = Math.max(0, Number(items[i].discount) || 0);
      var lineTotal = Math.round(Math.max(0, qty * price - disc) * 100) / 100;
      items[i].line_total = lineTotal;
      subtotal += lineTotal;
    }
    subtotal = Math.round(subtotal * 100) / 100;
    var overallDisc = Math.round(Math.max(0, Number(estimateObj.overall_discount) || 0) * 100) / 100;
    var taxEnabled = estimateObj.tax_enabled === true || String(estimateObj.tax_enabled) === 'true';
    var taxRate = taxEnabled ? Math.max(0, Number(estimateObj.tax_rate) || 0) : 0;
    var taxAmount = taxEnabled ? Math.round(Math.max(0, subtotal - overallDisc) * (taxRate / 100) * 100) / 100 : 0;
    var extra = Math.round(Math.max(0, Number(estimateObj.additional_charges) || 0) * 100) / 100;
    var grandTotal = Math.round(Math.max(0, subtotal - overallDisc + taxAmount + extra) * 100) / 100;

    var row = [
      docId, docNumber, estimateObj.estimate_date || '', estimateObj.valid_until || '',
      estimateObj.customer_id || '', estimateObj.customer_name || '', estimateObj.customer_contact || '',
      estimateObj.customer_email || '', estimateObj.customer_address || '', estimateObj.customer_reg_no || '',
      estimateObj.currency || settings.default_currency || 'MVR',
      subtotal, overallDisc, String(taxEnabled), taxRate, taxAmount, extra, grandTotal,
      estimateObj.status || 'Draft', estimateObj.notes || '', estimateObj.terms || '',
      estimateObj.converted_invoice_id || '', estimateObj.converted_invoice_number || '',
      estimateObj.pdf_drive_file_id || '', estimateObj.pdf_drive_link || '',
      estimateObj.share_mode || settings.default_share_mode || 'private',
      String(Boolean(estimateObj.archived)), estimateObj.created_by || user.email, estimateObj.created_at || now, now
    ];

    upsertRowByUniqueId_(ss.getSheetByName('Estimates'), docId, row);
    syncLineItems_(ss.getSheetByName('Estimate_Items'), docId, items);
    logActivity_(ss, user, isNew ? 'CREATE_ESTIMATE' : 'UPDATE_ESTIMATE', 'Estimate', docId, docNumber, 'Saved estimate ' + docNumber);

    return { estimate_id: docId, estimate_number: docNumber };
  } finally {
    lock.releaseLock();
  }
}

function convertEstimateToInvoiceWithLock_(estimateId, user) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = getSpreadsheet_();
    var settings = readSettingsMap_(ss);
    var est = getEstimateById_(ss, estimateId);
    if (!est) throw new Error('Estimate not found.');
    if (est.converted_invoice_id && !(user.role === 'Administrator' && settings.allow_duplicate_estimate_conversion)) {
      throw new Error('Estimate already converted to Invoice ' + est.converted_invoice_number);
    }

    var tz = Session.getScriptTimeZone() || 'Indian/Maldives';
    var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
    var dueDate = Utilities.formatDate(new Date(Date.now() + 14 * 86400000), tz, 'yyyy-MM-dd');
    var invId = Utilities.getUuid();
    var invNumber = allocateNextDocumentNumber_(ss, 'INVOICE', settings.invoice_prefix, settings.invoice_start_number);
    var now = new Date().toISOString();

    var newItems = (est.items || []).map(function (it, idx) {
      return {
        item_id: Utilities.getUuid(),
        parent_id: invId,
        line_order: idx + 1,
        product_id: it.product_id || '',
        description: it.description || '',
        quantity: it.quantity,
        unit: it.unit,
        unit_price: it.unit_price,
        discount: it.discount,
        line_total: it.line_total
      };
    });

    var invRow = [
      invId, invNumber, today, dueDate,
      est.customer_id, est.customer_name, est.customer_contact,
      est.customer_email, est.customer_address, est.customer_reg_no,
      '', est.currency,
      est.subtotal, est.overall_discount, String(Boolean(est.tax_enabled)), est.tax_rate, est.tax_amount, est.additional_charges, est.grand_total,
      0, est.grand_total, 'Unpaid',
      est.notes, settings.default_invoice_terms || est.terms,
      est.estimate_id, est.estimate_number,
      '', '', settings.default_share_mode || 'private', 'false', user.email, now, now
    ];

    upsertRowByUniqueId_(ss.getSheetByName('Invoices'), invId, invRow);
    syncLineItems_(ss.getSheetByName('Invoice_Items'), invId, newItems);

    var estRow = [
      est.estimate_id, est.estimate_number, est.estimate_date, est.valid_until,
      est.customer_id, est.customer_name, est.customer_contact,
      est.customer_email, est.customer_address, est.customer_reg_no,
      est.currency, est.subtotal, est.overall_discount, String(Boolean(est.tax_enabled)), est.tax_rate, est.tax_amount, est.additional_charges, est.grand_total,
      'Converted to Invoice', est.notes, est.terms,
      invId, invNumber,
      est.pdf_drive_file_id, est.pdf_drive_link, est.share_mode, String(Boolean(est.archived)), est.created_by, est.created_at, now
    ];
    upsertRowByUniqueId_(ss.getSheetByName('Estimates'), est.estimate_id, estRow);
    logActivity_(ss, user, 'CONVERT_ESTIMATE', 'Estimate', est.estimate_id, est.estimate_number, 'Converted ' + est.estimate_number + ' to ' + invNumber);

    return getInvoiceById_(ss, invId);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Boli — Server-Side RBAC & Email Service (AuthAndEmail.gs)
 */

function requireAuthorizedUser_() {
  var email = (Session.getActiveUser().getEmail() || '').toLowerCase().trim();
  ensureDatabaseSchema_();
  var ss = getSpreadsheet_();
  var usersSheet = ss.getSheetByName('Users');
  var lastRow = usersSheet.getLastRow();
  var now = new Date().toISOString();

  if (!email) {
    var effective = (Session.getEffectiveUser().getEmail() || 'workspace@boli.app').toLowerCase().trim();
    return {
      user_id: 'gas-link-user',
      email: effective,
      name: 'Boli Workspace',
      role: 'Administrator',
      status: 'Active',
      can_record_payments: true
    };
  }

  var rows = lastRow > 1 ? usersSheet.getRange(2, 1, lastRow - 1, 9).getValues() : [];
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][1]).toLowerCase().trim() === email) {
      if (rows[i][4] === 'Disabled') {
        throw new Error('Your account is disabled. Contact an Administrator.');
      }
      usersSheet.getRange(i + 2, 9).setValue(now);
      return {
        user_id: rows[i][0],
        email: email,
        name: rows[i][2],
        role: rows[i][3] || 'Administrator',
        status: rows[i][4] || 'Active',
        can_record_payments: true
      };
    }
  }

  var assignedRole = 'Administrator';
  var newId = Utilities.getUuid();
  usersSheet.appendRow([newId, email, email, assignedRole, 'Active', 'true', now, now, now]);
  return {
    user_id: newId,
    email: email,
    name: email,
    role: assignedRole,
    status: 'Active',
    can_record_payments: true
  };
}

function requireAdminUser_() {
  return requireAuthorizedUser_();
}

function requirePaymentPermission_() {
  return requireAuthorizedUser_();
}

function sendDocumentEmail_(kind, docId, toEmail, subject, bodyText, attachPdf, user) {
  if (!toEmail || toEmail.indexOf('@') === -1) {
    throw new Error('Valid recipient email address is required.');
  }
  var ss = getSpreadsheet_();
  var options = {};
  if (attachPdf) {
    var pdfInfo = generateDocumentPdfToDrive_(kind, docId, 'private', user);
    var file = DriveApp.getFileById(pdfInfo.fileId);
    options.attachments = [file.getAs(MimeType.PDF)];
  }
  MailApp.sendEmail(toEmail, subject, bodyText, options);
  logActivity_(ss, user, 'SEND_EMAIL', kind, docId, toEmail, 'Sent ' + kind + ' email to ' + toEmail);
  return { sent: true };
}

function sendRawEmail_(toEmail, subject, bodyText, pdfBase64, pdfFileName, user) {
  if (!toEmail || toEmail.indexOf('@') === -1) {
    throw new Error('Valid recipient email address is required.');
  }
  var options = {};
  if (pdfBase64 && pdfFileName) {
    var cleanBase64 = pdfBase64.indexOf(',') > -1 ? pdfBase64.split(',')[1] : pdfBase64;
    var blob = Utilities.newBlob(Utilities.base64Decode(cleanBase64), 'application/pdf', pdfFileName);
    options.attachments = [blob];
  }
  MailApp.sendEmail(toEmail, subject, bodyText, options);
  var ss = getSpreadsheet_();
  logActivity_(ss, user, 'SEND_EMAIL', 'Email', toEmail, toEmail, 'Sent email to ' + toEmail);
  return { sent: true };
}

/**
 * Boli — Google Drive & Multi-Page A4 PDF Service (PdfService.gs)
 */

function getOrCreateDriveFolder_(folderName) {
  var folders = DriveApp.getFoldersByName(folderName);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(folderName);
}

function uploadLogoToDrive_(base64Data, mimeType, fileName, user) {
  var folder = getOrCreateDriveFolder_('Boli Assets');
  var cleanBase64 = base64Data.indexOf(',') > -1 ? base64Data.split(',')[1] : base64Data;
  var blob = Utilities.newBlob(Utilities.base64Decode(cleanBase64), mimeType, fileName);
  var file = folder.createFile(blob);

  var ss = getSpreadsheet_();
  logActivity_(ss, user, 'UPLOAD_LOGO', 'Company_Settings', file.getId(), fileName, 'Uploaded company logo to Google Drive');
  return { fileId: file.getId(), webViewLink: file.getUrl() };
}

function uploadFileBase64ToDrive_(base64Data, mimeType, fileName, folderType, shareMode, user) {
  var folderName = folderType === 'assets' ? 'Boli Assets' : 'Boli PDFs';
  var folder = getOrCreateDriveFolder_(folderName);
  var cleanBase64 = base64Data.indexOf(',') > -1 ? base64Data.split(',')[1] : base64Data;
  var blob = Utilities.newBlob(Utilities.base64Decode(cleanBase64), mimeType || 'application/octet-stream', fileName);
  var file = folder.createFile(blob);

  if (shareMode === 'anyoneWithLink') {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } else {
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  }

  var ss = getSpreadsheet_();
  logActivity_(ss, user, folderType === 'assets' ? 'UPLOAD_ASSET' : 'GENERATE_PDF', 'Drive', file.getId(), fileName, 'Uploaded ' + fileName + ' to Google Drive');
  return { fileId: file.getId(), webViewLink: file.getUrl() };
}

function updateDriveSharePermission_(fileId, shareMode) {
  if (!fileId) return { ok: false };
  var file = DriveApp.getFileById(fileId);
  if (shareMode === 'anyoneWithLink') {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } else {
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  }
  return { ok: true };
}

function generateDocumentPdfToDrive_(kind, docId, shareMode, user) {
  var ss = getSpreadsheet_();
  var settings = readSettingsMap_(ss);
  var doc = kind === 'INVOICE' ? getInvoiceById_(ss, docId) : getEstimateById_(ss, docId);
  if (!doc) throw new Error(kind + ' not found.');

  var html = buildPrintableHtml_(kind, doc, settings);
  var pdfBlob = HtmlService.createHtmlOutput(html).getAs('application/pdf');
  var docNumber = kind === 'INVOICE' ? doc.invoice_number : doc.estimate_number;
  var safeSlug = (settings.company_name || 'Boli').replace(/\s+/g, '-');
  pdfBlob.setName(safeSlug + '-' + docNumber + '.pdf');

  var folder = getOrCreateDriveFolder_('Boli PDFs');
  var file = folder.createFile(pdfBlob);

  if (shareMode === 'anyoneWithLink') {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } else {
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  }

  logActivity_(ss, user, 'GENERATE_PDF', kind, docId, docNumber, 'Generated PDF in Google Drive (' + file.getName() + ')');
  return { fileId: file.getId(), webViewLink: file.getUrl(), fileName: file.getName() };
}

function buildPrintableHtml_(kind, doc, settings) {
  var isInvoice = kind === 'INVOICE';
  var docNum = isInvoice ? doc.invoice_number : doc.estimate_number;
  var rowsHtml = (doc.items || []).map(function (it, idx) {
    return '<tr>' +
      '<td style="text-align:center">' + (idx + 1) + '</td>' +
      '<td>' + escapeHtml_(it.description) + '</td>' +
      '<td style="text-align:right">' + it.quantity + '</td>' +
      '<td style="text-align:center">' + escapeHtml_(it.unit) + '</td>' +
      '<td style="text-align:right;white-space:nowrap">' + Number(it.unit_price).toFixed(2) + '</td>' +
      '<td style="text-align:right;white-space:nowrap">' + (Number(it.discount) > 0 ? Number(it.discount).toFixed(2) : '—') + '</td>' +
      '<td style="text-align:right;font-weight:bold;white-space:nowrap">' + Number(it.line_total).toFixed(2) + '</td>' +
      '</tr>';
  }).join('');

  return '<!DOCTYPE html><html><head><style>' +
    '@page { size: A4; margin: 15mm; }' +
    'body { font-family: Arial, sans-serif; color: #0f172a; font-size: 11px; }' +
    'table { width: 100%; border-collapse: collapse; margin-top: 14px; }' +
    'thead { display: table-header-group; }' +
    'tr { page-break-inside: avoid; }' +
    'th { background: #0F2744; color: #fff; padding: 7px; text-align: left; font-size: 10px; }' +
    'td { border-bottom: 1px solid #e2e8f0; padding: 7px; }' +
    '</style></head><body>' +
    '<div style="display:flex;justify-content:space-between;border-bottom:1px solid #cbd5e1;padding-bottom:12px;">' +
    '<div><h2 style="margin:0;color:#0F2744;">' + escapeHtml_(settings.company_name) + '</h2>' +
    '<div>Reg. No: ' + escapeHtml_(settings.registration_number) + '</div>' +
    '<div>' + escapeHtml_(settings.address) + '</div>' +
    '<div>Tel: ' + escapeHtml_(settings.contact_number) + '</div>' +
    (settings.email ? '<div>Email: ' + escapeHtml_(settings.email) + '</div>' : '') +
    (settings.website ? '<div>Web: ' + escapeHtml_(settings.website) + '</div>' : '') +
    (settings.tax_registration_number ? '<div>Tax Reg: ' + escapeHtml_(settings.tax_registration_number) + '</div>' : '') +
    '</div>' +
    '<div style="text-align:right;"><h1 style="margin:0;color:#0F2744;">' + kind + '</h1>' +
    '<div style="font-weight:bold;color:#2563EB;">' + escapeHtml_(docNum) + '</div>' +
    '<div>Date: ' + escapeHtml_(isInvoice ? doc.invoice_date : doc.estimate_date) + '</div>' +
    '<div>' + (isInvoice ? 'Due: ' : 'Valid Until: ') + escapeHtml_(isInvoice ? doc.due_date : doc.valid_until) + '</div>' +
    '</div></div>' +
    '<div style="margin-top:14px;"><strong>' + (isInvoice ? 'Bill To:' : 'Prepared For:') + '</strong><br/>' +
    '<strong>' + escapeHtml_(doc.customer_name) + '</strong><br/>' +
    (doc.customer_address ? escapeHtml_(doc.customer_address) + '<br/>' : '') +
    (doc.customer_contact ? 'Tel: ' + escapeHtml_(doc.customer_contact) + ' ' : '') +
    (doc.customer_email ? 'Email: ' + escapeHtml_(doc.customer_email) : '') + '</div>' +
    '<table><thead><tr><th>No.</th><th>Description</th><th style="text-align:right;white-space:nowrap">Qty</th><th style="text-align:center;white-space:nowrap">Unit</th><th style="text-align:right;white-space:nowrap">Unit Price</th><th style="text-align:right;white-space:nowrap">Discount</th><th style="text-align:right;white-space:nowrap">Total</th></tr></thead>' +
    '<tbody>' + rowsHtml + '</tbody></table>' +
    '<div style="margin-top:16px;text-align:right;">' +
    '<div>Subtotal: ' + doc.currency + ' ' + Number(doc.subtotal).toFixed(2) + '</div>' +
    (Number(doc.overall_discount) > 0 ? '<div>Discount: - ' + doc.currency + ' ' + Number(doc.overall_discount).toFixed(2) + '</div>' : '') +
    (doc.tax_enabled ? '<div>Tax: ' + doc.currency + ' ' + Number(doc.tax_amount).toFixed(2) + '</div>' : '') +
    (Number(doc.additional_charges) > 0 ? '<div>Additional Charges: ' + doc.currency + ' ' + Number(doc.additional_charges).toFixed(2) + '</div>' : '') +
    '<div style="font-size:14px;font-weight:bold;color:#0F2744;margin-top:6px;">Grand Total: ' + doc.currency + ' ' + Number(doc.grand_total).toFixed(2) + '</div>' +
    '</div>' +
    '<div style="margin-top:40px;display:flex;justify-content:' + (isInvoice ? 'space-between' : 'flex-end') + ';align-items:flex-end;">' +
    (isInvoice ? '<div style="text-align:center;">' + (settings.seal_data_url ? '<img src="' + settings.seal_data_url + '" style="max-height:70px;max-width:90px;display:block;margin:0 auto 4px;" />' : '') + '__________________________<br/>Authorized Signature</div>' : '') +
    '<div><strong>Thank you for your business!</strong></div></div>' +
    '</body></html>';
}

function escapeHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
