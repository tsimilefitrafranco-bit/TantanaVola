/**
 * TantanaVola — Google Apps Script Backend API (Client-Owned Database)
 * Version: 1.0.0
 *
 * Deployed per customer in their own Google Account (Google Drive + Google Sheets).
 * Every request is authenticated via customerId + salted PIN hash + session token.
 * Concurrency protected via LockService.getScriptLock().
 */

var BACKEND_VERSION = '1.0.0';
var MAX_FAILED_ATTEMPTS = 5;
var LOCKOUT_MS = 5 * 60 * 1000;
var SESSION_TTL_MS = 12 * 60 * 60 * 1000;

var SHEET_SCHEMAS = {
  Mombamomba: ['key', 'value', 'updatedAt'],
  Kaonty: ['id', 'name', 'type', 'initialBalance', 'notes', 'createdAt', 'updatedAt'],
  VolaMiditra: ['id', 'title', 'source', 'amount', 'status', 'date', 'accountId', 'notes', 'linkedRepaymentId', 'createdAt', 'updatedAt'],
  VolaMivoaka: ['id', 'name', 'category', 'subcategory', 'plannedAmount', 'actualPaidAmount', 'dueDate', 'paymentDate', 'priority', 'obligation', 'frequency', 'customIntervalDays', 'status', 'accountId', 'notes', 'linkedRepaymentId', 'createdAt', 'updatedAt'],
  VolaHoraisina: ['id', 'debtorName', 'phone', 'originalAmount', 'repaidAmount', 'reason', 'createdDate', 'expectedDate', 'status', 'notes', 'updatedAt'],
  Trosa: ['id', 'creditorName', 'phone', 'originalAmount', 'paidAmount', 'reason', 'createdDate', 'dueDate', 'status', 'notes', 'updatedAt'],
  Famerenana: ['id', 'targetType', 'targetId', 'amount', 'date', 'accountId', 'notes', 'createdAt'],
  Tahiry: ['id', 'goalId', 'type', 'amount', 'date', 'accountId', 'reason', 'createdAt'],
  Tanjona: ['id', 'title', 'category', 'targetAmount', 'targetDate', 'accountId', 'notes', 'createdAt', 'updatedAt'],
  Fampahatsiahivana: ['id', 'kind', 'title', 'dueDate', 'read', 'updatedAt'],
  Tantara: ['id', 'timestamp', 'date', 'kind', 'title', 'amount', 'accountId', 'categoryLabel', 'statusLabel', 'refId'],
  Fiarovana: ['customerId', 'pinHash', 'pinSalt', 'failedAttempts', 'lockedUntil', 'sessionTokenHash', 'sessionExpiresAt', 'updatedAt']
};

function doGet() {
  return jsonResponse(true, {
    service: 'TantanaVola-GAS',
    backendVersion: BACKEND_VERSION,
    status: 'velona'
  });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    var body = parseRequestBody(e);
    var action = String(body.action || '');
    var customerId = String(body.customerId || '').trim();

    if (!isValidId(customerId)) {
      return jsonResponse(false, null, 'INVALID_CUSTOMER_ID', 'Tsy ara-dalàna ny famantarana mpanjifa.');
    }

    if (action === 'ping') {
      var configuredId = PropertiesService.getScriptProperties().getProperty('CUSTOMER_ID');
      if (configuredId && configuredId !== customerId) {
        return jsonResponse(false, null, 'CUSTOMER_MISMATCH', 'Tsy mifanaraka amin’ity tahiry ity ny kaonty mpanjifa.');
      }
      return jsonResponse(true, {
        customerId: customerId,
        backendVersion: BACKEND_VERSION
      });
    }

    if (action === 'initDatabase') {
      return handleInitDatabase(body, customerId);
    }

    if (action === 'authenticate') {
      return handleAuthenticate(body, customerId);
    }

    // All subsequent operations require an active verified session token
    var sessionCheck = verifySessionToken(customerId, String(body.sessionToken || ''));
    if (!sessionCheck.ok) {
      return sessionCheck.response;
    }

    if (action === 'pullAll') {
      return handlePullAll();
    }

    if (action === 'syncBatch') {
      return handleSyncBatch(body);
    }

    return jsonResponse(false, null, 'UNKNOWN_ACTION', 'Baiko tsy fantatry ny lohamilina.');
  } catch (err) {
    Logger.log('Error in doPost: ' + err);
    return jsonResponse(false, null, 'SERVER_ERROR', 'Nisy olana ara-teknika teo amin’ny Google Sheets.');
  } finally {
    try {
      lock.releaseLock();
    } catch (ignore) {}
  }
}

function getTargetSpreadsheet() {
  var props = PropertiesService.getScriptProperties();
  var sheetId = props.getProperty('SPREADSHEET_ID');
  if (sheetId) {
    return SpreadsheetApp.openById(sheetId);
  }
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    props.setProperty('SPREADSHEET_ID', active.getId());
    return active;
  }
  var created = SpreadsheetApp.create('TantanaVola - Tahiry Manokana');
  props.setProperty('SPREADSHEET_ID', created.getId());
  return created;
}

function ensureAllSheets(ss) {
  var names = Object.keys(SHEET_SCHEMAS);
  for (var i = 0; i < names.length; i++) {
    var name = names[i];
    var headers = SHEET_SCHEMAS[name];
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    }
  }
}

function handleInitDatabase(body, customerId) {
  var props = PropertiesService.getScriptProperties();
  var existingCustomer = props.getProperty('CUSTOMER_ID');
  if (existingCustomer && existingCustomer !== customerId) {
    return jsonResponse(false, null, 'ALREADY_BOUND', 'Efa voafatotra amin’ny mpanjifa hafa ity tahiry ity.');
  }
  var pinHash = String(body.pinHash || '');
  var pinSalt = String(body.pinSalt || '');
  if (!pinHash || !pinSalt) {
    return jsonResponse(false, null, 'MISSING_PIN_HASH', 'Ilaina ny teny miafina voaaro alohan’ny famoronana.');
  }

  var ss = getTargetSpreadsheet();
  ensureAllSheets(ss);
  props.setProperty('CUSTOMER_ID', customerId);

  var secSheet = ss.getSheetByName('Fiarovana');
  var secRows = secSheet.getDataRange().getValues();
  var nowIso = new Date().toISOString();
  if (secRows.length <= 1) {
    secSheet.getRange(2, 1, 1, 8).setValues([[
      customerId, pinHash, pinSalt, 0, 0, '', 0, nowIso
    ]]);
  }

  return jsonResponse(true, {
    initialized: true,
    spreadsheetUrl: ss.getUrl(),
    customerId: customerId
  });
}

function handleAuthenticate(body, customerId) {
  var ss = getTargetSpreadsheet();
  ensureAllSheets(ss);
  var props = PropertiesService.getScriptProperties();
  var boundCustomer = props.getProperty('CUSTOMER_ID');
  if (boundCustomer && boundCustomer !== customerId) {
    return jsonResponse(false, null, 'CUSTOMER_MISMATCH', 'Tsy mifanaraka ny kaonty mpanjifa.');
  }

  var secSheet = ss.getSheetByName('Fiarovana');
  var rows = secSheet.getDataRange().getValues();
  if (rows.length <= 1) {
    return jsonResponse(false, null, 'NOT_INITIALIZED', 'Tsy mbola voaomana ny fiarovana ny tahiry.');
  }

  var row = rows[1];
  var storedCustomerId = String(row[0]);
  var storedHash = String(row[1]);
  var failedAttempts = Number(row[3] || 0);
  var lockedUntil = Number(row[4] || 0);
  var nowMs = Date.now();

  if (storedCustomerId !== customerId) {
    return jsonResponse(false, null, 'CUSTOMER_MISMATCH', 'Tsy mitovy ny kaonty mpanjifa.');
  }

  if (lockedUntil > nowMs) {
    return jsonResponse(false, null, 'RATE_LIMITED', 'Voahidy vetivety noho ny fanandramana diso matetika.');
  }

  var incomingHash = String(body.pinHash || '');
  if (!constantTimeEquals(incomingHash, storedHash)) {
    var nextAttempts = (lockedUntil && lockedUntil <= nowMs ? 0 : failedAttempts) + 1;
    var nextLock = nextAttempts >= MAX_FAILED_ATTEMPTS ? nowMs + LOCKOUT_MS : 0;
    secSheet.getRange(2, 4, 1, 2).setValues([[nextAttempts, nextLock]]);
    return jsonResponse(false, null, 'INVALID_PIN', 'Diso ny teny miafina.');
  }

  var rawToken = Utilities.getUuid() + '-' + Utilities.getUuid();
  var tokenHash = sha256HexServer(rawToken);
  var expiresAt = nowMs + SESSION_TTL_MS;
  secSheet.getRange(2, 4, 1, 5).setValues([[
    0, 0, tokenHash, expiresAt, new Date().toISOString()
  ]]);

  return jsonResponse(true, {
    sessionToken: rawToken,
    expiresAt: new Date(expiresAt).toISOString()
  });
}

function verifySessionToken(customerId, rawToken) {
  if (!rawToken) {
    return {
      ok: false,
      response: jsonResponse(false, null, 'UNAUTHORIZED', 'Mila miditra amin’ny kaontinao aloha ianao.')
    };
  }
  var ss = getTargetSpreadsheet();
  var secSheet = ss.getSheetByName('Fiarovana');
  var rows = secSheet.getDataRange().getValues();
  if (rows.length <= 1) {
    return {
      ok: false,
      response: jsonResponse(false, null, 'UNAUTHORIZED', 'Tsy misy fidirana voamarina.')
    };
  }
  var row = rows[1];
  var storedCustomer = String(row[0]);
  var storedTokenHash = String(row[5] || '');
  var expiresAt = Number(row[6] || 0);

  if (storedCustomer !== customerId || !storedTokenHash || expiresAt < Date.now()) {
    return {
      ok: false,
      response: jsonResponse(false, null, 'SESSION_EXPIRED', 'Tapitra ny fe-potoana fidirana, azafady midira indray.')
    };
  }

  if (!constantTimeEquals(sha256HexServer(rawToken), storedTokenHash)) {
    return {
      ok: false,
      response: jsonResponse(false, null, 'UNAUTHORIZED', 'Tsy manan-kery ny fahazoan-dalana.')
    };
  }

  return { ok: true };
}

function handlePullAll() {
  var ss = getTargetSpreadsheet();
  ensureAllSheets(ss);
  var snapshotRow = readKeyedMap(ss.getSheetByName('Mombamomba'));
  var ledgerJson = snapshotRow.ledgerSnapshot;
  if (ledgerJson) {
    return jsonResponse(true, { ledger: JSON.parse(ledgerJson) });
  }
  return jsonResponse(true, { ledger: null });
}

function handleSyncBatch(body) {
  var ss = getTargetSpreadsheet();
  ensureAllSheets(ss);

  var operations = Array.isArray(body.operations) ? body.operations : [];
  var appliedOpIds = [];
  var skippedOpIds = [];
  var props = PropertiesService.getScriptProperties();
  var processedSetKey = 'PROCESSED_OP_IDS';
  var processedRaw = props.getProperty(processedSetKey) || '[]';
  var processed = JSON.parse(processedRaw);
  var processedMap = {};
  for (var i = 0; i < processed.length; i++) {
    processedMap[processed[i]] = true;
  }

  var snapshotRow = readKeyedMap(ss.getSheetByName('Mombamomba'));
  var serverLedger = snapshotRow.ledgerSnapshot ? JSON.parse(snapshotRow.ledgerSnapshot) : null;
  var baseLedger = serverLedger || body.snapshotLedger || {};
  if (!baseLedger.tombstones) baseLedger.tombstones = {};

  var ARRAY_ENTITIES = [
    'accounts', 'incomes', 'expenses', 'receivables', 'debts',
    'repayments', 'savingsGoals', 'savingsTransactions', 'transfers'
  ];

  for (var k = 0; k < ARRAY_ENTITIES.length; k++) {
    var ent = ARRAY_ENTITIES[k];
    if (!Array.isArray(baseLedger[ent])) baseLedger[ent] = [];
  }

  for (var j = 0; j < operations.length; j++) {
    var op = operations[j];
    if (!op || !isValidId(String(op.opId || ''))) continue;
    if (processedMap[op.opId]) {
      skippedOpIds.push(op.opId);
      continue;
    }

    var entity = String(op.entity || '');
    var recordId = String(op.recordId || '');
    var opTime = String(op.updatedAt || op.createdAt || new Date().toISOString());
    var tombKey = entity + ':' + recordId;

    if (ARRAY_ENTITIES.indexOf(entity) !== -1) {
      var list = baseLedger[entity] || [];
      var idx = -1;
      for (var m = 0; m < list.length; m++) {
        if (list[m] && list[m].id === recordId) {
          idx = m;
          break;
        }
      }
      if (op.action === 'delete') {
        var existingDel = baseLedger.tombstones[tombKey];
        if (!existingDel || opTime >= existingDel) {
          baseLedger.tombstones[tombKey] = opTime;
        }
        if (idx !== -1) {
          var exTime = String(list[idx].updatedAt || list[idx].createdAt || '');
          if (!exTime || opTime >= exTime) {
            list.splice(idx, 1);
          }
        }
        baseLedger[entity] = list;
      } else if (op.payload && typeof op.payload === 'object') {
        var incTime = String(op.payload.updatedAt || op.payload.createdAt || opTime);
        var delTime = baseLedger.tombstones[tombKey];
        if (!delTime || incTime > delTime) {
          if (delTime) delete baseLedger.tombstones[tombKey];
          if (idx === -1) {
            list.unshift(op.payload);
          } else {
            var curTime = String(list[idx].updatedAt || list[idx].createdAt || '');
            if (!curTime || incTime >= curTime) {
              list[idx] = op.payload;
            }
          }
          baseLedger[entity] = list;
        }
      }
    } else if (entity === 'profile' && op.payload) {
      baseLedger.profile = op.payload;
    } else if (entity === 'plan' && op.payload) {
      baseLedger.plan = op.payload;
    } else if (entity === 'notificationsSettings' && op.payload) {
      baseLedger.notificationsSettings = op.payload;
    }

    processed.push(op.opId);
    processedMap[op.opId] = true;
    appliedOpIds.push(op.opId);
  }

  // Merge any un-tombstoned records from snapshotLedger when server was empty or missing items
  if (body.snapshotLedger && !serverLedger) {
    baseLedger = body.snapshotLedger;
  } else if (body.snapshotLedger && serverLedger) {
    var snap = body.snapshotLedger;
    if (snap.tombstones) {
      for (var tk in snap.tombstones) {
        if (!baseLedger.tombstones[tk] || snap.tombstones[tk] > baseLedger.tombstones[tk]) {
          baseLedger.tombstones[tk] = snap.tombstones[tk];
        }
      }
    }
    for (var eIdx = 0; eIdx < ARRAY_ENTITIES.length; eIdx++) {
      var eName = ARRAY_ENTITIES[eIdx];
      var sArr = Array.isArray(snap[eName]) ? snap[eName] : [];
      var bArr = baseLedger[eName] || [];
      var idMap = {};
      for (var b = 0; b < bArr.length; b++) {
        var bItem = bArr[b];
        var btKey = eName + ':' + bItem.id;
        var bDel = baseLedger.tombstones[btKey];
        var bTime = String(bItem.updatedAt || bItem.createdAt || '');
        if (bDel && (!bTime || bDel >= bTime)) continue;
        idMap[bItem.id] = bItem;
      }
      for (var s = 0; s < sArr.length; s++) {
        var sItem = sArr[s];
        var stKey = eName + ':' + sItem.id;
        var sDel = baseLedger.tombstones[stKey];
        var sTime = String(sItem.updatedAt || sItem.createdAt || '');
        if (sDel && (!sTime || sDel >= sTime)) continue;
        var prevItem = idMap[sItem.id];
        if (prevItem) {
          var prevTime = String(prevItem.updatedAt || prevItem.createdAt || '');
          if (sTime && (!prevTime || sTime > prevTime)) {
            idMap[sItem.id] = sItem;
          }
        }
      }
      var mergedArr = [];
      for (var idKey in idMap) {
        mergedArr.push(idMap[idKey]);
      }
      baseLedger[eName] = mergedArr;
    }
  }

  baseLedger.lastUpdatedAt = new Date().toISOString();

  // Keep last 1000 idempotency keys
  if (processed.length > 1000) {
    processed = processed.slice(processed.length - 1000);
  }
  props.setProperty(processedSetKey, JSON.stringify(processed));

  writeSnapshotToSheets(ss, baseLedger);

  return jsonResponse(true, {
    appliedOpIds: appliedOpIds,
    skippedOpIds: skippedOpIds,
    mergedLedger: baseLedger,
    serverVersion: BACKEND_VERSION
  });
}

function writeSnapshotToSheets(ss, ledger) {
  var nowIso = new Date().toISOString();
  writeSheetRows(ss.getSheetByName('Mombamomba'), SHEET_SCHEMAS.Mombamomba, [
    ['fullName', String(ledger.profile && ledger.profile.fullName || ''), nowIso],
    ['householdLabel', String(ledger.profile && ledger.profile.householdLabel || ''), nowIso],
    ['ledgerSnapshot', JSON.stringify(ledger), nowIso]
  ]);

  writeSheetRows(
    ss.getSheetByName('Kaonty'),
    SHEET_SCHEMAS.Kaonty,
    (ledger.accounts || []).map(function (a) {
      return [a.id, a.name, a.type, Number(a.initialBalance || 0), a.notes || '', a.createdAt || nowIso, a.updatedAt || nowIso];
    })
  );

  writeSheetRows(
    ss.getSheetByName('VolaMiditra'),
    SHEET_SCHEMAS.VolaMiditra,
    (ledger.incomes || []).map(function (x) {
      return [x.id, x.title, x.source, Number(x.amount || 0), x.status, x.date, x.accountId, x.notes || '', x.linkedRepaymentId || '', x.createdAt || nowIso, x.updatedAt || nowIso];
    })
  );

  writeSheetRows(
    ss.getSheetByName('VolaMivoaka'),
    SHEET_SCHEMAS.VolaMivoaka,
    (ledger.expenses || []).map(function (x) {
      return [x.id, x.name, x.category, x.subcategory, Number(x.plannedAmount || 0), Number(x.actualPaidAmount || 0), x.dueDate, x.paymentDate || '', x.priority, x.obligation, x.frequency, Number(x.customIntervalDays || 0), x.status, x.accountId, x.notes || '', x.linkedRepaymentId || '', x.createdAt || nowIso, x.updatedAt || nowIso];
    })
  );

  writeSheetRows(
    ss.getSheetByName('VolaHoraisina'),
    SHEET_SCHEMAS.VolaHoraisina,
    (ledger.receivables || []).map(function (x) {
      return [x.id, x.debtorName, x.phone || '', Number(x.originalAmount || 0), Number(x.repaidAmount || 0), x.reason, x.createdDate, x.expectedDate, x.status, x.notes || '', x.updatedAt || nowIso];
    })
  );

  writeSheetRows(
    ss.getSheetByName('Trosa'),
    SHEET_SCHEMAS.Trosa,
    (ledger.debts || []).map(function (x) {
      return [x.id, x.creditorName, x.phone || '', Number(x.originalAmount || 0), Number(x.paidAmount || 0), x.reason, x.createdDate, x.dueDate, x.status, x.notes || '', x.updatedAt || nowIso];
    })
  );

  writeSheetRows(
    ss.getSheetByName('Famerenana'),
    SHEET_SCHEMAS.Famerenana,
    (ledger.repayments || []).map(function (x) {
      return [x.id, x.targetType, x.targetId, Number(x.amount || 0), x.date, x.accountId, x.notes || '', x.createdAt || nowIso];
    })
  );

  writeSheetRows(
    ss.getSheetByName('Tanjona'),
    SHEET_SCHEMAS.Tanjona,
    (ledger.savingsGoals || []).map(function (x) {
      return [x.id, x.title, x.category, Number(x.targetAmount || 0), x.targetDate, x.accountId, x.notes || '', x.createdAt || nowIso, x.updatedAt || nowIso];
    })
  );

  writeSheetRows(
    ss.getSheetByName('Tahiry'),
    SHEET_SCHEMAS.Tahiry,
    (ledger.savingsTransactions || []).map(function (x) {
      return [x.id, x.goalId, x.type, Number(x.amount || 0), x.date, x.accountId, x.reason || '', x.createdAt || nowIso];
    })
  );
}

function writeSheetRows(sheet, headers, rows) {
  sheet.clearContents();
  var matrix = [headers].concat(rows);
  sheet.getRange(1, 1, matrix.length, headers.length).setValues(matrix);
}

function readKeyedMap(sheet) {
  var values = sheet.getDataRange().getValues();
  var result = {};
  for (var i = 1; i < values.length; i++) {
    result[String(values[i][0])] = String(values[i][1] || '');
  }
  return result;
}

function parseRequestBody(e) {
  if (!e || !e.postData || !e.postData.contents) return {};
  return JSON.parse(e.postData.contents);
}

function isValidId(id) {
  return /^[a-zA-Z0-9_-]{3,64}$/.test(id);
}

function sha256HexServer(input) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input, Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < raw.length; i++) {
    var b = (raw[i] + 256) % 256;
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function constantTimeEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function jsonResponse(ok, data, errorCode, messageMg) {
  return ContentService
    .createTextOutput(JSON.stringify({
      ok: ok,
      data: data || null,
      errorCode: errorCode || null,
      messageMg: messageMg || null,
      serverVersion: BACKEND_VERSION,
      timestamp: new Date().toISOString()
    }))
    .setMimeType(ContentService.MimeType.JSON);
}
