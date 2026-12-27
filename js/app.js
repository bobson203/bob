/**
 * 個人資產與貸款現金流管理系統 — 主程式 (app.js)
 */
(function () {
  const STORAGE_KEY = "wealth_tracker_state_v2";
  const THEME_KEY = "wealth_tracker_theme_v1";

  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");
  const fmt2 = (n) => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const todayISO = () => new Date().toISOString().slice(0, 10);

  let state = loadLocalState();
  let activeTab = "overview";
  let activeMarket = "tw";
  let selectedLoanId = state.loans[0]?.id || null;
  let editingLoanId = null;
  let trajRange = "all";

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function loadLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return deepClone(window.DEMO_DATA);
  }

  function persistLocal() {
    state.meta.lastUpdated = todayISO();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  let toastTimer = null;
  function showToast(msg, duration = 3400) {
    const el = document.getElementById("globalToast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), duration);
  }

  // ==========================================
  // CORE REACTIVE FINANCIAL ENGINE
  // ==========================================
  function computeMetrics() {
    const fxUsd = Number(state.fx.USD) || 31.57;
    const fxJpy = Number(state.fx.JPY) || 0.1991;
    const co = state.cashAndOthers;
    const sc = state.savingsClub;

    // 1. Loans (auto amortized per period)
    const refYM = state.meta.loanRefMonth || todayISO().slice(0, 7);
    const loanPack = LoanEngine.summarizeAllLoans(state.loans, refYM);

    // 2. Holdings valuation
    const twVal = state.holdings.tw.reduce((s, h) => s + h.shares * h.price, 0);
    const usValUsd = state.holdings.us.reduce((s, h) => s + h.shares * h.price, 0);
    const usValTwd = usValUsd * fxUsd;
    const jpValJpy = state.holdings.jp.reduce((s, h) => s + h.shares * h.price, 0);
    const jpValTwd = jpValJpy * fxJpy;

    // 其他資產自動連動 2884.TW 現價（若台股表內有 2884）
    const esunStock = state.holdings.tw.find(h => (h.ticker || "").startsWith("2884"));
    const scPrice = esunStock ? esunStock.price : sc.price;
    const scStockVal = sc.shares * scPrice;
    const scTotal = scStockVal + (Number(sc.cash) || 0);
    const scProfit = scTotal - (Number(sc.totalCost) || 0);
    const scRoiPct = sc.totalCost > 0 ? (scProfit / sc.totalCost) * 100 : 0;

    const usBondTwd = (Number(co.usBondUsd) || 0) * fxUsd;
    const twdFund = Number(co.twdFund) || 0;
    const usdDepTwd = (Number(co.usdDeposit) || 0) * fxUsd;
    const jpyDepTwd = (Number(co.jpyDeposit) || 0) * fxJpy;
    const twdDep = Number(co.twdDeposit) || 0;
    const totalCash = twdDep + usdDepTwd + jpyDepTwd;

    // 原表「投資報表總額」口徑（含貸款差額＝累計已還本金）
    const investmentReportTotal =
      twVal + usValTwd + jpValTwd + scTotal + usBondTwd + twdFund + totalCash + loanPack.totals.totalPaidPrincipal;

    // 標準會計口徑資產負債表（剔除貸款差額重複列計，負債採實際剩餘本金）
    const totalFinancialAssets = twVal + usValTwd + jpValTwd + scTotal + usBondTwd + twdFund;
    const houseMarketVal = (Number(co.houseAreaPing) || 0) * (Number(co.housePricePerPing) || 0);
    const otherReceivable = Number(co.otherReceivable) || 0;
    const stdTotalAssets = totalCash + totalFinancialAssets + otherReceivable + houseMarketVal;
    const stdTotalLiabilities = loanPack.totals.totalRemaining;
    const trueNetWorth = stdTotalAssets - stdTotalLiabilities;
    const debtRatioPct = stdTotalAssets > 0 ? (stdTotalLiabilities / stdTotalAssets) * 100 : 0;

    // 幣別配置（投資報表口徑）
    const twdExposure = twVal + scTotal + twdFund + twdDep + loanPack.totals.totalPaidPrincipal;
    const usdExposureUsd = usValUsd + (Number(co.usBondUsd) || 0) + (Number(co.usdDeposit) || 0);
    const usdExposureTwd = usdExposureUsd * fxUsd;
    const jpyExposureJpy = jpValJpy + (Number(co.jpyDeposit) || 0);
    const jpyExposureTwd = jpyExposureJpy * fxJpy;

    // 股利計算
    const twDividends = state.holdings.tw.map(h => {
      const mv = h.shares * h.price;
      const annual = h.shares * (Number(h.annualDps) || 0);
      return {
        name: h.name,
        ticker: h.ticker,
        shares: h.shares,
        dps: Number(h.annualDps) || 0,
        annual,
        mv,
        yieldPct: mv > 0 ? (annual / mv) * 100 : 0
      };
    });
    const scDivAnnual = sc.shares * (Number(sc.annualDps) || 0);
    const allDividends = [
      ...twDividends,
      {
        name: sc.stockName || "玉山金",
        ticker: sc.ticker,
        shares: sc.shares,
        dps: Number(sc.annualDps) || 0,
        annual: scDivAnnual,
        mv: scStockVal,
        yieldPct: scStockVal > 0 ? (scDivAnnual / scStockVal) * 100 : 0
      }
    ];
    const totalAnnualDividend = allDividends.reduce((s, d) => s + d.annual, 0);
    const totalDivBaseMv = allDividends.reduce((s, d) => s + d.mv, 0);
    const avgDivYieldPct = totalDivBaseMv > 0 ? (totalAnnualDividend / totalDivBaseMv) * 100 : 0;

    // 00772B 月配息自動連動現金流量表
    const etf00772 = twDividends.find(d => (d.ticker || "").includes("00772B") || d.name.includes("中信"));
    const monthlyEtfDiv = etf00772 ? Math.round(etf00772.annual / 12) : 0;
    const twStockOnlyDiv = twDividends.reduce((s, d) => s + d.annual, 0) - (etf00772 ? etf00772.annual : 0);

    // 現金流量表計算（完全串接貸款當月本金與利息！）
    const cf = state.cashflow;
    const monthlyRent = (Number(cf.monthlyRent1) || 0) + (Number(cf.monthlyRent2) || 0);
    const monthlyIncome = (Number(cf.monthlySalary) || 0) + monthlyRent + monthlyEtfDiv;
    const monthlyInterestExp = loanPack.totals.monthlyInterest;
    const monthlyFixedExp = (Number(cf.salaryDeduction) || 0) + (Number(cf.houseExpense) || 0) + monthlyInterestExp;
    const monthlyPLSurplus = monthlyIncome - monthlyFixedExp;

    const monthlyDcaTotal = (cf.dcaItems || []).reduce((s, x) => s + (Number(x.monthlyAmount) || 0), 0);
    const monthlySavClub = Number(sc.monthlyContribution) || 0;
    const monthlyLoanPayment = loanPack.totals.monthlyPayment;
    const monthlyLoanPrincipal = loanPack.totals.monthlyPrincipal;

    const netWorkCF = (Number(cf.monthlySalary) || 0) - (Number(cf.salaryDeduction) || 0);
    const netInvestCF = monthlyRent + monthlyEtfDiv - monthlySavClub - monthlyDcaTotal - (Number(cf.houseExpense) || 0);
    const netFinCF = -monthlyLoanPayment;
    const monthlyNetCF = netWorkCF + netInvestCF + netFinCF;

    const monthlyLiving = (cf.livingExpenses || []).reduce((s, x) => s + (Number(x.unitPrice) || 0) * (Number(x.count) || 0), 0);
    const annualOneOff = (cf.annualOneOffExpenses || []).reduce((s, x) => s + (Number(x.amount) || 0) * (Number(x.count) || 0), 0);
    const guaranteedBonus = (Number(cf.guaranteedBonusUnit) || 0) * (Number(cf.guaranteedBonusCount) || 0);
    const annualGapBeforeVarBonus = monthlyNetCF * 12 + guaranteedBonus - monthlyLiving * 12 - annualOneOff;

    const annualBaseAccumulation =
      (monthlyDcaTotal + monthlyLoanPrincipal + monthlySavClub) * 12 +
      (Number(sc.quarterlyBonus) || 0) * (Number(sc.bonusFreqPerYear) || 0);

    const monthlyInflowRows = (cf.monthlyBonusPlan || []).map(row => {
      const base = monthlyIncome;
      const total = base + (row.savDiv || 0) + (row.fix2 || 0) + (row.bonus || 0) + (row.retain || 0);
      return { ...row, base, total };
    });
    const annualTotalCashInflow = monthlyInflowRows.reduce((s, r) => s + r.total, 0) + twStockOnlyDiv;

    return {
      fxUsd, fxJpy, refYM, loanPack,
      twVal, usValUsd, usValTwd, jpValJpy, jpValTwd,
      scPrice, scStockVal, scTotal, scProfit, scRoiPct,
      usBondTwd, twdFund, usdDepTwd, jpyDepTwd, twdDep, totalCash,
      investmentReportTotal, totalFinancialAssets, houseMarketVal, otherReceivable,
      stdTotalAssets, stdTotalLiabilities, trueNetWorth, debtRatioPct,
      twdExposure, usdExposureUsd, usdExposureTwd, jpyExposureJpy, jpyExposureTwd,
      allDividends, totalAnnualDividend, avgDivYieldPct, monthlyEtfDiv, twStockOnlyDiv,
      monthlyRent, monthlyIncome, monthlyInterestExp, monthlyFixedExp, monthlyPLSurplus,
      monthlyDcaTotal, monthlySavClub, monthlyLoanPayment, monthlyLoanPrincipal,
      netWorkCF, netInvestCF, netFinCF, monthlyNetCF,
      monthlyLiving, annualOneOff, guaranteedBonus, annualGapBeforeVarBonus,
      annualBaseAccumulation, monthlyInflowRows, annualTotalCashInflow
    };
  }

  // ==========================================
  // RENDERING ALL TABS
  // ==========================================
  function renderAll() {
    const m = computeMetrics();
    updateStatusBadges();
    renderOverview(m);
    renderLoansTab(m);
    renderTrajectoryTab(m);
    renderCashflowTab(m);
    requestAnimationFrame(() => renderActiveCharts(m));
  }

  function updateStatusBadges() {
    const syncEl = document.getElementById("syncStatusBadge");
    if (GoogleDriveSync.isConfigured()) {
      syncEl.textContent = "Google Drive 已設定";
      syncEl.className = "badge badge-success";
    } else if (state.meta.isDemo) {
      syncEl.textContent = "範例展示資料（未連雲端）";
      syncEl.className = "badge badge-warning";
    } else {
      syncEl.textContent = "本機個人資料（未連雲端）";
      syncEl.className = "badge badge-primary";
    }
    document.getElementById("priceSyncBadge").textContent = `收盤價：${state.meta.lastPriceSync || state.meta.lastUpdated}`;
  }

  function renderOverview(m) {
    document.getElementById("fxUsdInput").value = state.fx.USD;
    document.getElementById("fxJpyInput").value = state.fx.JPY;

    document.getElementById("overviewKpis").innerHTML = `
      <div class="card">
        <div class="kpi-label">真實個人淨資產 (標準會計口徑)</div>
        <div class="kpi-val tabular-nums text-success">NT$${fmt(m.trueNetWorth)}</div>
        <div class="kpi-sub">淨值比 ${(100 - m.debtRatioPct).toFixed(2)}% ・ 已扣除實際貸款餘額</div>
      </div>
      <div class="card">
        <div class="kpi-label">標準總資產 (金融 + 房產 + 現金)</div>
        <div class="kpi-val tabular-nums">NT$${fmt(m.stdTotalAssets)}</div>
        <div class="kpi-sub">金融投資 ${((m.totalFinancialAssets / m.stdTotalAssets) * 100).toFixed(1)}% ・ 房產 ${((m.houseMarketVal / m.stdTotalAssets) * 100).toFixed(1)}%</div>
      </div>
      <div class="card">
        <div class="kpi-label">實際貸款餘額 (基準月 ${m.refYM})</div>
        <div class="kpi-val tabular-nums text-error">NT$${fmt(m.stdTotalLiabilities)}</div>
        <div class="kpi-sub">負債比 ${m.debtRatioPct.toFixed(2)}% ・ 已還本金 ${fmt(m.loanPack.totals.totalPaidPrincipal)}</div>
      </div>
      <div class="card">
        <div class="kpi-label">投資報表總額 (原表口徑)</div>
        <div class="kpi-val tabular-nums">NT$${fmt(m.investmentReportTotal)}</div>
        <div class="kpi-sub">台股 ${fmt(m.twVal)} ・ 美股 ${fmt(m.usValTwd)} ・ 日股 ${fmt(m.jpValTwd)}</div>
      </div>
    `;

    // Balance Sheet
    const pct = (v) => m.stdTotalAssets > 0 ? ((v / m.stdTotalAssets) * 100).toFixed(2) + "%" : "0%";
    document.getElementById("balanceSheetBody").innerHTML = `
      <tr><td>金融投資部位 (台/美/日股、債、基金、其他資產)</td><td class="num">${fmt(m.totalFinancialAssets)}</td><td class="num">${pct(m.totalFinancialAssets)}</td><td class="text-muted">即時隨收盤價與匯率連動</td></tr>
      <tr><td>固定資產 — 房屋市價 (${state.cashAndOthers.houseAreaPing}坪)</td><td class="num">${fmt(m.houseMarketVal)}</td><td class="num">${pct(m.houseMarketVal)}</td><td class="text-muted">每坪 ${fmt(state.cashAndOthers.housePricePerPing)}</td></tr>
      <tr><td>現金及約當現金 (台/美/日存款)</td><td class="num">${fmt(m.totalCash)}</td><td class="num">${pct(m.totalCash)}</td><td class="text-muted">含台幣/美元/日圓存款</td></tr>
      <tr><td>其他應收款 (股東退回款)</td><td class="num">${fmt(m.otherReceivable)}</td><td class="num">${pct(m.otherReceivable)}</td><td class="text-muted">尚餘未收回金額</td></tr>
      <tr class="total-row"><td>標準總資產 (Total Assets)</td><td class="num">${fmt(m.stdTotalAssets)}</td><td class="num">100.00%</td><td class="text-muted">不含已還本金虛增項</td></tr>
      <tr><td class="text-error">長期負債 — 房貸剩餘餘額</td><td class="num text-error">-${fmt(m.loanPack.totals.longTermRemaining)}</td><td class="num">${pct(m.loanPack.totals.longTermRemaining)}</td><td class="text-muted">由貸款試算表自動帶入</td></tr>
      <tr><td class="text-error">短期負債 — 信貸剩餘餘額</td><td class="num text-error">-${fmt(m.loanPack.totals.shortTermRemaining)}</td><td class="num">${pct(m.loanPack.totals.shortTermRemaining)}</td><td class="text-muted">由貸款試算表自動帶入</td></tr>
      <tr class="total-row"><td class="text-success">真實個人淨資產 (Net Worth)</td><td class="num text-success">${fmt(m.trueNetWorth)}</td><td class="num text-success">${pct(m.trueNetWorth)}</td><td class="text-muted">資產 = 負債 + 淨資產</td></tr>
    `;

    // Currency bars
    const curTotal = m.investmentReportTotal || 1;
    const curs = [
      { label: "台幣部位 (TWD)", val: m.twdExposure, pct: (m.twdExposure / curTotal) * 100, color: "var(--c1)" },
      { label: `美金部位 (USD ${fmt(m.usdExposureUsd)})`, val: m.usdExposureTwd, pct: (m.usdExposureTwd / curTotal) * 100, color: "var(--c2)" },
      { label: `日幣部位 (JPY ${fmt(m.jpyExposureJpy)})`, val: m.jpyExposureTwd, pct: (m.jpyExposureTwd / curTotal) * 100, color: "var(--c3)" },
    ];
    document.getElementById("currencyBars").innerHTML = curs.map(c => `
      <div>
        <div class="row-between" style="font-size:12px;margin-bottom:4px;">
          <span>${c.label}</span>
          <span class="tabular-nums"><strong>NT$${fmt(c.val)}</strong> <span class="text-muted">(${c.pct.toFixed(1)}%)</span></span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${c.pct.toFixed(1)}%;background:${c.color};"></div></div>
      </div>
    `).join("");

    // Cash & others quick editable fields
    const coFields = [
      ["twdDeposit", "台幣存款 (TWD)"],
      ["usdDeposit", "美元存款 (USD)"],
      ["jpyDeposit", "日圓存款 (JPY)"],
      ["usBondUsd", "美債 (USD)"],
      ["twdFund", "台幣基金 (TWD)"],
      ["houseAreaPing", "房屋建坪"],
      ["housePricePerPing", "每坪市價 (TWD)"],
      ["otherReceivable", "其他應收款 (TWD)"]
    ];
    const formEl = document.getElementById("cashOthersForm");
    formEl.innerHTML = coFields.map(([k, lbl]) => `
      <div class="field">
        <label>${lbl}</label>
        <input type="number" step="any" data-co="${k}" class="input" value="${state.cashAndOthers[k] ?? 0}" />
      </div>
    `).join("");
    formEl.querySelectorAll("input[data-co]").forEach(inp => {
      inp.addEventListener("change", () => {
        state.cashAndOthers[inp.dataset.co] = Number(inp.value) || 0;
        persistLocal();
        renderAll();
      });
    });

    renderHoldingsTable(m);
  }

  function renderHoldingsTable(m) {
    const q = (document.getElementById("holdingSearchInput").value || "").trim().toLowerCase();
    const head = document.getElementById("holdingsHead");
    const body = document.getElementById("holdingsBody");

    if (activeMarket === "sav") {
      const sc = state.savingsClub;
      head.innerHTML = `<tr><th>項目</th><th>連動代號</th><th class="num">股數/金額</th><th class="num">現價 (TWD)</th><th class="num">市值 (TWD)</th><th class="num">投入成本</th><th class="num">帳面報酬率</th></tr>`;
      body.innerHTML = `
        <tr>
          <td>${sc.stockName}</td>
          <td><code>${sc.ticker}</code></td>
          <td class="num"><input type="number" class="input input-sm" id="scSharesInp" value="${sc.shares}" /></td>
          <td class="num">${fmt2(m.scPrice)}</td>
          <td class="num"><strong>${fmt(m.scStockVal)}</strong></td>
          <td class="num"><input type="number" class="input input-sm" id="scCostInp" value="${sc.totalCost}" /></td>
          <td class="num text-success"><strong>+${m.scRoiPct.toFixed(2)}%</strong></td>
        </tr>
        <tr>
          <td>其他資產現金</td>
          <td>-</td>
          <td class="num"><input type="number" class="input input-sm" id="scCashInp" value="${sc.cash}" /></td>
          <td class="num">1.00</td>
          <td class="num"><strong>${fmt(sc.cash)}</strong></td>
          <td class="num">-</td>
          <td class="num">-</td>
        </tr>
        <tr class="total-row">
          <td colspan="4">其他資產合計（獲利 +NT$${fmt(m.scProfit)}）</td>
          <td class="num">NT$${fmt(m.scTotal)}</td>
          <td class="num">NT$${fmt(sc.totalCost)}</td>
          <td class="num text-success">+${m.scRoiPct.toFixed(2)}%</td>
        </tr>
      `;
      document.getElementById("scSharesInp").onchange = (e) => { sc.shares = Number(e.target.value) || 0; persistLocal(); renderAll(); };
      document.getElementById("scCostInp").onchange = (e) => { sc.totalCost = Number(e.target.value) || 0; persistLocal(); renderAll(); };
      document.getElementById("scCashInp").onchange = (e) => { sc.cash = Number(e.target.value) || 0; persistLocal(); renderAll(); };
      return;
    }

    const list = state.holdings[activeMarket] || [];
    const curLabel = activeMarket === "tw" ? "TWD" : activeMarket === "us" ? "USD" : "JPY";
    const fx = activeMarket === "tw" ? 1 : activeMarket === "us" ? m.fxUsd : m.fxJpy;
    const totalOrig = list.reduce((s, h) => s + h.shares * h.price, 0) || 1;

    head.innerHTML = `<tr>
      <th>標的名稱</th>
      <th>Yahoo 代號</th>
      <th class="num">股數</th>
      <th class="num">現價 (${curLabel})</th>
      <th class="num">市值 (${curLabel})</th>
      <th class="num">換算台幣</th>
      <th class="num">佔比</th>
      ${activeMarket === "tw" ? `<th class="num">每股股利</th>` : ""}
      <th class="center">刪除</th>
    </tr>`;

    const filtered = list.filter(h => !q || h.name.toLowerCase().includes(q) || (h.ticker || "").toLowerCase().includes(q));
    body.innerHTML = filtered.map(h => {
      const mv = h.shares * h.price;
      const twd = mv * fx;
      const pct = (mv / totalOrig) * 100;
      return `
        <tr>
          <td><strong>${h.name}</strong></td>
          <td><input type="text" class="input input-sm" style="width:105px;text-align:left;" data-hid="${h.id}" data-field="ticker" value="${h.ticker || ""}" /></td>
          <td class="num"><input type="number" step="any" class="input input-sm" data-hid="${h.id}" data-field="shares" value="${h.shares}" /></td>
          <td class="num"><input type="number" step="any" class="input input-sm" data-hid="${h.id}" data-field="price" value="${h.price}" /></td>
          <td class="num">${activeMarket === "us" ? "$" + fmt2(mv) : fmt(mv)}</td>
          <td class="num"><strong>NT$${fmt(twd)}</strong></td>
          <td class="num">${pct.toFixed(2)}%</td>
          ${activeMarket === "tw" ? `<td class="num"><input type="number" step="0.01" class="input input-sm" style="width:72px;" data-hid="${h.id}" data-field="annualDps" value="${h.annualDps || 0}" /></td>` : ""}
          <td class="center"><button class="btn btn-danger" style="padding:3px 8px;" data-del-hid="${h.id}">✕</button></td>
        </tr>
      `;
    }).join("") + `
      <tr class="total-row">
        <td colspan="4">${activeMarket === "tw" ? "台股" : activeMarket === "us" ? "美股" : "日股"}合計（共 ${list.length} 檔）</td>
        <td class="num">${activeMarket === "us" ? "$" + fmt2(totalOrig) : fmt(totalOrig)}</td>
        <td class="num">NT$${fmt(totalOrig * fx)}</td>
        <td class="num">100.00%</td>
        ${activeMarket === "tw" ? `<td class="num">-</td>` : ""}
        <td></td>
      </tr>
    `;

    body.querySelectorAll("input[data-hid]").forEach(inp => {
      inp.addEventListener("change", () => {
        const h = list.find(x => x.id === inp.dataset.hid);
        if (!h) return;
        const f = inp.dataset.field;
        h[f] = f === "ticker" ? inp.value.trim() : (Number(inp.value) || 0);
        persistLocal();
        renderAll();
      });
    });

    body.querySelectorAll("button[data-del-hid]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (!confirm("確定刪除此筆持股？")) return;
        state.holdings[activeMarket] = list.filter(x => x.id !== btn.dataset.delHid);
        persistLocal();
        renderAll();
      });
    });
  }

  // ==========================================
  // TAB 2: 貸款條件試算與每期攤還表
  // ==========================================
  function renderLoansTab(m) {
    const lp = m.loanPack;
    document.getElementById("loanRefMonthInput").value = m.refYM;

    document.getElementById("loanKpis").innerHTML = `
      <div class="card">
        <div class="kpi-label">總剩餘本金 (${m.refYM})</div>
        <div class="kpi-val tabular-nums text-error">NT$${fmt(lp.totals.totalRemaining)}</div>
        <div class="kpi-sub">期初總額 NT$${fmt(lp.totals.totalInitial)}</div>
      </div>
      <div class="card">
        <div class="kpi-label">累計已還本金 (清償進度)</div>
        <div class="kpi-val tabular-nums text-success">NT$${fmt(lp.totals.totalPaidPrincipal)}</div>
        <div class="kpi-sub">整體清償進度 ${lp.totals.overallProgressPct.toFixed(2)}%</div>
      </div>
      <div class="card">
        <div class="kpi-label">當月總月付金 (本金 + 利息)</div>
        <div class="kpi-val tabular-nums">NT$${fmt(lp.totals.monthlyPayment)}</div>
        <div class="kpi-sub">本金 ${fmt(lp.totals.monthlyPrincipal)} ＋ 利息 ${fmt(lp.totals.monthlyInterest)}</div>
      </div>
      <div class="card">
        <div class="kpi-label">全期預估總利息支出</div>
        <div class="kpi-val tabular-nums text-warning">NT$${fmt(lp.totals.totalLifetimeInterest)}</div>
        <div class="kpi-sub">已自動串入資產負債表與現金流</div>
      </div>
    `;

    if (!selectedLoanId || !lp.results.some(r => r.loan.id === selectedLoanId)) {
      selectedLoanId = lp.results[0]?.loan.id || null;
    }

    const tbody = document.getElementById("loanSummaryBody");
    tbody.innerHTML = lp.results.map(r => {
      const l = r.loan, c = r.current;
      const isSel = l.id === selectedLoanId;
      return `
        <tr data-sel-loan="${l.id}" style="cursor:pointer;${isSel ? 'background:rgba(59,130,246,0.14);' : ''}">
          <td><strong>${l.name}</strong> ${isSel ? '<span class="badge badge-primary">檢視中</span>' : ''}</td>
          <td>${l.category === "short" ? "短期信貸" : "長期房貸"}</td>
          <td class="num">${fmt(l.principal)}</td>
          <td class="num">${Number(l.annualRate).toFixed(2)}%</td>
          <td class="center">${l.totalMonths}期${l.graceMonths ? ` (寬${l.graceMonths})` : ""}</td>
          <td class="center">${l.startDate}</td>
          <td class="num text-error"><strong>${fmt(c.remainingBalance)}</strong></td>
          <td class="num"><strong>${fmt(c.monthlyPayment)}</strong></td>
          <td class="num text-success">${fmt(c.monthlyPrincipal)}</td>
          <td class="num text-warning">${fmt(c.monthlyInterest)}</td>
          <td class="num">${c.progressPct.toFixed(1)}%</td>
          <td class="center" onclick="event.stopPropagation()">
            <button class="btn" style="padding:3px 8px;" data-edit-loan="${l.id}">編輯</button>
            <button class="btn btn-danger" style="padding:3px 8px;" data-del-loan="${l.id}">刪</button>
          </td>
        </tr>
      `;
    }).join("") + `
      <tr class="total-row">
        <td colspan="2">全部貸款合計 (${lp.results.length} 筆)</td>
        <td class="num">${fmt(lp.totals.totalInitial)}</td>
        <td colspan="3"></td>
        <td class="num text-error">${fmt(lp.totals.totalRemaining)}</td>
        <td class="num">${fmt(lp.totals.monthlyPayment)}</td>
        <td class="num text-success">${fmt(lp.totals.monthlyPrincipal)}</td>
        <td class="num text-warning">${fmt(lp.totals.monthlyInterest)}</td>
        <td class="num">${lp.totals.overallProgressPct.toFixed(1)}%</td>
        <td></td>
      </tr>
    `;

    tbody.querySelectorAll("tr[data-sel-loan]").forEach(tr => {
      tr.addEventListener("click", () => {
        selectedLoanId = tr.dataset.selLoan;
        renderLoansTab(computeMetrics());
        requestAnimationFrame(() => renderActiveCharts(computeMetrics()));
      });
    });
    tbody.querySelectorAll("button[data-edit-loan]").forEach(btn => {
      btn.addEventListener("click", () => openLoanModal(btn.dataset.editLoan));
    });
    tbody.querySelectorAll("button[data-del-loan]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (!confirm("確定刪除此筆貸款？")) return;
        state.loans = state.loans.filter(x => x.id !== btn.dataset.delLoan);
        persistLocal();
        renderAll();
      });
    });

    // Selected loan schedule table
    const activeRes = lp.results.find(r => r.loan.id === selectedLoanId);
    if (!activeRes) {
      document.getElementById("selectedLoanTitle").textContent = "尚無貸款資料";
      document.getElementById("selectedLoanMeta").textContent = "請點選上方「+ 新增貸款」建立貸款條件。";
      document.getElementById("loanScheduleBody").innerHTML = "";
      return;
    }

    const l = activeRes.loan;
    document.getElementById("selectedLoanTitle").textContent = `${l.name} — 每期本金與利息攤還趨勢`;
    document.getElementById("selectedLoanMeta").textContent =
      `本金 NT$${fmt(l.principal)} ｜ 利率 ${l.annualRate}% ｜ ${l.totalMonths} 期（寬限 ${l.graceMonths || 0} 期）｜ ${l.method === "equal_principal" ? "本金平均攤還" : "本息平均攤還"} ｜ 總利息 NT$${fmt(activeRes.totalInterest)} ｜ ${activeRes.current.status}`;
    document.getElementById("loanScheduleCount").textContent = `共 ${activeRes.schedule.length} 期`;

    document.getElementById("loanScheduleBody").innerHTML = activeRes.schedule.map(row => {
      const isCur = row.period === activeRes.current.currentPeriod;
      return `
        <tr style="${isCur ? 'background:rgba(16,185,129,0.18);font-weight:700;' : ''}">
          <td class="center">${row.period}${isCur ? ' ★' : ''}</td>
          <td class="center">${row.ym}</td>
          <td class="num">${fmt(row.openingBalance)}</td>
          <td class="num">${fmt(row.payment)}</td>
          <td class="num text-success">${fmt(row.principalPaid)}</td>
          <td class="num text-warning">${fmt(row.interest)}</td>
          <td class="num">${fmt(row.endingBalance)}</td>
          <td class="num">${fmt(row.cumPrincipal)}</td>
          <td class="num">${row.progressPct.toFixed(1)}%</td>
        </tr>
      `;
    }).join("");
  }

  // ==========================================
  // TAB 3: 資產軌跡
  // ==========================================
  function renderTrajectoryTab() {
    const pts = [...(state.trajectory || [])].sort((a, b) => a.date.localeCompare(b.date));
    if (!pts.length) return;
    const first = pts[0], last = pts[pts.length - 1];
    const years = Math.max(0.01, (new Date(last.date) - new Date(first.date)) / (365.25 * 86400000));
    const multiple = first.total > 0 ? last.total / first.total : 1;
    const cagr = years > 0.1 ? (Math.pow(multiple, 1 / years) - 1) * 100 : 0;

    let peak = 0, maxDD = 0;
    pts.forEach(p => {
      if (p.total > peak) peak = p.total;
      const dd = ((p.total - peak) / peak) * 100;
      if (dd < maxDD) maxDD = dd;
    });

    document.getElementById("trajKpis").innerHTML = `
      <div class="card">
        <div class="kpi-label">最新資產紀錄 (${last.date})</div>
        <div class="kpi-val tabular-nums">NT$${fmt(last.total)}</div>
        <div class="kpi-sub">起始 (${first.date})：NT$${fmt(first.total)}</div>
      </div>
      <div class="card">
        <div class="kpi-label">累計成長倍數 / 淨增額</div>
        <div class="kpi-val tabular-nums text-success">${multiple.toFixed(2)}×</div>
        <div class="kpi-sub text-success">+NT$${fmt(last.total - first.total)} (+${((multiple - 1) * 100).toFixed(1)}%)</div>
      </div>
      <div class="card">
        <div class="kpi-label">年化複合成長率 (CAGR)</div>
        <div class="kpi-val tabular-nums text-success">+${cagr.toFixed(2)}%</div>
        <div class="kpi-sub">共 ${pts.length} 筆有效紀錄 (${years.toFixed(1)} 年)</div>
      </div>
      <div class="card">
        <div class="kpi-label">歷史最大回撤 (Max DD)</div>
        <div class="kpi-val tabular-nums text-error">${maxDD.toFixed(2)}%</div>
        <div class="kpi-sub">由高點回落之最大跌幅</div>
      </div>
    `;

    // Year dropdown
    const yearsSet = [...new Set(pts.map(p => p.date.slice(0, 4)))].sort().reverse();
    const sel = document.getElementById("trajYearSelect");
    const prevSel = sel.value || "all";
    sel.innerHTML = `<option value="all">全部年度 (${pts.length}筆)</option>` + yearsSet.map(y => `<option value="${y}">${y}年</option>`).join("");
    sel.value = yearsSet.includes(prevSel) ? prevSel : "all";
    renderTrajRows(pts);
  }

  function renderTrajRows(pts) {
    const yf = document.getElementById("trajYearSelect").value;
    const v0 = pts[0]?.total || 1;
    const enriched = pts.map((p, i) => {
      const diff = i > 0 ? p.total - pts[i - 1].total : 0;
      const cum = ((p.total / v0) - 1) * 100;
      return { ...p, diff, cum };
    }).reverse();

    const filtered = enriched.filter(r => yf === "all" || r.date.startsWith(yf));
    document.getElementById("trajTableBody").innerHTML = filtered.map(r => `
      <tr>
        <td style="font-family:monospace;">${r.date}</td>
        <td class="num"><strong>${fmt(r.total)}</strong></td>
        <td class="num ${r.diff > 0 ? 'text-success' : r.diff < 0 ? 'text-error' : 'text-muted'}">${r.diff > 0 ? '+' : ''}${fmt(r.diff)}</td>
        <td class="num">+${r.cum.toFixed(1)}%</td>
        <td>${r.note ? `<span class="badge badge-primary">${r.note}</span>` : ""}</td>
      </tr>
    `).join("");
  }

  // ==========================================
  // TAB 4: 現金流量表
  // ==========================================
  function renderCashflowTab(m) {
    const cf = state.cashflow;
    const goalPct = cf.annualTargetAccumulation > 0 ? (m.annualBaseAccumulation / cf.annualTargetAccumulation) * 100 : 0;

    document.getElementById("cfKpis").innerHTML = `
      <div class="card">
        <div class="kpi-label">每月經常性收入</div>
        <div class="kpi-val tabular-nums">NT$${fmt(m.monthlyIncome)}</div>
        <div class="kpi-sub">薪資 ${fmt(cf.monthlySalary)} + 租金 ${fmt(m.monthlyRent)} + ETF息 ${fmt(m.monthlyEtfDiv)}</div>
      </div>
      <div class="card">
        <div class="kpi-label">年度基礎資產累計 (含貸款本金)</div>
        <div class="kpi-val tabular-nums text-success">NT$${fmt(m.annualBaseAccumulation)}</div>
        <div class="kpi-sub text-success">目標 ${fmt(cf.annualTargetAccumulation)} ・ 達成率 ${goalPct.toFixed(1)}%</div>
      </div>
      <div class="card">
        <div class="kpi-label">預估全年股利 (台股 + 其他資產)</div>
        <div class="kpi-val tabular-nums text-success">NT$${fmt(m.totalAnnualDividend)}</div>
        <div class="kpi-sub">平均殖利率 ${m.avgDivYieldPct.toFixed(2)}% (月均 ${fmt(m.totalAnnualDividend / 12)})</div>
      </div>
      <div class="card">
        <div class="kpi-label">全年預估總現金流入</div>
        <div class="kpi-val tabular-nums">NT$${fmt(m.annualTotalCashInflow)}</div>
        <div class="kpi-sub">含月收、獎金、保留款與台股股息</div>
      </div>
    `;

    document.getElementById("cfActivityBody").innerHTML = `
      <tr class="total-row"><td>工作現金流淨額 (薪資 − 雜支)</td><td class="num text-success">+${fmt(m.netWorkCF)}</td><td class="num text-success">+${fmt(m.netWorkCF * 12)}</td></tr>
      <tr><td class="text-muted">　投資流入：租金 (${fmt(m.monthlyRent)}) + ETF月配息 (${fmt(m.monthlyEtfDiv)})</td><td class="num">+${fmt(m.monthlyRent + m.monthlyEtfDiv)}</td><td class="num">+${fmt((m.monthlyRent + m.monthlyEtfDiv) * 12)}</td></tr>
      <tr><td class="text-muted">　投資流出：定期定額 (${fmt(m.monthlyDcaTotal)}) + 其他資產 (${fmt(m.monthlySavClub)}) + 房支</td><td class="num">-${fmt(m.monthlyDcaTotal + m.monthlySavClub + (Number(cf.houseExpense) || 0))}</td><td class="num">-${fmt((m.monthlyDcaTotal + m.monthlySavClub + (Number(cf.houseExpense) || 0)) * 12)}</td></tr>
      <tr class="total-row"><td>投資現金流淨額</td><td class="num text-error">${fmt(m.netInvestCF)}</td><td class="num text-error">${fmt(m.netInvestCF * 12)}</td></tr>
      <tr><td class="text-muted">　貸款還本金 (${fmt(m.monthlyLoanPrincipal)}) ＋ 利息費用 (${fmt(m.monthlyInterestExp)})</td><td class="num">-${fmt(m.monthlyLoanPayment)}</td><td class="num">-${fmt(m.monthlyLoanPayment * 12)}</td></tr>
      <tr class="total-row"><td>融資現金流淨額（即時連動貸款試算表）</td><td class="num text-error">${fmt(m.netFinCF)}</td><td class="num text-error">${fmt(m.netFinCF * 12)}</td></tr>
      <tr class="total-row"><td>經常性月淨現金流 (未含生活費 ${fmt(m.monthlyLiving)})</td><td class="num ${m.monthlyNetCF >= 0 ? 'text-success' : 'text-error'}">${fmt(m.monthlyNetCF)}</td><td class="num ${m.monthlyNetCF >= 0 ? 'text-success' : 'text-error'}">${fmt(m.monthlyNetCF * 12)}</td></tr>
      <tr><td>計入生活費、保險稅金與保證2個月獎金後（未含變動獎金）</td><td class="num text-muted">-</td><td class="num ${m.annualGapBeforeVarBonus >= 0 ? 'text-success' : 'text-error'}"><strong>${fmt(m.annualGapBeforeVarBonus)}</strong></td></tr>
    `;

    // Dividends Table
    const divSorted = [...m.allDividends].filter(d => d.annual > 0).sort((a, b) => b.annual - a.annual);
    document.getElementById("divTableBody").innerHTML = divSorted.map(d => `
      <tr>
        <td>${d.name}</td>
        <td class="num">${fmt(d.shares)}</td>
        <td class="num">${d.dps.toFixed(2)}</td>
        <td class="num text-success"><strong>${fmt(d.annual)}</strong></td>
        <td class="num">${d.yieldPct.toFixed(2)}%</td>
      </tr>
    `).join("") + `
      <tr class="total-row">
        <td colspan="3">合計預估年股利</td>
        <td class="num text-success">NT$${fmt(m.totalAnnualDividend)}</td>
        <td class="num">${m.avgDivYieldPct.toFixed(2)}%</td>
      </tr>
    `;

    // DCA Table
    document.getElementById("dcaTargetSubtitle").textContent =
      `年度目標 NT$${fmt(cf.annualTargetAccumulation)}，目前年化累積 NT$${fmt(m.annualBaseAccumulation)}（達成率 ${goalPct.toFixed(1)}%）`;
    const dcaAll = [
      { name: "房信貸本金償還 (連動貸款表)", cat: "負債減少", m: m.monthlyLoanPrincipal, y: m.monthlyLoanPrincipal * 12 },
      { name: "其他資產 (含年度加碼)", cat: "其他資產", m: m.monthlySavClub, y: m.monthlySavClub * 12 + (state.savingsClub.quarterlyBonus || 0) * (state.savingsClub.bonusFreqPerYear || 0) },
      ...(cf.dcaItems || []).map(x => ({ name: x.name, cat: x.category, m: x.monthlyAmount, y: x.monthlyAmount * 12 }))
    ];
    const dcaTotY = dcaAll.reduce((s, d) => s + d.y, 0) || 1;
    document.getElementById("dcaTableBody").innerHTML = dcaAll.map(d => `
      <tr>
        <td>${d.name}</td>
        <td class="text-muted">${d.cat}</td>
        <td class="num">${fmt(d.m)}</td>
        <td class="num">${fmt(d.y)}</td>
        <td class="num">${((d.y / dcaTotY) * 100).toFixed(1)}%</td>
      </tr>
    `).join("") + `
      <tr class="total-row">
        <td colspan="2">合計年度基礎資產累計</td>
        <td class="num">${fmt(dcaAll.reduce((s, d) => s + d.m, 0))}</td>
        <td class="num text-success">NT$${fmt(dcaTotY)}</td>
        <td class="num">100.0%</td>
      </tr>
    `;

    // Living + Annual Expenses
    document.getElementById("expenseTableBody").innerHTML =
      (cf.livingExpenses || []).map(x => `
        <tr><td>生活費：${x.name}</td><td class="num">${fmt(x.unitPrice)}</td><td class="num">每月 ${x.count} 次</td><td class="num">${fmt(x.unitPrice * x.count * 12)}</td></tr>
      `).join("") +
      (cf.annualOneOffExpenses || []).map(x => `
        <tr><td>固定支出：${x.name}</td><td class="num">${fmt(x.amount)}</td><td class="num">每年 ${x.count} 次</td><td class="num">${fmt(x.amount * x.count)}</td></tr>
      `).join("") + `
      <tr class="total-row">
        <td colspan="3">生活費與年度固定支出合計</td>
        <td class="num text-error">NT$${fmt(m.monthlyLiving * 12 + m.annualOneOff)}</td>
      </tr>
    `;
  }

  // ==========================================
  // CHARTS RENDERING FOR ACTIVE TAB
  // ==========================================
  function renderActiveCharts(m) {
    const pal = Charts.getPalette();
    if (activeTab === "overview") {
      Charts.drawDonut("chartDonutAlloc", "legendDonutAlloc", [
        { label: "台股", value: m.twVal },
        { label: "美股", value: m.usValTwd },
        { label: "其他資產", value: m.scTotal },
        { label: "日股", value: m.jpValTwd },
        { label: "貸款已還本金", value: m.loanPack.totals.totalPaidPrincipal },
        { label: "現金存款", value: m.totalCash },
        { label: "美債與基金", value: m.usBondTwd + m.twdFund }
      ], "投資報表總計", (m.investmentReportTotal / 10000).toFixed(0) + " 萬");

      // Combine Top 10 single holdings (merging 玉山金現股 + 其他資產)
      const combined = [];
      state.holdings.tw.forEach(h => {
        if ((h.ticker || "").startsWith("2884")) {
          combined.push({ label: "玉山金 (含其他資產)", sub: "台股 + 其他資產", value: h.shares * h.price + m.scStockVal, colorIdx: 2 });
        } else {
          combined.push({ label: h.name, sub: "台股", value: h.shares * h.price, colorIdx: 0 });
        }
      });
      state.holdings.us.forEach(h => combined.push({ label: h.name, sub: "美股", value: h.shares * h.price * m.fxUsd, colorIdx: 1 }));
      state.holdings.jp.forEach(h => combined.push({ label: h.name, sub: "日股", value: h.shares * h.price * m.fxJpy, colorIdx: 3 }));
      combined.sort((a, b) => b.value - a.value);
      Charts.drawHorizontalBar("chartTop10", combined.slice(0, 10));
    }

    if (activeTab === "loans") {
      const activeRes = m.loanPack.results.find(r => r.loan.id === selectedLoanId);
      if (!activeRes) return;
      const mode = document.getElementById("loanChartGranularity").value;
      if (mode === "monthly24") {
        const startIdx = Math.max(0, (activeRes.current.currentPeriod || 1) - 1);
        const slice = activeRes.schedule.slice(startIdx, startIdx + 24);
        Charts.drawStackedBars("chartLoanAmort", slice.map(s => s.ym), [
          { name: "償還本金", values: slice.map(s => s.principalPaid), color: pal.success },
          { name: "利息費用", values: slice.map(s => s.interest), color: pal.warning }
        ]);
      } else {
        const byY = {};
        activeRes.schedule.forEach(s => {
          const y = s.ym.slice(0, 4);
          if (!byY[y]) byY[y] = { p: 0, i: 0 };
          byY[y].p += s.principalPaid;
          byY[y].i += s.interest;
        });
        const yrs = Object.keys(byY).sort();
        Charts.drawStackedBars("chartLoanAmort", yrs, [
          { name: "年度償還本金", values: yrs.map(y => byY[y].p), color: pal.success },
          { name: "年度利息費用", values: yrs.map(y => byY[y].i), color: pal.warning }
        ]);
      }
    }

    if (activeTab === "trajectory") {
      let pts = [...(state.trajectory || [])].sort((a, b) => a.date.localeCompare(b.date));
      if (pts.length) {
        const lastTs = new Date(pts[pts.length - 1].date).getTime();
        if (trajRange === "3y") pts = pts.filter(p => new Date(p.date).getTime() >= lastTs - 3 * 365.25 * 86400000);
        if (trajRange === "1y") pts = pts.filter(p => new Date(p.date).getTime() >= lastTs - 365.25 * 86400000);
        Charts.drawAreaLine("chartTrajLine", pts, true);

        const allPts = [...state.trajectory].sort((a, b) => a.date.localeCompare(b.date));
        const byYear = {};
        allPts.forEach(p => {
          const y = p.date.slice(0, 4);
          if (!byYear[y]) byYear[y] = [];
          byYear[y].push(p.total);
        });
        const yrs = Object.keys(byYear).sort();
        const ends = [], diffs = [];
        let prev = null;
        yrs.forEach(y => {
          const arr = byYear[y];
          const st = prev !== null ? prev : arr[0];
          const en = arr[arr.length - 1];
          ends.push(en);
          diffs.push(Math.max(0, en - st));
          prev = en;
        });
        Charts.drawGroupedBars("chartAnnualBars", yrs, [
          { name: "年底資產", values: ends, color: pal.c[0] },
          { name: "年度淨增額", values: diffs, color: pal.c[1] }
        ]);
      }
    }

    if (activeTab === "cashflow") {
      const series = [
        { name: "經常月收(薪/租/ETF)", values: m.monthlyInflowRows.map(r => r.base), color: pal.c[0] },
        { name: "其他資產配息", values: m.monthlyInflowRows.map(r => r.savDiv || 0), color: pal.c[5] },
        { name: "固定2個月", values: m.monthlyInflowRows.map(r => r.fix2 || 0), color: pal.c[3] },
        { name: "季度獎金", values: m.monthlyInflowRows.map(r => r.bonus || 0), color: pal.c[1] },
        { name: "保留50%", values: m.monthlyInflowRows.map(r => r.retain || 0), color: pal.c[2] }
      ];
      document.getElementById("monthlyCfLegend").innerHTML = series.map(s => `
        <span style="display:inline-flex;align-items:center;gap:5px;"><span style="width:10px;height:10px;border-radius:2px;background:${s.color}"></span>${s.name}</span>
      `).join("");
      Charts.drawStackedBars("chartMonthlyCf", m.monthlyInflowRows.map(r => `${r.month}月`), series);

      const divSorted = [...m.allDividends].filter(d => d.annual > 0).sort((a, b) => b.annual - a.annual);
      Charts.drawHorizontalBar("chartDividends", divSorted.map((d, i) => ({
        label: d.name,
        sub: `殖利率 ${d.yieldPct.toFixed(2)}%`,
        value: d.annual,
        valueLabel: `${(d.annual / 10000).toFixed(1)}萬 (${d.yieldPct.toFixed(1)}%)`,
        colorIdx: i === 0 ? 1 : 0
      })));
    }
  }

  // ==========================================
  // LOAN MODAL LOGIC
  // ==========================================
  function readLoanModalValues() {
    return {
      id: editingLoanId || "loan_" + Date.now(),
      name: document.getElementById("lmName").value.trim() || "未命名貸款",
      category: document.getElementById("lmCategory").value,
      principal: Number(document.getElementById("lmPrincipal").value) || 0,
      annualRate: Number(document.getElementById("lmRate").value) || 0,
      totalMonths: Math.max(1, Number(document.getElementById("lmTotalMonths").value) || 12),
      graceMonths: Math.max(0, Number(document.getElementById("lmGraceMonths").value) || 0),
      startDate: document.getElementById("lmStartDate").value || todayISO().slice(0, 7),
      method: document.getElementById("lmMethod").value
    };
  }

  function updateLoanPreview() {
    const draft = readLoanModalValues();
    const res = LoanEngine.calculateLoanSchedule(draft, state.meta.loanRefMonth);
    document.getElementById("loanPreviewBox").innerHTML = `
      <div style="font-weight:700;margin-bottom:6px;">即時試算預覽（基準月 ${state.meta.loanRefMonth}｜${res.current.status}）</div>
      <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;" class="tabular-nums">
        <div>當期月付金：<strong>NT$${fmt(res.current.monthlyPayment)}</strong></div>
        <div>當期本金 / 利息：<span class="text-success">${fmt(res.current.monthlyPrincipal)}</span> / <span class="text-warning">${fmt(res.current.monthlyInterest)}</span></div>
        <div>基準月剩餘本金：<strong class="text-error">NT$${fmt(res.current.remainingBalance)}</strong></div>
        <div>全期總利息成本：<strong>NT$${fmt(res.totalInterest)}</strong></div>
      </div>
    `;
  }

  function openLoanModal(loanId = null) {
    editingLoanId = loanId;
    const existing = loanId ? state.loans.find(l => l.id === loanId) : null;
    document.getElementById("loanModalTitle").textContent = existing ? `編輯貸款條件 — ${existing.name}` : "新增貸款並自動試算每期本息";
    document.getElementById("lmName").value = existing ? existing.name : "";
    document.getElementById("lmCategory").value = existing ? existing.category : "long";
    document.getElementById("lmPrincipal").value = existing ? existing.principal : 5000000;
    document.getElementById("lmRate").value = existing ? existing.annualRate : 2.18;
    document.getElementById("lmTotalMonths").value = existing ? existing.totalMonths : 360;
    document.getElementById("lmGraceMonths").value = existing ? (existing.graceMonths || 0) : 0;
    document.getElementById("lmStartDate").value = existing ? existing.startDate : todayISO().slice(0, 7);
    document.getElementById("lmMethod").value = existing ? (existing.method || "annuity") : "annuity";
    document.getElementById("loanModal").classList.remove("hidden");
    updateLoanPreview();
  }

  ["lmName", "lmCategory", "lmPrincipal", "lmRate", "lmTotalMonths", "lmGraceMonths", "lmStartDate", "lmMethod"].forEach(id => {
    document.getElementById(id).addEventListener("input", updateLoanPreview);
    document.getElementById(id).addEventListener("change", updateLoanPreview);
  });

  document.getElementById("saveLoanModal").addEventListener("click", () => {
    const item = readLoanModalValues();
    if (editingLoanId) {
      const idx = state.loans.findIndex(l => l.id === editingLoanId);
      if (idx >= 0) state.loans[idx] = item;
    } else {
      state.loans.push(item);
    }
    selectedLoanId = item.id;
    persistLocal();
    document.getElementById("loanModal").classList.add("hidden");
    renderAll();
    showToast(`已更新「${item.name}」並自動串入資產總覽與現金流量表！`);
  });

  // ==========================================
  // GOOGLE DRIVE SYNC & LIVE STOCK PRICE UPDATES
  // ==========================================
  async function handleSaveToDrive() {
    if (!GoogleDriveSync.isConfigured()) {
      openDriveModal();
      showToast("請先貼上您的 Google Apps Script 網址以啟用雲端寫入");
      return;
    }
    const btn = document.getElementById("btnSaveDrive");
    btn.disabled = true;
    btn.textContent = "☁ 寫入中...";
    try {
      const m = computeMetrics();
      const summaryPayload = {
        investmentReportTotal: m.investmentReportTotal,
        stdTotalAssets: m.stdTotalAssets,
        stdTotalLiabilities: m.stdTotalLiabilities,
        trueNetWorth: m.trueNetWorth,
        monthlyLoanPayment: m.monthlyLoanPayment,
        monthlyLoanInterest: m.monthlyInterestExp,
        monthlyLoanPrincipal: m.monthlyLoanPrincipal,
        totalAnnualDividend: m.totalAnnualDividend,
        loanSchedules: m.loanPack.results.map(r => ({
          name: r.loan.name,
          category: r.loan.category,
          principal: r.loan.principal,
          annualRate: r.loan.annualRate,
          totalMonths: r.loan.totalMonths,
          current: r.current,
          schedule: r.schedule
        }))
      };
      await GoogleDriveSync.saveToGoogleDrive(state, summaryPayload);
      showToast("已成功寫入 Google Drive（JSON 備份 + 四大工作表與每期貸款攤還表）！");
    } catch (err) {
      showToast("同步失敗：" + err.message, 5000);
    } finally {
      btn.disabled = false;
      btn.textContent = "☁ 寫入 Google Drive";
    }
  }

  async function handleLoadFromDrive() {
    if (!GoogleDriveSync.isConfigured()) {
      openDriveModal();
      return;
    }
    const btn = document.getElementById("btnLoadDrive");
    btn.disabled = true;
    btn.textContent = "↓ 讀取中...";
    try {
      const res = await GoogleDriveSync.loadFromGoogleDrive();
      if (res.state) {
        state = res.state;
        persistLocal();
        renderAll();
        showToast("已從 Google Drive 載入最新資料與收盤價！");
      } else {
        showToast("Google Drive 尚未有存檔，請先點選「寫入 Google Drive」建立初始檔。", 4500);
      }
    } catch (err) {
      showToast("讀取失敗：" + err.message, 5000);
    } finally {
      btn.disabled = false;
      btn.textContent = "↓ 讀取雲端";
    }
  }

  async function handleUpdateMarketPrices() {
    if (!GoogleDriveSync.isConfigured()) {
      openDriveModal();
      showToast("更新台/美/日股收盤價需先設定 Google Apps Script 網址（免費且免 CORS）", 5000);
      return;
    }
    const btn = document.getElementById("btnUpdatePrices");
    btn.disabled = true;
    btn.textContent = "⟳ 抓取收盤價中...";
    try {
      const tickers = new Set(["USDTWD=X", "JPYTWD=X", "JPY=X"]);
      ["tw", "us", "jp"].forEach(mk => {
        state.holdings[mk].forEach(h => {
          if (h.autoPrice !== false && h.ticker) tickers.add(h.ticker);
        });
      });
      const res = await GoogleDriveSync.fetchLiveQuotesViaGas([...tickers]);
      const quotes = res.quotes || {};
      let updatedCount = 0;

      if (quotes["USDTWD=X"]) state.fx.USD = Number(quotes["USDTWD=X"].toFixed(4));
      if (quotes["JPYTWD=X"]) {
        state.fx.JPY = Number(quotes["JPYTWD=X"].toFixed(5));
      } else if (quotes["USDTWD=X"] && quotes["JPY=X"]) {
        state.fx.JPY = Number((quotes["USDTWD=X"] / quotes["JPY=X"]).toFixed(5));
      }

      ["tw", "us", "jp"].forEach(mk => {
        state.holdings[mk].forEach(h => {
          if (h.autoPrice !== false && h.ticker && quotes[h.ticker] != null) {
            h.price = Number(quotes[h.ticker]);
            updatedCount++;
          }
        });
      });

      const esun = state.holdings.tw.find(h => (h.ticker || "").startsWith("2884"));
      if (esun) state.savingsClub.price = esun.price;

      state.meta.lastPriceSync = new Date().toLocaleString("zh-TW", { hour12: false });
      persistLocal();
      renderAll();
      showToast(`已更新 ${updatedCount} 檔台/美/日股收盤價與即時匯率（USD ${state.fx.USD} / JPY ${state.fx.JPY}）！`);
    } catch (err) {
      showToast("報價更新失敗：" + err.message, 5000);
    } finally {
      btn.disabled = false;
      btn.textContent = "⟳ 更新台美日股價";
    }
  }

  function getPairingUrl() {
    const cfg = GoogleDriveSync.getConfig();
    if (!cfg.gasUrl) return "";
    const base = location.origin + location.pathname;
    const hash = new URLSearchParams({ gas: cfg.gasUrl, token: cfg.apiToken || "" }).toString();
    return `${base}#${hash}`;
  }

  function renderPairingQr() {
    const url = getPairingUrl();
    const wrap = document.getElementById("qrCanvasWrap");
    const hint = document.getElementById("qrEmptyHint");
    const canvas = document.getElementById("pairingQrCanvas");
    if (!url || !window.LocalQRCode) {
      wrap.classList.add("hidden");
      hint.classList.remove("hidden");
      return;
    }
    wrap.classList.remove("hidden");
    hint.classList.add("hidden");
    try {
      LocalQRCode.renderToCanvas(canvas, url, 240);
    } catch (e) {
      hint.textContent = "QR Code 產生失敗：" + e.message;
      wrap.classList.add("hidden");
      hint.classList.remove("hidden");
    }
  }

  function openDriveModal(focusQr = false) {
    const cfg = GoogleDriveSync.getConfig();
    document.getElementById("gasUrlInput").value = cfg.gasUrl || "";
    document.getElementById("gasTokenInput").value = cfg.apiToken || "";
    document.getElementById("driveModal").classList.remove("hidden");
    renderPairingQr();
    if (focusQr) {
      document.getElementById("qrPairingBox").scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  // ==========================================
  // EVENT LISTENERS
  // ==========================================
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      activeTab = btn.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b === btn));
      ["overview", "loans", "trajectory", "cashflow"].forEach(id => {
        document.getElementById("tab-" + id).classList.toggle("hidden", id !== activeTab);
      });
      Charts.hideTip();
      requestAnimationFrame(() => renderActiveCharts(computeMetrics()));
    });
  });

  document.querySelectorAll("#marketSubtabs .subtab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      activeMarket = btn.dataset.market;
      document.querySelectorAll("#marketSubtabs .subtab-btn").forEach(b => b.classList.toggle("active", b === btn));
      renderHoldingsTable(computeMetrics());
    });
  });

  document.getElementById("holdingSearchInput").addEventListener("input", () => renderHoldingsTable(computeMetrics()));
  document.getElementById("fxUsdInput").addEventListener("change", (e) => { state.fx.USD = Number(e.target.value) || 31.57; persistLocal(); renderAll(); });
  document.getElementById("fxJpyInput").addEventListener("change", (e) => { state.fx.JPY = Number(e.target.value) || 0.1991; persistLocal(); renderAll(); });
  document.getElementById("loanRefMonthInput").addEventListener("change", (e) => { state.meta.loanRefMonth = e.target.value; persistLocal(); renderAll(); });
  document.getElementById("loanChartGranularity").addEventListener("change", () => renderActiveCharts(computeMetrics()));

  document.getElementById("btnAddLoan").addEventListener("click", () => openLoanModal(null));
  document.getElementById("closeLoanModal").addEventListener("click", () => document.getElementById("loanModal").classList.add("hidden"));
  document.getElementById("cancelLoanModal").addEventListener("click", () => document.getElementById("loanModal").classList.add("hidden"));

  document.getElementById("btnDriveSettings").addEventListener("click", () => openDriveModal(false));
  document.getElementById("btnMobileQr").addEventListener("click", () => openDriveModal(true));
  document.getElementById("closeDriveModal").addEventListener("click", () => document.getElementById("driveModal").classList.add("hidden"));
  document.getElementById("cancelDriveModal").addEventListener("click", () => document.getElementById("driveModal").classList.add("hidden"));
  document.getElementById("saveDriveModal").addEventListener("click", () => {
    GoogleDriveSync.saveConfig({
      gasUrl: document.getElementById("gasUrlInput").value,
      apiToken: document.getElementById("gasTokenInput").value
    });
    updateStatusBadges();
    renderPairingQr();
    showToast("已儲存 Google Drive 連線設定，並更新手機掃碼 QR Code！");
  });
  document.getElementById("btnCopyPairingUrl").addEventListener("click", async () => {
    const url = getPairingUrl();
    if (!url) return showToast("尚未設定 Google Drive 連線網址");
    try {
      await navigator.clipboard.writeText(url);
      showToast("已複製一次性綁定網址（請勿透過公開短網址轉發）");
    } catch {
      prompt("請手動複製下方綁定網址：", url);
    }
  });
  document.getElementById("btnCopyShortUrl").addEventListener("click", async () => {
    const shortUrl = location.origin + location.pathname;
    try {
      await navigator.clipboard.writeText(shortUrl);
      showToast("已複製平常短網址：" + shortUrl);
    } catch {
      prompt("請手動複製平常短網址：", shortUrl);
    }
  });
  document.getElementById("btnTestDriveConn").addEventListener("click", async () => {
    GoogleDriveSync.saveConfig({
      gasUrl: document.getElementById("gasUrlInput").value,
      apiToken: document.getElementById("gasTokenInput").value
    });
    try {
      const r = await GoogleDriveSync.loadFromGoogleDrive();
      showToast("連線成功！Google Apps Script 運作正常。" + (r.state ? "（已偵測到雲端存檔）" : "（尚無存檔，可立即寫入）"));
    } catch (err) {
      showToast("連線測試失敗：" + err.message, 5000);
    }
  });

  document.getElementById("btnSaveDrive").addEventListener("click", handleSaveToDrive);
  document.getElementById("btnSyncLoansToDrive").addEventListener("click", handleSaveToDrive);
  document.getElementById("btnLoadDrive").addEventListener("click", handleLoadFromDrive);
  document.getElementById("btnUpdatePrices").addEventListener("click", handleUpdateMarketPrices);

  // Add Holding Modal
  document.getElementById("btnAddHolding").addEventListener("click", () => {
    if (activeMarket !== "sav") document.getElementById("hmMarket").value = activeMarket;
    document.getElementById("hmName").value = "";
    document.getElementById("hmTicker").value = "";
    document.getElementById("hmShares").value = "";
    document.getElementById("hmPrice").value = "";
    document.getElementById("hmDps").value = "0";
    document.getElementById("holdingModal").classList.remove("hidden");
  });
  document.getElementById("closeHoldingModal").addEventListener("click", () => document.getElementById("holdingModal").classList.add("hidden"));
  document.getElementById("cancelHoldingModal").addEventListener("click", () => document.getElementById("holdingModal").classList.add("hidden"));
  document.getElementById("saveHoldingModal").addEventListener("click", () => {
    const mk = document.getElementById("hmMarket").value;
    const item = {
      id: mk + "_" + Date.now(),
      name: document.getElementById("hmName").value.trim() || "新標的",
      ticker: document.getElementById("hmTicker").value.trim().toUpperCase(),
      shares: Number(document.getElementById("hmShares").value) || 0,
      price: Number(document.getElementById("hmPrice").value) || 0,
      autoPrice: true
    };
    if (mk === "tw") item.annualDps = Number(document.getElementById("hmDps").value) || 0;
    state.holdings[mk].push(item);
    activeMarket = mk;
    persistLocal();
    document.getElementById("holdingModal").classList.add("hidden");
    renderAll();
    showToast(`已新增「${item.name}」至持股清單！`);
  });

  // Snapshot today to trajectory
  document.getElementById("btnSnapshotToday").addEventListener("click", () => {
    const m = computeMetrics();
    const dt = todayISO();
    const note = prompt("可輸入今日事件備註（可留白）：", "") || "";
    const existing = state.trajectory.find(t => t.date === dt);
    if (existing) {
      existing.total = Math.round(m.investmentReportTotal * 100) / 100;
      if (note) existing.note = note;
    } else {
      state.trajectory.push({ date: dt, total: Math.round(m.investmentReportTotal * 100) / 100, note });
    }
    persistLocal();
    renderAll();
    showToast(`已記錄 ${dt} 資產快照：NT$${fmt(m.investmentReportTotal)}`);
  });

  document.querySelectorAll("#trajRangeBtns .subtab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      trajRange = btn.dataset.range;
      document.querySelectorAll("#trajRangeBtns .subtab-btn").forEach(b => b.classList.toggle("active", b === btn));
      renderActiveCharts(computeMetrics());
    });
  });
  document.getElementById("trajYearSelect").addEventListener("change", () => {
    const pts = [...state.trajectory].sort((a, b) => a.date.localeCompare(b.date));
    renderTrajRows(pts);
  });

  // Export selected loan CSV
  document.getElementById("btnExportLoanCsv").addEventListener("click", () => {
    const m = computeMetrics();
    const res = m.loanPack.results.find(r => r.loan.id === selectedLoanId);
    if (!res) return;
    let csv = "\uFEFF期數,還款年月,期初本金,當期月付金,償還本金,利息費用,期末剩餘本金,累計已還本金,清償進度(%)\n";
    csv += res.schedule.map(r => `${r.period},${r.ym},${r.openingBalance},${r.payment},${r.principalPaid},${r.interest},${r.endingBalance},${r.cumPrincipal},${r.progressPct.toFixed(2)}`).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    a.download = `${res.loan.name}_每期攤還表.csv`;
    a.click();
  });

  // Export / Import JSON
  document.getElementById("btnExportJson").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: "application/json" }));
    a.download = `wealth-backup-${todayISO()}.json`;
    a.click();
    showToast("已匯出完整 JSON 備份檔");
  });

  document.getElementById("importJsonInput").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed.holdings || !parsed.loans) throw new Error("JSON 格式不正確");
        state = parsed;
        selectedLoanId = state.loans[0]?.id || null;
        persistLocal();
        renderAll();
        showToast("已成功匯入個人資料！可點選「☁ 寫入 Google Drive」同步至雲端。");
      } catch (err) {
        showToast("匯入失敗：" + err.message, 4500);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  // Theme Toggle
  const savedTheme = localStorage.getItem(THEME_KEY);
  if (savedTheme === "light") document.documentElement.classList.add("light");
  document.getElementById("btnToggleTheme").addEventListener("click", () => {
    const isLight = document.documentElement.classList.toggle("light");
    localStorage.setItem(THEME_KEY, isLight ? "light" : "dark");
    requestAnimationFrame(() => renderActiveCharts(computeMetrics()));
  });

  window.addEventListener("resize", () => requestAnimationFrame(() => renderActiveCharts(computeMetrics())));

  // 支援從網址 hash 自動綁定連線 (#gas=...&token=...)，設定後立即清除網址列敏感參數
  (function applyUrlHashConfig() {
    if (!location.hash || location.hash.length < 2) return;
    const params = new URLSearchParams(location.hash.slice(1));
    const gas = params.get("gas");
    const token = params.get("token");
    if (gas && gas.startsWith("https://script.google.com/")) {
      GoogleDriveSync.saveConfig({ gasUrl: gas, apiToken: token || "" });
      history.replaceState(null, "", location.pathname + location.search);
      showToast("已自動套用 Google Drive 雲端連線設定，正在讀取您的雲端資料...");
    }
  })();

  // Init
  renderAll();
  if (GoogleDriveSync.isConfigured()) {
    handleLoadFromDrive();
  }
})();
