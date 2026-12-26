# 大地任務（Field Game）

輔助**戶外大地遊戲**進行的網頁：指揮官在真實地圖上佈置活動，特工用手機指南針找到任務地點。
不需要註冊或登入。（「指揮官」「特工」是暫定名稱。）

## 專案目的

### 指揮官

- 建立房間，讓特工用房號或 QR code 加入。
- 在實際地圖上劃定活動範圍，設置任務名稱與座標。
- 即時追蹤所有特工的位置，看得出誰越界、誰失聯。
- 指定全體或個別特工的目前任務。
- 特工抵達任務地點時收到通知。

### 特工

- 輸入房號與暱稱加入，看到任務名稱。
- 指南針指向目前任務地點；不顯示距離數字，以燈號表示遠近。
- 接近活動範圍邊界時提醒；超出範圍時**優先引導返回**。
- 足夠接近任務地點時提示抵達，並通知指揮官。

### 隱私原則

除了定位與暱稱，不蒐集其他個人資訊，沒有帳號、Cookie 或分析工具。

- 暱稱與最後位置只存在該房間。指揮官結束活動即刪除；閒置超過 24 小時自動刪除。
- 特工只拿得到任務名稱，以及自己目前任務的座標。
- 地圖圖資由 [OpenFreeMap](https://openfreemap.org) 提供，指揮官瀏覽地圖時會向其伺服器下載圖磚。

## 使用方式

1. 指揮官開啟網站 →「指揮官」，畫活動範圍、放置任務。草稿存在裝置上，也可匯出成檔案。
2. 「開房」後讓特工掃描 QR code。
3. 特工輸入暱稱，按「同意並開始任務」，允許定位與方向感測。
4. 指揮官在「任務」分頁指派全體任務，或在「特工」分頁單獨指派。
5. 活動結束按「結束活動並刪除房間」。

指揮官權限存在開房的那台裝置（瀏覽器），換裝置無法接手同一個房間。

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
worker/   API 入口與房間 Durable Object
src/
  pages/      首頁、加入、指揮台、特工
  commander/  地圖、任務與特工清單、3D 旗幟
  agent/      導引邏輯、感測器、3D 指南針
  net/        WebSocket 連線與本機儲存
scripts/  模擬特工
```

每個房間是一個 Durable Object。抵達與越界由伺服器判定；位置只放在記憶體與連線附件，斷線時才寫入儲存。
判定數值（抵達停留時間、邊界提醒距離、燈號門檻）集中在 `shared/geo.ts`。

## 本機開發

需要 Node.js **22.19 以上**。

```powershell
npm.cmd install
npm.cmd run dev        # 前端與後端一起啟動
npm.cmd test
npm.cmd run lint
npm.cmd run build
```

手機瀏覽器只在 HTTPS 下提供定位，實機測試請部署後進行。

### 模擬特工

```powershell
npm.cmd run simulate -- --url http://localhost:5173                  # 100 人自動測試
npm.cmd run simulate -- --url http://localhost:5173 --code ABC123    # 加入現有房間
```

## 部署

第一次部署前：

1. 註冊 [Cloudflare](https://dash.cloudflare.com/sign-up) 免費帳號。
2. 建立有「Edit Cloudflare Workers」權限的 API token。
3. 在 GitHub repo 的 Settings → Secrets and variables → Actions 新增 secrets
   `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。
4. 推送到 `main` 後，網站位於 `https://field-game.<你的子網域>.workers.dev`。
5. （選用）新增 variable `APP_URL` 為上述網址，舊的 GitHub Pages 會改為轉址。

也可以在本機執行 `npx wrangler login` 後 `npm.cmd run deploy`。

## 尚未實作

- 依順序闖關、特工自由選擇任務（目前由指揮官指派）。
- 分隊（資料結構已預留 `teamId`）。
- 開房 API 沒有頻率限制；網址公開後若遭濫用，需加上 Cloudflare rate limiting。
