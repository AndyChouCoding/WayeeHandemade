'use client';

import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Link from '@mui/material/Link';
import { useEffect, useState } from 'react';
import { fonts } from '@/theme/tokens';
import Wrap from '../Wrap';

export type Slide = { image?: string; tab: string; title: string; subtitle: string; cta: string; link: string };
const INTERVAL = 6000;

/** Home page slides. They advance slowly, stop while read (hover, focus), can be paused, and never move on their own with reduced motion. */
export default function HeroCarousel({ slides, festive }: { slides: Slide[]; festive: boolean }) {
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [held, setHeld] = useState(false);
  const many = slides.length > 1;

  useEffect(() => {
    if (!many || !playing || held || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => { if (!document.hidden) setCurrent((n) => (n + 1) % slides.length); }, INTERVAL);
    return () => clearInterval(timer);
  }, [many, playing, held, slides.length, current]);

  return (
    <Box
      component="section" aria-roledescription="carousel" aria-label="最新活動"
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
      onFocus={(e) => setHeld(e.target.matches(':focus-visible'))} onBlur={() => setHeld(false)}
      sx={{ position: 'relative', height: { xs: 'min(72svh, 560px)', md: 'min(74svh, 680px)' }, minHeight: 440, overflow: 'hidden', bgcolor: '#3a302c', color: '#fff' }}
    >
      {slides.map((s, i) => (
        <Box
          key={i} role="group" aria-roledescription="slide" aria-label={`第 ${i + 1} 張，共 ${slides.length} 張`} aria-hidden={i !== current} inert={i !== current}
          sx={{ position: 'absolute', inset: 0, opacity: i === current ? 1 : 0, transition: 'opacity .8s', '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }}
        >
          {s.image && <Box component="img" src={s.image} alt="" fetchPriority={i === 0 ? 'high' : 'low'} loading={i === 0 ? 'eager' : 'lazy'} sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
          <Box sx={{ position: 'absolute', inset: 0, background: { xs: 'linear-gradient(transparent 20%, rgba(38,28,24,.82) 78%)', md: 'linear-gradient(90deg, rgba(38,28,24,.74), rgba(38,28,24,.4) 50%, rgba(38,28,24,.08) 80%)' } }} />
          <Wrap sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', justifyContent: { xs: 'flex-end', md: 'center' }, alignItems: 'flex-start', gap: '14px', pb: { xs: '84px', md: 0 } }}>
            <Box component={i === 0 ? 'h1' : 'h2'} sx={{ m: 0, fontFamily: fonts.serif, fontWeight: 600, fontSize: 'clamp(1.9rem, 4.6vw, 3.5rem)', letterSpacing: '.05em', lineHeight: 1.35, whiteSpace: 'pre-line', maxWidth: '14em', textShadow: '0 2px 14px rgba(0,0,0,.35)' }}>{s.title}</Box>
            {s.subtitle && <Box component="p" sx={{ m: 0, fontSize: { xs: 15, md: 17 }, lineHeight: 1.8, maxWidth: '30em', textShadow: '0 1px 8px rgba(0,0,0,.4)' }}>{s.subtitle}</Box>}
            {s.cta && s.link && (
              <Link href={s.link} sx={{ mt: 1, minHeight: 48, px: '26px', display: 'inline-flex', alignItems: 'center', gap: '10px', borderRadius: '99px', bgcolor: '#fff', color: 'sky.ink', fontSize: 15, fontWeight: 500, letterSpacing: '.06em', '&:hover': { bgcolor: 'sky.blush', color: 'sky.ink' } }}>
                {s.cta}<span aria-hidden="true">→</span>
              </Link>
            )}
          </Wrap>
        </Box>
      ))}

      {festive && <Box aria-hidden="true" sx={{ position: 'absolute', inset: 0, pointerEvents: 'none', '&::before': { content: '""', position: 'absolute', inset: '0 0 auto', height: 46, background: 'url(/images/decor/lights.svg) repeat-x 0 0 / 240px 46px' }, '&::after': { content: '""', position: 'absolute', inset: 0, opacity: 0.55, background: 'url(/images/decor/snow.svg) 0 0 / 320px', animation: 'snowfall 30s linear infinite', '@keyframes snowfall': { to: { backgroundPosition: '-80px 320px' } }, '@media (prefers-reduced-motion: reduce)': { animation: 'none' } } }} />}

      {many && (
        <Wrap sx={{ position: 'absolute', left: 0, right: 0, bottom: { xs: 16, md: 24 }, display: 'flex', alignItems: 'center', gap: { xs: '2px', md: '8px' } }}>
          <ButtonBase onClick={() => setPlaying((p) => !p)} aria-label={playing ? '暫停輪播' : '播放輪播'} sx={{ width: 44, height: 44, borderRadius: '50%', border: '1px solid rgba(255,255,255,.7)', mr: 1, flexShrink: 0, bgcolor: 'rgba(38,28,24,.45)' }}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">{playing ? <path d="M2 1h3.5v12H2zM8.5 1H12v12H8.500z" /> : <path d="M3 1l9 6-9 6z" />}</svg>
          </ButtonBase>
          {slides.map((s, i) => (
            <ButtonBase key={i} onClick={() => setCurrent(i)} aria-label={`第 ${i + 1} 張：${s.tab || s.title}`} aria-current={i === current} sx={{ minHeight: 44, minWidth: { xs: 32, md: 44 }, px: { md: '12px' }, fontSize: 14, letterSpacing: '.04em', borderRadius: '99px', bgcolor: { md: i === current ? 'rgba(255,255,255,.95)' : 'rgba(38,28,24,.5)' }, color: { md: i === current ? 'sky.ink' : '#fff' } }}>
              <Box component="span" sx={{ display: { xs: 'none', md: 'inline' } }}>{s.tab || i + 1}</Box>
              <Box component="span" sx={{ display: { md: 'none' }, width: i === current ? 22 : 9, height: 9, borderRadius: 9, bgcolor: '#fff', opacity: i === current ? 1 : 0.6, transition: 'width .2s' }} />
            </ButtonBase>
          ))}
        </Wrap>
      )}
    </Box>
  );
}
