import type { Metadata } from 'next';
import PageHeader from '@/components/PageHeader';
import Wrap, { secPadding } from '@/components/Wrap';
import PaymentResult from '@/components/booking/PaymentResult';

export const metadata: Metadata = { title: '付款結果', robots: { index: false, follow: false }, referrer: 'no-referrer' };

/** LINE Pay sends the customer back here (through /api/booking/payment/linepay/*). */
export default async function PaymentResultPage({ searchParams }: { searchParams: Promise<{ order?: string | string[] }> }) {
  const { order } = await searchParams;
  const orderId = typeof order === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(order) ? order : undefined;
  return <>
    <PageHeader index="BOOKING" title="付款結果" en="payment"><p style={{ margin: 0 }}>LINE Pay 付款完成後，預約才會成立。</p></PageHeader>
    <Wrap sx={{ ...secPadding, maxWidth: 800 }}><PaymentResult orderId={orderId} /></Wrap>
  </>;
}
