import './styles.css';
import { getFirebaseServices } from './firebase.js';
import { onAuthStateChanged, signInAnonymously } from 'firebase/auth';
import { collection, deleteDoc, doc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';

const TODAY = new Date();
TODAY.setHours(0, 0, 0, 0);

let calDate = new Date(TODAY);
calDate.setDate(1);
let calView = 'month';
let currentPage = 'calendar';

const COLORS = [
  { key: 'phase0', bg: 'rgba(74,155,127,0.18)', fg: '#4a9b7f', label: 'グリーン' },
  { key: 'phase1', bg: 'rgba(107,143,212,0.18)', fg: '#6b8fd4', label: 'ブルー' },
  { key: 'phase2', bg: 'rgba(196,125,74,0.18)', fg: '#c47d4a', label: 'オレンジ' },
  { key: 'vision', bg: 'rgba(166,123,196,0.18)', fg: '#a67bc4', label: 'パープル' },
  { key: 'habit', bg: 'rgba(212,160,74,0.18)', fg: '#d4a04a', label: 'ゴールド' },
  { key: 'todo', bg: 'rgba(122,184,212,0.18)', fg: '#7ab8d4', label: 'シアン' },
];

const TYPES = ['フェーズ', '習慣', 'TODO', 'マイルストーン'];

let items = [
  {
    id: 1,
    title: 'Phase 0：最初のアウトプットを出す',
    type: 'フェーズ',
    start: '2026-03-01',
    end: '2026-05-31',
    color: 0,
    done: false,
    notes: '方向性を1つ決め、小さくても世に出す',
  },
  {
    id: 2,
    title: 'Phase 1：基盤と実績の種をつくる',
    type: 'フェーズ',
    start: '2026-06-01',
    end: '2026-12-31',
    color: 1,
    done: false,
    notes: 'Techスキル・英語・身体・信頼を同時に育てる',
  },
  {
    id: 3,
    title: 'Phase 2：プロダクト・事業を持つ',
    type: 'フェーズ',
    start: '2027-01-01',
    end: '2028-12-31',
    color: 2,
    done: false,
    notes: '貢献の規模を広げ、実業家としての軸をつくる',
  },
  { id: 4, title: '筋トレ毎日', type: '習慣', start: '2026-03-10', end: '2026-12-31', color: 4, done: false },
  { id: 5, title: '英語学習', type: '習慣', start: '2026-03-15', end: '2026-12-31', color: 4, done: false },
  {
    id: 6,
    title: 'Research Agent MVP作成',
    type: 'TODO',
    start: '2026-03-20',
    end: '2026-04-15',
    color: 5,
    done: false,
  },
  {
    id: 7,
    title: 'Cogno：Notion連携完成',
    type: 'TODO',
    start: '2026-03-25',
    end: '2026-04-10',
    color: 5,
    done: false,
  },
  {
    id: 8,
    title: '週次振り返りの習慣を確立',
    type: 'TODO',
    start: '2026-03-10',
    end: '2026-03-31',
    color: 3,
    done: false,
  },
];

let nid = 20;

// ───────────────────────────────────────
// Firebase (Anonymous Auth + Firestore)
// ───────────────────────────────────────
const _fb = getFirebaseServices();
let fbUid = null;
let fbUnsub = null;
let fbSyncReady = !_fb.firebaseConfigured;
let fbSignInAttempted = false;
let fbSeedUploaded = false;

function toFirestoreItem(it) {
  return {
    id: it.id,
    title: it.title,
    type: it.type,
    start: it.start,
    end: it.end,
    color: it.color,
    done: !!it.done,
    notes: it.notes || '',
  };
}

if (_fb.firebaseConfigured) {
  onAuthStateChanged(_fb.auth, (user) => {
    if (!user) {
      // Anonymous sign-in: only runs once (or no-ops if already signed in).
      if (!fbSignInAttempted) {
        fbSignInAttempted = true;
        signInAnonymously(_fb.auth).catch(() => {});
      }
      return;
    }

    fbUid = user.uid;
    if (fbUnsub) fbUnsub();
    fbSyncReady = false;

    const colRef = collection(_fb.db, 'users', fbUid, 'items');
    fbUnsub = onSnapshot(colRef, (snap) => {
      const remoteItems = snap.docs.map((d) => d.data());

      // First run: if Firestore is empty, upload local seed data once.
      if (remoteItems.length === 0 && !fbSeedUploaded && items.length > 0) {
        fbSeedUploaded = true;
        items.forEach((it) => {
          const ref = doc(_fb.db, 'users', fbUid, 'items', String(it.id));
          setDoc(ref, toFirestoreItem(it)).catch((e) => {
            console.error(e);
          });
        });
        return;
      }

      items = remoteItems;
      nid = items.reduce((mx, it) => Math.max(mx, Number(it.id) || 0), 0) + 1;
      fbSyncReady = true;

      if (currentPage === 'calendar') renderCal();
      else renderRoadmap();
    });
  });
}

// ───────────────────────────────────────
// UTIL
// ───────────────────────────────────────
function fmt(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseD(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function inRange(item, d) {
  return item.start <= fmt(d) && fmt(d) <= item.end;
}
function overlaps(item, a, b) {
  return item.start <= fmt(b) && item.end >= fmt(a);
}

// ───────────────────────────────────────
// PAGE SWITCH
// ───────────────────────────────────────
const TAB_LABELS = { calendar: 'カレンダー', roadmap: 'ロードマップ' };

function switchPage(p) {
  currentPage = p;
  document.querySelectorAll('.page').forEach((el) => el.classList.remove('active'));
  document.querySelectorAll('.tab').forEach((el) => el.classList.remove('active'));
  document.getElementById('page-' + p).classList.add('active');
  document.querySelectorAll('.tab').forEach((el) => {
    if (el.textContent.trim() === TAB_LABELS[p]) el.classList.add('active');
  });
  if (p === 'calendar') renderCal();
  else renderRoadmap();
}

// ───────────────────────────────────────
// CALENDAR
// ───────────────────────────────────────
function calNav(d) {
  if (calView === 'month') calDate = new Date(calDate.getFullYear(), calDate.getMonth() + d, 1);
  else if (calView === 'week') calDate = new Date(calDate.getFullYear(), calDate.getMonth(), calDate.getDate() + d * 7);
  else calDate = new Date(calDate.getFullYear(), calDate.getMonth(), calDate.getDate() + d);
  renderCal();
}
function calToday() {
  calDate = new Date(TODAY);
  if (calView === 'month') calDate.setDate(1);
  renderCal();
}
function setCalView(v) {
  calView = v;
  document.querySelectorAll('.vs-btn').forEach((b) =>
    b.classList.toggle('active', b.textContent === { month: '月', week: '週', day: '日' }[v]),
  );
  renderCal();
}

function assignRows(its) {
  const rows = [];
  its.sort((a, b) => a.start.localeCompare(b.start)).forEach((item) => {
    let r = 0;
    while (rows[r] && rows[r].some((e) => overlaps(item, parseD(e.start), parseD(e.end)))) r++;
    if (!rows[r]) rows[r] = [];
    rows[r].push(item);
    item._row = r;
  });
}

function barClass(item, d, dow) {
  const ds = fmt(d);
  const isSt = item.start === ds,
    isEn = item.end === ds;
  const isContL = !isSt && dow === 0,
    isContR = !isEn && dow === 6;
  if (isSt && isEn) return 'se';
  if (isSt && isContR) return 'cr';
  if (isContL && isEn) return 'cl';
  if (isContL && isContR) return 'cb';
  if (isSt) return 's';
  if (isEn) return 'e';
  if (isContL) return 'cl';
  if (isContR) return 'cr';
  return 'cont';
}

function renderCal() {
  if (calView === 'month') renderMonth();
  else if (calView === 'week') renderWeek();
  else renderDay();
}

function renderMonth() {
  const y = calDate.getFullYear(),
    m = calDate.getMonth();
  document.getElementById('cal-title').textContent = `${y}年${m + 1}月`;
  const first = new Date(y, m, 1),
    sd = first.getDay(),
    dim = new Date(y, m + 1, 0).getDate(),
    pdim = new Date(y, m, 0).getDate();
  const mStart = new Date(y, m, 1 - sd),
    mEnd = new Date(y, m + 1, 7 - ((dim + sd) % 7 || 7));
  const rel = items.filter((i) => overlaps(i, mStart, mEnd));
  assignRows([...rel]);
  const MAX = 3;

  const DOW = ['日', '月', '火', '水', '木', '金', '土'];
  let cells = [];
  for (let i = 0; i < sd; i++) cells.push({ d: new Date(y, m - 1, pdim - sd + 1 + i), other: true });
  for (let i = 1; i <= dim; i++) cells.push({ d: new Date(y, m, i), other: false });
  while (cells.length % 7) {
    const l = cells[cells.length - 1].d;
    cells.push({ d: new Date(l.getTime() + 86400000), other: true });
  }

  let html = `<div class="dow-row">${DOW.map((d) => `<div class="dow-cell">${d}</div>`).join('')}</div><div class="month-grid">`;
  cells.forEach(({ d, other }) => {
    const ds = fmt(d),
      isToday = ds === fmt(TODAY),
      dow = d.getDay();
    const here = rel.filter((i) => inRange(i, d)).sort((a, b) => a._row - b._row);
    const maxRow = here.length ? Math.max(...here.map((i) => i._row)) : 0;
    const over = here.filter((i) => i._row >= MAX).length;
    let bars = '';
    for (let row = 0; row < Math.min(MAX, maxRow + 1); row++) {
      const it = here.find((i) => i._row === row);
      if (!it) {
        bars += `<div class="bar-row"></div>`;
        continue;
      }
      const C = COLORS[it.color];
      const show = it.start === ds || dow === 0;
      const bc = barClass(it, d, dow);
      bars += `<div class="bar-row"><div class="bar ${bc}${it.done ? ' done' : ''}" style="background:${C.bg};color:${C.fg}" onclick="event.stopPropagation();openEditModal(${it.id})">${show ? it.title : ''}</div></div>`;
    }
    if (over) bars += `<div class="overflow-tag">+${over}</div>`;
    html += `<div class="day-cell ${other ? 'dim' : ''} ${isToday ? 'today' : ''}" onclick="openAddOnDate('${ds}')"><div class="dn">${d.getDate()}</div>${bars}</div>`;
  });
  html += '</div>';
  document.getElementById('cal-body').innerHTML = html;
}

function renderWeek() {
  const ws = new Date(calDate);
  ws.setDate(ws.getDate() - ws.getDay());
  const we = new Date(ws);
  we.setDate(we.getDate() + 6);
  const fmts = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
  document.getElementById('cal-title').textContent = `${fmts(ws)} 〜 ${fmts(we)}`;
  const DOW = ['日', '月', '火', '水', '木', '金', '土'];
  const rel = items.filter((i) => overlaps(i, ws, we));
  let html = `<div class="dow-row">`;
  for (let i = 0; i < 7; i++) {
    const d = new Date(ws);
    d.setDate(d.getDate() + i);
    const isT = fmt(d) === fmt(TODAY);
    html += `<div class="dow-cell" style="${isT ? 'color:var(--accent)' : ''}">${DOW[d.getDay()]} ${d.getDate()}</div>`;
  }
  html += `</div><div class="week-grid">`;
  for (let i = 0; i < 7; i++) {
    const d = new Date(ws);
    d.setDate(d.getDate() + i);
    const ds = fmt(d),
      isT = ds === fmt(TODAY);
    const here = rel.filter((it) => inRange(it, d));
    html += `<div class="week-cell" onclick="openAddOnDate('${ds}')"><div class="week-dn ${isT ? 'today' : ''}">${d.getDate()}</div>`;
    here.forEach((it) => {
      const C = COLORS[it.color];
      html += `<div class="week-bar${it.done ? ' done' : ''}" style="background:${C.bg};color:${C.fg}" onclick="event.stopPropagation();openEditModal(${it.id})">${it.title}</div>`;
    });
    html += `</div>`;
  }
  html += `</div>`;
  document.getElementById('cal-body').innerHTML = html;
}

function renderDay() {
  const ds = fmt(calDate);
  const DOW = '日月火水木金土';
  document.getElementById('cal-title').textContent = `${calDate.getFullYear()}年${calDate.getMonth() + 1}月${calDate.getDate()}日（${DOW[calDate.getDay()]}）`;
  const here = items.filter((i) => inRange(i, calDate));
  let html = `<div class="day-view-wrap">`;
  if (!here.length) {
    html += `<div class="day-no-task">この日にタスクはありません<br><span style="font-size:12px;margin-top:6px;display:block;color:var(--text3)">クリックして追加</span></div>`;
  }
  here.forEach((it) => {
    const C = COLORS[it.color];
    const span = Math.round((parseD(it.end) - parseD(it.start)) / 86400000) + 1;
    const rem = Math.max(0, Math.round((parseD(it.end) - calDate) / 86400000) + 1);
    html += `<div class="day-item${it.done ? ' done' : ''}" style="border-left-color:${C.fg}" onclick="openEditModal(${it.id})">
      <div style="width:8px;height:8px;border-radius:50%;background:${C.fg};flex-shrink:0"></div>
      <div style="flex:1"><div class="day-item-title${it.done ? ' done' : ''}">${it.title}</div>
        <div class="day-item-sub">${it.type}　${it.start} 〜 ${it.end}　${span}日間 残${rem}日</div></div>
    </div>`;
  });
  html += `</div>`;
  document.getElementById('cal-body').innerHTML = html;
}

// ───────────────────────────────────────
// ROADMAP
// ───────────────────────────────────────
function renderRoadmap() {
  const phases = items.filter((i) => i.type === 'フェーズ').sort((a, b) => a.start.localeCompare(b.start));
  const habits = items.filter((i) => i.type === '習慣');
  const todos = items.filter((i) => i.type === 'TODO' || i.type === 'マイルストーン');
  const PHASE_COLORS = [
    { bg: 'var(--phase0bg)', border: 'var(--phase0border)', fg: 'var(--phase0)', badge: 'rgba(74,155,127,.25)', badgeFg: '#4a9b7f' },
    { bg: 'var(--phase1bg)', border: 'var(--phase1border)', fg: 'var(--phase1)', badge: 'rgba(107,143,212,.25)', badgeFg: '#6b8fd4' },
    { bg: 'var(--phase2bg)', border: 'var(--phase2border)', fg: 'var(--phase2)', badge: 'rgba(196,125,74,.25)', badgeFg: '#c47d4a' },
    { bg: 'var(--visionbg)', border: 'var(--visionborder)', fg: 'var(--vision)', badge: 'rgba(166,123,196,.25)', badgeFg: '#a67bc4' },
  ];

  let html = `
  <div class="polaris-card">
    <div class="polaris-label">北極星</div>
    <div class="polaris-title">テクノロジーで世界に貢献する実業家として、余裕とかっこよさを持って生きる</div>
    <div class="polaris-sub">多くの人を幸せにし、自己効力感に満ちた人生を体現する</div>
  </div>
  <div class="rm-section">
    <div class="rm-section-label">フェーズ別ロードマップ</div>`;

  phases.forEach((ph, pi) => {
    const C = PHASE_COLORS[pi % PHASE_COLORS.length];
    const phTodos = todos.filter((t) => t.start >= ph.start && t.start <= ph.end);
    html += `<div class="phase-card" style="background:${C.bg};border-color:${C.border}">
      <div class="phase-header">
        <div class="phase-badge" style="background:${C.badge};color:${C.badgeFg}">Phase ${pi}</div>
        <div class="phase-title-wrap">
          <div class="phase-title" onclick="openEditModal(${ph.id})" style="cursor:pointer">${ph.title}</div>
          ${ph.notes ? `<div class="phase-sub">${ph.notes}</div>` : ''}
          <div class="phase-dates">
            <span class="date-pill" onclick="openDateEditModal(${ph.id},'start')">${ph.start}</span>
            <span style="color:var(--text3)">→</span>
            <span class="date-pill" onclick="openDateEditModal(${ph.id},'end')">${ph.end}</span>
          </div>
        </div>
      </div>
      <div class="phase-todos">`;

    phTodos.forEach((t) => {
      const C2 = COLORS[t.color];
      html += `<div class="todo-item" onclick="openEditModal(${t.id})">
        <div class="todo-check ${t.done ? 'done' : ''}" onclick="event.stopPropagation();toggleDone(${t.id})">${t.done ? '✓' : ''}</div>
        <div class="todo-text ${t.done ? 'done' : ''}">${t.title}</div>
        <div class="todo-dates">
          <span class="todo-date-pill" onclick="event.stopPropagation();openDateEditModal(${t.id},'start')">${t.start}</span>
          <span style="color:var(--text3)">〜</span>
          <span class="todo-date-pill" onclick="event.stopPropagation();openDateEditModal(${t.id},'end')">${t.end}</span>
        </div>
      </div>`;
    });
    html += `<button class="add-todo-btn" onclick="openAddForPhase('${ph.start}','${ph.end}')">＋ TODOを追加</button>
      </div>
    </div>`;
  });

  html += `<button class="add-todo-btn" style="padding:8px 12px;font-size:13px;color:var(--text2)" onclick="openAddModal()">＋ 新しいフェーズを追加</button>
  </div>
  <div class="rm-section">
    <div class="rm-section-label">習慣トラッキング</div>
    <div class="habit-grid">`;

  habits.forEach((h) => {
    const C = COLORS[h.color];
    html += `<div class="habit-card" onclick="openEditModal(${h.id})">
      <div class="habit-dot" style="background:${C.fg}"></div>
      <div style="flex:1">
        <div class="habit-name">${h.title}</div>
        <div class="habit-dates">${h.start} 〜 ${h.end}</div>
      </div>
    </div>`;
  });

  html += `</div>
    <button class="add-todo-btn" style="margin-top:8px;font-size:13px;color:var(--text2)" onclick="openAddHabit()">＋ 習慣を追加</button>
  </div>`;

  document.getElementById('rm-wrap').innerHTML = html;
}

// ───────────────────────────────────────
// MODAL
// ───────────────────────────────────────
function openAddModal() {
  showModal(null, { start: fmt(TODAY), end: fmt(TODAY) });
}
function openAddOnDate(ds) {
  showModal(null, { start: ds, end: ds });
}
function openAddForPhase(start, end) {
  showModal(null, { start, end, type: 'TODO' });
}
function openAddHabit() {
  showModal(null, { start: fmt(TODAY), end: fmt(TODAY), type: '習慣' });
}
function openEditModal(id) {
  const item = items.find((i) => i.id === id);
  if (item) showModal(item, {});
}
function openDateEditModal(id, field) {
  const item = items.find((i) => i.id === id);
  if (!item) return;
  showModal(item, { focusField: field });
}

let _selColor = 0,
  _selType = 'TODO';

function showModal(item, defaults) {
  const isEdit = !!item;
  const ti = isEdit ? item.title : '';
  const st = isEdit ? item.start : defaults.start || fmt(TODAY);
  const en = isEdit ? item.end : defaults.end || fmt(TODAY);
  const ty = isEdit ? item.type : defaults.type || 'TODO';
  const co = isEdit ? item.color : 0;
  const nt = isEdit ? item.notes || '' : '';

  _selColor = co;
  _selType = ty;

  const colorDots = COLORS.map((c, i) => `<div class="color-opt ${i === co ? 'sel' : ''}" style="background:${c.fg}" onclick="selColor(${i})" data-ci="${i}"></div>`).join('');

  // Note: the style for active type button is applied in selType() too, but keep default for initial render.
  const safeTypeBtns = TYPES.map(
    (t) =>
      `<button class="type-btn ${t === ty ? 'active' : ''}" style="${t === ty ? 'background:var(--surface3);color:var(--text)' : ''}" onclick="selType('${t}')" data-ty="${t}">${t}</button>`,
  ).join('');

  document.getElementById('modal-content').innerHTML = `
    <h3>${isEdit ? '編集' : '新規追加'}</h3>
    <div class="form-group"><label class="form-label">タイトル</label><input class="form-input" id="f-title" value="${ti}" placeholder="例：筋トレ毎日"></div>
    <div class="form-group"><label class="form-label">種類</label><div class="type-row" id="type-row">${safeTypeBtns}</div></div>
    <div class="form-group"><label class="form-label">期間</label>
      <div class="date-row">
        <div><label class="form-label">開始</label><input class="form-input" id="f-start" type="date" value="${st}"></div>
        <div class="date-sep">〜</div>
        <div><label class="form-label">終了</label><input class="form-input" id="f-end" type="date" value="${en}"></div>
      </div>
    </div>
    <div class="form-group"><label class="form-label">カラー</label><div class="color-row" id="color-row">${colorDots}</div></div>
    <div class="form-group"><label class="form-label">メモ</label><input class="form-input" id="f-notes" value="${nt}" placeholder="補足メモ（任意）"></div>
    ${isEdit ? `<div class="form-group"><label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;color:var(--text2)"><input type="checkbox" id="f-done" ${item.done ? 'checked' : ''}> 完了済みにする</label></div>` : ''}
    <div class="modal-actions">
      ${isEdit ? `<button class="mbtn mbtn-del" onclick="delItem(${item.id})">削除</button>` : ''}
      <button class="mbtn mbtn-cancel" onclick="closeModal()">キャンセル</button>
      <button class="mbtn mbtn-save" onclick="saveItem(${isEdit ? item.id : 'null'})">${isEdit ? '保存' : '追加'}</button>
    </div>`;

  document.getElementById('modal-bg').style.display = 'flex';

  // UX: prevent background scroll while modal is open.
  document.body.style.overflow = 'hidden';

  if (defaults.focusField === 'start') document.getElementById('f-start').focus();
  if (defaults.focusField === 'end') document.getElementById('f-end').focus();
}

function selColor(i) {
  _selColor = i;
  document.querySelectorAll('.color-opt').forEach((el) => {
    const ci = parseInt(el.dataset.ci);
    el.classList.toggle('sel', ci === i);
  });
}
function selType(t) {
  _selType = t;
  document.querySelectorAll('.type-btn').forEach((el) => {
    const active = el.dataset.ty === t;
    el.classList.toggle('active', active);
    el.style.background = active ? 'var(--surface3)' : '';
    el.style.color = active ? 'var(--text)' : '';
  });
}

async function saveItem(id) {
  const title = document.getElementById('f-title').value.trim();
  if (!title) return;
  const start = document.getElementById('f-start').value;
  const end = document.getElementById('f-end').value;
  if (!start || !end || start > end) {
    alert('終了日は開始日以降を指定してください');
    return;
  }
  const notes = document.getElementById('f-notes').value;

  if (_fb.firebaseConfigured && !fbUid) {
    alert('Firebaseのログイン待ちです。少しお待ちください。');
    return;
  }

  if (id === null) {
    const newId = nid++;
    const newItem = { id: newId, title, type: _selType, start, end, color: _selColor, done: false, notes };

    // Optimistic UI update (then Firestore will sync via onSnapshot).
    items.push(newItem);
    if (currentPage === 'calendar') renderCal();
    else renderRoadmap();

    if (_fb.firebaseConfigured) {
      const ref = doc(_fb.db, 'users', fbUid, 'items', String(newId));
      setDoc(ref, newItem).catch((e) => {
        console.error(e);
        alert('保存に失敗しました');
      });
    }
  } else {
    const it = items.find((i) => i.id === id);
    if (it) {
      const dc = document.getElementById('f-done');
      const updated = {
        id: it.id,
        title,
        type: _selType,
        start,
        end,
        color: _selColor,
        done: dc ? dc.checked : !!it.done,
        notes,
      };

      // Optimistic UI update.
      Object.assign(it, updated);
      if (currentPage === 'calendar') renderCal();
      else renderRoadmap();

      if (_fb.firebaseConfigured) {
        const ref = doc(_fb.db, 'users', fbUid, 'items', String(it.id));
        setDoc(ref, updated).catch((e) => {
          console.error(e);
          alert('保存に失敗しました');
        });
      }
    }
  }

  closeModal();
  if (currentPage === 'calendar') renderCal();
  else renderRoadmap();
}

async function delItem(id) {
  if (_fb.firebaseConfigured && !fbUid) {
    alert('Firebaseのログイン待ちです。少しお待ちください。');
    return;
  }

  items = items.filter((i) => i.id !== id);
  closeModal();
  if (currentPage === 'calendar') renderCal();
  else renderRoadmap();

  if (_fb.firebaseConfigured) {
    const ref = doc(_fb.db, 'users', fbUid, 'items', String(id));
    deleteDoc(ref).catch((e) => {
      console.error(e);
      alert('削除に失敗しました');
    });
  }
}

async function toggleDone(id) {
  if (_fb.firebaseConfigured && !fbUid) {
    alert('Firebaseのログイン待ちです。少しお待ちください。');
    return;
  }

  const it = items.find((i) => i.id === id);
  if (it) {
    it.done = !it.done;
    renderRoadmap();

    if (_fb.firebaseConfigured) {
      const ref = doc(_fb.db, 'users', fbUid, 'items', String(id));
      updateDoc(ref, { done: it.done }).catch((e) => {
        console.error(e);
        alert('更新に失敗しました');
      });
    }
  }
}

function closeModal() {
  document.getElementById('modal-bg').style.display = 'none';
  document.body.style.overflow = '';
}

// ESC to close modal.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const bg = document.getElementById('modal-bg');
  if (bg && bg.style.display !== 'none') closeModal();
});

// init
renderCal();

// Make functions available for inline onclick handlers.
Object.assign(window, {
  switchPage,
  calNav,
  calToday,
  setCalView,
  openAddModal,
  openAddOnDate,
  openAddForPhase,
  openAddHabit,
  openEditModal,
  openDateEditModal,
  selColor,
  selType,
  saveItem,
  delItem,
  toggleDone,
  closeModal,
});

