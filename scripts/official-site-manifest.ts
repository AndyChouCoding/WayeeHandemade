/*
 * The parts of the studio's previous website (https://wayeestudio.vercel.app) that are written in its
 * data/content.js rather than served by its content API, as of 2026-12-16, plus readable addresses for
 * the courses, whose ids there are random.
 */

const folder = (name: string, file: string) => `public/images/${name}/${file}`;

export const courseSlugs: Record<string, string> = {
  texture: 'one-on-one-crochet', ckm0fo: 'animal-tangyuan', cxzdfw: 'snowy-santa-lamp', cssdo7: 'crochet-workshop', cd64mj: 'christmas-tree-wreath',
  c574xm: 'winter-texture-painting', c4iiig: 'christmas-gloves', cqqq71: 'christmas-tree-keyring', c80b2e: 'christmas-tree-tray',
  c2a506: 'mandala-night-light', 'xmas-night-light': 'pet-scarf', 'xmas-stocking': 'fruit-animal-keyring', 'crochet-bag': 'fortune-bag-2027',
  'plaster-plate': 'plaster-plate', cc9n5e: 'mandala-coaster', cjn6lc: 'santa-stocking', cewfka: 'mermaid-tail-blanket',
};

/** Tags that name the same craft in different characters, so filters and open sessions agree. */
export const tagNames: Record<string, string> = { 勾針編織: '鉤針編織', 鈎針編織: '鉤針編織', 黏土: '黏土手作', 兒童黏土: '黏土手作' };

export const crafts = ['鉤針編織', '肌理畫', '黏土手作', '羊毛氈', '曼陀羅點點畫', '石膏彩繪', '扭扭棒']
  .map((name) => ({ name, image: folder('首頁_核心手作課程', `${name}.webp`) }));

export const links = {
  shop: 'https://myship.7-11.com.tw/general/detail/GM2409183546594',
  map: 'https://maps.app.goo.gl/aTvH35vUoVoJKRgVA',
  line: 'https://lin.ee/WptMq2aS',
  facebook: 'https://www.facebook.com/p/%E5%BE%AE%E9%9B%A8%E6%BC%AB%E4%BD%9C-Wayee-Studio%E4%B8%89%E5%B3%BD%E5%8C%97%E5%A4%A7-61594167911598/',
  instagram: 'https://www.instagram.com/wayee.studio/',
};

export const about = {
  title: '微雨漫作 Wayee Studio',
  image: folder('首頁_關於微雨', 'about.webp'),
  text: `讓手作成為生活裡的白噪音。

**「微雨」** 如同大自然的白噪音，細細的雨聲，讓日常的喧囂漸漸沉靜。

**「漫作」** 代表自在而緩慢的創作，不急著完成，也不必追求完美，享受每一個創作的當下。

微雨漫作是一個結合多元手作與自我藝術探索的空間，透過黏土、石膏、編織、羊毛氈、奶油肌理畫、曼陀羅點點畫等不同的創作媒材，感受指尖的溫度與藝術帶來的美好。

我們相信，手作不只是完成一件作品，更是一種與自己相處的方式。在創作的過程中放慢腳步、感受內在情緒，也慢慢探索與認識自己。

希望微雨漫作能成為生活中的一處小小角落，讓每個來到這裡的人，都能暫時放下忙碌，自在創作，找回屬於自己的生活節奏。

讓創作安放日常，讓心情自在呼吸。`,
};

export const cooperation = {
  image: folder('首頁_聊聊合作', 'co-up.webp'),
  items: ['員工療育手作課程', '派對手作活動', '樂齡手作活動', '節慶主題工作坊', '小班課程規劃', '一對一私教', '場地租用'],
};

export const team = [
  {
    name: 'Weina', skill: '編織．羊毛氈手作', image: folder('認識我們', 'Weina.jpg'), instagram: 'https://www.instagram.com/w2.crochet/', instagramName: 'w2.crochet',
    bio: `平常很喜歡 **編織** 和 **羊毛氈**，也愛研究各種不同的手作。每次做起來就容易忘記時間，總想著再做一點，因為真的很期待作品完成的樣子！

腦袋總是不停地運轉，想著還有哪些有趣的手作可以嘗試。

成立手作工作室後，更期待把自己喜歡的事分享給大家，一起動手做，**享受作品從無到有的驚喜與成就感**。

不會手作也沒關係，我們一起慢慢來，享受過程、做得開心就好！`,
  },
  {
    name: 'Amy', skill: '繪畫．曼陀羅．肌理畫', image: folder('認識我們', 'Amy.jpg'), instagram: 'https://www.instagram.com/meeholdspace/', instagramName: 'meeholdspace',
    bio: `本業是 **麻醉專科護理師**，因為喜歡畫畫，發現自己能在創作的過程中獲得放鬆與療癒，因此開始投入藝術創作與藝術自我探索。

希望透過不同的媒材與創作方式，讓更多人感受到藝術的美好。

**覺得自己不會畫畫也沒關係！** 在這裡沒有標準答案，會幫助你慢慢尋找屬於自己的快樂與自在`,
  },
  {
    name: 'Sophia', skill: '跨領域黏土手作', image: folder('認識我們', 'Sophia.webp'), instagram: 'https://www.instagram.com/Yola_Clay/', instagramName: 'Yola_Clay',
    bio: `一位陪女兒練習黏土太入戲，也走火入魔到自己當老師的媽媽。

在金融業工作14年，所以喜歡**把AI、科學、財商和商業捏進課堂**，跳脫傳統的單純捏塑。更擅長將各種包裝耗材，透過黏土與創意**賦予新生命**，像是藥罐變聖誕襪，紅包袋做擺飾...

現在，就來跟我和女兒 Yola 小小老師玩黏土吧！`,
  },
];
