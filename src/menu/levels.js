// 主菜单上的六关：名字、主题色。只是给菜单看的数据，不 import 关卡配置
// （关卡配置连着开局快照和 three，主菜单要秒开，不能等它们）。
// 用户嫌封面字多，卡片上只留「LEVEL N + 关名」，不要再加英文名、一句话介绍、角标。
// 名字要和 levels/levelN.js 的 name 一致；加新关卡时这里也加一行，再截一张预览图（NOTES 第 23 节）。
//   accent  强调色（选中的卡片描边、背景渐变、标题副字），accent2 是渐变的另一头
export const MENU_LEVELS = [
  {
    id: 1,
    name: '火山',
    accent: '#ff6a2a',
    accent2: '#ffc23a',
  },
  {
    id: 2,
    name: '水上乐园',
    accent: '#2fd8ff',
    accent2: '#5dffae',
  },
  {
    id: 3,
    name: '夜晚游乐园',
    accent: '#ff3fb4',
    accent2: '#8a5bff',
  },
  {
    id: 4,
    name: '藏宝岛',
    accent: '#3fe0a8',
    accent2: '#ffd35a',
  },
  {
    id: 5,
    name: '硬币暴雨机',
    accent: '#8fd6ff',
    accent2: '#d9f2ff',
  },
  {
    id: 6,
    name: '淘金峡谷',
    accent: '#ffad3a',
    accent2: '#ff5a3c',
  },
];
