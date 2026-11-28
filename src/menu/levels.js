// 主菜单上的六关：名字、一句话特色、主题色。只是给菜单看的数据，不 import 关卡配置
// （关卡配置连着开局快照和 three，主菜单要秒开，不能等它们）。
// 名字和英文名要和 levels/levelN.js 的 name / subtitle 一致；加新关卡时这里也加一行，再截一张预览图（NOTES 第 23 节）。
//   accent  强调色（选中的卡片描边、背景渐变、标题副字），accent2 是渐变的另一头
//   theme   一个词的主题（卡片角上的小标签）
export const MENU_LEVELS = [
  {
    id: 1,
    name: '火山',
    en: 'VOLCANO',
    theme: '熔岩',
    tagline: '熔岩泉喷出硬币，掉进熔岩桶就转山上的转盘',
    accent: '#ff6a2a',
    accent2: '#ffc23a',
  },
  {
    id: 2,
    name: '水上乐园',
    en: 'WATER PARK',
    theme: '水上',
    tagline: '冲下 S 形滑道，滑梯塔的漩涡池里抢大奖',
    accent: '#2fd8ff',
    accent2: '#5dffae',
  },
  {
    id: 3,
    name: '夜晚游乐园',
    en: 'CARNIVAL',
    theme: '夜场',
    tagline: '霓虹夜里坐螺旋滑梯，摩天轮的轿厢开奖',
    accent: '#ff3fb4',
    accent2: '#8a5bff',
  },
  {
    id: 4,
    name: '藏宝岛',
    en: 'TREASURE ISLAND',
    theme: '海岛',
    tagline: '俯瞰海岛，沉船甲板上转一盘罗盘轮盘',
    accent: '#3fe0a8',
    accent2: '#ffd35a',
  },
  {
    id: 5,
    name: '硬币暴雨机',
    en: 'COIN STORM',
    theme: '雪山',
    tagline: '雪炮打出硬币，冰瀑下起一场硬币暴雨',
    accent: '#8fd6ff',
    accent2: '#d9f2ff',
  },
  {
    id: 6,
    name: '淘金峡谷',
    en: 'GOLD RUSH CANYON',
    theme: '西部',
    tagline: '淘金炮打靶，小火车运金，火箭撞气球',
    accent: '#ffad3a',
    accent2: '#ff5a3c',
  },
];
