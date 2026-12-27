/**
 * 公開展示用範例資料 (Demo Data)
 * 注意：為了保護個人隱私，提交至 GitHub 公開儲存庫的預設資料為虛擬範例。
 * 您的真實資料已另外儲存於 private/my-personal-data.json（已在 .gitignore 排除），
 * 可於網頁右上角點選「匯入 JSON」載入並一鍵同步至您私人的 Google Drive！
 */

window.DEMO_DATA = {
  meta: {
    version: "2.0",
    lastUpdated: "2026-10-04",
    lastPriceSync: "範例資料（尚未連線報價）",
    loanRefMonth: "2026-10",
    isDemo: true
  },
  fx: {
    USD: 31.50,
    JPY: 0.2000
  },
  cashAndOthers: {
    twdDeposit: 350000,
    usdDeposit: 2000,
    jpyDeposit: 50000,
    usBondUsd: 3000,
    twdFund: 60000,
    otherReceivable: 50000,
    houseAreaPing: 22.0,
    housePricePerPing: 600000
  },
  savingsClub: {
    ticker: "2884.TW",
    stockName: "玉山金 (儲蓄會)",
    shares: 20000,
    price: 30.00,
    cash: 30000,
    totalCost: 240000,
    annualDps: 1.40,
    monthlyContribution: 15000,
    quarterlyBonus: 15000,
    bonusFreqPerYear: 4
  },
  holdings: {
    tw: [
      { id: "tw1", name: "台積電", ticker: "2330.TW", shares: 1000, price: 1050.0, annualDps: 18.0, autoPrice: true },
      { id: "tw2", name: "中信高評級公司債", ticker: "00772B.TWO", shares: 50000, price: 32.0, annualDps: 1.56, autoPrice: true },
      { id: "tw3", name: "玉山金", ticker: "2884.TW", shares: 15000, price: 30.0, annualDps: 1.4, autoPrice: true }
    ],
    us: [
      { id: "us1", name: "NVDA", ticker: "NVDA", shares: 80, price: 140.0, autoPrice: true },
      { id: "us2", name: "GOOGL", ticker: "GOOGL", shares: 40, price: 185.0, autoPrice: true },
      { id: "us3", name: "AMZN", ticker: "AMZN", shares: 35, price: 210.0, autoPrice: true }
    ],
    jp: [
      { id: "jp1", name: "6981 村田製作所", ticker: "6981.T", shares: 300, price: 3200, autoPrice: true },
      { id: "jp2", name: "8035 東京威力科創", ticker: "8035.T", shares: 50, price: 25000, autoPrice: true }
    ]
  },
  loans: [
    {
      id: "loan1",
      name: "自住房貸",
      category: "long",
      principal: 6000000,
      annualRate: 2.18,
      totalMonths: 360,
      graceMonths: 0,
      startDate: "2023-01",
      method: "annuity"
    },
    {
      id: "loan2",
      name: "投資信貸",
      category: "short",
      principal: 1000000,
      annualRate: 2.35,
      totalMonths: 84,
      graceMonths: 0,
      startDate: "2024-06",
      method: "annuity"
    }
  ],
  cashflow: {
    monthlySalary: 75000,
    monthlyRent1: 12000,
    monthlyRent2: 0,
    salaryDeduction: 4000,
    houseExpense: 1500,
    annualTargetAccumulation: 1200000,
    guaranteedBonusUnit: 55000,
    guaranteedBonusCount: 2,
    dcaItems: [
      { name: "00772B", category: "台股定期定額", monthlyAmount: 20000 },
      { name: "2330 台積電", category: "台股定期定額", monthlyAmount: 15000 },
      { name: "美股科技組合", category: "美股定期定額", monthlyAmount: 25000 }
    ],
    livingExpenses: [
      { name: "餐飲費", unitPrice: 300, count: 30 },
      { name: "交通費", unitPrice: 1200, count: 1 },
      { name: "保健與雜支", unitPrice: 6000, count: 1 }
    ],
    annualOneOffExpenses: [
      { name: "汽車保險", amount: 35000, count: 1 },
      { name: "綜合所得稅", amount: 25000, count: 1 },
      { name: "電信費", amount: 999, count: 12 },
      { name: "房屋/地價稅", amount: 5000, count: 1 }
    ],
    monthlyBonusPlan: [
      { month: 1, savDiv: 0, fix2: 0, bonus: 150000, retain: 0 },
      { month: 2, savDiv: 10000, fix2: 55000, bonus: 0, retain: 300000 },
      { month: 3, savDiv: 0, fix2: 0, bonus: 0, retain: 0 },
      { month: 4, savDiv: 0, fix2: 0, bonus: 100000, retain: 0 },
      { month: 5, savDiv: 0, fix2: 0, bonus: 0, retain: 0 },
      { month: 6, savDiv: 10000, fix2: 0, bonus: 0, retain: 0 },
      { month: 7, savDiv: 0, fix2: 0, bonus: 120000, retain: 0 },
      { month: 8, savDiv: 0, fix2: 55000, bonus: 0, retain: 0 },
      { month: 9, savDiv: 0, fix2: 0, bonus: 0, retain: 0 },
      { month: 10, savDiv: 10000, fix2: 0, bonus: 150000, retain: 0 },
      { month: 11, savDiv: 0, fix2: 0, bonus: 0, retain: 0 },
      { month: 12, savDiv: 0, fix2: 0, bonus: 0, retain: 0 }
    ]
  },
  trajectory: [
    { date: "2022-01-01", total: 2500000, note: "起始範例" },
    { date: "2023-01-01", total: 3600000, note: "" },
    { date: "2024-01-01", total: 4950000, note: "" },
    { date: "2025-01-01", total: 6400000, note: "突破 600 萬" },
    { date: "2026-01-01", total: 7850000, note: "" },
    { date: "2026-10-04", total: 8920000, note: "範例最新點" }
  ]
};
