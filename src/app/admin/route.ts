import { adminPage, adminRedirect } from '@/lib/admin-page';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET() {
  return adminRedirect(process.env.STUDIO_ADMIN_PUBLIC_URL) ?? adminPage(process.env.STUDIO_ADMIN_URL);
}
