'use strict';

// 练笔工坊与墨滴权益体系的领域目录：全部为不可变配置与纯函数，
// 供数据库迁移、AI Provider、路由与自动化测试共享，避免各处硬编码口径不一致。

const PRACTICE_GENRES = Object.freeze([
  Object.freeze({ key: 'any', label: '随机题材' }),
  Object.freeze({ key: 'urban', label: '都市现实' }),
  Object.freeze({ key: 'suspense', label: '悬疑推理' }),
  Object.freeze({ key: 'scifi', label: '科幻奇幻' }),
  Object.freeze({ key: 'wuxia', label: '古风武侠' }),
  Object.freeze({ key: 'emotion', label: '情感心理' }),
]);

const PRACTICE_SKILLS = Object.freeze([
  Object.freeze({ key: 'general', label: '综合续写' }),
  Object.freeze({ key: 'sensory', label: '感官细节' }),
  Object.freeze({ key: 'dialogue', label: '对话潜台词' }),
  Object.freeze({ key: 'twist', label: '悬念转折' }),
  Object.freeze({ key: 'emotion', label: '情绪氛围' }),
  Object.freeze({ key: 'pacing', label: '节奏推进' }),
]);

const PRACTICE_DIFFICULTIES = Object.freeze([
  Object.freeze({ key: 'beginner', label: '入门', inkMultiplier: 1.0 }),
  Object.freeze({ key: 'intermediate', label: '进阶', inkMultiplier: 1.2 }),
  Object.freeze({ key: 'challenge', label: '挑战', inkMultiplier: 1.5 }),
]);

const PRACTICE_GENRE_KEYS = new Set(PRACTICE_GENRES.map((item) => item.key));
const PRACTICE_SKILL_KEYS = new Set(PRACTICE_SKILLS.map((item) => item.key));
const PRACTICE_DIFFICULTY_KEYS = new Set(PRACTICE_DIFFICULTIES.map((item) => item.key));
// 每日精选不使用「随机题材」，保证同一天三道题落在三个明确题材上。
const DAILY_GENRE_POOL = Object.freeze(
  PRACTICE_GENRES.filter((item) => item.key !== 'any').map((item) => item.key)
);
const DAILY_SKILL_POOL = Object.freeze(PRACTICE_SKILLS.map((item) => item.key));
const DAILY_DIFFICULTY_POOL = Object.freeze(PRACTICE_DIFFICULTIES.map((item) => item.key));

const PRACTICE_GENRE_LABELS = Object.freeze(
  Object.fromEntries(PRACTICE_GENRES.map((item) => [item.key, item.label]))
);
const PRACTICE_SKILL_LABELS = Object.freeze(
  Object.fromEntries(PRACTICE_SKILLS.map((item) => [item.key, item.label]))
);
const PRACTICE_DIFFICULTY_LABELS = Object.freeze(
  Object.fromEntries(PRACTICE_DIFFICULTIES.map((item) => [item.key, item.label]))
);
const PRACTICE_DIFFICULTY_MULTIPLIERS = Object.freeze(
  Object.fromEntries(PRACTICE_DIFFICULTIES.map((item) => [item.key, item.inkMultiplier]))
);

// ---- 约束常量 ----
const DAILY_PROMPT_SLOTS = 3;
const MAX_PRACTICE_ATTEMPTS_PER_PROMPT = 3; // 初稿 1 次 + 修订再评最多 2 次
const MIN_PRACTICE_EFFECTIVE_CHARS = 100;
const MAX_PRACTICE_EFFECTIVE_CHARS = 1500;
const MAX_PRACTICE_RAW_CHARS = 4000;
const MAX_PRACTICE_INSPIRATION_LENGTH = 120;
const DEFAULT_MAX_DAILY_PRACTICE_GRADES = 30; // 宽松日 AI 评改安全阀
const DEFAULT_MAX_DAILY_CUSTOM_PROMPTS = 15; // 宽松日自选出题安全阀
const PROJECT_BOOST_COOLDOWN_HOURS = 24;
const MAX_DAILY_GIFT_INK_TO_SAME_AUTHOR = 200; // 单日同一赠送者向同一作者赠礼墨滴上限
const MAX_GIFT_MESSAGE_LENGTH = 120;

// ---- 评分等级与墨滴换算 ----
function gradeFromScore(score) {
  const value = Number(score);
  if (!Number.isFinite(value)) return 'D';
  if (value >= 90) return 'S';
  if (value >= 80) return 'A';
  if (value >= 70) return 'B';
  if (value >= 60) return 'C';
  return 'D';
}

// 60→10，70→20，80→30，85→40，92→52，100→60；再乘难度倍率并四舍五入。
function computePracticeInk(score, difficulty) {
  const value = Number(score);
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  if (clamped < 60) return 0; // 防乱写灌水
  const base =
    Math.round(10 + ((clamped - 60) / 40) * 40) +
    (clamped >= 85 ? 5 : 0) +
    (clamped >= 92 ? 5 : 0);
  const multiplier = PRACTICE_DIFFICULTY_MULTIPLIERS[difficulty] ?? 1;
  return Math.round(base * multiplier);
}

// ---- 四大站内权益目录 ----
const BUILTIN_THEMES = Object.freeze(['night', 'paper']);

const THEME_PERKS = Object.freeze([
  Object.freeze({
    key: 'celadon',
    perkType: 'theme',
    title: '青玉宣纸',
    costInk: 120,
    mode: 'light',
    description: '天青釉色与暖宣纸底，日间长读清朗护眼',
  }),
  Object.freeze({
    key: 'parchment',
    perkType: 'theme',
    title: '古籍羊皮',
    costInk: 120,
    mode: 'light',
    description: '温润古籍羊皮卷色，适合沉浸读长篇',
  }),
  Object.freeze({
    key: 'pine',
    perkType: 'theme',
    title: '松烟墨绿',
    costInk: 150,
    mode: 'dark',
    description: '深林松烟配暗墨绿，夜读柔和低眩光',
  }),
  Object.freeze({
    key: 'indigo',
    perkType: 'theme',
    title: '靛蓝夜航',
    costInk: 150,
    mode: 'dark',
    description: '深夜靛蓝书房色调，静谧专注写长文',
  }),
]);

const TITLE_PERKS = Object.freeze([
  Object.freeze({ key: 'title_ink_apprentice', perkType: 'title', title: '砚边行者', costInk: 80, tier: 'bronze' }),
  Object.freeze({ key: 'title_twist_weaver', perkType: 'title', title: '悬念织手', costInk: 160, tier: 'silver' }),
  Object.freeze({ key: 'title_detail_sculptor', perkType: 'title', title: '微光捕手', costInk: 240, tier: 'gold' }),
  Object.freeze({ key: 'title_rhythm_master', perkType: 'title', title: '行云执笔', costInk: 360, tier: 'vermilion' }),
  Object.freeze({ key: 'title_ink_sovereign', perkType: 'title', title: '青灯文宗', costInk: 600, tier: 'obsidian' }),
]);

const NAMECARD_PERKS = Object.freeze([
  Object.freeze({ key: 'card_vermilion_seal', perkType: 'namecard', title: '朱砂闲章', costInk: 120, style: 'vermilion' }),
  Object.freeze({ key: 'card_gilded_folio', perkType: 'namecard', title: '鎏金书签', costInk: 220, style: 'gilded' }),
  Object.freeze({ key: 'card_jade_scroll', perkType: 'namecard', title: '青玉卷轴', costInk: 320, style: 'jade' }),
]);

const BOOST_TIERS = Object.freeze([
  Object.freeze({ key: 'boost_24h', title: '限时置顶 · 24 小时', costInk: 80, hours: 24 }),
  Object.freeze({ key: 'boost_72h', title: '限时置顶 · 72 小时', costInk: 200, hours: 72 }),
]);

const GIFT_CATALOG = Object.freeze([
  Object.freeze({ key: 'gift_ink_drop', title: '一滴墨', costInk: 10, returnInk: 5, badge: '墨' }),
  Object.freeze({ key: 'gift_green_lamp', title: '青灯伴读', costInk: 30, returnInk: 15, badge: '灯' }),
  Object.freeze({ key: 'gift_vermilion_seal', title: '朱砂嘉印', costInk: 60, returnInk: 30, badge: '印' }),
  Object.freeze({ key: 'gift_pine_inkstone', title: '松烟古砚', costInk: 120, returnInk: 60, badge: '砚' }),
]);

const PERK_LISTS = Object.freeze({
  theme: THEME_PERKS,
  title: TITLE_PERKS,
  namecard: NAMECARD_PERKS,
});
const PERK_MAP = new Map(
  [...THEME_PERKS, ...TITLE_PERKS, ...NAMECARD_PERKS].map((item) => [item.key, item])
);
const BOOST_TIER_MAP = new Map(BOOST_TIERS.map((item) => [item.key, item]));
const GIFT_MAP = new Map(GIFT_CATALOG.map((item) => [item.key, item]));

function findPerk(perkKey) {
  return PERK_MAP.get(String(perkKey || '').trim()) || null;
}

function findBoostTier(tierKey) {
  return BOOST_TIER_MAP.get(String(tierKey || '').trim()) || null;
}

function findGift(giftKey) {
  return GIFT_MAP.get(String(giftKey || '').trim()) || null;
}

// 作者佩戴的限定称号：对外只暴露展示所需字段。
function describeTitlePerk(perkKey) {
  const perk = findPerk(perkKey);
  if (!perk || perk.perkType !== 'title') return null;
  return { key: perk.key, title: perk.title, tier: perk.tier };
}

function describeNamecardPerk(perkKey) {
  const perk = findPerk(perkKey);
  if (!perk || perk.perkType !== 'namecard') return null;
  return { key: perk.key, title: perk.title, style: perk.style };
}

function giftReturnInk(gift) {
  if (!gift) return 0;
  return Number.isFinite(Number(gift.returnInk))
    ? Number(gift.returnInk)
    : Math.floor(Number(gift.costInk || 0) / 2);
}

function isValidPracticeGenre(value) {
  return PRACTICE_GENRE_KEYS.has(String(value || '').trim());
}

function isValidPracticeSkill(value) {
  return PRACTICE_SKILL_KEYS.has(String(value || '').trim());
}

function isValidPracticeDifficulty(value) {
  return PRACTICE_DIFFICULTY_KEYS.has(String(value || '').trim());
}

// ---- 每日精选三题轮换（按 dateKey 确定性分配，保证同一天三题各有侧重）----
function hashString(text) {
  let hash = 2166136261;
  const source = String(text || '');
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createSeededRandom(seed) {
  let state = (Number(seed) >>> 0) || 1;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle(items, random) {
  const list = items.slice();
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

function resolveDailyPromptPlan(dateKey) {
  const seed = hashString(`wf-practice-daily:${String(dateKey || '')}`);
  const random = createSeededRandom(seed);
  const genres = seededShuffle(DAILY_GENRE_POOL, random).slice(0, DAILY_PROMPT_SLOTS);
  const skills = seededShuffle(DAILY_SKILL_POOL, random).slice(0, DAILY_PROMPT_SLOTS);
  const difficulties = seededShuffle(DAILY_DIFFICULTY_POOL, random).slice(0, DAILY_PROMPT_SLOTS);
  return Object.freeze(
    Array.from({ length: DAILY_PROMPT_SLOTS }, (_, index) => Object.freeze({
      slot: index + 1,
      genre: genres[index % genres.length],
      skill: skills[index % skills.length],
      difficulty: difficulties[index % difficulties.length],
    }))
  );
}

function practiceCatalogPayload() {
  return {
    genres: PRACTICE_GENRES.map((item) => ({ key: item.key, label: item.label })),
    skills: PRACTICE_SKILLS.map((item) => ({ key: item.key, label: item.label })),
    difficulties: PRACTICE_DIFFICULTIES.map((item) => ({
      key: item.key,
      label: item.label,
      inkMultiplier: item.inkMultiplier,
    })),
  };
}

module.exports = {
  PRACTICE_GENRES,
  PRACTICE_SKILLS,
  PRACTICE_DIFFICULTIES,
  PRACTICE_GENRE_KEYS,
  PRACTICE_SKILL_KEYS,
  PRACTICE_DIFFICULTY_KEYS,
  PRACTICE_GENRE_LABELS,
  PRACTICE_SKILL_LABELS,
  PRACTICE_DIFFICULTY_LABELS,
  PRACTICE_DIFFICULTY_MULTIPLIERS,
  DAILY_GENRE_POOL,
  DAILY_SKILL_POOL,
  DAILY_DIFFICULTY_POOL,
  DAILY_PROMPT_SLOTS,
  MAX_PRACTICE_ATTEMPTS_PER_PROMPT,
  MIN_PRACTICE_EFFECTIVE_CHARS,
  MAX_PRACTICE_EFFECTIVE_CHARS,
  MAX_PRACTICE_RAW_CHARS,
  MAX_PRACTICE_INSPIRATION_LENGTH,
  DEFAULT_MAX_DAILY_PRACTICE_GRADES,
  DEFAULT_MAX_DAILY_CUSTOM_PROMPTS,
  PROJECT_BOOST_COOLDOWN_HOURS,
  MAX_DAILY_GIFT_INK_TO_SAME_AUTHOR,
  MAX_GIFT_MESSAGE_LENGTH,
  BUILTIN_THEMES,
  THEME_PERKS,
  TITLE_PERKS,
  NAMECARD_PERKS,
  BOOST_TIERS,
  GIFT_CATALOG,
  PERK_LISTS,
  PERK_MAP,
  BOOST_TIER_MAP,
  GIFT_MAP,
  gradeFromScore,
  computePracticeInk,
  findPerk,
  findBoostTier,
  findGift,
  describeTitlePerk,
  describeNamecardPerk,
  giftReturnInk,
  isValidPracticeGenre,
  isValidPracticeSkill,
  isValidPracticeDifficulty,
  hashString,
  resolveDailyPromptPlan,
  practiceCatalogPayload,
};
