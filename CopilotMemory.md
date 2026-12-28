# CopilotMemory

field-game 的工作紀錄與重要決定，供之後接手的人或 AI 快速進入狀況。最後更新：2026-12-28。

功能說明、本機開發與部署步驟以 [README.md](README.md) 為準；本檔記錄「做過什麼、為什麼這樣決定、還缺什麼」。

## 目前狀態

- 第一版已實作、推送到 `main`（commit `3361b4e`），並部署到 <https://field-game.field-game.workers.dev>。
- 部署後只確認過首頁、`/command` 與查詢不存在房間的 API 有正確回應，**尚未在正式站跑完整遊戲流程，也尚未做實機戶外測試**。
- 舊的 GitHub Pages（<https://weslia.github.io/field-game/>）仍是舊原型。要改成轉址，需在 GitHub 新增 repository variable `APP_URL`。
- 草稿 PR #1（調查部署授權失敗）沒有任何檔案變更，已關閉。
- **推送到 `main` 會自動部署正式站**；部署會中斷 WebSocket（客戶端會自動重連），活動進行中避免推送。

## 需求摘要

網頁輔助戶外大地遊戲。指揮官在真實地圖上劃活動範圍、設任務、追蹤特工；特工用指南針找任務地點，越界時優先引導返回，抵達時通知指揮官。除定位（與暱稱）外不蒐集個人資訊，不做登入或會員。「指揮官」「特工」是暫定名稱。

參考對象：
- <https://gachago.net/zh-tw>：2D UI 與 3D 互動物件的呈現方式。
- <https://messenger.abeto.co/>：美術風格（它使用 Three.js）。只取風格方向，不複製任何素材。

## 歷程

1. **盤點原型**：約 400 行的 Vite + React 原型，沒有後端（房號與目標點只在本機）、指南針沒有讀手機朝向、Supabase 裝了沒用。
2. **規劃**：與使用者逐項確認需求後提出重建計畫並獲核可。保留 repo 與 Vite/React/TS 工具鏈，應用層重寫。
3. **實作第一版**：後端房間、指揮台、特工指南針、主題、CI/CD、README。
4. **提交**：`Copilot first implement version`。
5. **部署**：手動觸發 workflow，前三次在 Cloudflare 部署步驟失敗（授權不足，見 PR #1），第四次成功。若再遇到，先檢查 `CLOUDFLARE_ACCOUNT_ID`，以及 `CLOUDFLARE_API_TOKEN` 是否有該帳號的 Workers Scripts 編輯權限。

## 使用者確認過的決定

| 項目 | 決定 |
|---|---|
| 平台 | 純網頁，接受鎖屏時無法定位；保持螢幕常亮，指揮官看得到最後回報時間 |
| 任務模式 | 指揮官指定、依序闖關、特工自由選擇三種最終都要；第一版先做**指揮官指定** |
| 指定對象 | 預設全體同一任務，可單獨指派某位特工 |
| 活動範圍 | 多邊形 |
| 身分 | 特工加入時輸入暱稱 |
| 特工畫面 | 只有指南針、不給地圖；**不顯示明確距離**，用燈號或亮暗表示遠近（保留遊戲感） |
| 分隊 | 第一版不做，資料結構預留（`teamId`） |
| 事前準備 | 任務與範圍存本機，可匯出/匯入檔案 |
| 規模 | 每場 30–100 人 |
| 美術 | 主視覺為 2D；指揮官與特工頁面的物件包含 3D |
| 部署 | Cloudflare 一站式（Workers + 靜態檔） |

### 選 Cloudflare 的理由

- 前後端一次部署、同源免設 CORS、版本不會錯開；本機一個指令跑全部。
- 沒選 Supabase：免費專案閒置約 7 天會暫停，偶爾才辦的活動容易臨場出狀況。
- 沒選「GitHub Pages + Cloudflare 後端」：要維護兩套部署與跨網域設定。原型尚未對外使用，換網址成本低。

## 不可破壞的設計規則

- **位置不可逐筆寫入儲存**。免費方案每天 10 萬列寫入上限；位置更新只放記憶體與 WebSocket 附件，只在斷線、加入、指派等事件隨特工資料一起存。
- 特工只拿得到任務名稱，以及自己目前任務的座標。
- 指揮官密鑰不放網址；WebSocket 連上後用第一則訊息驗證，伺服器只存雜湊。
- 抵達與越界由伺服器判定。特工端的導引另外在前端計算，兩邊共用 [shared/geo.ts](shared/geo.ts)。
- 安全優先：越界時不論任務狀態，指南針都先引導返回。
- 來自網路的資料一律經 [shared/protocol.ts](shared/protocol.ts) 驗證。
- 房間在指揮官結束活動時立即刪除，閒置 24 小時自動刪除。
- 指揮官地圖固定北方朝上（不可旋轉/傾斜），3D 旗幟才能正確疊在地圖上。

## 可調整的數值

由 AI 先行設定，尚未經實地驗證。

| 數值 | 目前設定 | 位置 |
|---|---|---|
| 燈號門檻（5 顆燈） | 300 / 150 / 75 / 35 公尺 | `shared/geo.ts` |
| 邊界提醒距離 | 20 公尺 | `shared/geo.ts` |
| 抵達停留時間 | 2 秒 | `shared/geo.ts` |
| 抵達可接受的 GPS 精度 | 40 公尺以內 | `shared/geo.ts` |
| 預設抵達半徑 | 15 公尺 | `shared/protocol.ts` |
| 單一房間特工上限 | 150 | `shared/protocol.ts` |

## 工具鏈注意事項

- 需要 Node **22.19 以上**（wrangler 的要求）。目前開發機以 `winget install OpenJS.NodeJS.22` 安裝 22.24（npm 10.9），與 CI 同為 Node 22。
- `@cloudflare/vite-plugin` 固定在 **1.x**：2.x 不讀 `wrangler.jsonc`，建置會失敗。
- `react-router` 固定在 **7.x**：8.x 要求 Node 22.22 以上。
- Workers 測試用 `@cloudflare/vitest-plugin`（舊名 `vitest-pool-workers` 已停止更新）。
- 用 npm 10 新增套件時遇過 `Cannot read properties of null (reading 'edgesOut')`，改用 `npx -y npm@11 install …` 可解；`npm ci` 用 npm 10 正常。
- `npm run build` 會先執行 `wrangler types` 產生 `worker-configuration.d.ts`（不進版控）。

## 已驗證

- 乾淨安裝、建置、lint、20 項測試、`wrangler deploy --dry-run` 通過，當時 `npm audit` 為 0 漏洞。
- 本機正式版建置的瀏覽器端對端流程通過（定位為模擬值）：畫範圍、放任務、開房、加入、指派、越界、抵達、重新整理後身分保留、結束活動。該測試腳本沒有放進 repo。
- `npm run simulate` 100 位模擬特工全部抵達。
- 2026-12-28 在新開發機重跑：`npm ci`（0 漏洞）、build、lint、20 項測試、本機 dev 與 100 人模擬皆通過。
- 第三方圖磚伺服器偶爾對 emoji 字型回 404，與本專案無關。

## 待辦與已知限制

待辦：
- [ ] 正式站完整流程測試。
- [ ] iPhone / Android 戶外實測：電子羅盤、GPS 飄移、耗電、螢幕常亮。
- [ ] 依實測調整上方數值。
- [ ] 設定 `APP_URL` 讓舊網址轉址。
- [ ] 依序闖關、特工自由選擇任務。
- [ ] 分隊。
- [ ] 開房 API 加上頻率限制。

限制：
- 手機鎖屏或切到其他 App 就無法定位。
- 指揮官權限綁在開房那台裝置的瀏覽器，換裝置無法接手。
- 被移除的特工仍可重新輸入暱稱加入。
- iOS 不支援網頁震動。
- 大型 JS chunk（地圖與 3D 函式庫）已延遲載入，但行動網路首次進入仍需下載。

## 協作方式

- 以繁體中文溝通與撰寫文件。
- 大改動先規劃、確認需求與取捨，核可後才實作。
