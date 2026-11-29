/**
 * 待办工作台的领域逻辑：纯函数、零依赖，可同时在浏览器和 Node 中使用。
 * 所有函数都不会修改传入的数组或对象，而是返回新的数据。
 */

export const STORAGE_KEY = "todo-workbench.v1";
export const STORAGE_VERSION = 1;

export const STATUSES = Object.freeze(["todo", "doing", "done"]);
export const PRIORITIES = Object.freeze(["high", "medium", "low"]);

export const STATUS_LABELS = Object.freeze({
  todo: "待办",
  doing: "进行中",
  done: "已完成",
});

export const PRIORITY_LABELS = Object.freeze({
  high: "高",
  medium: "中",
  low: "低",
});

const PRIORITY_RANK = Object.freeze({ high: 0, medium: 1, low: 2 });
const TITLE_LIMIT = 120;
const NOTES_LIMIT = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 返回本地时区的 YYYY-MM-DD。 */
export function todayISO(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** 校验并规范化 YYYY-MM-DD 日期；无效值返回空字符串。 */
export function normalizeDueDate(value) {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const [year, month, day] = text.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return "";
  }
  return text;
}

function cleanTitle(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TITLE_LIMIT);
}

function cleanNotes(value) {
  return String(value ?? "")
    .trim()
    .slice(0, NOTES_LIMIT);
}

function normalizePriority(value) {
  return PRIORITIES.includes(value) ? value : "medium";
}

function newId(now) {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `task-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isIsoDate(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function toIso(now) {
  return now.toISOString();
}

/**
 * 创建一个新任务。标题为空时抛出错误；其余字段会回退到安全的默认值。
 */
export function createTodo(input = {}, now = new Date()) {
  const title = cleanTitle(input.title);
  if (!title) throw new Error("任务标题不能为空");

  const status = STATUSES.includes(input.status) ? input.status : "todo";
  const timestamp = toIso(now);

  return {
    id: typeof input.id === "string" && input.id ? input.id : newId(now),
    title,
    notes: cleanNotes(input.notes),
    priority: normalizePriority(input.priority),
    status,
    dueDate: normalizeDueDate(input.dueDate),
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: status === "done" ? timestamp : null,
  };
}

/** 把任意来源的一条数据清洗为合法任务；无法修复时返回 null。 */
export function sanitizeTodo(raw, now = new Date()) {
  if (!raw || typeof raw !== "object") return null;
  const title = cleanTitle(raw.title);
  if (!title) return null;

  const status = STATUSES.includes(raw.status) ? raw.status : "todo";
  const createdAt = isIsoDate(raw.createdAt) ? raw.createdAt : toIso(now);
  const updatedAt = isIsoDate(raw.updatedAt) ? raw.updatedAt : createdAt;
  const completedAt =
    status === "done"
      ? isIsoDate(raw.completedAt)
        ? raw.completedAt
        : updatedAt
      : null;

  return {
    id:
      typeof raw.id === "string" && raw.id.trim()
        ? raw.id.trim()
        : newId(now),
    title,
    notes: cleanNotes(raw.notes),
    priority: normalizePriority(raw.priority),
    status,
    dueDate: normalizeDueDate(raw.dueDate),
    createdAt,
    updatedAt,
    completedAt,
  };
}

/** 从 localStorage 中读到的字符串或对象恢复任务列表，坏数据会被安全忽略。 */
export function fromStorage(raw, now = new Date()) {
  if (raw === null || raw === undefined || raw === "") return [];
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.todos)
      ? parsed.todos
      : [];

  const seen = new Set();
  const todos = [];
  for (const item of list) {
    const todo = sanitizeTodo(item, now);
    if (!todo || seen.has(todo.id)) continue;
    seen.add(todo.id);
    todos.push(todo);
  }
  return todos;
}

/** 序列化为带版本号的存储结构。 */
export function toStorage(todos) {
  return JSON.stringify({ version: STORAGE_VERSION, todos });
}

export function addTodo(todos, input, now = new Date()) {
  return [createTodo(input, now), ...todos];
}

/**
 * 更新一个任务。未提供的字段保持不变；把状态改为已完成时记录完成时间，
 * 从已完成恢复时清空完成时间。
 */
export function updateTodo(todos, id, patch = {}, now = new Date()) {
  const index = todos.findIndex((todo) => todo.id === id);
  if (index === -1) return todos;

  const current = todos[index];
  const next = { ...current, updatedAt: toIso(now) };

  if (Object.hasOwn(patch, "title")) {
    const title = cleanTitle(patch.title);
    if (!title) throw new Error("任务标题不能为空");
    next.title = title;
  }
  if (Object.hasOwn(patch, "notes")) next.notes = cleanNotes(patch.notes);
  if (Object.hasOwn(patch, "priority")) {
    next.priority = normalizePriority(patch.priority);
  }
  if (Object.hasOwn(patch, "dueDate")) {
    next.dueDate = normalizeDueDate(patch.dueDate);
  }
  if (
    Object.hasOwn(patch, "status") &&
    STATUSES.includes(patch.status) &&
    patch.status !== current.status
  ) {
    next.status = patch.status;
    next.completedAt = patch.status === "done" ? toIso(now) : null;
  }

  return todos.map((todo, itemIndex) => (itemIndex === index ? next : todo));
}

/** 把任务移动到指定状态。 */
export function moveTodo(todos, id, status, now = new Date()) {
  if (!STATUSES.includes(status)) throw new Error("未知的任务状态");
  return updateTodo(todos, id, { status }, now);
}

/** 在「已完成」和「待办」之间切换。 */
export function toggleDone(todos, id, now = new Date()) {
  const todo = todos.find((item) => item.id === id);
  if (!todo) return todos;
  return moveTodo(todos, id, todo.status === "done" ? "todo" : "done", now);
}

export function removeTodo(todos, id) {
  return todos.filter((todo) => todo.id !== id);
}

export function clearCompleted(todos) {
  return todos.filter((todo) => todo.status !== "done");
}

export function queryTodos(todos, filters = {}) {
  const search = String(filters.search ?? "").trim().toLowerCase();
  const priority = PRIORITIES.includes(filters.priority)
    ? filters.priority
    : "all";

  return todos.filter((todo) => {
    if (priority !== "all" && todo.priority !== priority) return false;
    if (!search) return true;
    return (
      todo.title.toLowerCase().includes(search) ||
      todo.notes.toLowerCase().includes(search)
    );
  });
}

function compareActive(a, b) {
  const byPriority = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (byPriority !== 0) return byPriority;
  if (a.dueDate !== b.dueDate) {
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  return b.createdAt.localeCompare(a.createdAt);
}

function compareCompleted(a, b) {
  const aTime = a.completedAt ?? a.updatedAt;
  const bTime = b.completedAt ?? b.updatedAt;
  return bTime.localeCompare(aTime);
}

/** 按看板的分组和排序规则返回三列任务。 */
export function groupTodos(todos) {
  return {
    todo: todos.filter((todo) => todo.status === "todo").sort(compareActive),
    doing: todos.filter((todo) => todo.status === "doing").sort(compareActive),
    done: todos.filter((todo) => todo.status === "done").sort(compareCompleted),
  };
}

/** 统计概览数据，逾期和今日到期只统计未完成的任务。 */
export function getStats(todos, today = todayISO()) {
  const stats = {
    total: todos.length,
    todo: 0,
    doing: 0,
    done: 0,
    overdue: 0,
    dueToday: 0,
  };

  for (const todo of todos) {
    stats[todo.status] += 1;
    if (todo.status === "done" || !todo.dueDate) continue;
    if (todo.dueDate < today) stats.overdue += 1;
    if (todo.dueDate === today) stats.dueToday += 1;
  }
  return stats;
}

function daysBetween(fromISO, toISOValue) {
  const from = Date.parse(`${fromISO}T00:00:00Z`);
  const to = Date.parse(`${toISOValue}T00:00:00Z`);
  return Math.round((from - to) / DAY_MS);
}

/**
 * 截止日期相对今天的状态。
 * state: none | overdue | today | tomorrow | soon | later
 */
export function getDueState(todo, today = todayISO()) {
  if (!todo?.dueDate || todo.status === "done") {
    return { state: "none", days: null };
  }
  const days = daysBetween(todo.dueDate, today);
  if (days < 0) return { state: "overdue", days };
  if (days === 0) return { state: "today", days };
  if (days === 1) return { state: "tomorrow", days };
  if (days <= 3) return { state: "soon", days };
  return { state: "later", days };
}
