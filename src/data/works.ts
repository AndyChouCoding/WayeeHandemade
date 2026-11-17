export type Work = { id: string; title: string; category: string; year: string; deep?: boolean };

export const workCategories = ['全部', '羊毛氈', '點點畫', '共同創作'] as const;

const titles = ['羊毛氈小動物', '曼陀羅點點杯墊', '親子共同創作', '季節羊毛氈掛飾', '石膏彩繪小物', '孩子們的夏日畫布', '羊毛氈花束', '點點畫收納盤', '家庭共同畫作', '節日羊毛氈擺飾'];

export const works: Work[] = titles.map((title, i) => ({
  id: `work-${i + 1}`,
  title,
  category: workCategories[(i % 3) + 1],
  year: '2026',
  deep: i % 3 === 1,
}));
