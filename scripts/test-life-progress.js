'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');
const { createAIProvider } = require('../aliyun-backend/ai-provider');
const { beijingDateKey, formatBeijingTime, MAX_LIFE_DAY_ITEMS } = require('../aliyun-backend/wf-shared');

async function listen(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
    server.on('error', reject);
  });
}

async function req(baseUrl, urlPath, { method = 'GET', body, cookie, headers: extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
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

  const homeOverview = async cookie => {
    const result = await call('/wf/api/auth/me?overview=1', { cookie });
    assert.equal(result.response.status, 200);
    assert.match(result.response.headers.get('cache-control'), /no-store/);
    return result.data.overview;
  };
  const counts = day => ({ total: day.items.length, done: day.items.filter(item => item.doneAt).length });

  try {
    assert.equal(await homeOverview(), undefined);
    // 未登录一律拒绝
    for (const urlPath of ['/wf/api/life/tree', `/wf/api/life/day/${today}`, '/wf/api/life/shop', '/wf/api/life/shop/history?kind=ledger']) {
      const anonymous = await call(urlPath);
      assert.equal(anonymous.response.status, 401, `${urlPath} must require login`);
    }
    const anonymousDaily = await call(`/wf/api/life/day/${today}/daily`, { method: 'POST', body: { title: '未登录' } });
    assert.equal(anonymousDaily.response.status, 401);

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
    const editMainKind = await call(`/wf/api/life/nodes/${mainRoot}`, {
      method: 'POST', cookie: alice, body: { kind: 'task' },
    });
    assert.equal(editMainKind.response.status, 409, '编辑还没有子项的主线也要保留目标类型');
    assert.equal(nodeById(await treeOf(alice), mainRoot).kind, 'goal');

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
    // 日常只在每天的清单里新建：通用建节点接口不接受日常
    const dailyGoal = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { track: 'daily', kind: 'goal', title: '日常目标' },
    });
    assert.equal(dailyGoal.response.status, 409);
    const dailyTask = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { track: 'daily', kind: 'task', title: '日常事情' },
    });
    assert.equal(dailyTask.response.status, 409);
    const createDaily = async (date, body) => {
      const result = await call(`/wf/api/life/day/${date}/daily`, { method: 'POST', cookie: alice, body });
      assert.equal(result.response.status, 200, `create daily failed: ${JSON.stringify(result.data)}`);
      return result.data.id;
    };
    const chore = await createDaily(today, { title: '整理房间', points: 5 });
    // 即便修改发生在同一秒，也不能用旧版本覆盖或删除已变化的任务。
    {
      const exercise = await createDaily(today, { title: '跑步 2 公里', description: '下午', points: 2 });
      const exercisePath = `/wf/api/life/nodes/${exercise}`;
      const exerciseItem = async () => itemFor((await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day, exercise);
      const editExercise = (ifVersion, fields, method = 'POST') =>
        call(exercisePath, { method, cookie: alice, body: { ifVersion, ...fields } });
      const original = await exerciseItem();
      assert.ok(original.version);
      assert.equal((await editExercise(original.version, { title: '跑步 3 公里' })).response.status, 200);
      const changed = await editExercise(original.version, { description: '晚上' });
      assert.equal(changed.response.status, 409);
      assert.equal(changed.data.code, 'NODE_CHANGED');
      assert.equal(changed.data.current.title, '跑步 3 公里');
      assert.equal(changed.data.current.description, '下午');
      assert.equal((await editExercise(original.version, {}, 'DELETE')).response.status, 409);
      assert.equal((await editExercise(changed.data.current.version, { description: '晚上' })).response.status, 200);
      const merged = await exerciseItem();
      assert.equal(merged.title, '跑步 3 公里');
      assert.equal(merged.description, '晚上');
      assert.equal((await editExercise(merged.version, {}, 'DELETE')).response.status, 200);
    }
    const habit = await createDaily(today, { title: '背 20 个单词', points: 3, repeat: 'daily' });
    // 日常没有目标，也不能改成目标或再往下拆
    const choreToGoal = await call(`/wf/api/life/nodes/${chore}`, { method: 'POST', cookie: alice, body: { kind: 'goal' } });
    assert.equal(choreToGoal.response.status, 409);
    const underChore = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { parentId: chore, kind: 'task', title: '更细的一步' },
    });
    assert.equal(underChore.response.status, 409);
    // 日常不进目标树
    tree = await treeOf(alice);
    assert.equal(nodeById(tree, chore), undefined);
    assert.equal(nodeById(tree, habit), undefined);

    // 阶段目标下的每日重复事情不会自动让阶段目标变成可领取
    const repeatStage = await createNode(alice, { track: 'side', kind: 'goal', title: '每日训练阶段', points: 0 });
    const repeatStageTask = await createNode(alice, {
      parentId: repeatStage, kind: 'task', title: '每日拉伸', points: 2, repeat: 'daily', isRoutine: false,
    });
    tree = await treeOf(alice);
    assert.equal(nodeById(tree, repeatStageTask).repeat, 'daily');
    assert.equal(nodeById(tree, repeatStage).readyToClaim, false);
    assert.equal(nodeById(tree, repeatStage).canComplete, false);
    assert.equal(nodeById(tree, repeatStage).repeatOnly, true);
    assert.equal(nodeById(tree, repeatStage).pendingCount, 0, 'daily repeats remain non-blocking');
    const repeatStageComplete = await call(`/wf/api/life/nodes/${repeatStage}/complete`, {
      method: 'POST', cookie: alice,
    });
    assert.equal(repeatStageComplete.response.status, 409);
    const repeatStageOnce = await createNode(alice, {
      parentId: repeatStage, kind: 'task', title: '完成一次训练计划', points: 0,
    });
    assert.equal((await call(`/wf/api/life/nodes/${repeatStageOnce}/complete`, {
      method: 'POST', cookie: alice,
    })).response.status, 200);
    tree = await treeOf(alice);
    assert.equal(nodeById(tree, repeatStageTask).status, 'active', 'daily repeat remains available');
    assert.equal(nodeById(tree, repeatStage).readyToClaim, true, 'completed non-repeat work makes the stage claimable');
    assert.equal(nodeById(tree, repeatStage).repeatOnly, false);
    const completeRepeatStage = await call(`/wf/api/life/nodes/${repeatStage}/complete`, {
      method: 'POST', cookie: alice,
    });
    assert.equal(completeRepeatStage.response.status, 200, 'one-time completion restores manual stage completion');
    assert.equal(completeRepeatStage.data.awarded, null, 'zero-point goal does not change the wallet');

    const nestedRepeatStage = await createNode(alice, { track: 'side', kind: 'goal', title: '嵌套重复阶段', points: 0 });
    const nestedRepeatChild = await createNode(alice, {
      parentId: nestedRepeatStage, kind: 'goal', title: '重复习惯子目标', points: 0,
    });
    await createNode(alice, {
      parentId: nestedRepeatChild, kind: 'task', title: '每日冥想', points: 0, repeat: 'daily', isRoutine: false,
    });
    tree = await treeOf(alice);
    assert.equal(nodeById(tree, nestedRepeatChild).repeatOnly, true, 'a nested stage with only a habit waits for a one-time item');
    assert.equal(nodeById(tree, nestedRepeatStage).pendingCount, 1, 'parent must wait for unfinished child stage');
    assert.equal(nodeById(tree, nestedRepeatStage).repeatOnly, false);
    assert.equal(nodeById(tree, nestedRepeatChild).readyToClaim, false);
    assert.equal((await call(`/wf/api/life/nodes/${nestedRepeatChild}/complete`, {
      method: 'POST', cookie: alice,
    })).response.status, 409, 'nested repeat-only stage is also blocked server-side');
    const mixedStage = await createNode(alice, { track: 'side', kind: 'goal', title: '验收阶段', points: 0 });
    for (const title of ['晨读', '摘录']) {
      await createNode(alice, { parentId: mixedStage, kind: 'task', title, repeat: 'daily', isRoutine: false, points: 0 });
    }
    const finishStage = id => call(`/wf/api/life/nodes/${id}/complete`, { method: 'POST', cookie: alice });
    assert.equal((await finishStage(mixedStage)).response.status, 409, 'two daily tasks alone cannot finish a stage');
    const checkpoint = await createNode(alice, { parentId: mixedStage, kind: 'goal', title: '手动检查', points: 0 });
    assert.equal((await finishStage(mixedStage)).response.status, 409, 'unfinished subgoal blocks its parent');
    const completed = await finishStage(checkpoint);
    assert.equal(completed.response.status, 200, 'empty checkpoint can be completed by hand');
    const parent = nodeById(completed.data.tree, mixedStage);
    assert.equal(parent.readyToClaim, true, 'a completed subgoal counts alongside habits');
    assert.equal(parent.repeatChildCount, 2);
    assert.equal(parent.repeatOnly, false);
    assert.equal((await finishStage(mixedStage)).response.status, 200);

    // 4. 每日清单：规划与执行分离（目标里新建的事情默认不塞进今天，需主动排期或显式传 planDate）；只能排具体事情，且不能重复
    const goalScheduled = await schedule(alice, today, career);
    assert.equal(goalScheduled.response.status, 409);

    let day = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day;
    assert.deepEqual(day.items.map((item) => item.track), ['daily', 'daily'], '目标里新建的事情默认留在目标池，不自动塞入今天');
    const fullSchedule = await schedule(alice, today, readTask);
    assert.equal(fullSchedule.response.status, 200);
    assert.ok(fullSchedule.data.tree.nodes.length, '默认保留原客户端所需的完整目标树');
    const dayOnly = await call(`/wf/api/life/day/${today}/items`, {
      method: 'POST', cookie: alice, body: { nodeId: exercise, includeTree: false },
    });
    assert.equal(dayOnly.response.status, 200);
    assert.equal(dayOnly.data.tree, undefined, '只排期无需回传整棵目标树');
    assert.ok(itemFor(dayOnly.data.day, exercise));
    assert.equal((await schedule(alice, today, sideTask)).response.status, 200);
    day = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day;
    assert.deepEqual(day.items.map((item) => item.track), ['main', 'main', 'side', 'daily', 'daily'], '主动排入后按轨道出现在当天清单');
    const readItem = itemFor(day, readTask);
    assert.deepEqual(readItem.path, ['我的人生主线', '事业分支', '考研子分支']);
    assert.equal(day.summary.main.total, 2);
    assert.equal((await schedule(alice, today, readTask)).response.status, 409, '已在当天清单里');
    assert.equal((await schedule(alice, tomorrow, readTask)).response.status, 200);
    assert.equal((await schedule(alice, today, chore)).response.status, 409, '日常不能从目标树排入清单');
    const tomorrowUnscheduled = (await call(`/wf/api/life/day/${tomorrow}`, { cookie: alice })).data.day;
    assert.equal(itemFor(tomorrowUnscheduled, exercise), undefined, '不会提前堆到未来的日期');
    assert.equal(itemFor(tomorrowUnscheduled, sideTask), undefined);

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

    // 9. 每天重复的日常：新建当天就在清单里，之后每天自动出现；只在当天出现的日常不带到第二天
    day = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day;
    assert.equal(itemFor(day, habit).source, 'routine');
    const habitToday = await setDone(alice, today, itemFor(day, habit).id, true);
    assert.equal(habitToday.data.wallet.daily, 8);
    assert.equal(habitToday.data.day.earned.daily, 8);
    const tomorrowDay = (await call(`/wf/api/life/day/${tomorrow}`, { cookie: alice })).data.day;
    assert.ok(itemFor(tomorrowDay, habit), '每天重复的日常第二天自动出现');
    assert.equal(itemFor(tomorrowDay, habit).source, 'routine');
    assert.equal(itemFor(tomorrowDay, chore), undefined, '只在今天出现的日常不会带到第二天');
    assert.equal(itemFor((await call(`/wf/api/life/day/${yesterday}`, { cookie: alice })).data.day, habit), undefined, '不会补到加入之前的日子');

    // 10. 主线 / 支线的每日固定：自动出现在清单里；当天移除只影响当天；关闭后不再自动出现
    const sideHabit = await createNode(alice, { parentId: sideRoot, kind: 'task', title: '每天读十页', points: 2, repeat: 'daily' });
    assert.equal(itemFor((await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day, sideHabit), undefined, '非每日固定任务默认不自动塞入今天');
    assert.equal((await schedule(alice, today, sideHabit)).response.status, 200);
    const routineOn = await call(`/wf/api/life/nodes/${sideHabit}`, { method: 'POST', cookie: alice, body: { isRoutine: true } });
    assert.equal(routineOn.response.status, 200);
    const tomorrowRoutine = (await call(`/wf/api/life/day/${tomorrow}`, { cookie: alice })).data.day;
    const routineItem = itemFor(tomorrowRoutine, sideHabit);
    assert.ok(routineItem, 'routine task is materialized automatically');
    assert.equal(routineItem.source, 'routine');
    const removed = await call(`/wf/api/life/day/${tomorrow}/items/${routineItem.id}`, { method: 'DELETE', cookie: alice });
    assert.equal(removed.response.status, 200);
    assert.equal(itemFor(removed.data.day, sideHabit), undefined);
    // A skipped routine keeps its row. Restoring it must still respect the same capacity as adding.
    const capacityOwner = db.prepare('SELECT owner_id AS id FROM life_nodes WHERE id = ?').get(sideHabit).id;
    const fillNode = db.prepare(`INSERT INTO life_nodes (id, owner_id, track, kind, title, created_at, updated_at)
      VALUES (?, ?, 'daily', 'task', '容量测试', datetime('now'), datetime('now'))`);
    const fillItem = db.prepare(`INSERT INTO life_day_items (id, owner_id, node_id, plan_date, source, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'manual', datetime('now'), datetime('now'))`);
    const fixtureIds = [];
    db.transaction(() => {
      for (let i = removed.data.day.items.length; i < MAX_LIFE_DAY_ITEMS; i++) {
        const id = 'slot-test-' + i;
        fillNode.run(id, capacityOwner);
        fillItem.run(id, capacityOwner, id, tomorrow);
        fixtureIds.push(id);
      }
    })();
    const overCap = await schedule(alice, tomorrow, sideHabit);
    assert.equal(overCap.response.status, 409);
    assert.match(overCap.data.error, /最多安排/);
    const removeFixture = db.prepare('DELETE FROM life_nodes WHERE id = ?');
    for (const id of fixtureIds) removeFixture.run(id);
    const restored = await schedule(alice, tomorrow, sideHabit);
    assert.equal(itemFor(restored.data.day, sideHabit).id, routineItem.id);
    await call(`/wf/api/life/day/${tomorrow}/items/${routineItem.id}`, { method: 'DELETE', cookie: alice });
    const dayAfter = dateOffset(2);
    assert.ok(itemFor((await call(`/wf/api/life/day/${dayAfter}`, { cookie: alice })).data.day, sideHabit));
    const routineOff = await call(`/wf/api/life/nodes/${sideHabit}`, { method: 'POST', cookie: alice, body: { isRoutine: false } });
    assert.equal(routineOff.response.status, 200);
    assert.equal(itemFor((await call(`/wf/api/life/day/${dayAfter}`, { cookie: alice })).data.day, sideHabit), undefined);
    assert.ok(itemFor((await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day, sideHabit), '今天排好的记录保留');

    // 已经产生重复完成记录的事情不能改成仅一次，避免撤销时抹掉历史积分或再次完成触发重复入账
    const repeatHistory = await createNode(alice, { parentId: sideRoot, kind: 'task', title: '有历史的每日事情', points: 2, repeat: 'daily', planDate: today });
    day = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day;
    assert.equal((await setDone(alice, today, itemFor(day, repeatHistory).id, true)).response.status, 200);
    const repeatToOnce = await call(`/wf/api/life/nodes/${repeatHistory}`, { method: 'POST', cookie: alice, body: { repeat: 'once' } });
    assert.equal(repeatToOnce.response.status, 409);
    assert.equal(nodeById(await treeOf(alice), repeatHistory).repeat, 'daily');
    const undoRepeat = await setDone(alice, today, itemFor(day, repeatHistory).id, false);
    assert.equal(undoRepeat.data.wallet.side, 40, '撤销重复事情只收回本次 2 分');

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
    assert.equal(itemFor(day, chore).status, 'completed');

    // 日常的移出：只属于这一天的日常移出即删除；每天重复的日常移出只跳过当天
    const oneOff = await createDaily(today, { title: '取快递', points: 2 });
    day = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day;
    const removedOneOff = await call(`/wf/api/life/day/${today}/items/${itemFor(day, oneOff).id}`, { method: 'DELETE', cookie: alice });
    assert.equal(removedOneOff.response.status, 200);
    assert.equal(itemFor(removedOneOff.data.day, oneOff), undefined);
    const oneOffGone = await call(`/wf/api/life/nodes/${oneOff}`, { method: 'POST', cookie: alice, body: { title: '改掉' } });
    assert.equal(oneOffGone.response.status, 404, '移出后这件事已被删除');
    const tomorrowForSkip = (await call(`/wf/api/life/day/${tomorrow}`, { cookie: alice })).data.day;
    const skipped = await call(`/wf/api/life/day/${tomorrow}/items/${itemFor(tomorrowForSkip, habit).id}`, { method: 'DELETE', cookie: alice });
    assert.equal(skipped.response.status, 200);
    assert.equal(itemFor(skipped.data.day, habit), undefined, '当天跳过');
    assert.ok(itemFor((await call(`/wf/api/life/day/${dateOffset(2)}`, { cookie: alice })).data.day, habit), '后续日期仍自动出现');

    // 日常改成每天重复：从它最早出现的那天起每天自动进清单；改回仅一次则保留今天、清掉明天起没做的
    const plant = await createDaily(today, { title: '浇花', points: 4 });
    const toRoutine = await call(`/wf/api/life/nodes/${plant}`, { method: 'POST', cookie: alice, body: { repeat: 'daily' } });
    assert.equal(toRoutine.response.status, 200);
    assert.ok(itemFor((await call(`/wf/api/life/day/${tomorrow}`, { cookie: alice })).data.day, plant));
    const toOnce = await call(`/wf/api/life/nodes/${plant}`, { method: 'POST', cookie: alice, body: { repeat: 'once' } });
    assert.equal(toOnce.response.status, 200);
    assert.ok(itemFor((await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day, plant), '今天这一次保留');
    assert.equal(itemFor((await call(`/wf/api/life/day/${tomorrow}`, { cookie: alice })).data.day, plant), undefined);
    // 日常不看「每天自动加入清单」开关
    const ignoreRoutine = await call(`/wf/api/life/nodes/${plant}`, { method: 'POST', cookie: alice, body: { isRoutine: true } });
    assert.equal(ignoreRoutine.response.status, 200);
    assert.equal(itemFor((await call(`/wf/api/life/day/${tomorrow}`, { cookie: alice })).data.day, plant), undefined);

    // 日常改成仅一次时保留正在编辑的那一天。旧客户端未传日期时也不能丢掉未来排期。
    const itemOn = async (cookie, date, id) => itemFor((await call(`/wf/api/life/day/${date}`, { cookie })).data.day, id);
    const makeOnce = (id, planDate) => call(`/wf/api/life/nodes/${id}`, {
      method: 'POST', cookie: alice, body: { repeat: 'once', planDate },
    });
    const futureDaily = await createDaily(tomorrow, { title: '提前安排', repeat: 'daily' });
    const selectedOccurrence = await itemOn(alice, dayAfter, futureDaily);
    assert.equal((await makeOnce(futureDaily, today)).response.status, 409, '不能丢失其他日期的排期');
    assert.equal((await makeOnce(futureDaily, dayAfter)).response.status, 200);
    assert.equal(await itemOn(alice, tomorrow, futureDaily), undefined);
    const onlyOccurrence = await itemOn(alice, dayAfter, futureDaily);
    assert.equal(onlyOccurrence.id, selectedOccurrence.id);
    assert.equal(onlyOccurrence.source, 'manual');
    assert.equal(onlyOccurrence.repeat, 'once');
    const repeatAgain = await call(`/wf/api/life/nodes/${futureDaily}`, {
      method: 'POST', cookie: alice, body: { repeat: 'daily', isRoutine: true },
    });
    assert.equal(repeatAgain.response.status, 200);
    assert.equal(await itemOn(alice, today, futureDaily), undefined, '重新开启重复时不能提前开始');
    assert.equal(await itemOn(alice, tomorrow, futureDaily), undefined);
    const legacyDaily = await createDaily(tomorrow, { title: '明日一次', repeat: 'daily' });
    await itemOn(alice, dayAfter, legacyDaily);
    assert.equal((await makeOnce(legacyDaily)).response.status, 200);
    assert.equal((await itemOn(alice, tomorrow, legacyDaily)).repeat, 'once');
    assert.equal(await itemOn(alice, dayAfter, legacyDaily), undefined);
    const zeroDaily = await createDaily(today, { title: '不计分的习惯', repeat: 'daily', points: 0 });
    const zeroDone = await setDone(alice, today, (await itemOn(alice, today, zeroDaily)).id, true);
    assert.equal(zeroDone.data.awarded, null);
    assert.equal((await makeOnce(zeroDaily, today)).response.status, 409);
    assert.ok((await itemOn(alice, today, zeroDaily)).doneAt);
    const skippedToday = await createDaily(today, { title: '今日跳过', repeat: 'daily' });
    const hiddenItem = await itemOn(alice, today, skippedToday);
    assert.equal((await call(`/wf/api/life/day/${today}/items/${hiddenItem.id}`, { method: 'DELETE', cookie: alice })).response.status, 200);
    assert.equal((await setDone(alice, today, hiddenItem.id, true)).response.status, 404, '旧清单不能再勾选已跳过的事情');

    const afterSkip = (await call(`/wf/api/life/day/${today}`, { cookie: alice })).data.day;
    assert.deepEqual((await homeOverview(alice)).day, counts(afterSkip), '首页排除跳过的重复项，保留零分完成项');
    const bobHome = await homeOverview(bob);
    assert.equal(bobHome.date, today);
    assert.equal(bobHome.todayWords, 0);
    assert.deepEqual(bobHome.day, { total: 0, done: 0 });
    // 练笔工坊概览为纯增量字段：首页进度原有字段不变。
    assert.deepEqual(bobHome.practice, { todayCompletedCount: 0, todayDailyTotal: 3, inkBalance: 0 });

    // 11. 生命商店：三种积分与三种奖励互不通用
    const reward = async (body) => {
      const result = await call('/wf/api/life/rewards', { method: 'POST', cookie: alice, body });
      assert.equal(result.response.status, 200, `reward failed: ${JSON.stringify(result.data)}`);
      return result.data.id;
    };
    const mainReward = await reward({ track: 'main', title: '换一台新电脑', cost: 150, stock: 1 });
    const sideReward = await reward({ track: 'side', title: '买一支镜头', cost: 30 });
    const dailyReward = await reward({ track: 'daily', title: '喝一杯奶茶', cost: 5, stock: 0 });
    const sideBigReward = await reward({ track: 'side', title: '换一张演唱会门票', cost: 60 });
    const mainSecondReward = await reward({ track: 'main', title: '换一张人体工学椅', cost: 80 });

    const soldOut = await call(`/wf/api/life/rewards/${dailyReward}/redeem`, { method: 'POST', cookie: alice });
    assert.equal(soldOut.response.status, 409);
    assert.match(soldOut.data.error, /兑完/);

    // Confirm only the fields shown to the owner. Legacy clients can still omit ifVersion.
    const snapshot = async id => (await call('/wf/api/life/shop', { cookie: alice }))
      .data.rewards.find(row => row.id === id);
    const initial = await snapshot(mainReward);
    assert.ok(initial.version);
    const rewardPath = `/wf/api/life/rewards/${mainReward}`;
    const updatePrice = await call(rewardPath, {
      method: 'POST', cookie: alice, body: { ifVersion: initial.version, cost: 175 },
    });
    assert.equal(updatePrice.response.status, 200);
    const changed = await snapshot(mainReward);
    assert.notEqual(changed.version, initial.version);
    for (const [path, method] of [[rewardPath + '/redeem', 'POST'], [rewardPath, 'POST'], [rewardPath, 'DELETE']]) {
      const body = { ifVersion: initial.version, stock: 12 };
      const stale = await call(path, { method, cookie: alice, body });
      assert.equal(stale.response.status, 409);
      assert.equal(stale.data.code, 'REWARD_CHANGED');
      assert.equal(stale.data.current.version, changed.version);
      assert.equal(stale.data.current.cost, 175);
      const other = await call(path, { method, cookie: bob, body });
      assert.equal(other.response.status, 404);
      assert.ok(!other.data.current);
    }
    assert.deepEqual(await snapshot(mainReward), changed);
    assert.equal((await call(rewardPath, { method: 'POST', cookie: alice,
      body: { ifVersion: changed.version, cost: 150 } })).response.status, 200);
    const lastUnit = { ifVersion: (await snapshot(mainReward)).version, requestKey: 'last-unit' };
    const redeemedMain = await call(rewardPath + '/redeem', { method: 'POST', cookie: alice, body: lastUnit });
    assert.equal(redeemedMain.response.status, 200);
    assert.deepEqual(redeemedMain.data.wallet, { main: 50, side: 40, daily: 8 });
    const confirmedAgain = await call(rewardPath + '/redeem', { method: 'POST', cookie: alice, body: lastUnit });
    assert.equal(confirmedAgain.data.replay, true);
    assert.equal(confirmedAgain.data.redemptionId, redeemedMain.data.redemptionId);
    assert.deepEqual(confirmedAgain.data.wallet, redeemedMain.data.wallet);
    assert.equal((await snapshot(mainReward)).stock, 0);
    const mainSoldOut = await call(`/wf/api/life/rewards/${mainReward}/redeem`, { method: 'POST', cookie: alice });
    assert.equal(mainSoldOut.response.status, 409);
    const redeemedSide = await call(`/wf/api/life/rewards/${sideReward}/redeem`, { method: 'POST', cookie: alice });
    assert.deepEqual(redeemedSide.data.wallet, { main: 50, side: 10, daily: 8 });

    // 三种积分互不通用：支线只有 10 分时，主线 50 分加日常 8 分也换不了 60 分的支线奖励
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

    // 兑换请求重放必须返回同一条记录，不能因商店刷新失败或网络重试而重复扣分
    const replayReward = await reward({ track: 'side', title: '幂等兑换测试', cost: 5, stock: 2 });
    const replayKey = 'life-redeem-replay-test';
    const replayOne = await call(`/wf/api/life/rewards/${replayReward}/redeem`, {
      method: 'POST', cookie: alice, headers: { 'Idempotency-Key': replayKey },
    });
    assert.equal(replayOne.response.status, 200);
    assert.equal(replayOne.data.replay, false);
    const replayTwo = await call(`/wf/api/life/rewards/${replayReward}/redeem`, {
      method: 'POST', cookie: alice, body: { requestKey: replayKey },
    });
    assert.equal(replayTwo.response.status, 200);
    assert.equal(replayTwo.data.replay, true);
    assert.equal(replayTwo.data.redemptionId, replayOne.data.redemptionId);
    assert.deepEqual(replayTwo.data.wallet, replayOne.data.wallet);
    shop = (await call('/wf/api/life/shop', { cookie: alice })).data;
    assert.equal(shop.redemptions.filter((item) => item.id === replayOne.data.redemptionId).length, 1);
    assert.equal(shop.rewards.find((item) => item.id === replayReward).stock, 1);
    assert.equal(shop.wallet.side, 5);
    const conflictingKey = await call(`/wf/api/life/rewards/${sideReward}/redeem`, {
      method: 'POST', cookie: alice, body: { requestKey: replayKey },
    });
    assert.equal(conflictingKey.response.status, 409);
    assert.match(conflictingKey.data.error, /已用于其他奖励/);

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
    const bobDaily = await call(`/wf/api/life/nodes/${chore}`, { method: 'POST', cookie: bob, body: { title: '改掉' } });
    assert.equal(bobDaily.response.status, 404);
    const bobShop = (await call('/wf/api/life/shop', { cookie: bob })).data;
    assert.deepEqual(bobShop.wallet, { main: 0, side: 0, daily: 0 });

    // 13. 输入校验
    const badPoints = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { track: 'side', kind: 'task', title: '离谱积分', points: -5 },
    });
    assert.equal(badPoints.response.status, 400);
    const emptyTitle = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: alice, body: { track: 'side', kind: 'task', title: '   ' },
    });
    assert.equal(emptyTitle.response.status, 400);
    const dailyBadPoints = await call(`/wf/api/life/day/${today}/daily`, {
      method: 'POST', cookie: alice, body: { title: '离谱积分', points: -5 },
    });
    assert.equal(dailyBadPoints.response.status, 400);
    const dailyEmptyTitle = await call(`/wf/api/life/day/${today}/daily`, {
      method: 'POST', cookie: alice, body: { title: '   ' },
    });
    assert.equal(dailyEmptyTitle.response.status, 400);
    const dailyBadDate = await call('/wf/api/life/day/2026-13-45/daily', {
      method: 'POST', cookie: alice, body: { title: '日期不对' },
    });
    assert.equal(dailyBadDate.response.status, 400);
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

    // 16. 任务树：任意位置插入、上移下移、套一层目标、事情自动进清单、没做完顺延
    await call('/wf/api/auth/register', { method: 'POST', body: { username: 'life_carol', password: 'password123' } });
    const carol = (await call('/wf/api/auth/login', { method: 'POST', body: { username: 'life_carol', password: 'password123' } })).cookie;
    const carolId = db.prepare("SELECT id FROM users WHERE username = 'life_carol'").get().id;
    const titlesUnder = async (parentId) =>
      (await treeOf(carol)).nodes
        .filter((node) => node.parentId === parentId)
        .sort((left, right) => left.sortOrder - right.sortOrder)
        .map((node) => node.title);

    const cRoot = await createNode(carol, { track: 'main', kind: 'goal', title: '主线', points: 100 });
    const cA = await createNode(carol, { parentId: cRoot, kind: 'goal', title: 'A', points: 10 });
    const cB = await createNode(carol, { parentId: cRoot, kind: 'goal', title: 'B', points: 10 });
    const cC = await createNode(carol, { parentId: cRoot, kind: 'goal', title: 'C', points: 10 });
    assert.deepEqual(await titlesUnder(cRoot), ['A', 'B', 'C']);

    // 上方插入 / 下方插入：位置跟着参照节点走，上级与轨道也跟它一致
    await createNode(carol, { beforeId: cB, kind: 'goal', title: 'B上' });
    assert.deepEqual(await titlesUnder(cRoot), ['A', 'B上', 'B', 'C']);
    const belowB = await createNode(carol, { afterId: cB, kind: 'goal', title: 'B下' });
    assert.deepEqual(await titlesUnder(cRoot), ['A', 'B上', 'B', 'B下', 'C']);
    const cTask = await createNode(carol, { afterId: belowB, kind: 'task', title: 'B下的事情', points: 5 });
    assert.deepEqual(await titlesUnder(cRoot), ['A', 'B上', 'B', 'B下', 'B下的事情', 'C']);
    let cTree = await treeOf(carol);
    assert.equal(nodeById(cTree, cTask).parentId, cRoot);
    assert.equal(nodeById(cTree, cTask).track, 'main');
    assert.equal(nodeById(cTree, cTask).depth, 1);

    const missingAnchor = await call('/wf/api/life/nodes', { method: 'POST', cookie: carol, body: { beforeId: 'nope', kind: 'goal', title: 'x' } });
    assert.equal(missingAnchor.response.status, 404);
    const bothAnchors = await call('/wf/api/life/nodes', { method: 'POST', cookie: carol, body: { beforeId: cB, afterId: cC, kind: 'goal', title: 'x' } });
    assert.equal(bothAnchors.response.status, 400);
    const rootSibling = await call('/wf/api/life/nodes', { method: 'POST', cookie: carol, body: { afterId: cRoot, kind: 'goal', title: '第二条主线' } });
    assert.equal(rootSibling.response.status, 409, '主线仍然只有一条');

    // 上移 / 下移
    const moveUp = await call(`/wf/api/life/nodes/${cC}/move`, { method: 'POST', cookie: carol, body: { direction: 'up' } });
    assert.equal(moveUp.response.status, 200);
    assert.equal(moveUp.data.moved, true);
    assert.deepEqual(await titlesUnder(cRoot), ['A', 'B上', 'B', 'B下', 'C', 'B下的事情']);
    const moveTop = await call(`/wf/api/life/nodes/${cA}/move`, { method: 'POST', cookie: carol, body: { direction: 'up' } });
    assert.equal(moveTop.data.moved, false, '已经在最上面');
    const badDirection = await call(`/wf/api/life/nodes/${cA}/move`, { method: 'POST', cookie: carol, body: { direction: 'left' } });
    assert.equal(badDirection.response.status, 400);

    // 套一层目标（由下到上）：新目标顶替原来的位置，原节点成为它的子项
    const wrapB = await call(`/wf/api/life/nodes/${cB}/wrap`, { method: 'POST', cookie: carol, body: { title: 'B 的上级', points: 20 } });
    assert.equal(wrapB.response.status, 200);
    const wrapperId = wrapB.data.id;
    cTree = await treeOf(carol);
    assert.equal(nodeById(cTree, wrapperId).parentId, cRoot);
    assert.equal(nodeById(cTree, wrapperId).kind, 'goal');
    assert.equal(nodeById(cTree, wrapperId).points, 20);
    assert.equal(nodeById(cTree, cB).parentId, wrapperId);
    assert.deepEqual(await titlesUnder(cRoot), ['A', 'B上', 'B 的上级', 'B下', 'C', 'B下的事情']);
    assert.deepEqual(await titlesUnder(wrapperId), ['B']);
    const wrapEmpty = await call(`/wf/api/life/nodes/${cA}/wrap`, { method: 'POST', cookie: carol, body: { title: '  ' } });
    assert.equal(wrapEmpty.response.status, 400);

    // 主线根套一层：仍然只有一条主线
    const wrapRoot = await call(`/wf/api/life/nodes/${cRoot}/wrap`, { method: 'POST', cookie: carol, body: { title: '更上层的主线' } });
    assert.equal(wrapRoot.response.status, 200);
    cTree = await treeOf(carol);
    const mainRoots = cTree.nodes.filter((node) => node.track === 'main' && !node.parentId);
    assert.equal(mainRoots.length, 1);
    assert.equal(mainRoots[0].title, '更上层的主线');
    assert.equal(nodeById(cTree, cRoot).parentId, wrapRoot.data.id);
    assert.equal(nodeById(cTree, cRoot).depth, 1);

    // 其他用户不能移动或套别人的节点
    const bobMove = await call(`/wf/api/life/nodes/${cB}/move`, { method: 'POST', cookie: bob, body: { direction: 'up' } });
    assert.equal(bobMove.response.status, 404);
    const bobWrap = await call(`/wf/api/life/nodes/${cB}/wrap`, { method: 'POST', cookie: bob, body: { title: 'x' } });
    assert.equal(bobWrap.response.status, 404);

    // 规划与执行分离：不传 planDate 时新建的事情留在目标池，主动排入才进入当天清单
    let cDay = (await call(`/wf/api/life/day/${today}`, { cookie: carol })).data.day;
    assert.equal(itemFor(cDay, cTask), undefined, '未指定日期时不自动塞入今天');
    assert.equal((await schedule(carol, today, cTask)).response.status, 200);
    cDay = (await call(`/wf/api/life/day/${today}`, { cookie: carol })).data.day;
    assert.ok(itemFor(cDay, cTask), '主动排入后进入今天的清单');
    assert.equal(itemFor(cDay, cTask).source, 'manual');
    assert.equal(itemFor(cDay, cTask).carriedFrom, null);
    assert.equal(itemFor((await call(`/wf/api/life/day/${tomorrow}`, { cookie: carol })).data.day, cTask), undefined);
    assert.equal(itemFor((await call(`/wf/api/life/day/${yesterday}`, { cookie: carol })).data.day, cTask), undefined);
    assert.equal((await schedule(carol, today, cTask)).response.status, 409, '已在当天清单里');

    // 新建时带「每天自动加入清单」：固定项随创建一起生效
    const cRoutine = await createNode(carol, { parentId: cA, kind: 'task', title: '每天读两页', points: 3, repeat: 'daily', isRoutine: true });
    cDay = (await call(`/wf/api/life/day/${today}`, { cookie: carol })).data.day;
    assert.equal(itemFor(cDay, cRoutine).source, 'routine');
    assert.ok(itemFor((await call(`/wf/api/life/day/${tomorrow}`, { cookie: carol })).data.day, cRoutine));

    // 从清单里新建事情：进当前查看的那一天
    const onTomorrow = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: carol, body: { parentId: cA, kind: 'task', title: '明天再做的', points: 4, planDate: tomorrow },
    });
    assert.equal(onTomorrow.response.status, 200);
    assert.equal(onTomorrow.data.scheduled, true);
    assert.equal(onTomorrow.data.planDate, tomorrow);
    assert.ok(itemFor((await call(`/wf/api/life/day/${tomorrow}`, { cookie: carol })).data.day, onTomorrow.data.id));
    assert.equal(itemFor((await call(`/wf/api/life/day/${today}`, { cookie: carol })).data.day, onTomorrow.data.id), undefined);
    const badPlanDate = await call('/wf/api/life/nodes', {
      method: 'POST', cookie: carol, body: { parentId: cA, kind: 'task', title: '日期不对', planDate: '2026-13-45' },
    });
    assert.equal(badPlanDate.response.status, 400);

    // 没做完顺延：把「B下的事情」的记录挪到昨天，今天继续出现
    db.prepare('UPDATE life_day_items SET plan_date = ? WHERE owner_id = ? AND node_id = ?').run(yesterday, carolId, cTask);
    cDay = (await call(`/wf/api/life/day/${today}`, { cookie: carol })).data.day;
    // 首页要覆盖未落库的每日项、顺延项，且不能像打开清单那样写入今日记录。
    db.prepare('DELETE FROM life_day_items WHERE owner_id = ? AND node_id = ? AND plan_date = ?').run(carolId, cRoutine, today);
    const itemCount = () => db.prepare('SELECT COUNT(*) AS n FROM life_day_items WHERE owner_id = ?').get(carolId).n;
    const beforeOverview = itemCount();
    assert.deepEqual((await homeOverview(carol)).day, counts(cDay));
    assert.equal(itemCount(), beforeOverview);
    cDay = (await call(`/wf/api/life/day/${today}`, { cookie: carol })).data.day;
    assert.equal(itemCount(), beforeOverview + 1);
    const carried = itemFor(cDay, cTask);
    assert.ok(carried, '昨天没做完的事情顺延到今天');
    assert.equal(carried.carriedFrom, yesterday);
    assert.equal(carried.doneAt, null);
    assert.equal(itemFor((await call(`/wf/api/life/day/${tomorrow}`, { cookie: carol })).data.day, cTask), undefined, '未来的日期不提前出现');
    assert.equal(itemFor((await call(`/wf/api/life/day/${yesterday}`, { cookie: carol })).data.day, cTask).carriedFrom, null);

    // 日常与每日固定项不参与顺延
    const cChore = await call(`/wf/api/life/day/${yesterday}/daily`, { method: 'POST', cookie: carol, body: { title: '昨天的日常', points: 2 } });
    assert.equal(cChore.response.status, 200);
    assert.equal(itemFor((await call(`/wf/api/life/day/${today}`, { cookie: carol })).data.day, cChore.data.id), undefined, '一次性日常不带到第二天');
    const wrapDaily = await call(`/wf/api/life/nodes/${cChore.data.id}/wrap`, { method: 'POST', cookie: carol, body: { title: 'x' } });
    assert.equal(wrapDaily.response.status, 409);

    // 在今天完成顺延过来的事情：记录挪到今天，积分记在今天
    const doneCarried = await setDone(carol, today, carried.id, true);
    assert.equal(doneCarried.response.status, 200);
    assert.deepEqual(doneCarried.data.awarded, { track: 'main', points: 5 });
    assert.ok(itemFor(doneCarried.data.day, cTask).doneAt);
    assert.deepEqual((await homeOverview(carol)).day, counts(doneCarried.data.day));
    assert.equal(itemFor(doneCarried.data.day, cTask).carriedFrom, null);
    assert.equal(nodeById(doneCarried.data.tree, cTask).status, 'completed');
    assert.equal(itemFor((await call(`/wf/api/life/day/${yesterday}`, { cookie: carol })).data.day, cTask), undefined, '原来的记录已挪到今天');
    const undoCarried = await setDone(carol, today, carried.id, false);
    assert.equal(undoCarried.response.status, 200);
    assert.equal(nodeById(undoCarried.data.tree, cTask).status, 'active');
    assert.equal(undoCarried.data.wallet.main, 0);

    // 移出顺延过来的事情：以后不再顺延，事情本身还在树里
    db.prepare('UPDATE life_day_items SET plan_date = ? WHERE owner_id = ? AND node_id = ?').run(yesterday, carolId, cTask);
    cDay = (await call(`/wf/api/life/day/${today}`, { cookie: carol })).data.day;
    const carriedAgain = itemFor(cDay, cTask);
    assert.ok(carriedAgain);
    const removeCarried = await call(`/wf/api/life/day/${today}/items/${carriedAgain.id}`, { method: 'DELETE', cookie: carol });
    assert.equal(removeCarried.response.status, 200);
    assert.equal(itemFor(removeCarried.data.day, cTask), undefined);
    assert.equal(itemFor((await call(`/wf/api/life/day/${yesterday}`, { cookie: carol })).data.day, cTask), undefined);
    assert.equal(nodeById(await treeOf(carol), cTask).status, 'active');

    // 未来的日期不能操作顺延过来的记录（上一条记录已被移出，先重新排进今天再挪到昨天）
    const reschedule = await schedule(carol, today, cTask);
    assert.equal(reschedule.response.status, 200, `reschedule failed: ${JSON.stringify(reschedule.data)}`);
    db.prepare('UPDATE life_day_items SET plan_date = ? WHERE owner_id = ? AND node_id = ?').run(yesterday, carolId, cTask);
    cDay = (await call(`/wf/api/life/day/${today}`, { cookie: carol })).data.day;
    const carriedThird = itemFor(cDay, cTask);
    assert.ok(carriedThird);
    const futureAct = await setDone(carol, tomorrow, carriedThird.id, true);
    assert.equal(futureAct.response.status, 404);

    // 17. 已获得积分：每个目标统计自己这棵子树里已完成的目标和事情实际入账的积分
    cTree = await treeOf(carol);
    for (const node of cTree.nodes) assert.equal(node.earnedPoints, 0, `${node.title} 还没有积分`);

    // 完成一件每天重复的事情：积分累计到它的每一个上级
    cDay = (await call(`/wf/api/life/day/${today}`, { cookie: carol })).data.day;
    const doneRoutine = await setDone(carol, today, itemFor(cDay, cRoutine).id, true);
    assert.deepEqual(doneRoutine.data.awarded, { track: 'main', points: 3 });
    cTree = doneRoutine.data.tree;
    assert.equal(nodeById(cTree, cRoutine).earnedPoints, 3);
    assert.equal(nodeById(cTree, cA).earnedPoints, 3);
    assert.equal(nodeById(cTree, cRoot).earnedPoints, 3);
    assert.equal(nodeById(cTree, wrapRoot.data.id).earnedPoints, 3);
    assert.equal(nodeById(cTree, cB).earnedPoints, 0, '别的分支不受影响');

    // 完成顺延过来的事情、叶子目标和它的上级：目标自己的积分和它下面已完成的子项都算
    const completeFromTree = () => call(`/wf/api/life/nodes/${cTask}/complete`, { method: 'POST', cookie: carol });
    const doneTask = await completeFromTree();
    assert.equal(doneTask.response.status, 200);
    cDay = (await call(`/wf/api/life/day/${today}`, { cookie: carol })).data.day;
    const completedFromTree = itemFor(cDay, cTask);
    assert.equal(completedFromTree?.id, carriedThird.id, '从树中完成顺延事情应保留当天的同一条清单记录');
    assert.ok(completedFromTree.doneAt);
    assert.equal(completedFromTree.earnedPoints, 5);
    assert.equal(completedFromTree.carriedFrom, null);
    assert.equal((await completeFromTree()).data.wallet.main, doneTask.data.wallet.main);
    const undoFromDay = await setDone(carol, today, carriedThird.id, false);
    assert.equal(undoFromDay.data.wallet.main, doneRoutine.data.wallet.main);
    assert.equal(nodeById(undoFromDay.data.tree, cTask).status, 'active');
    assert.equal((await setDone(carol, today, carriedThird.id, true)).data.wallet.main, doneTask.data.wallet.main);
    const doneLeafGoal = await call(`/wf/api/life/nodes/${cB}/complete`, { method: 'POST', cookie: carol });
    assert.equal(doneLeafGoal.response.status, 200);
    const doneWrapper = await call(`/wf/api/life/nodes/${wrapperId}/complete`, { method: 'POST', cookie: carol });
    assert.equal(doneWrapper.response.status, 200);
    cTree = doneWrapper.data.tree;
    assert.equal(nodeById(cTree, cTask).earnedPoints, 5);
    assert.equal(nodeById(cTree, cB).earnedPoints, 10);
    assert.equal(nodeById(cTree, wrapperId).earnedPoints, 30, '目标自己的 20 分 + 已完成子目标的 10 分');
    assert.equal(nodeById(cTree, cRoot).earnedPoints, 38, '3 + 5 + 30');
    assert.equal(nodeById(cTree, wrapRoot.data.id).earnedPoints, 38);

    // 撤销完成：积分同步收回
    const reopenWrapper = await call(`/wf/api/life/nodes/${wrapperId}/reopen`, { method: 'POST', cookie: carol });
    assert.equal(reopenWrapper.response.status, 200);
    cTree = reopenWrapper.data.tree;
    assert.equal(nodeById(cTree, wrapperId).earnedPoints, 10);
    assert.equal(nodeById(cTree, cRoot).earnedPoints, 18);

    // 每天重复的事情每完成一次算一次
    db.prepare(
      `INSERT INTO life_point_ledger (id, owner_id, track, delta, reason, node_id, title_snapshot, plan_date, created_at)
       VALUES (?, ?, 'main', 3, 'task', ?, '每天读两页', ?, ?)`
    ).run('life-test-ledger-extra', carolId, cRoutine, yesterday, formatBeijingTime(new Date()));
    cTree = await treeOf(carol);
    assert.equal(nodeById(cTree, cA).earnedPoints, 6);
    assert.equal(nodeById(cTree, cRoot).earnedPoints, 21);

    // 删除已完成的节点：钱包余额不变，但这条线不再统计它
    const walletBeforeDelete = (await call('/wf/api/life/shop', { cookie: carol })).data.wallet;
    const removedTask = await call(`/wf/api/life/nodes/${cTask}`, { method: 'DELETE', cookie: carol });
    assert.equal(removedTask.response.status, 200);
    assert.equal(nodeById(removedTask.data.tree, cRoot).earnedPoints, 16);
    assert.deepEqual((await call('/wf/api/life/shop', { cookie: carol })).data.wallet, walletBeforeDelete);

    // 网页任务列表会隐藏其他类型与完成状态，排序只交换相邻的可见项。
    const list = await createNode(carol, { track: 'side', kind: 'goal', title: '分组排序', isOngoing: true });
    const entry = (title, kind = 'task') => createNode(carol, { parentId: list, kind, title, points: 0 });
    const activeA = await entry('任务一');
    const goalA = await entry('目标一', 'goal');
    const finished = await entry('已完成项');
    const activeB = await entry('任务二');
    const goalB = await entry('目标二', 'goal');
    const activeC = await entry('任务三');
    assert.equal((await call(`/wf/api/life/nodes/${finished}/complete`, { method: 'POST', cookie: carol })).response.status, 200);
    const shift = (id, neighborId, direction = 'up') => call(`/wf/api/life/nodes/${id}/move`, {
      method: 'POST', cookie: carol, body: { direction, neighborId },
    });
    assert.equal((await shift(activeB, activeA)).data.moved, true);
    assert.deepEqual(await titlesUnder(list), ['任务二', '目标一', '已完成项', '任务一', '目标二', '任务三']);
    assert.equal((await shift(activeB, activeA)).response.status, 409, '相邻关系过期不能重复移动');
    assert.equal((await shift(activeC, activeB)).response.status, 409, '不能越过另一项待办');
    assert.equal((await shift(activeA, finished)).response.status, 409, '不能与已完成项交换');
    assert.equal((await shift(goalB, activeA)).response.status, 409, '不能跨任务与目标排序');
    assert.equal((await shift(goalB, cA)).response.status, 409, '不能越过父节点');
    assert.equal((await shift(activeB, '')).response.status, 400);
    assert.equal((await shift(goalA, goalB, 'down')).data.moved, true);
    assert.deepEqual(await titlesUnder(list), ['任务二', '目标二', '已完成项', '任务一', '目标一', '任务三']);

    // 把事情改为目标后，旧清单按钮不能绕过未完成的子项领取积分。
    const converted = await createNode(bob, { track: 'side', kind: 'task', title: '整理书房', points: 12, planDate: today });
    const original = itemFor((await call(`/wf/api/life/day/${today}`, { cookie: bob })).data.day, converted);
    assert.equal((await schedule(bob, tomorrow, converted)).response.status, 200);
    const convertedResult = await call(`/wf/api/life/nodes/${converted}`, { method: 'POST', cookie: bob, body: { kind: 'goal' } });
    assert.equal(convertedResult.response.status, 409, '已安排的事情不能转换为目标');
    assert.ok(itemFor((await call(`/wf/api/life/day/${today}`, { cookie: bob })).data.day, converted));
    assert.ok(itemFor((await call(`/wf/api/life/day/${tomorrow}`, { cookie: bob })).data.day, converted));
    assert.equal((await treeOf(bob)).wallet.side, 0);

    // 一次性事情排入多天后，从任一清单完成都只能收一次积分，树中撤销按原入账日撤分。
    const nodeAction = (id, action) => call(`/wf/api/life/nodes/${id}/${action}`, { method: 'POST', cookie: bob });
    assert.equal((await schedule(bob, yesterday, converted)).response.status, 200);
    const earlier = await itemOn(bob, yesterday, converted);
    assert.equal((await setDone(bob, yesterday, earlier.id, true)).data.wallet.side, 12);
    assert.equal((await setDone(bob, today, original.id, true)).response.status, 404);
    assert.equal((await nodeAction(converted, 'complete')).data.wallet.side, 12);
    assert.equal((await nodeAction(converted, 'reopen')).data.wallet.side, 0);
    assert.equal((await itemOn(bob, yesterday, converted)).doneAt, null);

    // 没有清单的事情、前一天完成的目标也能正确撤分并再次完成。
    assert.equal((await call(`/wf/api/life/day/${yesterday}/items/${earlier.id}`, { method: 'DELETE', cookie: bob })).response.status, 200);
    assert.equal((await nodeAction(converted, 'complete')).data.wallet.side, 12);
    assert.equal((await nodeAction(converted, 'reopen')).data.wallet.side, 0);
    assert.equal((await nodeAction(converted, 'complete')).data.wallet.side, 12);
    const oldGoal = await createNode(bob, { track: 'side', kind: 'goal', title: '昨天的目标', points: 7 });
    assert.equal((await nodeAction(oldGoal, 'complete')).data.wallet.side, 19);
    db.prepare('UPDATE life_nodes SET completed_at = ? WHERE id = ?').run(yesterday + ' 18:00:00', oldGoal);
    db.prepare('UPDATE life_point_ledger SET plan_date = ? WHERE node_id = ?').run(yesterday, oldGoal);
    assert.equal((await nodeAction(oldGoal, 'reopen')).data.wallet.side, 12);
    assert.equal((await nodeAction(oldGoal, 'complete')).data.wallet.side, 19);

    // 周一至周日按计划日统计实际入账；周边日期不生成日常，同名记录按账号隔离。
    const sample = '2021-01-01';
    const days = ['2020-12-27', '2020-12-28', sample, '2021-01-03', '2021-01-04'];
    const addSample = async (cookie, date, points) => {
      const response = await call(`/wf/api/life/day/${date}/daily`, {
        method: 'POST', cookie, body: { title: '跨年样本', points },
      });
      const row = response.data.day.items.find(item => item.title === '跨年样本');
      assert.equal((await setDone(cookie, date, row.id, true)).response.status, 200);
      return row;
    };
    for (const date of days) await addSample(bob, date, 3);
    await addSample(alice, sample, 80);
    const extra = await addSample(bob, '2021-01-02', 4);
    const sampleDay = async () => (await call(`/wf/api/life/day/${sample}`, { cookie: bob })).data.day;
    const countItems = () => db.prepare('SELECT count(*) AS n FROM life_day_items').get().n;
    const beforeWeek = countItems();
    const overview = await sampleDay();
    assert.equal(countItems(), beforeWeek);
    assert.deepEqual(overview.credits, [{ track: 'daily', title: '跨年样本', reason: 'task', delta: 3 }]);
    assert.equal(overview.week.reduce((sum, row) => sum + row.points, 0), 13);
    await setDone(bob, '2021-01-02', extra.id, false);
    assert.deepEqual((await sampleDay()).week, days.slice(1, 4).map(date => ({ date, points: 3 })));

    // 18. 改期、顺延天数、批量整理、昨日未完成单次日常与撤销恢复
    await call('/wf/api/auth/register', { method: 'POST', body: { username: 'life_dave', password: 'password123' } });
    const dave = (await call('/wf/api/auth/login', { method: 'POST', body: { username: 'life_dave', password: 'password123' } })).cookie;
    const daveId = db.prepare("SELECT id FROM users WHERE username = 'life_dave'").get().id;
    const twoDaysAgo = dateOffset(-2);
    const threeDaysAgo = dateOffset(-3);
    const dayAfterTomorrow = dateOffset(2);

    const dSide = await createNode(dave, { track: 'side', kind: 'goal', title: '改期测试支线', points: 50 });
    const dTaskA = await createNode(dave, { parentId: dSide, kind: 'task', title: '顺延三天任务', points: 10, planDate: threeDaysAgo });
    const dTaskB = await createNode(dave, { parentId: dSide, kind: 'task', title: '顺延一天任务', points: 15, planDate: yesterday });
    const dRoutine = await createNode(dave, { parentId: dSide, kind: 'task', title: '每天固定不可改期', points: 5, repeat: 'daily', isRoutine: true });
    const dDailyOnce = (await call(`/wf/api/life/day/${today}/daily`, { method: 'POST', cookie: dave, body: { title: '今天单次日常', points: 6 } })).data.id;
    const dDailyRepeat = (await call(`/wf/api/life/day/${today}/daily`, { method: 'POST', cookie: dave, body: { title: '每天重复日常', points: 4, repeat: 'daily' } })).data.id;

    // 制造昨日未完成单次日常、昨日已完成单次日常、前日单次日常（仅昨日未完成进入 yesterdayDaily）
    const yDaily1 = (await call(`/wf/api/life/day/${yesterday}/daily`, { method: 'POST', cookie: dave, body: { title: '昨日取快递', points: 5 } })).data.id;
    const yDaily2 = (await call(`/wf/api/life/day/${yesterday}/daily`, { method: 'POST', cookie: dave, body: { title: '昨日报销', points: 8 } })).data.id;
    const yDailyDone = (await call(`/wf/api/life/day/${yesterday}/daily`, { method: 'POST', cookie: dave, body: { title: '昨日已完成日常', points: 3 } })).data.id;
    await call(`/wf/api/life/day/${twoDaysAgo}/daily`, { method: 'POST', cookie: dave, body: { title: '前日单次日常', points: 2 } });
    const yDaySnapshot = (await call(`/wf/api/life/day/${yesterday}`, { cookie: dave })).data.day;
    await setDone(dave, yesterday, itemFor(yDaySnapshot, yDailyDone).id, true);

    const beforeTodayReadCount = db.prepare('SELECT COUNT(*) AS n FROM life_day_items WHERE owner_id = ?').get(daveId).n;
    let dToday = (await call(`/wf/api/life/day/${today}`, { cookie: dave })).data.day;
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM life_day_items WHERE owner_id = ?').get(daveId).n, beforeTodayReadCount, '读取昨日单次日常不触发额外写入');
    assert.equal(itemFor(dToday, dTaskA).carriedFrom, threeDaysAgo);
    assert.equal(itemFor(dToday, dTaskA).carriedDays, 3);
    assert.equal(itemFor(dToday, dTaskA).canReschedule, true);
    assert.equal(itemFor(dToday, dTaskB).carriedDays, 1);
    assert.equal(itemFor(dToday, dDailyOnce).canReschedule, true);
    assert.equal(itemFor(dToday, dRoutine).canReschedule, false);
    assert.equal(itemFor(dToday, dDailyRepeat).canReschedule, false);
    assert.deepEqual(dToday.yesterdayDaily.map((r) => r.title), ['昨日取快递', '昨日报销']);
    assert.deepEqual((await call(`/wf/api/life/day/${tomorrow}`, { cookie: dave })).data.day.yesterdayDaily, [], '非今日不返回昨日未完成日常');

    // 单条改期校验：拒绝早于今天、拒绝重复项、拒绝他人越权
    const dDailyOnceItem = itemFor(dToday, dDailyOnce);
    assert.equal((await call(`/wf/api/life/day/${today}/items/${dDailyOnceItem.id}/reschedule`, {
      method: 'POST', cookie: dave, body: { targetDate: yesterday },
    })).response.status, 400);
    assert.equal((await call(`/wf/api/life/day/${today}/items/${itemFor(dToday, dRoutine).id}/reschedule`, {
      method: 'POST', cookie: dave, body: { targetDate: tomorrow },
    })).response.status, 409);
    assert.equal((await call(`/wf/api/life/day/${today}/items/${itemFor(dToday, dDailyRepeat).id}/reschedule`, {
      method: 'POST', cookie: dave, body: { targetDate: tomorrow },
    })).response.status, 409);
    assert.equal((await call(`/wf/api/life/day/${today}/items/${dDailyOnceItem.id}/reschedule`, {
      method: 'POST', cookie: bob, body: { targetDate: tomorrow },
    })).response.status, 404);

    // 单次日常改期到明天并撤销
    const moveOnce = await call(`/wf/api/life/day/${today}/items/${dDailyOnceItem.id}/reschedule`, {
      method: 'POST', cookie: dave, body: { targetDate: tomorrow },
    });
    assert.equal(moveOnce.response.status, 200);
    assert.equal(moveOnce.data.moved, true);
    assert.equal(itemFor(moveOnce.data.day, dDailyOnce), undefined);
    assert.ok(itemFor((await call(`/wf/api/life/day/${tomorrow}`, { cookie: dave })).data.day, dDailyOnce));
    const undoOnce = await call(`/wf/api/life/day/${today}/items/reschedule-batch`, {
      method: 'POST', cookie: dave, body: { restore: moveOnce.data.undo },
    });
    assert.equal(undoOnce.response.status, 200);
    assert.ok(itemFor(undoOnce.data.day, dDailyOnce));
    assert.equal(itemFor((await call(`/wf/api/life/day/${tomorrow}`, { cookie: dave })).data.day, dDailyOnce), undefined);

    // 目标日已有同节点未完成排期时合并去重，且撤销可还原历史原日
    assert.equal((await schedule(dave, tomorrow, dTaskA)).response.status, 200);
    const taskAItem = itemFor((await call(`/wf/api/life/day/${today}`, { cookie: dave })).data.day, dTaskA);
    const mergedMove = await call(`/wf/api/life/day/${today}/items/${taskAItem.id}/reschedule`, {
      method: 'POST', cookie: dave, body: { targetDate: tomorrow },
    });
    assert.equal(mergedMove.response.status, 200);
    assert.equal(mergedMove.data.merged, true);
    assert.equal(itemFor(mergedMove.data.day, dTaskA), undefined);
    assert.ok(itemFor((await call(`/wf/api/life/day/${tomorrow}`, { cookie: dave })).data.day, dTaskA));
    const undoMerged = await call(`/wf/api/life/day/${today}/items/reschedule-batch`, {
      method: 'POST', cookie: dave, body: { restore: mergedMove.data.undo },
    });
    assert.equal(undoMerged.response.status, 200);
    assert.equal(itemFor(undoMerged.data.day, dTaskA).carriedFrom, threeDaysAgo);
    // 清理明天的预排期，准备测批量操作
    const tmrTaskA = itemFor((await call(`/wf/api/life/day/${tomorrow}`, { cookie: dave })).data.day, dTaskA);
    assert.equal((await call(`/wf/api/life/day/${tomorrow}/items/${tmrTaskA.id}`, { method: 'DELETE', cookie: dave })).response.status, 200);

    // 批量顺延改到今天 + 撤销恢复各自不同的历史原日期
    dToday = (await call(`/wf/api/life/day/${today}`, { cookie: dave })).data.day;
    const carriedIds = [itemFor(dToday, dTaskA).id, itemFor(dToday, dTaskB).id];
    const batchToday = await call(`/wf/api/life/day/${today}/items/reschedule-batch`, {
      method: 'POST', cookie: dave, body: { itemIds: carriedIds, targetDate: today, carriedOnly: true },
    });
    assert.equal(batchToday.response.status, 200);
    assert.equal(batchToday.data.movedCount, 2);
    assert.equal(itemFor(batchToday.data.day, dTaskA).carriedFrom, null);
    assert.equal(itemFor(batchToday.data.day, dTaskB).carriedFrom, null);
    const undoBatchToday = await call(`/wf/api/life/day/${today}/items/reschedule-batch`, {
      method: 'POST', cookie: dave, body: { restore: batchToday.data.undo },
    });
    assert.equal(undoBatchToday.response.status, 200);
    assert.equal(itemFor(undoBatchToday.data.day, dTaskA).carriedFrom, threeDaysAgo);
    assert.equal(itemFor(undoBatchToday.data.day, dTaskB).carriedFrom, yesterday);

    // 批量原子回滚：混入非顺延项时 carriedOnly=true 整体失败，不产生部分修改
    const mixedFail = await call(`/wf/api/life/day/${today}/items/reschedule-batch`, {
      method: 'POST', cookie: dave, body: { itemIds: [carriedIds[0], dDailyOnceItem.id], targetDate: dayAfterTomorrow, carriedOnly: true },
    });
    assert.equal(mixedFail.response.status, 409);
    assert.equal(itemFor((await call(`/wf/api/life/day/${today}`, { cookie: dave })).data.day, dTaskA).carriedFrom, threeDaysAgo, '失败事务不得部分迁移');

    // 昨日未完成单次日常：单条拉到今天 -> 撤销 -> 批量拉到今天 -> 撤销
    const yIds = dToday.yesterdayDaily.map((r) => r.id);
    const pullOne = await call(`/wf/api/life/day/${today}/items/${yIds[0]}/reschedule`, {
      method: 'POST', cookie: dave, body: { targetDate: today },
    });
    assert.equal(pullOne.response.status, 200);
    assert.ok(itemFor(pullOne.data.day, yDaily1));
    assert.equal(pullOne.data.day.yesterdayDaily.length, 1);
    assert.equal(itemFor((await call(`/wf/api/life/day/${yesterday}`, { cookie: dave })).data.day, yDaily1), undefined, '原昨日记录已直接迁移');
    const undoPullOne = await call(`/wf/api/life/day/${today}/items/reschedule-batch`, {
      method: 'POST', cookie: dave, body: { restore: pullOne.data.undo },
    });
    assert.equal(undoPullOne.response.status, 200);
    assert.equal(itemFor(undoPullOne.data.day, yDaily1), undefined);
    assert.equal(undoPullOne.data.day.yesterdayDaily.length, 2);

    const pullAll = await call(`/wf/api/life/day/${today}/items/reschedule-batch`, {
      method: 'POST', cookie: dave, body: { itemIds: yIds, targetDate: today },
    });
    assert.equal(pullAll.response.status, 200);
    assert.equal(pullAll.data.movedCount, 2);
    assert.equal(pullAll.data.day.yesterdayDaily.length, 0);
    assert.ok(itemFor(pullAll.data.day, yDaily1) && itemFor(pullAll.data.day, yDaily2));
    const undoPullAll = await call(`/wf/api/life/day/${today}/items/reschedule-batch`, {
      method: 'POST', cookie: dave, body: { restore: pullAll.data.undo },
    });
    assert.equal(undoPullAll.response.status, 200);
    assert.equal(undoPullAll.data.day.yesterdayDaily.length, 2);

    // 批量移出顺延：清单不再顺延，任务树节点保持 active
    const removeBatch = await call(`/wf/api/life/day/${today}/items/remove-batch`, {
      method: 'POST', cookie: dave, body: { itemIds: carriedIds, carriedOnly: true },
    });
    assert.equal(removeBatch.response.status, 200);
    assert.equal(removeBatch.data.removedCount, 2);
    assert.equal(itemFor(removeBatch.data.day, dTaskA), undefined);
    assert.equal(itemFor(removeBatch.data.day, dTaskB), undefined);
    assert.equal(nodeById(removeBatch.data.tree, dTaskA).status, 'active');
    assert.equal(nodeById(removeBatch.data.tree, dTaskB).status, 'active');

    // 19. 长期目标（无完成终点、层级约束、可重复持续计分、双向互转及旧库幂等迁移）
    // 19a. 旧库幂等迁移：无 is_ongoing 列的旧表执行两次 runMigrations 后保留既有目标为阶段目标（is_ongoing = 0）
    const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-life-legacy-'));
    const legacyDb = openDatabase(path.join(legacyDir, 'legacy.db'));
    try {
      const initSql = fs.readFileSync(path.resolve(__dirname, '../aliyun-backend/migrations/001_init.sql'), 'utf8');
      legacyDb.exec(initSql);
      legacyDb.exec(`
        INSERT INTO users (id, username, password_hash, role, created_at) VALUES ('u1', 'legacy_user', 'hash', 'user', '2026-01-01T00:00:00Z');
        CREATE TABLE life_nodes (
          id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, track TEXT NOT NULL, parent_id TEXT, kind TEXT NOT NULL,
          title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', points INTEGER NOT NULL DEFAULT 0,
          repeat_mode TEXT NOT NULL DEFAULT 'once', is_routine INTEGER NOT NULL DEFAULT 0, routine_from TEXT,
          status TEXT NOT NULL DEFAULT 'active', sort_order INTEGER NOT NULL DEFAULT 0, completed_at TEXT,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
          FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (parent_id) REFERENCES life_nodes(id) ON DELETE CASCADE
        );
        INSERT INTO life_nodes (id, owner_id, track, parent_id, kind, title, points, created_at, updated_at)
        VALUES ('g1', 'u1', 'main', NULL, 'goal', '旧版主线目标', 50, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      `);
      runMigrations(legacyDb);
      runMigrations(legacyDb);
      const cols = legacyDb.prepare('PRAGMA table_info(life_nodes)').all().map((c) => c.name);
      assert.ok(cols.includes('is_ongoing'), '旧库迁移应补齐 is_ongoing 列');
      const legacyRow = legacyDb.prepare("SELECT is_ongoing, points FROM life_nodes WHERE id = 'g1'").get();
      assert.equal(legacyRow.is_ongoing, 0);
      assert.equal(legacyRow.points, 50);
      assert.equal(legacyDb.pragma('quick_check', { simple: true }), 'ok');
    } finally {
      legacyDb.close();
      fs.rmSync(legacyDir, { recursive: true, force: true });
    }

    // 19b. 长期目标创建、持续累计积分、层级约束与编辑互转
    await call('/wf/api/auth/register', { method: 'POST', body: { username: 'life_erin', password: 'password123' } });
    const erin = (await call('/wf/api/auth/login', { method: 'POST', body: { username: 'life_erin', password: 'password123' } })).cookie;

    const eMain = await createNode(erin, { track: 'main', kind: 'goal', isOngoing: true, title: '终身成长', points: 99 });
    let eTree = await treeOf(erin);
    assert.equal(nodeById(eTree, eMain).isOngoing, true);
    assert.equal(nodeById(eTree, eMain).points, 0, '长期目标不设自身完成积分');
    assert.equal(nodeById(eTree, eMain).canComplete, false);
    assert.equal(nodeById(eTree, eMain).readyToClaim, false);
    assert.equal(nodeById(eTree, eMain).earnedPoints, 0);

    // 长期目标禁止完成与撤销完成
    assert.equal((await call(`/wf/api/life/nodes/${eMain}/complete`, { method: 'POST', cookie: erin })).response.status, 409);
    assert.equal((await call(`/wf/api/life/nodes/${eMain}/reopen`, { method: 'POST', cookie: erin })).response.status, 409);

    // 长期目标下可嵌套子长期目标、阶段目标与具体事情（子项默认积分应为 10，而非继承 0）
    const eHealth = await createNode(erin, { parentId: eMain, kind: 'goal', isOngoing: true, title: '身体健康' });
    const eMilestone = await createNode(erin, { parentId: eHealth, kind: 'goal', isOngoing: false, title: '跑完半马' });
    const eOnceTask = await createNode(erin, { parentId: eHealth, kind: 'task', title: '体测一次' });
    const eRepeatTask = await createNode(erin, { parentId: eHealth, kind: 'task', title: '力量训练', points: 15, repeat: 'daily', isRoutine: false });
    eTree = await treeOf(erin);
    assert.equal(nodeById(eTree, eMilestone).isOngoing, false);
    assert.equal(nodeById(eTree, eMilestone).points, 10, '长期目标下子阶段目标默认 10 分');
    assert.equal(nodeById(eTree, eOnceTask).points, 10, '长期目标下子事情默认 10 分');

    // 阶段目标下面禁止创建长期目标；具体事情禁止设为长期目标
    assert.equal((await call('/wf/api/life/nodes', {
      method: 'POST', cookie: erin, body: { parentId: eMilestone, kind: 'goal', isOngoing: true, title: '违规长期目标' },
    })).response.status, 409);
    assert.equal((await call('/wf/api/life/nodes', {
      method: 'POST', cookie: erin, body: { parentId: eHealth, kind: 'task', isOngoing: true, title: '违规事情' },
    })).response.status, 400);

    // 持续安排事情不停获得积分，全部滚入长期目标与上层长期目标计数
    assert.equal((await schedule(erin, today, eOnceTask)).response.status, 200);
    assert.equal((await schedule(erin, today, eRepeatTask)).response.status, 200);
    const eToday = (await call(`/wf/api/life/day/${today}`, { cookie: erin })).data.day;
    assert.equal((await setDone(erin, today, itemFor(eToday, eOnceTask).id, true)).response.status, 200);
    assert.equal((await setDone(erin, today, itemFor(eToday, eRepeatTask).id, true)).response.status, 200);
    assert.equal((await schedule(erin, yesterday, eRepeatTask)).response.status, 200);
    const eYesterday = (await call(`/wf/api/life/day/${yesterday}`, { cookie: erin })).data.day;
    assert.equal((await setDone(erin, yesterday, itemFor(eYesterday, eRepeatTask).id, true)).response.status, 200);
    // 完成子阶段目标，其奖励分也计入长期目标
    assert.equal((await call(`/wf/api/life/nodes/${eMilestone}/complete`, { method: 'POST', cookie: erin })).response.status, 200);
    eTree = await treeOf(erin);
    assert.equal(nodeById(eTree, eHealth).earnedPoints, 50, '10 + 15 + 15 + 10');
    assert.equal(nodeById(eTree, eMain).earnedPoints, 50);
    assert.equal(nodeById(eTree, eHealth).canComplete, false);
    assert.equal(nodeById(eTree, eHealth).readyToClaim, false);
    assert.equal(nodeById(eTree, eRepeatTask).status, 'active', '可重复事情完成后保持可再次排期');

    // 套上层目标（wrap）规则：包裹长期目标必须为长期目标；阶段目标下不可套长期目标
    assert.equal((await call(`/wf/api/life/nodes/${eHealth}/wrap`, {
      method: 'POST', cookie: erin, body: { title: '违规阶段包裹', isOngoing: false },
    })).response.status, 409);
    const wrapOngoing = await call(`/wf/api/life/nodes/${eHealth}/wrap`, {
      method: 'POST', cookie: erin, body: { title: '生活基石', isOngoing: true },
    });
    assert.equal(wrapOngoing.response.status, 200);
    assert.equal(nodeById(wrapOngoing.data.tree, wrapOngoing.data.id).isOngoing, true);
    assert.equal(nodeById(wrapOngoing.data.tree, wrapOngoing.data.id).earnedPoints, 50);

    const eSideMilestone = await createNode(erin, { track: 'side', kind: 'goal', isOngoing: false, title: '普通支线阶段', points: 20 });
    const eSideChild = await createNode(erin, { parentId: eSideMilestone, kind: 'task', title: '支线子事', points: 5 });
    assert.equal((await call(`/wf/api/life/nodes/${eSideChild}/wrap`, {
      method: 'POST', cookie: erin, body: { title: '阶段下套长期违规', isOngoing: true },
    })).response.status, 409);

    // 双向编辑互转约束
    // 下级含长期目标的长期目标不能改为阶段目标
    assert.equal((await call(`/wf/api/life/nodes/${eMain}`, {
      method: 'POST', cookie: erin, body: { isOngoing: false, points: 30 },
    })).response.status, 409);
    // 已完成的阶段目标不能直接改为长期目标
    assert.equal((await call(`/wf/api/life/nodes/${eMilestone}`, {
      method: 'POST', cookie: erin, body: { isOngoing: true },
    })).response.status, 409);
    // 阶段目标下的子目标不能改为长期目标
    const eSubUnderMilestone = await createNode(erin, { parentId: eSideMilestone, kind: 'goal', isOngoing: false, title: '子阶段', points: 5 });
    assert.equal((await call(`/wf/api/life/nodes/${eSubUnderMilestone}`, {
      method: 'POST', cookie: erin, body: { isOngoing: true },
    })).response.status, 409);
    // 顶层活跃阶段目标可转为长期目标，且自身积分清零
    const toOngoing = await call(`/wf/api/life/nodes/${eSideMilestone}`, {
      method: 'POST', cookie: erin, body: { isOngoing: true },
    });
    assert.equal(toOngoing.response.status, 200);
    assert.equal(nodeById(toOngoing.data.tree, eSideMilestone).isOngoing, true);
    assert.equal(nodeById(toOngoing.data.tree, eSideMilestone).points, 0);
    // 不含子长期目标的长期目标可转回阶段目标并设分
    const backToMilestone = await call(`/wf/api/life/nodes/${eSideMilestone}`, {
      method: 'POST', cookie: erin, body: { isOngoing: false, points: 25 },
    });
    assert.equal(backToMilestone.response.status, 200);
    assert.equal(nodeById(backToMilestone.data.tree, eSideMilestone).isOngoing, false);
    assert.equal(nodeById(backToMilestone.data.tree, eSideMilestone).points, 25);

    // 20. 长期复盘接口 (/wf/api/life/review) 与目标近期投入节奏 (tree.nodes[].recent)
    {
      await call('/wf/api/auth/register', { method: 'POST', body: { username: 'life_review', password: 'password123' } });
      const revCookie = (await call('/wf/api/auth/login', { method: 'POST', body: { username: 'life_review', password: 'password123' } })).cookie;

      const revTwoDaysAgo = (() => {
        const d = new Date(`${today}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() - 2);
        return d.toISOString().slice(0, 10);
      })();
      const rMain = await createNode(revCookie, { track: 'main', kind: 'goal', isOngoing: true, title: '主线人生' });
      const rMainSubStage = await createNode(revCookie, { parentId: rMain, kind: 'goal', isOngoing: false, title: '季度书单', points: 30 });
      const rMainSubTask = await createNode(revCookie, { parentId: rMainSubStage, kind: 'task', title: '精读第一本', points: 20 });
      const rMainDirectTask = await createNode(revCookie, { parentId: rMain, kind: 'task', title: '主线直属小事', points: 10 });
      const rSide = await createNode(revCookie, { track: 'side', kind: 'goal', isOngoing: true, title: '摄影探索' });
      const rSideTask = await createNode(revCookie, { parentId: rSide, kind: 'task', title: '扫街练习', points: 15, repeat: 'daily' });

      // 前天完成一条 0 分日常（验证 0 分完成同样计入活跃天数与连续推进）
      const revZeroDaily = await call(`/wf/api/life/day/${revTwoDaysAgo}/daily`, {
        method: 'POST', cookie: revCookie, body: { title: '零分早起打卡', points: 0 },
      });
      assert.equal(revZeroDaily.response.status, 200);
      const revZeroItem = revZeroDaily.data.day.items.find((i) => i.title === '零分早起打卡');
      assert.equal((await setDone(revCookie, revTwoDaysAgo, revZeroItem.id, true)).response.status, 200);

      // 昨天完成支线任务（+15 分）并在商店兑换消耗 10 分（兑换扣分不得拉低复盘正向获分）
      assert.equal((await schedule(revCookie, yesterday, rSideTask)).response.status, 200);
      const revYday = (await call(`/wf/api/life/day/${yesterday}`, { cookie: revCookie })).data.day;
      assert.equal((await setDone(revCookie, yesterday, itemFor(revYday, rSideTask).id, true)).response.status, 200);
      const revReward = await call('/wf/api/life/rewards', {
        method: 'POST', cookie: revCookie, body: { track: 'side', title: '胶卷一卷', cost: 10 },
      });
      assert.equal(revReward.response.status, 200);
      assert.equal((await call(`/wf/api/life/rewards/${revReward.data.id}/redeem`, { method: 'POST', cookie: revCookie })).response.status, 200);

      // 今日未完成前查询复盘：应承接截至昨天的 2 天连击并标记 pendingToday = true
      const revBefore = await call('/wf/api/life/review', { cookie: revCookie });
      assert.equal(revBefore.response.status, 200);
      assert.equal(revBefore.data.streaks.all.current, 2, '前天 0 分 + 昨天 15 分应承接 2 天连击');
      assert.equal(revBefore.data.streaks.all.pendingToday, true);
      assert.equal(revBefore.data.streaks.all.activeToday, false);
      assert.equal(revBefore.data.ranges['7d'].summary.all.points, 15, '商店兑换 -10 不应扣减正向获分');
      assert.equal(revBefore.data.ranges['7d'].summary.all.activeDays, 2);

      // 今日完成主线任务、直接完成主线直属任务、并领取阶段目标「季度书单」
      assert.equal((await schedule(revCookie, today, rMainSubTask)).response.status, 200);
      const revToday = (await call(`/wf/api/life/day/${today}`, { cookie: revCookie })).data.day;
      assert.equal((await setDone(revCookie, today, itemFor(revToday, rMainSubTask).id, true)).response.status, 200);
      assert.equal((await call(`/wf/api/life/nodes/${rMainDirectTask}/complete`, { method: 'POST', cookie: revCookie })).response.status, 200);
      assert.equal((await call(`/wf/api/life/nodes/${rMainSubStage}/complete`, { method: 'POST', cookie: revCookie })).response.status, 200);

      const revAfter = await call('/wf/api/life/review', { cookie: revCookie });
      assert.equal(revAfter.response.status, 200);
      assert.equal(revAfter.data.streaks.all.current, 3);
      assert.equal(revAfter.data.streaks.all.longest, 3);
      assert.equal(revAfter.data.streaks.all.activeToday, true);
      assert.equal(revAfter.data.streaks.all.pendingToday, false);
      assert.equal(revAfter.data.ranges['7d'].summary.all.points, 75, '15 + 20 + 10 + 30 = 75');
      assert.equal(revAfter.data.ranges['7d'].summary.all.doneCount, 5, '0分日常 + 支线任务 + 主线子任务 + 主线直属 + 阶段目标');
      assert.equal(revAfter.data.weekly.length, 12);
      assert.equal(revAfter.data.monthly.length, 12);

      // 目标分布：主线展开到一级子目标 + 直属项，与顶层支线并列排行
      const goalDist = revAfter.data.ranges['30d'].goals;
      assert.equal(goalDist.find((g) => g.id === rMainSubStage)?.points, 50, '季度书单 20+30');
      assert.equal(goalDist.find((g) => g.id === rSide)?.points, 15, '摄影探索 15');
      assert.equal(goalDist.find((g) => g.id === rMain)?.points, 10, '主线直属 10');

      // 里程碑时间线仅记录真实完成的阶段目标
      assert.equal(revAfter.data.milestones.length, 1);
      assert.equal(revAfter.data.milestones[0].id, rMainSubStage);
      assert.equal(revAfter.data.milestones[0].earnedPoints, 50);
      assert.deepEqual(revAfter.data.milestones[0].path, ['主线人生']);

      // 目标树每个目标节点均携带近期投入节奏 recent
      const revTree = await treeOf(revCookie);
      const mainRecent = nodeById(revTree, rMain).recent;
      assert.ok(mainRecent && Array.isArray(mainRecent.spark14) && mainRecent.spark14.length === 14);
      assert.equal(mainRecent.points7, 60);
      assert.equal(mainRecent.points30, 60);
      assert.equal(mainRecent.activeDays30, 1);
      assert.equal(mainRecent.spark14[13], 60);
      const sideRecent = nodeById(revTree, rSide).recent;
      assert.equal(sideRecent.points7, 15);
      assert.equal(sideRecent.spark14[12], 15);
    }

    // 21. 旧版 PACA 接口继续可用（已安装的安卓客户端）
    const legacy = await call(`/wf/api/paca/days/${today}`, { cookie: alice });
    assert.equal(legacy.response.status, 200);
    assert.ok(legacy.data.day);

    // A response lost after commit must not duplicate a task, day entry, wrapper or reward.
    const createKey = require('node:crypto').randomUUID();
    const replay = async (path, payload) => {
      const send = body => call('/wf/api/life/' + path, { method: 'POST', cookie: bob, body });
      const body = { ...payload, createKey };
      const first = await send(body);
      const retry = await send(body);
      assert.equal(first.response.status, 200, JSON.stringify(first.data.error));
      assert.equal(retry.response.status, 200, JSON.stringify(retry.data.error));
      assert.equal(first.data.id, retry.data.id);
      assert.equal((await send({ ...body, title: '不同的请求' })).response.status, 409);
      assert.equal((await send({ ...body, createKey: 'bad' })).response.status, 400);
      return retry.data;
    };
    const replayDaily = await replay('day/' + today + '/daily', {
      title: '重试日常', repeat: 'daily', points: 0, includeTree: false,
    });
    assert.equal(replayDaily.day.items.filter(i => i.title === '重试日常').length, 1);
    assert(!replayDaily.tree && !replayDaily.wallet);
    const replayCreated = await replay('nodes', { track: 'side', kind: 'task', title: '重试任务', planDate: today });
    assert(replayCreated.scheduled);
    assert.equal(replayCreated.tree.nodes.filter(n => n.title === '重试任务').length, 1);
    const replayWrapper = await replay('nodes/' + replayCreated.id + '/wrap', { title: '重试上层目标' });
    assert.equal(replayWrapper.tree.nodes.filter(n => n.title === '重试上层目标').length, 1);
    const rewardReplay = await replay('rewards', { track: 'side', title: '重试奖励', cost: 1 });
    assert(rewardReplay.id);

    // 同一秒入账的多笔记录：先按轨道和兑现状态筛选，再从上一页末笔继续读。
    const reader = { username: 'life_records', password: 'password123' };
    await call('/wf/api/auth/register', { method: 'POST', body: reader });
    const recordsCookie = (await call('/wf/api/auth/login', { method: 'POST', body: reader })).cookie;
    const recordsId = db.prepare('SELECT id FROM users WHERE username = ?').get(reader.username).id;
    const credit = db.prepare(`INSERT INTO life_point_ledger (id,owner_id,track,delta,reason,title_snapshot,created_at)
      VALUES (?,?,?,1,'task','整理',?)`);
    const record = db.prepare(`INSERT INTO life_redemptions (id,owner_id,reward_title,track,cost,redeemed_at,fulfilled_at)
      VALUES (?,?,'散步',?,1,?,?)`);
    const stamp = '2026-12-02 10:00:00';
    for (let n = 0; n <= 64; n++) {
      const track = n ? 'daily' : 'main';
      credit.run('credit' + n, recordsId, track, stamp);
      record.run('record' + n, recordsId, track, stamp, n > 3 ? stamp : null);
    }
    const historyPage = (query, cookie = recordsCookie) => call('/wf/api/life/shop/history?' + query, { cookie });
    const recordsShop = async (suffix = '') => (await call('/wf/api/life/shop' + suffix, { cookie: recordsCookie })).data;
    const compat = await recordsShop();
    assert.equal(compat.ledger.length, 60);
    assert.equal(compat.redemptions.length, 60);
    assert.deepEqual(await recordsShop('?history=0'), { wallet: compat.wallet, rewards: compat.rewards });
    assert.equal((await historyPage('kind=ledger&track=main')).data.items[0].id, 'credit0');
    assert.equal((await historyPage('kind=redemptions&track=main')).data.items[0].id, 'record0');
    const firstPage = (await historyPage('kind=ledger')).data;
    assert.equal(firstPage.items.length, 20);
    assert.equal(firstPage.nextBefore, 'credit45');
    credit.run('credit65', recordsId, 'daily', stamp);
    const rest = (await historyPage('kind=ledger&limit=60&before=' + firstPage.nextBefore)).data;
    assert.equal(rest.nextBefore, null);
    assert.deepEqual([...firstPage.items, ...rest.items].map(row => row.id), Array.from({ length: 65 }, (_, i) => 'credit' + (64 - i)));
    assert.equal((await historyPage('kind=ledger&before=credit45', bob)).response.status, 409);
    db.prepare('DELETE FROM life_point_ledger WHERE owner_id = ? AND id = ?').run(recordsId, 'credit45');
    assert.equal((await historyPage('kind=ledger&before=credit45')).response.status, 409);
    for (const query of ['kind=all', 'kind=ledger&pending=1', 'kind=redemptions&track=test', 'kind=ledger&limit=61', 'kind=ledger&limit=0']) {
      assert.equal((await historyPage(query)).response.status, 400, query);
    }
    const onlyPending = 'kind=redemptions&track=daily&pending=1&limit=2';
    assert.equal((await historyPage(onlyPending)).data.nextBefore, 'record2');
    const confirm = (body, cookie = recordsCookie) => call('/wf/api/life/redemptions/record2/fulfill', { method: 'POST', cookie, body });
    const expected = { fulfilled: true, ifFulfilledAt: null };
    assert.equal((await confirm(expected, bob)).response.status, 404);
    const marked = (await confirm(expected)).data;
    assert.ok(marked.fulfilledAt);
    assert.deepEqual((await confirm(expected)).data, marked);
    assert.deepEqual((await historyPage(onlyPending + '&before=record2')).data.items.map(row => row.id), ['record1']);
    assert.equal((await confirm({ fulfilled: false, ifFulfilledAt: stamp })).response.status, 409);
    assert.equal((await confirm({ fulfilled: false, ifFulfilledAt: marked.fulfilledAt })).data.fulfilledAt, null);
    assert.deepEqual((await recordsShop()).wallet, compat.wallet);
    // 停止每天重复不转换为一次性任务。未来已生成的排期和未生成的日期都需停止。
    for (const points of [0, 7]) {
      const id = await createDaily(yesterday, { title: '打卡到今天', points, repeat: 'daily' });
      const get = async date => itemFor((await call(`/wf/api/life/day/${date}`, { cookie: alice })).data.day, id);
      const prior = await get(yesterday);
      assert.equal((await setDone(alice, yesterday, prior.id, true)).response.status, 200);
      const before = await get(yesterday);
      const current = await get(today);
      assert.ok(await get(tomorrow));
      const stop = (cookie, body) => call(`/wf/api/life/nodes/${id}/stop-routine`, { method: 'POST', cookie, body });
      const body = { today, ifVersion: current.version };
      assert.equal((await stop(bob, body)).response.status, 404);
      assert.equal((await stop(alice, { ...body, today: yesterday })).response.status, 409);
      assert.equal((await stop(alice, { ...body, ifVersion: 'stale' })).data.code, 'NODE_CHANGED');
      const oldWallet = (await treeOf(alice)).wallet;
      assert.equal((await stop(alice, body)).response.status, 200);
      assert.equal((await stop(alice, body)).response.status, 200);
      assert.equal((await get(today)).id, current.id);
      const past = await get(yesterday);
      assert.ok(past.doneAt && past.doneAt === before.doneAt);
      assert.equal(past.earnedPoints, points);
      assert.equal(past.routineUntil, today);
      assert.deepEqual((await treeOf(alice)).wallet, oldWallet);
      assert.equal(await get(tomorrow), undefined);
      assert.equal(await get(dateOffset(3)), undefined);
    }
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
