# Changelog

## [Unreleased]
### Added
- LINE Pay 預約付款：收費課程付款後才成立預約，逾時或取消自動釋出時段；付款結果頁、退款政策頁；後台付款紀錄、部分／全額退款與待處理退款清單
- 預約管理碼遺失復原：以姓名與 Email／電話核對後，透過 Email 一次性驗證碼查詢及取消預約
- 預約服務一鍵帶入表單、電話欄位與管理碼複製回饋
### Fixed
- 預約服務載入失敗時提供快速錯誤、重試與 LINE／Instagram 備援聯絡
- 手機商品列表改用較易閱讀的單欄版面
### Changed
- 移除未開放的購物袋與電子報假互動，商品改為 LINE 詢問
- 將首頁、作品與購物須知的佔位文案更新為可閱讀內容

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
