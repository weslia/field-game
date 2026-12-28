# 大地任務（Field Game）

輔助**戶外大地遊戲**進行的網頁。主辦在真實地圖上佈置活動，各隊指揮官一步步引導特工，特工用手機指南針前往指定地點。
不需要註冊或登入。（「主辦」「指揮官」「特工」是暫定名稱。）

開發歷程、設計決定與待辦記錄在 [CopilotMemory.md](CopilotMemory.md)。

## 功能概覽

整個網站同時只有**一場活動**。一支隊伍由一位指揮官與多位特工組成，活動中可以有多支隊伍。

| 角色 | 入口 | 主要功能 |
|---|---|---|
| 主辦 | `/admin/<主辦密鑰>`（首頁沒有連結） | 劃定共用的活動範圍；建立任務並分配給隊伍；設定各隊權限；看所有特工與各隊進度；結束活動 |
| 指揮官 | 首頁「指揮官」 | 建立隊伍、產生加入碼；指派任務與前往點給特工；接收抵達、越界、失聯通知 |
| 特工 | 首頁「特工」或掃描 QR code | 用加入碼加入；跟著指南針前往前往點；越界時優先引導返回 |

### 隱私原則

除了定位與暱稱，不蒐集其他個人資訊，沒有帳號、Cookie 或分析工具。

- 暱稱與最後位置只存在活動中。隊伍解散或主辦結束活動即刪除；閒置超過 24 小時自動刪除。
- 特工拿不到任何任務座標，只有前往點與目前任務名稱。
- 地圖圖資由 [OpenFreeMap](https://openfreemap.org) 提供，瀏覽地圖時會向其伺服器下載圖磚。

## 使用說明

### 活動流程

1. **主辦**事前開啟主辦頁面，畫好活動範圍、放好任務。
2. **指揮官**在首頁選「指揮官」，輸入隊名建立隊伍，到「隊伍」分頁產生加入碼。
3. **主辦**在「任務」分頁把任務分配給各隊，需要時在「隊伍」分頁開放權限。
4. **特工**掃描指揮官的 QR code，或在首頁選「特工」輸入加入碼與暱稱，按「同意並開始任務」。
5. **指揮官**選取特工，指派任務與前往點，引導特工前往任務點。
6. 活動結束時由**主辦**按「結束活動」，或由**指揮官**各自解散隊伍。

### 主辦

主辦頁面網址是 `https://<網站>/admin/<ADMIN_KEY>`。密鑰設定方式見[部署](#部署)；只有知道完整網址的人能進入，請勿公開。

| 分頁 | 操作 |
|---|---|
| 任務 | 「＋ 在地圖上新增任務」後點地圖放置；可改名稱、半徑，也可以在地圖上拖曳任務點。勾選多個主辦任務後，按「分配給以上隊伍」，可一次分配給「全部隊伍（含之後建立的隊伍）」或指定的隊伍 |
| 範圍 | 「畫活動範圍」後依序點出邊界，點回起點完成；之後可拖曳頂點調整。所有隊伍共用同一個範圍 |
| 隊伍 | 看到每隊的隊伍編號、指揮官是否在線、特工人數與加入碼；勾選權限；展開「任務進度」看每位特工抵達過哪些任務；刪除隊伍 |
| 活動 | 匯出／匯入活動檔（範圍與主辦任務）；「結束活動」會清除所有隊伍與特工，範圍與任務會保留 |

隊伍權限（預設都關閉）：

- **可建立本隊任務**：指揮官可以新增、編輯、刪除只屬於自己隊伍的任務。
- **可編輯、刪除主辦任務**：指揮官可以修改分配給本隊的主辦任務。**修改會影響所有共用該任務的隊伍**。

### 指揮官

- **建立隊伍**：輸入隊名後會立即取得 8 碼**隊伍編號**，主辦同時會看到這支隊伍。
- **隊伍編號就是指揮權**：只給指揮官與主辦，**請勿告訴特工**。在「隊伍」分頁可以顯示或複製。
- **換裝置接手**：在新裝置的「指揮官」頁面輸入隊伍編號並按「接手」，原裝置會被登出。同一台裝置斷線時會自動重連，不需要輸入。
- **加入碼**：在「隊伍」分頁按「產生加入碼」。
  - 6 位數字，5 分鐘內有效，可供多位特工使用。
  - 重新產生後舊碼立即失效；加入碼過期不影響已加入的特工。
- **選取特工**：
  - 桌機：按住 **Alt** 在地圖上拖曳框選；同時按 Shift 可加選。
  - 觸控裝置：開啟「特工」分頁的「框選模式」後拖曳框選；再按一次恢復移動地圖。
  - 也可以點地圖上的特工，或在清單中勾選。
  - 按「全隊」會選取全隊，指派內容也會套用到之後才加入的特工。
- **設定前往點**（特工指南針指向的位置）：
  - 桌機在地圖上**按右鍵**，觸控裝置**長按**地圖。
  - 在任務點附近設定時，前往點會自動對準任務點；也可以在「任務」分頁按「前往點設在此」。
  - 沒有選取特工時不會設定，只會提示。
- **指派任務**：在「特工」分頁的下拉選單，或「任務」分頁的「指派給已選」。特工只看得到任務名稱，看不到位置。
- **通知**：特工抵達前往點、走進任務點、越出範圍時，畫面會跳出提示並播放音效。
- **解散隊伍**：在「隊伍」分頁按「解散隊伍」，隊員全部離線，本隊資料立即刪除。

### 特工

1. 掃描指揮官的 QR code，或在首頁選「特工」輸入 6 位數加入碼。
2. 輸入暱稱（指揮官與主辦看得到，請勿使用真實姓名），按「同意並開始任務」，允許定位與方向感測。
3. 依指南針前進；燈號越多代表越接近前往點。畫面不會顯示距離數字。
4. 抵達前往點時顯示「已抵達前往點」，請等待指揮官的下一步指示；走進任務點時顯示「已抵達任務」。
5. 超出活動範圍時，指南針會變紅並先引導你回到範圍內。

同一台裝置重新整理或斷線後會自動回到隊伍；換裝置或清除瀏覽器資料則需要新的加入碼。

### 現場注意事項

- 網頁在手機**鎖屏或切到其他 App 時無法定位**。遊戲中會嘗試保持螢幕常亮，請提醒參加者不要鎖屏，並帶行動電源。
- 電子羅盤容易受金屬干擾；讀不到時改用行進方向。
- iOS 不支援網頁震動，提示以畫面與音效為主。
- 主辦密鑰放在網址中，可能留在瀏覽紀錄；用公用電腦開啟後，建議更換密鑰。

## 技術架構

| 部分 | 使用技術 |
|---|---|
| 前端 | React、TypeScript、Vite、React Router |
| 地圖 | MapLibre GL JS、OpenFreeMap、Terra Draw |
| 3D | Three.js（React Three Fiber） |
| 後端 | Cloudflare Workers、Durable Objects（WebSocket） |
| 測試 | Vitest（含 Workers 執行環境） |

```txt
shared/   前後端共用：通訊協定與驗證、地理計算
worker/   API 入口與活動 Durable Object（Game）
src/
  pages/      首頁、加入、指揮台、特工、主辦後台
  commander/  地圖、任務與特工清單、隊伍面板、3D 旗幟
  organizer/  主辦的隊伍管理
  agent/      導引邏輯、感測器、3D 指南針
  net/        WebSocket 連線與本機儲存
scripts/  模擬特工
```

| API | 用途 |
|---|---|
| `POST /api/teams` | 建立隊伍，回傳隊伍編號 |
| `GET /api/join/<加入碼>` | 查詢加入碼是否有效，回傳隊名 |
| `GET /api/game/ws` | WebSocket；主辦、指揮官、特工都連到這裡，以第一則訊息表明身分 |

## 設定

| 設定 | 位置 | 說明 |
|---|---|---|
| `ADMIN_KEY` | 正式站：Cloudflare secret；本機：`.dev.vars` | 主辦頁面網址中的密鑰。**未設定時無法部署**，也沒有人能進入主辦頁面 |
| `GAME` | `wrangler.jsonc` | 活動的 Durable Object binding（類別 `Game`） |
| `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID` | GitHub Actions secrets | 自動部署用 |
| `APP_URL` | GitHub Actions variable（選用） | 設定後，舊的 GitHub Pages 網址會轉址到這裡 |

判定數值（停留時間、邊界提醒距離、燈號門檻）在 `shared/geo.ts`；前往點半徑、加入碼效期、人數與隊伍上限在 `shared/protocol.ts`。

## 本機開發

需要 Node.js **22.19 以上**。在專案根目錄建立 `.dev.vars`（已被 git 忽略，每台開發機都要自己建立）：

```txt
ADMIN_KEY=任意一串本機用的密鑰
```

```powershell
npm.cmd install
npm.cmd run dev        # 前端與後端一起啟動；主辦頁面為 http://localhost:5173/admin/<ADMIN_KEY>
npm.cmd test
npm.cmd run lint
npm.cmd run build
```

本機的活動資料存在 `.wrangler/` 資料夾，重新啟動後仍會保留；要清空可以在主辦頁面「結束活動」，或刪除該資料夾。
手機瀏覽器只在 HTTPS 下提供定位，實機測試請部署後進行。

### 模擬特工

```powershell
npm.cmd run simulate -- --url http://localhost:5173                  # 建立隊伍，100 人走到前往點後解散
npm.cmd run simulate -- --url http://localhost:5173 --join 123456    # 用加入碼讓假特工加入現有隊伍
```

可加上 `--agents 30` 調整人數。

## 部署

網站部署在 Cloudflare Workers（前端靜態檔與後端同一個 Worker）。

### 第一次設定

1. 註冊 [Cloudflare](https://dash.cloudflare.com/sign-up) 免費帳號。
2. 建立 API token：Cloudflare 後台 → My Profile → API Tokens → Create Token → 使用「Edit Cloudflare Workers」範本。
3. 在 GitHub repo 的 Settings → Secrets and variables → Actions 新增 secrets：
   - `CLOUDFLARE_API_TOKEN`：上一步的 token。
   - `CLOUDFLARE_ACCOUNT_ID`：Cloudflare 後台 Workers & Pages 頁面右側的 Account ID。
4. **設定主辦密鑰 `ADMIN_KEY`**（以下兩種方式擇一）：
   - 指令：
     ```powershell
     npx wrangler login
     npx wrangler secret put ADMIN_KEY    # 依提示輸入一串夠長的亂碼
     ```
     如果 Worker 還沒部署過，wrangler 會詢問是否先建立。
   - 後台：Workers & Pages → `field-game` → Settings → Variables and Secrets → Add，類型選「Secret」，名稱 `ADMIN_KEY`。
5. （選用）在 GitHub Actions variables 新增 `APP_URL`，填入網站網址，舊的 GitHub Pages 會改為轉址。

`wrangler.jsonc` 已宣告 `ADMIN_KEY` 為必要 secret：**沒設定就部署，`wrangler deploy` 會失敗**，GitHub Actions 的部署步驟也會失敗，正式站會維持舊版。

### 自動部署

| 動作 | 結果 |
|---|---|
| 推送到 `main` | build、lint、test 通過後自動部署正式站 |
| 推送到其他分支（例如 `weslia-Copilot-dev`） | 不執行任何 workflow，不部署 |
| 開 PR 到 `main` | 只執行 build、lint、test，不部署 |

開發流程：在開發分支完成並推送 → 開 PR 確認 CI 通過 → 合併到 `main` 即部署。
部署會中斷所有 WebSocket 連線（客戶端會自動重連），**活動進行中請勿合併**。

網站位於 `https://field-game.<你的子網域>.workers.dev`，目前為 <https://field-game.field-game.workers.dev>。
也可以在本機執行 `npm.cmd run deploy` 手動部署。

### 更換主辦密鑰

重新執行 `npx wrangler secret put ADMIN_KEY`，或在後台修改 secret。新密鑰立即生效，舊網址會顯示「網址不正確」。

### 從第一版（房間制）升級

分隊版第一次部署時，會刪除舊的 `Room` Durable Object 與其中所有房間資料（wrangler migration `v2`）：

- 舊的房號、`/command/<房號>`、`/agent/<房號>` 連結全部失效。
- 部署前請確認沒有進行中的活動，並先完成上面的 `ADMIN_KEY` 設定。

## 尚未實作

- 依序闖關、特工自由選擇任務（目前由指揮官指派）。
- 計分與排行榜。
- 建立隊伍與查詢加入碼的 API 沒有頻率限制；網址公開後若遭濫用，需加上 Cloudflare rate limiting。
