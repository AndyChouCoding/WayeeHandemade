import type { Metadata } from 'next';
import ContentMessage from '@/components/ContentMessage';
import PageHeader from '@/components/PageHeader';
import PhotoWall from '@/components/works/PhotoWall';
import Wrap, { secPadding } from '@/components/Wrap';
import { getSiteView } from '@/lib/site-server';

export const metadata: Metadata = { title: '照片牆' };

export default async function WorksPage({ searchParams }: { searchParams: Promise<{ tag?: string | string[] }> }) {
  const [{ tag }, site] = await Promise.all([searchParams, getSiteView()]);
  const photos = site.gallery.flatMap((g) => { const url = site.image(g.imageId); return url ? [{ url, tags: g.tags }] : []; });
  return (
    <>
      <PageHeader index="GALLERY" title="照片牆" en="works & pieces"><p style={{ margin: 0 }}>挑一個項目或心情，看看大家做了什麼。</p></PageHeader>
      <Wrap component="section" sx={{ ...secPadding, pt: { xs: 4, sm: 6 } }}>
        {photos.length ? <PhotoWall key={String(tag)} photos={photos} groups={site.tagGroups} initialTag={typeof tag === 'string' ? tag : undefined} /> : <ContentMessage error={null} empty="照片整理中，先到 Instagram 看看作品。" />}
      </Wrap>
    </>
  );
}
