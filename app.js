import {
  STATUSES,
  STATUS_LABELS,
  PRIORITY_LABELS,
  STORAGE_KEY,
  addTodo,
  clearCompleted,
  fromStorage,
  getDueState,
  getStats,
  groupTodos,
  moveTodo,
  queryTodos,
  removeTodo,
  toStorage,
  todayISO,
  toggleDone,
  updateTodo,
} from "./todo-core.js";

const THEME_KEY = "todo-workbench.theme";
const SVG_NS = "http://www.w3.org/2000/svg";

const els = {
  todayLabel: document.querySelector("#today-label"),
  themeToggle: document.querySelector("#theme-toggle"),
  themeIcon: document.querySelector("#theme-icon"),
  themeLabel: document.querySelector("#theme-label"),
  statTotal: document.querySelector("#stat-total"),
  statDoing: document.querySelector("#stat-doing"),
  statToday: document.querySelector("#stat-today"),
  statOverdue: document.querySelector("#stat-overdue"),
  onboarding: document.querySelector("#onboarding"),
  searchInput: document.querySelector("#search-input"),
  priorityFilter: document.querySelector("#priority-filter"),
  clearDone: document.querySelector("#clear-done"),
  clearDoneLabel: document.querySelector("#clear-done-label"),
  board: document.querySelector("#board"),
  lists: {
    todo: document.querySelector("#list-todo"),
    doing: document.querySelector("#list-doing"),
    done: document.querySelector("#list-done"),
  },
  counts: {
    todo: document.querySelector("#count-todo"),
    doing: document.querySelector("#count-doing"),
    done: document.querySelector("#count-done"),
  },
  dialog: document.querySelector("#task-dialog"),
  form: document.querySelector("#task-form"),
  dialogTitle: document.querySelector("#dialog-title"),
  dialogHint: document.querySelector("#dialog-hint"),
  dialogSubmit: document.querySelector("#dialog-submit"),
  taskTitle: document.querySelector("#task-title"),
  taskNotes: document.querySelector("#task-notes"),
  taskDue: document.querySelector("#task-due"),
  taskStatus: document.querySelector("#task-status"),
  formError: document.querySelector("#form-error"),
  toast: document.querySelector("#toast"),
};

const state = {
  todos: [],
  filter: { search: "", priority: "all" },
  editingId: null,
  mode: "create",
  draggedId: null,
  toastTimer: null,
  toastHideTimer: null,
};

/* ---------- 数据持久化 ---------- */

function loadTodos() {
  try {
    return fromStorage(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

function persist() {
  try {
    window.localStorage.setItem(STORAGE_KEY, toStorage(state.todos));
  } catch {
    showToast("本地存储不可用，本次修改不会被保存");
  }
}

/* ---------- 主题 ---------- */

function initTheme() {
  let stored = null;
  try {
    stored = window.localStorage.getItem(THEME_KEY);
  } catch {
    stored = null;
  }
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches;
  applyTheme(stored === "dark" || (stored !== "light" && prefersDark) ? "dark" : "light");
}

function applyTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.dataset.theme = theme;
  els.themeIcon.setAttribute("href", dark ? "#icon-sun" : "#icon-moon");
  els.themeLabel.textContent = dark ? "浅色模式" : "深色模式";
  els.themeToggle.setAttribute("aria-pressed", String(dark));
  els.themeToggle.setAttribute(
    "aria-label",
    dark ? "切换到浅色模式" : "切换到深色模式",
  );
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  try {
    window.localStorage.setItem(THEME_KEY, next);
  } catch {
    /* 主题偏好无法保存时仍保持当前会话生效 */
  }
}

/* ---------- 小工具 ---------- */

function icon(name) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#icon-${name}`);
  svg.append(use);
  return svg;
}

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeButton(className, label, { iconName, text, action } = {}) {
  const button = make("button", className);
  button.type = "button";
  if (action) button.dataset.action = action;
  if (iconName) button.append(icon(iconName));
  if (text) button.append(document.createTextNode(text));
  if (label) button.setAttribute("aria-label", label);
  if (label) button.title = label;
  return button;
}

function formatMonthDay(isoDate) {
  const [, month, day] = isoDate.split("-").map(Number);
  return `${month}月${day}日`;
}

function formatCreated(isoDateTime) {
  const date = new Date(isoDateTime);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function showToast(message) {
  const { toast } = els;
  window.clearTimeout(state.toastTimer);
  window.clearTimeout(state.toastHideTimer);
  toast.textContent = message;
  toast.hidden = false;
  requestAnimationFrame(() => toast.classList.add("is-visible"));
  state.toastTimer = window.setTimeout(() => {
    toast.classList.remove("is-visible");
    state.toastHideTimer = window.setTimeout(() => {
      if (!toast.classList.contains("is-visible")) toast.hidden = true;
    }, 220);
  }, 2400);
}

/* ---------- 卡片渲染 ---------- */

function buildDueTag(todo) {
  if (!todo.dueDate) return null;
  const tag = make("span", "due-tag");
  tag.title = `截止日期：${todo.dueDate}`;

  if (todo.status === "done") {
    tag.textContent = `截止 ${formatMonthDay(todo.dueDate)}`;
    return tag;
  }

  const due = getDueState(todo);
  if (due.state === "overdue") {
    tag.classList.add("due-tag--overdue");
    tag.textContent = `已逾期 ${Math.abs(due.days)} 天`;
  } else if (due.state === "today") {
    tag.classList.add("due-tag--today");
    tag.textContent = "今天到期";
  } else if (due.state === "tomorrow") {
    tag.classList.add("due-tag--soon");
    tag.textContent = "明天到期";
  } else if (due.state === "soon") {
    tag.classList.add("due-tag--soon");
    tag.textContent = `${due.days} 天后到期`;
  } else {
    tag.textContent = `截止 ${formatMonthDay(todo.dueDate)}`;
  }
  return tag;
}

function buildCard(todo) {
  const isDone = todo.status === "done";
  const card = make(
    "article",
    `task-card priority-${todo.priority}${isDone ? " is-done" : ""}`,
  );
  card.dataset.id = todo.id;
  card.draggable = true;
  card.tabIndex = 0;
  card.setAttribute(
    "aria-label",
    `${todo.title}，${STATUS_LABELS[todo.status]}，优先级${PRIORITY_LABELS[todo.priority]}`,
  );
  card.title = "拖动卡片可切换状态，按回车编辑";

  const top = make("div", "task-top");
  const priority = make(
    "span",
    `priority-tag priority-tag--${todo.priority}`,
    `${PRIORITY_LABELS[todo.priority]}优先级`,
  );
  const tools = make("div", "task-tools");
  tools.append(
    makeButton("icon-btn", "编辑任务", { iconName: "edit", action: "edit" }),
    makeButton("icon-btn", "删除任务", { iconName: "trash", action: "delete" }),
  );
  top.append(priority, tools);

  const main = make("div", "task-main");
  const check = makeButton("task-check", isDone ? "恢复为待办" : "标记为已完成", {
    iconName: "check",
    action: "toggle",
  });
  const body = make("div", "task-body");
  const title = make("h3", "task-title", todo.title);
  body.append(title);
  if (todo.notes) body.append(make("p", "task-notes", todo.notes));

  const meta = make("div", "task-meta");
  const dueTag = buildDueTag(todo);
  if (dueTag) meta.append(dueTag);
  if (meta.childElementCount > 0) body.append(meta);
  main.append(check, body);

  const footer = make("div", "task-footer");
  const createdLabel = isDone
    ? `完成于 ${formatCreated(todo.completedAt ?? todo.updatedAt)}`
    : `创建于 ${formatCreated(todo.createdAt)}`;
  const created = make("span", "created-at", createdLabel);
  const actions = make("div", "task-actions");

  if (todo.status === "todo") {
    actions.append(
      makeButton("btn-mini btn-mini--brand", "开始处理", {
        iconName: "play",
        text: "开始",
        action: "advance",
      }),
    );
  } else if (todo.status === "doing") {
    actions.append(
      makeButton("btn-mini btn-mini--ok", "标记为已完成", {
        iconName: "check",
        text: "完成",
        action: "advance",
      }),
    );
  } else {
    actions.append(
      makeButton("btn-mini", "恢复到待办", {
        iconName: "undo",
        text: "恢复",
        action: "advance",
      }),
    );
  }
  footer.append(created, actions);

  card.append(top, main, footer);

  card.addEventListener("dragstart", handleDragStart);
  card.addEventListener("dragend", handleDragEnd);
  card.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target === card) {
      event.preventDefault();
      openEdit(todo.id);
    }
  });

  return card;
}

function buildEmptyState(status) {
  const box = make("div", "column-empty");
  box.append(icon("inbox"));

  let message;
  if (state.filter.search || state.filter.priority !== "all") {
    message = "没有符合筛选条件的任务";
  } else if (status === "todo") {
    message = "还没有待办任务，先创建第一个吧";
  } else if (status === "doing") {
    message = "暂无进行中的任务，把卡片拖到这里";
  } else {
    message = "还没有完成的任务";
  }
  box.append(make("span", "", message));
  return box;
}

/* ---------- 渲染 ---------- */

function render() {
  const today = todayISO();
  const stats = getStats(state.todos, today);
  const visible = queryTodos(state.todos, state.filter);
  const groups = groupTodos(visible);

  els.statTotal.textContent = String(stats.total);
  els.statDoing.textContent = String(stats.doing);
  els.statToday.textContent = String(stats.dueToday);
  els.statOverdue.textContent = String(stats.overdue);
  els.statOverdue.classList.toggle("is-alert", stats.overdue > 0);

  els.onboarding.hidden = stats.total > 0;
  els.clearDone.disabled = stats.done === 0;
  els.clearDoneLabel.textContent =
    stats.done > 0 ? `清除已完成 (${stats.done})` : "清除已完成";

  for (const status of STATUSES) {
    const list = els.lists[status];
    const items = groups[status];
    list.replaceChildren();
    els.counts[status].textContent = String(items.length);
    if (items.length === 0) {
      list.append(buildEmptyState(status));
    } else {
      const fragment = document.createDocumentFragment();
      for (const todo of items) fragment.append(buildCard(todo));
      list.append(fragment);
    }
  }

  const active = stats.todo + stats.doing;
  document.title = active > 0 ? `待办工作台 · ${active} 项待办` : "待办工作台";
}

/* ---------- 对话框 ---------- */

function clearFormError() {
  els.formError.hidden = true;
  els.formError.textContent = "";
}

function showFormError(message) {
  els.formError.textContent = message;
  els.formError.hidden = false;
}

function selectedPriority() {
  return els.form.querySelector('input[name="priority"]:checked')?.value ?? "medium";
}

function openCreate(status = "todo") {
  state.mode = "create";
  state.editingId = null;
  els.form.reset();
  els.taskStatus.value = STATUSES.includes(status) ? status : "todo";
  els.dialogTitle.textContent = "新建任务";
  els.dialogHint.textContent = "把事情写下来，然后一步一步完成它。";
  els.dialogSubmit.textContent = "保存任务";
  clearFormError();
  els.dialog.showModal();
  window.requestAnimationFrame(() => els.taskTitle.focus());
}

function openEdit(id) {
  const todo = state.todos.find((item) => item.id === id);
  if (!todo) return;
  state.mode = "edit";
  state.editingId = id;
  els.form.reset();
  els.taskTitle.value = todo.title;
  els.taskNotes.value = todo.notes;
  els.taskDue.value = todo.dueDate;
  els.taskStatus.value = todo.status;
  const priorityInput = els.form.querySelector(
    `input[name="priority"][value="${todo.priority}"]`,
  );
  if (priorityInput) priorityInput.checked = true;
  els.dialogTitle.textContent = "编辑任务";
  els.dialogHint.textContent = "调整任务信息，或把它移动到新的状态。";
  els.dialogSubmit.textContent = "保存修改";
  clearFormError();
  els.dialog.showModal();
  window.requestAnimationFrame(() => {
    els.taskTitle.focus();
    els.taskTitle.select();
  });
}

function closeDialog() {
  if (els.dialog.open) els.dialog.close();
}

function handleSubmit(event) {
  event.preventDefault();
  const title = els.taskTitle.value.trim();
  if (!title) {
    showFormError("任务标题不能为空");
    els.taskTitle.focus();
    return;
  }

  const payload = {
    title,
    notes: els.taskNotes.value,
    priority: selectedPriority(),
    dueDate: els.taskDue.value,
    status: els.taskStatus.value,
  };

  try {
    if (state.mode === "create") {
      state.todos = addTodo(state.todos, payload);
      showToast("任务已创建");
    } else {
      state.todos = updateTodo(state.todos, state.editingId, payload);
      showToast("任务已更新");
    }
    persist();
    closeDialog();
    render();
  } catch (error) {
    showFormError(error instanceof Error ? error.message : "保存失败，请重试");
  }
}

/* ---------- 任务操作 ---------- */

function deleteTodo(id) {
  const todo = state.todos.find((item) => item.id === id);
  if (!todo) return;
  if (!window.confirm(`确定删除「${todo.title}」吗？此操作无法撤销。`)) return;
  state.todos = removeTodo(state.todos, id);
  persist();
  render();
  showToast("任务已删除");
}

function advanceTodo(todo) {
  const next =
    todo.status === "todo" ? "doing" : todo.status === "doing" ? "done" : "todo";
  state.todos = moveTodo(state.todos, todo.id, next);
  persist();
  render();
  if (next === "done") {
    showToast("已完成，做得好！");
  } else if (next === "doing") {
    showToast("已开始处理");
  } else {
    showToast("任务已恢复");
  }
}

function toggleTodo(todo) {
  state.todos = toggleDone(state.todos, todo.id);
  persist();
  render();
  showToast(todo.status === "done" ? "任务已恢复为待办" : "已标记为完成");
}

function handleBoardClick(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const card = button.closest(".task-card");
  if (!card) return;
  const todo = state.todos.find((item) => item.id === card.dataset.id);
  if (!todo) return;

  switch (button.dataset.action) {
    case "edit":
      openEdit(todo.id);
      break;
    case "delete":
      deleteTodo(todo.id);
      break;
    case "advance":
      advanceTodo(todo);
      break;
    case "toggle":
      toggleTodo(todo);
      break;
    default:
      break;
  }
}

function handleClearDone() {
  const doneCount = state.todos.filter((todo) => todo.status === "done").length;
  if (doneCount === 0) return;
  if (!window.confirm(`确定清除全部 ${doneCount} 个已完成任务吗？`)) return;
  state.todos = clearCompleted(state.todos);
  persist();
  render();
  showToast(`已清除 ${doneCount} 个已完成任务`);
}

/* ---------- 拖拽 ---------- */

function handleDragStart(event) {
  const card = event.currentTarget;
  state.draggedId = card.dataset.id;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", state.draggedId);
  window.requestAnimationFrame(() => card.classList.add("is-dragging"));
}

function handleDragEnd(event) {
  event.currentTarget.classList.remove("is-dragging");
  state.draggedId = null;
  for (const column of els.board.querySelectorAll(".column")) {
    column.classList.remove("is-drag-over");
  }
}

function bindColumns() {
  for (const column of els.board.querySelectorAll(".column")) {
    column.addEventListener("dragover", (event) => {
      if (!state.draggedId) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      column.classList.add("is-drag-over");
    });

    column.addEventListener("dragleave", (event) => {
      if (!column.contains(event.relatedTarget)) {
        column.classList.remove("is-drag-over");
      }
    });

    column.addEventListener("drop", (event) => {
      event.preventDefault();
      column.classList.remove("is-drag-over");
      const id = state.draggedId || event.dataTransfer.getData("text/plain");
      const status = column.dataset.status;
      const todo = state.todos.find((item) => item.id === id);
      if (!todo || todo.status === status) return;
      state.todos = moveTodo(state.todos, id, status);
      persist();
      render();
      showToast(`已移动到「${STATUS_LABELS[status]}」`);
    });
  }
}

/* ---------- 事件绑定 ---------- */

function bindEvents() {
  bindColumns();

  els.themeToggle.addEventListener("click", toggleTheme);
  document.addEventListener("click", (event) => {
    const addButton = event.target.closest("[data-add-status]");
    if (addButton) openCreate(addButton.dataset.addStatus);
  });

  els.searchInput.addEventListener("input", () => {
    state.filter.search = els.searchInput.value;
    render();
  });

  els.priorityFilter.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-priority]");
    if (!button) return;
    state.filter.priority = button.dataset.priority;
    for (const item of els.priorityFilter.querySelectorAll("button")) {
      const active = item === button;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-pressed", String(active));
    }
    render();
  });

  els.board.addEventListener("click", handleBoardClick);
  els.clearDone.addEventListener("click", handleClearDone);
  els.form.addEventListener("submit", handleSubmit);
  els.taskTitle.addEventListener("input", () => {
    if (!els.formError.hidden) clearFormError();
  });

  for (const button of document.querySelectorAll("[data-close-dialog]")) {
    button.addEventListener("click", closeDialog);
  }
  els.dialog.addEventListener("click", (event) => {
    if (event.target === els.dialog) closeDialog();
  });

  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      state.todos = loadTodos();
      render();
    }
  });
}

/* ---------- 初始化 ---------- */

function init() {
  initTheme();
  state.todos = loadTodos();
  els.todayLabel.textContent = new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date());
  bindEvents();
  render();
}

init();
