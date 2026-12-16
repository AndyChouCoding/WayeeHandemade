# Changelog

## [Unreleased]
### Added
- 課程場次預約：固定、整天開放與市集場次，教室座位由同時段場次共用，防止超賣；額滿引導至 LINE
- 課表（月曆／清單）、課程頁、許願課程、照片牆篩選、老師介紹
- 後台「場次」「課程」「網站內容」：名單、加入顧客、取消場次並通知、首頁與照片管理、節慶裝飾開關
- 舊官網內容匯入工具（`content:import-official`）
### Changed
- 前台改為舊官網的暖色風格與首頁順序；主視覺放慢並可暫停；選單只顯示有內容的頁面
- 作品頁改為照片牆
- 前台不再顯示商家後台入口
### Fixed
- 伺服器元件的標題未套用襯線字體

## [v1.0.0] - 2026-12-14
### Added
- 自有後端：Next.js Route Handlers + PostgreSQL（Drizzle），預約、內容、寄信佇列與排程皆由本站提供，不再依賴共用平台
- 商家後台 `/admin`：登入與重設密碼、預約行事曆、顧客、服務、老師班表與休假、文章與商品（含圖片上傳）、設定、成員權限、操作紀錄
- 日誌與器物改讀後台發布的內容；Instagram 示範內容匯入工具
- 預約確認、取消、異動與前一天提醒通知信
- LINE Pay 預約付款：收費課程付款後才成立預約，逾時或取消自動釋出時段；付款結果頁、退款政策頁；後台付款紀錄、部分／全額退款與待處理退款清單
- 預約管理碼遺失復原：以姓名與 Email／電話核對後，透過 Email 一次性驗證碼查詢及取消預約
- 預約服務一鍵帶入表單、電話欄位與管理碼複製回饋
- 隱私權政策頁；Vercel 部署手冊（正式網域 wayee-studio.com）與基本安全標頭
### Fixed
- 預約服務載入失敗時提供快速錯誤、重試與 LINE／Instagram 備援聯絡
- 手機商品列表改用較易閱讀的單欄版面
### Changed
- 移除未開放的購物袋與電子報假互動，商品改為 LINE 詢問
- 將首頁、作品與購物須知的佔位文案更新為可閱讀內容
- 排程改為每日一次（Vercel Hobby 測試期間）

## [v0.1.0] - 2026-10-19
### Added
- Next.js 16 + MUI 9 project scaffold with App Router, TypeScript and ESLint
- MUI theme carrying the 晴空 design tokens (palette, typography, 760/1000px breakpoints)
- Shared layout: sticky header with mobile menu, footer with newsletter form (visual only)
- Home page: hero with vertical title, about, works, shop, booking and journal sections
- Shared content data (`src/data`) with placeholder copy for works, products, services and posts
- Works page (`/works`): page header, category filter and gallery grid, custom-order call to action
- Shop page (`/shop`): category filter, product grid and shopping notice
- Product detail page (`/shop/[id]`) with gallery, specs, quantity stepper and add-to-bag button (visual only)
- Booking page (`/booking`): service details with anchors, booking form (visual only) and FAQ accordion
- Journal page (`/journal`): featured post, tag filter and post list
- Post page (`/journal/[slug]`) with article layout and newer/older navigation
- README with setup, structure and content-editing guide
