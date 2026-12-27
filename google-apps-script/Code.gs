/**
 * 個人資產與貸款現金流管理系統 — Google Apps Script 後端 (Code.gs)
 * ==================================================================
 * 功能：
 * 1. 將網頁版狀態 (JSON) 儲存於您私人的 Google Drive 與 Google Sheets
 * 2. 每日自動抓取台股(.TW/.TWO)、美股、日股(.T)收盤價與 USD/JPY 匯率
 * 3. 自動重新計算總資產，並每日自動寫入「資產軌跡」新紀錄
 * 4. 接收網頁版「貸款條件試算」結果，自動將每期本金與利息攤還表寫入 Google Sheets
 *
 * 【安裝步驟】
 * 1. 在 Google Drive 建立一個 Google Sheets（例如命名「個人資產與現金流總表」）
 * 2. 點選上方選單：擴充功能 -> Apps Script
 * 3. 將此檔案內容完整貼上，修改下方 API_TOKEN 為您自訂的密碼
 * 4. 點選右上角「部署」->「新增部署作業」-> 類型選「網頁應用程式」
 *    - 執行身分：我
 *    - 誰可以存取：所有人（實際存取會由 API_TOKEN 保護）
 * 5. 複製部署後的網址，貼入 GitHub Pages 網頁的「⚙ 雲端設定」
 * 6. 在 Apps Script 上方選擇函式 `setupDailyTrigger` 按「執行」一次，即開啟每日自動抓收盤價！
 */

// ====== 請務必修改為您自己的秘密金鑰 ======
const API_TOKEN = "CHANGE_ME_TO_YOUR_SECRET_TOKEN";
const DRIVE_JSON_FILENAME = "wealth_tracker_state.json";
const STATE_SHEET_NAME = "_STATE_JSON";

// ==========================================
// 1. WEB APP REST ENDPOINTS (供 GitHub Pages 呼叫)
// ==========================================
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    verifyToken_(params.token);
    const action = params.action || "load";

    if (action === "ping") {
      return jsonResponse_({ ok: true, message: "pong", time: new Date().toISOString() });
    }
    if (action === "load") {
      const state = loadState_();
      return jsonResponse_({ ok: true, state });
    }
    return jsonResponse_({ ok: false, error: "未知的 GET action: " + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    verifyToken_(body.token);
    const action = body.action || "";
    const payload = body.payload || {};

    if (action === "save") {
      if (!payload.state) throw new Error("缺少 state 資料");
      saveState_(payload.state);
      syncAllSheets_(payload.state, payload.summary || null);
      return jsonResponse_({ ok: true, savedAt: new Date().toISOString() });
    }

    if (action === "quotes") {
      const tickers = payload.tickers || [];
      const quotes = fetchYahooQuotes_(tickers);
      return jsonResponse_({ ok: true, quotes, fetchedAt: new Date().toISOString() });
    }

    if (action === "dailyUpdate") {
      const res = dailyMarketUpdate();
      return jsonResponse_({ ok: true, result: res });
    }

    return jsonResponse_({ ok: false, error: "未知的 POST action: " + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  }
}

function verifyToken_(token) {
  if (API_TOKEN && API_TOKEN !== "CHANGE_ME_TO_YOUR_SECRET_TOKEN") {
    if (token !== API_TOKEN) {
      throw new Error("API Token 驗證失敗，請確認網頁設定與 Code.gs 一致。");
    }
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ==========================================
// 2. 每日自動抓取台/美/日股收盤價與匯率 (排程用)
// ==========================================
function setupDailyTrigger() {
  // 先清除舊觸發器避免重複
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === "dailyMarketUpdate") {
      ScriptApp.deleteTrigger(t);
    }
  });
  // 每天台灣時間 17:00~18:00（台股、日股收盤後更新）
  ScriptApp.newTrigger("dailyMarketUpdate")
    .timeBased()
    .everyDays(1)
    .atHour(17)
    .create();
  // 每天台灣時間 06:00~07:00（美股收盤後更新）
  ScriptApp.newTrigger("dailyMarketUpdate")
    .timeBased()
    .everyDays(1)
    .atHour(6)
    .create();
  Logger.log("已設定每日 06:00 (美股收盤後) 與 17:00 (台日股收盤後) 自動更新收盤價！");
}

function dailyMarketUpdate() {
  const state = loadState_();
  if (!state) {
    Logger.log("尚無已儲存的財務狀態，請先從網頁版執行一次「寫入 Google Drive」。");
    return { updated: 0 };
  }

  // 蒐集所有需要更新收盤價的代號
  const tickers = ["USDTWD=X", "JPYTWD=X", "JPY=X"];
  ["tw", "us", "jp"].forEach(mk => {
    (state.holdings[mk] || []).forEach(h => {
      if (h.autoPrice !== false && h.ticker) {
        tickers.push(h.ticker);
      }
    });
  });

  const quotes = fetchYahooQuotes_(tickers);
  let updated = 0;

  if (quotes["USDTWD=X"]) state.fx.USD = Number(quotes["USDTWD=X"].toFixed(4));
  if (quotes["JPYTWD=X"]) {
    state.fx.JPY = Number(quotes["JPYTWD=X"].toFixed(5));
  } else if (quotes["USDTWD=X"] && quotes["JPY=X"]) {
    state.fx.JPY = Number((quotes["USDTWD=X"] / quotes["JPY=X"]).toFixed(5));
  }

  ["tw", "us", "jp"].forEach(mk => {
    (state.holdings[mk] || []).forEach(h => {
      if (h.autoPrice !== false && h.ticker && quotes[h.ticker] != null) {
        h.price = Number(quotes[h.ticker]);
        updated++;
      }
    });
  });

  // 連動其他資產玉山金股價
  const esun = (state.holdings.tw || []).find(h => (h.ticker || "").indexOf("2884") === 0);
  if (esun && state.savingsClub) {
    state.savingsClub.price = esun.price;
  }

  // 自動計算當日最新資產並寫入資產軌跡
  const today = Utilities.formatDate(new Date(), "Asia/Taipei", "yyyy-MM-dd");
  const curYM = today.slice(0, 7);
  state.meta = state.meta || {};
  state.meta.loanRefMonth = curYM;
  state.meta.lastUpdated = today;
  state.meta.lastPriceSync = Utilities.formatDate(new Date(), "Asia/Taipei", "yyyy-MM-dd HH:mm");

  const calc = computeSummaryServer_(state, curYM);
  const traj = state.trajectory || [];
  const existIdx = traj.findIndex(r => r.date === today);
  const roundedTotal = Math.round(calc.investmentReportTotal * 100) / 100;
  if (existIdx >= 0) {
    traj[existIdx].total = roundedTotal;
  } else {
    traj.push({ date: today, total: roundedTotal, note: "自動收盤更新" });
  }
  state.trajectory = traj;

  saveState_(state);
  syncAllSheets_(state, calc);
  Logger.log("每日更新完成：更新 " + updated + " 檔報價，最新資產 NT$" + roundedTotal);
  return { updated, date: today, total: roundedTotal, fx: state.fx };
}

/**
 * 透過 Yahoo Finance v8 Chart API 抓收盤價（支援台股上市 .TW / 上櫃 .TWO 自動切換容錯、美股、日股 .T、匯率）
 */
function fetchYahooQuotes_(tickers) {
  const unique = [...new Set(tickers.filter(Boolean))];
  const quotes = {};

  unique.forEach(tk => {
    let price = fetchSingleYahooPrice_(tk);
    // 台股自動容錯：若 .TW 查不到自動改試 .TWO，反之亦然
    if (price == null && tk.endsWith(".TW")) {
      price = fetchSingleYahooPrice_(tk.replace(/\.TW$/, ".TWO"));
    } else if (price == null && tk.endsWith(".TWO")) {
      price = fetchSingleYahooPrice_(tk.replace(/\.TWO$/, ".TW"));
    }
    if (price != null) {
      quotes[tk] = price;
    }
  });
  return quotes;
}

function fetchSingleYahooPrice_(symbol) {
  const url = "https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(symbol) + "?range=5d&interval=1d";
  try {
    const res = UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      headers: { "User-Agent": "Mozilla/5.0" }
    });
    if (res.getResponseCode() !== 200) return null;
    const data = JSON.parse(res.getContentText());
    const meta = data && data.chart && data.chart.result && data.chart.result[0] && data.chart.result[0].meta;
    if (!meta) return null;
    const val = meta.regularMarketPrice || meta.chartPreviousClose;
    return typeof val === "number" && !isNaN(val) ? val : null;
  } catch (e) {
    return null;
  }
}

// ==========================================
// 3. 儲存狀態至 Google Drive + Google Sheets
// ==========================================
function loadState_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  // 1) 優先讀取隱藏工作表 _STATE_JSON
  const sh = ss.getSheetByName(STATE_SHEET_NAME);
  if (sh) {
    const chunks = sh.getRange("A1:A50").getValues().map(r => r[0]).filter(Boolean);
    if (chunks.length) {
      return JSON.parse(chunks.join(""));
    }
  }
  // 2) 若尚未寫入工作表，自動從同一個 Google Drive 資料夾讀取 wealth_tracker_state.json
  try {
    const ssFile = DriveApp.getFileById(ss.getId());
    const parents = ssFile.getParents();
    const folder = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
    const files = folder.getFilesByName(DRIVE_JSON_FILENAME);
    if (files.hasNext()) {
      const text = files.next().getBlob().getDataAsString("UTF-8");
      if (text) {
        const parsed = JSON.parse(text);
        saveState_(parsed); // 自動同步回 _STATE_JSON 加速下次讀取
        return parsed;
      }
    }
  } catch (e) {
    Logger.log("讀取 Drive JSON 失敗: " + e.message);
  }
  return null;
}

function saveState_(state) {
  const jsonStr = JSON.stringify(state);
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1) 存入隱藏工作表 _STATE_JSON（切塊以避開單格 50,000 字元上限）
  let sh = ss.getSheetByName(STATE_SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(STATE_SHEET_NAME);
    sh.hideSheet();
  }
  sh.clearContents();
  const chunkSize = 40000;
  const rows = [];
  for (let i = 0; i < jsonStr.length; i += chunkSize) {
    rows.push([jsonStr.slice(i, i + chunkSize)]);
  }
  sh.getRange(1, 1, rows.length, 1).setValues(rows);

  // 2) 同步備份一份實體 JSON 檔案在同一個 Google Drive 資料夾內
  try {
    const ssFile = DriveApp.getFileById(ss.getId());
    const parents = ssFile.getParents();
    const folder = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
    const existing = folder.getFilesByName(DRIVE_JSON_FILENAME);
    if (existing.hasNext()) {
      existing.next().setContent(jsonStr);
    } else {
      folder.createFile(DRIVE_JSON_FILENAME, jsonStr, MimeType.PLAIN_TEXT);
    }
  } catch (e) {
    Logger.log("Drive JSON 備份略過: " + e.message);
  }
}

// ==========================================
// 4. 同步更新 Google Sheets 四大報表工作表
// ==========================================
function getOrCreateSheet_(ss, name) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  sh.clear();
  return sh;
}

function syncAllSheets_(state, summary) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const curYM = (state.meta && state.meta.loanRefMonth) || Utilities.formatDate(new Date(), "Asia/Taipei", "yyyy-MM");
  const calc = summary && summary.loanSchedules ? summary : computeSummaryServer_(state, curYM);

  // --- Sheet 1: 資產總覽 ---
  const sh1 = getOrCreateSheet_(ss, "資產總覽");
  const fxUsd = Number(state.fx.USD) || 31.57;
  const fxJpy = Number(state.fx.JPY) || 0.1991;
  const rows1 = [
    ["個人資產總覽（自動同步）", "最後更新：", state.meta.lastPriceSync || state.meta.lastUpdated, "USD匯率", fxUsd, "JPY匯率", fxJpy],
    [],
    ["標準資產負債表", "金額 (NT$)", "", "貸款摘要 (" + curYM + ")", "期初本金", "當月餘額", "已還本金"],
    ["標準總資產", Math.round(calc.stdTotalAssets), "", "全部貸款合計", calc.totalLoanInitial || "", Math.round(calc.stdTotalLiabilities), Math.round(calc.totalPaidPrincipal || 0)],
    ["實際總負債", Math.round(calc.stdTotalLiabilities), "", "當月總月付金", Math.round(calc.monthlyLoanPayment), "當月本金", Math.round(calc.monthlyLoanPrincipal)],
    ["真實個人淨資產", Math.round(calc.trueNetWorth), "", "當月利息費用", Math.round(calc.monthlyLoanInterest), "", ""],
    [],
    ["市場", "標的名稱", "Yahoo代號", "股數", "現價(原幣)", "市值(原幣)", "換算台幣(NT$)"]
  ];
  ["tw", "us", "jp"].forEach(mk => {
    const fx = mk === "tw" ? 1 : mk === "us" ? fxUsd : fxJpy;
    const lbl = mk === "tw" ? "台股" : mk === "us" ? "美股" : "日股";
    (state.holdings[mk] || []).forEach(h => {
      const mv = h.shares * h.price;
      rows1.push([lbl, h.name, h.ticker || "", h.shares, h.price, mv, Math.round(mv * fx)]);
    });
  });
  sh1.getRange(1, 1, rows1.length, 7).setValues(rows1);
  sh1.getRange("A1:G1").setFontWeight("bold").setBackground("#1E3A5F").setFontColor("#FFFFFF");
  sh1.getRange("A8:G8").setFontWeight("bold").setBackground("#2F5597").setFontColor("#FFFFFF");

  // --- Sheet 2: 資產軌跡 ---
  const sh2 = getOrCreateSheet_(ss, "資產軌跡");
  const traj = (state.trajectory || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const rows2 = [["紀錄日期", "總資產 (NT$)", "較前次增減", "備註"]];
  traj.forEach((p, idx) => {
    const diff = idx > 0 ? Math.round(p.total - traj[idx - 1].total) : 0;
    rows2.push([p.date, Math.round(p.total), diff, p.note || ""]);
  });
  sh2.getRange(1, 1, rows2.length, 4).setValues(rows2);
  sh2.getRange("A1:D1").setFontWeight("bold").setBackground("#2F5597").setFontColor("#FFFFFF");

  // --- Sheet 3: 貸款每期攤還表 (所有貸款完整每期本金與利息!) ---
  const sh3 = getOrCreateSheet_(ss, "貸款每期攤還表");
  const rows3 = [["貸款名稱", "期數", "還款年月", "期初本金", "當期月付金", "償還本金", "利息費用", "期末剩餘本金", "累計已還本金", "清償進度(%)"]];
  (calc.loanSchedules || []).forEach(ls => {
    (ls.schedule || []).forEach(r => {
      rows3.push([
        ls.name, r.period, r.ym, r.openingBalance, r.payment,
        r.principalPaid, r.interest, r.endingBalance, r.cumPrincipal,
        Number((r.progressPct || 0).toFixed(2))
      ]);
    });
  });
  sh3.getRange(1, 1, rows3.length, 10).setValues(rows3);
  sh3.getRange("A1:J1").setFontWeight("bold").setBackground("#2F5597").setFontColor("#FFFFFF");

  // --- Sheet 4: 現金流量表 ---
  const sh4 = getOrCreateSheet_(ss, "現金流量表");
  const cf = state.cashflow || {};
  const rows4 = [
    ["現金流量摘要（已自動串接貸款本金與利息）", "月金額 (NT$)", "年化金額 (NT$)"],
    ["薪資收入", cf.monthlySalary || 0, (cf.monthlySalary || 0) * 12],
    ["房租合計", (cf.monthlyRent1 || 0) + (cf.monthlyRent2 || 0), ((cf.monthlyRent1 || 0) + (cf.monthlyRent2 || 0)) * 12],
    ["房信貸當月利息費用（串接貸款表）", -Math.round(calc.monthlyLoanInterest), -Math.round(calc.monthlyLoanInterest * 12)],
    ["房信貸當月償還本金（串接貸款表）", -Math.round(calc.monthlyLoanPrincipal), -Math.round(calc.monthlyLoanPrincipal * 12)],
    ["房信貸當月總還款（本+息）", -Math.round(calc.monthlyLoanPayment), -Math.round(calc.monthlyLoanPayment * 12)],
    ["預估全年股利總額（台股+其他資產）", Math.round((calc.totalAnnualDividend || 0) / 12), Math.round(calc.totalAnnualDividend || 0)]
  ];
  sh4.getRange(1, 1, rows4.length, 3).setValues(rows4);
  sh4.getRange("A1:C1").setFontWeight("bold").setBackground("#2F5597").setFontColor("#FFFFFF");
}

// ==========================================
// 5. 伺服器端精算函式 (排程背景執行時使用)
// ==========================================
function computeSummaryServer_(state, refYM) {
  const fxUsd = Number(state.fx.USD) || 31.57;
  const fxJpy = Number(state.fx.JPY) || 0.1991;
  const co = state.cashAndOthers || {};
  const sc = state.savingsClub || {};

  let totalLoanInitial = 0, stdTotalLiabilities = 0, totalPaidPrincipal = 0;
  let monthlyLoanPayment = 0, monthlyLoanInterest = 0, monthlyLoanPrincipal = 0;
  const loanSchedules = [];

  (state.loans || []).forEach(l => {
    const res = calcLoanServer_(l, refYM);
    totalLoanInitial += Number(l.principal) || 0;
    stdTotalLiabilities += res.current.remainingBalance;
    totalPaidPrincipal += res.current.paidPrincipal;
    monthlyLoanPayment += res.current.monthlyPayment;
    monthlyLoanInterest += res.current.monthlyInterest;
    monthlyLoanPrincipal += res.current.monthlyPrincipal;
    loanSchedules.push({ name: l.name, schedule: res.schedule, current: res.current });
  });

  const twVal = (state.holdings.tw || []).reduce((s, h) => s + h.shares * h.price, 0);
  const usValTwd = (state.holdings.us || []).reduce((s, h) => s + h.shares * h.price, 0) * fxUsd;
  const jpValTwd = (state.holdings.jp || []).reduce((s, h) => s + h.shares * h.price, 0) * fxJpy;
  const scTotal = (sc.shares || 0) * (sc.price || 0) + (sc.cash || 0);
  const totalCash = (co.twdDeposit || 0) + (co.usdDeposit || 0) * fxUsd + (co.jpyDeposit || 0) * fxJpy;
  const finAssets = twVal + usValTwd + jpValTwd + scTotal + (co.usBondUsd || 0) * fxUsd + (co.twdFund || 0);
  const investmentReportTotal = finAssets + totalCash + totalPaidPrincipal;
  const stdTotalAssets = finAssets + totalCash + (co.otherReceivable || 0) + (co.houseAreaPing || 0) * (co.housePricePerPing || 0);
  const trueNetWorth = stdTotalAssets - stdTotalLiabilities;

  const totalAnnualDividend =
    (state.holdings.tw || []).reduce((s, h) => s + h.shares * (h.annualDps || 0), 0) +
    (sc.shares || 0) * (sc.annualDps || 0);

  return {
    totalLoanInitial, stdTotalLiabilities, totalPaidPrincipal,
    monthlyLoanPayment, monthlyLoanInterest, monthlyLoanPrincipal,
    investmentReportTotal, stdTotalAssets, trueNetWorth, totalAnnualDividend,
    loanSchedules
  };
}

function calcLoanServer_(loan, refYM) {
  const P = Math.max(0, Number(loan.principal) || 0);
  const r = (Math.max(0, Number(loan.annualRate) || 0) / 100) / 12;
  const N = Math.max(1, Math.round(Number(loan.totalMonths) || 1));
  const G = Math.min(N - 1, Math.max(0, Math.round(Number(loan.graceMonths) || 0)));
  const repayMonths = N - G;
  const method = loan.method === "equal_principal" ? "equal_principal" : "annuity";
  const startParts = (loan.startDate || "2024-01").split("-").map(Number);
  const refParts = (refYM || "2026-10").split("-").map(Number);

  let fixedPMT = 0;
  if (method === "annuity") {
    fixedPMT = r === 0 ? P / repayMonths : (P * r * Math.pow(1 + r, repayMonths)) / (Math.pow(1 + r, repayMonths) - 1);
  }
  const fixedPrincipal = P / repayMonths;

  let bal = P, cumP = 0;
  const schedule = [];
  for (let p = 1; p <= N; p++) {
    const totM = startParts[0] * 12 + (startParts[1] - 1) + (p - 1);
    const ym = Math.floor(totM / 12) + "-" + String((totM % 12) + 1).padStart(2, "0");
    const opening = bal;
    const interest = Math.round(opening * r);
    let principalPaid = 0, payment = 0;
    if (p <= G) {
      payment = interest;
    } else if (p === N) {
      principalPaid = Math.round(opening);
      payment = principalPaid + interest;
    } else if (method === "annuity") {
      payment = Math.round(fixedPMT);
      principalPaid = Math.min(Math.round(opening), Math.max(0, payment - interest));
    } else {
      principalPaid = Math.min(Math.round(opening), Math.round(fixedPrincipal));
      payment = principalPaid + interest;
    }
    bal = Math.max(0, Math.round(opening - principalPaid));
    cumP += principalPaid;
    schedule.push({
      period: p, ym, openingBalance: Math.round(opening), payment, principalPaid, interest,
      endingBalance: bal, cumPrincipal: Math.round(cumP), progressPct: P > 0 ? (cumP / P) * 100 : 100
    });
  }

  const elapsed = (refParts[0] - startParts[0]) * 12 + (refParts[1] - startParts[1]) + 1;
  let current;
  if (elapsed <= 0) {
    current = { currentPeriod: 0, remainingBalance: P, paidPrincipal: 0, monthlyPayment: schedule[0].payment, monthlyInterest: schedule[0].interest, monthlyPrincipal: schedule[0].principalPaid };
  } else if (elapsed > N) {
    current = { currentPeriod: N, remainingBalance: 0, paidPrincipal: P, monthlyPayment: 0, monthlyInterest: 0, monthlyPrincipal: 0 };
  } else {
    const row = schedule[elapsed - 1];
    current = { currentPeriod: elapsed, remainingBalance: row.endingBalance, paidPrincipal: row.cumPrincipal, monthlyPayment: row.payment, monthlyInterest: row.interest, monthlyPrincipal: row.principalPaid };
  }
  return { schedule, current };
}
