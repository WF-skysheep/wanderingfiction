const assert = require('node:assert/strict');
const { test } = require('node:test');
const { CORE_GUIDE } = require('../aliyun-backend/site-knowledge');
const { createAIProvider } = require('../aliyun-backend/ai-provider');

const provider = createAIProvider({ WF_AI_PROVIDER: 'mock' });
const ask = (question) => provider.answerSiteAssistant({ question });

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

test('编辑精选保留独立的进站和活动续写入口', async () => {
  for (const text of [CORE_GUIDE, await ask('首页的进站入口在哪里？'), await ask('阅读全文和进入网站有什么区别？')]) {
    assert.match(text, /进入网站」打开站内主页（home\.html）。.*前往续写.*作品详情.*其他精选.*公开故事/);
    assert.match(text, /「相遇」.*「公开书架」（shelf\.html）.*无用之物/);
    assert.doesNotMatch(text, /进入网站」(?:直达|打开)公开书架/);
  }
  assert.match(await ask('从公开书架怎么回到站内主页？'), /左上角.*逗号.*「主页」.*站内主页/);
  assert.match(await ask('私人写作怎么回主页？'), /私人写作.*左上角「主页」.*「稿件」.*本机稿件/);
  assert.match(await ask('公开书架在哪里？'), /站内主页.*相遇.*公开书架.*免登录读完/);
  assert.match(await ask('可以先看看接笔规则吗？'), /无需登录.*署名.*主动接笔/);
  assert.match(await ask('在公开书架怎么搜索？'), /书名或公开署名.*等人接笔.*全部匹配/);
  assert.match(await ask('怎么从站内主页返回封面？'), /站内主页页脚.*编辑精选.*摄影封面/);
  assert.match(await ask('安卓版在哪下载？'), /站内主页页脚.*下载安卓版.*APK/);
  for (const text of [CORE_GUIDE, await ask('为什么主页没有随便读一段了？')]) {
    assert.match(text, /没有置顶作品.*随便读一段.*等人接笔/);
    assert.match(text, /公开书架.*随便读一篇/s);
  }
});

test('网站助手区分公开阅读和仅存本机的私人写作', async () => {
  assert.match(await ask('无用之物怎么投稿？'), /站内主页.*相遇.*访客.*照片.*一句话.*故事选填.*草稿.*确认公开.*撤回到私人草稿/);
  assert.match(CORE_GUIDE, /管理员.*首页配图.*保存配图.*撤下首页精选/);
  assert.match(await ask('怎么选入首页精选？'), /免登录读完.*全体作者同意.*管理员.*撤回授权.*墨滴置顶不影响精选/);
  assert.match(await ask('我在哪里写私稿？'), /主页.*创造.*独自写作.*书房 → 本机.*当前浏览器.*导出/);
  assert.match(await ask('怎么导出私稿？'), /章节.*完整备份.*未加密.*另存为新稿/);
  assert.match(await ask('正好相反已经有人在写了怎么办？'), /等对方交稿或让笔.*作品详情.*接力续写.*继续写作/);
  assert.match(await ask('小红书第一期在哪里接笔？'), /正好相反.*接力续写.*领笔/);
  assert.match(await ask('小红书接力怎么参加？'), /编辑精选.*前往续写.*登录或注册.*作品大厅.*正好相反.*详情/);
  assert.match(await ask('正好相反有了新续写，开篇授权能撤回吗？'), /每一笔都获准.*更新全文.*去站内读后续.*撤回开篇授权/);
  assert.match(await ask('站内主页怎么打开 AI 助手？'), /顶栏右侧.*气泡图标.*AI 助手/);
  assert.match(await ask('注册入口在哪？'), /标题右侧.*注册.*换图.*发送验证码.*作品详情.*不会自动接笔/);
  assert.match(await ask('写了一半怎么让笔？'), /存稿并让笔.*仅自己可见.*我的书房.*草稿.*取回.*只让笔/);
  assert.match(await ask('续写默认公开吗？'), /默认勾选.*可取消.*匿名.*旧段落沿用许可.*撤回授权/);
  assert.match(await ask('如何退出专注模式？'), /正文颜色.*页边标记.*退出专注/);
});

test('书房按身份展示分类，本机私稿与账号草稿分开', async () => {
  for (const text of [CORE_GUIDE, await ask('书房在哪里？')]) {
    assert.match(text, /右上角「书房」.*我的书房.*访客只见「本机」和「收藏」.*默认打开「本机」/);
    assert.match(text, /登录后默认打开「草稿」.*「我写的」「读过」「追更」/);
    assert.match(text, /「本机」.*「接着写」.*「全部私稿」.*「草稿」.*「无用之物草稿」/);
  }
  assert.match(await ask('无用之物的草稿在哪里？'), /书房 → 草稿 → 无用之物草稿.*本机暂存/);
  assert.match(await ask('无用之物发表记录在哪？'), /书房 → 我写的 → 无用之物发表记录/);
  assert.match(await ask('我的今日进度在哪？'), /站内主页.*书房.*展开「今日进度」.*练笔.*清单/);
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

test('站内主页九个链接和页脚与实际顺序相符', async () => {
  for (const text of [CORE_GUIDE, await ask('网站有哪些功能？'), await ask('站内主页有哪些入口？'), await ask('全部入口去哪了？')]) {
    assert.match(text, /「创造」.*「写个开头」「独自写作」「练笔工坊」/);
    assert.match(text, /「相遇」.*「公开书架」.*「作品大厅」「无用之物」/);
    assert.match(text, /「生活」.*「人生进度条」「私人日记」「灵感笔记」/);
    assert.match(text, /站内主页页脚.*「编辑精选」「下载安卓版」「反馈与申诉」/);
    assert.doesNotMatch(text, /全部入口|工具与账号|返回我的书房|下载图标|标题和顶部导航/);
  }
  assert.match(await ask('站内主页怎么打开作品大厅？'), /站内主页.*「相遇」.*「作品大厅」.*登录/);
  assert.match(await ask('站内主页怎么打开练笔工坊？'), /主页「创造」.*「练笔工坊」.*登录或注册.*今日练笔/);
  assert.match(await ask('人生进度条入口在哪？'), /主页「生活」.*「人生进度条」.*登录或注册.*清单/);
});

test('只问位置时给出直达路径，不展开整个网站的功能', async () => {
  for (const [question, path] of [
    ['进入网站后怎么去练笔工坊？', '主页「创造」点「练笔工坊」'],
    ['站内主页里怎么去作品大厅？', '站内主页「相遇」点「作品大厅」'],
    ['灵感笔记在哪？', '主页「生活」点「灵感笔记」'],
    ['收藏在哪？', '书房 → 收藏'],
    ['我写的在哪儿？', '书房 → 我写的'],
    ['草稿入口在哪？', '书房 → 草稿'],
    ['怎么打开我的作品？', '「作品大厅」，再点「我的作品」'],
    ['消息中心在哪？', '铃铛'],
  ]) {
    const text = await ask(question);
    assert.ok(text.includes(path), text);
    assert.doesNotMatch(text, /进入网站|摄影精选|编辑精选|工具与账号|全部入口/);
  }
});

test('练笔工坊和作品大厅保留分区与功能', async () => {
  for (const text of [CORE_GUIDE, await ask('练笔工坊有哪些功能？')]) {
    assert.match(text, /主页「创造」.*「练笔工坊」/);
    assert.match(text, /电脑和手机.*「今日练笔」「练笔档案」「墨滴商城」「墨滴流水」/);
    assert.match(text, /精选已练.*复评不重复计题.*剩余.*批改次数.*墨滴余额.*墨滴商城/);
  }
  for (const text of [CORE_GUIDE, await ask('我的作品会展示哪些作品？')]) {
    assert.match(text, /接力广场.*追更动态.*我的作品.*消息中心/);
    assert.match(text, /我的作品.*24 部.*加载更多作品/);
  }
  for (const text of [CORE_GUIDE, await ask('在哪里看最新段落？')]) {
    assert.match(text, /看最新段落.*最新段落.*回到待续/);
    assert.match(text, /去接力.*不会自动锁笔/);
  }
  for (const text of [CORE_GUIDE, await ask('如何从追更列表继续阅读？')]) {
    assert.match(text, /继续阅读.*直接打开沉浸阅读.*阅读进度.*关闭后回到追更列表/);
    assert.match(text, /书名.*详情.*取消追更.*看动态.*回到追更.*单独重试/);
  }
  assert.match(await ask('个人资料在哪里？'), /右上角.*账号.*个人资料.*退出登录/);
  const question = '接力广场有什么？';
  assert.match(await ask(question), /作品大厅.*接力广场.*追更动态.*我的作品.*账号.*个人资料/s);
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
    assert.match(text, /可接力.*追更中.*我写过/);
  }
  for (const text of [CORE_GUIDE, await ask('项目大厅怎么查看其余作品？')]) {
    assert.match(text, /七部作品.*展开全部项目.*宽屏自动分栏.*返回作品列表.*搜索框旁.*收起项目.*50 部作品.*加载其余作品/);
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
    assert.match(text, /原浏览器、原身份.*我的书房 → 本机.*下载.*原标签页/);
  }
});

test('反馈与申诉作为私人渠道，区别于小说段落评论', async () => {
  for (const text of [CORE_GUIDE, await ask('评论里有人骚扰我，怎么举报？'), await ask('如何申请复核？')]) {
    assert.match(text, /站内主页页脚.*反馈与申诉.*仅你和管理员可见.*回复前可以撤回.*我的记录.*依据.*申请复核/);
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
