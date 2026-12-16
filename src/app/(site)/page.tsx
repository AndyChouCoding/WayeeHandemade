import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import ClassCalendar from '@/components/classes/ClassCalendar';
import CourseCard, { cardGrid } from '@/components/classes/CourseCard';
import HeroCarousel from '@/components/classes/HeroCarousel';
import SectionTitle from '@/components/classes/SectionTitle';
import ContentImage from '@/components/ContentImage';
import ContentMessage from '@/components/ContentMessage';
import Hero from '@/components/home/Hero';
import LineButton from '@/components/LineButton';
import MarkdownContent from '@/components/MarkdownContent';
import PostRow from '@/components/PostRow';
import ProductCard from '@/components/ProductCard';
import SectionHeading from '@/components/SectionHeading';
import Wrap, { secPadding } from '@/components/Wrap';
import { postView, productView } from '@/lib/content';
import { contentList } from '@/lib/content-server';
import { getCourses, getSchedule, getSiteView, toCard } from '@/lib/site-server';
import { fonts } from '@/theme/tokens';

const half = { display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'repeat(2, minmax(0,1fr))' } } as const;
const photo = { width: '100%', height: '100%', minHeight: { xs: 280, md: 520 }, maxHeight: { xs: 420, md: 'none' }, objectFit: 'cover', display: 'block' } as const;

export default async function HomePage() {
  const [site, schedule, courses, posts, products] = await Promise.all([getSiteView(), getSchedule(), getCourses(), contentList('posts'), contentList('products')]);
  const festive = site.seasonal === 'christmas';
  const wishes = courses?.filter((c) => c.wish) ?? [];
  const aboutImage = site.image(site.about.imageId);
  const cooperationImage = site.image(site.cooperation.imageId);

  return (
    <>
      {site.hero.length ? <HeroCarousel festive={festive} slides={site.hero.map((h) => ({ ...h, image: site.image(h.imageId) }))} /> : <Hero />}

      {/* Crafts → photos of that craft */}
      {site.crafts.length > 0 && (
        <Wrap component="section" sx={secPadding}>
          <SectionTitle title="核心手作課程" center>點一個項目，看看大家做了什麼。</SectionTitle>
          <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: { xs: '12px', sm: '14px' } }}>
            {site.crafts.map((c) => (
              <Box component="li" key={c.name} sx={{ width: { xs: 'calc((100% - 24px) / 3)', md: `calc((100% - ${(site.crafts.length - 1) * 14}px) / ${site.crafts.length})` }, maxWidth: 220 }}>
                <Link href={`/works?tag=${encodeURIComponent(c.name)}`} sx={{ display: 'block', borderRadius: '14px', overflow: 'hidden', bgcolor: 'sky.paper', border: 1, borderColor: 'sky.line', '&:hover': { borderColor: 'sky.accent' } }}>
                  <ContentImage url={site.image(c.imageId)} alt="" ratio="4 / 5" />
                  <Box component="span" sx={{ display: 'grid', placeItems: 'center', textAlign: 'center', minHeight: 48, px: '4px', fontFamily: fonts.serif, fontWeight: 600, fontSize: { xs: 14, sm: 16 }, lineHeight: 1.35 }}>{c.name}</Box>
                </Link>
              </Box>
            ))}
          </Box>
        </Wrap>
      )}

      {/* Class schedule */}
      <Box component="section" id="calendar" sx={{ position: 'relative', bgcolor: 'sky.blush', scrollMarginTop: 72, ...(festive && { '&::before': { content: '""', position: 'absolute', inset: '0 0 auto', height: 78, background: 'url(/images/decor/ornaments.svg) repeat-x 0 0 / 300px 77px', pointerEvents: 'none' } }) }}>
        <Wrap sx={{ ...secPadding, ...(festive && { pt: { xs: '104px', sm: '128px' } }) }}>
          <SectionTitle title="課表與預約">點選課程就能預約，不用先加入會員。</SectionTitle>
          {schedule ? <ClassCalendar schedule={schedule} line={site.line} /> : <ContentMessage error="unavailable" empty="" />}
        </Wrap>
      </Box>

      {/* Requested classes */}
      {wishes.length > 0 && (
        <Wrap component="section" id="wish" sx={{ ...secPadding, scrollMarginTop: 72 }}>
          <SectionTitle title="許願課程" center>這個月剛好沒有你想要的課程嗎？許願給我們，揪團就開課！</SectionTitle>
          <Box component="ul" sx={cardGrid}>{wishes.map((c) => <li key={c.id}><CourseCard course={toCard(c)} /></li>)}</Box>
        </Wrap>
      )}

      {site.hasProducts && (
        <Wrap component="section" sx={secPadding}>
          <SectionHeading index="SHOP" title="器物" more={{ label: '進入小舖', href: '/shop' }} />
          <Box sx={{ mt: 4, display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', md: 'repeat(4, minmax(0,1fr))' }, gap: { xs: '28px 16px', sm: '40px 28px' } }}>
            {products.data?.map(productView).slice(0, 4).map((p) => <ProductCard key={p.id} product={p} href={`/shop/${p.id}`} />)}
          </Box>
        </Wrap>
      )}

      {/* About */}
      {site.about.text && (
        <Box component="section" id="about" sx={{ ...half, bgcolor: 'sky.sage', scrollMarginTop: 72 }}>
          <Stack sx={{ justifyContent: 'center', alignItems: 'flex-start', gap: 2, px: { xs: '22px', sm: '40px', md: '7vw' }, py: { xs: '56px', md: '72px' }, '& strong': { color: 'sky.accent' } }}>
            <Typography variant="sectionTitle">{site.about.title}</Typography>
            <MarkdownContent text={site.about.text} />
            {site.team.length > 0 && <LineButton solid href="/team">認識我們</LineButton>}
          </Stack>
          {aboutImage && <Box component="img" src={aboutImage} alt="微雨漫作工作室門面" loading="lazy" sx={photo} />}
        </Box>
      )}

      {/* Cooperation */}
      {site.cooperation.items.length > 0 && (
        <Box component="section" id="contact" sx={{ ...half, bgcolor: 'sky.paper', scrollMarginTop: 72 }}>
          {cooperationImage && <Box component="img" src={cooperationImage} alt="團體手作活動" loading="lazy" sx={photo} />}
          <Stack sx={{ justifyContent: 'center', alignItems: 'flex-start', gap: 3, px: { xs: '22px', sm: '40px', md: '7vw' }, py: { xs: '56px', md: '72px' } }}>
            <Typography variant="sectionTitle">聊聊合作</Typography>
            <Box component="ul" sx={{ m: 0, pl: '1.2em', width: '100%', columns: { sm: 2 }, columnGap: '40px', '& li': { py: '8px' }, '& li::marker': { color: 'sky.accent' } }}>{site.cooperation.items.map((t) => <li key={t}>{t}</li>)}</Box>
            <LineButton solid external href={site.line}>用 LINE 聊聊</LineButton>
          </Stack>
        </Box>
      )}

      {!!posts.data?.length && (
        <Wrap component="section" sx={secPadding}>
          <SectionHeading index="JOURNAL" title="日誌" more={{ label: '所有文章', href: '/journal' }} />
          <Stack sx={{ mt: 4, borderBottom: 1, borderColor: 'sky.line' }}>{posts.data.map(postView).slice(0, 3).map((post) => <PostRow key={post.slug} post={post} />)}</Stack>
        </Wrap>
      )}
    </>
  );
}
