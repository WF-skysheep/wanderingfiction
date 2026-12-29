const assert = require('node:assert/strict');
const { test } = require('node:test');
const { CORE_GUIDE, getSiteKnowledge, resolveKnownPage } = require('../aliyun-backend/site-knowledge');
const { createAIProvider } = require('../aliyun-backend/ai-provider');

const provider = createAIProvider({ WF_AI_PROVIDER: 'mock' });
const ask = (question) => provider.answerSiteAssistant({ question });

test('作者主页、合写历程和选稿入口保持一致', async () => {
  for (const [question, pattern] of [
    ['如何打开作者主页？', /作者主页.*点摘句回到那一笔.*个人资料/],
    ['怎么找到共同完成的故事？', /创作历程.*共同完成的故事.*最后落笔/],
    ['本周栏目怎么选稿？', /每周一个开头.*等待很久的故事.*本周最意外的一笔.*管理员/],
  ]) {
    assert.match(CORE_GUIDE, pattern);
    assert.match(await ask(question), pattern);
  }
});

test('管理员可免绑邮箱，普通用户仍需绑定', async () => {
  for (const text of [CORE_GUIDE, await ask('管理员账号也要绑定邮箱吗？')]) {
    assert.match(text, /普通用户必须绑定主流邮箱.*管理员无需绑定邮箱/);
  }
});

test('网页邮件验证码与重发流程', async () => {
  for (const text of [CORE_GUIDE, await ask('邮箱验证码收不到怎么办？')]) {
    assert.match(text, /4 位图形验证码.*发送验证码.*六位数字.*10 分钟.*垃圾箱.*重新发送.*图形验证码.*输入框下方.*修改前的邮箱/);
  }
});

test('练笔工作台的两种布局和批改按钮状态', async () => {
  for (const text of [CORE_GUIDE, await ask('在手机上怎么回看题目？'), await ask('练笔提交按钮点不了？')]) {
    assert.match(text, /左侧读题、右侧写作.*开始续写.*回看题目.*继续写作/);
    assert.match(text, /未达标可以先保存草稿.*还差多少字.*精简多少字/);
  }
});

test('精选直接阅读，进站与返回封面各有入口', async () => {
  for (const text of [CORE_GUIDE, await ask('我只想读故事'), await ask('在编辑精选怎么换一篇？')]) {
    assert.match(text, /编辑精选.*照片、标题或正文.*免登录读完公开内容.*上一篇.*下一篇/);
    assert.doesNotMatch(text, /点「阅读全文」|点活动图文或「前往续写」/);
  }
  for (const question of ['首页的进站入口在哪里？', '阅读全文和进入网站有什么区别？', '从公开书架怎么回到站内主页？', '私人写作怎么回主页？']) {
    assert.match(await ask(question), /编辑精选右上角.*「进入网站」.*站内主页.*顶栏「主页」/);
  }
  for (const question of ['怎么从站内主页返回封面？', '如何返回首页？', '编辑精选在哪？', '怎么返回精选？', '怎么找编辑精选？']) {
    assert.match(await ask(question), /主页左上角.*逗号.*回到编辑精选/);
  }
  assert.match(await ask('可以先看看接笔规则吗？'), /无需登录.*署名.*主动接笔/);
  assert.match(await ask('安卓版在哪下载？'), /主页或书房页脚.*下载安卓版.*APK/);
  for (const question of ['主页怎么换一篇？', '想随便读一段', '偶遇一段怎么读？']) {
    assert.match(await ask(question), /主页.*等人接笔.*偶遇一段.*换一篇.*作品大厅.*等人接笔.*随便读一篇/);
  }
  for (const question of ['只想看看小说', '不想注册能看完吗', '读故事在哪里']) {
    assert.match(await ask(question), /免登录读完公开内容/);
  }
  for (const question of ['怎么读新近的故事？', '全部故事在哪？']) {
    const text = await ask(question);
    assert.match(text, /主页.*新近的故事.*直接读.*流浪小说.*作品大厅/);
    assert.doesNotMatch(text, /全部故事/);
  }
  assert.match(await ask('怎么接着读？'), /书房 → 读过/);
  for (const question of ['哪里可以接力？', '如何参与接力？', '我想在作品大厅接力']) {
    assert.match(await ask(question), /作品大厅.*等人接笔.*前往续写.*登录.*等待接力.*接力续写/);
  }
  assert.match(await ask('我想看正好相反，需要登录吗？'), /照片或文字.*免登录阅读已授权内容/);
});

test('访客与登录作者从同一作品大厅找书，旧称也只指向大厅', async () => {
  for (const question of ['公开书架在哪里？', '公开书架不见了', '作品大厅在哪？', '进入作品大厅需要登录吗？', '不登录可以去作品大厅吗？', '作品大厅怎么读故事？', '作品大厅看书需要先注册吗？']) {
    const text = await ask(question);
    assert.match(text, /主页.*流浪小说.*作品大厅.*访客.*免登录读完公开内容.*登录后.*详情.*接力/);
    assert.doesNotMatch(text, /公开书架/);
  }
  for (const question of ['在公开书架怎么搜索？', '如何按公开署名查找？', '作品大厅怎么找已完结的故事？', '我想查找已完结作品', '随便读一篇在哪？']) {
    const text = await ask(question);
    assert.match(text, /访客.*作品大厅.*查找.*书名或公开署名.*等人接笔.*已完结.*全部匹配.*← 作品大厅/);
    assert.doesNotMatch(text, /公开书架/);
  }
  assert.match(await ask('登录入口在哪？'), /主页或作品大厅.*登录.*注册/);
  assert.doesNotMatch(await ask('已经登录了，怎么搜索作品？'), /访客/);
  for (const text of [CORE_GUIDE, await ask('作品大厅怎么搜索？')]) {
    assert.match(text, /访客.*作品大厅.*查找.*书名或公开署名/);
    assert.match(text, /登录后.*作品大厅.*书名或创建者用户名.*等待接力.*我在追更.*我参与的/);
    assert.doesNotMatch(text, /公开书架|登录.*后开放/);
  }
});

test('知识库分别扫描编辑精选、站内主页与书房，旧书房地址仍能解析', () => {
  const knowledge = getSiteKnowledge();
  for (const route of ['/', '/index.html']) {
    assert.match(resolveKnownPage(knowledge, route).title, /编辑精选/);
  }
  assert.match(resolveKnownPage(knowledge, '/home.html').title, /站内主页/);
  assert.match(resolveKnownPage(knowledge, '/wf.html').title, /作品大厅/);
  for (const route of ['/1', '/1/?ref=xhs', '/shelf.html?story=wf-xhs-01']) {
    assert.match(resolveKnownPage(knowledge, route).title, /公开阅读/);
  }
  for (const route of ['/study.html#recent', '/home.html?desk=drafts', '/home.html?desk=1']) {
    const resolved = resolveKnownPage(knowledge, route);
    assert.equal(resolved.path, '/study.html');
    assert.match(resolved.title, /书房/);
  }
  const scanned = knowledge.text.split('自动扫描的当前页面内容\n').at(-1);
  assert.match(scanned, /（index\.html）[\s\S]*?上一篇.*下一篇[\s\S]*?进入网站 -> \.\/home\.html/);
  assert.ok(knowledge.pages.includes('home.html') && knowledge.pages.includes('study.html'));
  const home = scanned.split('（home.html）')[1].split('页面：')[0];
  const study = scanned.split('（study.html）')[1].split('页面：')[0];
  assert.match(home, /流浪小说.*创作.*生活.*新近的故事.*等人接笔/);
  assert.match(home, /书房 -> \.\/study\.html/);
  assert.doesNotMatch(home, /新建私稿|今日进度|无用之物草稿/);
  assert.match(study, /书房.*今日进度.*档案/);
  assert.match(study, /主页 -> \.\/home\.html/);
  assert.doesNotMatch(study, /作品大厅|接力广场|追更动态|我的作品/);
  assert.match(home, /作品大厅.* -> \.\/wf\.html/);
  assert.match(study, /我参与的故事.*scope=mine.*我在追更.*scope=subscribed/);
  assert.match(study, /新建私稿.*全部私稿.*练笔档案.*无用之物草稿.*无用之物发表记录/);
  assert.doesNotMatch(home, /相遇|创造|写个开头|全部故事|看征集/);
  assert.match(scanned, /wf\.html 访客、shelf\.html\?story=作品编号、\/1/);
  assert.doesNotMatch(knowledge.text, /公开书架|journey\.html|「更多故事」|书房 → 本机|书房 → 草稿/);
});

test('网站助手区分公开阅读和私人写作', async () => {
  assert.match(await ask('无用之物怎么投稿？'), /主页.*生活.*无用之物.*访客.*照片.*一句话.*故事选填.*草稿.*确认公开.*撤回到私人草稿/);
  assert.match(CORE_GUIDE, /管理员.*首页配图.*保存配图.*撤下首页精选/);
  assert.match(await ask('怎么选入首页精选？'), /免登录读完.*全体作者同意.*管理员.*撤回授权.*墨滴置顶不影响精选/);
  assert.match(await ask('我在哪里写私稿？'), /主页「创作」.*「独自写作」.*最近编辑的小说私稿.*书房 → 在写.*当前浏览器.*导出/);
  assert.match(await ask('怎么导出私稿？'), /章节.*完整备份.*未加密.*另存为新稿/);
  assert.match(await ask('正好相反已经有人在写了怎么办？'), /等对方交稿或让笔.*作品详情.*接力续写.*继续写作/);
  assert.match(await ask('小红书第一期在哪里接笔？'), /正好相反.*接力续写.*领笔/);
  for (const question of ['小红书接力怎么参加？', '编辑精选在哪里续写？', '站内主页的接力活动怎么参加？', '小红书活动应该点进入网站还是前往续写？']) {
    assert.match(await ask(question), /编辑精选.*站内主页.*前往续写.*登录或注册.*作品大厅.*正好相反.*详情.*接力续写.*领笔/);
  }
  assert.match(await ask('正好相反有了新续写，开篇授权能撤回吗？'), /每一笔都获准.*更新全文.*去站内读后续.*撤回开篇授权/);
  assert.match(await ask('站内主页怎么打开 AI 助手？'), /顶栏右侧.*气泡图标.*AI 助手/);
  assert.match(await ask('注册入口在哪？'), /标题右侧.*注册.*换图.*发送验证码.*作品详情.*不会自动接笔/);
  assert.match(await ask('写了一半怎么让笔？'), /存稿并让笔.*仅自己可见.*书房 → 在写 → 取回.*只让笔/);
  assert.match(await ask('续写默认公开吗？'), /默认勾选.*可取消.*匿名.*旧段落沿用许可.*撤回授权/);
  assert.match(await ask('如何退出专注模式？'), /正文颜色.*页边标记.*退出专注/);
});

test('独自写作与灵感笔记分工，写成新稿和插入已有稿都保留原笔记', async () => {
  for (const text of [CORE_GUIDE, await ask('独自写作在哪里？'), await ask('停笔备忘怎么用？')]) {
    assert.match(text, /本章停笔备忘.*不计入字数.*设置字数目标/);
  }
  for (const text of [CORE_GUIDE, await ask('灵感笔记在哪？'), await ask('昨天的笔记怎么继续写？'), await ask('怎么写成新稿？')]) {
    assert.match(text, /标题可留空.*随记.*随账号跨设备同步.*当前浏览器.*全部笔记.*标题或正文.*写成新稿.*原笔记保留/);
  }
  assert.match(await ask('灵感笔记如何插入正文？'), /独自写作.*记一条.*插入正文.*收进素材.*选区后.*原笔记保留/);
});

test('书房的在写汇集本机私稿与账号稿，不改变存储范围', async () => {
  for (const text of [CORE_GUIDE, await ask('书房在哪里？')]) {
    assert.match(text, /顶栏「书房」.*默认打开「在写」.*「读过」「收藏」.*「档案」.*「全部私稿」.*登录后.*「练笔档案」「无用之物草稿」「无用之物发表记录」/);
    assert.match(text, /账号私稿、灵感笔记、本机旧稿和站内草稿.*开篇.*续写.*练笔.*「无用之物草稿」/);
  }
  assert.match(await ask('无用之物的草稿在哪里？'), /书房 → 档案 → 无用之物草稿.*本机暂存/);
  assert.match(await ask('无用之物发表记录在哪？'), /书房 → 档案 → 无用之物发表记录/);
  assert.match(await ask('我的今日进度在哪？'), /书房「今日进度」.*清单.*写作.*练笔/);
  assert.match(await ask('昨天读到哪里了？'), /书房 → 读过.*访客或账号.*当前浏览器.*不跨设备/);
  for (const question of ['有没有人接了我的小说？', '我怎么知道有人续写了我的作品？', '接力动态在哪？']) {
    assert.match(await ask(question), /登录后.*消息中心.*续写通知.*看看下文.*作品大厅.*我在追更/);
  }
});

test('重新打开私稿与新建分开，私稿转接力仍由用户手动决定', async () => {
  for (const text of [CORE_GUIDE, await ask('我想写小说'), await ask('写作入口在哪？')]) {
    assert.match(text, /写作.*当前身份.*最近编辑的小说私稿.*白纸.*书房 → 在写/);
  }
  assert.match(await ask('想接着写昨天的小说'), /原浏览器.*书房 → 在写.*最近的小说私稿/);
  for (const text of [CORE_GUIDE, await ask('昨天写的日记在哪里'), await ask('日记别人能看吗？'), await ask('私人日记能在手机同步吗')]) {
    assert.match(text, /主页.*生活.*私人日记.*每天一篇.*日历.*补写.*随账号跨设备同步.*仅本人可见.*导入本机日记/);
  }
  assert.match(await ask('独自写作可以跨设备同步吗'), /随账号跨设备同步.*已存账号.*书房 → 在写.*存到账号/);
  assert.match(await ask('写作会自动公开吗'), /当前浏览器.*不会自动公开.*访客稿/);
  assert.match(await ask('想另起一篇'), /书房 → 新建私稿/);
  assert.match(await ask('登录后找不到私稿了'), /原浏览器.*书房 → 在写.*访客和账号.*分开保存.*不会自动迁移/);
  for (const text of [CORE_GUIDE, await ask('私稿怎么发起接力？')]) {
    assert.match(text, /发起接力.*复制并打开开篇.*手动粘贴.*旧稿.*不会自动发表/);
  }
});

test('作品详情直接续写或阅读，其他操作在更多里按权限展示', async () => {
  for (const text of [CORE_GUIDE, await ask('作品详情有哪些操作？')]) {
    assert.match(text, /接力续写.*继续写作.*沉浸阅读.*继续阅读.*「更多」.*权限.*追更作品.*创作团队.*墨滴置顶.*管理作品/);
  }
  assert.match(await ask('怎么追更？'), /更多 → 追更作品/);
  assert.match(await ask('创作团队在哪里？'), /更多 → 创作团队/);
  assert.match(await ask('墨滴置顶入口在哪？'), /更多 → 墨滴置顶/);
  assert.doesNotMatch(await provider.answerSiteAssistant({ question: '创作团队在哪里？', android: true }), /更多 →/);
});

test('站内主页直达作品大厅，另有创作和生活两个主题', async () => {
  for (const text of [CORE_GUIDE, await ask('网站有哪些功能？'), await ask('站内主页有哪些入口？'), await ask('全部入口去哪了？'), await ask('相遇去哪了？')]) {
    assert.match(text, /顶栏有「主页」「书房」.*主页顶部.*「流浪小说」.*「作品大厅」.*「等待接力」「我在追更」「我参与的」/);
    assert.match(text, /「创作」有「独自写作」「练笔工坊」「灵感笔记」.*「生活」有「人生进度条」「私人日记」「无用之物」/);
    assert.doesNotMatch(text, /「创造」|「相遇」|「写个开头」|「全部故事」|「看征集」|「写作」|书房 → (?:我写的|追更)/);
    assert.match(text, /主页和书房页脚.*「下载安卓版」.*「反馈与申诉」/);
    assert.doesNotMatch(text, /「更多故事」|顶栏「首页」|工具与账号|返回我的书房|下载图标|标题和顶部导航/);
  }
  assert.match(await ask('站内主页怎么打开作品大厅？'), /主页.*「流浪小说」.*「作品大厅」.*登录/);
  assert.match(await ask('首页怎么打开练笔工坊？'), /主页「创作」.*「练笔工坊」.*登录或注册.*今日练笔/);
  assert.match(await ask('人生进度条入口在哪？'), /主页「生活」.*「人生进度条」.*登录或注册.*清单/);
});

test('只问位置时给出直达路径，不展开整个网站的功能', async () => {
  for (const [question, path] of [
    ['进入网站后怎么去练笔工坊？', '主页「创作」点「练笔工坊」'],
    ['站内主页里怎么去作品大厅？', '主页「流浪小说」点「作品大厅」'],
    ['写个开头在哪？', '主页「流浪小说」点「作品大厅」'],
    ['独自写作在哪？', '主页「创作」里的「独自写作」'],
    ['无用之物在哪？', '主页「生活」点「无用之物」'],
    ['私人日记在哪？', '主页「生活」点「私人日记」'],
    ['写日记在哪里？', '主页「生活」点「私人日记」'],
    ['灵感笔记在哪？', '主页「创作」点「灵感笔记」'],
    ['想记灵感要去哪里？', '主页「创作」点「灵感笔记」'],
    ['收藏在哪？', '书房 → 收藏'],
    ['我写的在哪儿？', '作品大厅 → 我参与的'],
    ['书房里的我写的去哪了？', '作品大厅 → 我参与的'],
    ['书房追更不见了', '作品大厅 → 我在追更'],
    ['顶栏写作入口去哪了？', '主页「创作」里的「独自写作」'],
    ['全部私稿在哪里？', '书房 → 档案 → 全部私稿'],
    ['练笔档案怎么打开？', '书房 → 档案 → 练笔档案'],
    ['看征集在哪？', '主页「生活」点「无用之物」'],
    ['草稿入口在哪？', '书房 → 在写'],
    ['怎么打开我的作品？', '作品大厅 → 我参与的'],
    ['消息中心在哪？', '铃铛'],
  ]) {
    const text = await ask(question);
    assert.ok(text.includes(path), text);
    assert.doesNotMatch(text, /进入网站|摄影精选|编辑精选|工具与账号|全部入口/);
  }
});

test('大厅允许访客直接阅读，旧入口改为筛选，开篇留在大厅内', async () => {
  for (const question of ['流浪小说在哪？', '流浪小说有哪几个分区？']) {
    assert.match(await ask(question), /作品大厅.*免登录阅读公开内容.*登录后.*等待接力.*我在追更.*我参与的/);
  }
  for (const [name, scope] of [['接力广场', '等待接力'], ['追更动态', '我在追更'], ['我的作品', '我参与的']]) {
    const text = await ask('怎么打开' + name + '？');
    assert.ok(text.startsWith('登录后打开「作品大厅 → ' + scope + '」'), text);
    assert.equal(await ask('不注册可以进' + name + '吗？'), text);
  }
  for (const question of ['写个开头去哪了？', '如何发起接力？', '怎么写新开篇？', '继续开篇在哪？', '如何让 AI 生成开头？']) {
    const text = await ask(question);
    assert.match(text, /主页「流浪小说」.*「作品大厅」.*「写新开篇」.*登录或注册.*草稿.*「继续开篇」/);
    assert.doesNotMatch(text, /「写个开头」/);
  }
});

test('练笔工坊和作品大厅保留分区与功能', async () => {
  for (const text of [CORE_GUIDE, await ask('练笔工坊有哪些功能？')]) {
    assert.match(text, /主页「创作」.*「练笔工坊」/);
    assert.match(text, /电脑和手机.*「今日练笔」「练笔档案」「墨滴商城」「墨滴流水」/);
    assert.match(text, /精选已练.*复评不重复计题.*剩余.*批改次数.*墨滴余额.*墨滴商城/);
  }
  for (const text of [CORE_GUIDE, await ask('我的作品会展示哪些作品？')]) {
    assert.match(text, /我参与的.*自己发起或已发表续写的作品/);
    assert.match(text, /自动加载下一批/);
  }
  for (const text of [CORE_GUIDE, await ask('消息中心在哪？')]) {
    assert.match(text, /铃铛.*「消息中心」/);
  }
  for (const text of [CORE_GUIDE, await ask('在哪里看最新段落？')]) {
    assert.match(text, /等待接力.*上一笔的留言.*最新段落/);
    assert.match(text, /不会自动锁笔.*接力续写/);
  }
  for (const text of [CORE_GUIDE, await ask('如何从追更列表继续阅读？')]) {
    assert.match(text, /我在追更.*书名.*详情.*继续阅读.*阅读进度/);
    assert.match(text, /详情.*更多.*取消追更/);
  }
  assert.match(await ask('个人资料在哪里？'), /右上角.*账号.*个人资料.*退出登录/);
  assert.match(await ask('怎么给下一位作者留言？'), /160 字.*草稿.*站内可见.*看看下文/);
  const question = '接力广场有什么？';
  assert.match(await ask(question), /作品大厅.*等待接力.*我在追更.*我参与的.*账号.*个人资料/s);
  assert.match(await provider.answerSiteAssistant({ question, android: true }), /追更与动态.*我的.*三个标签/);
});

test('选题、收支和清单入口与网页一致', async () => {
  for (const text of [CORE_GUIDE, await ask('如何继续写练笔？')]) {
    assert.match(text, /未提交草稿.*排在前面.*原题号.*继续写/);
  }
  for (const text of [CORE_GUIDE, await ask('怎么查墨滴流水？')]) {
    assert.match(text, /「全部」「收入」「支出」.*北京时间.*查看新流水/);
  }
  for (const text of [CORE_GUIDE, await ask('手机怎么添加日常？')]) {
    assert.match(text, /写一件日常.*输入名称.*添加.*积分.*每天/);
  }
});

test('网页访客可以先选分区再登录', async () => {
  for (const text of [CORE_GUIDE, await ask('没登录可以直达练笔档案或复盘吗？')]) {
    assert.match(text, /共用一个账号.*访客从主页.*练笔工坊.*人生进度条.*直接进入登录或注册页/);
    assert.match(text, /外部链接.*介绍页.*登录或注册.*保留当前分区.*登录后直达其他分区.*登录页标题.*绑定后会回到选定分区/);
  }
});

test('人生分区链接和登录回跳范围', async () => {
  for (const text of [CORE_GUIDE, await ask('复盘可以收藏链接吗？')]) {
    assert.match(text, /life\.html#day.*life\.html#goals.*life\.html#review.*life\.html#shop/);
    assert.match(text, /登录.*回到该分区.*日期.*不会写入链接/);
  }
});

test('网页大厅筛选与本机阅读进度', async () => {
  for (const text of [CORE_GUIDE, await ask('在哪里找我写过的小说？')]) {
    assert.match(text, /书名或创建者用户名/);
    assert.match(text, /等待接力.*我在追更.*我参与的/);
  }
  for (const text of [CORE_GUIDE, await ask('项目大厅怎么查看其余作品？'), await ask('定位当前怎么用？'), await ask('展开全部项目在哪？')]) {
    assert.match(text, /滚动作品目录.*左侧选书.*正文保持打开.*定位当前.*返回作品列表.*50 部作品.*自动加载下一批/);
    assert.doesNotMatch(text, /展开全部项目|收起项目|加载其余作品/);
  }
  for (const text of [CORE_GUIDE, await ask('如何恢复阅读进度？')]) {
    assert.match(text, /目录.*从头读.*最新一段/);
    assert.match(text, /当前浏览器.*不跨设备/);
  }
});

test('段落评论允许回复，修订历史单独查阅', async () => {
  assert.match(CORE_GUIDE, /每段[^\n]*评论[^\n]*回复/);
  assert.match(CORE_GUIDE, /版本记录[^\n]*修订前后/);
  assert.doesNotMatch(CORE_GUIDE, /评审权限|待处理评审|关联评审/);
  assert.match(await ask('怎样回复段落评论？'), /登录[^\n]*回复/);
  const revision = await ask('修订本段时要处理待评审吗？');
  assert.doesNotMatch(revision, /作者或管理员/);
  assert.doesNotMatch(CORE_GUIDE, /段落作者或管理员/);
  assert.match(revision, /修改说明/);
  assert.match(revision, /版本记录/);
});

test('段下预览可收起，只有发布者能删除自己的评论', async () => {
  const answer = await ask('怎么删除段落评论？');
  for (const text of [answer, CORE_GUIDE]) {
    assert.match(text, /无需先展开评论/);
    assert.match(text, /每条评论的回复可以单独展开或收起/);
    assert.match(text, /删除自己[^\n]*评论/);
  }
});

test('续写参考不展示评审或评论', async () => {
  const answer = await ask('续写的写作参考与交接有哪些？');
  assert.match(answer, /上文/);
  assert.match(answer, /段落/);
  assert.doesNotMatch(answer, /共同大纲|交接单|评审|评论/);
  assert.equal(provider.generateContinuationHandoff, undefined);
  assert.match(await ask('协作室有什么？'), /创作团队/);
  assert.match(await ask('流浪世界书在哪里？'), /已下线.*只读/);
  assert.doesNotMatch(CORE_GUIDE, /共同大纲|交接单|创作任务|协作讨论/);
  assert.match(await ask('沉浸阅读怎么查看评论？'), /作品详情/);
});

test('接力直达作品详情，旧稿只在本机取回', async () => {
  for (const text of [CORE_GUIDE, await ask('正好相反在哪里接着写？')]) {
    assert.match(text, /前往续写.*作品大厅.*正好相反.*详情/);
    assert.doesNotMatch(text, /试写|阅读全文|先读故事|接笔续写/);
  }
  assert.match(await ask('试写入口在哪？'), /前往续写.*详情.*接力续写/);
  for (const text of [CORE_GUIDE, await ask('以前的试写怎么找回？')]) {
    assert.match(text, /原浏览器、原身份.*书房 → 在写.*下载.*原标签页/);
  }
});

test('反馈与申诉作为私人渠道，区别于小说段落评论', async () => {
  for (const text of [CORE_GUIDE, await ask('评论里有人骚扰我，怎么举报？'), await ask('如何申请复核？')]) {
    assert.match(text, /主页或书房页脚.*反馈与申诉.*仅你和管理员可见.*回复前可以撤回.*我的记录.*依据.*申请复核/);
  }
});

test('旧评审只用于查记录，不是新反馈入口', async () => {
  const answer = await ask('在哪里评审本段？');
  assert.match(answer, /历史/);
  assert.match(answer, /评论区/);
});

test('网页配色、管理作品与清单进度', async () => {
  for (const text of [CORE_GUIDE, await ask('沉浸阅读可以切换日间纸色吗？')]) {
    assert.match(text, /纸色.*夜间/);
    assert.match(text, /浏览器/);
  }
  assert.match(await ask('怎样删除小说？'), /创建者和管理员.*更多 → 管理作品.*核对书名/);
  assert.match(await ask('手机如何查看清单进度？'), /完成比例.*回到清单/);
});

test('网页目标工作台的快加与可见列表排序', async () => {
  for (const text of [CORE_GUIDE, await ask('待办怎么上移？'), await ask('手机如何添加具体事情？')]) {
    assert.match(text, /添加具体事情.*展开积分.*上移.*下移.*待办和已完成.*相邻项交换.*Esc/);
  }
});

test('清单换日、排期与阶段目标计分', async () => {
  for (const text of [CORE_GUIDE, await ask('为什么过了零点仍然是昨天的清单？')]) {
    assert.match(text, /北京时间换日.*保留原日期/);
  }
  assert.match(await ask('主线的事情怎么进清单？'), /保存在目标.*从目标挑选/);
  assert.match(await ask('长期目标如何领取积分？'), /阶段目标.*领分.*长期目标持续累计/);
  assert.match(CORE_GUIDE, /每日重复子项不阻塞阶段目标，也不会自动触发领取/);
});
