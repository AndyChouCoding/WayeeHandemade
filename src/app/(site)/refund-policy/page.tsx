import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import PageHeader from '@/components/PageHeader';
import Wrap, { secPadding } from '@/components/Wrap';

export const metadata: Metadata = { title: '付款與退款政策' };

// Draft wording: the studio must confirm the refund terms before going live with LINE Pay.
const sections: [string, string[]][] = [
  ['付款方式', [
    '線上預約的收費課程，以 LINE Pay 全額付款，付款完成才算預約成功。',
    '送出預約後，時段會為您保留 20 分鐘；未在時間內完成付款，預約自動取消，不會扣款。',
    '多人或團體費用由工作室另行確認，不包含在線上付款金額內。',
  ]],
  ['取消預約', [
    '請在課程開始前的線上取消期限內，於「管理預約」頁面以管理碼取消，或聯絡工作室。',
    '超過線上取消期限，請直接聯絡工作室。',
  ]],
  ['退款', [
    '已付款的預約取消後，由工作室確認退款金額，並透過 LINE Pay 原路退回。',
    '退款入帳時間依 LINE Pay 及發卡銀行作業而定。',
    '退款比例與手續費規則：待工作室確認後公告。',
  ]],
  ['聯絡我們', ['對付款或退款有疑問，請透過 LINE 或 Instagram 聯絡工作室。']],
];

export default function RefundPolicyPage() {
  return <>
    <PageHeader index="POLICY" title="付款與退款政策" en="payment & refunds"><p style={{ margin: 0 }}>線上預約付款、取消與退款說明。</p></PageHeader>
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
