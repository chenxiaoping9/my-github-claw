import test from "node:test";
import assert from "node:assert/strict";

import {
  PRIORITIES,
  STATUSES,
  STORAGE_VERSION,
  addTodo,
  clearCompleted,
  createTodo,
  fromStorage,
  getDueState,
  getStats,
  groupTodos,
  moveTodo,
  normalizeDueDate,
  queryTodos,
  removeTodo,
  sanitizeTodo,
  toStorage,
  todayISO,
  toggleDone,
  updateTodo,
} from "../todo-core.js";

const NOW = new Date("2026-11-29T05:00:00.000Z");
const ISO_NOW = NOW.toISOString();
const TODAY = "2026-11-29";

function makeTask(overrides = {}) {
  return createTodo({ title: "任务", ...overrides }, NOW);
}

test("createTodo 填充默认值并记录时间", () => {
  const todo = createTodo({ title: "  写   周报  " }, NOW);
  assert.equal(todo.title, "写 周报");
  assert.equal(todo.notes, "");
  assert.equal(todo.priority, "medium");
  assert.equal(todo.status, "todo");
  assert.equal(todo.dueDate, "");
  assert.equal(todo.createdAt, ISO_NOW);
  assert.equal(todo.updatedAt, ISO_NOW);
  assert.equal(todo.completedAt, null);
  assert.ok(todo.id.length > 0);
});

test("createTodo 拒绝空标题并清理文本", () => {
  assert.throws(() => createTodo({ title: "" }), /标题不能为空/);
  assert.throws(() => createTodo({ title: "   " }), /标题不能为空/);
  assert.throws(() => createTodo({}), /标题不能为空/);

  const long = createTodo({ title: "长".repeat(200), notes: "注".repeat(800) }, NOW);
  assert.equal(long.title.length, 120);
  assert.equal(long.notes.length, 500);
});

test("createTodo 对非法枚举和日期回退到安全的默认值", () => {
  const todo = createTodo(
    { title: "任务", priority: "urgent", status: "blocked", dueDate: "2023-02-29" },
    NOW,
  );
  assert.equal(todo.priority, "medium");
  assert.equal(todo.status, "todo");
  assert.equal(todo.dueDate, "");
});

test("createTodo 直接创建已完成任务时记录完成时间", () => {
  const todo = createTodo({ title: "任务", status: "done" }, NOW);
  assert.equal(todo.status, "done");
  assert.equal(todo.completedAt, ISO_NOW);
});

test("normalizeDueDate 只接受真实存在的 YYYY-MM-DD", () => {
  assert.equal(normalizeDueDate("2024-02-29"), "2024-02-29");
  assert.equal(normalizeDueDate(" 2026-12-01 "), "2026-12-01");
  assert.equal(normalizeDueDate("2023-02-29"), "");
  assert.equal(normalizeDueDate("2024-13-01"), "");
  assert.equal(normalizeDueDate("2026-1-1"), "");
  assert.equal(normalizeDueDate(""), "");
  assert.equal(normalizeDueDate(null), "");
});

test("addTodo 把新任务放在最前面且不修改原数组", () => {
  const original = [makeTask({ title: "旧任务" })];
  const result = addTodo(original, { title: "新任务" }, NOW);
  assert.equal(result.length, 2);
  assert.equal(result[0].title, "新任务");
  assert.equal(original.length, 1);
  assert.equal(original[0].title, "旧任务");
});

test("updateTodo 只修改传入的字段并刷新更新时间", () => {
  const original = [makeTask({ title: "原标题", notes: "原描述" })];
  const later = new Date("2026-11-30T01:00:00.000Z");
  const [updated] = updateTodo(
    original,
    original[0].id,
    { title: " 新标题 ", priority: "high", dueDate: "2026-12-05" },
    later,
  );

  assert.equal(updated.title, "新标题");
  assert.equal(updated.notes, "原描述");
  assert.equal(updated.priority, "high");
  assert.equal(updated.dueDate, "2026-12-05");
  assert.equal(updated.updatedAt, later.toISOString());
  assert.equal(updated.status, "todo");
  assert.equal(original[0].title, "原标题");
});

test("updateTodo 在完成/恢复时维护 completedAt", () => {
  const original = [makeTask()];
  const id = original[0].id;
  const completed = updateTodo(original, id, { status: "done" }, NOW);
  assert.equal(completed[0].status, "done");
  assert.equal(completed[0].completedAt, ISO_NOW);

  const sameStatus = updateTodo(completed, id, { status: "done" }, new Date("2026-11-30T00:00:00.000Z"));
  assert.equal(sameStatus[0].completedAt, ISO_NOW);

  const restored = updateTodo(sameStatus, id, { status: "doing" }, NOW);
  assert.equal(restored[0].status, "doing");
  assert.equal(restored[0].completedAt, null);
});

test("updateTodo 拒绝空标题且未知 id 原样返回", () => {
  const original = [makeTask()];
  assert.throws(() => updateTodo(original, original[0].id, { title: "  " }), /标题不能为空/);
  assert.equal(updateTodo(original, "missing", { title: "x" }), original);
});

test("moveTodo 校验目标状态", () => {
  const original = [makeTask()];
  const moved = moveTodo(original, original[0].id, "doing", NOW);
  assert.equal(moved[0].status, "doing");
  assert.throws(() => moveTodo(original, original[0].id, "archived"), /未知的任务状态/);
});

test("toggleDone 在已完成与待办之间切换", () => {
  const original = [makeTask()];
  const done = toggleDone(original, original[0].id, NOW);
  assert.equal(done[0].status, "done");
  const todo = toggleDone(done, original[0].id, NOW);
  assert.equal(todo[0].status, "todo");
  assert.equal(todo[0].completedAt, null);
});

test("removeTodo 和 clearCompleted 返回新的数组", () => {
  const tasks = [
    makeTask({ title: "A" }),
    makeTask({ title: "B", status: "done" }),
    makeTask({ title: "C", status: "done" }),
  ];
  const removed = removeTodo(tasks, tasks[0].id);
  assert.equal(removed.length, 2);
  assert.equal(tasks.length, 3);

  const cleared = clearCompleted(tasks);
  assert.equal(cleared.length, 1);
  assert.equal(cleared[0].title, "A");
  assert.equal(tasks.length, 3);
});

test("queryTodos 按标题/描述搜索并可按优先级过滤", () => {
  const tasks = [
    makeTask({ title: "写周报", priority: "high" }),
    makeTask({ title: "整理桌面", notes: "清理周报素材", priority: "low" }),
    makeTask({ title: "买咖啡", priority: "medium" }),
  ];

  assert.equal(queryTodos(tasks, { search: "周报" }).length, 2);
  assert.equal(queryTodos(tasks, { search: "周报", priority: "low" }).length, 1);
  assert.equal(queryTodos(tasks, { search: "咖啡", priority: "high" }).length, 0);
  assert.equal(queryTodos(tasks, { priority: "all" }).length, 3);
  assert.equal(queryTodos(tasks, { priority: "bogus" }).length, 3);
  assert.equal(queryTodos(tasks, { search: "  " }).length, 3);
});

test("groupTodos 按优先级、截止日期和创建时间排序", () => {
  const tasks = [
    sanitizeTodo(
      { id: "low", title: "低-无日期", priority: "low", createdAt: "2026-11-01T00:00:00.000Z" },
      NOW,
    ),
    sanitizeTodo(
      { id: "high", title: "高-无日期", priority: "high", createdAt: "2026-11-02T00:00:00.000Z" },
      NOW,
    ),
    sanitizeTodo(
      { id: "high-late", title: "高-晚", priority: "high", dueDate: "2026-12-10" },
      NOW,
    ),
    sanitizeTodo(
      { id: "high-early", title: "高-早", priority: "high", dueDate: "2026-12-01" },
      NOW,
    ),
    sanitizeTodo(
      { id: "medium", title: "中-早", priority: "medium", dueDate: "2026-12-01" },
      NOW,
    ),
  ];

  const grouped = groupTodos(tasks);
  assert.deepEqual(
    grouped.todo.map((todo) => todo.title),
    ["高-早", "高-晚", "高-无日期", "中-早", "低-无日期"],
  );
});

test("groupTodos 中已完成任务按完成时间倒序", () => {
  const older = createTodo({ title: "更早完成", status: "done" }, new Date("2026-11-20T00:00:00.000Z"));
  const newer = createTodo({ title: "更晚完成", status: "done" }, new Date("2026-11-25T00:00:00.000Z"));
  const grouped = groupTodos([older, newer]);
  assert.deepEqual(grouped.done.map((todo) => todo.title), ["更晚完成", "更早完成"]);
});

test("getStats 统计看板数据并排除已完成任务的逾期", () => {
  const stats = getStats(
    [
      makeTask({ title: "逾期待办", dueDate: "2026-11-27" }),
      makeTask({ title: "今日待办", dueDate: TODAY }),
      makeTask({ title: "进行中", status: "doing", dueDate: "2026-11-28" }),
      makeTask({ title: "已完成逾期", status: "done", dueDate: "2026-11-01" }),
      makeTask({ title: "无日期" }),
    ],
    TODAY,
  );

  assert.equal(stats.total, 5);
  assert.equal(stats.todo, 3);
  assert.equal(stats.doing, 1);
  assert.equal(stats.done, 1);
  assert.equal(stats.overdue, 2);
  assert.equal(stats.dueToday, 1);
});

test("getDueState 正确区分逾期、今天、明天和稍后", () => {
  assert.deepEqual(getDueState({ dueDate: "", status: "todo" }, TODAY), {
    state: "none",
    days: null,
  });
  assert.deepEqual(getDueState({ dueDate: "2026-11-01", status: "done" }, TODAY), {
    state: "none",
    days: null,
  });
  assert.deepEqual(getDueState({ dueDate: "2026-11-27", status: "todo" }, TODAY), {
    state: "overdue",
    days: -2,
  });
  assert.deepEqual(getDueState({ dueDate: TODAY, status: "doing" }, TODAY), {
    state: "today",
    days: 0,
  });
  assert.deepEqual(getDueState({ dueDate: "2026-11-30", status: "todo" }, TODAY), {
    state: "tomorrow",
    days: 1,
  });
  assert.deepEqual(getDueState({ dueDate: "2026-12-02", status: "todo" }, TODAY), {
    state: "soon",
    days: 3,
  });
  assert.deepEqual(getDueState({ dueDate: "2026-12-03", status: "todo" }, TODAY), {
    state: "later",
    days: 4,
  });
});

test("fromStorage 安全处理损坏、重复和非法数据", () => {
  assert.deepEqual(fromStorage(null), []);
  assert.deepEqual(fromStorage(""), []);
  assert.deepEqual(fromStorage("{oops"), []);
  assert.deepEqual(fromStorage("42"), []);
  assert.deepEqual(fromStorage(JSON.stringify({ todos: "nope" })), []);

  const raw = JSON.stringify({
    version: STORAGE_VERSION,
    todos: [
      { id: "a", title: "有效任务", priority: "high", status: "doing", dueDate: "2026-12-01" },
      { id: "a", title: "重复 id" },
      { id: "b", title: "   " },
      null,
      { id: "c", title: "已完成", status: "done", completedAt: "2026-11-20T00:00:00.000Z" },
    ],
  });

  const todos = fromStorage(raw, NOW);
  assert.equal(todos.length, 2);
  assert.equal(todos[0].id, "a");
  assert.equal(todos[0].priority, "high");
  assert.equal(todos[0].status, "doing");
  assert.equal(todos[0].createdAt, ISO_NOW);
  assert.equal(todos[1].id, "c");
  assert.equal(todos[1].completedAt, "2026-11-20T00:00:00.000Z");
});

test("toStorage/fromStorage 往返后数据保持一致", () => {
  const tasks = [
    makeTask({ title: "带日期", dueDate: "2026-12-03", priority: "high", status: "doing" }),
    makeTask({ title: "已完成", status: "done" }),
  ];
  const restored = fromStorage(toStorage(tasks), NOW);
  assert.deepEqual(restored, tasks);

  const parsed = JSON.parse(toStorage(tasks));
  assert.equal(parsed.version, STORAGE_VERSION);
  assert.equal(parsed.todos.length, 2);
});

test("sanitizeTodo 对无法修复的数据返回 null", () => {
  assert.equal(sanitizeTodo(null), null);
  assert.equal(sanitizeTodo("string"), null);
  assert.equal(sanitizeTodo({ id: "x" }), null);
});

test("todayISO 使用本地日期", () => {
  assert.equal(todayISO(new Date(2026, 10, 29, 23, 59)), "2026-11-29");
  assert.equal(todayISO(new Date(2027, 0, 1, 0, 1)), "2027-01-01");
});

test("公开的枚举和存储版本保持稳定", () => {
  assert.deepEqual([...STATUSES], ["todo", "doing", "done"]);
  assert.deepEqual([...PRIORITIES], ["high", "medium", "low"]);
  assert.equal(STORAGE_VERSION, 1);
});
