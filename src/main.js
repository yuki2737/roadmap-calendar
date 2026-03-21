import './styles.css';
import { getFirebaseServices } from './firebase.js';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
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

const TYPES = ['フェーズ', '習慣', 'TODO'];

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
let fbSeedUploaded = false;
let authLock = false;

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
      // Signed out.
      authLock = true;
      fbUid = null;
      fbSeedUploaded = false;
      if (fbUnsub) fbUnsub();
      fbUnsub = null;
      fbSyncReady = false;
      updateAuthUI(null);
      // Force lock: show login modal and prevent other interactions.
      const bg = document.getElementById('modal-bg');
      const isOpen = bg && bg.style.display !== 'none';
      if (!isOpen) openAuthModal('login');
      return;
    }

    authLock = false;
    fbUid = user.uid;
    if (fbUnsub) fbUnsub();
    fbSeedUploaded = false;
    fbSyncReady = false;
    updateAuthUI(user);

    const colRef = collection(_fb.db, 'users', fbUid, 'items');
    fbUnsub = onSnapshot(colRef, (snap) => {
      // Keep backward compatibility: if old "マイルストーン" items exist,
      // we simply exclude them from the app.
      const remoteItems = snap.docs.map((d) => d.data());
      const filteredItems = remoteItems.filter((it) => it.type !== 'マイルストーン');

      // First run: if Firestore is empty, upload local seed data once.
      if (filteredItems.length === 0 && !fbSeedUploaded && items.length > 0) {
        fbSeedUploaded = true;
        items.forEach((it) => {
          const ref = doc(_fb.db, 'users', fbUid, 'items', String(it.id));
          setDoc(ref, toFirestoreItem(it)).catch((e) => {
            console.error(e);
          });
        });
        return;
      }

      items = filteredItems;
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
  if (_fb.firebaseConfigured && !fbUid) {
    openAuthModal('login');
    return;
  }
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
  if (_fb.firebaseConfigured && !fbUid) {
    openAuthModal('login');
    return;
  }
  if (calView === 'month') calDate = new Date(calDate.getFullYear(), calDate.getMonth() + d, 1);
  else if (calView === 'week') calDate = new Date(calDate.getFullYear(), calDate.getMonth(), calDate.getDate() + d * 7);
  else calDate = new Date(calDate.getFullYear(), calDate.getMonth(), calDate.getDate() + d);
  renderCal();
}
function calToday() {
  if (_fb.firebaseConfigured && !fbUid) {
    openAuthModal('login');
    return;
  }
  calDate = new Date(TODAY);
  if (calView === 'month') calDate.setDate(1);
  renderCal();
}
function setCalView(v) {
  if (_fb.firebaseConfigured && !fbUid) {
    openAuthModal('login');
    return;
  }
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
  const viewStartDs = fmt(mStart);
  // Month view: phases are not needed, so exclude them from rendering.
  const rel = items.filter((i) => i.type !== 'フェーズ' && overlaps(i, mStart, mEnd));
  assignRows([...rel]);
  const MAX = 5;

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
      const show = true;
      const bc = barClass(it, d, dow);
      const icon = it.type === '習慣' ? '●' : '▢';
      const phaseMatch = it.title.match(/Phase\s*(\d+)/i);
      const phaseNum = phaseMatch ? `Phase${phaseMatch[1]}` : '';
      const phaseTitle = phaseMatch ? it.title.split(/[：:]/).slice(1).join(':').trim() : it.title;
      const phasePart = phaseNum ? `<span class="phase-pill">${phaseNum}</span>` : '';
      const content =
        it.type === 'フェーズ'
          ? `${phasePart}${phasePart ? ' ' : ''}${phaseTitle}`
          : show
            ? `${icon} ${it.title}`
            : icon;
      bars += `<div class="bar-row"><div class="bar ${bc}${it.done ? ' done' : ''}" style="background:${C.bg};color:${C.fg}" onclick="event.stopPropagation();openEditModal(${it.id})">${content}</div></div>`;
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
  const phaseSorted = items.filter((i) => i.type === 'フェーズ').sort((a, b) => a.start.localeCompare(b.start));
  const phaseIndexById = new Map(phaseSorted.map((ph, idx) => [ph.id, idx]));
  const extractPhaseTitle = (title) => {
    // Expect titles like "Phase 2：xxx" (or "Phase 2:xxx"). If it doesn't match, fallback to removing up to first colon.
    const m = title.match(/Phase\s*\d+\s*[：:]\s*(.*)$/i);
    if (m) return m[1].trim();
    const parts = title.split(/[：:]/);
    return parts.length > 1 ? parts.slice(1).join(':').trim() : title;
  };
  let html = `<div class="week-grid">`;
  for (let i = 0; i < 7; i++) {
    const d = new Date(ws);
    d.setDate(d.getDate() + i);
    const ds = fmt(d),
      isT = ds === fmt(TODAY);
    // Phase indicator (single). TODO/習慣は別枠で出す。
    const phaseForDay = rel.find((it) => it.type === 'フェーズ' && inRange(it, d));
    const here = rel.filter((it) => it.type !== 'フェーズ' && inRange(it, d));

    const MAX_WEEK_BARS = 6;
    const sortedHere = here
      .slice()
      .sort((a, b) => {
        // undone first
        if (a.done !== b.done) return a.done ? 1 : -1;
        // habits before todos
        if (a.type !== b.type) return a.type === '習慣' ? -1 : 1;
        return a.start.localeCompare(b.start);
      });
    const overflow = Math.max(0, sortedHere.length - MAX_WEEK_BARS);
    html += `<div class="week-cell" onclick="openAddOnDate('${ds}')"><div class="week-dn ${isT ? 'today' : ''}">${DOW[d.getDay()]} ${d.getDate()}</div>`;
    if (phaseForDay) {
      const PC = COLORS[phaseForDay.color];
      const idx = phaseIndexById.get(phaseForDay.id);
      const phaseNum = typeof idx === 'number' ? `Phase ${idx}` : 'Phase';
      const phaseTitle = extractPhaseTitle(phaseForDay.title);
      html += `<div class="week-phase-indicator"><span class="phase-pill" style="background:${PC.bg};border-color:${PC.fg};color:${PC.fg}">${phaseNum}</span><span class="week-phase-title">${phaseTitle}</span></div>`;
    }

    sortedHere.slice(0, MAX_WEEK_BARS).forEach((it) => {
      const C = COLORS[it.color];
      const icon = it.type === '習慣' ? '●' : '▢';
      html += `<div class="week-bar${it.done ? ' done' : ''}" style="background:${C.bg};color:${C.fg}" onclick="event.stopPropagation();openEditModal(${it.id})">${icon} ${it.title}</div>`;
    });
    if (overflow) {
      html += `<div class="overflow-tag week-overflow">+${overflow}</div>`;
    }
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
  const todos = items.filter((i) => i.type === 'TODO');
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
    // Show TODOs that overlap this phase period (not only those whose start is inside).
    const phTodos = todos.filter((t) => t.start <= ph.end && t.end >= ph.start);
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
      const C2 = COLORS[Number(t.color) % COLORS.length] || COLORS[0];
      const crosses = t.start < ph.start || t.end > ph.end;
      html += `<div class="todo-item todo-item--accent${t.done ? ' is-done' : ''}" onclick="openEditModal(${t.id})" style="--todo-accent:${C2.fg}">
        <div class="todo-check ${t.done ? 'done' : ''}" onclick="event.stopPropagation();toggleDone(${t.id})">${t.done ? '✓' : ''}</div>
        <div class="todo-text ${t.done ? 'done' : ''}">${t.title}${crosses ? ' <span style="font-size:11px;color:var(--text3)">跨り</span>' : ''}</div>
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
function updateAuthUI(user) {
  const authBtn = document.getElementById('auth-btn');
  const addBtn = document.getElementById('add-btn');
  const userNameBtn = document.getElementById('user-name-btn');
  if (!authBtn || !addBtn) return;

  if (user) {
    authBtn.textContent = 'ログアウト';
    authBtn.onclick = () => logout();
    addBtn.disabled = false;
    if (userNameBtn) {
      const name = user.displayName || localStorage.getItem('lastUsername') || 'ユーザー名未設定';
      userNameBtn.textContent = name;
      userNameBtn.onclick = () => openUsernameModal();
    }
  } else {
    authBtn.textContent = 'ログイン';
    authBtn.onclick = () => openAuthModal('login');
    // Firebase有効な場合は、ログイン前は編集ボタンを無効にする。
    addBtn.disabled = true;
    if (userNameBtn) {
      userNameBtn.textContent = localStorage.getItem('lastUsername') || 'ユーザー名未設定';
      userNameBtn.onclick = () => openAuthModal('login');
    }
  }
}

function openAuthModal(mode = 'login') {
  if (!_fb.firebaseConfigured) {
    alert('Firebaseの設定がありません（.env.local で VITE_FIREBASE_* を設定してください）。');
    return;
  }

  const isSignup = mode === 'signup';
  const suggestedUsername = _fb.auth.currentUser?.displayName || localStorage.getItem('lastUsername') || '';
  const safeUsername = suggestedUsername
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
  document.getElementById('modal-content').innerHTML = `
    <h3>${isSignup ? '新規登録' : 'ログイン'}</h3>
    <div class="form-group">
      <label class="form-label">メールアドレス</label>
      <input class="form-input" id="auth-email" type="email" placeholder="example@example.com" />
    </div>
    <div class="form-group">
      <label class="form-label">パスワード</label>
      <input class="form-input" id="auth-password" type="password" placeholder="パスワード" />
    </div>
    <div class="form-group">
      <label class="form-label">ユーザー名</label>
      <input class="form-input" id="auth-username" type="text" value="${safeUsername}" placeholder="例：Yukki" />
    </div>
    <div class="modal-actions">
      <button class="mbtn mbtn-cancel" onclick="closeModal()">キャンセル</button>
      <button class="mbtn mbtn-save" onclick="submitAuth('${mode}')">${isSignup ? '登録' : 'ログイン'}</button>
    </div>
  `;

  document.getElementById('modal-bg').style.display = 'flex';
  document.body.style.overflow = 'hidden';
  setTimeout(() => {
    const el = document.getElementById('auth-email');
    if (el) el.focus();
  }, 0);
}

async function submitAuth(mode) {
  if (!_fb.firebaseConfigured) return;

  const email = document.getElementById('auth-email')?.value.trim();
  const password = document.getElementById('auth-password')?.value || '';

  if (!email || !password) {
    alert('メールアドレスとパスワードを入力してください。');
    return;
  }

  try {
    if (mode === 'signup') {
      await createUserWithEmailAndPassword(_fb.auth, email, password);
    } else {
      await signInWithEmailAndPassword(_fb.auth, email, password);
    }

    const unameEl = document.getElementById('auth-username');
    const username = unameEl ? unameEl.value.trim() : '';
    if (username) {
      await updateProfile(_fb.auth.currentUser, { displayName: username });
      localStorage.setItem('lastUsername', username);
    }

    authLock = false;
    updateAuthUI(_fb.auth.currentUser);
    closeModal();
  } catch (e) {
    console.error(e);
    alert(e?.message || '認証に失敗しました');
  }
}

async function logout() {
  if (!_fb.firebaseConfigured) return;
  try {
    await signOut(_fb.auth);
  } catch (e) {
    console.error(e);
    alert(e?.message || 'ログアウトに失敗しました');
  }
}

function openUsernameModal() {
  if (!_fb.firebaseConfigured) {
    alert('Firebaseの設定がありません。');
    return;
  }

  if (!fbUid) {
    openAuthModal('login');
    return;
  }

  const current = _fb.auth.currentUser?.displayName || localStorage.getItem('lastUsername') || '';
  document.getElementById('modal-content').innerHTML = `
    <h3>ユーザー名の設定</h3>
    <div class="form-group">
      <label class="form-label">ユーザー名</label>
      <input class="form-input" id="u-name" type="text" value="${current
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;')}" placeholder="例：Yukki" />
    </div>
    <div class="modal-actions">
      <button class="mbtn mbtn-cancel" onclick="closeModal()">キャンセル</button>
      <button class="mbtn mbtn-save" onclick="submitUsername()">保存</button>
    </div>
  `;

  document.getElementById('modal-bg').style.display = 'flex';
  document.body.style.overflow = 'hidden';
  setTimeout(() => {
    const el = document.getElementById('u-name');
    if (el) el.focus();
  }, 0);
}

async function submitUsername() {
  if (!fbUid) {
    openAuthModal('login');
    return;
  }

  const el = document.getElementById('u-name');
  const username = el ? el.value.trim() : '';
  if (!username) {
    alert('ユーザー名を入力してください。');
    return;
  }

  try {
    await updateProfile(_fb.auth.currentUser, { displayName: username });
    localStorage.setItem('lastUsername', username);
    updateAuthUI(_fb.auth.currentUser);
    closeModal();
  } catch (e) {
    console.error(e);
    alert(e?.message || 'ユーザー名の保存に失敗しました');
  }
}

function updateThemeBtn() {
  const btn = document.getElementById('theme-btn');
  if (!btn) return;
  btn.textContent = document.body.dataset.theme === 'light' ? 'ダーク' : 'ライト';
}

function applyTheme(theme) {
  document.body.dataset.theme = theme;
  localStorage.setItem('theme', theme);
  updateThemeBtn();
}

function initTheme() {
  const saved = localStorage.getItem('theme');
  if (saved === 'light' || saved === 'dark') {
    applyTheme(saved);
    return;
  }
  const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
  applyTheme(prefersLight ? 'light' : 'dark');
}

function toggleTheme() {
  const cur = document.body.dataset.theme || 'dark';
  applyTheme(cur === 'light' ? 'dark' : 'light');
}

function openAddModal() {
  if (_fb.firebaseConfigured && !fbUid) {
    openAuthModal('login');
    return;
  }
  showModal(null, { start: fmt(TODAY), end: fmt(TODAY) });
}
function openAddOnDate(ds) {
  if (_fb.firebaseConfigured && !fbUid) {
    openAuthModal('login');
    return;
  }
  showModal(null, { start: ds, end: ds });
}
function openAddForPhase(start, end) {
  if (_fb.firebaseConfigured && !fbUid) {
    openAuthModal('login');
    return;
  }
  showModal(null, { start, end, type: 'TODO' });
}
function openAddHabit() {
  if (_fb.firebaseConfigured && !fbUid) {
    openAuthModal('login');
    return;
  }
  showModal(null, { start: fmt(TODAY), end: fmt(TODAY), type: '習慣' });
}
function openEditModal(id) {
  if (_fb.firebaseConfigured && !fbUid) {
    openAuthModal('login');
    return;
  }
  const item = items.find((i) => i.id === id);
  if (item) showModal(item, {});
}
function openDateEditModal(id, field) {
  if (_fb.firebaseConfigured && !fbUid) {
    openAuthModal('login');
    return;
  }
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
    openAuthModal('login');
    return;
  }

  // Enforce "phases do not overlap (by date range)".
  // Date strings are ISO (YYYY-MM-DD), so lexicographical compare works.
  if (_selType === 'フェーズ') {
    const excludeId = id === null ? null : id;
    const otherPhases = items.filter((it) => it.type === 'フェーズ' && (excludeId === null ? true : it.id !== excludeId));
    const hasOverlap = otherPhases.some((ph) => start <= ph.end && end >= ph.start);
    if (hasOverlap) {
      alert('フェーズの期間が既存フェーズと重複しています。期間を調整してください。');
      return;
    }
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
    openAuthModal('login');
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
    openAuthModal('login');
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
  if (authLock) return;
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
initTheme();
renderCal();
updateAuthUI(null);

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
  openAuthModal,
  openUsernameModal,
  submitUsername,
  submitAuth,
  logout,
  toggleTheme,
  selColor,
  selType,
  saveItem,
  delItem,
  toggleDone,
  closeModal,
});

