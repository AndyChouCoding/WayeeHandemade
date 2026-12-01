import AdminRoot from '@/admin/AdminRoot';

/** /admin (hash-routed pages such as /admin#/calendar) and /admin/reset-password#token=… */
export default async function AdminPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params;
  if (slug && !(slug.length === 1 && slug[0] === 'reset-password')) {
    const { notFound } = await import('next/navigation');
    notFound();
  }
  return <AdminRoot />;
}
