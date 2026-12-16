# 微雨漫作 wayee handmade

手作工作室與小舖的官方網站。以 `docs/晴空 · 首頁-html` 的設計稿為基準，使用 **Next.js 16（App Router）+ MUI 9** 實作。

## 頁面

| 路徑 | 內容 |
| --- | --- |
| `/` | 首頁：主視覺輪播、核心手作、課表與預約、許願課程、關於、合作；有上架商品／文章時才顯示器物與日誌 |
| `/courses`、`/courses/[slug]` | 課程與許願課程；課程頁列出可預約場次 |
| `/works` | 照片牆：依手作項目與心情篩選（`?tag=`） |
| `/team` | 老師介紹 |
| `/shop` | 器物：分類篩選、商品列表、購物須知 |
| `/shop/[id]` | 商品頁：圖片、規格與 LINE 詢問入口 |
| `/booking` | 課表（場次預約）、依老師時段預約的服務（有上架服務時才顯示）、常見問題 |
| `/booking/manage` | 憑管理碼查詢，或經 Email 驗證後找回並取消預約 |
| `/booking/payment` | LINE Pay 付款完成後的結果頁（顯示管理碼） |
| `/refund-policy` | 付款與退款政策（草稿，內容須由工作室確認） |
| `/privacy` | 隱私權政策（草稿，內容須由工作室確認） |
| `/admin` | 商家後台（本站自有）；預約管理為 `/admin#/calendar`，重設密碼為 `/admin/reset-password` |
| `/journal` | 日誌：精選文章、標籤篩選、文章列表 |
| `/journal/[slug]` | 文章頁 |

> 商品目前為展示與 LINE 詢問，尚未提供購物車或線上付款（收費課程預約可用 LINE Pay 付款，見下方「LINE Pay 付款」）。預約、內容與後台都由本站自己的後端（Next.js Route Handlers + PostgreSQL）提供，不再依賴共用的 AndyStudio 平台；正式啟用需要資料庫、寄信服務，以及在後台建立服務與老師排班。

## 開發

需要 Node.js 22.18 以上（TypeScript 原生執行）與 Docker（本機 Postgres、Mailpit）。

```bash
npm ci
cp .env.example .env.local  # 首次設定；已有檔案時請直接編輯，避免覆蓋
npm run db:up        # Postgres 127.0.0.1:55432、Mailpit http://127.0.0.1:58025
npm run db:migrate   # 建立／更新資料表
npm run admin:create # 建立第一個擁有者帳號（互動輸入密碼，至少 12 字元）
npm run dev          # http://localhost:3001
npm run lint
npm run typecheck
npm test                 # 單元測試（不需資料庫）
npm run test:integration # 後端整合測試（需 npm run db:up；每個檔案使用臨時資料庫）
npm run test:e2e         # 瀏覽器測試（需 npm run db:up；使用 wayee_e2e 資料庫與 Mailpit）
npm run build
```

## 專案結構

```
src/
├── app/            # 路由：(site)/ 前台頁面、admin/ 後台、api/ 後端端點
├── admin/          # 商家後台（client app，hash 路由）
├── server/         # 後端：資料庫、預約、內容、帳號、寄信（只在伺服器執行）
│   └── db/migrations/  # SQL migration
├── shared/         # 前後端共用規則（時區、幣別、角色權限）
├── components/     # 前台共用元件
├── data/           # 前台靜態文案與商家資訊
└── theme/          # MUI theme 與字體
test/               # 單元測試；integration/ 為資料庫整合測試
e2e/                # Playwright
```

## 修改內容

課程、場次、首頁、照片牆、老師、商品與文章由後台管理、存在資料庫；少量靜態資訊在 `src/data/`：

- `site.ts` — 店名、地址、營業時間、預設社群連結
- `products.ts` / `shopInfo.ts` — 商品、分類、購物須知
- `services.ts` — 常見問題與保留的舊版服務範例；首頁與預約頁的服務改由 API 取得
- `posts.ts` — 日誌文章

## 設計系統

色彩與字體在 `src/theme/tokens.ts`（伺服器元件也可讀取），主題與斷點在 `src/theme/theme.ts`：

- 色彩：`theme.palette.sky.*`（底色 `#F7F3EE`、文字 `#37302D`、主色莓紅 `#A8454B`、線條 `#DDD0C6`…；沿用舊官網的暖色系，名稱保留原設計稿的 `sky`），在 `sx` 中可寫成 `'sky.ink'`
- 字體：Noto Sans TC（內文）、Noto Serif TC（標題）、Cormorant Garamond（英文斜體）
- Typography 變體：`idx`（段落序號）、`en`（英文副標）、`sectionTitle`（區塊標題）
- 斷點：`sm` = 761px、`md` = 1001px，對應設計稿的 760px / 1000px
- MUI `Link` 與 `Button href` 預設使用 `next/link`

## 後端與資料庫

後端位於 `src/server/`，由 Next.js Route Handlers 提供，資料存在 PostgreSQL（Drizzle ORM）。設計自 AndyStudio 平台移植，但只服務本工作室：沒有多租戶、方案或平台管理。

| 端點 | 用途 |
| --- | --- |
| `/api/booking/*` | 前台公開預約（與舊代理相同的路徑與回應格式） |
| `/api/admin/*` | 後台 API（需登入；只接受本站帶 `X-Admin-Client` 的請求） |
| `/api/cron/maintenance` | 排程：結束逾時的付款保留、向 LINE Pay 補查結果不明的付款、寄出到期通知（含前一天提醒）、清除過期資料；需 `CRON_SECRET` |
| `/api/media/*` | 本機開發的圖片（正式環境使用 Vercel Blob） |

公開預約端點：`studio`、`services`、`staff`、`availability`（GET）；`bookings`、`manage`、`manage/cancel`、`recovery/request`、`recovery/verify`、`recovery/bookings`、`recovery/cancel`、`payment/result`（POST）；LINE Pay 導回用的 `payment/linepay/confirm`、`payment/linepay/cancel`（GET）。

- 環境變數見 `.env.example`；全部只在伺服器讀取，不得使用 `NEXT_PUBLIC_`。
- 防重複預約由資料庫排除約束（`bookings_no_overlap`）保證；並發請求也只會有一筆成功。
- 通知信以資料庫 outbox 保存：回應送出後立即寄送（`after()`），漏寄或提醒信由排程補寄；每封信只嘗試一次，不會重複寄出。
- 未設定 `SMTP_URL`／`MAIL_FROM` 時不寄信，預約仍可成立，畫面不會宣稱管理碼已寄出。
- 後台帳號 session 為 HttpOnly、`SameSite=Strict`、`Path=/api/admin` cookie，只存雜湊；登入失敗、重設密碼與公開預約都有以資料庫計數的限流。

- 預約時間使用 API 提供的 UTC start，畫面採商家時區；TWD／JPY 為整數元，其他支援幣別以兩位 minor unit 換算。
- 人數只寫入 note，不會預留團體容量或乘算價格；團體名額與費用須工作室確認。
- 取得管理碼後請使用者自行保存。管理碼只存在頁面記憶體與 POST body，不寫入網址、localStorage 或 sessionStorage；預約結束後後端拒絕查詢。LINE Pay 付款期間，管理碼以 `MANAGE_TOKEN_KEY` 加密後存在 HttpOnly、`SameSite=Lax`、`Path=/api/booking` 的付款收據 cookie，付款完成後只有同一個瀏覽器能在結果頁看到；同時隨確認信寄出。
- 遺失管理碼時須輸入姓名與 Email 或電話；後端不透露是否吻合，只把一次性驗證碼寄到預約保存的 Email。短效復原 session 只保留在頁面記憶體。
- 409 會刷新時段；建立預約不自動重試。網路／伺服器錯誤可能發生在預約已成立之後，畫面會提示先聯絡工作室確認，避免重複預約。
- 公開端點限制固定路徑與參數，回應 no-store；寫入需同源（Origin／Sec-Fetch-Site）、JSON 且 8 KB 以內。
- 限流：每個用戶端 IP 每小時建立預約 10 次、管理操作 30 次、復原操作 60 次（失敗亦計次），另有全站上限；同一聯絡資料 15 分鐘內最多 3 次驗證碼申請、每個驗證碼最多 5 次嘗試。用戶端 IP 只在 Vercel（自動）或設定 `TRUST_PROXY=true` 的可信代理後方，取 `X-Forwarded-For` 最右邊的公網位址；否則全部共用一個計數。

## 課程場次

- 場次類型：`fixed`（固定課程）、`open`（整天開放，顧客自選 90 分鐘時段與作品）、`market`（市集，不開放預約）。在後台「場次」管理；可複製到下週。
- 名額：教室座位數（後台「場次」頁，預設 6）由**同一時間的所有場次共用**；場次可另設「本場名額」。「其他管道已預約人數」會先保留座位。預約與計算座位在同一個 advisory lock 內進行，不會超賣；額滿回 409 `SESSION_FULL`。
- 固定課程的結束時間只用來計算座位，網站與通知信不顯示。
- 費用可填整數（顯示 NT$ 並計算總額）或文字（如「依作品而定」）。文字費用一律現場確認，不會走線上付款；LINE Pay 啟用時，整數費用的場次以「單價 × 人數」付款。
- 已有人預約的場次不能改時間；取消場次會一併取消預約並寄信。後台可替顧客加入名單，也可超過名額。
- 首頁、老師、照片牆、連結與節慶裝飾在後台「網站內容」維護；課程在「課程」維護。變更需要管理員以上權限，儲存後立即公開。

## LINE Pay 付款

設定 `LINE_PAY_CHANNEL_ID` 與 `LINE_PAY_CHANNEL_SECRET` 後啟用（另需 `SITE_URL`、`MANAGE_TOKEN_KEY`；只設一半會以 503 拒絕收費預約，不會變成免付款）。`LINE_PAY_ENV`：`sandbox`（預設）、`production`，或只供開發／E2E 使用的 `mock`（正式 build 拒絕）。

- 範圍：價格大於 0 的 TWD 課程，線上預約須以 LINE Pay（Online API v3）付全額；免費課程、未啟用 LINE Pay、後台建立的預約維持原流程。商品結帳尚未提供。
- 流程：送出預約 → 預約為「待付款」並保留時段 20 分鐘 → 導向 LINE Pay → 導回 `/api/booking/payment/linepay/confirm` → 伺服器以資料庫中的金額呼叫 Confirm（一次）→ 預約「已確認」並寄確認信 → `/booking/payment` 顯示管理碼。付款成功一律直接確認，不經「需人工確認」設定。
- 取消或逾時：在 LINE Pay 取消、或 20 分鐘內未付款，預約取消並釋出時段，不寄信、不扣款；保留結束後才導回的付款不會被請款。
- 結果不明：Confirm 逾時或暫時錯誤時，以 Check API 查詢後處理；仍不明的由排程補查（Hobby 方案排程一天一次，補查會延後）。已呼叫 Confirm 的付款不會被逾時規則直接取消。
- 退款：已付款的預約被取消後，列在後台「商家資訊」的待處理退款；在預約詳情可部分或全額退款（LINE Pay Refund API），或標記不再退款。需要 `payment:refund` 權限（管理員以上），並寫入操作紀錄。退款結果不明時不記錄，請先到 LINE Pay 商家中心確認再重試。
- 本機開發：`.env.local` 設 `LINE_PAY_ENV=mock`，付款頁為本站的模擬頁；`npm run test:e2e` 預設使用 mock。

## 商家後台

- 前台不顯示後台入口，工作室人員直接開啟 `/admin`（建議加入書籤）；後台上方「返回網站」回到前台。
- 頁面：商家資訊（名稱、Logo、變更密碼）、場次（課表、名額、名單）、課程、網站內容（首頁、老師、照片牆、連結）、預約行事曆、顧客、服務、員工（班表、休假／公休）、文章、商品、設定、成員、操作紀錄。
- 角色：擁有者 > 管理員 > 編輯／檢視者；權限由 API 檢查，選單只隱藏無權限的頁面。擁有者以 `npm run admin:create` 建立，其他成員由後台新增（需設定初始密碼）。
- 忘記密碼：重設連結寄到 `SITE_URL/admin/reset-password`，30 分鐘內有效、只能用一次，重設後所有裝置登出。

## 部署（Vercel + 託管 Postgres）

正式網域：`wayee-studio.com`（Vercel 購買，DNS 由 Vercel 管理）。目前先以 Hobby 方案測試，正式上線前升級 Pro（見下方「Hobby 與 Pro」）。帳號、付款與後台操作由網站擁有者執行，依序：

1. **建立專案**：Vercel → Add New → Project → 匯入 GitHub repo `WayeeHandemade`。Framework 自動偵測為 Next.js，Build／Install 指令不用改；Production Branch 用 `main`（正式版本，由 `release/*` 合併而來）；`develop` 等其他分支的推送會產生 Preview 部署。第一次部署前先完成第 2–5 步的環境變數，否則網站會因沒有資料庫而出錯。
2. **資料庫**：專案 → Storage → 建立 Neon（Postgres），區域選離台灣近的（例如 Singapore）。連到專案後會自動加入連線變數；把 pooled 連線字串設為 `DATABASE_URL`，direct（non-pooled）連線字串記下來給第 6 步用。
3. **圖片**：專案 → Storage → 建立 Blob store 並連到專案（自動加入 `BLOB_READ_WRITE_TOKEN`）。單張上限 4 MiB。
4. **寄信**：申請 SMTP 服務（例如 Resend），新增寄件網域 `wayee-studio.com`，把服務提供的 SPF、DKIM（TXT／MX）記錄加到 Vercel → Domains → `wayee-studio.com` → DNS Records，另加 DMARC：`_dmarc` TXT `v=DMARC1; p=none`。驗證通過後設定 `SMTP_URL`（例如 `smtps://resend:API_KEY@smtp.resend.com:465`）與 `MAIL_FROM`（例如 `微雨漫作 <no-reply@wayee-studio.com>`）。
5. **其他環境變數**（Settings → Environment Variables，Production 與 Preview 都要）：
   - `SITE_URL=https://wayee-studio.com`
   - `MANAGE_TOKEN_KEY`：`openssl rand -hex 32`
   - `CRON_SECRET`：`openssl rand -hex 24`
   - 不要設定 `COOKIE_SECURE=false`、`TRUST_PROXY`（Vercel 自動處理）。
   - LINE Pay 先不設定；取得 Sandbox Channel 後再加 `LINE_PAY_CHANNEL_ID`、`LINE_PAY_CHANNEL_SECRET`、`LINE_PAY_ENV=sandbox`，驗收後改 `production` 並換成正式 Channel。未設定時收費課程維持原預約流程，不收款。
6. **建立資料表與擁有者**（本機執行，連線字串不要存進檔案或 Git）：

   ```bash
   MIGRATION_DATABASE_URL='<Neon direct 連線字串>' npm run db:migrate
   DATABASE_URL='<Neon pooled 連線字串>' npm run admin:create
   ```

   `admin:create` 會詢問 Email、名稱與密碼（至少 12 字元）。之後每次有新的 migration（`src/server/db/migrations/`），部署前都要先執行一次 `db:migrate`。
7. **部署與網域**：Deployments → Redeploy（套用環境變數）。專案 → Settings → Domains 加入 `wayee-studio.com` 與 `www.wayee-studio.com`，把其中一個設為轉址到另一個；DNS 在 Vercel，憑證自動簽發。完成後到後台「設定」填入網站網址。
8. **驗收**：`https://wayee-studio.com` 開啟正常；免費課程預約 → 收到確認信 → 以管理碼查詢與取消；`/admin` 登入、發布文章後前台可見；忘記密碼信收得到；`curl -i https://wayee-studio.com/api/cron/maintenance` 回 401。

### Hobby 與 Pro

- 方案屬於 Vercel Team（範圍），不是單一專案；網域、專案需在同一個範圍。升級 Pro 時若網域在個人範圍，需在 Domains 移到 Pro Team。
- Hobby 排程每天只能執行一次，`vercel.json` 設為每天 UTC 12:00（台灣 20:00）呼叫 `/api/cron/maintenance`（Hobby 的實際執行時間可能落在該小時內任一時刻）。影響：前一天晚上 8 點前已存在、隔天 20:00 前開始的預約，提醒信在前一晚寄出；之後才建立或時段較晚的預約，提醒信可能在當天才寄，甚至不寄；寄信失敗的補寄、LINE Pay 結果不明的補查最多延後一天。
- Hobby 條款限非商業用途；正式營業前升級 Pro，並把 `vercel.json` 的 `schedule` 改回每小時 `0 * * * *`。

## 商家管理文章與商品（CMS）

日誌、器物與首頁的對應區塊直接讀取資料庫中已發布的內容。商家可在 `/admin` 的「文章」「商品」新增內容、上傳圖片與儲存草稿，再由 admin／owner 發布；任何修改都會回到草稿，需重新發布。既有 `src/data/posts.ts`、`src/data/products.ts` 示範資料保留供歷史參考，這些頁面已不再讀取其陣列。

- 網址採後台填寫的 slug：`/journal/{slug}`、`/shop/{slug}`。只顯示已發布資料；草稿、下架或不存在內容回應找不到頁面。修改 slug 不自動轉址。
- 發布、修改與下架後重新載入即反映，不需每次重新部署；頁面為動態 SSR，資料請求不快取。
- Markdown 支援以空行分隔的段落、`#`／`##`／`###` 標題、`- ` 清單、`**粗體**` 與 HTTP(S) 連結。HTML 顯示為文字，不執行；相對連結與其他 URL scheme 顯示為文字。
- 商品價格沿用平台規則：TWD/JPY 整元、USD 分。商品目前為展示，提供 LINE 詢問入口，沒有購物車或金流。
- 圖片上傳時檢查格式（PNG／JPEG／WebP 與檔頭）與大小；第一張為封面，其餘依排序顯示。
- 空清單、資料庫無法連線與不存在內容分別處理，不以示範資料掩蓋錯誤。預約與作品頁維持原有流程。

驗證：`npm run lint`、`npm run typecheck`、`npm test`、`npm run test:integration`、`npm run test:e2e`、`npm run build`。`E2E_PORT` 可覆寫 Playwright 測試 port；`E2E_REUSE_SERVER=1` 可沿用已啟動且指向 `wayee_e2e` 的開發伺服器。

## 匯入舊官網內容

把舊官網（wayeestudio.vercel.app）公開的課程、許願課程、今天起的場次、照片、老師與首頁文字匯入本站。標示「示範文案」的課程與 Unsplash 圖庫照不匯入。舊站已預約的人數只有總數（沒有姓名），會存成「其他管道已預約人數」。

```bash
npm run content:import-official                              # 預覽，不寫入
npm run content:import-official -- --publish                 # 寫入 DATABASE_URL 與圖片儲存
npm run content:import-official -- --publish --retire-demo   # 並隱藏 Instagram 示範內容（不刪除）
```

- 可重複執行：課程、首頁與場次以舊官網為準更新，**會覆蓋在後台對這些內容的修改**；已有本站預約的場次不會變動。切換網站後就不要再執行。
- 遠端資料庫需設 `IMPORT_ALLOW_REMOTE=1` 與 `BLOB_READ_WRITE_TOKEN`。

## 匯入 Instagram 示範內容

`scripts/instagram-content-manifest.mjs` 整理了 @wayee.studio 的 6 篇文章、4 件商品與 3 堂課程（皆標示為示範資料，價格與內容以工作室公告為準）。匯入程式直接寫入本站資料庫與圖片儲存：文章、商品發布；課程附照片並開放預約；建立「微雨老師」與每日 10:00–17:00 班表。重複執行會更新同一筆資料，不會重複建立。

```bash
export WAYEE_INSTAGRAM_SOURCE_DIR=/path/to/wayee-instagram   # 含 posts.json 與 images/
npm run content:import-instagram              # 預覽（不寫入）
npm run content:import-instagram -- --publish # 寫入 DATABASE_URL
```

預設只寫入本機資料庫；寫入遠端（例如正式資料庫）需另設 `IMPORT_ALLOW_REMOTE=1`，請先確認示範資料適合公開。`INSTAGRAM_DEMO=true` 搭配 `WAYEE_INSTAGRAM_SOURCE_DIR` 時，`npm run test:e2e` 會先匯入再執行 `e2e/instagram-content.spec.ts`。

## 回復方式

合併前保留分支供審查；合併後如需回復，經核准後以 revert 還原相關提交。資料庫 migration 只新增，不刪除資料；回復程式不需回復資料庫。但已有場次預約時，`0004` 之前的後台無法正確顯示這些預約（沒有老師與服務）。`.env.local` 為本機設定，不在 Git 範圍。
