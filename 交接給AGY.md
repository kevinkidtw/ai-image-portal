# 交接給 AGY｜AI 生圖入口網站

> 交接日期：2026-11-26　交出：Claude Code　接手：Antigravity（agy）
> 先讀這份，再讀 `AGENTS.md`（硬性規則）。`PLAN.md` 是原始設計，細節以程式碼為準。

---

## 1. 一句話

讓學生**不用登入**、用**老師付費的 AI 額度**生圖。目前分成三個年段（國小中年級、國小高年級、國中），老師可以控制開放時段、次數上限，並查看學生輸入了什麼。**已正式上線使用。**

## 2. 架構與部署現況

```
學生/老師瀏覽器 ──▶ GitHub Pages（site/，純靜態）──POST text/plain──▶ Google Apps Script（gas/）──▶ Gemini 或 OpenAI
```

| 部分 | 位置 | 怎麼部署 |
|---|---|---|
| 前端 | https://kevinkidtw.github.io/ai-image-portal/ ，repo：`kevinkidtw/ai-image-portal`（public） | push 到 `main`，由 `.github/workflows/pages.yml` 自動部署，**只發布 `site/`** |
| 後端 | Google Apps Script 專案「AI生圖後端系統」，在老師的**個人 Gmail 帳號**下 | **手動**：把 `gas/*.gs` 貼進編輯器 →「部署 → 管理部署作業 → 編輯 → **新版本**」（網址不變） |
| 金鑰與設定 | Apps Script 的「指令碼屬性」 | 只能由老師在 Apps Script 介面手動填寫，**永遠不進 repo** |
| 紀錄 | Google 試算表「AI生圖紀錄表（教師私有）」，共 9 欄 | 由 `setupOnce()` 建立 |
| 後端網址 | `site/assets/config.js` 的 `BACKEND_URL` | 網址留空時自動進入 mock 模式 |

**目前使用的模型**：老師曾在指令碼屬性中修改過 `PROVIDER`、`GEMINI_MODEL`、`OPENAI_MODEL`，實際值**以指令碼屬性為準**，repo 裡的預設值不代表現況。

## 3. 目錄速覽

| 路徑 | 內容 |
|---|---|
| `gas/Logic.gs`、`gas/Providers.gs` | 純函式：驗證、關鍵字過濾、限額決策、組 prompt、Gemini／OpenAI 的 request 與 response。**頂層不准碰 GAS 全域物件** |
| `gas/Code.gs` | `doGet`／`doPost` 路由；`handleGenerate` 的鎖、預扣、退還流程 |
| `gas/Store.gs`、`gas/Admin.gs`、`gas/Setup.gs` | 設定與狀態存取、老師後台的 action、初始化與每日清理 |
| `site/index.html`、`site/assets/app.js` | 學生頁：年段選擇、三種描述編輯器、冷卻、輪詢、重試 |
| `site/assets/levels.js` | 三個年段的詞卡、範本、國中八段架構，以及唯一的組句函式 `LevelsUtil.assemble` |
| `site/admin.html`、`site/assets/admin.js` | 老師後台 |
| `site/assets/api.js` | 前端 API 封裝與 mock 模式（`?mock=1`、`?mock=錯誤碼`、`?mock=NEEDCODE`） |
| `tests/` | 113 個測試，只用 Node 內建模組，執行 `npm test` |
| `說明/` | 部署步驟、教師手冊、兩份改版規格、測試報告（記錄了每個階段的 review）、截圖 |

## 4. 務必知道的事（踩過的雷）

1. **上線順序：後端先，前端後。**前端若送出舊後端不認得的欄位或值，會整批收到 `BAD_REQUEST`。上一次就是先更新後端，才推送前端。
2. **改了 `site/assets/` 底下任何檔案，都要更新 `index.html`、`admin.html` 裡的 `?v=日期` 版本號**，否則學生的平板可能拿到舊的 JS 或 CSS。
3. **前端只准用 `textContent` 顯示動態內容。**曾經有一個 XSS 漏洞：學生只要輸入一段描述，就能偷走老師的管理密碼。`tests/frontend-static.test.js` 會擋下用 `innerHTML` 拼接字串的寫法，兩個頁面也都有 CSP。
4. **金鑰要在 Google AI Studio 建立**（2026 年起新建的都是授權金鑰），應用程式限制維持「無」。生圖模型沒有免費額度，專案一定要開啟計費。
5. **錯誤細節只寫進紀錄表，不回傳給學生。**後台紀錄的「錯誤細節」欄是除錯的第一手資料。
6. **網站一律淺色**，素描本風格（米白紙、墨線、只有一個黃色重點色）。規格見 `說明/改版規格_素描本.md`。
7. **兒童內容安全**：範本不准出現品牌、真人、受著作權保護的角色；照片模式只處理學生自己的畫或物品，不做人臉。

## 5. 受保護的檔案（迴歸關卡）

以下 4 個檔案原本由 Claude 擁有，交接後改成「**迴歸關卡**」：

- `tests/integration.test.js`：把 6 個 `.gs` 檔放進同一個環境，用假的 GAS 服務跑完整流程
- `tests/frontend-static.test.js`：檢查金鑰外洩、`innerHTML` 拼接、CSP、emoji、淺色模式
- `tests/levels.test.js`：每個範本組出的描述都要通過後端的驗證與關鍵字過濾
- `site/assets/levels.js`：範本內容經過安全與教學上的審查

**只有老師明確要求變更規格時才能修改**，修改時要在 `說明/測試報告.md` 寫明：老師的要求、改了哪些斷言、為什麼要改。不准為了讓測試通過而放寬斷言。

## 6. 待辦（依建議順序）

| # | 項目 | 說明 |
|---|---|---|
| 1 | **補 `README.md`** | 全域規範要求每個專案都要有。內容包括用途、架構圖、本機測試方式（`npm test`、`?mock=1`）、部署方式（指向 `說明/部署步驟.md`） |
| 2 | 真機驗證年段分級版本 | 老師三個年段各畫一張，確認紀錄都是 `SUCCESS`。目前只用 mock 測過 |
| 3 | 老師後台加「封鎖清單」 | 現在只能從紀錄列解除封鎖；那台裝置的紀錄超出最近 50 筆後，就只能去改指令碼屬性 `BLOCKED_DEVICES` |
| 4 | 更新 GitHub Actions 版本 | 部署時會出現 Node 20 已淘汰的警告。查證官方範例目前的版本再改 |
| 5 | 清理 | mock 假圖還是舊的粉紅漸層風格並帶有 emoji；`Code.gs` 的 status 回應不必過濾 `free` 風格 |
| 6 | （提案）Cloudflare Workers AI 供應商 | 免費額度每天約 80～170 張。需要先翻譯（FLUX 看不懂中文），而且安全把關比 Gemini 弱。**老師尚未決定要不要做** |

## 7. 工作方式

- 本機測試：`npm test`（目前 113/113），前端用 `python3 -m http.server -d site 8080` 搭配 `?mock=1`
- **完成任何改動之後**：`npm test` 全綠 → 用瀏覽器走過相關流程 → 在 `說明/測試報告.md` 新增一節，並貼上真實的測試輸出
- 不要 push 未經老師同意的變更：push 到 `main` 就會直接上線
- 如果由 Claude 委派：agy 只能寫入 `~/agy-worktrees/`，請在那裡建立 git worktree 再動工
