export const LETTER_CONTENT = {
  year: '2027',
  heroQuote: '人慢半拍，好多细微的好光景才会亮给你看。',
  openPrompt: '轻触展信',
  openingHint: '按住或轻触水面，启程赴 2027',
  openingHintDesktop: '按住或轻点水面，启程赴 2027',
  paragraphs: [
    '说起来真快，2026 就这样走完了。',
    '这一年，好像到处都在催着人往前赶，总怕慢半拍就会落下些什么。可真停下来回头看，留在心里的，反而是些没在赶路的小瞬间：冬日午后斜斜落在桌角的一片暖阳，傍晚走过天桥时撞见的半边晚霞，或者雨停后湿漉漉的街面映着的一排路灯。',
    '新的一年，想先把这片安静的蓝夜和落满水面的星光留给你一会儿。',
    '哪怕外面的潮声再急，也祝你不必被推着往前走。碰上好看的天色就停下来看两眼，听见喜欢的歌就安安静静听完。寻常烟火里藏着的好光景大多很轻、很细微，人慢半拍，它们才会亮给你看。',
    '敬这一年走过的每一程微光。',
    '愿 2027 的你，眼睛依然清亮，脚步还像少年时那样轻快，心里始终留着一片随时能纵身跃入的星海。往后想去的地方，推开门，头顶有暖阳，迎面刚好撞见一阵顺路的风。',
    '元旦快乐，2027 见。',
  ],
  signature: 'HBY',
  wallpaperQuote: '人慢半拍，好多细微的好光景才会亮给你看。',
  wallpaperCaption: '2027 · HBY',
};

export const MICRO_GLOW_NOTES: readonly string[] = [
  '傍晚走过天桥时的橘色云',
  '冬日午后斜落在桌角的暖阳',
  '雨刚停后干净的夜风',
  '刚好转绿的那一盏路口',
  '一首听完才下车的歌',
  '湿漉漉街面映着的一排路灯',
  '冬夜手里温热的一杯豆浆',
  '推开窗时撞见的一颗亮星',
  '晒过太阳后软软的被角',
  '刚好顺路、不急不缓的风',
  '热汤刚端上来飘起的白雾',
  '地铁站口夕阳拉长的影子',
  '周末没定闹钟的自然醒',
  '书页间突然翻到的一句旧话',
  '远山尽头褪不去的靛蓝暮色',
  '这一刻，刚好为你停下来的星海',
];

export function formatTimestamp(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}.${m}.${d} · ${hh}:${mm}`;
}
