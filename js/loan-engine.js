/**
 * 貸款攤還計算引擎 (Loan Amortization Engine)
 * 支援：
 * 1. 本息平均攤還法 (annuity / 等額本息)
 * 2. 本金平均攤還法 (equal_principal / 等額本金)
 * 3. 寬限期 (graceMonths，寬限期內只繳息不還本)
 * 4. 自動依「起貸年月」與「計算基準年月」對應當期餘額、已還本金、當期本金與當期利息
 */

(function (global) {
  function parseYM(ymStr) {
    if (!ymStr || !/^\d{4}-\d{2}$/.test(ymStr)) {
      const now = new Date();
      return { y: now.getFullYear(), m: now.getMonth() + 1 };
    }
    const [y, m] = ymStr.split("-").map(Number);
    return { y, m };
  }

  function addMonths(ymStr, offset) {
    const { y, m } = parseYM(ymStr);
    const total = y * 12 + (m - 1) + offset;
    const ny = Math.floor(total / 12);
    const nm = (total % 12) + 1;
    return `${ny}-${String(nm).padStart(2, "0")}`;
  }

  function monthsBetween(startYM, targetYM) {
    const a = parseYM(startYM);
    const b = parseYM(targetYM);
    return (b.y - a.y) * 12 + (b.m - a.m);
  }

  /**
   * 產生單筆貸款的完整每一期攤還表
   * @param {Object} loan
   *   - id, name, category ("long"|"short")
   *   - principal: 期初貸款本金 (NT$)
   *   - annualRate: 年利率 (%，例如 2.15)
   *   - totalMonths: 總期數 (月，例如 360 = 30年)
   *   - graceMonths: 寬限期 (月，預設 0)
   *   - startDate: 起貸年月 "YYYY-MM"
   *   - method: "annuity" | "equal_principal"
   *   - currentMonthYM: 選填，指定基準年月 (預設當月)
   */
  function calculateLoanSchedule(loan, refYM) {
    const P = Math.max(0, Number(loan.principal) || 0);
    const annualRate = Math.max(0, Number(loan.annualRate) || 0);
    const r = annualRate / 100 / 12;
    const N = Math.max(1, Math.round(Number(loan.totalMonths) || 1));
    const G = Math.min(N - 1, Math.max(0, Math.round(Number(loan.graceMonths) || 0)));
    const method = loan.method === "equal_principal" ? "equal_principal" : "annuity";
    const startYM = loan.startDate || "2024-01";
    const repayMonths = N - G;

    let balance = P;
    let cumPrincipal = 0;
    let cumInterest = 0;
    const schedule = [];

    // 計算寬限期後的固定月付金 (本息平均) 或 固定月本金 (本金平均)
    let fixedPMT = 0;
    let fixedPrincipal = repayMonths > 0 ? P / repayMonths : P;
    if (method === "annuity") {
      if (r === 0) {
        fixedPMT = repayMonths > 0 ? P / repayMonths : P;
      } else {
        const factor = Math.pow(1 + r, repayMonths);
        fixedPMT = (P * r * factor) / (factor - 1);
      }
    }

    for (let period = 1; period <= N; period++) {
      const ym = addMonths(startYM, period - 1);
      const opening = balance;
      const interest = Math.round(opening * r);
      let principalPaid = 0;
      let payment = 0;

      if (period <= G) {
        // 寬限期：只繳息
        principalPaid = 0;
        payment = interest;
      } else if (period === N) {
        // 最後一期：清償全部剩餘本金避免尾差
        principalPaid = Math.round(opening);
        payment = principalPaid + interest;
      } else if (method === "annuity") {
        payment = Math.round(fixedPMT);
        principalPaid = Math.max(0, payment - interest);
        if (principalPaid > opening) {
          principalPaid = Math.round(opening);
          payment = principalPaid + interest;
        }
      } else {
        principalPaid = Math.round(fixedPrincipal);
        if (principalPaid > opening) principalPaid = Math.round(opening);
        payment = principalPaid + interest;
      }

      balance = Math.max(0, Math.round(opening - principalPaid));
      cumPrincipal += principalPaid;
      cumInterest += interest;

      schedule.push({
        period,
        ym,
        openingBalance: Math.round(opening),
        payment,
        principalPaid,
        interest,
        endingBalance: balance,
        cumPrincipal: Math.round(cumPrincipal),
        cumInterest: Math.round(cumInterest),
        progressPct: P > 0 ? (cumPrincipal / P) * 100 : 100
      });
    }

    // 對應目前期數（依 refYM 或今天）
    const now = new Date();
    const targetYM = refYM || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const elapsed = monthsBetween(startYM, targetYM) + 1; // 1-indexed period

    let currentSummary;
    if (loan.overrideManual && loan.manualBalance != null) {
      // 若使用者想暫時鎖定銀行帳單精確餘額，也可支援覆寫；預設關閉（全自動精算）
      const rem = Number(loan.manualBalance);
      const curRow = schedule[Math.min(Math.max(elapsed - 1, 0), schedule.length - 1)] || schedule[0];
      currentSummary = {
        currentPeriod: Math.min(Math.max(elapsed, 0), N),
        remainingBalance: rem,
        paidPrincipal: Math.max(0, P - rem),
        monthlyPayment: Number(loan.manualPayment ?? curRow.payment),
        monthlyInterest: Number(loan.manualInterest ?? curRow.interest),
        monthlyPrincipal: Number(loan.manualPayment ?? curRow.payment) - Number(loan.manualInterest ?? curRow.interest),
        progressPct: P > 0 ? ((P - rem) / P) * 100 : 100,
        status: rem <= 0 ? "已結清" : "手動對帳鎖定"
      };
    } else if (elapsed <= 0) {
      // 尚未開始還款
      const first = schedule[0];
      currentSummary = {
        currentPeriod: 0,
        remainingBalance: P,
        paidPrincipal: 0,
        monthlyPayment: first ? first.payment : 0,
        monthlyInterest: first ? first.interest : 0,
        monthlyPrincipal: first ? first.principalPaid : 0,
        progressPct: 0,
        status: "尚未起息"
      };
    } else if (elapsed > N) {
      // 已全數還清
      currentSummary = {
        currentPeriod: N,
        remainingBalance: 0,
        paidPrincipal: P,
        monthlyPayment: 0,
        monthlyInterest: 0,
        monthlyPrincipal: 0,
        progressPct: 100,
        status: "已全部結清"
      };
    } else {
      const row = schedule[elapsed - 1];
      currentSummary = {
        currentPeriod: elapsed,
        remainingBalance: row.endingBalance,
        paidPrincipal: row.cumPrincipal,
        monthlyPayment: row.payment,
        monthlyInterest: row.interest,
        monthlyPrincipal: row.principalPaid,
        progressPct: row.progressPct,
        status: `還款中 (第 ${elapsed}/${N} 期)`
      };
    }

    return {
      loan,
      schedule,
      totalInterest: Math.round(cumInterest),
      totalRepayment: Math.round(P + cumInterest),
      current: currentSummary
    };
  }

  /**
   * 彙總所有貸款，供「資產總覽」與「現金流量表」直接串接
   */
  function summarizeAllLoans(loans, refYM) {
    const results = (loans || []).map(l => calculateLoanSchedule(l, refYM));
    const totals = results.reduce(
      (acc, r) => {
        const init = Number(r.loan.principal) || 0;
        acc.totalInitial += init;
        acc.totalRemaining += r.current.remainingBalance;
        acc.totalPaidPrincipal += r.current.paidPrincipal;
        acc.monthlyPayment += r.current.monthlyPayment;
        acc.monthlyInterest += r.current.monthlyInterest;
        acc.monthlyPrincipal += r.current.monthlyPrincipal;
        acc.totalLifetimeInterest += r.totalInterest;
        if (r.loan.category === "short") {
          acc.shortTermRemaining += r.current.remainingBalance;
        } else {
          acc.longTermRemaining += r.current.remainingBalance;
        }
        return acc;
      },
      {
        totalInitial: 0,
        totalRemaining: 0,
        totalPaidPrincipal: 0,
        monthlyPayment: 0,
        monthlyInterest: 0,
        monthlyPrincipal: 0,
        totalLifetimeInterest: 0,
        longTermRemaining: 0,
        shortTermRemaining: 0
      }
    );
    totals.overallProgressPct = totals.totalInitial > 0
      ? (totals.totalPaidPrincipal / totals.totalInitial) * 100
      : 0;
    return { results, totals };
  }

  global.LoanEngine = {
    calculateLoanSchedule,
    summarizeAllLoans,
    addMonths,
    monthsBetween
  };
})(window);
