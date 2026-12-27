/**
 * Google Drive / Google Sheets 雲端同步與每日股價更新模組
 * 透過部署於您個人 Google Drive 的 Google Apps Script (Code.gs) 溝通：
 * - 無需自建伺服器、完全免費
 * - 私人資料保存在您自己的 Google Drive（JSON 狀態檔 + Google Sheets 四大工作表）
 * - 股價更新由 Google Apps Script 後端抓取 Yahoo Finance 收盤價，完全無 CORS 限制
 */
(function (global) {
  const CFG_KEY = "wealth_tracker_gas_config_v1";

  function getConfig() {
    try {
      return JSON.parse(localStorage.getItem(CFG_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function saveConfig(cfg) {
    localStorage.setItem(CFG_KEY, JSON.stringify({
      gasUrl: (cfg.gasUrl || "").trim(),
      apiToken: (cfg.apiToken || "").trim()
    }));
  }

  function isConfigured() {
    const cfg = getConfig();
    return Boolean(cfg.gasUrl && cfg.gasUrl.startsWith("https://script.google.com/"));
  }

  async function callGas(action, payload = null) {
    const cfg = getConfig();
    if (!cfg.gasUrl) {
      throw new Error("尚未設定 Google Apps Script 網址，請先點選右上角「Google Drive 連線設定」。");
    }

    if (action === "load" || action === "ping") {
      const url = `${cfg.gasUrl}?action=${encodeURIComponent(action)}&token=${encodeURIComponent(cfg.apiToken || "")}&t=${Date.now()}`;
      const res = await fetch(url, { method: "GET", redirect: "follow" });
      if (!res.ok) throw new Error(`連線失敗 (HTTP ${res.status})`);
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || "Google Apps Script 回傳錯誤");
      return json;
    }

    // POST：寫入 Google Drive 或觸發即時抓收盤價
    // 使用 text/plain 避免觸發瀏覽器 CORS preflight OPTIONS 請求（GAS 標準最佳實務）
    const res = await fetch(cfg.gasUrl, {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action,
        token: cfg.apiToken || "",
        payload
      })
    });
    if (!res.ok) throw new Error(`寫入失敗 (HTTP ${res.status})`);
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || "Google Drive 同步失敗");
    return json;
  }

  async function loadFromGoogleDrive() {
    return callGas("load");
  }

  async function saveToGoogleDrive(state, computedSummary) {
    return callGas("save", { state, summary: computedSummary });
  }

  async function fetchLiveQuotesViaGas(tickers) {
    return callGas("quotes", { tickers });
  }

  async function triggerDailyUpdateOnGas() {
    return callGas("dailyUpdate", {});
  }

  global.GoogleDriveSync = {
    getConfig,
    saveConfig,
    isConfigured,
    loadFromGoogleDrive,
    saveToGoogleDrive,
    fetchLiveQuotesViaGas,
    triggerDailyUpdateOnGas
  };
})(window);
