# 大地任務（Field Game）

輔助**戶外大地遊戲**進行的網頁。主辦在真實地圖上佈置活動，各隊指揮官一步步引導特工，特工用手機指南針前往指定地點。
不需要註冊或登入。（「主辦」「指揮官」「特工」是暫定名稱。）

## 專案目的

整個網站同時只有**一場活動**。一支隊伍由一位指揮官與多位特工組成，活動中可以有多支隊伍。

### 主辦（後台）

- 劃定所有隊伍共用的活動範圍。
- 建立任務（名稱與座標），一次分配給全部隊伍或指定的隊伍。
- 決定各隊指揮官能否建立本隊任務、能否編輯主辦任務。
- 在地圖上看到所有特工、任務點與前往點，並查看各隊每位特工抵達過哪些任務。
- 結束活動：清除所有隊伍與特工，保留範圍與任務供下次使用。

### 指揮官

- 輸入隊名即建立隊伍，取得 8 碼**隊伍編號**。隊伍編號只給指揮官與主辦，換裝置時輸入它即可接手。
- 產生 5 分鐘有效的 6 位數**加入碼**（附 QR code）讓特工加入。
- 對全隊、單一或一批特工指派**任務**（特工只看到名稱）與**前往點**（特工指南針指向的位置）。
- 特工抵達前往點或任務點時收到通知；越界、失聯一目了然。

### 特工

- 輸入加入碼與暱稱加入，看到隊名與目前任務名稱。
- 指南針指向指揮官設定的前往點；不顯示距離數字，以燈號表示遠近。
- 接近活動範圍邊界時提醒；超出範圍時**優先引導返回**。
- 抵達前往點或任務點時顯示提示，並通知指揮官。

### 隱私原則

除了定位與暱稱，不蒐集其他個人資訊，沒有帳號、Cookie 或分析工具。

- 暱稱與最後位置只存在活動中。隊伍解散或主辦結束活動即刪除；閒置超過 24 小時自動刪除。
- 特工拿不到任何任務座標，只有前往點與目前任務名稱。
- 地圖圖資由 [OpenFreeMap](https://openfreemap.org) 提供，瀏覽地圖時會向其伺服器下載圖磚。

## 使用方式

1. 主辦開啟 `/admin/<主辦密鑰>`（不從首頁連結），畫範圍、放任務，並在「任務」分頁分配給隊伍。
2. 指揮官在首頁選「指揮官」，輸入隊名建立隊伍；在「隊伍」分頁產生加入碼。
3. 特工掃描 QR code 或在首頁選「特工」輸入加入碼與暱稱，按「同意並開始任務」並允許定位與方向感測。
4. 指揮官選取特工後設定前往點，可以指派任務：
   - 桌機：**Alt＋拖曳**框選特工，在地圖上**右鍵**設定前往點。
   - 觸控：開啟「框選模式」後拖曳框選，**長按**地圖設定前往點。
   - 在任務點上設定時，前往點會自動對準任務點。
   - 選「全隊」時，指派內容也會套用到之後才加入的特工。
5. 活動結束由主辦按「結束活動」，或由指揮官解散自己的隊伍。

### 現場注意事項

- 網頁在手機**鎖屏或切到其他 App 時無法定位**。遊戲中會嘗試保持螢幕常亮，請提醒參加者不要鎖屏，並帶行動電源。
- 電子羅盤容易受金屬干擾；讀不到時改用行進方向。
- iOS 不支援網頁震動，提示以畫面與音效為主。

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

整場活動是單一 Durable Object，主辦、指揮官與特工都連到 `/api/game/ws`，以第一則訊息表明身分。
抵達與越界由伺服器判定；位置只放在記憶體與連線附件，斷線或抵達時才寫入儲存。
判定數值（停留時間、邊界提醒距離、燈號門檻）集中在 `shared/geo.ts`，前往點半徑與各種上限在 `shared/protocol.ts`。

## 本機開發

需要 Node.js **22.19 以上**。先在專案根目錄建立 `.dev.vars`（已被 git 忽略）設定主辦密鑰：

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

手機瀏覽器只在 HTTPS 下提供定位，實機測試請部署後進行。

### 模擬特工

```powershell
npm.cmd run simulate -- --url http://localhost:5173                  # 建立隊伍，100 人走到前往點
npm.cmd run simulate -- --url http://localhost:5173 --join 123456    # 用加入碼加入現有隊伍
```

## 部署

第一次部署前：

1. 註冊 [Cloudflare](https://dash.cloudflare.com/sign-up) 免費帳號。
2. 建立有「Edit Cloudflare Workers」權限的 API token。
3. 在 GitHub repo 的 Settings → Secrets and variables → Actions 新增 secrets
   `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。
4. 設定主辦密鑰：本機執行 `npx wrangler login` 後執行 `npx wrangler secret put ADMIN_KEY`，輸入一串夠長的亂碼。
   主辦頁面即為 `https://<網站>/admin/<ADMIN_KEY>`；更換 secret 後舊網址立即失效。
5. 推送到 `main` 後，網站位於 `https://field-game.<你的子網域>.workers.dev`。推送其他分支不會部署。
6. （選用）新增 variable `APP_URL` 為上述網址，舊的 GitHub Pages 會改為轉址。

也可以在本機執行 `npm.cmd run deploy`。

## 尚未實作

- 依序闖關、特工自由選擇任務（目前由指揮官指派）。
- 計分與排行榜。
- 建立隊伍與查詢加入碼的 API 沒有頻率限制；網址公開後若遭濫用，需加上 Cloudflare rate limiting。
