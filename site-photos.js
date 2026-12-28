// Only these six local, web-ready prints are eligible for the editorial page.
// An editor can select a print by key, never supply a URL or arbitrary file path.
window.WF_PHOTOS = new Map([
  ['angler', '独钓', '礁石上，一个人把钓竿伸向海面。', '24% 71%'],
  ['bench', '长椅', '两个人坐在海边长椅上，远处有船。', '59% 98%'],
  ['cape', '海岬', '小路弯向海岬，一只鸟飞过云下。', '49% 50%'],
  ['gate', '门前', '一个人的背影朝着夜巷尽头的两扇门。', '51% 50%'],
  ['window', '窗前', '两道模糊的人影从花窗前经过。', '65% 100%'],
  ['cat', '回头', '石板上的猫转头看向左边。', '45% 66%'],
].map(([key, title, alt, position]) => [key, {
  title, alt, position, src: './photos/' + key + '.webp?v=1',
}]));
