# 個人資產與貸款現金流管理系統 (GitHub Pages × Google Drive)

這是一個**完全免費、免架設伺服器、重視隱私**的個人財務管理網頁應用程式：

- **前端網頁託管於 GitHub Pages**：手機與電腦瀏覽器隨時開啟，內建互動圖表、深淺色主題與即時試算。
- **私人資料儲存於您的 Google Drive**：程式碼與私人財務資料完全分離（`.gitignore` 已自動排除 `private/`），即使 GitHub 設為公開儲存庫也不會外洩個人資產。
- **每日自動更新台 / 美 / 日股收盤價與匯率**：透過 Google Apps Script 排程抓取 Yahoo Finance 收盤價（支援台股上市 `.TW` / 上櫃 `.TWO` 自動切換容錯、美股、日股 `.T` 與 USD/JPY 匯率），自動更新總資產並寫入每日「資產軌跡」。
- **貸款條件輸入 → 每期本金與利息自動精算串接**：支援「本息平均攤還」與「本金平均攤還」、寬限期設定，自動算出第 1 期至第 N 期的本金、利息與餘額，並即時串入「資產負債表」、「現金流量表」與 Google Sheets 的 `貸款每期攤還表` 分頁！

---

## 專案架構

```text
wealth-tracker-web/
├── index.html                      # 主網頁介面（可直接部署至 GitHub Pages）
├── css/styles.css                  # 深/淺色響應式介面樣式
├── js/
│   ├── app.js                      # 主應用程式、互動編輯與即時串接引擎
│   ├── loan-engine.js              # 貸款每期本金與利息精算引擎（支援寬限期）
│   ├── charts.js                   # 零依賴互動式 Canvas 圖表引擎
│   ├── sync-google-drive.js        # Google Drive / Apps Script 雲端同步模組
│   └── demo-data.js                # 公開展示用虛擬範例資料（安全上傳 GitHub）
├── google-apps-script/
│   └── Code.gs                     # 貼入 Google Sheets 的後端與每日收盤價排程腳本
├── .github/workflows/deploy.yml    # GitHub Pages 自動部署工作流程
├── .gitignore                      # 自動排除 private/，保護個人財務隱私
└── private/
    └── my-personal-data.json       # （已忽略不推上 GitHub）您的真實資料一鍵匯入檔
```

---

## 三步驟快速上線教學

### 步驟一：將網頁放上 GitHub（開啟免費 GitHub Pages）

1. 本專案已部署至 **bobson203/bob**，網頁版網址為：`https://bobson203.github.io/bob/`
2. 若需手動同步修改，將本資料夾檔案（**注意：`.gitignore` 已自動排除 `private/` 資料夾，請勿手動上傳**）推送至 `main` 分支即可自動重新部署。

---

### 步驟二：在 Google Drive 建立雲端資料庫與每日收盤價排程

1. 開啟您的 [Google Drive](https://drive.google.com/)，建立一個新的 **Google 試算表**（例如命名「個人資產與現金流總表」）。
2. 在試算表上方選單點選：**擴充功能 → Apps Script**。
3. 刪除編輯器預設程式碼，將本專案 [google-apps-script/Code.gs](google-apps-script/Code.gs) 內容完整貼上。
4. 修改最上方的存取密碼：
   ```javascript
   const API_TOKEN = "請改成您自訂的一組密碼";
   ```
5. 按下磁碟片儲存後，點選右上角 **部署 → 新增部署作業**：
   - 選取類型：**網頁應用程式 (Web app)**
   - 執行身分：**我 (Me)**
   - 誰可以存取：**所有人 (Anyone)**（實際讀寫需通過 `API_TOKEN` 密碼驗證）
   - 點選 **部署** 並授權，複製產生的 **網頁應用程式網址**（`https://script.google.com/macros/s/.../exec`）。
6. **開啟每日自動更新收盤價**：
   - 在 Apps Script 上方工具列的函式下拉選單選擇 `setupDailyTrigger`，點選 **執行** 一次。
   - 系統即自動排程於每天台灣時間 **06:00（美股收盤後）** 與 **17:00（台股與日股收盤後）** 自動抓取最新收盤價與匯率，並將今日資產自動紀錄進 `資產軌跡`！

---

### 步驟三：在網頁載入您的真實資料並同步至 Google Drive

1. 開啟您的 GitHub Pages 網址（或本機開啟 `index.html`）。
2. 點選右上角 **⚙ 雲端設定**，貼上步驟二的 **Web App URL** 與 **API Token** 並儲存。
3. 點選右上角 **↑ 匯入 JSON**，選擇您電腦本機的 `private/my-personal-data.json`。
4. 檢查「貸款條件試算與每期攤還表」中的 4 筆貸款利率、期數與起貸年月（可依銀行實際合約微調），系統會自動計算每一期本金與利息並串入資產負債表與現金流量表。
5. 點選右上角 **☁ 寫入 Google Drive**！
   - 完成後，您的 Google Drive 資料夾內會出現 `wealth_tracker_state.json`，且該 Google 試算表會自動產生並更新 4 個分頁：
     - `資產總覽`
     - `資產軌跡`
     - `貸款每期攤還表`（完整列出每一筆貸款每一期的本金與利息！）
     - `現金流量表`

---

## 日常使用方式

- **每天看盤後**：排程已自動更新台/美/日收盤價並寫入 Google Drive，打開網頁即可直接看到最新淨值與圖表；也可隨時點選 **⟳ 更新台美日股價** 手動立即抓價。
- **新增或調整貸款**：切到「貸款條件試算與每期攤還表」修改利率、寬限期、本金或新增貸款 → 全站數字即時重算 → 按 **☁ 寫入 Google Drive** 即可將每期本息攤還表同步寫回試算表。
- **變更持股或生活費**：於網頁表格直接修改股數、代號或新增標的 → 按 **☁ 寫入 Google Drive** 儲存。
