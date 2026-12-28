'use strict';

const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { beijingDateKey, countEffectiveChars, formatBeijingTime } = require('../../aliyun-backend/wf-shared');
const { gradeFromScore, computePracticeInk } = require('../../aliyun-backend/practice-catalog');

const roles = {
  writer: { id: 'preview-writer', name: '白榆', label: '作者', bio: '偏爱写火车，还有赶不上火车的人。' },
  partner: { id: 'preview-partner', name: '远站台', label: '合作者', bio: '习惯把结尾写在车票背面。' },
  admin: { id: 'preview-admin', name: '编辑室', label: '管理员', bio: '收集故事，也替它们找下一位作者。' },
};
const writer = roles.writer.id;
const partner = roles.partner.id;
const editor = roles.admin.id;
const doorTitle = '门背后';
const doorMessage = title => '远站台 续写了你关注的《' + title + '》。';

const stories = [
  {
    id: 'preview-train', title: '沿线停靠', authors: [writer, editor, partner],
    lines: [
      '这趟车的终点站已经拆了。可每到星期五，售票员还是会在最后一排留一个位置。',
      '我坐了上去。车开了很久，售票员走过来，递给我一张站台票。',
      '票背面是我爸的字。“接到人就回来，别在外头吃。”',
    ],
    comment: '为什么偏偏是星期五？我想让乘客在这一站多等一会儿。',
  },
  {
    id: 'preview-key', title: doorTitle, authors: [partner, writer, partner],
    lines: [
      '我往「无用之物」征集箱里投了一把钥匙。它原来开的那扇门，去年连同整栋楼一起拆了。',
      '第二天，箱子旁边多了一扇门，靠两个啤酒箱撑着。',
      '我绕到门背后，拔掉了插销。里面的人不耐烦地又给插上了。',
    ],
    comment: '那两个啤酒箱让我信了这扇门。',
  },
  {
    id: 'preview-music', title: '第五小节', authors: [partner, writer, editor],
    lines: [
      '隔壁空了三个月，昨晚起，墙那头又有人练琴。每次弹到第五小节就弹错。',
      '我贴着墙，试着哼了一遍对的。',
      '琴声停了。过了一会儿，一张五线谱从我家门缝底下塞了进来，第五小节被橡皮擦得起了毛。',
    ],
    comment: '想听听下一次练习。还是同一个人吗？',
  },
  {
    id: 'preview-bowls', title: '两碗饭', authors: [writer, partner, writer], ended: true,
    lines: [
      '他们站在门口，郑重地拥抱了对方。他们约定，这辈子就见到这里了。',
      '十分钟后，他又敲响了房门。他忘记拿电饭锅了。',
      '她打开锅盖，里面还剩下两碗饭。于是他们又坐下来，一起吃了最后一顿晚饭。吃完，他把锅带走了。',
    ],
    comment: '才发现，他们还得坐下来分一次碗筷。',
  },
  {
    id: 'preview-flat', title: '验房', authors: [editor, partner, editor],
    lines: [
      '房东来验房，指着厨房地砖上的一道裂缝，要扣我两百块钱。',
      '我翻出六年前看房的视频。他蹲在地上看了三遍，承认那时候就有这道缝了。',
      '临走，他把视频往回拖了两秒。“等一下，我这把电钻后来放哪儿了？”',
    ],
    comment: '我租过同一间屋子，电钻恐怕还在吊柜顶上。',
  },
  {
    id: 'preview-comb', title: '理发', authors: [partner, writer, partner], ended: true,
    lines: [
      '自从外公的手抖得握不住推子，巷口的理发店就关了。现在每个月第一个礼拜天，我去给他理发。',
      '今天剪完，他拍拍椅子，叫我坐下。',
      '他给我系好围布，从抽屉里取出一把小梳子。“你小时候那个旋儿，还在左边吧？”',
    ],
    comment: '读到最后一句，我也摸了一下自己的脑袋。',
  },
];

function ago(minutes) {
  return formatBeijingTime(new Date(Date.now() - minutes * 60000));
}

const sampleStoryIds = new Set(stories.map(story => story.id));

// Only the six unmodified fictional works qualify, in this initial editorial order.
// After initialization, author consent and editorial choices always take priority.
const samplePhotos = new Map([
  ['preview-train', 'cape'], ['preview-key', 'gate'], ['preview-bowls', 'bench'],
  ['preview-comb', 'angler'], ['preview-music', 'window'], ['preview-flat', 'cat'],
]);

const bylines = new Map(Object.values(roles).map(role => [role.id, role.name]));

function originalSample(db, { id, authors, lines, ended, title }, expectedTitle = title) {
  const project = db.prepare(`SELECT p.updated_at FROM projects p
    WHERE id = ? AND name = ? AND creator_id = ? AND status = ?
      AND NOT EXISTS (SELECT 1 FROM continuation_revisions WHERE project_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM audit_logs WHERE target_type = 'project' AND target_id = p.id
        AND action IN ('feature_story', 'unfeature_story', 'feature_story_photo'))`)
    .get(id, expectedTitle, authors[0], ended ? 'completed' : 'in_progress');
  if (!project) return null;
  const saved = db.prepare(`SELECT c.id, c.seq, c.content, c.author_id, c.ai_assisted, u.username
    FROM continuations c LEFT JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
    WHERE c.project_id = ? ORDER BY c.seq`).all(id);
  if (saved.length !== lines.length || !saved.every((line, i) =>
    line.id === id + '-' + (i + 1) && line.seq === i + 1 && line.author_id === authors[i] &&
    line.username === bylines.get(authors[i]) && line.content === lines[i] && line.ai_assisted == null)) return null;
  return project;
}

// Only the original, still-published demo qualifies. Ordinary renames always
// invalidate grants. This isolated upgrade preserves the original rows verbatim
// within the preview seed transaction, never synthesizing a missing decision.
function renameDoorSample(db) {
  const oldTitle = '无用之物';
  const story = stories.find(item => item.id === 'preview-key');
  const project = originalSample(db, story, oldTitle);
  if (!project) return;
  const id = story.id;
  const role = db.prepare(`SELECT 1 FROM users WHERE id = ? AND username = ? AND role = ?
    AND email_normalized = ? AND email = email_normalized AND deleted_at IS NULL`);
  if (!Object.entries(roles).every(([key, user]) =>
    role.get(user.id, user.name, key === 'admin' ? 'admin' : 'user', key + '@example.invalid'))) return;
  // In the six-photo fixture this was the second pick, dated one minute
  // before initialization. Allow the original seed to cross a second boundary.
  const pick = db.prepare(`SELECT f.selected_by, f.selected_at, f.photo
    FROM public_reading_features f JOIN projects p ON p.id = f.project_id
    JOIN schema_migrations m ON m.key = 'demo-featured-photos-v1'
    WHERE p.id = ? AND f.photo = 'gate' AND f.selected_by = ?
      AND unixepoch(m.applied_at) - unixepoch(f.selected_at) BETWEEN 60 AND 62
      AND p.lock_version = 0 AND p.current_writer_id IS NULL AND p.is_pinned = 0
      AND p.collaboration_brief = '' AND p.pinned_at IS NULL
      AND unixepoch(p.updated_at) - unixepoch(p.created_at) BETWEEN 86400 AND 86402
      AND NOT EXISTS (SELECT 1 FROM continuations c WHERE c.project_id = p.id AND (
        c.handoff_progress <> '' OR c.handoff_threads <> '' OR c.handoff_suggestion <> ''
        OR c.outline_node_id IS NOT NULL))
      AND NOT EXISTS (SELECT 1 FROM audit_logs WHERE target_type = 'project' AND target_id = p.id)`).get(id, editor);
  if (!pick) return;
  const grants = db.prepare(`SELECT author_id, byline, agreed_at FROM public_reading_consents
    WHERE project_id = ?`).all(id);
  const authors = new Set(story.authors);
  if (grants.length !== authors.size || !grants.every(row => authors.has(row.author_id) &&
      row.byline === bylines.get(row.author_id) && row.agreed_at === project.updated_at)) return;

  db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(doorTitle, id);
  const restore = db.prepare(`INSERT INTO public_reading_consents (project_id, author_id, byline, agreed_at)
    VALUES (?, ?, ?, ?)`);
  for (const row of grants) restore.run(id, row.author_id, row.byline, row.agreed_at);
  db.prepare(`INSERT INTO public_reading_features (project_id, selected_by, selected_at, photo)
    VALUES (?, ?, ?, ?)`).run(id, pick.selected_by, pick.selected_at, pick.photo);
  db.prepare(`UPDATE messages SET content = ? WHERE id = 'preview-message-2' AND project_id = ?
    AND user_id = ? AND kind = 'continuation' AND action = 'project' AND content = ?`)
    .run(doorMessage(doorTitle), id, writer, doorMessage(oldTitle));
}

function seedPublicShelf(db) {
  const shelfKey = 'demo-public-shelf-v1';
  const photoKey = 'demo-featured-photos-v1';
  const doorKey = 'demo-door-title-v1';
  const applied = db.prepare('SELECT 1 FROM schema_migrations WHERE key = ?');
  const mark = db.prepare('INSERT INTO schema_migrations (key, applied_at) VALUES (?, ?)');
  const legacy = Boolean(applied.get(shelfKey));
  const hasPhotos = Boolean(applied.get(photoKey));
  if (!applied.get(doorKey)) {
    if (legacy && hasPhotos) renameDoorSample(db);
    mark.run(doorKey, ago(0));
  }
  if (hasPhotos) return;
  const add = db.prepare(`INSERT INTO public_reading_consents (project_id, author_id, byline, agreed_at)
    VALUES (?, ?, ?, ?)`);
  const consent = db.prepare('SELECT 1 FROM public_reading_consents WHERE project_id = ? LIMIT 1');
  const addPhoto = db.prepare(`UPDATE public_reading_features SET photo = ?
    WHERE project_id = ? AND photo IS NULL AND selected_by = ?
      AND EXISTS (SELECT 1 FROM public_reading_stories WHERE id = public_reading_features.project_id)`);
  const feature = db.prepare(`INSERT INTO public_reading_features (project_id, selected_by, selected_at, photo)
    SELECT id, ?, ?, ? FROM public_reading_stories WHERE id = ?`);
  let index = 0;
  for (const [id, photo] of samplePhotos) {
    const story = stories.find(item => item.id === id);
    const project = originalSample(db, story);
    if (!project) continue;
    if (legacy) {
      // A previous installation may have had a grant withdrawn or a story removed.
      // Fill only missing photos on still-featured samples, preserving their order.
      addPhoto.run(photo, id, editor);
    } else if (!consent.get(id)) {
      for (const author of new Set(story.authors)) add.run(id, author, bylines.get(author), project.updated_at);
      feature.run(editor, ago(index++), photo, id);
    }
  }
  if (!legacy) mark.run(shelfKey, ago(0));
  mark.run(photoKey, ago(0));
}

function seed(db) {
  // Only bootstrap a brand new preview database. Never overwrite work on restart.
  if (db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
    db.transaction(seedPublicShelf).immediate(db);
    return;
  }
  function add(table, row) {
    const columns = Object.keys(row);
    const params = columns.map(() => '?');
    db.prepare('INSERT INTO ' + table + ' (' + columns.join(',') + ') VALUES (' + params.join(',') + ')')
      .run(...Object.values(row));
  }
  db.transaction(() => {
    const start = ago(7 * 1440);
    for (const [key, { id, name, bio }] of Object.entries(roles)) {
      const email = key + '@example.invalid';
      add('users', {
        id, username: name, password_hash: bcrypt.hashSync(randomUUID(), 10),
        role: key === 'admin' ? 'admin' : 'user', created_at: start,
        email, email_normalized: email, email_verified_at: start,
      });
      add('creator_profiles', {
        user_id: id, display_name: name, bio, active_theme_key: 'paper',
        specialties: JSON.stringify(['短篇', '生活']), updated_at: start,
      });
      add('ink_accounts', { user_id: id, balance: 2400, total_earned: 2400, updated_at: start });
      add('ink_ledger', {
        id: id + '-starter', user_id: id, delta: 2400, balance_after: 2400,
        kind: 'admin_adjust', note: '本机体验墨滴', created_at: start,
      });
    }
    add('creator_follows', { follower_id: writer, followed_id: partner, created_at: start });
    add('creator_follows', { follower_id: partner, followed_id: writer, created_at: start });
    seedStories(add);
    seedPractice(add, db);
    seedLife(add);
    seedPublicShelf(db);
  })();
}

function seedStories(add) {
  stories.forEach(({ id, title, authors, lines, ended, comment }, index) => {
    const age = 30 + index * 730;
    const project = {
      id, name: title, status: ended ? 'completed' : 'in_progress', creator_id: authors[0],
      created_at: ago(age + 1440), updated_at: ago(age),
    };
    if (id === 'preview-train') project.collaboration_brief = '先写车厢里发生的事。是谁在等车，留到进站时再揭开。';
    add('projects', project);
    lines.forEach((content, line) => {
      const seq = line + 1;
      add('continuations', {
        id: id + '-' + seq, project_id: id, author_id: authors[line],
        content, effective_chars: countEffectiveChars(content), seq, created_at: ago(age + (2 - line) * 720),
      });
    });
    add('paragraph_comments', {
      id: id + '-comment', continuation_id: id + (index === 0 ? '-1' : '-3'),
      author_id: authors[2] === partner && index ? editor : partner, content: comment, created_at: ago(age - 7),
    });
  });

  const project_id = 'preview-train';
  const opened = { created_at: ago(300), updated_at: ago(200) };
  add('paragraph_comments', {
    id: 'preview-train-reply', continuation_id: 'preview-train-1', parent_comment_id: 'preview-train-comment',
    author_id: writer, content: '也许每周只有这一天，他爸才下早班。', created_at: ago(19),
  });
  add('paragraph_comments', {
    id: 'preview-train-second', continuation_id: 'preview-train-3',
    author_id: writer, content: '留住这句叮嘱吧，字越少越像家里人。', created_at: ago(15),
  });
  add('project_subscriptions', { subscriber_id: writer, project_id: 'preview-key', created_at: ago(1280) });
  add('project_subscriptions', { subscriber_id: partner, project_id, created_at: ago(950) });
  add('project_team_members', { project_id, user_id: partner, role: '续写', added_by: writer, joined_at: ago(900) });
  add('project_tasks', {
    id: 'preview-timetable', project_id, title: '核对末班车时刻表',
    description: '让进站的时间和晚饭的时间对得上。', assignee_id: writer, created_by: writer, ...opened,
  });
  add('project_discussions', {
    id: 'preview-wait', project_id, author_id: partner, category: 'plot',
    content: '最后一排留给了“我”，那站台上等着的会是谁？', ...opened,
  });
  add('project_outline_nodes', {
    id: 'preview-platform', project_id, title: '站台上等候的人',
    description: '玻璃上的倒影先于车门打开。', created_by: writer, ...opened,
  });
  add('project_recruitment', {
    project_id, is_open: 1, pitch: '有谁愿意从售票员的视角，再讲一遍这条线路？',
    roles: JSON.stringify(['续写', '校对']), updated_by: writer, updated_at: ago(110),
  });
  add('project_feedback', {
    id: 'preview-ticket', project_id, author_id: editor, category: 'inspiration',
    content: '可以在车票边角印上回程的时间。', ...opened,
  });
  add('messages', {
    id: 'preview-message-1', user_id: writer, title: '段落有新评论', kind: 'comments',
    project_id, action: 'comments', target_id: 'preview-train-1', comment_id: 'preview-train-comment',
    content: '远站台 在《沿线停靠》第一笔下留言了。', is_read: 1, created_at: ago(23), read_at: ago(21),
  });
  add('messages', {
    id: 'preview-message-2', user_id: writer, title: '作品迎来新一笔', kind: 'continuation',
    project_id: 'preview-key', action: 'project', content: doorMessage(doorTitle),
    is_read: 1, created_at: ago(760), read_at: ago(754),
  });
  add('writing_drafts', {
    id: 'preview-draft-window', owner_id: writer, draft_type: 'opening', title: '替我收一封信',
    content: '搬来新家的第三天，我收到了旧地址寄来的信。寄件人一栏，端端正正写着我的名字。',
    created_at: ago(330), updated_at: ago(12),
  });
  add('writing_drafts', {
    id: 'preview-draft-key', owner_id: writer, draft_type: 'continuation', project_id: 'preview-key',
    content: '我在门板上敲了三下。有人隔着门问，今天怎么回来得这么早？',
    created_at: ago(310), updated_at: ago(175),
  });
  add('worldbooks', {
    id: 'preview-archive', owner_id: writer, title: '旧站备忘录',
    premise: '这趟火车只在星期五发车。', genre: '都市奇谈', ...opened,
  });
  add('worldbook_entries', {
    id: 'preview-station', worldbook_id: 'preview-archive', category: 'location', title: '榆林站',
    content: '旧站的砖墙还在。院子里有一只走慢了七分钟的大钟。', ...opened,
  });
}

function seedPractice(add, db) {
  const today = beijingDateKey();
  const prompts = [
    ['一张旧车票', '车站已经拆了，我还留着一张去那里的票。', '接着写，别说出目的地。', 'beginner', 'urban', 'sensory'],
    ['两份早餐', '我独居的第三年，楼下老板第一次问我，今天怎么只买一份？', '用一段对话写出原因。', 'intermediate', 'emotion', 'dialogue'],
    ['失物招领', '有人捡到了我的影子，约我正午去领。', '写清楚见面的地点。', 'challenge', 'suspense', 'twist'],
  ];
  prompts.forEach(([title, passage, focus_tip, difficulty, genre, skill], i) => {
    add('practice_prompts', {
      id: 'preview-daily-' + (i + 1), source: 'daily', slot: i + 1, date_key: today,
      title, passage, focus_tip, difficulty, genre, skill, created_at: today + ' 00:00:00',
    });
  });
  add('practice_sessions', {
    id: 'preview-daily-draft', user_id: writer, prompt_id: 'preview-daily-1',
    draft_content: '票根薄得像一片蝉翼。我把它对着光，检票钳咬出来的小口里，正巧落进一颗绿灯。街对面修车的老人抬起头，冲我指了指身后的长椅。椅背掉了漆，依稀还能看见那排蓝色的字。我在他身边坐下，手里的票被汗水浸透了。老人往旁边挪了一点，说，再等五分钟。',
    created_at: today + ' 00:00:00', updated_at: ago(0),
  });

  const yesterday = ago(1440);
  const content = '雨停下来的时候，有人在车棚底下吹了一声口哨。蓝伞动了动，接着是一把红伞，一把透明的儿童伞。它们沿着路边积水排成一队，很快就走远了。只剩那把旧黑伞，伞尖朝下，一下一下轻轻点着地。我走过去握住它的木柄，我认得上面那个烫出来的小圆坑。';
  const score = 84;
  const grade = gradeFromScore(score);
  const award = computePracticeInk(score, 'intermediate');
  const prompt_id = 'preview-umbrella';
  const session_id = 'preview-umbrella-session';
  add('practice_prompts', {
    id: prompt_id, owner_id: writer, source: 'custom', date_key: yesterday.slice(0, 10), slot: 0,
    difficulty: 'intermediate', genre: 'scifi', skill: 'sensory', title: '伞的归途',
    passage: '每逢下雨，丢失的雨伞就有一次回家的机会。', focus_tip: '写一件物品如何认出主人。', created_at: yesterday,
  });
  add('practice_sessions', {
    id: session_id, user_id: writer, prompt_id, attempt_count: 1, draft_content: content,
    best_score: score, latest_score: score, latest_grade: grade, total_ink_awarded: award,
    created_at: yesterday, updated_at: yesterday,
  });
  add('practice_attempts', {
    id: 'preview-umbrella-attempt', session_id, user_id: writer, prompt_id, attempt_no: 1, content,
    effective_chars: countEffectiveChars(content), score, grade, dim_coherence: 17, dim_focus: 17,
    dim_imagery: 18, dim_emotion: 16, dim_pacing: 16, summary: '【本地模拟批改】从伞群写到一把伞，视角逐渐收近。',
    highlights_json: JSON.stringify(['伞尖点地的动作写出了犹豫。']),
    suggestions_json: JSON.stringify(['补一笔烫痕的来历，让结尾有回声。']),
    earned_ink: award, target_ink: award, created_at: yesterday,
  });
  add('ink_ledger', {
    id: 'preview-umbrella-ink', user_id: writer, delta: award, balance_after: 2400 + award,
    kind: 'practice_reward', ref_type: 'practice_attempt', ref_id: 'preview-umbrella-attempt',
    note: '练笔《伞的归途》', created_at: yesterday,
  });
  db.prepare('UPDATE ink_accounts SET balance = ?, total_earned = ?, updated_at = ? WHERE user_id = ?')
    .run(2400 + award, 2400 + award, yesterday, writer);
}

function seedLife(add) {
  const today = beijingDateKey();
  const start = ago(3 * 1440);
  const common = { owner_id: writer, created_at: start, updated_at: start };
  const goals = [['main', '完成第一本短篇集'], ['side', '收集十座老车站的声音']];
  for (const [track, title] of goals) {
    add('life_nodes', { ...common, id: 'preview-' + track, track, kind: 'goal', title });
  }
  const tasks = [
    ['main', '选出三篇想收录的故事', 15, true],
    ['main', '给《沿线停靠》再写一笔', 20, false],
    ['side', '整理上周的站台录音', 10, false],
    ['daily', '读十页书', 5, true],
    ['daily', '记下一句路上听来的话', 5, false],
  ];
  tasks.forEach(([track, title, points, done], index) => {
    const id = 'preview-task-' + index;
    const daily = track === 'daily';
    const completed = done && !daily;
    const done_at = done ? ago(0) : null;
    add('life_nodes', {
      ...common, id, track, title, points, sort_order: index, kind: 'task',
      parent_id: daily ? null : 'preview-' + track,
      repeat_mode: daily ? 'daily' : 'once', is_routine: Number(daily), routine_from: daily ? today : null,
      status: completed ? 'completed' : 'active', completed_at: completed ? done_at : null,
    });
    add('life_day_items', {
      ...common, id: id + '-plan', node_id: id, source: daily ? 'routine' : 'manual',
      plan_date: today, done_at, sort_order: index, updated_at: ago(0),
    });
    if (done) add('life_point_ledger', {
      id: id + '-earn', owner_id: writer, track, delta: points, reason: 'task',
      node_id: id, title_snapshot: title, plan_date: today, created_at: done_at,
    });
  });
  for (const [track, title, cost] of [['main', '看一场午后的电影', 15], ['side', '去郊外走一趟', 30], ['daily', '一杯热可可', 5]]) {
    add('life_rewards', { ...common, id: 'preview-reward-' + track, track, title, cost });
  }
}

module.exports = { seed, roles, sampleStoryIds };
