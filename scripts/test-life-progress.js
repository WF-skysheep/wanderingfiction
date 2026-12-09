'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');
const { createAIProvider } = require('../aliyun-backend/ai-provider');
const { beijingDateKey, formatBeijingTime } = require('../aliyun-backend/wf-shared');

async function listen(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
    server.on('error', reject);
  });
}

async function req(baseUrl, urlPath, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = response.headers.get('set-cookie');
  const nextCookie = setCookie ? setCookie.split(';')[0] : cookie;
  const data = await response.json().catch(() => ({}));
  return { response, data, cookie: nextCookie };
}

function dateOffset(days) {
  return formatBeijingTime(new Date(Date.now() + days * 24 * 60 * 60 * 1000)).slice(0, 10);
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-life-'));
  const db = openDatabase(path.join(tmpDir, 'life.db'));
  runMigrations(db);
  const app = createApp({
    db,
    aiProvider: createAIProvider({ WF_AI_PROVIDER: 'mock' }),
    siteRoot: path.resolve(__dirname, '..'),
  });
  const { server, baseUrl } = await listen(app);
  const today = beijingDateKey();
  const yesterday = dateOffset(-1);
  const tomorrow = dateOffset(1);

  const call = (urlPath, options) => req(baseUrl, urlPath, options);
  const createNode = async (cookie, body) => {
    const result = await call('/wf/api/life/nodes', { method: 'POST', cookie, body });
    assert.equal(result.response.status, 200, `create node failed: ${JSON.stringify(result.data)}`);
    return result.data.id;
  };
  const treeOf = async (cookie) => (await call('/wf/api/life/tree', { cookie })).data;
  const nodeById = (tree, id) => tree.nodes.find((node) => node.id === id);
  const schedule = (cookie, date, nodeId) =>
    call(`/wf/api/life/day/${date}/items`, { method: 'POST', cookie, body: { nodeId } });
  const setDone = (cookie, date, itemId, done) =>
    call(`/wf/api/life/day/${date}/items/${itemId}/done`, { method: 'POST', cookie, body: { done } });
  const itemFor = (day, nodeId) => day.items.find((item) => item.nodeId === nodeId);

  try {
    // 未登录一律拒绝
    for (const urlPath of ['/wf/api/life/tree', `/wf/api/life/day/${today}`, '/wf/api/life/shop']) {
      const anonymous = await call(urlPath);
      assert.equal(anonymous.response.status, 401, `${urlPath} must require login`);
    }

    await call('/wf/api/auth/register', { method: 'POST', body: { username: 'life_alice', password: 'password123' } });
    const alice = (await call('/wf/api/auth/login', { method: 'POST', body: { username: 'life_alice', password: 'password123' } })).cookie;
    await call('/wf/api/auth/register', { method: 'POST', body: { username: 'life_bob', password: 'password123' } });
    const bob = (await call('/wf/api/auth/login', { method: 'POST', body: { username: 'life_bob', password: 'password123' } })).cookie;

    // 1. 人生主线唯一，且必须是目标
    const mainRoot = await createNode(alice, { track: 'main', kind: 'goal', title: '我的人生主线', points: 0 });
    const secondMain = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { track: 'main', kind: 'goal', title: '第二条主线' },
    });
    assert.equal(secondMain.response.status, 409);
    const mainTask = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { track: 'main', kind: 'task', title: '主线任务' },
    });
    assert.equal(mainTask.response.status, 409);

    // 2. 主线 -> 分支 -> 子分支 -> 具体事情
    const career = await createNode(alice, { parentId: mainRoot, kind: 'goal', title: '事业分支', points: 100 });
    const study = await createNode(alice, { parentId: career, kind: 'goal', title: '考研子分支', points: 50 });
    const readTask = await createNode(alice, { parentId: study, kind: 'task', title: '读完专业书第一章', points: 20 });
    const exercise = await createNode(alice, { parentId: career, kind: 'task', title: '投递一份简历', points: 30 });

    // 具体事情下面不能再拆分
    const underTask = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { parentId: readTask, kind: 'task', title: '更细的一步' },
    });
    assert.equal(underTask.response.status, 409);

    // 子节点自动继承上级轨道
    let tree = await treeOf(alice);
    assert.equal(nodeById(tree, readTask).track, 'main');
    assert.equal(nodeById(tree, readTask).depth, 3);
    assert.equal(nodeById(tree, mainRoot).progress.total, 2);
    assert.equal(nodeById(tree, mainRoot).progress.done, 0);
    assert.equal(nodeById(tree, mainRoot).canComplete, false);
    assert.equal(nodeById(tree, mainRoot).pendingCount, 1);

    // 3. 支线与日常
    const sideRoot = await createNode(alice, { track: 'side', kind: 'goal', title: '探索摄影', points: 80 });
    const sideTask = await createNode(alice, { parentId: sideRoot, kind: 'task', title: '拍一组夜景', points: 40 });
    // 日常只有具体事情，没有长期目标：不能建目标、不能改成目标、也不能再往下拆
    const dailyGoal = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { track: 'daily', kind: 'goal', title: '日常目标' },
    });
    assert.equal(dailyGoal.response.status, 409);
    const chore = await createNode(alice, { track: 'daily', kind: 'task', title: '整理房间', points: 5 });
    const habit = await createNode(alice, { track: 'daily', kind: 'task', title: '背 20 个单词', points: 3, repeat: 'daily' });
    const underChore = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { parentId: chore, kind: 'task', title: '更细的一步' },
    });
    assert.equal(underChore.response.status, 409);
    const choreToGoal = await call(`/wf/api/life/nodes/${chore}`, { method: 'POST', cookie: alice, body: { kind: 'goal' } });
    assert.equal(choreToGoal.response.status, 409);

    // 4. 每日清单：只能排具体事情，且不能重复
    const goalScheduled = await schedule(alice, today, career);
    assert.equal(goalScheduled.response.status, 409);
    assert.equal((await schedule(alice, today, readTask)).response.status, 200);
    assert.equal((await schedule(alice, today, readTask)).response.status, 409);
    assert.equal((await schedule(alice, tomorrow, readTask)).response.status, 200);
    assert.equal((await schedule(alice, today, exercise)).response.status, 200);
    assert.equal((await schedule(alice, today, sideTask)).response.status, 200);
    assert.equal((await schedule(alice, today, chore)).response.status, 200);

    let day = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day;
    assert.deepEqual(day.items.map((item) => item.track), ['main', 'main', 'side', 'daily']);
    const readItem = itemFor(day, readTask);
    assert.deepEqual(readItem.path, ['我的人生主线', '事业分支', '考研子分支']);
    assert.equal(day.summary.main.total, 2);

    // 未来日期不能完成
    const futureDay = (await call(`/wf/api/life/day/${tomorrow}`, { cookie: alice })).data.day;
    const futureDone = await setDone(alice, tomorrow, itemFor(futureDay, readTask).id, true);
    assert.equal(futureDone.response.status, 409);

    // 5. 完成事情：按轨道发放积分，其他日期的排期自动移除
    const doneRead = await setDone(alice, today, readItem.id, true);
    assert.equal(doneRead.response.status, 200);
    assert.deepEqual(doneRead.data.awarded, { track: 'main', points: 20 });
    assert.deepEqual(doneRead.data.wallet, { main: 20, side: 0, daily: 0 });
    assert.equal(nodeById(doneRead.data.tree, readTask).status, 'completed');
    assert.ok(!itemFor(doneRead.data.day, readTask) === false);
    const tomorrowAfter = (await call(`/wf/api/life/day/${tomorrow}`, { cookie: alice })).data.day;
    assert.equal(itemFor(tomorrowAfter, readTask), undefined, 'completed task leaves other days');

    // 重复完成同一项不会重复发分
    const again = await setDone(alice, today, readItem.id, true);
    assert.equal(again.data.already, true);
    assert.equal(again.data.wallet.main, 20);

    // 6. 目标必须等子项完成；完成目标再发目标积分
    const blockedGoal = await call(`/wf/api/life/nodes/${career}/complete`, { method: 'POST', cookie: alice });
    assert.equal(blockedGoal.response.status, 409);
    tree = await treeOf(alice);
    assert.equal(nodeById(tree, study).readyToClaim, true);
    assert.equal(nodeById(tree, study).progress.percent, 100);

    const doneStudy = await call(`/wf/api/life/nodes/${study}/complete`, { method: 'POST', cookie: alice });
    assert.equal(doneStudy.response.status, 200);
    assert.deepEqual(doneStudy.data.awarded, { track: 'main', points: 50 });
    assert.equal(doneStudy.data.wallet.main, 70);

    // 已完成的目标不能再加子项
    const addToDone = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { parentId: study, kind: 'task', title: '临时加一项' },
    });
    assert.equal(addToDone.response.status, 409);

    // 7. 撤销：上级目标已完成时不能撤销子项；先撤销目标再撤销事情
    const undoBlocked = await setDone(alice, today, readItem.id, false);
    assert.equal(undoBlocked.response.status, 409);
    const reopenStudy = await call(`/wf/api/life/nodes/${study}/reopen`, { method: 'POST', cookie: alice });
    assert.equal(reopenStudy.response.status, 200);
    assert.equal(reopenStudy.data.wallet.main, 20);
    const undoRead = await setDone(alice, today, readItem.id, false);
    assert.equal(undoRead.response.status, 200);
    assert.equal(undoRead.data.wallet.main, 0);
    assert.equal(nodeById(undoRead.data.tree, readTask).status, 'active');

    // 重新完成后把整条分支推完
    await setDone(alice, today, readItem.id, true);
    await call(`/wf/api/life/nodes/${study}/complete`, { method: 'POST', cookie: alice });
    day = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day;
    const doneExercise = await setDone(alice, today, itemFor(day, exercise).id, true);
    assert.equal(doneExercise.data.wallet.main, 100);
    const doneCareer = await call(`/wf/api/life/nodes/${career}/complete`, { method: 'POST', cookie: alice });
    assert.equal(doneCareer.response.status, 200);
    assert.equal(doneCareer.data.wallet.main, 200);
    assert.equal(nodeById(doneCareer.data.tree, mainRoot).progress.percent, 100);
    assert.equal(nodeById(doneCareer.data.tree, mainRoot).readyToClaim, true);

    // 8. 支线与日常积分各走各的轨道
    day = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day;
    const doneSide = await setDone(alice, today, itemFor(day, sideTask).id, true);
    assert.deepEqual(doneSide.data.wallet, { main: 200, side: 40, daily: 0 });
    const doneChore = await setDone(alice, today, itemFor(day, chore).id, true);
    assert.deepEqual(doneChore.data.wallet, { main: 200, side: 40, daily: 5 });

    // 9. 每天重复的事情：每天完成都发分，节点保持进行中
    assert.equal((await schedule(alice, today, habit)).response.status, 200);
    assert.equal((await schedule(alice, yesterday, habit)).response.status, 200);
    day = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day;
    const habitToday = await setDone(alice, today, itemFor(day, habit).id, true);
    assert.equal(habitToday.data.wallet.daily, 8);
    const yesterdayDay = (await call(`/wf/api/life/day/${yesterday}`, { cookie: alice })).data.day;
    const habitYesterday = await setDone(alice, yesterday, itemFor(yesterdayDay, habit).id, true);
    assert.equal(habitYesterday.response.status, 200);
    assert.equal(habitYesterday.data.wallet.daily, 11);
    assert.equal(nodeById(habitYesterday.data.tree, habit).status, 'active');
    assert.equal(habitYesterday.data.day.earned.daily, 3);
    assert.equal(habitToday.data.day.earned.daily, 8);

    // 10. 每日固定：自动出现在清单里；当天移除只影响当天；关闭后不再自动出现
    const routineOn = await call(`/wf/api/life/nodes/${habit}`, { method: 'POST', cookie: alice, body: { isRoutine: true } });
    assert.equal(routineOn.response.status, 200);
    const tomorrowRoutine = (await call(`/wf/api/life/day/${tomorrow}`, { cookie: alice })).data.day;
    const routineItem = itemFor(tomorrowRoutine, habit);
    assert.ok(routineItem, 'routine task is materialized automatically');
    assert.equal(routineItem.source, 'routine');
    const removed = await call(`/wf/api/life/day/${tomorrow}/items/${routineItem.id}`, { method: 'DELETE', cookie: alice });
    assert.equal(removed.response.status, 200);
    assert.equal(itemFor(removed.data.day, habit), undefined);
    const dayAfter = dateOffset(2);
    assert.ok(itemFor((await call(`/wf/api/life/day/${dayAfter}`, { cookie: alice })).data.day, habit));
    const routineOff = await call(`/wf/api/life/nodes/${habit}`, { method: 'POST', cookie: alice, body: { isRoutine: false } });
    assert.equal(routineOff.response.status, 200);
    assert.equal(itemFor((await call(`/wf/api/life/day/${dayAfter}`, { cookie: alice })).data.day, habit), undefined);
    assert.ok(itemFor((await call(`/wf/api/life/day/${yesterday}`, { cookie: alice })).data.day, habit), 'history stays');

    // 已完成的清单项不能移出
    day = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day;
    const removeDone = await call(`/wf/api/life/day/${today}/items/${itemFor(day, chore).id}`, { method: 'DELETE', cookie: alice });
    assert.equal(removeDone.response.status, 409);

    // 已完成清单项显示的是实际入账积分，之后改了事情积分也不会变
    const repriced = await call(`/wf/api/life/nodes/${chore}`, { method: 'POST', cookie: alice, body: { points: 9 } });
    assert.equal(repriced.response.status, 200);
    day = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day;
    assert.equal(itemFor(day, chore).points, 9);
    assert.equal(itemFor(day, chore).earnedPoints, 5);

    // 11. 生命商店：三种积分与三种奖励互不通用
    const reward = async (body) => {
      const result = await call('/wf/api/life/rewards', { method: 'POST', cookie: alice, body });
      assert.equal(result.response.status, 200, `reward failed: ${JSON.stringify(result.data)}`);
      return result.data.id;
    };
    const mainReward = await reward({ track: 'main', title: '换一台新电脑', cost: 150, stock: 1 });
    const sideReward = await reward({ track: 'side', title: '买一支镜头', cost: 30 });
    const dailyReward = await reward({ track: 'daily', title: '喝一杯奶茶', cost: 10, stock: 0 });
    const sideBigReward = await reward({ track: 'side', title: '换一张演唱会门票', cost: 60 });
    const mainSecondReward = await reward({ track: 'main', title: '换一张人体工学椅', cost: 80 });

    const soldOut = await call(`/wf/api/life/rewards/${dailyReward}/redeem`, { method: 'POST', cookie: alice });
    assert.equal(soldOut.response.status, 409);
    assert.match(soldOut.data.error, /兑完/);

    const redeemedMain = await call(`/wf/api/life/rewards/${mainReward}/redeem`, { method: 'POST', cookie: alice });
    assert.equal(redeemedMain.response.status, 200);
    assert.deepEqual(redeemedMain.data.wallet, { main: 50, side: 40, daily: 11 });
    const mainSoldOut = await call(`/wf/api/life/rewards/${mainReward}/redeem`, { method: 'POST', cookie: alice });
    assert.equal(mainSoldOut.response.status, 409);
    const redeemedSide = await call(`/wf/api/life/rewards/${sideReward}/redeem`, { method: 'POST', cookie: alice });
    assert.deepEqual(redeemedSide.data.wallet, { main: 50, side: 10, daily: 11 });

    // 三种积分互不通用：支线只有 10 分时，主线 50 分加日常 11 分也换不了 60 分的支线奖励
    const sideShort = await call(`/wf/api/life/rewards/${sideBigReward}/redeem`, { method: 'POST', cookie: alice });
    assert.equal(sideShort.response.status, 409);
    assert.match(sideShort.data.error, /支线积分不足/);
    const mainShort = await call(`/wf/api/life/rewards/${mainSecondReward}/redeem`, { method: 'POST', cookie: alice });
    assert.equal(mainShort.response.status, 409);
    assert.match(mainShort.data.error, /主线积分不足/);
    const dailyShort = await call(`/wf/api/life/rewards/${dailyReward}/redeem`, { method: 'POST', cookie: alice });
    assert.equal(dailyShort.response.status, 409);

    // 当天获得只统计赚到的积分，兑换支出不扣减
    const earnedToday = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day.earned;
    assert.deepEqual(earnedToday, { main: 200, side: 40, daily: 8 });

    let shop = (await call('/wf/api/life/shop', { cookie: alice })).data;
    assert.equal(shop.rewards.length, 5);
    assert.deepEqual(shop.rewards.map((item) => item.track), ['main', 'main', 'side', 'side', 'daily']);
    assert.equal(shop.rewards.find((item) => item.id === mainReward).stock, 0);
    assert.equal(shop.rewards.find((item) => item.id === sideReward).stock, null);
    assert.equal(shop.redemptions.length, 2);
    assert.equal(shop.ledger[0].reason, 'redeem');
    assert.equal(shop.ledger[0].delta, -30);

    const redemptionId = shop.redemptions[0].id;
    const fulfilled = await call(`/wf/api/life/redemptions/${redemptionId}/fulfill`, { method: 'POST', cookie: alice, body: { fulfilled: true } });
    assert.equal(fulfilled.response.status, 200);
    shop = (await call('/wf/api/life/shop', { cookie: alice })).data;
    assert.ok(shop.redemptions.find((item) => item.id === redemptionId).fulfilledAt);

    // 奖励所属轨道不可更改
    const retarget = await call(`/wf/api/life/rewards/${mainReward}`, { method: 'POST', cookie: alice, body: { track: 'daily' } });
    assert.equal(retarget.response.status, 200);
    shop = (await call('/wf/api/life/shop', { cookie: alice })).data;
    assert.equal(shop.rewards.find((item) => item.id === mainReward).track, 'main');

    // 12. 数据隔离：其他用户看不到也改不了
    const bobTree = await treeOf(bob);
    assert.equal(bobTree.nodes.length, 0);
    const bobSteal = await call(`/wf/api/life/nodes/${sideTask}`, { method: 'POST', cookie: bob, body: { title: '改掉' } });
    assert.equal(bobSteal.response.status, 404);
    const bobRedeem = await call(`/wf/api/life/rewards/${sideReward}/redeem`, { method: 'POST', cookie: bob });
    assert.equal(bobRedeem.response.status, 404);
    const bobShop = (await call('/wf/api/life/shop', { cookie: bob })).data;
    assert.deepEqual(bobShop.wallet, { main: 0, side: 0, daily: 0 });

    // 13. 输入校验
    const badPoints = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { track: 'daily', kind: 'task', title: '离谱积分', points: -5 },
    });
    assert.equal(badPoints.response.status, 400);
    const emptyTitle = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { track: 'daily', kind: 'task', title: '   ' },
    });
    assert.equal(emptyTitle.response.status, 400);
    const badCost = await call('/wf/api/life/rewards', {
      method: 'POST', cookie: alice, body: { track: 'main', title: '零元奖励', cost: 0 },
    });
    assert.equal(badCost.response.status, 400);
    const badDate = await call('/wf/api/life/day/2026-13-45', { cookie: alice });
    assert.equal(badDate.response.status, 400);

    // 14. 层级上限（主线与支线的目标树）
    const deepRoot = await createNode(alice, { track: 'side', kind: 'goal', title: '层级测试' });
    let parentId = deepRoot;
    for (let depth = 1; depth <= 9; depth += 1) {
      parentId = await createNode(alice, { parentId, kind: 'goal', title: `第 ${depth} 层` });
    }
    const tooDeep = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { parentId, kind: 'task', title: '第 11 层' },
    });
    assert.equal(tooDeep.response.status, 409);

    // 15. 删除节点：子树与清单级联删除，积分流水保留标题
    const beforeDelete = (await call('/wf/api/life/shop', { cookie: alice })).data.wallet;
    const deleted = await call(`/wf/api/life/nodes/${sideRoot}`, { method: 'DELETE', cookie: alice });
    assert.equal(deleted.response.status, 200);
    tree = await treeOf(alice);
    assert.equal(nodeById(tree, sideRoot), undefined);
    assert.equal(nodeById(tree, sideTask), undefined);
    const afterDelete = (await call('/wf/api/life/shop', { cookie: alice })).data;
    assert.deepEqual(afterDelete.wallet, beforeDelete);
    assert.ok(afterDelete.ledger.some((entry) => entry.title === '拍一组夜景' && entry.delta === 40));

    // 16. 旧版 PACA 接口继续可用（已安装的安卓客户端）
    const legacy = await call(`/wf/api/paca/days/${today}`, { cookie: alice });
    assert.equal(legacy.response.status, 200);
    assert.ok(legacy.data.day);

    console.log('life progress test passed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
