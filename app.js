/* =========================================================
   心屿 · 心理老师工作台
   本地优先 | 课程表 / 个案与记录 / 危机留痕 / 我的想法 / 资料库 / 手机伴侣
   ========================================================= */
(function () {
'use strict';

/* ---------- 常量 ---------- */
var STORE_KEY = 'psy_teacher_workbench_v2';
var OLD_KEY = 'psy_teacher_workbench_v1';
var FIRED_KEY = 'psy_fired_v2';
var API_BASE = 'https://textdb.online';
var CATEGORIES = ['理论', '技术', '督导', '反思'];
var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
/* 节次时间：年级默认一套，每个班可再单独一套，可在界面里自由修改 */
function defaultPeriods() {
  var base = [
    { n: '第一节', start: '08:00', end: '08:40', kind: 'class' },
    { n: '大课间', start: '08:40', end: '09:00', kind: 'break' },
    { n: '第二节', start: '09:00', end: '09:40', kind: 'class' },
    { n: '第三节', start: '09:50', end: '10:30', kind: 'class' },
    { n: '第四节', start: '10:45', end: '11:25', kind: 'class' },
    { n: '第五节', start: '11:35', end: '12:15', kind: 'class' },
    { n: '第六节', start: '14:10', end: '14:50', kind: 'class' },
    { n: '第七节', start: '15:00', end: '15:40', kind: 'class' },
    { n: '眼保健操', start: '15:40', end: '15:55', kind: 'break' },
    { n: '第八节', start: '15:55', end: '16:35', kind: 'class' },
    { n: '基础托管', start: '16:50', end: '17:30', kind: 'class' },
    { n: '素质托管', start: '17:35', end: '18:20', kind: 'class' }
  ];
  return { '初一': JSON.parse(JSON.stringify(base)), '初二': JSON.parse(JSON.stringify(base)) };
}
function periodKey(grade, cls) { return cls ? grade + '|' + cls : grade; }
function getPeriods(grade, cls) {
  var p = S && S.settings && S.settings.periods;
  if (!p || typeof p !== 'object') p = defaultPeriods();
  if (cls && Array.isArray(p[periodKey(grade, cls)])) return p[periodKey(grade, cls)];
  return p[grade] || p['初一'] || [];
}
/* 已有班级：来自课程和已单独设置过节次的班级 */
function allClassKeys() {
  var seen = {}, out = [];
  function add(grade, cls) {
    if (!grade || !cls) return;
    var key = periodKey(grade, cls);
    if (seen[key]) return;
    seen[key] = 1;
    out.push({ key: key, grade: grade, cls: cls, label: grade + ' · ' + cls });
  }
  (S.courses || []).forEach(function (c) { add(c.grade, c.cls); });
  Object.keys((S.settings && S.settings.periods) || {}).forEach(function (k) {
    if (k.indexOf('|') > 0) add(k.split('|')[0], k.split('|').slice(1).join('|'));
  });
  out.sort(function (a, b) { return a.label.localeCompare(b.label, 'zh-CN'); });
  return out;
}
function classLabel(key) {
  if (!key || key.indexOf('|') < 0) return key || '全部班级';
  var p = key.split('|');
  return p[0] + ' · ' + p.slice(1).join('|');
}
function normalizeArchives() {
  S.cases.forEach(function (c, i) {
    if (!c.code) c.code = 'STU-' + pad3(i + 1);
    if (!c.guardian) c.guardian = '';
    if (!c.base) c.base = '';
    if (!c.evaluation) c.evaluation = '';
    if (!c.careLevel) c.careLevel = '一般关注';
    if (!c.riskLevel) c.riskLevel = '低';
    if (!c.closed) c.closed = '未结案';
    if (!Array.isArray(c.tags)) c.tags = [];
    if (!c.createdAt) c.createdAt = Date.now();
  });
  S.appointments.forEach(function (a) {
    if (!a.type) a.type = '个体咨询';
    if (!a.status) a.status = '待确认';
  });
}
function pad3(n) { return n < 10 ? '00' + n : n < 100 ? '0' + n : '' + n; }
function nextCode(list, prefix) {
  var max = 0;
  list.forEach(function (x) {
    var m = String(x.code || '').match(/(\d+)$/);
    if (m) max = Math.max(max, +m[1]);
  });
  return prefix + '-' + pad3(max + 1);
}
function normalizePeriods() {
  if (!S.settings.periods || typeof S.settings.periods !== 'object') S.settings.periods = defaultPeriods();
  Object.keys(S.settings.periods).forEach(function (k) {
    var list = S.settings.periods[k];
    if (!Array.isArray(list) || !list.length) {
      delete S.settings.periods[k];
      return;
    }
    list.forEach(function (p) {
      if (!p.start) p.start = p.t || '08:00';
      if (!p.end) p.end = p.t || '08:40';
      if (!p.kind) p.kind = 'class';
      delete p.t;
    });
  });
  ['初一', '初二'].forEach(function (g) {
    if (!Array.isArray(S.settings.periods[g]) || !S.settings.periods[g].length) {
      S.settings.periods[g] = JSON.parse(JSON.stringify(defaultPeriods()[g]));
    }
  });
}
/* 按课程开始时间找到所属节次：先精确匹配开始点，再看区间，最后就近匹配 */
function periodOf(grade, time, list) {
  var ps = list || getPeriods(grade), t = timeToMin(time);
  if (!ps || !ps.length) return null;
  for (var i = 0; i < ps.length; i++) if (timeToMin(ps[i].start) === t) return ps[i];
  var inside = ps.filter(function (p) { return t >= timeToMin(p.start) && t < timeToMin(p.end); });
  if (inside.length) return inside.filter(function (p) { return p.kind !== 'break'; })[0] || inside[0];
  var best = null, bd = Infinity;
  ps.forEach(function (p) {
    if (p.kind === 'break') return;
    var d = Math.abs(timeToMin(p.start) - t);
    if (d < bd) { bd = d; best = p; }
  });
  return bd <= 25 ? best : null;
}
var CRISIS_LEVELS = [
  { key: 'l1', name: '一级 · 发现与初评' },
  { key: 'l2', name: '二级 · 上报与协同' },
  { key: 'l3', name: '三级 · 跟踪与结案' }
];
var FOLLOW_TYPES = [
  { key: 'monthly', name: '定期跟进', icon: '🗓', desc: '每月一次' },
  { key: 'short', name: '短期跟进', icon: '⏳', desc: '近期连续跟进' },
  { key: 'once', name: '一次性', icon: '✓', desc: '单次处理' }
];
var THOUGHT_CATS = ['心理课', '团辅', '个案', '个人思考', '其他'];
var CARE_LEVELS = ['一般关注', '定期关注', '持续关注', '超期关注'];
var RISK_LEVELS = ['低', '中', '高'];
var APPOINT_TYPES = ['个体咨询', '家长沟通', '复诊', '班级辅导', '转介面谈', '其他'];
var APPOINT_STATUS = ['待确认', '已确认', '已完成', '已取消'];

/* ---------- 工具 ---------- */
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function pad(n) { return n < 10 ? '0' + n : '' + n; }
function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function parseDate(s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function addDays(s, n) { var d = parseDate(s); d.setDate(d.getDate() + n); return dateStr(d); }
function diffDays(a, b) { return Math.round((parseDate(a) - parseDate(b)) / 86400000); }
function todayStr() { return dateStr(new Date()); }
function nowMin() { var d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
function timeToMin(t) { var p = String(t || '0:0').split(':'); return (+p[0]) * 60 + (+p[1]); }
/* 兼容时间戳 / "2026-12-05 10:00" / "2026-12-05" 三种时间写法 */
function toTs(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  var s = String(v || '').trim();
  if (!s) return 0;
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)).getTime();
  var n = Number(s);
  return isFinite(n) && n ? n : 0;
}
function fmtTime(ts) {
  var d = new Date(ts || 0);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function $(id) { return document.getElementById(id); }
function on(el, ev, fn) { if (el) el.addEventListener(ev, fn); }
function prettyNote(s, max) { s = String(s || ''); return s.length > (max || 50) ? s.slice(0, max) + '…' : s; }
function linkify(s) {
  var escaped = esc(s);
  return escaped.replace(/(https?:\/\/[^\s<>"'，。；！？、）】]+|www\.[^\s<>"'，。；！？、）】]+)/g, function (full) {
    var u = full, tail = '';
    while (u && /[.,，。；;：:!！？?）)\]】]+$/.test(u)) { tail = u.slice(-1) + tail; u = u.slice(0, -1); }
    if (!u) return full;
    var href = u.indexOf('www.') === 0 ? 'https://' + u : u;
    return '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + u + '</a>' + tail;
  });
}

/* 姓名显示：小眼睛开启后只留姓氏，名字变星号 */
function maskName(s) {
  s = String(s || '');
  if (!s) return '';
  var compound = ['欧阳', '上官', '司马', '诸葛', '东方', '独孤', '南宫', '万俟', '闻人', '夏侯', '皇甫', '尉迟', '公孙', '慕容', '司徒', '司空', '令狐', '轩辕'];
  var keep = 1;
  for (var i = 0; i < compound.length; i++) { if (s.indexOf(compound[i]) === 0) { keep = 2; break; } }
  return s.slice(0, keep) + new Array(Math.max(0, s.length - keep) + 1).join('*');
}
function realNameOf(c) { return String(c.realName || c.alias || c.name || ''); }
function displayName(c) {
  var n = realNameOf(c);
  return S.settings.maskNames ? maskName(n) : n;
}
function nextMonth(dateStr0) {
  var d = parseDate(dateStr0 || todayStr()), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + 1);
  var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return dateStr(d);
}
function currentWeekNo() { return Math.floor(diffDays(todayStr(), S.settings.termStart) / 7) + 1; }

/* ---------- 默认数据 ---------- */
function defaultState() {
  var monday = new Date(); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return {
    version: 2, updatedAt: Date.now(),
    settings: {
      teacher: '', termStart: dateStr(monday), weeks: 18,
      reminderMin: 10, sound: true, vibrate: true, maskNames: false,
      brandName: '心理老师的工作台', brandSignature: '装在自己电脑里的心理工作台', brandAvatar: '', brandMigrated: true,
      periods: defaultPeriods(),
      syncCode: '', deviceId: uid()
    },
    courses: [], overrides: [], cases: [], crisis: [], appointments: [],
    library: [], thoughts: [], logs: []
  };
}

/* ---------- 存储 + 旧版迁移 ---------- */
var S = null;
function load() {
  var raw = localStorage.getItem(STORE_KEY) || localStorage.getItem(OLD_KEY);
  try { S = raw ? JSON.parse(raw) : defaultState(); } catch (e) { S = defaultState(); }
  var d = defaultState();
  if (!S.settings) S.settings = {};
  var migrateOldBrand = !!(S.settings.brandName === '心屿' && !S.settings.brandMigrated);
  for (var k in d.settings) if (S.settings[k] === undefined) S.settings[k] = d.settings[k];
  if (migrateOldBrand) { S.settings.brandName = '心理老师的工作台'; S.settings.brandMigrated = true; }
  normalizePeriods();
  ['courses', 'overrides', 'cases', 'crisis', 'appointments', 'library', 'thoughts', 'logs'].forEach(function (k) {
    if (!Array.isArray(S[k])) S[k] = [];
  });
  normalizeArchives();
  if (S.settings.maskNames === undefined) S.settings.maskNames = false;
  S.cases.forEach(function (c) {
    if (!c.followType) c.followType = 'short';
    if (!c.realName) c.realName = '';
    if (!Array.isArray(c.completions)) c.completions = [];
  });
  S.thoughts.forEach(function (t) {
    if (!t.category) t.category = '个人思考';
    if (!Array.isArray(t.tags)) t.tags = [];
  });
  S.version = 2;
}
function save(opts) {
  S.updatedAt = Date.now();
  localStorage.setItem(STORE_KEY, JSON.stringify(S));
  renderBadge();
  if (!(opts && opts.noSync)) scheduleSync();
}
function addLog(type, text) {
  S.logs.unshift({ id: uid(), at: Date.now(), type: type, text: text, operator: S.settings.teacher || '本机' });
  if (S.logs.length > 500) S.logs.length = 500;
}

/* =========================================================
   课程表生成
   ========================================================= */
function weekMonday(week) { return addDays(S.settings.termStart, (week - 1) * 7); }
function courseActiveInWeek(course, week) {
  if (course.weekType === 'odd') return week % 2 === 1;
  if (course.weekType === 'even') return week % 2 === 0;
  return true;
}
function getOverride(courseId, date) {
  for (var i = 0; i < S.overrides.length; i++) {
    if (S.overrides[i].courseId === courseId && S.overrides[i].date === date) return S.overrides[i];
  }
  return null;
}
function buildSchedule() {
  var out = [], weeks = +S.settings.weeks || 18;
  for (var w = 1; w <= weeks; w++) {
    var mon = weekMonday(w);
    S.courses.forEach(function (c) {
      if (!courseActiveInWeek(c, w)) return;
      var date = addDays(mon, c.day - 1), ov = getOverride(c.id, date);
      var item = {
        key: c.id + '@' + date, courseId: c.id, week: w, date: date, origDate: date, origTime: c.time,
        name: c.name, grade: c.grade, cls: c.cls || '', time: c.time, end: c.end || '', location: c.location || '', status: 'normal', ov: ov
      };
      if (ov) { item.status = ov.type; if (ov.type === 'move') { item.date = ov.toDate; item.time = ov.toTime || c.time; } }
      out.push(item);
    });
  }
  out.sort(function (a, b) { return (a.date + a.time).localeCompare(b.date + b.time); });
  return out;
}

/* =========================================================
   视图框架
   ========================================================= */
var currentView = 'dashboard';
var VIEW_INFO = {
  dashboard: ['今日总览', '心理健康课程、学生关怀与家校协同，一站管理'],
  students: ['学生档案', '一人一档，点击姓名可查看该学生的全部关联记录'],
  appointments: ['预约安排', '个体咨询、家长沟通与班级辅导的时段安排'],
  followup: ['跟进提醒', '待跟进与逾期名单，一件一件落实'],
  schedule: ['课程排期', '按班级区分时间，固定课程按单双周自动重复'],
  cases: ['个案与记录', '真实姓名可显示 · 拖到不同跟进类型 · 三段式辅导记录'],
  library: ['资源库', '理论 · 技术 · 督导 · 反思，带标签归档'],
  thoughts: ['我的想法', '心理课 · 团辅 · 个案 · 个人思考，随手记下来'],
  mobile: ['手机伴侣', '同一 WiFi 扫码配对，看安排、勾待办、随手记'],
  settings: ['权限设置', '学期、节次、提醒与数据管理']
};
function render() {
  var info = VIEW_INFO[currentView] || VIEW_INFO.dashboard, t = new Date();
  $('viewTitle').textContent = info[0];
  $('viewSubtitle').textContent = currentView === 'dashboard'
    ? (t.getMonth() + 1) + '月' + t.getDate() + '日 ' + WEEKDAYS[t.getDay()] + ' · ' + info[1] : info[1];
  var html = '';
  switch (currentView) {
    case 'dashboard': html = viewDashboard(); break;
    case 'students': html = viewStudents(); break;
    case 'appointments': html = viewAppointments(); break;
    case 'followup': html = viewFollowup(); break;
    case 'schedule': html = viewSchedule(); break;
    case 'cases': html = viewCases(); break;
    case 'thoughts': html = viewThoughts(); break;
    case 'library': html = viewLibrary(); break;
    case 'mobile': html = viewMobile(); break;
    case 'settings': html = viewSettings(); break;
  }
  $('content').innerHTML = html;
  renderBrand(); renderPrivacyBtn(); renderBadge(); bindDynamic();
}
function go(view) {
  if (!VIEW_INFO[view]) view = 'dashboard';
  currentView = view;
  document.querySelectorAll('[data-view]').forEach(function (b) {
    b.classList.toggle('active', b.getAttribute('data-view') === view);
  });
  $('sidebar').classList.remove('open');
  $('content').scrollTop = 0; render();
}
function renderBadge() {
  var n = S.cases.filter(function (c) { return c.status !== 'done'; }).length;
  var b = $('navCaseBadge'); if (b) { b.textContent = n; b.classList.toggle('hide', !n); }
  var t = todayStr();
  var fn = S.cases.filter(function (c) { return c.status !== 'done' && c.due && c.due <= t; }).length;
  var fb = $('navFollowBadge'); if (fb) { fb.textContent = fn; fb.classList.toggle('hide', !fn); }
}
function renderPrivacyBtn() {
  var b = $('privacyBtn'); if (!b) return;
  var masked = !!S.settings.maskNames;
  b.classList.toggle('privacy', masked);
  b.textContent = masked ? '🙈' : '👁️';
  b.title = masked ? '点击显示完整姓名（当前已隐藏名字）' : '点击隐藏学生名字（当前显示完整姓名）';
}
function followInfo(key) {
  for (var i = 0; i < FOLLOW_TYPES.length; i++) if (FOLLOW_TYPES[i].key === key) return FOLLOW_TYPES[i];
  return FOLLOW_TYPES[1];
}

/* ---------- 品牌区：头像 / 名称 / 签名 ---------- */
var pendingAvatar = null;
function brandInitial() {
  var n = String(S.settings.brandName || '').trim();
  if (!n || n === '心理老师的工作台') return '心';
  return n.charAt(0);
}
function renderBrand() {
  var name = S.settings.brandName || '心屿';
  var sig = S.settings.brandSignature === undefined ? '装在自己电脑里的心理工作台' : S.settings.brandSignature;
  var logo = $('brandLogo');
  if (logo) {
    if (S.settings.brandAvatar) logo.innerHTML = '<img src="' + esc(S.settings.brandAvatar) + '" alt="头像">';
    else logo.textContent = brandInitial();
  }
  var ne = $('brandName'); if (ne) ne.textContent = name;
  var se = $('brandSignature'); if (se) se.textContent = sig;
  document.title = name.indexOf('心理老师') === 0 ? name : name + ' · 心理老师工作台';
}
function setBrandPreview(data) {
  pendingAvatar = data || '';
  var p = $('brandAvatarPreview'); if (!p) return;
  if (pendingAvatar) p.innerHTML = '<img src="' + esc(pendingAvatar) + '" alt="头像预览">';
  else p.textContent = brandInitial();
}
function editBrand() {
  pendingAvatar = S.settings.brandAvatar || '';
  var preview = pendingAvatar ? '<img src="' + esc(pendingAvatar) + '" alt="头像预览">' : esc(brandInitial());
  var h = '<div class="avatar-row"><div class="avatar-preview" id="brandAvatarPreview">' + preview + '</div>' +
    '<div><button class="btn sm" data-act="pick-brand-avatar">📷 上传照片</button>' +
    '<div class="hint" style="margin-top:7px">选一张照片做头像，会自动裁成正方形并压缩，只保存在本机。</div></div></div>' +
    '<input type="file" id="brandAvatarFile" accept="image/*" style="display:none">';
  h += '<div class="field"><label>名称</label><input id="fBrandName" value="' + esc(S.settings.brandName || '') + '" placeholder="如：心屿"></div>';
  h += '<div class="field"><label>签名 / 一句话介绍</label><input id="fBrandSignature" value="' + esc(S.settings.brandSignature === undefined ? '' : S.settings.brandSignature) + '" placeholder="如：装在自己电脑里的心理工作台"></div>';
  h += '<div class="hint">点击侧栏品牌区可随时回来修改；名称也会显示在浏览器标签页上。</div>';
  openModal('编辑头像 · 名称 · 签名', h,
    '<button class="btn" data-act="reset-brand">恢复默认</button>' + saveFoot('保存'));
  pendingConfirm = function () {
    S.settings.brandName = ($('fBrandName') && $('fBrandName').value.trim()) || '心屿';
    S.settings.brandSignature = ($('fBrandSignature') && $('fBrandSignature').value.trim()) || '';
    S.settings.brandAvatar = pendingAvatar || '';
    save(); render(); toast('头像与署名已更新', 'ok');
  };
}
function resetBrand() {
  var d = defaultState().settings;
  if ($('fBrandName')) $('fBrandName').value = d.brandName;
  if ($('fBrandSignature')) $('fBrandSignature').value = d.brandSignature;
  setBrandPreview('');
  toast('已恢复默认，点保存生效', 'ok');
}
function brandAvatarPicked(e) {
  var f = e.target.files && e.target.files[0]; if (!f) return;
  if (f.size > 5 * 1024 * 1024) { toast('图片请小于 5MB', 'warn'); return; }
  var fallback = function () { setBrandPreview(''); };
  if (typeof FileReader === 'undefined') { toast('当前环境不支持读取图片', 'warn'); fallback(); return; }
  var reader = new FileReader();
  reader.onload = function () {
    var raw = reader.result;
    try {
      if (typeof Image === 'undefined') { setBrandPreview(raw); return; }
      var img = new Image();
      img.onload = function () {
        try {
          var side = 128, c = document.createElement('canvas');
          if (!c || !c.getContext) { setBrandPreview(raw); return; }
          c.width = c.height = side;
          var ctx = c.getContext('2d');
          var s = Math.min(img.width, img.height) || side;
          ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, side, side);
          setBrandPreview(c.toDataURL('image/jpeg', 0.86));
        } catch (err) { setBrandPreview(raw); }
      };
      img.onerror = function () { setBrandPreview(raw); };
      img.src = raw;
    } catch (err) { setBrandPreview(raw); }
  };
  reader.onerror = function () { toast('图片读取失败', 'err'); fallback(); };
  reader.readAsDataURL(f);
}
function empty(txt, icon) { return '<div class="empty"><span class="big">' + (icon || '📭') + '</span>' + txt + '</div>'; }
function stat(cls, num, lbl, deco) {
  return '<div class="stat ' + cls + '"><div class="num">' + num + '</div><div class="lbl">' + lbl + '</div><div class="deco">' + deco + '</div></div>';
}

/* ---------- 今日总览 ---------- */
function viewDashboard() {
  var t = todayStr(), sched = buildSchedule().filter(function (x) { return x.date === t; });
  var active = S.cases.filter(function (c) { return c.status !== 'done'; });
  var due = active.filter(function (c) { return c.due && c.due <= t; });
  var todayAppts = S.appointments.filter(function (a) { return toTs(a.at) && dateStr(new Date(toTs(a.at))) === t; });
  var weekNo = currentWeekNo();
  var isOdd = weekNo % 2 === 1;
  var inTerm = weekNo > 0 && weekNo <= (+S.settings.weeks || 18);
  var doneToday = S.cases.filter(function (c) { return c.status === 'done' && c.completedAt && dateStr(new Date(c.completedAt)) === t; }).length;
  var hour = new Date().getHours();
  var hello = hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';

  var h = '<div class="greeting"><div class="g-icon">🌾</div><div><h2>' + hello + (S.settings.teacher ? '，' + esc(S.settings.teacher) : '') + '</h2>' +
    '<p>今天有 <b>' + sched.filter(function (x) { return x.status !== 'cancelled'; }).length + '</b> 节课、<b>' + todayAppts.length +
    '</b> 个预约，<b>' + due.length + '</b> 个个案待跟进到期。慢慢来，一件一件做好。</p></div>' +
    '<div class="g-week"><b>' + (inTerm ? '第 ' + weekNo + ' 周' : '假期') + '</b><span>' +
    (inTerm ? (isOdd ? '单周 · 初一' : '双周 · 初二') : '学期外') + '</span></div></div>';
  h += '<div class="stat-grid">';
  h += stat('c1', sched.filter(function (x) { return x.status !== 'cancelled'; }).length, '今日课程', '📅');
  h += stat('c2', active.length, '在校学生', '👤');
  h += stat('c3', todayAppts.length, '今日预约', '📅');
  h += stat('c4', due.length, '今日待跟进', '⏰');
  h += '</div>';
  h += '<div class="grid cols-4" style="margin-bottom:18px">';
  var lvCount = function (lv) { return active.filter(function (c) { return (c.careLevel || '一般关注') === lv; }).length; };
  h += '<div class="soft-card pink"><div class="sc-icon">💗</div><div class="sc-label">持续关注</div><div class="sc-num">' + lvCount('持续关注') + ' <small>人</small></div>' +
    '<div class="sc-foot">按下次跟进优先</div><div class="sc-bar"><i></i><i></i><i></i><i></i></div></div>';
  h += '<div class="soft-card peach"><div class="sc-icon">🔄</div><div class="sc-label">定期跟进</div><div class="sc-num">' + lvCount('定期关注') + ' <small>人</small></div>' +
    '<div class="sc-foot">每月自动排下次</div><div class="sc-bar"><i></i><i></i><i></i><i></i></div></div>';
  h += '<div class="soft-card cream"><div class="sc-icon">⏰</div><div class="sc-label">今日待跟进</div><div class="sc-num">' + due.length + ' <small>项</small></div>' +
    '<div class="sc-foot">已到期</div><div class="sc-bar"><i></i><i></i><i></i><i></i></div></div>';
  var overdue = active.filter(function (c) { return c.due && c.due < t; }).length;
  h += '<div class="soft-card sage"><div class="sc-icon">!</div><div class="sc-label">逾期跟进</div><div class="sc-num">' + overdue + ' <small>项</small></div>' +
    '<div class="sc-foot">需要尽快处理</div><div class="sc-bar"><i></i><i></i><i></i><i></i></div></div>';
  h += '</div>';

  h += '<div class="grid cols-2">';
  h += '<div class="card taped green"><div class="card-head"><h2>☀️ 今日课程</h2><button class="btn sm" data-act="go" data-v="schedule">完整课程表 →</button></div>';
  if (!sched.length) h += empty('今天没有安排课程', '🍃');
  else {
    h += '<div class="timeline">';
    sched.forEach(function (x) {
      h += '<div class="tl-item ' + (x.status === 'cancelled' ? 'cancelled' : '') + '">';
      h += '<div class="tl-time">' + esc(x.time) + (x.status === 'moved' ? ' · 已改期' : '') + '</div>';
      h += '<div class="tl-title">' + esc(x.name) + ' <span class="tag ' + (x.grade === '初一' ? 'green' : 'caramel') + '">' + esc(x.grade) + '</span></div>';
      h += '<div class="tl-meta">第' + x.week + '周 · ' + (x.location ? esc(x.location) : WEEKDAYS[parseDate(x.date).getDay()]) +
        (x.status === 'cancelled' ? ' · <span class="tag rose">已取消</span>' : '') + '</div></div>';
    });
    h += '</div>';
  }
  h += '</div>';

  h += '<div class="card taped"><div class="card-head"><h2>📅 今日预约</h2><button class="btn sm" data-act="go" data-v="appointments">全部预约 →</button></div>';
  if (!todayAppts.length) h += empty('今天没有预约安排。', '📅');
  else {
    h += '<div class="table-wrap"><table class="data-table"><thead><tr><th>编号</th><th>学生</th><th>时段</th><th>类型</th><th>状态</th><th>备注</th></tr></thead><tbody>';
    todayAppts.slice().sort(function (a, b) { return toTs(a.at) - toTs(b.at); }).forEach(function (a) {
      h += '<tr><td class="code">' + esc(a.code || '') + '</td><td>' + esc(a.studentName || '') + '</td>' +
        '<td class="tiny">' + esc((a.at || '').slice(11) || a.at) + '</td><td>' + esc(a.type) + '</td>' +
        '<td><span class="tag ' + (a.status === '已完成' ? 'green' : a.status === '已确认' ? 'teal' : a.status === '已取消' ? '' : 'gold') + '">' + esc(a.status) + '</span></td>' +
        '<td class="tiny">' + esc(prettyNote(a.note || '—', 20)) + '</td></tr>';
    });
    h += '</tbody></table></div>';
  }
  h += '</div></div>';

  return h;
}

/* ---------- 课程表 ---------- */
var schedWeek = null, schedMode = 'week', schedClass = '';
function viewSchedule() {
  var weeks = +S.settings.weeks || 18;
  var cur = currentWeekNo();
  var inTerm = cur >= 1 && cur <= weeks;
  var selectedWeek;
  if (schedWeek === null) selectedWeek = Math.min(Math.max(cur, 1), weeks);
  else { schedWeek = Math.min(Math.max(schedWeek, 1), weeks); selectedWeek = schedWeek; }
  var classList = allClassKeys();
  if (schedClass && !classList.some(function (k) { return k.key === schedClass; })) schedClass = '';
  var h = '<div class="card taped green"><div class="card-head"><h2>📅 课程安排</h2><div class="week-nav">' +
    (schedClass ? '<span class="tag caramel">' + esc(classLabel(schedClass)) + '</span>' : '');
  h += '<span class="tag ' + (inTerm ? 'green' : 'rose') + '">今天 · ' + (inTerm ? '第 ' + cur + ' 周' : '学期外') + '</span>';
  h += '<button class="btn sm" data-act="go-current-week">回到本周</button>';
  h += '<button class="pill ' + (schedMode === 'week' ? 'active' : '') + '" data-act="sched-mode" data-mode="week">周视图</button>';
  h += '<button class="pill ' + (schedMode === 'list' ? 'active' : '') + '" data-act="sched-mode" data-mode="list">18周列表</button>';
  h += '<span class="term-badge">第1周 ' + esc(S.settings.termStart) + ' 起</span>' +
    '<button class="btn sm" data-act="edit-term">📅 新学期设置</button>' +
    '<button class="btn sm" data-act="edit-periods">🕐 节次时间</button>';
  h += '<select id="classSelect"><option value=""' + (schedClass ? '' : ' selected') + '>全部班级</option>' +
    classList.map(function (k) {
      return '<option value="' + esc(k.key) + '"' + (schedClass === k.key ? ' selected' : '') + '>' + esc(k.label) + '</option>';
    }).join('') + '</select>';
  h += '<select id="weekSelect">';
  for (var w = 1; w <= weeks; w++) {
    h += '<option value="' + w + '"' + (w === selectedWeek ? ' selected' : '') + '>第' + w + '周 ' + (w % 2 ? '(单周·初一)' : '(双周·初二)') + '</option>';
  }
  h += '</select><button class="btn sm" data-act="add-course">＋ 添加课程</button>' +
    '<button class="btn sm" data-act="import-excel">📥 导入 Excel</button>' +
    '<button class="btn sm" data-act="download-course-template">下载模板</button>' +
    '<button class="btn sm" data-act="go" data-v="settings">管理课程</button></div></div>';
  h += '<input type="file" id="courseExcelFile" accept=".xlsx,.xls,.csv" style="display:none">';
  if (!S.courses.length) return h + empty('还没有课程。先添加固定课程，系统会自动按单双周排满 ' + weeks + ' 周。', '📅') + '</div>';
  h += schedMode === 'week' ? weekGrid(selectedWeek) : weekList();
  h += '<div class="legend"><span><i style="background:#7CA98A"></i>初一（单周）</span><span><i style="background:#C98F63"></i>初二（双周）</span>' +
    '<span><i style="background:#F5F2ED;border:1px solid #C4B8AA"></i>已取消</span><span><i style="background:#fff;border:2px solid #C98F63"></i>已改期</span>' +
    '<span class="muted">点击课程卡片可改期 / 取消</span></div></div>' + logCard();
  return h;
}
function weekGrade(week) { return week % 2 ? '初一' : '初二'; }
function periodRowIndex(periods, p) {
  if (!p) return -1;
  for (var i = 0; i < periods.length; i++) {
    if (periods[i].n === p.n || periods[i].start === p.start) return i;
  }
  return -1;
}
function courseChip(x) {
  var h = '<div class="wg-course ' + esc(x.grade) + ' ' + (x.status === 'cancelled' ? 'cancelled' : '') + ' ' + (x.status === 'moved' ? 'moved' : '') +
    '" data-act="edit-entry" data-key="' + esc(x.key) + '" title="点击改期/取消">';
  h += '<div class="cname">' + esc(x.name) + '</div><div class="cmeta">' + esc(x.time) +
    (x.cls ? ' · ' + esc(x.cls) : '') + (x.location ? ' · ' + esc(x.location) : '') + '</div>';
  if (x.status === 'moved') h += '<div class="cmeta" style="color:#A97249">↷ 改至 ' + esc(x.date) + ' ' + esc(x.time) + '</div>';
  if (x.status === 'cancelled') h += '<div class="cmeta">⊘ 已取消</div>';
  return h + '</div>';
}
function weekGrid(week) {
  var mon = weekMonday(week);
  var selGrade = schedClass ? schedClass.split('|')[0] : '';
  var selCls = schedClass ? schedClass.split('|').slice(1).join('|') : '';
  var items = buildSchedule().filter(function (x) {
    return x.week === week && (!selCls || (x.cls || '') === selCls);
  });
  var grade = selGrade || weekGrade(week), periods = getPeriods(grade, selCls);
  // 把每节课按「它自己班级」的节次时间归位，再映射到本周显示的节次行
  var rowItems = periods.map(function () { return []; }), other = [];
  items.forEach(function (x) {
    var own = periodOf(x.grade, x.time, getPeriods(x.grade, x.cls)), ri = periodRowIndex(periods, own);
    if (ri >= 0) rowItems[ri].push(x); else other.push(x);
  });
  var h = '<div class="week-grid"><div class="wg-cell wg-head">节次</div>';
  for (var d = 1; d <= 5; d++) h += '<div class="wg-cell wg-head">' + WEEKDAYS[d] + '<br><span class="muted tiny" style="font-weight:400">' + addDays(mon, d - 1).slice(5) + '</span></div>';
  periods.forEach(function (p, i) {
    if (p.kind === 'break') {
      h += '<div class="wg-break"><span>' + esc(p.n) + '</span><span class="muted tiny">' + esc(p.start) + '–' + esc(p.end) + '</span></div>';
      return;
    }
    h += '<div class="wg-cell wg-period">' + esc(p.n) + '<br><span class="muted tiny">' + esc(p.start) + '–' + esc(p.end) + '</span></div>';
    for (var d = 1; d <= 5; d++) {
      var dayItems = rowItems[i].filter(function (x) { return parseDate(x.origDate).getDay() === d; });
      h += '<div class="wg-cell wg-slot" data-act="add-slot">';
      dayItems.forEach(function (x) { h += courseChip(x); });
      h += '</div>';
    }
  });
  if (other.length) {
    h += '<div class="wg-cell wg-period">其他时间<br><span class="muted tiny">未匹配节次</span></div>';
    for (var d2 = 1; d2 <= 5; d2++) {
      h += '<div class="wg-cell wg-slot">';
      other.filter(function (x) { return parseDate(x.origDate).getDay() === d2; }).forEach(function (x) { h += courseChip(x); });
      h += '</div>';
    }
  }
  return h + '</div>';
}
function weekList() {
  var selCls = schedClass ? schedClass.split('|').slice(1).join('|') : '';
  var all = buildSchedule().filter(function (x) { return !selCls || (x.cls || '') === selCls; });
  var h = '<div style="margin-top:14px">', lastWeek = 0;
  all.forEach(function (x) {
    if (x.week !== lastWeek) {
      lastWeek = x.week;
      h += '<div style="padding:14px 0 6px;font-weight:700;color:var(--green-d)">第 ' + x.week + ' 周 · ' + (x.week % 2 ? '单周' : '双周') +
        ' <span class="muted tiny" style="font-weight:400">' + weekMonday(x.week) + ' 起</span></div>';
    }
    h += '<div class="list-row"><div class="lr-date"><b>' + x.date.slice(8) + '</b><span>' + WEEKDAYS[parseDate(x.date).getDay()] + '</span></div>' +
      '<div class="lr-main"><div class="t">' + esc(x.name) + ' <span class="tag ' + (x.grade === '初一' ? 'green' : 'caramel') + '">' + esc(x.grade) + '</span>' +
      (x.cls ? ' <span class="tag">' + esc(x.cls) + '</span>' : '') +
      (x.status === 'moved' ? ' <span class="tag caramel">改至 ' + esc(x.date) + ' ' + esc(x.time) + '</span>' : '') +
      (x.status === 'cancelled' ? ' <span class="tag rose">已取消</span>' : '') + '</div>' +
      '<div class="s">' + esc(x.time) + (x.end ? '–' + esc(x.end) : '') + (x.location ? ' · ' + esc(x.location) : '') + '</div></div>' +
      '<div class="lr-actions"><button class="btn sm" data-act="edit-entry" data-key="' + esc(x.key) + '">' +
      (x.status === 'normal' ? '改期/取消' : '恢复/编辑') + '</button></div></div>';
  });
  return h + '</div>';
}
function logCard() {
  var h = '<div class="card"><div class="card-head"><h2>🕘 变更留痕</h2><span class="sub">共 ' + S.logs.length + ' 条 · 改期取消都可追溯</span></div>';
  if (!S.logs.length) return h + empty('暂无变更记录，所有调整都会自动记在这里。', '🕘') + '</div>';
  S.logs.slice(0, 30).forEach(function (l) {
    h += '<div class="row" style="padding:9px 0;border-bottom:1px dashed var(--line)"><span class="tag ' +
      (l.type === 'move' ? 'caramel' : l.type === 'cancel' ? 'rose' : l.type === 'restore' ? 'green' : 'purple') + '">' +
      (l.type === 'move' ? '改期' : l.type === 'cancel' ? '取消' : l.type === 'restore' ? '恢复' : '记录') + '</span>' +
      '<span style="flex:1">' + esc(l.text) + '</span><span class="muted tiny">' + esc(fmtTime(l.at)) + ' · ' + esc(l.operator || '本机') + '</span></div>';
  });
  return h + '</div>';
}

/* =========================================================
   个案与记录
   ========================================================= */
var caseFilter = 'active';
function viewCases() {
  var t = todayStr();
  var list = S.cases.filter(function (c) { return caseFilter === 'all' || (caseFilter === 'done' ? c.status === 'done' : c.status !== 'done'); });
  list.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  var h = '<div class="notice"><span class="ni">✍️</span><div>可以直接填写学生<b>真实姓名</b>。点右上角小眼睛，名字部分会变成星号，只留姓氏。档案仍按「现状与诉求 → 过程与观察 → 评估与计划」三段式记录。</div></div>';
  h += '<div class="section-title">个案档案</div><div class="card"><div class="card-head"><h2>👤 跟进看板</h2><div class="row">';
  [['active', '待跟进'], ['done', '已完成'], ['all', '全部']].forEach(function (f) {
    h += '<button class="pill ' + (caseFilter === f[0] ? 'active' : '') + '" data-act="case-filter" data-f="' + f[0] + '">' + f[1] + '</button>';
  });
  h += '<button class="btn sm" data-act="add-case">＋ 新增个案</button></div></div>';
  h += '<div class="drag-hint">↔️ 拖动卡片可随时切换跟进状态：定期跟进（每月一次）／短期跟进／一次性。定期跟进完成后会自动生成下个月的跟进日期。</div>';
  h += '<div class="kanban">';
  FOLLOW_TYPES.forEach(function (ft) {
    var col = list.filter(function (c) { return followInfo(c.followType).key === ft.key; });
    h += '<div class="kb-col ' + ft.key + '" data-act="case-drop" data-follow="' + ft.key + '">';
    h += '<div class="kb-head"><span class="kb-icon">' + ft.icon + '</span><b>' + ft.name + '</b>' +
      '<span class="cnt">' + col.length + ' 人</span></div>';
    h += '<div class="tiny muted" style="margin:-4px 0 10px">' + ft.desc + '</div>';
    if (!col.length) h += '<div class="kb-empty">暂无个案<br>可把卡片拖到这里</div>';
    col.forEach(function (c) {
      var done = c.status === 'done', overdue = !done && c.due && c.due < t;
      var latest = (c.completions || []).slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0); })[0];
      var recs = (c.records || []).length;
      h += '<div class="kb-card ' + (overdue ? 'overdue' : '') + '" draggable="true" data-act="case-drag" data-id="' + c.id + '">';
      h += '<div class="k-name">' + esc(displayName(c)) +
        (c.realName && !S.settings.maskNames ? ' <span class="tag realname">实名</span>' : '') +
        (done ? ' <span class="tag green">已完成</span>' : overdue ? ' <span class="tag rose">已到期</span>' : '') + '</div>';
      h += '<div class="k-meta">' + esc(c.grade || '') + ' ' + esc(c.cls || '') +
        (c.due ? ' · ' + (ft.key === 'monthly' ? '下次 ' : '跟进 ') + esc(c.due) : '') + '</div>';
      if (c.note) h += '<div class="k-note">' + esc(prettyNote(c.note, 70)) + '</div>';
      if (done && c.completedAt) h += '<div class="done-info">✓ 完成于 ' + esc(fmtTime(c.completedAt)) +
        (c.completionNote ? ' · ' + esc(prettyNote(c.completionNote, 30)) : '') + '</div>';
      else if (latest) h += '<div class="done-info">✓ 最近完成 ' + esc(fmtTime(latest.at)) +
        (latest.note ? ' · ' + esc(prettyNote(latest.note, 24)) : '') + '</div>';
      h += '<div class="row tiny muted" style="margin-top:8px"><span>📝 ' + recs + ' 次辅导记录</span></div>';
      h += '<div class="k-acts"><button class="btn sm" data-act="open-case" data-id="' + c.id + '">档案</button>' +
        '<button class="btn sm" data-act="export-case" data-id="' + c.id + '">Word</button>' +
        '<button class="btn sm" data-act="case-toggle" data-id="' + c.id + '">' + (done ? '恢复' : '完成') + '</button>' +
        '<button class="btn sm danger" data-act="del-case" data-id="' + c.id + '">删除</button></div>';
      h += '</div>';
    });
    h += '</div>';
  });
  h += '</div></div>';
  return h;
}

var caseTab = 'record';
function openCase(id) {
  var c = S.cases.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  renderCaseModal(c); $('modalMask').classList.add('show');
}
function renderCaseModal(c) {
  var h = '<div class="tabs">';
  [['record', '辅导记录'], ['done', '完成记录'], ['info', '档案信息']].forEach(function (t) {
    h += '<button class="tab ' + (caseTab === t[0] ? 'active' : '') + '" data-act="case-tab" data-t="' + t[0] + '" data-id="' + c.id + '">' + t[1] + '</button>';
  });
  h += '</div>';
  if (caseTab === 'record') {
    h += '<button class="btn sm" data-act="add-record" data-id="' + c.id + '" style="margin-bottom:13px">＋ 写一段辅导记录</button>';
    h += '<div class="hint" style="margin-bottom:12px">三段式：① 现状与诉求 ② 过程与观察 ③ 评估与计划。每段都留时间戳与记录人。</div>';
    var recs = (c.records || []).slice().sort(function (a, b) { return b.at - a.at; });
    if (!recs.length) h += empty('还没有辅导记录', '📝');
    recs.forEach(function (r, i) {
      h += '<div class="rec-card"><h4>第 ' + (recs.length - i) + ' 次 · ' + esc(fmtTime(r.at)) + ' · ' + esc(r.author || '本机') + '</h4>';
      h += '<div class="rec-part"><b>① 现状与诉求</b><p>' + esc(r.p1 || '—') + '</p></div>';
      h += '<div class="rec-part"><b>② 过程与观察</b><p>' + esc(r.p2 || '—') + '</p></div>';
      h += '<div class="rec-part"><b>③ 评估与计划</b><p>' + esc(r.p3 || '—') + '</p></div>';
      h += '<div class="row"><button class="btn sm" data-act="edit-record" data-id="' + c.id + '" data-r="' + r.id + '">编辑</button>' +
        '<button class="btn sm danger" data-act="del-record" data-id="' + c.id + '" data-r="' + r.id + '">删除</button></div></div>';
    });
  } else if (caseTab === 'done') {
    var doneList = (c.completions || []).slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    if (c.status === 'done' && c.completedAt && !doneList.some(function (x) { return x.at === c.completedAt; })) {
      doneList.unshift({ at: c.completedAt, note: c.completionNote || '', by: c.completedBy || '' });
    }
    if (!doneList.length) h += empty('还没有完成记录', '✅');
    doneList.forEach(function (d, i) {
      h += '<div class="rec-card"><h4>第 ' + (doneList.length - i) + ' 次完成 · ' + esc(fmtTime(d.at)) +
        (d.by ? ' · ' + esc(d.by) : '') + '</h4>' +
        '<div class="rec-part"><p>' + esc(d.note || '（未填写完成记录）') + '</p></div>' +
        (d.nextDue ? '<div class="tiny muted">下次跟进：' + esc(d.nextDue) + '</div>' : '') + '</div>';
    });
  } else {
    h += caseForm(c);
    h += '<button class="btn" data-act="save-case-info" data-id="' + c.id + '">保存档案信息</button>';
  }
  $('modalTitle').textContent = '个案档案 · ' + displayName(c);
  $('modalBody').innerHTML = h;
  $('modalFoot').innerHTML = '<button class="btn" data-act="export-case" data-id="' + c.id + '">⬇ 导出 Word</button>' +
    '<button class="primary-btn" data-act="modal-cancel">关闭</button>';
  $('modal').classList.add('wide');
  bindDynamic();
}

/* =========================================================
   学生档案 / 预约安排 / 重点关怀 / 跟进提醒 / 数据看盘
   ========================================================= */
function careTag(level) {
  var cls = level === '超期关注' ? 'rose' : level === '持续关注' ? 'caramel' : level === '定期关注' ? 'green' : 'teal';
  return '<span class="tag ' + cls + '">' + esc(level) + '</span>';
}
function riskTag(level) {
  var cls = level === '高' ? 'rose' : level === '中' ? 'gold' : 'green';
  return '<span class="tag ' + cls + '">' + esc(level) + '</span>';
}
var studentQ = '', studentCare = '全部';
/* ---------- 学生名单批量导入 ---------- */
function rowsToStudents(rows) {
  if (!Array.isArray(rows) || !rows.length) return [];
  var norm = function (s) { return String(s || '').replace(/[\s_\-（）()]/g, '').toLowerCase(); };
  var defs = {
    realName: ['真实姓名', '姓名', '学生姓名', '学生', 'name'],
    alias: ['化名', '别名', 'alias'],
    grade: ['年级', 'grade'],
    cls: ['班级', '班别', '班', 'class'],
    guardian: ['监护人', '家长', '联系人', 'guardian'],
    phone: ['联系电话', '联系方式', '电话', '手机', 'phone'],
    base: ['基础情况', '基本情况', '情况说明', '备注', '说明', 'base'],
    careLevel: ['关怀级别', '关注级别', 'carelevel'],
    riskLevel: ['风险等级', '风险', 'risklevel'],
    due: ['下次跟进', '跟进日期', '随访日期', 'due']
  };
  var headers = rows[0].map(norm);
  var allAlias = [];
  Object.keys(defs).forEach(function (k) { allAlias = allAlias.concat(defs[k]); });
  var hasHeader = headers.some(function (h) {
    return allAlias.some(function (a) { return h.indexOf(a) >= 0; });
  });
  var idx = { realName: 0, alias: -1, grade: 1, cls: 2, guardian: 3, phone: -1, base: 4, careLevel: -1, riskLevel: -1, due: -1 };
  if (hasHeader) {
    Object.keys(defs).forEach(function (k) {
      idx[k] = -1;
      headers.forEach(function (h, i) {
        if (idx[k] < 0 && defs[k].some(function (a) { return h.indexOf(a) >= 0; })) idx[k] = i;
      });
    });
  }
  var get = function (r, i) { return i >= 0 && i < r.length ? String(r[i] || '').trim() : ''; };
  var out = [];
  for (var i = hasHeader ? 1 : 0; i < rows.length; i++) {
    var r = rows[i] || [];
    var realName = get(r, idx.realName), alias = get(r, idx.alias);
    if (!realName && !alias) continue;
    var care = get(r, idx.careLevel), risk = get(r, idx.riskLevel);
    out.push({
      id: uid(), realName: realName, name: alias || realName,
      grade: get(r, idx.grade), cls: get(r, idx.cls),
      guardian: get(r, idx.guardian), phone: get(r, idx.phone),
      base: get(r, idx.base), note: get(r, idx.base),
      careLevel: CARE_LEVELS.indexOf(care) >= 0 ? care : '一般关注',
      riskLevel: RISK_LEVELS.indexOf(risk) >= 0 ? risk : '低',
      due: get(r, idx.due), status: 'active', followType: 'short',
      closed: '未结案', tags: [], records: [], completions: [], createdAt: Date.now()
    });
  }
  return out;
}
function applyStudentRows(rows, sourceName) {
  var list = rowsToStudents(rows);
  if (!list.length) { toast('没有识别到学生，请使用模板或检查表头', 'err'); return; }
  confirmDo('导入学生名单',
    '从「' + sourceName + '」识别到 ' + list.length + ' 名学生。将合并到现有档案（同名同班更新，其余追加）。确定继续吗？', function () {
      var added = 0, updated = 0;
      list.forEach(function (s) {
        var old = S.cases.filter(function (c) {
          return (c.realName || c.name) === s.realName && (c.cls || '') === s.cls;
        })[0];
        if (old) {
          ['name', 'grade', 'cls', 'guardian', 'phone', 'base', 'note', 'careLevel', 'riskLevel', 'due'].forEach(function (k) {
            if (s[k]) old[k] = s[k];
          });
          updated++;
        } else { S.cases.unshift(s); added++; }
      });
      normalizeArchives();
      addLog('settings', '导入学生名单：' + sourceName + '，新增 ' + added + ' 人，更新 ' + updated + ' 人');
      save(); render();
      toast('已导入 ' + list.length + ' 人（新增 ' + added + '，更新 ' + updated + '）', 'ok');
    });
}
function downloadStudentTemplate() {
  var csv = '\ufeff姓名,化名,年级,班级,监护人,联系电话,基础情况,关怀级别,风险等级,下次跟进\n' +
    '张小明,,初一,3班,张女士,13800000000,近期情绪低落,定期关注,低,2026-12-20\n';
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = '学生名单导入模板.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  toast('模板已下载', 'ok');
}
function importStudentsExcel(e) {
  var f = e.target.files && e.target.files[0]; if (!f) return;
  var fname = f.name || '', lower = fname.toLowerCase();
  var finish = function (rows) { applyStudentRows(rows, fname); };
  if (/\.csv$/.test(lower)) {
    var r = new FileReader();
    r.onload = function () {
      var text = String(r.result || '').replace(/^\ufeff/, '');
      var first = text.split(/\r?\n/)[0] || '';
      var delim = first.split('\t').length > first.split(',').length ? '\t' : ',';
      finish(parseDelimited(text, delim));
    };
    r.onerror = function () { toast('CSV 读取失败', 'err'); };
    r.readAsText(f, 'UTF-8');
  } else {
    if (typeof XLSX === 'undefined') { toast('Excel 解析组件未加载，请另存为 CSV 后导入', 'err'); return; }
    var r2 = new FileReader();
    r2.onload = function () {
      try {
        var wb = XLSX.read(new Uint8Array(r2.result), { type: 'array' });
        var ws = wb.Sheets[wb.SheetNames[0]];
        finish(XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: '' }));
      } catch (err) { toast('Excel 读取失败：' + err.message, 'err'); }
    };
    r2.onerror = function () { toast('Excel 读取失败', 'err'); };
    r2.readAsArrayBuffer(f);
  }
  e.target.value = '';
}

function viewStudents() {
  var t = todayStr();
  var list = S.cases.filter(function (c) {
    if (studentCare !== '全部' && c.careLevel !== studentCare) return false;
    if (studentQ) {
      var q = studentQ.toLowerCase();
      return [c.code, displayName(c), c.realName, c.grade, c.cls, c.guardian, (c.tags || []).join(' ')]
        .some(function (x) { return String(x || '').toLowerCase().indexOf(q) >= 0; });
    }
    return true;
  });
  list.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  var h = '<div class="card taped green"><div class="card-head"><h2>👤 学生档案</h2>' +
    '<div class="row"><button class="btn sm" data-act="download-student-template">下载模板</button>' +
    '<button class="btn sm" data-act="import-students">批量导入名单</button>' +
    '<button class="primary-btn" data-act="add-case">＋ 新增记录</button></div></div>' +
    '<input type="file" id="studentExcelFile" accept=".xlsx,.xls,.csv" style="display:none">';
  h += '<div class="row" style="margin-bottom:14px"><input id="studentSearch" placeholder="搜索本校记录…" value="' + esc(studentQ) + '" style="flex:1;min-width:180px;padding:9px 12px;border:1px solid var(--line2);border-radius:10px">' +
    '<select id="studentCareSel" style="padding:9px 12px;border:1px solid var(--line2);border-radius:10px">';
  ['全部'].concat(CARE_LEVELS).forEach(function (lv) {
    h += '<option value="' + lv + '"' + (studentCare === lv ? ' selected' : '') + '>关怀级别：' + lv + '</option>';
  });
  h += '</select><button class="btn sm" data-act="go" data-v="cases">看板视图 →</button></div>';
  if (!list.length) h += empty('还没有学生档案，点「新增记录」开始建档。', '👤');
  else {
    h += '<div class="table-wrap"><table class="data-table"><thead><tr>' +
      '<th>编号</th><th>姓名</th><th>班级</th><th>监护人</th><th>建档时间</th><th>基础情况</th><th>关怀级别</th><th>风险等级</th><th>下次跟进</th><th></th></tr></thead><tbody>';
    list.forEach(function (c) {
      var overdue = c.due && c.due < t && c.status !== 'done';
      h += '<tr class="' + (c.careLevel === '超期关注' || overdue ? 'row-key' : '') + '">' +
        '<td class="code">' + esc(c.code || '') + '</td>' +
        '<td><button class="btn sm" data-act="open-case" data-id="' + c.id + '" style="font-weight:700;padding:3px 6px">' + esc(displayName(c)) + '</button></td>' +
        '<td>' + esc((c.grade || '') + (c.cls || '')) + '</td>' +
        '<td>' + esc(c.guardian || '—') + '</td>' +
        '<td class="tiny">' + esc(dateStr(new Date(c.createdAt || Date.now()))) + '</td>' +
        '<td class="tiny">' + esc(prettyNote(c.base || c.note || '—', 16)) + '</td>' +
        '<td>' + careTag(c.careLevel || '一般关注') + '</td>' +
        '<td>' + riskTag(c.riskLevel || '低') + '</td>' +
        '<td class="tiny">' + esc(c.due || '—') + '</td>' +
        '<td><button class="btn sm" data-act="edit-case-quick" data-id="' + c.id + '">编辑</button></td></tr>';
    });
    h += '</tbody></table></div><div class="table-foot">共 ' + list.length + ' 条记录</div>';
  }
  return h + '</div>';
}
var appointQ = '', appointType = '全部', appointStatus = '全部', appointMode = 'table';
function viewAppointments() {
  var list = S.appointments.filter(function (a) {
    if (appointType !== '全部' && a.type !== appointType) return false;
    if (appointStatus !== '全部' && a.status !== appointStatus) return false;
    if (appointQ && String(a.note || a.studentName || '').toLowerCase().indexOf(appointQ.toLowerCase()) < 0) return false;
    return true;
  });
  list.sort(function (a, b) { return (b.at || '').localeCompare(a.at || ''); });
  var h = '<div class="card taped"><div class="card-head"><h2>📅 预约安排</h2>' +
    '<div class="row"><button class="pill ' + (appointMode === 'table' ? 'active' : '') + '" data-act="appoint-mode" data-m="table">表格</button>' +
    '<button class="pill ' + (appointMode === 'calendar' ? 'active' : '') + '" data-act="appoint-mode" data-m="calendar">日历视图</button>' +
    '<button class="primary-btn" data-act="add-appoint">＋ 新增记录</button></div></div>';
  h += '<div class="row" style="margin-bottom:14px"><input id="appointSearch" placeholder="搜索本校记录…" value="' + esc(appointQ) + '" style="flex:1;min-width:160px;padding:9px 12px;border:1px solid var(--line2);border-radius:10px">' +
    '<select id="appointTypeSel" style="padding:9px 12px;border:1px solid var(--line2);border-radius:10px"><option>全部</option>' +
    APPOINT_TYPES.map(function (x) { return '<option' + (appointType === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>' +
    '<select id="appointStatusSel" style="padding:9px 12px;border:1px solid var(--line2);border-radius:10px"><option>全部</option>' +
    APPOINT_STATUS.map(function (x) { return '<option' + (appointStatus === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>';
  if (!list.length) h += empty('暂无预约记录。', '📅');
  else if (appointMode === 'table') {
    h += '<div class="table-wrap"><table class="data-table"><thead><tr><th>编号</th><th>学生</th><th>预约时段</th><th>预约类型</th><th>状态</th><th>备注</th><th></th></tr></thead><tbody>';
    list.forEach(function (a) {
      var stCls = a.status === '已完成' ? 'green' : a.status === '已确认' ? 'teal' : a.status === '已取消' ? '' : 'gold';
      h += '<tr><td class="code">' + esc(a.code || '') + '</td><td>' + esc(a.studentName || '') + '</td>' +
        '<td>' + esc(a.at || '') + '</td><td>' + esc(a.type) + '</td>' +
        '<td><span class="tag ' + stCls + '">' + esc(a.status) + '</span></td>' +
        '<td class="tiny">' + esc(prettyNote(a.note || '—', 20)) + '</td>' +
        '<td><button class="btn sm" data-act="edit-appoint" data-id="' + a.id + '">编辑</button> ' +
        '<button class="btn sm danger" data-act="del-appoint" data-id="' + a.id + '">删</button></td></tr>';
    });
    h += '</tbody></table></div><div class="table-foot">共 ' + list.length + ' 条记录</div>';
  } else {
    var byDate = {};
    list.forEach(function (a) { var d = (a.at || '').slice(0, 10); (byDate[d] = byDate[d] || []).push(a); });
    h += '<div class="grid cols-3">';
    Object.keys(byDate).sort().reverse().forEach(function (d) {
      h += '<div class="card" style="padding:14px"><b>' + esc(d) + '</b>';
      byDate[d].forEach(function (a) {
        h += '<div class="list-row" style="padding:9px 0"><div class="lr-main"><div class="t">' + esc(a.studentName) + '</div>' +
          '<div class="s">' + esc((a.at || '').slice(11)) + ' · ' + esc(a.type) + '</div></div></div>';
      });
      h += '</div>';
    });
    h += '</div>';
  }
  return h + '</div>';
}
function viewRecords() {
  var all = [];
  S.cases.forEach(function (c) {
    (c.records || []).forEach(function (r) {
      all.push({ at: toTs(r.at), name: displayName(c), cid: c.id, r: r });
    });
  });
  all.sort(function (a, b) { return b.at - a.at; });
  var h = '<div class="card taped green"><div class="card-head"><h2>📝 咨询记录</h2><span class="sub">共 ' + all.length + ' 条</span></div>';
  if (!all.length) h += empty('还没有辅导记录。到学生档案里点姓名即可写记录。', '📝');
  else all.slice(0, 60).forEach(function (x) {
    h += '<div class="rec-card"><h4>' + esc(x.name) + ' · ' + esc(fmtTime(x.at)) + '</h4>' +
      '<div class="rec-part"><b>① 现状与诉求</b><p>' + esc(x.r.p1 || '—') + '</p></div>' +
      '<div class="rec-part"><b>② 过程与观察</b><p>' + esc(x.r.p2 || '—') + '</p></div>' +
      '<div class="rec-part"><b>③ 评估与计划</b><p>' + esc(x.r.p3 || '—') + '</p></div>' +
      '<button class="btn sm" data-act="open-case" data-id="' + x.cid + '">打开档案 →</button></div>';
  });
  return h + '</div>';
}
function viewKeycare() {
  var t = todayStr();
  var list = S.cases.filter(function (c) { return c.status !== 'done' && (c.careLevel === '持续关注' || c.careLevel === '超期关注'); });
  list.sort(function (a, b) { return (a.due || '9999').localeCompare(b.due || '9999'); });
  var h = '<div class="card taped rose"><div class="card-head"><h2>💗 重点关怀学生列表</h2><span class="sub">共 ' + list.length + ' 人 · 按下次跟进排序</span></div>';
  if (!list.length) h += empty('暂无重点关怀学生。可在档案信息里设置关怀级别。', '💗');
  else {
    h += '<div class="table-wrap"><table class="data-table"><thead><tr><th>编号</th><th>班级</th><th>关怀级别</th><th>最近记录</th><th>下次跟进</th><th>负责人</th><th></th></tr></thead><tbody>';
    list.forEach(function (c) {
      var recs = (c.records || []).slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
      var latest = recs[0];
      h += '<tr><td class="code">' + esc(c.code || '') + '</td><td>' + esc((c.grade || '') + (c.cls || '')) + '</td>' +
        '<td>' + careTag(c.careLevel) + '</td>' +
        '<td class="tiny">' + esc(latest ? prettyNote(latest.p1 || latest.p2 || '已记录', 28) : '—') + '</td>' +
        '<td class="tiny">' + esc(c.due || '—') + '</td><td>' + esc(c.owner || S.settings.teacher || '本人') + '</td>' +
        '<td><button class="btn sm" data-act="open-case" data-id="' + c.id + '">档案</button></td></tr>';
    });
    h += '</tbody></table></div>';
  }
  return h + '</div>';
}
function viewFollowup() {
  var t = todayStr();
  var due = S.cases.filter(function (c) { return c.status !== 'done' && c.due && c.due <= t; })
    .sort(function (a, b) { return a.due.localeCompare(b.due); });
  var soon = S.cases.filter(function (c) { return c.status !== 'done' && c.due && c.due > t; })
    .sort(function (a, b) { return a.due.localeCompare(b.due); }).slice(0, 20);
  var h = '<div class="notice"><span class="ni">⏰</span><div><b>' + due.length + '</b> 项已到期待跟进，<b>' + soon.length + '</b> 项即将到期。完成个案后可在「个案与记录」里标记。</div></div>';
  h += '<div class="card"><div class="card-head"><h2>🔴 已到期 / 逾期</h2></div>';
  if (!due.length) h += empty('没有逾期项，做得很好。', '✅');
  else due.forEach(function (c) {
    h += '<div class="list-row"><div class="lr-date"><b>' + esc(c.due.slice(8)) + '</b><span>到期</span></div>' +
      '<div class="lr-main"><div class="t">' + esc(displayName(c)) + ' ' + careTag(c.careLevel) + '</div>' +
      '<div class="s">' + esc((c.grade || '') + (c.cls || '')) + (c.note ? ' · ' + esc(prettyNote(c.note, 30)) : '') + '</div></div>' +
      '<div class="lr-actions"><button class="btn sm" data-act="open-case" data-id="' + c.id + '">档案</button>' +
      '<button class="btn sm" data-act="case-toggle" data-id="' + c.id + '">完成</button></div></div>';
  });
  h += '</div><div class="card"><div class="card-head"><h2>🟡 即将到期</h2></div>';
  if (!soon.length) h += empty('暂无近期跟进安排。', '🍃');
  else soon.forEach(function (c) {
    h += '<div class="list-row"><div class="lr-date"><b>' + esc(c.due.slice(8)) + '</b><span>' + diffDays(c.due, t) + ' 天后</span></div>' +
      '<div class="lr-main"><div class="t">' + esc(displayName(c)) + '</div><div class="s">' + esc((c.grade || '') + (c.cls || '')) + '</div></div>' +
      '<div class="lr-actions"><button class="btn sm" data-act="open-case" data-id="' + c.id + '">档案</button></div></div>';
  });
  return h + '</div>';
}
function viewReferral() {
  var list = S.cases.filter(function (c) { return /转介/.test((c.tag || '') + (c.tags || []).join(' ') + (c.note || '')); });
  var h = '<div class="card taped"><div class="card-head"><h2>🔁 转介进度</h2><span class="sub">档案中标记「转介」的学生</span></div>';
  if (!list.length) h += empty('暂无转介记录。可在个案标签里写「转介」后自动出现在这里。', '🔁');
  else list.forEach(function (c) {
    h += '<div class="list-row"><div class="lr-main"><div class="t">' + esc(displayName(c)) + ' <span class="tag purple">' + esc(c.tag || '转介') + '</span></div>' +
      '<div class="s">' + esc((c.grade || '') + (c.cls || '')) + (c.note ? ' · ' + esc(prettyNote(c.note, 40)) : '') + '</div></div>' +
      '<div class="lr-actions"><button class="btn sm" data-act="open-case" data-id="' + c.id + '">查看进度</button></div></div>';
  });
  return h + '</div>';
}
function viewAnalytics() {
  var t = todayStr(), total = S.cases.length;
  var counts = {};
  CARE_LEVELS.forEach(function (lv) { counts[lv] = 0; });
  S.cases.forEach(function (c) { var lv = c.careLevel || '一般关注'; counts[lv] = (counts[lv] || 0) + 1; });
  var recCount = S.cases.reduce(function (n, c) { return n + (c.records || []).length; }, 0);
  var due = S.cases.filter(function (c) { return c.status !== 'done' && c.due && c.due <= t; }).length;
  var pct = function (n) { return total ? Math.round(n / total * 100) : 0; };
  var stops = [], acc = 0;
  var colors = ['#8FB39C', '#CBAE7E', '#C88F93', '#C89A7C'];
  CARE_LEVELS.forEach(function (lv, i) {
    var p = pct(counts[lv]); if (!p) return;
    stops.push(colors[i] + ' ' + acc + '% ' + (acc + p) + '%'); acc += p;
  });
  var h = '<div class="grid cols-4" style="margin-bottom:18px">' +
    '<div class="soft-card sage"><div class="sc-label">在校学生</div><div class="sc-num">' + total + ' <small>人</small></div><div class="sc-foot">全部档案</div><div class="sc-icon">👤</div></div>' +
    '<div class="soft-card cream"><div class="sc-label">咨询记录</div><div class="sc-num">' + recCount + ' <small>条</small></div><div class="sc-foot">辅导记录累计</div><div class="sc-icon">📝</div></div>' +
    '<div class="soft-card pink"><div class="sc-label">待跟进</div><div class="sc-num">' + due + ' <small>项</small></div><div class="sc-foot">已到期</div><div class="sc-icon">⏰</div></div>' +
    '<div class="soft-card peach"><div class="sc-label">预约安排</div><div class="sc-num">' + S.appointments.length + ' <small>条</small></div><div class="sc-foot">累计预约</div><div class="sc-icon">📅</div></div></div>';
  h += '<div class="grid cols-2">';
  h += '<div class="card"><div class="card-head"><h2>🕘 学生关怀时间轴</h2><span class="sub">咨询 · 转介 · 协同沟通</span></div>';
  var timeline = [];
  S.cases.forEach(function (c) {
    (c.records || []).forEach(function (r) { timeline.push({ at: toTs(r.at), text: displayName(c) + ' · ' + prettyNote(r.p1 || r.p2 || '辅导记录', 30), who: r.author || S.settings.teacher || '本人' }); });
    (c.completions || []).forEach(function (d) { timeline.push({ at: toTs(d.at), text: displayName(c) + ' · 完成跟进：' + prettyNote(d.note || '已完成', 26), who: d.by || '本人' }); });
  });
  S.appointments.forEach(function (a) { timeline.push({ at: toTs(a.at), text: (a.studentName || '') + ' · ' + a.type + '预约', who: S.settings.teacher || '本人' }); });
  timeline.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
  if (!timeline.length) h += empty('还没有可展示的关怀记录。', '🕘');
  else timeline.slice(0, 12).forEach(function (x) {
    h += '<div class="tl-item"><div class="tl-time">' + esc(fmtTime(x.at)) + ' · ' + esc(x.who) + '</div>' +
      '<div class="tl-title">' + esc(x.text) + '</div></div>';
  });
  h += '</div>';
  h += '<div class="card"><div class="card-head"><h2>📊 关怀等级分布</h2></div>' +
    '<div class="row" style="gap:22px;align-items:center"><div class="donut" style="background:conic-gradient(' + (stops.join(',') || '#EFE8E2 0 100%') + ')">' +
    '<div class="donut-in"><b>' + total + '</b><span>在校学生</span></div></div>' +
    '<div class="legend-list" style="flex:1">' +
    CARE_LEVELS.map(function (lv, i) {
      return '<div><i style="background:' + colors[i] + '"></i><span style="flex:1">' + lv + '</span><b>' + (counts[lv] || 0) + ' 人</b></div>';
    }).join('') + '</div></div></div>';
  h += '</div>';
  return h;
}

/* =========================================================
   危机留痕
   ========================================================= */
function viewCrisis() {
  var h = '<div class="warn-banner">⚠️ 危机记录提交后会<b>锁死不可修改</b>，系统自动记录每一步的时间与操作人，事后可导出作为完整材料。请按三级流程逐步填写。</div>';
  h += '<div class="card taped rose"><div class="card-head"><h2>🚨 危机留痕</h2><button class="btn sm" data-act="add-crisis">＋ 新建危机记录</button></div>';
  if (!S.crisis.length) h += empty('暂无危机记录。希望一直用不到，但准备好了才安心。', '🛡');
  S.crisis.slice().sort(function (a, b) { return b.createdAt - a.createdAt; }).forEach(function (c) {
    var filled = CRISIS_LEVELS.filter(function (l) { return c[l.key] && c[l.key].content; }).length;
    h += '<div class="crisis-card ' + (c.locked ? 'locked' : '') + '">';
    h += '<div class="row"><strong style="font-size:16px">' + esc(c.alias || c.name) + '</strong>' +
      '<span class="tag ' + (c.locked ? 'green' : 'rose') + '">' + (c.locked ? '🔒 已锁死' : '填写中 ' + filled + '/3') + '</span>' +
      '<span class="muted tiny">建立于 ' + esc(fmtTime(c.createdAt)) + ' · ' + esc(c.operator || '本机') + '</span><span class="spacer"></span>';
    if (!c.locked) h += '<button class="btn sm" data-act="fill-crisis" data-id="' + c.id + '">继续填写</button>';
    h += '<button class="btn sm" data-act="export-crisis" data-id="' + c.id + '">导出记录</button>' +
      (c.locked ? '' : '<button class="btn sm danger" data-act="del-crisis" data-id="' + c.id + '">删除</button>') + '</div>';
    h += '<div class="crisis-levels">';
    CRISIS_LEVELS.forEach(function (l, i) {
      var v = c[l.key] || {};
      h += '<div class="cl-step ' + (v.content ? 'filled' : '') + '"><b>' + (i + 1) + '. ' + l.name + '</b>' +
        '<span>' + (v.content ? esc(prettyNote(v.content, 50)) : '待填写') + '</span>' +
        (v.at ? '<span style="color:var(--green-d);margin-top:4px">' + esc(fmtTime(v.at)) + ' · ' + esc(v.operator || '本机') + '</span>' : '') + '</div>';
    });
    h += '</div>';
    if (c.locked) h += '<div class="lock-banner">🔒 已于 ' + esc(fmtTime(c.lockedAt)) + ' 提交锁死，操作人：' + esc(c.lockedBy || '本机') + '。记录不可再修改。</div>';
    h += '</div>';
  });
  return h + '</div>';
}

/* ---------- 资料库 ---------- */
var libCat = '全部', libTag = '', libQ = '';
function allTags() {
  var m = {}; S.library.forEach(function (x) { (x.tags || []).forEach(function (t) { m[t] = (m[t] || 0) + 1; }); });
  return Object.keys(m).sort(function (a, b) { return m[b] - m[a]; });
}
function viewLibrary() {
  var h = '<div class="card taped"><div class="card-head"><h2>📚 资料归档</h2><button class="btn sm" data-act="add-lib">＋ 新增资料</button></div><div class="cat-tabs">';
  ['全部'].concat(CATEGORIES).forEach(function (c) {
    h += '<button class="pill ' + (libCat === c ? 'active' : '') + '" data-act="lib-cat" data-c="' + c + '">' + c + '</button>';
  });
  h += '</div><div class="row" style="margin-bottom:12px"><input id="libSearch" placeholder="搜索标题 / 内容 / 标签…" value="' + esc(libQ) +
    '" style="flex:1;min-width:180px;padding:10px 12px;border:1px solid var(--line2);border-radius:10px"></div>';
  var tags = allTags();
  if (tags.length) {
    h += '<div class="row" style="margin-bottom:14px"><span class="tiny muted">标签：</span>' +
      '<button class="pill ' + (!libTag ? 'active' : '') + '" data-act="lib-tag" data-t="">全部</button>';
    tags.forEach(function (t) { h += '<button class="pill ' + (libTag === t ? 'active' : '') + '" data-act="lib-tag" data-t="' + esc(t) + '">#' + esc(t) + '</button>'; });
    h += '</div>';
  }
  var list = S.library.filter(function (x) {
    if (libCat !== '全部' && x.category !== libCat) return false;
    if (libTag && (x.tags || []).indexOf(libTag) < 0) return false;
    if (libQ && (x.title + ' ' + x.content + ' ' + (x.tags || []).join(' ')).toLowerCase().indexOf(libQ.toLowerCase()) < 0) return false;
    return true;
  }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  if (!list.length) h += empty('没有符合条件的资料，换个筛选条件试试。', '📚');
  list.forEach(function (x) {
    h += '<div class="lib-card"><div class="lib-top"><span class="tag ' +
      ({ '理论': 'green', '技术': 'teal', '督导': 'purple', '反思': 'caramel' }[x.category] || '') + '">' + esc(x.category) + '</span>' +
      '<span class="lib-title">' + esc(x.title) + '</span></div>';
    if (x.content) h += '<div class="lib-content">' + linkify(x.content) + '</div>';
    h += '<div class="lib-foot">' + (x.tags || []).map(function (t) { return '<span class="tag">#' + esc(t) + '</span>'; }).join('') +
      (x.source ? '<span>来源：' + linkify(x.source) + '</span>' : '') + '<span>' + esc(fmtTime(x.createdAt)) + '</span><span class="spacer"></span>' +
      '<button class="btn sm" data-act="edit-lib" data-id="' + x.id + '">编辑</button>' +
      '<button class="btn sm danger" data-act="del-lib" data-id="' + x.id + '">删除</button></div></div>';
  });
  return h + '</div>';
}

/* ---------- 我的想法 ---------- */
var thoughtCat = '全部', thoughtTag = '', thoughtQ = '';
function allThoughtTags() {
  var m = {};
  S.thoughts.forEach(function (x) { (x.tags || []).forEach(function (t) { m[t] = (m[t] || 0) + 1; }); });
  return Object.keys(m).sort(function (a, b) { return m[b] - m[a]; });
}
function viewThoughts() {
  var h = '<div class="card taped green"><div class="card-head"><h2>💭 随手记</h2>' +
    '<button class="btn sm" data-act="add-thought">＋ 记一条想法</button></div>';
  h += '<div class="cat-tabs">';
  ['全部'].concat(THOUGHT_CATS).forEach(function (c) {
    h += '<button class="pill ' + (thoughtCat === c ? 'active' : '') + '" data-act="thought-cat" data-c="' + c + '">' + c + '</button>';
  });
  h += '</div><div class="row" style="margin-bottom:12px"><input id="thoughtSearch" placeholder="搜索想法 / 标签…" value="' + esc(thoughtQ) +
    '" style="flex:1;min-width:180px;padding:10px 12px;border:1px solid var(--line2);border-radius:10px"></div>';
  var tags = allThoughtTags();
  if (tags.length) {
    h += '<div class="row" style="margin-bottom:14px"><span class="tiny muted">标签：</span>' +
      '<button class="pill ' + (!thoughtTag ? 'active' : '') + '" data-act="thought-tag" data-t="">全部</button>';
    tags.forEach(function (t) {
      h += '<button class="pill ' + (thoughtTag === t ? 'active' : '') + '" data-act="thought-tag" data-t="' + esc(t) + '">#' + esc(t) + '</button>';
    });
    h += '</div>';
  }
  var list = S.thoughts.filter(function (x) {
    if (thoughtCat !== '全部' && x.category !== thoughtCat) return false;
    if (thoughtTag && (x.tags || []).indexOf(thoughtTag) < 0) return false;
    if (thoughtQ && (x.title + ' ' + x.content + ' ' + (x.tags || []).join(' ')).toLowerCase().indexOf(thoughtQ.toLowerCase()) < 0) return false;
    return true;
  }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
  if (!list.length) h += empty('还没有符合条件的想法。想到什么就先记下来，标签可以之后再整理。', '💭');
  list.forEach(function (x) {
    var cls = ({ '心理课': 'green', '团辅': 'caramel', '个案': 'purple', '个人思考': 'teal' }[x.category] || '');
    h += '<div class="thought-card">';
    h += '<h4><span class="tag ' + cls + '">' + esc(x.category || '其他') + '</span>' + esc(x.title || '（无标题）') +
      '<span class="spacer"></span><span class="tiny muted">' + esc(fmtTime(x.createdAt)) + '</span></h4>';
    if (x.content) h += '<p>' + linkify(x.content) + '</p>';
    h += '<div class="thought-foot">' + (x.tags || []).map(function (t) { return '<span class="tag">#' + esc(t) + '</span>'; }).join('') +
      '<span class="spacer"></span><button class="btn sm" data-act="edit-thought" data-id="' + x.id + '">编辑</button>' +
      '<button class="btn sm danger" data-act="del-thought" data-id="' + x.id + '">删除</button></div>';
    h += '</div>';
  });
  return h + '</div>';
}

/* ---------- 手机伴侣 ---------- */
function viewMobile() {
  var code = S.settings.syncCode || '', t = todayStr();
  var todayItems = buildSchedule().filter(function (x) { return x.date === t && x.status !== 'cancelled'; });
  var origin = (typeof location !== 'undefined' && location.origin) ? location.origin : '';
  var pairUrl = origin + '/index.html#pair=' + encodeURIComponent(code);
  var qr = code ? 'https://api.qrserver.com/v1/create-qr-code/?size=180x180&margin=8&data=' + encodeURIComponent(pairUrl) : '';
  var h = '<div class="grid cols-2"><div>';
  h += '<div class="sync-hero"><h2>📱 手机伴侣 · 心屿</h2>' +
    '<p>同一 WiFi 下用手机扫下面的二维码即可配对。手机上看今天的安排、勾待办、随手记两笔——名字跟随小眼睛的隐私设置。</p>' +
    '<div class="code-box"><input id="syncCodeInput" readonly value="' + esc(code) + '" placeholder="尚未设置同步码"><button data-act="copy-code">复制</button></div>' +
    '<div class="row" style="margin-top:12px"><button class="btn sm" style="background:#fff" data-act="new-code">重新生成</button>' +
    '<button class="btn sm" style="background:#fff" data-act="sync-now">立即同步</button>' +
    '<button class="btn sm" style="background:#fff" data-act="pull-now">从云端拉取</button></div>' +
    '<div style="margin-top:14px;padding-top:14px;border-top:1px solid rgba(255,255,255,.35)"><div style="font-size:12px;margin-bottom:7px">📲 手动配对（不在同一 WiFi 时）：</div>' +
    '<div class="code-box"><input id="connectCode" placeholder="粘贴电脑上的同步码"><button data-act="connect-code">连接云端</button></div></div></div>';
  h += '<div class="card" style="margin-top:18px"><div class="card-head"><h2>🔗 扫码配对</h2><span class="sub">同一 WiFi</span></div><div class="qr-wrap">';
  h += qr ? '<div class="qr-box"><img src="' + esc(qr) + '" alt="配对二维码"></div>' : '<div class="hint">先生成同步码，这里会出现二维码。</div>';
  h += '<div><div class="step"><div class="step-num">1</div><div class="step-body"><b>手机连同一个 WiFi</b><span>和电脑保持在同一网络。</span></div></div>' +
    '<div class="step"><div class="step-num">2</div><div class="step-body"><b>扫码</b><span>手机相机扫二维码，打开配对链接。</span></div></div>' +
    '<div class="step"><div class="step-num">3</div><div class="step-body"><b>自动连接</b><span>同步码自动填入，数据拉取完成。</span></div></div>' +
    '<div class="step"><div class="step-num">4</div><div class="step-body"><b>允许通知</b><span>点页面上的 🔔，到点就有提醒。</span></div></div></div></div></div></div>';
  h += '<div><div class="card"><div class="card-head"><h2>📱 手机端预览</h2></div><div class="phone-preview">' +
    '<div class="pp-head"><b>今日 · ' + (new Date().getMonth() + 1) + '/' + new Date().getDate() + '</b><span>' + WEEKDAYS[new Date().getDay()] + ' · 心屿</span></div><div class="pp-body">';
  if (!todayItems.length) h += '<div class="pp-item">今天没有课程安排 🍃</div>';
  todayItems.slice(0, 5).forEach(function (x) {
    h += '<div class="pp-item"><span class="dot"></span><b>' + esc(x.time) + '</b><span>' + esc(x.name) + '</span></div>';
  });
  S.cases.filter(function (c) { return c.status !== 'done'; }).slice(0, 3).forEach(function (c) {
    h += '<div class="pp-item"><span class="dot" style="background:var(--caramel)"></span><span>□ ' + esc(displayName(c)) + ' · 待跟进</span></div>';
  });
  h += '</div></div></div>';
  h += '<div class="card"><div class="card-head"><h2>🔔 提醒设置</h2></div>' +
    '<div class="field"><label>提前提醒（分钟）</label><input id="remindMin" type="number" min="0" max="120" value="' + esc(S.settings.reminderMin) + '"></div>' +
    '<label class="checkline"><input type="checkbox" id="soundChk" ' + (S.settings.sound ? 'checked' : '') + '> 到点播放提示音</label>' +
    '<label class="checkline" style="margin-top:8px"><input type="checkbox" id="vibrateChk" ' + (S.settings.vibrate ? 'checked' : '') + '> 手机振动提醒</label>' +
    '<div class="row" style="margin-top:12px"><button class="btn sm" data-act="save-remind">保存设置</button>' +
    '<button class="btn sm" data-act="test-notify">测试提醒</button></div></div>';
  h += '<div class="card"><div class="card-head"><h2>同步状态</h2><span class="sub" id="syncDetail">—</span></div>' +
    '<div id="syncInfo" class="tiny muted"></div>' +
    '<div class="row" style="margin-top:10px"><button class="btn sm" data-act="push-now">⬆ 上传</button><button class="btn sm" data-act="pull-now">⬇ 拉取</button></div></div>';
  h += '</div></div>';
  return h;
}

/* ---------- 设置 ---------- */
function viewSettings() {
  var h = '<div class="grid cols-2"><div>';
  h += '<div class="card taped"><div class="card-head"><h2>⚙️ 学期设置</h2></div>' +
    '<div class="field"><label>教师姓名（用于留痕操作人）</label><input id="setTeacher" value="' + esc(S.settings.teacher) + '" placeholder="如：李老师"></div>' +
    '<div class="field"><label>第 1 周周一日期</label><input id="setTermStart" type="date" value="' + esc(S.settings.termStart) + '"></div>' +
    '<div class="field"><label>总周数</label><input id="setWeeks" type="number" min="1" max="40" value="' + esc(S.settings.weeks) + '"></div>' +
    '<div class="row"><button class="btn" data-act="save-settings">保存设置</button>' +
    '<button class="btn sm" data-act="edit-term">📅 新学期设置</button></div></div>';
  h += '<div class="card"><div class="card-head"><h2>📅 课程表</h2><div class="row">' +
    '<button class="btn sm" data-act="add-course">＋ 添加课程</button>' +
    '<button class="btn sm" data-act="edit-periods">🕐 节次时间</button>' +
    '<button class="btn sm" data-act="import-excel">📥 导入 Excel</button>' +
    '<button class="btn sm" data-act="download-course-template">下载模板</button></div></div>';
  h += '<input type="file" id="courseExcelFile" accept=".xlsx,.xls,.csv" style="display:none">';
  if (!S.courses.length) h += empty('还没有课程。可以手动添加，也可以用 Excel 一次性导入。', '📅');
  S.courses.forEach(function (c) {
    h += '<div class="list-row"><div class="lr-main"><div class="t">' + esc(c.name) + ' <span class="tag ' + (c.grade === '初一' ? 'green' : 'caramel') + '">' + esc(c.grade) + '</span></div>' +
      '<div class="s">' + (c.weekType === 'odd' ? '单周' : c.weekType === 'even' ? '双周' : '每周') + ' · ' + WEEKDAYS[c.day] + ' ' + esc(c.time) +
      (c.end ? '–' + esc(c.end) : '') + (c.location ? ' · ' + esc(c.location) : '') + '</div></div><div class="lr-actions">' +
      '<button class="btn sm" data-act="edit-course" data-id="' + c.id + '">编辑</button>' +
      '<button class="btn sm danger" data-act="del-course" data-id="' + c.id + '">删除</button></div></div>';
  });
  h += '</div></div><div>';
  h += '<div class="card"><div class="card-head"><h2>🎨 品牌区</h2></div>' +
    '<p class="tiny muted">侧栏的头像、名称和签名都可以自定义；也可以直接点击侧栏品牌区编辑。名称会显示在浏览器标签页上。</p>' +
    '<div class="row" style="margin-top:10px"><button class="btn sm" data-act="edit-brand">编辑头像与署名</button></div></div>';
  h += '<div class="card"><div class="card-head"><h2>💾 数据管理</h2></div>' +
    '<p class="tiny muted">数据默认保存在本机浏览器。换设备或清理浏览器数据前，请先导出备份；同步码可让电脑与手机自动保持一致。个案照片会占用较多空间。</p>' +
    '<div class="row" style="margin-top:10px"><button class="btn" data-act="export-data">⬇ 导出备份</button>' +
    '<button class="btn" data-act="import-data">⬆ 导入备份</button><button class="btn danger" data-act="clear-data">清空全部数据</button></div>' +
    '<input type="file" id="importFile" accept="application/json" style="display:none"></div>';
  h += '<div class="card"><div class="card-head"><h2>关于提醒</h2></div>' +
    '<p class="tiny muted">提醒依赖浏览器通知权限。首次使用请点击顶部 🔔 允许通知；建议把工作台添加到手机主屏幕并保持页面在后台，这样到点提醒更可靠。</p></div>';
  h += '</div></div>';
  return h;
}

/* =========================================================
   弹窗 / 表单
   ========================================================= */
function openModal(title, bodyHtml, footHtml, wide) {
  $('modalTitle').textContent = title; $('modalBody').innerHTML = bodyHtml; $('modalFoot').innerHTML = footHtml || '';
  $('modal').classList.toggle('wide', !!wide); $('modalMask').classList.add('show');
}
function closeModal() { $('modalMask').classList.remove('show'); $('modal').classList.remove('wide'); }
function toast(msg, type) {
  var el = document.createElement('div'); el.className = 'toast ' + (type || ''); el.textContent = msg;
  $('toastWrap').appendChild(el);
  setTimeout(function () { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(function () { el.remove(); }, 300); }, 2800);
}
var pendingConfirm = null;
function confirmDo(title, msg, fn) {
  openModal(title, '<p style="margin:0;line-height:1.8">' + esc(msg) + '</p>',
    '<button class="btn" data-act="modal-cancel">取消</button><button class="btn danger" data-act="modal-confirm">确定</button>');
  pendingConfirm = fn;
}
function saveFoot(label) {
  return '<button class="btn" data-act="modal-cancel">取消</button><button class="primary-btn" data-act="modal-confirm">' + (label || '保存') + '</button>';
}
function courseForm(c) {
  c = c || { name: '', grade: '初一', cls: '', weekType: 'odd', day: 1, time: '08:00', end: '', location: '' };
  var grade = c.grade || '初一';
  var h = '<div class="field"><label>课程名称</label><input id="fName" value="' + esc(c.name) + '" placeholder="如：心理活动课"></div>';
  h += '<div class="field-row"><div class="field"><label>年级</label><select id="fGrade">' +
    ['初一', '初二'].map(function (g) { return '<option' + (grade === g ? ' selected' : '') + '>' + g + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>班级</label><input id="fCls" value="' + esc(c.cls || '') + '" placeholder="如：1班"></div>' +
    '<div class="field"><label>重复规则</label><select id="fWeekType">' +
    '<option value="odd"' + (c.weekType === 'odd' ? ' selected' : '') + '>单周重复（初一）</option>' +
    '<option value="even"' + (c.weekType === 'even' ? ' selected' : '') + '>双周重复（初二）</option>' +
    '<option value="all"' + (c.weekType === 'all' ? ' selected' : '') + '>每周重复</option></select></div></div>';
  var ps = getPeriods(grade, c.cls), matched = periodOf(grade, c.time, ps);
  h += '<div class="field-row"><div class="field"><label>星期</label><select id="fDay">' +
    [1, 2, 3, 4, 5].map(function (d) { return '<option value="' + d + '"' + (+c.day === d ? ' selected' : '') + '>' + WEEKDAYS[d] + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>节次（选课后自动填时间）</label><select id="fPeriod"><option value="">自定义时间</option>' +
    ps.map(function (p) {
      var sel = (matched && matched.n === p.n) ? ' selected' : '';
      return '<option value="' + esc(p.n) + '"' + sel + '>' + esc(p.n) + ' ' + esc(p.start) + '–' + esc(p.end) + '</option>';
    }).join('') + '</select></div></div>';
  h += '<div class="field-row"><div class="field"><label>开始时间</label><input id="fTime" type="time" value="' + esc(c.time) + '"></div>' +
    '<div class="field"><label>结束时间（可选）</label><input id="fEnd" type="time" value="' + esc(c.end || '') + '"></div></div>';
  h += '<div class="field"><label>地点（可选）</label><input id="fLocation" value="' + esc(c.location) + '" placeholder="如：心理辅导室"></div>';
  return h;
}
function bindCourseForm() {
  var gp = $('fGrade'), cp = $('fCls'), pp = $('fPeriod');
  function refreshPeriods() {
    var ps = getPeriods(gp ? gp.value : '初一', cp ? cp.value.trim() : ''), sel = pp;
    if (!sel) return;
    sel.innerHTML = '<option value="">自定义时间</option>' + ps.map(function (p) {
      return '<option value="' + esc(p.n) + '">' + esc(p.n) + ' ' + esc(p.start) + '–' + esc(p.end) + '</option>';
    }).join('');
  }
  if (gp) on(gp, 'change', refreshPeriods);
  if (cp) on(cp, 'change', refreshPeriods);
  if (pp) on(pp, 'change', function () {
    var p = getPeriods($('fGrade').value, ($('fCls') && $('fCls').value.trim()) || '').filter(function (x) { return x.n === pp.value; })[0];
    if (!p) return;
    if ($('fTime')) $('fTime').value = p.start;
    if ($('fEnd')) $('fEnd').value = p.end;
  });
}
function readCourseForm() {
  return { name: $('fName').value.trim(), grade: $('fGrade').value, cls: ($('fCls') && $('fCls').value.trim()) || '',
    weekType: $('fWeekType').value,
    day: +$('fDay').value, time: $('fTime').value || '08:00', end: ($('fEnd') && $('fEnd').value) || '',
    location: $('fLocation').value.trim() };
}
function caseForm(c) {
  c = c || { realName: '', alias: '', followType: 'short', grade: '', cls: '', tag: '待跟进', due: '', note: '' };
  var h = '<div class="notice" style="margin-bottom:15px"><span class="ni">👁️</span><div>这里可以填写学生<b>真实姓名</b>。点右上角小眼睛即可只留姓氏、名字变星号；拖动画板卡片可随时切换跟进类型。</div></div>';
  h += '<div class="field-row"><div class="field"><label>学生真实姓名</label><input id="fRealName" value="' + esc(c.realName || '') + '" placeholder="如：陈思远"></div>' +
    '<div class="field"><label>化名 / 称呼（可选）</label><input id="fAlias" value="' + esc(c.alias || c.name || '') + '" placeholder="如：小 A"></div></div>';
  h += '<div class="field-row"><div class="field"><label>跟进类型</label><select id="fFollowType">' +
    FOLLOW_TYPES.map(function (f) {
      return '<option value="' + f.key + '"' + (followInfo(c.followType).key === f.key ? ' selected' : '') + '>' + f.icon + ' ' + f.name + '（' + f.desc + '）</option>';
    }).join('') + '</select></div>' +
    '<div class="field"><label>状态标签</label><input id="fTag" value="' + esc(c.tag || '') + '" placeholder="待跟进 / 观察中 / 转介"></div></div>';
  h += '<div class="hint" style="margin:-6px 0 13px">定期跟进完成后会自动生成下个月的跟进日期；短期与一次性完成后归档到「完成记录」。</div>';
  h += '<div class="field-row"><div class="field"><label>年级</label><input id="fGrade" value="' + esc(c.grade || '') + '" placeholder="初一"></div>' +
    '<div class="field"><label>班级</label><input id="fCls" value="' + esc(c.cls || '') + '" placeholder="(3)班"></div></div>';
  h += '<div class="field"><label>计划跟进日期</label><input id="fDue" type="date" value="' + esc(c.due || '') + '"></div>';
  h += '<div class="field"><label>要点（会同步到手机）</label><textarea id="fNote" placeholder="只写必要要点，如：每周三午休后聊一次">' + esc(c.note || '') + '</textarea></div>';
  return h;
}
function readCaseForm() {
  return { realName: $('fRealName').value.trim(), alias: $('fAlias').value.trim(), followType: $('fFollowType').value,
    tag: $('fTag').value.trim(), grade: $('fGrade').value.trim(), cls: $('fCls').value.trim(), due: $('fDue').value, note: $('fNote').value.trim() };
}
function recordForm(r) {
  r = r || { p1: '', p2: '', p3: '' };
  return '<div class="field"><label>① 现状与诉求</label><textarea id="fP1" placeholder="来访时的状态、主诉、想解决什么">' + esc(r.p1) + '</textarea></div>' +
    '<div class="field"><label>② 过程与观察</label><textarea id="fP2" placeholder="用了什么技术、学生的反应、观察到的非语言信息">' + esc(r.p2) + '</textarea></div>' +
    '<div class="field"><label>③ 评估与计划</label><textarea id="fP3" placeholder="初步评估、下次跟进计划、需要转介的情况">' + esc(r.p3) + '</textarea></div>';
}
function readRecordForm() { return { p1: $('fP1').value.trim(), p2: $('fP2').value.trim(), p3: $('fP3').value.trim() }; }
function libForm(x) {
  x = x || { category: '理论', title: '', content: '', tags: [], source: '' };
  return '<div class="field-row"><div class="field"><label>分类</label><select id="fCat">' +
    CATEGORIES.map(function (c) { return '<option' + (x.category === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>来源（可选）</label><input id="fSource" value="' + esc(x.source) + '" placeholder="书名 / 培训 / 督导"></div></div>' +
    '<div class="field"><label>标题</label><input id="fTitle" value="' + esc(x.title) + '"></div>' +
    '<div class="field"><label>内容 / 要点</label><textarea id="fContent">' + esc(x.content) + '</textarea></div>' +
    '<div class="field"><label>标签（用逗号分隔）</label><input id="fTags" value="' + esc((x.tags || []).join(', ')) + '" placeholder="如：认知行为, 团体辅导, 危机干预"></div>';
}
function readLibForm() {
  return { category: $('fCat').value, source: $('fSource').value.trim(), title: $('fTitle').value.trim(),
    content: $('fContent').value.trim(), tags: $('fTags').value.split(/[,，]/).map(function (t) { return t.trim(); }).filter(Boolean) };
}
function thoughtForm(x) {
  x = x || { title: '', category: '心理课', content: '', tags: [] };
  return '<div class="field"><label>标题</label><input id="fThTitle" value="' + esc(x.title || '') + '" placeholder="如：这节情绪课的节奏有点快"></div>' +
    '<div class="field"><label>分类</label><select id="fThCat">' +
    THOUGHT_CATS.map(function (c) { return '<option' + (x.category === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>想法内容</label><textarea id="fThContent" style="min-height:150px" placeholder="随手写下观察、灵感、困惑或复盘…">' + esc(x.content || '') + '</textarea></div>' +
    '<div class="field"><label>标签（用逗号分隔，可自定义）</label><input id="fThTags" value="' + esc((x.tags || []).join(', ')) + '" placeholder="如：五年级, 团体动力, 待复盘"></div>';
}
function readThoughtForm() {
  return { title: $('fThTitle').value.trim(), category: $('fThCat').value, content: $('fThContent').value.trim(),
    tags: $('fThTags').value.split(/[,，]/).map(function (t) { return t.trim(); }).filter(Boolean) };
}
function editEntry(key) {
  var item = null; buildSchedule().forEach(function (x) { if (x.key === key) item = x; });
  if (!item) { toast('找不到该课程', 'err'); return; }
  var h = '<div class="notice"><span class="ni">ℹ️</span><div>' + esc(item.name) + ' · 第' + item.week + '周 · 原定 ' +
    esc(item.origDate) + ' ' + esc(item.origTime) +
    (item.ov && item.ov.type === 'move' ? ' → 现改为 ' + esc(item.date) + ' ' + esc(item.time) : '') +
    '（' + (item.week % 2 ? '单周' : '双周') + '）</div></div>';
  h += '<div style="margin-top:14px"><label class="checkline"><input type="radio" name="opType" value="move" checked> 改期到其它日期</label>' +
    '<label class="checkline" style="margin-top:8px"><input type="radio" name="opType" value="cancel"> 取消本次课程</label>' +
    (item.status !== 'normal' ? '<label class="checkline" style="margin-top:8px"><input type="radio" name="opType" value="restore"> 恢复原安排</label>' : '') + '</div>';
  h += '<div id="moveFields" style="margin-top:14px"><div class="field-row">' +
    '<div class="field"><label>新日期</label><input id="fNewDate" type="date" value="' + esc(item.status === 'moved' ? item.date : item.origDate) + '"></div>' +
    '<div class="field"><label>新时间</label><input id="fNewTime" type="time" value="' + esc(item.status === 'moved' ? item.time : item.origTime) + '"></div></div></div>';
  h += '<div class="field" style="margin-top:6px"><label>原因（可选，会记入留痕）</label><input id="fReason" placeholder="如：与家长会冲突"></div>';
  openModal('调整课程', h,
    '<button class="btn" data-act="modal-cancel">关闭</button><button class="btn" data-act="entry-restore" data-key="' + esc(key) + '">恢复原安排</button>' +
    '<button class="btn danger" data-act="entry-cancel" data-key="' + esc(key) + '">取消本次</button>' +
    '<button class="primary-btn" data-act="entry-move" data-key="' + esc(key) + '">确认改期</button>');
  on(document.querySelector('#modalBody input[value="cancel"]'), 'change', function () { $('moveFields').style.display = 'none'; });
  on(document.querySelector('#modalBody input[value="move"]'), 'change', function () { $('moveFields').style.display = 'block'; });
}
function entryOp(key, type) {
  var item = null; buildSchedule().forEach(function (x) { if (x.key === key) item = x; }); if (!item) return;
  var reason = ($('fReason') && $('fReason').value.trim()) || '', idx = -1;
  for (var i = 0; i < S.overrides.length; i++) {
    if (S.overrides[i].courseId === item.courseId && S.overrides[i].date === item.origDate) { idx = i; break; }
  }
  if (type === 'move') {
    var nd = $('fNewDate').value, nt = $('fNewTime').value || item.origTime;
    if (!nd) { toast('请选择新日期', 'warn'); return; }
    var rec = { id: uid(), courseId: item.courseId, date: item.origDate, type: 'move', toDate: nd, toTime: nt, reason: reason, at: Date.now() };
    if (idx >= 0) S.overrides[idx] = rec; else S.overrides.push(rec);
    addLog('move', item.name + '（第' + item.week + '周，原 ' + item.origDate + ' ' + item.origTime + '）改期至 ' + nd + ' ' + nt + (reason ? '；原因：' + reason : ''));
    toast('已改期，并记入留痕', 'ok');
  } else if (type === 'cancel') {
    var rec2 = { id: uid(), courseId: item.courseId, date: item.origDate, type: 'cancel', reason: reason, at: Date.now() };
    if (idx >= 0) S.overrides[idx] = rec2; else S.overrides.push(rec2);
    addLog('cancel', item.name + '（第' + item.week + '周 ' + item.origDate + ' ' + item.origTime + '）已取消' + (reason ? '；原因：' + reason : ''));
    toast('已取消，并记入留痕', 'ok');
  } else if (type === 'restore') {
    if (idx >= 0) S.overrides.splice(idx, 1);
    addLog('restore', item.name + '（第' + item.week + '周 ' + item.origDate + '）恢复原安排');
    toast('已恢复原安排', 'ok');
  }
  save(); closeModal(); render();
}

/* =========================================================
   Word 导出
   ========================================================= */
function downloadFile(name, content, mime) {
  var blob = new Blob(['\ufeff' + content], { type: mime || 'text/plain;charset=utf-8' });
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1200);
}
function exportCase(id) {
  var c = S.cases.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  var name = displayName(c);
  var h = '<html><head><meta charset="utf-8"><title>' + esc(name) + '</title><style>' +
    'body{font-family:"Microsoft YaHei";font-size:12pt;line-height:1.8;color:#333}h1{font-size:18pt;border-bottom:2px solid #7CA98A;padding-bottom:8px}' +
    'h2{font-size:14pt;color:#5C8B6C;margin-top:20px}.meta{color:#888;font-size:10pt}p{margin:6px 0}.part{margin:12px 0}.part b{color:#A97249}' +
    '</style></head><body><h1>个案辅导记录 · ' + esc(name) + '</h1>';
  h += '<p class="meta">年级：' + esc(c.grade || '') + '　班级：' + esc(c.cls || '') + '　标签：' + esc(c.tag || '') +
    '　跟进类型：' + esc(followInfo(c.followType).name) + '　计划跟进：' + esc(c.due || '') +
    '　导出时间：' + esc(fmtTime(Date.now())) + '</p>';
  if (c.note) h += '<h2>要点</h2><p>' + esc(c.note).replace(/\n/g, '<br>') + '</p>';
  h += '<h2>辅导记录（共 ' + (c.records || []).length + ' 次）</h2>';
  (c.records || []).slice().sort(function (a, b) { return a.at - b.at; }).forEach(function (r, i) {
    h += '<h3>第 ' + (i + 1) + ' 次 · ' + esc(fmtTime(r.at)) + ' · 记录人：' + esc(r.author || '本机') + '</h3>';
    h += '<div class="part"><b>① 现状与诉求</b><p>' + esc(r.p1 || '—').replace(/\n/g, '<br>') + '</p></div>';
    h += '<div class="part"><b>② 过程与观察</b><p>' + esc(r.p2 || '—').replace(/\n/g, '<br>') + '</p></div>';
    h += '<div class="part"><b>③ 评估与计划</b><p>' + esc(r.p3 || '—').replace(/\n/g, '<br>') + '</p></div>';
  });
  var doneList = (c.completions || []).slice().sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
  if (c.status === 'done' && c.completedAt && !doneList.some(function (x) { return x.at === c.completedAt; })) {
    doneList.push({ at: c.completedAt, note: c.completionNote || '', by: c.completedBy || '' });
  }
  if (doneList.length) {
    h += '<h2>完成记录（共 ' + doneList.length + ' 次）</h2>';
    doneList.forEach(function (d, i) {
      h += '<p>【' + (i + 1) + ' · ' + esc(fmtTime(d.at)) + ' · ' + esc(d.by || '本机') + '】' +
        esc(d.note || '（未填写）').replace(/\n/g, '<br>') + (d.nextDue ? '　下次跟进：' + esc(d.nextDue) : '') + '</p>';
    });
  }
  downloadFile('个案记录_' + name + '_' + todayStr() + '.doc', h, 'application/msword;charset=utf-8');
  toast('Word 已导出', 'ok');
}
function exportCrisis(id) {
  var c = S.crisis.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  var h = '<html><head><meta charset="utf-8"><title>危机留痕</title><style>body{font-family:"Microsoft YaHei";font-size:12pt;line-height:1.8}h1{font-size:18pt;border-bottom:2px solid #D98E8E}h2{font-size:14pt;color:#A97249;margin-top:20px}.meta{color:#888;font-size:10pt}</style></head><body>';
  h += '<h1>危机事件留痕记录 · ' + esc(c.alias || c.name) + '</h1><p class="meta">建立：' + esc(fmtTime(c.createdAt)) +
    ' · 操作人：' + esc(c.operator || '本机') + (c.locked ? ' · 已于 ' + esc(fmtTime(c.lockedAt)) + ' 锁死（' + esc(c.lockedBy || '') + '）' : ' · 未锁死') + '</p>';
  CRISIS_LEVELS.forEach(function (l, i) {
    var v = c[l.key] || {};
    h += '<h2>' + (i + 1) + '. ' + l.name + '</h2><p class="meta">' +
      (v.at ? esc(fmtTime(v.at)) + ' · ' + esc(v.operator || '本机') : '未填写') + '</p><p>' + esc(v.content || '—').replace(/\n/g, '<br>') + '</p>';
  });
  h += '</body></html>';
  downloadFile('危机留痕_' + (c.alias || '记录') + '_' + todayStr() + '.doc', h, 'application/msword;charset=utf-8');
  toast('记录已导出', 'ok');
}

/* =========================================================
   同步
   ========================================================= */
var syncTimer = null, syncing = false, lastToday = null;
function scheduleSync() {
  if (!S.settings.syncCode) return;
  clearTimeout(syncTimer); syncTimer = setTimeout(function () { doSync('up'); }, 1500);
}
function encKey(code) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(code + '::psy-teacher-wb'), { name: 'PBKDF2' }, false, ['deriveKey'])
    .then(function (base) {
      return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: new TextEncoder().encode('psy-wb-salt-v2'), iterations: 10000, hash: 'SHA-256' },
        base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
}
function b64(buf) { var b = new Uint8Array(buf), s = ''; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); }
function unb64(str) { var s = atob(str), b = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
async function encryptText(text, code) {
  try {
    var key = await encKey(code), iv = crypto.getRandomValues(new Uint8Array(12));
    var buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(text));
    return 'ENC1:' + b64(iv) + ':' + b64(buf);
  } catch (e) { return 'RAW1:' + b64(new TextEncoder().encode(text)); }
}
async function decryptText(text, code) {
  if (text.indexOf('RAW1:') === 0) return new TextDecoder().decode(unb64(text.slice(5)));
  var parts = text.split(':'); var key = await encKey(code);
  var buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(parts[1]) }, key, unb64(parts[2]));
  return new TextDecoder().decode(buf);
}
function setSyncState(cls, label) {
  var el = $('syncState'); if (!el) return;
  el.className = 'sync-state ' + (cls || ''); el.querySelector('.sync-label').textContent = label;
}
function adoptState(obj) {
  S = obj; var d = defaultState();
  if (!S.settings) S.settings = {};
  var migrateOldBrand = !!(S.settings.brandName === '心屿' && !S.settings.brandMigrated);
  for (var k in d.settings) if (S.settings[k] === undefined) S.settings[k] = d.settings[k];
  if (migrateOldBrand) { S.settings.brandName = '心理老师的工作台'; S.settings.brandMigrated = true; }
  normalizePeriods();
  ['courses', 'overrides', 'cases', 'crisis', 'library', 'thoughts', 'logs'].forEach(function (k) { if (!Array.isArray(S[k])) S[k] = []; });
  if (S.settings.maskNames === undefined) S.settings.maskNames = false;
  S.cases.forEach(function (c) {
    if (!c.followType) c.followType = 'short';
    if (!c.realName) c.realName = '';
    if (!Array.isArray(c.completions)) c.completions = [];
  });
  S.thoughts.forEach(function (t) {
    if (!t.category) t.category = '个人思考';
    if (!Array.isArray(t.tags)) t.tags = [];
  });
  S.version = 2; localStorage.setItem(STORE_KEY, JSON.stringify(S));
}
async function doSync(mode, silent) {
  var code = S.settings.syncCode;
  if (!code) { if (!silent) toast('请先在「手机伴侣」设置同步码', 'warn'); return false; }
  if (syncing) return false;
  syncing = true; setSyncState('', '同步中…');
  try {
    if (mode === 'up' || mode === 'sync') {
      var payload = await encryptText(JSON.stringify(S), code);
      var body = 'key=' + encodeURIComponent(code) + '&value=' + encodeURIComponent(payload);
      var r = await fetch(API_BASE + '/update', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body });
      var j = await r.json(); if (!j.status) throw new Error('上传失败');
    }
    if (mode === 'down' || mode === 'sync') {
      var r2 = await fetch(API_BASE + '/' + encodeURIComponent(code) + '?t=' + Date.now(), { cache: 'no-store' });
      var txt = await r2.text();
      if (txt && txt.trim()) {
        var plain = await decryptText(txt.trim(), code), obj = JSON.parse(plain);
        if (obj && obj.settings && Array.isArray(obj.courses)) { adoptState(obj); render(); }
      }
    }
    setSyncState('online', '已同步 ' + new Date().toTimeString().slice(0, 5));
    if (!silent) toast(mode === 'down' ? '已从云端拉取' : mode === 'up' ? '已上传到云端' : '同步完成', 'ok');
    updateSyncInfo(); return true;
  } catch (e) {
    setSyncState('error', '同步失败');
    if (!silent) toast('同步失败：' + e.message, 'err'); return false;
  } finally { syncing = false; }
}
function updateSyncInfo() {
  var el = $('syncInfo'), d = $('syncDetail'), code = S.settings.syncCode;
  if (el) el.textContent = code ? '同步码：' + code + '（数据已加密上传）。本机最后更新：' + fmtTime(S.updatedAt) + '。改动自动同步，每 60 秒刷新一次。' : '未设置同步码时，数据只保存在本机。';
  if (d) d.textContent = code ? '同步码已设置' : '未设置';
}
function newCode() {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  var code = 'psy-'; for (var i = 0; i < 20; i++) code += chars[Math.floor(Math.random() * chars.length)];
  S.settings.syncCode = code; save(); render(); toast('同步码已生成，手机可扫码配对', 'ok'); doSync('up', true);
}
async function connectCode(silent) {
  var inp = $('connectCode'), code = (inp && inp.value.trim()) || '';
  if (!code) { if (!silent) toast('请先粘贴同步码', 'warn'); return; }
  S.settings.syncCode = code; localStorage.setItem(STORE_KEY, JSON.stringify(S)); render();
  var ok = await doSync('down', silent);
  if (ok && !silent) { toast('已连接云端，数据已同步到本机', 'ok'); askNotify(); }
}
function copyCode() {
  var code = S.settings.syncCode; if (!code) { toast('请先生成同步码', 'warn'); return; }
  if (navigator.clipboard) navigator.clipboard.writeText(code).then(function () { toast('同步码已复制', 'ok'); });
  else { var inp = $('syncCodeInput'); if (inp) { inp.select(); document.execCommand('copy'); toast('同步码已复制', 'ok'); } }
}

/* =========================================================
   提醒
   ========================================================= */
function firedSet() { try { return JSON.parse(localStorage.getItem(FIRED_KEY) || '{}'); } catch (e) { return {}; } }
function fireNotify(title, body) {
  toast('⏰ ' + title + ' · ' + body, 'warn');
  if (S.settings.sound) beep();
  if (S.settings.vibrate && navigator.vibrate) navigator.vibrate([200, 100, 200]);
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification(title, { body: body, tag: 'psy-wb-' + Date.now() }); }
    catch (e) { if (navigator.serviceWorker && navigator.serviceWorker.ready) navigator.serviceWorker.ready.then(function (reg) { reg.showNotification(title, { body: body }); }).catch(function () {}); }
  }
}
function beep() {
  try {
    var Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return;
    var ctx = new Ctx();
    [0, 0.28, 0.56].forEach(function (delay) {
      var o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + delay + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + 0.2);
      o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + delay); o.stop(ctx.currentTime + delay + 0.22);
    });
    setTimeout(function () { ctx.close(); }, 1200);
  } catch (e) {}
}
function checkReminders() {
  var now = nowMin(), t = todayStr(), fired = firedSet(), changed = false;
  if (lastToday && lastToday !== t && currentView === 'schedule' && schedWeek === null) render();
  lastToday = t;
  buildSchedule().forEach(function (x) {
    if (x.date !== t || x.status === 'cancelled') return;
    var lead = timeToMin(x.time) - (+S.settings.reminderMin || 0), id = 'c-' + x.key + '-' + t;
    if (now >= lead && now < lead + 30 && !fired[id]) {
      fired[id] = 1; changed = true;
      fireNotify('即将上课：' + x.name, x.time + ' · ' + WEEKDAYS[parseDate(x.date).getDay()] + (x.location ? ' · ' + x.location : ''));
    }
  });
  S.cases.forEach(function (c) {
    if (c.status === 'done' || !c.due || c.due !== t) return;
    var id = 'case-' + c.id + '-' + t;
    if (now >= 9 * 60 && now < 9 * 60 + 30 && !fired[id]) {
      fired[id] = 1; changed = true;
      fireNotify('个案跟进提醒：' + displayName(c), followInfo(c.followType).name + (c.note ? ' · ' + prettyNote(c.note, 40) : ''));
    }
  });
  if (changed) localStorage.setItem(FIRED_KEY, JSON.stringify(fired));
}
function askNotify() {
  if (!('Notification' in window)) { toast('当前浏览器不支持通知提醒', 'warn'); return; }
  Notification.requestPermission().then(function (p) {
    if (p === 'granted') { $('bellBtn').classList.add('on'); toast('通知已开启，到点会提醒你', 'ok'); }
    else toast('未获得通知权限，请在浏览器设置中允许', 'warn');
  });
}

/* =========================================================
   事件绑定
   ========================================================= */
function quickAdd() {
  var opts = [
    ['add-case', '👤', '学生档案', '新增学生 / 个案'],
    ['add-appoint', '📅', '预约安排', '登记一条预约'],
    ['add-course', '📖', '课程', '添加一门课程'],
    ['add-thought', '💭', '我的想法', '记一条想法'],
    ['add-lib', '📚', '成长资料', '归档一份资料']
  ];
  var body = '<div class="quick-grid">' + opts.map(function (x) {
    return '<button class="quick-item" data-act="' + x[0] + '"><span class="qi-ico">' + x[1] + '</span>' +
      '<b>' + x[2] + '</b><small>' + x[3] + '</small></button>';
  }).join('') + '</div>';
  openModal('快捷新增', body, '<button class="btn" data-act="modal-cancel">取消</button>');
}

function bindStatic() {
  document.querySelectorAll('[data-view]').forEach(function (b) { on(b, 'click', function () { go(b.getAttribute('data-view')); }); });
  on($('brandBtn'), 'click', editBrand);
  on($('menuBtn'), 'click', function () { $('sidebar').classList.toggle('open'); });
  on($('modalClose'), 'click', closeModal);
  on($('modalMask'), 'click', function (e) { if (e.target === $('modalMask')) closeModal(); });
  on($('bellBtn'), 'click', askNotify);
  on($('privacyBtn'), 'click', function () {
    S.settings.maskNames = !S.settings.maskNames;
    save(); render();
    toast(S.settings.maskNames ? '已隐藏名字，只显示姓氏' : '已显示完整姓名', 'ok');
  });
  on($('quickAddBtn'), 'click', quickAdd);
  on($('sidebarSyncBtn'), 'click', function () { doSync('sync'); });

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var act = el.getAttribute('data-act'), id = el.getAttribute('data-id'), key = el.getAttribute('data-key');
    switch (act) {
      case 'go': go(el.getAttribute('data-v')); break;
      case 'edit-brand': editBrand(); break;
      case 'pick-brand-avatar': $('brandAvatarFile') && $('brandAvatarFile').click(); break;
      case 'reset-brand': resetBrand(); break;
      case 'go-current-week': schedWeek = null; render(); break;
      case 'edit-term': editTerm(); break;
      case 'edit-periods': editPeriods(); break;
      case 'period-tab':
        S.settings.periods[periodEditKey] = readPeriodModal();
        periodEditKey = el.getAttribute('data-k') || el.getAttribute('data-g') || '初一'; renderPeriodModal(); break;
      case 'period-add':
        S.settings.periods[periodEditKey] = readPeriodModal();
        periodListFor(periodEditKey).push({ n: '新节次', start: '08:00', end: '08:40', kind: 'class' });
        renderPeriodModal(); break;
      case 'period-del':
        S.settings.periods[periodEditKey] = readPeriodModal();
        S.settings.periods[periodEditKey].splice(+el.getAttribute('data-i'), 1);
        renderPeriodModal(); break;
      case 'period-add-class': addClassPeriods(); break;
      case 'period-del-class': delClassPeriods(); break;
      case 'period-reset':
        S.settings.periods[periodEditKey] = periodEditKey.indexOf('|') > 0
          ? JSON.parse(JSON.stringify(getPeriods(periodEditKey.split('|')[0])))
          : JSON.parse(JSON.stringify(defaultPeriods()[periodEditKey]));
        renderPeriodModal(); break;
      case 'period-save':
        savePeriods(periodEditKey, readPeriodModal()); closeModal(); break;
      case 'import-excel': $('courseExcelFile') && $('courseExcelFile').click(); break;
      case 'download-course-template': downloadCourseTemplate(); break;
      case 'import-students': $('studentExcelFile') && $('studentExcelFile').click(); break;
      case 'download-student-template': downloadStudentTemplate(); break;
      case 'quick-add': quickAdd(); break;
      case 'modal-cancel': closeModal(); break;
      case 'modal-confirm': closeModal(); if (pendingConfirm) { var f = pendingConfirm; pendingConfirm = null; f(); } break;
      case 'case-toggle': caseToggle(id); break;
      case 'sched-mode': schedMode = el.getAttribute('data-mode'); render(); break;
      case 'add-course': addCourse(); break;
      case 'edit-course': editCourse(id); break;
      case 'del-course': delCourse(id); break;
      case 'edit-case-quick': editCaseQuick(id); break;
      case 'add-appoint': addAppoint(); break;
      case 'edit-appoint': editAppoint(id); break;
      case 'del-appoint': delAppoint(id); break;
      case 'appoint-mode': appointMode = el.getAttribute('data-m'); render(); break;
      case 'edit-entry': editEntry(key); break;
      case 'entry-move': entryOp(key, 'move'); break;
      case 'entry-cancel': entryOp(key, 'cancel'); break;
      case 'entry-restore': entryOp(key, 'restore'); break;
      case 'add-slot': addCourse(); break;
      case 'case-filter': caseFilter = el.getAttribute('data-f'); render(); break;
      case 'add-case': addCase(); break;
      case 'del-case': delCase(id); break;
      case 'open-case': caseTab = 'record'; openCase(id); break;
      case 'case-tab': caseTab = el.getAttribute('data-t'); var c = S.cases.filter(function (x) { return x.id === id; })[0]; if (c) renderCaseModal(c); break;
      case 'save-case-info': saveCaseInfo(id); break;
      case 'export-case': exportCase(id); break;
      case 'add-record': addRecord(id); break;
      case 'edit-record': addRecord(id, el.getAttribute('data-r')); break;
      case 'del-record': delRecord(id, el.getAttribute('data-r')); break;
      case 'add-lib': addLib(); break;
      case 'edit-lib': editLib(id); break;
      case 'del-lib': delLib(id); break;
      case 'lib-cat': libCat = el.getAttribute('data-c'); libTag = ''; render(); break;
      case 'lib-tag': libTag = el.getAttribute('data-t'); render(); break;
      case 'add-thought': addThought(); break;
      case 'edit-thought': editThought(id); break;
      case 'del-thought': delThought(id); break;
      case 'thought-cat': thoughtCat = el.getAttribute('data-c'); thoughtTag = ''; render(); break;
      case 'thought-tag': thoughtTag = el.getAttribute('data-t'); render(); break;
      case 'copy-code': copyCode(); break;
      case 'new-code': newCode(); break;
      case 'connect-code': connectCode(); break;
      case 'sync-now': doSync('sync'); break;
      case 'push-now': doSync('up'); break;
      case 'pull-now': doSync('down'); break;
      case 'save-remind': saveRemind(); break;
      case 'test-notify': fireNotify('测试提醒', '这是一条测试通知，到点提醒就是这个样子。'); break;
      case 'save-settings': saveSettings(); break;
      case 'export-data': exportData(); break;
      case 'import-data': $('importFile') && $('importFile').click(); break;
      case 'clear-data': clearData(); break;
    }
  });

  /* 拖拽：个案看板 */
  document.addEventListener('dragstart', function (e) {
    var caseCard = e.target.closest && e.target.closest('[data-act="case-drag"]');
    if (caseCard && e.dataTransfer) {
      e.dataTransfer.setData('text/case-id', caseCard.getAttribute('data-id'));
      e.dataTransfer.effectAllowed = 'move'; caseCard.classList.add('dragging');
    }
  });
  document.addEventListener('dragover', function (e) {
    var col = e.target.closest && e.target.closest('[data-act="case-drop"]');
    if (col) { e.preventDefault(); col.classList.add('dragover'); }
  });
  document.addEventListener('dragleave', function (e) {
    var col = e.target.closest && e.target.closest('[data-act="case-drop"]');
    if (col) col.classList.remove('dragover');
  });
  document.addEventListener('dragend', function () {
    document.querySelectorAll('.dragover, .kb-card.dragging').forEach(function (el) { el.classList.remove('dragover'); el.classList.remove('dragging'); });
  });
  document.addEventListener('drop', function (e) {
    var col = e.target.closest && e.target.closest('[data-act="case-drop"]');
    if (!col || !e.dataTransfer) return;
    e.preventDefault(); col.classList.remove('dragover');
    var cid = e.dataTransfer.getData('text/case-id');
    if (cid) moveCaseTo(cid, col.getAttribute('data-follow'));
  });
}
function bindDynamic() {
  var sel = $('weekSelect'); if (sel) on(sel, 'change', function () { schedWeek = +sel.value; render(); });
  var cs = $('classSelect'); if (cs) on(cs, 'change', function () { schedClass = cs.value; render(); });
  var bf = $('brandAvatarFile'); if (bf) on(bf, 'change', brandAvatarPicked);
  var cf = $('courseExcelFile'); if (cf) on(cf, 'change', importCoursesExcel);
  var sf = $('studentExcelFile'); if (sf) on(sf, 'change', importStudentsExcel);
  var search = $('libSearch');
  if (search) on(search, 'input', function () {
    libQ = search.value; var pos = search.selectionStart; render();
    var ns = $('libSearch'); if (ns) { ns.focus(); ns.setSelectionRange(pos, pos); }
  });
  var ts = $('thoughtSearch');
  if (ts) on(ts, 'input', function () {
    thoughtQ = ts.value; var pos = ts.selectionStart; render();
    var ns = $('thoughtSearch'); if (ns) { ns.focus(); ns.setSelectionRange(pos, pos); }
  });
  var f = $('importFile'); if (f) on(f, 'change', importData);
  var ss = $('studentSearch'); if (ss) on(ss, 'input', function () {
    studentQ = ss.value; var pos = ss.selectionStart; render();
    var ns = $('studentSearch'); if (ns) { ns.focus(); ns.setSelectionRange(pos, pos); }
  });
  var sc = $('studentCareSel'); if (sc) on(sc, 'change', function () { studentCare = sc.value; render(); });
  var as = $('appointSearch'); if (as) on(as, 'input', function () {
    appointQ = as.value; var pos = as.selectionStart; render();
    var na = $('appointSearch'); if (na) { na.focus(); na.setSelectionRange(pos, pos); }
  });
  var at = $('appointTypeSel'); if (at) on(at, 'change', function () { appointType = at.value; render(); });
  var ast = $('appointStatusSel'); if (ast) on(ast, 'change', function () { appointStatus = ast.value; render(); });
}

/* ---------- 课程表 Excel 导入 ---------- */
function parseDelimited(text, delim) {
  var rows = [], row = [], cur = '', quoted = false;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quoted) {
      if (ch === '"') {
        if (text.charAt(i + 1) === '"') { cur += '"'; i++; }
        else quoted = false;
      } else cur += ch;
    } else {
      if (ch === '"') quoted = true;
      else if (ch === delim) { row.push(cur.trim()); cur = ''; }
      else if (ch === '\n') { row.push(cur.trim()); rows.push(row); row = []; cur = ''; }
      else if (ch !== '\r') cur += ch;
    }
  }
  if (cur !== '' || row.length) { row.push(cur.trim()); rows.push(row); }
  return rows.filter(function (r) {
    return r.some(function (c) { return String(c || '').trim() !== ''; });
  });
}
function cellGrade(v) {
  var s = String(v || '').trim();
  if (!s) return '初一';
  if (s.indexOf('初一') >= 0 || s.indexOf('七年级') >= 0) return '初一';
  if (s.indexOf('初二') >= 0 || s.indexOf('八年级') >= 0) return '初二';
  return s;
}
function cellClass(v) {
  var s = String(v || '').trim().replace(/[（）()]/g, '');
  if (!s) return '';
  var m = s.match(/(\d+|[一二三四五六七八九十]+)\s*班/);
  if (m) {
    var x = m[1];
    if (/^[一二三四五六七八九十]+$/.test(x)) {
      var map = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
      x = map[x] || x;
    }
    return x + '班';
  }
  if (/班$/.test(s)) return s;
  return '';
}
function cellWeekType(v, grade) {
  var s = String(v || '').trim(), g = String(grade || '');
  if (/每周|全部|all/i.test(s)) return 'all';
  if (/单|odd/i.test(s)) return 'odd';
  if (/双|even/i.test(s)) return 'even';
  if (g.indexOf('初二') >= 0 || g.indexOf('八年级') >= 0) return 'even';
  return 'odd';
}
function cellDay(v) {
  var s = String(v || '').trim();
  var m = s.match(/([一二三四五六日天1-7])/);
  if (!m) return 1;
  var map = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7 };
  var n = map[m[1]] !== undefined ? map[m[1]] : +m[1];
  if (isNaN(n) || n < 1) return 1;
  return Math.min(n, 5);
}
function cellTime(v) {
  var s = String(v || '').trim();
  if (!s) return '08:00';
  if (/^\d+(\.\d+)?$/.test(s)) {
    var n = +s;
    if (n < 1 && n >= 0) {
      var mins = Math.round(n * 24 * 60);
      return pad(Math.floor(mins / 60) % 24) + ':' + pad(mins % 60);
    }
  }
  var m = s.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
  if (m) return pad(+m[1]) + ':' + m[2];
  var h = s.match(/(\d{1,2})\s*点/);
  if (h) return pad(+h[1]) + ':00';
  return '08:00';
}
function rowsToCourses(rows) {
  if (!Array.isArray(rows) || !rows.length) return [];
  var norm = function (s) { return String(s || '').replace(/[\s_\-]/g, '').toLowerCase(); };
  var defs = {
    name: ['课程名称', '课程名', '名称', '课程', '课名', 'name'],
    grade: ['年级', 'grade'],
    cls: ['班级', '班别', '班', 'class'],
    weekType: ['重复规则', '单双周', '周次', '规则', '重复', 'weektype'],
    day: ['星期', '周几', '上课日', 'day'],
    time: ['开始时间', '上课时间', '时间', 'time'],
    end: ['结束时间', '下课时间', 'end'],
    location: ['地点', '教室', '位置', 'location']
  };
  var headers = rows[0].map(norm);
  var allAlias = [];
  Object.keys(defs).forEach(function (k) { allAlias = allAlias.concat(defs[k]); });
  var hasHeader = headers.some(function (h) {
    return allAlias.some(function (a) { return h.indexOf(a) >= 0; });
  });
  var idx = { name: 0, grade: 1, cls: 2, weekType: 3, day: 4, time: 5, end: 6, location: 7 };
  if (hasHeader) {
    Object.keys(defs).forEach(function (k) {
      idx[k] = -1;
      headers.forEach(function (h, i) {
        if (idx[k] < 0 && defs[k].some(function (a) { return h.indexOf(a) >= 0; })) idx[k] = i;
      });
    });
  }
  var get = function (r, i) { return i >= 0 && i < r.length ? String(r[i] || '').trim() : ''; };
  var out = [];
  for (var i = hasHeader ? 1 : 0; i < rows.length; i++) {
    var r = rows[i] || [];
    var name = get(r, idx.name); if (!name) continue;
    var gradeCell = get(r, idx.grade);
    var grade = cellGrade(gradeCell);
    var cls = idx.cls >= 0 ? cellClass(get(r, idx.cls)) : cellClass(gradeCell);
    out.push({
      id: uid(), name: name, grade: grade, cls: cls,
      weekType: cellWeekType(get(r, idx.weekType), grade),
      day: cellDay(get(r, idx.day)),
      time: cellTime(get(r, idx.time)),
      end: idx.end >= 0 ? cellTime(get(r, idx.end)) : '',
      location: get(r, idx.location)
    });
  }
  return out;
}
function downloadCourseTemplate() {
  var csv = '\ufeff课程名称,年级,班级,重复规则,星期,开始时间,结束时间,地点\n' +
    '心理活动课,初一,1班,单周,周一,08:00,08:40,心理辅导室\n' +
    '心理班会,初一,2班,单周,周二,08:50,09:30,教室\n' +
    '心理班会,初二,1班,双周,周三,09:00,09:40,教室\n' +
    '团体辅导,初二,2班,每周,周五,14:10,14:50,团体活动室\n';
  downloadFile('课程表导入模板.csv', csv, 'text/csv;charset=utf-8');
  toast('模板已下载，填好后直接导入即可', 'ok');
}
function applyCourseRows(rows, sourceName) {
  var list = rowsToCourses(rows);
  if (!list.length) { toast('没有识别到课程，请使用模板或检查表头', 'err'); return; }
  confirmDo('导入课程表',
    '从「' + sourceName + '」识别到 ' + list.length + ' 门课程。将替换现有 ' + S.courses.length +
    ' 门课程，原有改期/取消设置会清空（变更留痕保留）。确定继续吗？', function () {
      S.courses = list; S.overrides = []; schedWeek = null;
      addLog('settings', '导入课程表：' + sourceName + '，共 ' + list.length + ' 门课程');
      save(); render();
      toast('已导入 ' + list.length + ' 门课程，已排满 ' + S.settings.weeks + ' 周', 'ok');
    });
}
function importCoursesExcel(e) {
  var f = e.target.files && e.target.files[0]; if (!f) return;
  var fname = f.name || '', lower = fname.toLowerCase();
  var finish = function (rows) { applyCourseRows(rows, fname); };
  if (/\.csv$/.test(lower)) {
    var r = new FileReader();
    r.onload = function () {
      var text = String(r.result || '').replace(/^\ufeff/, '');
      var first = text.split(/\r?\n/)[0] || '';
      var delim = first.split('\t').length > first.split(',').length ? '\t' : ',';
      finish(parseDelimited(text, delim));
    };
    r.onerror = function () { toast('CSV 读取失败', 'err'); };
    r.readAsText(f, 'UTF-8');
  } else {
    if (typeof XLSX === 'undefined') {
      toast('Excel 解析组件未加载，请另存为 CSV 后导入', 'err'); return;
    }
    var r2 = new FileReader();
    r2.onload = function () {
      try {
        var wb = XLSX.read(new Uint8Array(r2.result), { type: 'array' });
        var ws = wb.Sheets[wb.SheetNames[0]];
        var rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: '' });
        finish(rows);
      } catch (err) { toast('Excel 读取失败：' + err.message, 'err'); }
    };
    r2.onerror = function () { toast('Excel 读取失败', 'err'); };
    r2.readAsArrayBuffer(f);
  }
  e.target.value = '';
}

/* ---------- 节次时间设置（年级默认 + 每个班独立一套） ---------- */
var periodEditKey = '初一';
function periodListFor(key) {
  var k = String(key || '').split('|');
  return getPeriods(k[0], k.slice(1).join('|'));
}
function editPeriods() {
  periodEditKey = '初一';
  renderPeriodModal();
}
function renderPeriodModal() {
  var list = periodListFor(periodEditKey);
  var h = '<div class="notice" style="margin-bottom:14px"><span class="ni">🕐</span><div>每个年级有一套默认时间，<b>每个班还可以单独一套</b>。课程会按开始时间自动落到对应节次；「大课间 / 眼保健操」这类非上课时段整行显示，不排课。</div></div>';
  h += '<div class="tabs" style="margin-bottom:12px;flex-wrap:wrap">';
  ['初一', '初二'].concat(allClassKeys().map(function (k) { return k.key; })).forEach(function (k) {
    h += '<button class="tab ' + (periodEditKey === k ? 'active' : '') + '" data-act="period-tab" data-k="' + esc(k) + '">' +
      esc(classLabel(k)) + ' · ' + periodListFor(k).length + ' 节</button>';
  });
  h += '</div>';
  h += '<div class="period-edit-head"><span>节次名称</span><span>开始</span><span>结束</span><span>类型</span><span></span></div>';
  list.forEach(function (p, i) {
    h += '<div class="period-edit-row" data-i="' + i + '">' +
      '<input class="pe-n" value="' + esc(p.n) + '" placeholder="如：第一节">' +
      '<input class="pe-s" type="time" value="' + esc(p.start) + '">' +
      '<input class="pe-e" type="time" value="' + esc(p.end) + '">' +
      '<select class="pe-k"><option value="class"' + (p.kind !== 'break' ? ' selected' : '') + '>上课</option><option value="break"' + (p.kind === 'break' ? ' selected' : '') + '>课间/活动</option></select>' +
      '<button class="btn sm danger" data-act="period-del" data-i="' + i + '" title="删除这一节">×</button></div>';
  });
  h += '<div class="row" style="margin-top:12px"><button class="btn sm" data-act="period-add">＋ 添加一节</button>' +
    '<button class="btn sm" data-act="period-add-class">＋ 新增班级时间</button>' +
    (periodEditKey.indexOf('|') > 0 ? '<button class="btn sm danger" data-act="period-del-class">删除本班时间</button>' : '') +
    '<button class="btn sm ghost" data-act="period-reset">恢复默认</button></div>';
  var foot = '<button class="btn" data-act="modal-cancel">取消</button><button class="primary-btn" data-act="period-save">保存</button>';
  openModal('节次时间设置 · ' + classLabel(periodEditKey), h, foot, true);
}
function readPeriodModal() {
  var list = periodListFor(periodEditKey), next = [];
  document.querySelectorAll('.period-edit-row').forEach(function (row) {
    var i = +row.getAttribute('data-i'), p = list[i] || {};
    next.push({
      n: (row.querySelector('.pe-n').value || '').trim() || ('第' + (i + 1) + '节'),
      start: row.querySelector('.pe-s').value || '08:00',
      end: row.querySelector('.pe-e').value || '08:40',
      kind: row.querySelector('.pe-k').value === 'break' ? 'break' : 'class'
    });
  });
  return next;
}
function savePeriods(key, list) {
  list.sort(function (a, b) { return a.start.localeCompare(b.start); });
  S.settings.periods[key] = list;
  addLog('settings', '设置' + classLabel(key) + '节次时间，共 ' + list.length + ' 节');
  save(); render();
  toast(classLabel(key) + '节次时间已保存，课程表已按新时间归位', 'ok');
}
function addClassPeriods() {
  var h = '<div class="field"><label>年级</label><select id="fNewClassGrade">' +
    ['初一', '初二'].map(function (g) { return '<option value="' + g + '">' + g + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>班级</label><input id="fNewClassName" placeholder="如：1班 或 三班"></div>' +
    '<div class="hint">会先复制该年级当前的节次时间，创建后可以单独修改，不影响其他班。</div>';
  openModal('新增班级节次时间', h, saveFoot('创建'));
  pendingConfirm = function () {
    var g = $('fNewClassGrade').value, c = ($('fNewClassName').value || '').trim();
    if (!c) { toast('请填写班级', 'warn'); return; }
    var key = periodKey(g, c);
    if (S.settings.periods[key]) { toast('该班级已有独立时间', 'warn'); return; }
    S.settings.periods[key] = JSON.parse(JSON.stringify(getPeriods(g)));
    periodEditKey = key;
    addLog('settings', '新增' + classLabel(key) + '独立节次时间');
    save(); render(); renderPeriodModal();
    toast(c + ' 已创建独立节次时间', 'ok');
  };
}
function delClassPeriods() {
  if (periodEditKey.indexOf('|') < 0) return;
  var key = periodEditKey;
  confirmDo('删除班级时间', '删除后该班将使用年级默认时间，已排课程不受影响。确定吗？', function () {
    delete S.settings.periods[key];
    addLog('settings', '删除' + classLabel(key) + '独立节次时间');
    periodEditKey = key.split('|')[0];
    save(); render(); renderPeriodModal();
    toast('已删除，恢复使用年级默认时间', 'ok');
  });
}

/* ---------- 学期设置 ---------- */
function editTerm() {
  var h = '<div class="notice" style="margin-bottom:15px"><span class="ni">📅</span><div>每个新学期重新设置一次即可。选第一周的<b>任意一天</b>，系统会自动对齐到那一周的周一，并按今天重新显示当前是第几周。课程表会按新的起始日整体重算。</div></div>';
  h += '<div class="field"><label>新学期第 1 周（任选一天）</label><input id="fTermStart" type="date" value="' + esc(S.settings.termStart) + '"></div>';
  h += '<div class="field"><label>总周数</label><input id="fTermWeeks" type="number" min="1" max="40" value="' + esc(S.settings.weeks) + '"></div>';
  openModal('新学期设置', h, saveFoot('保存并重新排课'));
  pendingConfirm = function () {
    var v = ($('fTermStart') && $('fTermStart').value) || '';
    if (!v) { toast('请选择第 1 周的日期', 'warn'); return; }
    var d = parseDate(v);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    S.settings.termStart = dateStr(d);
    S.settings.weeks = Math.max(1, Math.min(40, +($('fTermWeeks') && $('fTermWeeks').value) || 18));
    schedWeek = null;
    addLog('settings', '新学期第1周设为 ' + S.settings.termStart + '，共 ' + S.settings.weeks + ' 周');
    save(); render();
    toast('已设置：第1周 ' + S.settings.termStart + ' 起，当前是第 ' + currentWeekNo() + ' 周', 'ok');
  };
}

/* ---------- 课程操作 ---------- */
function addCourse() {
  openModal('添加固定课程', courseForm(), saveFoot('保存并排满 ' + S.settings.weeks + ' 周'));
  bindCourseForm();
  pendingConfirm = function () {
    var d = readCourseForm(); if (!d.name) { toast('请填写课程名称', 'warn'); return; }
    d.id = uid(); S.courses.push(d); save(); render();
    toast('已按' + (d.weekType === 'odd' ? '单周' : d.weekType === 'even' ? '双周' : '每周') + '自动排满 ' + S.settings.weeks + ' 周', 'ok');
  };
}
function editCourse(id) {
  var c = S.courses.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  openModal('编辑课程', courseForm(c), saveFoot());
  bindCourseForm();
  pendingConfirm = function () {
    var d = readCourseForm(), changed = false;
    Object.keys(d).forEach(function (k) { if (c[k] !== d[k]) { c[k] = d[k]; changed = true; } });
    if (changed) S.overrides = S.overrides.filter(function (o) { return o.courseId !== id; });
    save(); render(); toast('已保存，课程表已重新生成', 'ok');
  };
}
function delCourse(id) {
  var c = S.courses.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  confirmDo('删除课程', '确定删除「' + c.name + '」吗？该课程的所有排课与变更记录也会一并删除。', function () {
    S.courses = S.courses.filter(function (x) { return x.id !== id; });
    S.overrides = S.overrides.filter(function (o) { return o.courseId !== id; });
    save(); render(); toast('已删除');
  });
}

/* ---------- 学生档案 / 预约操作 ---------- */
function caseQuickForm(c) {
  var h = '<div class="field"><label>学生姓名（真实姓名）</label><input id="fRealName" value="' + esc(c.realName || '') + '" placeholder="如：陈思远"></div>';
  h += '<div class="field-row"><div class="field"><label>年级</label><input id="fGrade" value="' + esc(c.grade || '') + '" placeholder="初一"></div>' +
    '<div class="field"><label>班级</label><input id="fCls" value="' + esc(c.cls || '') + '" placeholder="(3)班"></div></div>';
  h += '<div class="field"><label>监护人</label><input id="fGuardian" value="' + esc(c.guardian || '') + '" placeholder="如：父亲 陈先生"></div>';
  h += '<div class="field-row"><div class="field"><label>关怀级别</label><select id="fCareLevel">' +
    CARE_LEVELS.map(function (x) { return '<option' + (c.careLevel === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>风险等级</label><select id="fRiskLevel">' +
    RISK_LEVELS.map(function (x) { return '<option' + (c.riskLevel === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div></div>';
  h += '<div class="field-row"><div class="field"><label>结案状态</label><select id="fClosed">' +
    ['未结案', '已结案'].map(function (x) { return '<option' + (c.closed === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>下次跟进</label><input id="fDue" type="date" value="' + esc(c.due || '') + '"></div></div>';
  h += '<div class="field"><label>标签（逗号分隔）</label><input id="fSTags" value="' + esc((c.tags || []).join(', ')) + '" placeholder="如：转介, 单亲家庭"></div>';
  h += '<div class="field"><label>基础情况</label><textarea id="fBase" placeholder="简要描述学生基础情况">' + esc(c.base || '') + '</textarea></div>';
  h += '<div class="field"><label>心理评估</label><textarea id="fEvaluation">' + esc(c.evaluation || '') + '</textarea></div>';
  return h;
}
function readCaseQuickForm(c) {
  var get = function (id) { return $(id) ? $(id).value : ''; };
  return {
    realName: get('fRealName').trim(), grade: get('fGrade').trim(), cls: get('fCls').trim(),
    guardian: get('fGuardian').trim(), careLevel: get('fCareLevel') || '一般关注',
    riskLevel: get('fRiskLevel') || '低', closed: get('fClosed') || '未结案', due: get('fDue'),
    tags: get('fSTags').split(/[,，]/).map(function (x) { return x.trim(); }).filter(Boolean),
    base: get('fBase').trim(), evaluation: get('fEvaluation').trim()
  };
}
function editCaseQuick(id) {
  var c = S.cases.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  openModal('编辑学生档案 · ' + (c.code || ''), caseQuickForm(c), saveFoot(), true);
  pendingConfirm = function () {
    var d = readCaseQuickForm(c);
    Object.keys(d).forEach(function (k) { c[k] = d[k]; });
    if (!c.createdAt) c.createdAt = Date.now();
    addLog('case', '更新学生档案 ' + (c.code || '') + ' ' + displayName(c));
    save(); render(); toast('学生档案已保存', 'ok');
  };
}
function appointForm(a) {
  a = a || { studentName: '', at: '', type: '个体咨询', status: '待确认', note: '' };
  var d = (a.at || '').slice(0, 10), tm = (a.at || '').slice(11, 16) || '09:00';
  var h = '<div class="field"><label>学生 / 对象</label><input id="fApName" value="' + esc(a.studentName) + '" placeholder="如：陈思远"></div>';
  h += '<div class="field-row"><div class="field"><label>日期</label><input id="fApDate" type="date" value="' + esc(d || todayStr()) + '"></div>' +
    '<div class="field"><label>时间</label><input id="fApTime" type="time" value="' + esc(tm) + '"></div></div>';
  h += '<div class="field-row"><div class="field"><label>预约类型</label><select id="fApType">' +
    APPOINT_TYPES.map(function (x) { return '<option' + (a.type === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>状态</label><select id="fApStatus">' +
    APPOINT_STATUS.map(function (x) { return '<option' + (a.status === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></div></div>';
  h += '<div class="field"><label>备注</label><textarea id="fApNote">' + esc(a.note || '') + '</textarea></div>';
  return h;
}
function readAppointForm() {
  var g = function (id) { return $(id) ? $(id).value : ''; };
  return { studentName: g('fApName').trim(), at: g('fApDate') + ' ' + g('fApTime'),
    type: g('fApType'), status: g('fApStatus'), note: g('fApNote').trim() };
}
function addAppoint() {
  openModal('新增预约', appointForm(), saveFoot());
  pendingConfirm = function () {
    var d = readAppointForm(); if (!d.studentName) { toast('请填写学生', 'warn'); return; }
    d.id = uid(); d.code = nextCode(S.appointments, 'AP');
    S.appointments.push(d); save(); render(); toast('预约已添加', 'ok');
  };
}
function editAppoint(id) {
  var a = S.appointments.filter(function (x) { return x.id === id; })[0]; if (!a) return;
  openModal('编辑预约 · ' + (a.code || ''), appointForm(a), saveFoot());
  pendingConfirm = function () {
    var d = readAppointForm(); Object.keys(d).forEach(function (k) { a[k] = d[k]; });
    save(); render(); toast('预约已保存', 'ok');
  };
}
function delAppoint(id) {
  var a = S.appointments.filter(function (x) { return x.id === id; })[0]; if (!a) return;
  confirmDo('删除预约', '确定删除「' + (a.studentName || '') + ' ' + (a.at || '') + '」吗？', function () {
    S.appointments = S.appointments.filter(function (x) { return x.id !== id; });
    save(); render(); toast('已删除');
  });
}

/* ---------- 个案操作 ---------- */
function moveCaseTo(id, followType) {
  var c = S.cases.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  var next = followInfo(followType);
  if (c.followType === next.key) return;
  var from = followInfo(c.followType).name;
  c.followType = next.key;
  if (next.key === 'monthly' && c.status !== 'done' && !c.due) c.due = todayStr();
  addLog('case', displayName(c) + ' 从「' + from + '」切换到「' + next.name + '」');
  save(); render(); toast('已切换到「' + next.name + '」', 'ok');
}
function addCompletion(c, note, nextDue, by) {
  c.completions = c.completions || [];
  c.completions.push({ id: uid(), at: Date.now(), note: note || '', nextDue: nextDue || '', by: by || S.settings.teacher || '本机' });
}
function caseToggle(id) {
  var c = S.cases.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  if (c.status === 'done') {
    c.status = 'active'; c.completedAt = null; c.completionNote = '';
    addLog('case', displayName(c) + ' 已恢复为待跟进');
    save(); render(); toast('已恢复为待跟进');
    return;
  }
  var monthly = c.followType === 'monthly';
  var suggested = nextMonth(c.due || todayStr());
  var body = '<div class="notice" style="margin-bottom:14px"><span class="ni">✅</span><div>' +
    (monthly ? '这是<b>定期跟进</b>：本次完成后会保留完成记录，并自动生成下个月的新跟进日期，个案仍留在看板里。'
             : '完成后条目会划掉并保留完成记录，可在档案的「完成记录」页查看。') + '</div></div>';
  body += '<div class="field"><label>完成记录（可选，会保留）</label><textarea id="fDoneNote" placeholder="如：已谈话并约定两周后回访"></textarea></div>';
  if (monthly) body += '<div class="field"><label>下次跟进日期</label><input id="fNextDue" type="date" value="' + suggested + '"></div>';
  openModal('完成个案 · ' + displayName(c), body, saveFoot(monthly ? '完成本次并排下月' : '确认完成'));
  pendingConfirm = function () {
    var note = ($('fDoneNote') && $('fDoneNote').value.trim()) || '';
    var nextDue = monthly ? (($('fNextDue') && $('fNextDue').value) || suggested) : '';
    c.completedAt = Date.now(); c.completionNote = note; c.completedBy = S.settings.teacher || '本机';
    addCompletion(c, note, nextDue, c.completedBy);
    if (monthly) {
      c.due = nextDue; c.status = 'active';
      addLog('case', displayName(c) + ' 完成本次定期跟进，下次跟进 ' + nextDue);
      toast('已完成本次，下次跟进已排到 ' + nextDue, 'ok');
    } else {
      c.status = 'done';
      addLog('case', displayName(c) + ' 已完成，完成记录已保留');
      toast('已划掉，完成记录已保留', 'ok');
    }
    save(); render();
  };
}
function addCase() {
  openModal('新增个案', caseForm(), saveFoot('保存'));
  pendingConfirm = function () {
    var d = readCaseForm();
    if (!d.realName && !d.alias) { toast('请填写学生姓名或化名', 'warn'); return; }
    d.id = uid(); d.status = 'active'; d.createdAt = Date.now(); d.completedAt = null; d.completionNote = '';
    d.records = []; d.completions = [];
    S.cases.unshift(d); save(); render(); toast('个案已添加', 'ok');
  };
}
function saveCaseInfo(id) {
  var c = S.cases.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  var d = readCaseForm(); Object.keys(d).forEach(function (k) { c[k] = d[k]; });
  if (c.followType === 'monthly' && !c.due) c.due = todayStr();
  save(); openCase(id); toast('档案信息已保存', 'ok');
}
function delCase(id) {
  var c = S.cases.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  confirmDo('删除个案', '确定删除「' + displayName(c) + '」吗？辅导记录和完成记录都会一并删除，不可恢复。', function () {
    S.cases = S.cases.filter(function (x) { return x.id !== id; }); save(); closeModal(); render(); toast('已删除');
  });
}
function addRecord(id, rid) {
  var c = S.cases.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  c.records = c.records || [];
  var r = rid ? c.records.filter(function (x) { return x.id === rid; })[0] : null;
  openModal((r ? '编辑' : '新增') + '辅导记录 · ' + displayName(c), recordForm(r), saveFoot());
  pendingConfirm = function () {
    var d = readRecordForm();
    if (!d.p1 && !d.p2 && !d.p3) { toast('至少填写一段内容', 'warn'); return; }
    if (r) { r.p1 = d.p1; r.p2 = d.p2; r.p3 = d.p3; r.editedAt = Date.now(); }
    else c.records.push({ id: uid(), at: Date.now(), author: S.settings.teacher || '本机', p1: d.p1, p2: d.p2, p3: d.p3 });
    save(); renderCaseModal(c); toast('辅导记录已保存', 'ok');
  };
}
function delRecord(id, rid) {
  var c = S.cases.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  confirmDo('删除记录', '确定删除这次辅导记录吗？', function () {
    c.records = c.records.filter(function (x) { return x.id !== rid; }); save(); renderCaseModal(c); toast('已删除');
  });
}
/* ---------- 危机留痕操作 ---------- */
function addCrisis() {
  openModal('新建危机留痕',
    '<div class="warn-banner">记录先建立，再按三级流程逐步填写。提交后会锁死。</div>' +
    '<div class="field"><label>化名 / 代号</label><input id="fAlias" placeholder="如：小 B"></div>', saveFoot('建立记录'));
  pendingConfirm = function () {
    var alias = $('fAlias').value.trim(); if (!alias) { toast('请填写化名或代号', 'warn'); return; }
    var rec = { id: uid(), alias: alias, createdAt: Date.now(), operator: S.settings.teacher || '本机', locked: false, l1: {}, l2: {}, l3: {} };
    S.crisis.unshift(rec); save(); render(); toast('记录已建立，请填写一级流程', 'ok'); fillCrisis(rec.id);
  };
}
function fillCrisis(id) {
  var c = S.crisis.filter(function (x) { return x.id === id; })[0]; if (!c || c.locked) return;
  var emptyCount = CRISIS_LEVELS.filter(function (l) { return !(c[l.key] && c[l.key].content); }).length;
  var first = CRISIS_LEVELS.filter(function (l) { return !(c[l.key] && c[l.key].content); })[0];
  if (!first) { lockCrisis(id); return; }
  var v = c[first.key] || {};
  var h = '<div class="notice"><span class="ni">✍️</span><div>当前填写：<b>' + first.name + '</b>。还有 ' + emptyCount + ' 级未完成，全部填写后才能提交锁死。</div></div>';
  h += '<div class="field" style="margin-top:14px"><label>' + first.name + ' · 记录内容</label><textarea id="fContent" style="min-height:150px" placeholder="' +
    (first.key === 'l1' ? '发现时间地点、事件经过、初步评估、已采取的措施…' : first.key === 'l2' ? '上报对象与时间、家长/班主任沟通、协同处置方案…' : '后续跟踪安排、结案评估、转介情况…') + '">' + esc(v.content || '') + '</textarea></div>';
  var foot = '<button class="btn" data-act="modal-cancel">稍后再写</button>';
  if (emptyCount === 1) foot += '<button class="primary-btn" data-act="crisis-submit" data-id="' + id + '" data-l="' + first.key + '">提交并锁死</button>';
  else foot += '<button class="primary-btn" data-act="crisis-save-step" data-id="' + id + '" data-l="' + first.key + '">保存，填下一级</button>';
  openModal('填写 · ' + first.name, h, foot);
  if (emptyCount === 1) pendingConfirm = function () { saveCrisisStep(id, first.key); lockCrisis(id); };
  else pendingConfirm = function () { saveCrisisStep(id, first.key); toast('已保存，请继续填写下一级', 'ok'); render(); };
}
function saveCrisisStep(id, level) {
  var c = S.crisis.filter(function (x) { return x.id === id; })[0]; if (!c || c.locked) return;
  var content = ($('fContent') && $('fContent').value.trim()) || '';
  c[level] = { content: content, at: Date.now(), operator: S.settings.teacher || '本机' };
  addLog('crisis', (c.alias || '危机记录') + ' · ' + (CRISIS_LEVELS.filter(function (l) { return l.key === level; })[0] || {}).name + ' 已填写');
  save();
}
function lockCrisis(id) {
  var c = S.crisis.filter(function (x) { return x.id === id; })[0]; if (!c || c.locked) return;
  var incomplete = CRISIS_LEVELS.filter(function (l) { return !(c[l.key] && c[l.key].content); });
  if (incomplete.length) { toast('还有 ' + incomplete.length + ' 级未填写，不能提交', 'warn'); return; }
  c.locked = true; c.lockedAt = Date.now(); c.lockedBy = S.settings.teacher || '本机';
  addLog('crisis', (c.alias || '危机记录') + ' · 三级流程全部完成，记录已提交锁死');
  save(); closeModal(); render(); toast('已提交锁死，记录不可再修改', 'ok');
}
function delCrisis(id) {
  var c = S.crisis.filter(function (x) { return x.id === id; })[0]; if (!c) return;
  if (c.locked) { toast('已锁死的记录不能删除', 'warn'); return; }
  confirmDo('删除危机记录', '确定删除这条未锁定的危机记录吗？', function () {
    S.crisis = S.crisis.filter(function (x) { return x.id !== id; }); save(); render(); toast('已删除');
  });
}

/* ---------- 资料库 / 设置 ---------- */
function addLib() {
  openModal('新增资料', libForm(), saveFoot());
  pendingConfirm = function () {
    var d = readLibForm(); if (!d.title) { toast('请填写标题', 'warn'); return; }
    d.id = uid(); d.createdAt = Date.now(); S.library.unshift(d); save(); render(); toast('已归档', 'ok');
  };
}
function editLib(id) {
  var x = S.library.filter(function (o) { return o.id === id; })[0]; if (!x) return;
  openModal('编辑资料', libForm(x), saveFoot());
  pendingConfirm = function () { var d = readLibForm(); Object.keys(d).forEach(function (k) { x[k] = d[k]; }); save(); render(); toast('已保存', 'ok'); };
}
function delLib(id) {
  confirmDo('删除资料', '确定删除这条资料吗？', function () { S.library = S.library.filter(function (x) { return x.id !== id; }); save(); render(); toast('已删除'); });
}
function addThought() {
  openModal('记一条想法', thoughtForm(), saveFoot('记下来'));
  pendingConfirm = function () {
    var d = readThoughtForm(); if (!d.title && !d.content) { toast('写个标题或内容再保存', 'warn'); return; }
    d.id = uid(); d.createdAt = Date.now(); S.thoughts.unshift(d);
    save(); render(); toast('已记下', 'ok');
  };
}
function editThought(id) {
  var x = S.thoughts.filter(function (o) { return o.id === id; })[0]; if (!x) return;
  openModal('编辑想法', thoughtForm(x), saveFoot());
  pendingConfirm = function () {
    var d = readThoughtForm(); Object.keys(d).forEach(function (k) { x[k] = d[k]; });
    save(); render(); toast('已保存', 'ok');
  };
}
function delThought(id) {
  confirmDo('删除想法', '确定删除这条想法吗？', function () {
    S.thoughts = S.thoughts.filter(function (x) { return x.id !== id; }); save(); render(); toast('已删除');
  });
}
function saveRemind() {
  S.settings.reminderMin = Math.max(0, Math.min(120, +$('remindMin').value || 0));
  S.settings.sound = $('soundChk').checked; S.settings.vibrate = $('vibrateChk').checked;
  save(); toast('提醒设置已保存', 'ok');
}
function saveSettings() {
  var start = $('setTermStart').value; if (!start) { toast('请选择第1周日期', 'warn'); return; }
  var sd = parseDate(start); sd.setDate(sd.getDate() - ((sd.getDay() + 6) % 7)); start = dateStr(sd);
  S.settings.teacher = $('setTeacher').value.trim(); S.settings.termStart = start;
  S.settings.weeks = Math.max(1, Math.min(40, +$('setWeeks').value || 18));
  schedWeek = null;
  save(); render(); toast('设置已保存，课程表已重新生成', 'ok');
}
function exportData() {
  downloadFile('心屿工作台备份_' + todayStr() + '.json', JSON.stringify(S, null, 2), 'application/json');
  toast('备份已导出', 'ok');
}
function importData(e) {
  var f = e.target.files[0]; if (!f) return;
  var r = new FileReader();
  r.onload = function () {
    try {
      var obj = JSON.parse(r.result); if (!obj.settings || !Array.isArray(obj.courses)) throw new Error('格式不正确');
      confirmDo('导入备份', '导入将覆盖当前全部数据，确定继续吗？', function () {
        adoptState(obj); save(); render(); toast('备份已导入', 'ok');
      });
    } catch (err) { toast('导入失败：' + err.message, 'err'); }
    e.target.value = '';
  };
  r.readAsText(f);
}
function clearData() {
  confirmDo('清空全部数据', '将删除本机所有课程、个案、记录、危机留痕、想法与资料，且不可恢复。建议先导出备份。确定继续吗？', function () {
    var code = S.settings.syncCode; S = defaultState(); S.settings.syncCode = code;
    localStorage.removeItem(FIRED_KEY); save(); render(); toast('数据已清空');
  });
}

/* =========================================================
   启动
   ========================================================= */
function init() {
  load(); bindStatic(); go('dashboard');
  if ('Notification' in window && Notification.permission === 'granted') $('bellBtn').classList.add('on');
  setInterval(checkReminders, 15000); setTimeout(checkReminders, 1200);
  if (S.settings.syncCode) {
    doSync('sync', true); setInterval(function () { if (!syncing) doSync('sync', true); }, 60000);
  }
  updateSyncInfo();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  window.addEventListener('online', function () { if (S.settings.syncCode) doSync('sync', true); });

  // 扫码配对：URL 中带 #pair=同步码
  var hash = window.location.hash || '';
  if (hash.indexOf('#pair=') === 0) {
    var code = decodeURIComponent(hash.slice(6));
    if (code && code !== S.settings.syncCode) {
      var inp = $('connectCode'); if (inp) inp.value = code;
      connectCode(true).then(function () {
        go('mobile'); toast('扫码配对成功，数据已同步', 'ok'); askNotify();
        history.replaceState(null, '', location.pathname);
      });
    }
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();

})();
