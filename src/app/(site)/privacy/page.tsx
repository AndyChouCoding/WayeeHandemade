import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import PageHeader from '@/components/PageHeader';
import Wrap, { secPadding } from '@/components/Wrap';
import { site } from '@/data/site';

export const metadata: Metadata = { title: '隱私權政策' };

// Draft wording: the studio must confirm it (and have it checked against the Personal Data Protection Act) before going live.
const sections: [string, string[]][] = [
  ['蒐集的資料', [
    '線上預約時，我們會蒐集您填寫的姓名、Email、電話（選填）、LINE 暱稱（選填）、人數與留言，以及預約的課程與時段。',
    '為了防止濫用，系統會短期記錄連線的 IP 位址與操作次數。',
    '以 LINE Pay 付款時，我們只保存付款金額、交易編號與付款狀態；信用卡等付款資訊由 LINE Pay 處理，本站不會取得。',
  ]],
  ['使用目的', [
    '安排與管理您的預約、寄送預約確認、異動、取消與課前提醒通知、協助您找回預約，以及處理付款與退款。',
    '我們不會將您的資料用於上述目的以外的行銷，也不會出售給第三方。',
  ]],
  ['保存期間', [
    '預約與付款紀錄保存至處理完成，並依法令或會計需要保存一段期間；保存期限：待工作室確認後公告。',
    '找回預約的驗證碼、登入與操作次數等安全紀錄，約一天後自動刪除。',
  ]],
  ['合作的服務商', [
    '網站主機與圖片儲存：Vercel；資料庫：Neon；寄信：電子郵件服務商；付款：LINE Pay。這些服務商只在提供服務所需範圍內處理資料，伺服器可能位於台灣以外的地區。',
  ]],
  ['Cookie', [
    '本站只使用運作必要的 Cookie：付款完成後，暫時保存您的預約管理碼，讓付款結果頁能顯示給您；商家後台的登入狀態。本站不使用廣告或追蹤 Cookie。',
  ]],
  ['您的權利', [
    '您可以要求查詢、閱覽、複製、補充、更正，或停止使用、刪除您的個人資料。預約可於「管理預約」頁面以管理碼查詢與取消；其他需求請聯絡工作室，我們會在確認身分後處理。',
  ]],
  ['聯絡我們', [`對隱私權有任何疑問，請透過 LINE 或 Instagram（${site.account}）聯絡${site.name}。`]],
];

export default function PrivacyPage() {
  return <>
    <PageHeader index="POLICY" title="隱私權政策" en="privacy"><p style={{ margin: 0 }}>我們如何蒐集、使用與保護您的個人資料。</p></PageHeader>
    <Wrap sx={{ ...secPadding, maxWidth: 800 }}>
      <Stack spacing={5}>
        {sections.map(([title, items]) => <Stack key={title} spacing={1.5} component="section">
          <Typography variant="h6" component="h2">{title}</Typography>
          {items.map((item) => <Typography key={item}>{item}</Typography>)}
        </Stack>)}
      </Stack>
    </Wrap>
  </>;
}
