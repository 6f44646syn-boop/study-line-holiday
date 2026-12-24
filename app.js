// Study Line holiday courses, PC version. Data comes from courses.js (built by tools/build_site.py).
// Marking and unlocking match StudyCore/HolidayCourses.swift.
"use strict";

const COURSES = window.COURSES || [];
const STORE_KEY = "studyline-holiday-v1";
const TERM_ONE = new Date("2027-01-27T00:00:00+09:30");

// ---------------------------------------------------------------- progress (saved in this browser)

// Each browser gets an id so XP earned on the phone and on the PC add up instead of overwriting.
const DEVICE = localStorage.getItem("studyline-device") || Math.random().toString(36).slice(2, 10);
localStorage.setItem("studyline-device", DEVICE);

function shape(saved = {}) {
  const xpBy = saved.xpBy || (saved.xp ? { [DEVICE]: saved.xp } : {});
  return { done: saved.done || {}, attempts: saved.attempts || [], xpBy, known: saved.known || {}, best: saved.best || {}, days: saved.days || {} };
}
function loadProgress() {
  try { return shape(JSON.parse(localStorage.getItem(STORE_KEY)) || {}); } catch { return shape(); }
}
let progress = loadProgress();
const totalXp = () => Object.values(progress.xpBy).reduce((t, n) => t + n, 0);
const addXp = (n) => { progress.xpBy[DEVICE] = (progress.xpBy[DEVICE] || 0) + n; };
function save() {
  progress.days[new Date().toLocaleDateString("en-CA")] = true;
  localStorage.setItem(STORE_KEY, JSON.stringify(progress));
  clearTimeout(save.timer);
  save.timer = setTimeout(sync, 2000);
}
// Another tab saved: take its progress, so this tab's next save doesn't undo it.
window.addEventListener("storage", (event) => { if (event.key === STORE_KEY) progress = loadProgress(); });

// Two devices' progress combined: anything done on either counts.
// shortcut: un-marking a lesson or forgetting a flashcard comes back from the other device; needs deletion records if that matters.
function merge(a, b) {
  const earliest = (x, y) => (!x || (y && y < x) ? y : x);
  const done = { ...a.done };
  for (const [id, date] of Object.entries(b.done)) done[id] = earliest(done[id], date);
  const seen = new Set(a.attempts.map((t) => t.quizID + t.date));
  const attempts = [...a.attempts, ...b.attempts.filter((t) => !seen.has(t.quizID + t.date))].sort((x, y) => (x.date < y.date ? -1 : 1));
  const xpBy = { ...a.xpBy };
  for (const [device, n] of Object.entries(b.xpBy)) xpBy[device] = Math.max(xpBy[device] || 0, n);
  const best = { ...a.best };
  for (const [key, r] of Object.entries(b.best)) best[key] = { score: Math.max(best[key]?.score || 0, r.score), run: Math.max(best[key]?.run || 0, r.run) };
  return { done, attempts, xpBy, known: { ...b.known, ...a.known }, best, days: { ...a.days, ...b.days } };
}

// ---------------------------------------------------------------- sync through a private gist in the student's own GitHub

const SYNC_KEY = "studyline-sync";  // { token, gist }: stays on this device, never synced
const GIST_NAME = "Study Line holiday progress", GIST_FILE = "study-line-progress.json";
let syncStatus = "";
const syncConfig = () => { try { return JSON.parse(localStorage.getItem(SYNC_KEY)); } catch { return null; } };

async function github(path, token, options = {}) {
  const response = await fetch("https://api.github.com" + path, { ...options, cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "Content-Type": "application/json" } });
  if (response.status === 401) throw new Error("GitHub didn't accept the key. It may have expired: make a new one and paste it in again.");
  if (!response.ok) throw Object.assign(new Error(`GitHub answered ${response.status}. Try again later.`), { status: response.status });
  return response.json();
}

async function sync() {
  const config = syncConfig();
  if (!config) return;
  if (sync.busy) { sync.again = true; return; }
  sync.busy = true;
  const current = () => syncConfig()?.token === config.token;  // false once sync is turned off or the key changes
  try {
    if (!config.gist) {
      const mine = await github("/gists?per_page=100", config.token);
      config.gist = mine.find((g) => g.description === GIST_NAME)?.id
        || (await github("/gists", config.token, { method: "POST",
          body: JSON.stringify({ description: GIST_NAME, public: false, files: { [GIST_FILE]: { content: JSON.stringify(progress) } } }) })).id;
      if (!current()) return;
      localStorage.setItem(SYNC_KEY, JSON.stringify(config));
    }
    const gist = await github(`/gists/${config.gist}`, config.token);
    const remote = shape(JSON.parse(gist.files[GIST_FILE]?.content || "{}"));
    const merged = merge(progress, remote);
    if (JSON.stringify(merged) !== JSON.stringify(remote)) {
      await github(`/gists/${config.gist}`, config.token, { method: "PATCH", body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify(merged) } } }) });
    }
    const before = JSON.stringify(progress);
    progress = merge(progress, remote);  // progress may have changed while we waited
    const changed = JSON.stringify(progress) !== before;
    localStorage.setItem(STORE_KEY, JSON.stringify(progress));
    syncStatus = `Synced at ${new Date().toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })}.`;
    // Don't redraw mid-lesson, quiz, flashcards or endless round; the new numbers show on the next page.
    if (changed && !/^#\/([lqef]\/|backup)/.test(location.hash)) render();
    showSync();
  } catch (error) {
    // The gist was deleted: the next sync finds or makes another.
    if (error.status === 404 && config.gist && current()) localStorage.setItem(SYNC_KEY, JSON.stringify({ token: config.token }));
    syncStatus = error.message;
    showSync();
  } finally {
    sync.busy = false;
    if (sync.again) { sync.again = false; sync(); }
  }
}
// Updates the Sync page in place, leaving alone anything typed or pasted into it.
function showSync() {
  const status = document.getElementById("sync-status"), box = document.getElementById("backup");
  if (status) status.textContent = syncStatus;
  if (box && box.value === box.defaultValue) box.value = box.defaultValue = JSON.stringify(progress);
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sync(); });

const isDone = (lesson) => Boolean(progress.done[lesson.id]);
function bestPercent(quiz) {
  const mine = progress.attempts.filter((a) => a.quizID === quiz.id).map((a) => a.percent);
  return mine.length ? Math.max(...mine) : null;
}
const passed = (quiz) => (bestPercent(quiz) ?? -1) >= quiz.passPercent;
// Units already covered at school sit apart under Revision: always open (index -1), not counted in hours or pace.
for (const course of COURSES) {
  course.revision = course.units.filter((u) => u.revision);
  course.units = course.units.filter((u) => !u.revision);
}
const unitName = (index) => index < 0 ? "Revision" : `Unit ${index + 1}`;
const unlocked = (course, index) => index <= 0 || passed(course.units[index - 1].quiz);
const totalMinutes = (course) => course.units.reduce((t, u) => t + u.quiz.minutes + u.lessons.reduce((s, l) => s + l.minutes, 0), 0);
function doneMinutes(course) {
  return course.units.reduce((t, u) =>
    t + u.lessons.filter(isDone).reduce((s, l) => s + l.minutes, 0) + (passed(u.quiz) ? u.quiz.minutes : 0), 0);
}
function nextStep(course) {
  for (const unit of course.units) {
    const lesson = unit.lessons.find((l) => !isDone(l));
    if (lesson) return { href: `#/l/${lesson.id}`, title: lesson.title };
    if (!passed(unit.quiz)) return { href: `#/q/${unit.quiz.id}`, title: `${unit.title}: quiz` };
  }
  return null;
}
function pace(course, short = false) {
  const left = totalMinutes(course) - doneMinutes(course);
  if (left <= 0) return "Finished";
  const days = Math.max(1, Math.ceil((TERM_ONE - Date.now()) / 86400000));
  return `${Math.ceil(left / days)} min a day${short ? "" : " to finish by Term 1"}`;
}

function find(id) {
  for (const course of COURSES) {
    for (const [index, unit] of [...course.units.entries(), ...course.revision.map((u) => [-1, u])]) {
      if (unit.quiz.id === id) return { course, unit, index, quiz: unit.quiz };
      const lesson = unit.lessons.find((l) => l.id === id);
      if (lesson) return { course, unit, index, lesson };
    }
  }
  return null;
}

// ---------------------------------------------------------------- marking

const SUPERSCRIPT = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-" };
function parseNumber(text) {
  let s = [...text].map((c) => SUPERSCRIPT[c] ?? c).join("").replace(/−/g, "-").replace(/,/g, "").trim();
  const power = s.match(/^\s*([-+]?[0-9]*\.?[0-9]+)\s*[x×*]\s*10\s*\^?\s*([-+]?[0-9]+)/);
  if (power) s = `${power[1]}e${power[2]}`;
  const plain = s.match(/^\s*[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?/);
  return plain ? Number(plain[0].trim()) : null;
}
function normalise(text) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^\p{L}\p{N}+\-.=]/gu, "").replace(/^\.+|\.+$/g, "");
}
function isCorrect(q, response) {
  if (response === undefined || response === null || response === "") return false;
  if (q.kind === "choice") return response === q.answer;
  if (q.kind === "number") {
    const n = parseNumber(String(response));
    return n !== null && Math.abs(n - q.value) <= (q.tolerance || 0) + 1e-9 * Math.max(1, Math.abs(q.value));
  }
  const typed = normalise(String(response));
  return typed !== "" && (q.accepted || []).some((a) => normalise(a) === typed);
}

// ---------------------------------------------------------------- Markdown (the subset the courses use)

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function inline(text) {
  const codes = [];
  let s = text.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = esc(s)
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
}
function markdown(md, runnable = false) {
  const lines = md.replace(/\r/g, "").split("\n");
  const out = [];
  let i = 0;
  let answersOpen = false;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith("```")) {
      const python = runnable && line.slice(3).trim() === "python";
      const code = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) code.push(lines[i]);
      i++;
      out.push(`<pre>${python ? `<button class="try" type="button">Try it</button>` : ""}<button class="copy" type="button">Copy</button><code>${esc(code.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = Math.min(4, heading[1].length + 1);
      if (answersOpen) { out.push("</details>"); answersOpen = false; }
      if (/^answers?\b/i.test(heading[2])) {
        out.push(`<details class="answers"><summary>${inline(heading[2])} (open when you've finished)</summary>`);
        answersOpen = true;
      } else {
        out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      }
      i++;
      continue;
    }
    if (line.startsWith("|")) {
      const rows = [];
      for (; i < lines.length && lines[i].startsWith("|"); i++) rows.push(lines[i]);
      const cells = (r) => r.replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => inline(c.trim().replace(/\\\|/g, "|")));
      const body = rows.filter((r) => !/^\|[\s:|-]+\|$/.test(r));
      out.push("<table><thead><tr>" + cells(body[0]).map((c) => `<th>${c}</th>`).join("") + "</tr></thead><tbody>" +
        body.slice(1).map((r) => "<tr>" + cells(r).map((c) => `<td>${c}</td>`).join("") + "</tr>").join("") + "</tbody></table>");
      continue;
    }
    const item = line.match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
    if (item) {
      const ordered = /\d/.test(item[2]);
      const items = [];
      for (; i < lines.length; i++) {
        const m = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
        if (m && (/\d/.test(m[2]) === ordered || m[1].length > 0)) {
          if (m[1].length > 0 && items.length) items[items.length - 1] += `<br>${m[1].length >= 2 ? "– " : ""}${inline(m[3])}`;
          else items.push(inline(m[3]));
        } else if (lines[i].startsWith("   ") && items.length && lines[i].trim()) {
          items[items.length - 1] += " " + inline(lines[i].trim());
        } else break;
      }
      const tag = ordered ? "ol" : "ul";
      const start = ordered ? ` start="${parseInt(item[2], 10)}"` : "";
      out.push(`<${tag}${start}>` + items.map((x) => `<li>${x}</li>`).join("") + `</${tag}>`);
      continue;
    }
    if (line.startsWith(">")) {
      const quote = [];
      for (; i < lines.length && lines[i].startsWith(">"); i++) quote.push(lines[i].replace(/^>\s?/, ""));
      out.push(`<blockquote>${markdown(quote.join("\n"))}</blockquote>`);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const para = [];
    for (; i < lines.length && lines[i].trim() && !/^(```|#{1,4}\s|\||>|\s*([-*]|\d+\.)\s)/.test(lines[i]); i++) para.push(lines[i]);
    out.push(`<p>${para.map(inline).join("<br>")}</p>`);
  }
  if (answersOpen) out.push("</details>");
  return out.join("\n");
}

// ---------------------------------------------------------------- pages

const app = document.getElementById("app");
const crumbs = document.getElementById("crumbs");
const hours = (m) => String(Number((m / 60).toFixed(1)));
const style = (course) => `style="--subject:${course.colour}"`;

// One small stroked icon set, so states never rely on emoji or text glyphs.
const ICONS = {
  done: '<circle cx="12" cy="12" r="9"/><path d="m8.2 12.4 2.6 2.6 5-5.4"/>',
  todo: '<circle cx="12" cy="12" r="9"/>',
  quiz: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.4v.5"/><path d="M12 16.9h.01"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  arrow: '<path d="M5 12h13M13 7l5 5-5 5"/>',
  back: '<path d="M19 12H6M11 7l-5 5 5 5"/>',
  list: '<path d="M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01"/>',
};
const icon = (name, label) => `<svg class="icon" viewBox="0 0 24 24" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>${ICONS[name]}</svg>`;
const tick = (name) => `<span class="tick ${name === "done" ? "done" : ""}">${icon(name, { done: "Done", lock: "Locked" }[name])}</span>`;
const KIND_LABELS = { learn: "Learn", practice: "Practice", project: "Project", review: "Review", lab: "Hands-on" };
const kindLabel = (kind) => KIND_LABELS[kind] || kind;
const kindTag = (kind) => kind === "lab" ? `<span class="tag">Hands-on</span>` : `<span>${kindLabel(kind)}</span>`;
const percentDone = (course) => Math.round((doneMinutes(course) / Math.max(1, totalMinutes(course))) * 100);
const daysToTerm = () => Math.max(0, Math.ceil((TERM_ONE - Date.now()) / 86400000));
const bar = (course) => `<div class="bar" role="progressbar" aria-label="${esc(course.subjectName)} progress"
  aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percentDone(course)}"><span style="width:${percentDone(course)}%"></span></div>`;

function home() {
  crumbs.innerHTML = "";
  const totalDone = COURSES.reduce((t, c) => t + doneMinutes(c), 0);
  const total = COURSES.reduce((t, c) => t + totalMinutes(c), 0);
  return `
    <header class="page-head">
      <h1>Summer holiday courses</h1>
      <p class="lead">Get ahead before Year 11. Pass each unit's quiz (80%) to open the next one. Lessons are bite-size, tap-only cards on your phone and in full on the PC.</p>
      <p class="overall"><strong>${hours(totalDone)} of ${hours(total)} hours done</strong> · ${daysToTerm()} days until Term 1 · <a href="#/overview">Subject overview</a></p>
      <p class="streak"><span class="num">${streak()}</span>-day streak · <span class="num">${totalXp()}</span> XP</p>
      <p><a class="button primary" href="#/e/all">Endless mode: all subjects</a></p>
    </header>
    <ol class="courses">${COURSES.map((c) => {
      const next = nextStep(c);
      return `<li class="course-row" ${style(c)}>
        <div class="course-name">
          <h2><a href="#/c/${c.id}"><span class="dot" aria-hidden="true"></span>${esc(c.subjectName)}</a></h2>
          <p>${next ? `Next: ${esc(next.title)}` : "Course finished"} · <a href="#/f/${c.id}">Flashcards</a> · <a href="#/e/${c.id}">Endless</a></p>
        </div>
        <div class="course-progress">
          ${bar(c)}
          <p><span class="num">${hours(doneMinutes(c))} of ${hours(totalMinutes(c))} h</span> · ${pace(c, true)}</p>
        </div>
        ${next ? `<a class="button primary" href="${next.href}">Continue ${icon("arrow")}</a>`
          : `<a class="button" href="#/c/${c.id}">Review</a>`}
      </li>`;
    }).join("")}</ol>
    <p class="note">${syncConfig() ? "Progress syncs between your devices." : "Progress is saved in this browser only."} <a href="#/backup">Sync with your phone or PC</a>.</p>`;
}

// Every subject's units on one page; each unit opens its first lesson (or the course page while it's locked).
function overviewPage() {
  crumbs.innerHTML = `<a href="#/">Courses</a> / Overview`;
  const link = (course, unit, index) => {
    const open = unlocked(course, index);
    const mark = !open ? "lock" : passed(unit.quiz) ? "done" : "todo";
    const minutes = unit.quiz.minutes + unit.lessons.reduce((t, l) => t + l.minutes, 0);
    return `<li><a href="${open ? `#/l/${unit.lessons[0].id}` : `#/c/${course.id}`}">
      ${tick(mark)}
      <span class="title">${index < 0 ? "" : `${index + 1}. `}${esc(unit.title)}</span>
      <span class="num">${hours(minutes)} h</span></a></li>`;
  };
  return `<header class="page-head"><h1>Subject overview</h1>
      <p class="lead">Every unit in every course. Click a unit to open it; locked units open once you pass the quiz before them.</p></header>
    <div class="overview">${COURSES.map((c) => `<section class="overview-subject" ${style(c)}>
      <h2><a href="#/c/${c.id}"><span class="dot" aria-hidden="true"></span>${esc(c.subjectName)}</a></h2>
      <p class="note"><span class="num">${hours(totalMinutes(c))} h</span> · ${c.units.length} units${c.revision.length ? ` · ${c.revision.length} revision` : ""} · ${percentDone(c)}% done</p>
      <ol class="rows">${c.units.map((u, i) => link(c, u, i)).join("")}</ol>
      ${c.revision.length ? `<h3>Revision</h3><ol class="rows">${c.revision.map((u) => link(c, u, -1)).join("")}</ol>` : ""}
    </section>`).join("")}</div>`;
}

function coursePage(course) {
  crumbs.innerHTML = `<a href="#/">Courses</a> / ${esc(course.subjectName)}`;
  const next = nextStep(course);
  return `<div ${style(course)}>
    <header class="page-head">
      <h1>${esc(course.title)}</h1>
      <p class="lead">${esc(course.summary)}</p>
      <div class="course-status">
        <div class="course-progress">
          ${bar(course)}
          <p><strong class="num">${hours(doneMinutes(course))} of ${hours(totalMinutes(course))} hours done</strong> · ${pace(course)}</p>
        </div>
        <a class="button" href="#/f/${course.id}">Flashcards</a>
        <a class="button" href="#/e/${course.id}">Endless</a>
        ${next ? `<a class="button primary" href="${next.href}">Continue: ${esc(next.title)} ${icon("arrow")}</a>` : ""}
      </div>
    </header>
    ${course.units.map((unit, index) => unitSection(course, unit, index)).join("")}
    ${course.revision.length ? `<h2 class="section-title">Revision</h2>
      <p class="note">Covered in Year 10. Open any time to refresh; these don't count towards your hours.</p>
      ${course.revision.map((unit) => unitSection(course, unit, -1)).join("")}` : ""}</div>`;
}

function unitStatus(course, unit, index) {
  if (!unlocked(course, index)) return `${icon("lock")} Locked`;
  const best = bestPercent(unit.quiz);
  if (passed(unit.quiz)) return `${icon("done")} Passed · ${best}%`;
  const done = unit.lessons.filter(isDone).length;
  return `${done} of ${unit.lessons.length} lessons`;
}

function unitSection(course, unit, index) {
  const open = unlocked(course, index);
  const best = bestPercent(unit.quiz);
  const row = (href, content) => `<li>${open ? `<a href="${href}">${content}</a>` : `<div class="row">${content}</div>`}</li>`;
  return `<section class="unit ${open ? "" : "locked"} ${passed(unit.quiz) ? "passed" : ""}">
    <header>
      <div><h2>${unitName(index)}: ${esc(unit.title)}</h2>
        <p>${open ? esc(unit.goal) : "Pass the previous unit's quiz to unlock this unit."}</p></div>
      <span class="status">${unitStatus(course, unit, index)}</span>
    </header>
    <ul class="rows">
      ${unit.lessons.map((l) => row(`#/l/${l.id}`, `
        ${tick(isDone(l) ? "done" : "todo")}
        <span class="title">${esc(l.title)}</span>
        <span class="kind">${kindTag(l.kind)}<span class="num">${l.minutes} min</span></span>`)).join("")}
      ${row(`#/q/${unit.quiz.id}`, `
        ${tick(passed(unit.quiz) ? "done" : "quiz")}
        <span class="title">Unit quiz</span>
        <span class="kind"><span class="num">${best === null ? `${unit.quiz.questions.length} questions` : `Best ${best}%`}</span></span>`)}
    </ul></section>`;
}

// Course contents beside a lesson: the current unit opens out, the rest stay one line each.
function sidebar(course, hereID) {
  const units = [...course.units.entries(), ...course.revision.map((u) => [-1, u])];
  const current = units.find(([, u]) => u.quiz.id === hereID || u.lessons.some((l) => l.id === hereID));
  const item = ([index, unit]) => {
    const label = index < 0 ? `Revision: ${esc(unit.title)}` : `${unitName(index)}: ${esc(unit.title)}`;
    if (unit !== current[1]) {
      return unlocked(course, index)
        ? `<li class="unit-link"><a href="#/l/${unit.lessons[0].id}">${tick(passed(unit.quiz) ? "done" : "todo")}${label}</a></li>`
        : `<li class="unit-link locked"><span>${tick("lock")}${label}</span></li>`;
    }
    return `<li class="unit-current"><p>${label}</p><ol>
      ${unit.lessons.map((l) => `<li><a href="#/l/${l.id}" ${l.id === hereID ? 'aria-current="page"' : ""}>
        ${tick(isDone(l) ? "done" : "todo")}${esc(l.title)}</a></li>`).join("")}
      <li><a href="#/q/${unit.quiz.id}" ${unit.quiz.id === hereID ? 'aria-current="page"' : ""}>
        ${tick(passed(unit.quiz) ? "done" : "quiz")}Unit quiz</a></li>
    </ol></li>`;
  };
  const main = units.filter(([index]) => index >= 0), revision = units.filter(([index]) => index < 0);
  return `<details class="side" data-side>
    <summary>${icon("list")} Course contents</summary>
    <nav aria-label="Course contents"><ol>${main.map(item).join("")}</ol>
      ${revision.length ? `<h2>Revision</h2><ol>${revision.map(item).join("")}</ol>` : ""}</nav>
  </details>`;
}

function lessonPage({ course, unit, index, lesson }) {
  crumbs.innerHTML = `<a href="#/">Courses</a> / <a href="#/c/${course.id}">${esc(course.subjectName)}</a> / ${unitName(index)}`;
  if (!unlocked(course, index)) return lockedPage(course);
  const steps = [...course.units, ...course.revision].flatMap((u) => [...u.lessons.map((l) => `#/l/${l.id}`), `#/q/${u.quiz.id}`]);
  const here = steps.indexOf(`#/l/${lesson.id}`);
  const runnable = course.subjectID === "digitech";
  return `${runnable ? dock(lesson) : ""}<div class="lesson" ${style(course)}>
    ${sidebar(course, lesson.id)}
    <article class="prose">
      <p class="note">${esc(unit.title)} · ${kindLabel(lesson.kind)} · <span class="num">${lesson.minutes} min</span></p>
      <h1>${esc(lesson.title)}</h1>
      ${lesson.quick ? `<div class="modes" role="group" aria-label="Lesson version">
        <button type="button" data-mode="quick" aria-pressed="${quickMode()}">Bite-size · 10 min</button>
        <button type="button" data-mode="full" aria-pressed="${!quickMode()}">Full · ${lesson.minutes} min</button></div>` : ""}
      ${markdown(lesson.body, runnable)}
      ${lesson.links && lesson.links.length ? `<div class="links"><h3>Links</h3><ul>${lesson.links.map((l) =>
        `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a></li>`).join("")}</ul></div>` : ""}
      <div class="actions">
        ${here > 0 ? `<a class="button" href="${steps[here - 1]}">${icon("back")} Previous</a>` : ""}
        <span class="spacer"></span>
        <button type="button" data-toggle="${lesson.id}" class="${isDone(lesson) ? "" : "primary"}">${isDone(lesson) ? "Mark not done" : "Mark done"}</button>
        ${here < steps.length - 1 ? `<a class="button" href="${steps[here + 1]}">Next ${icon("arrow")}</a>` : ""}
      </div>
    </article></div>`;
}

// ---------------------------------------------------------------- Python terminal (Python course only)

// Python runs in the browser with Pyodide, downloaded on the first Run.
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.28.0/full/";
let python = null;
const scratchCode = new Map();
function dockOpen() {
  const saved = localStorage.getItem("studyline-dock");
  return saved ? saved === "open" : window.matchMedia("(min-width: 861px)").matches;
}
function dock(lesson) {
  const open = dockOpen();
  const scratch = scratchCode.get(lesson.id);
  return `<section class="dock" data-open="${open}" aria-label="Python terminal">
    <div class="dock-bar">
      <button type="button" id="dock-toggle" aria-expanded="${open}" aria-controls="dock-body">Python terminal</button>
      <span id="run-status" class="note" role="status"></span>
      <span class="spacer"></span>
      <button type="button" id="return-draft" ${scratch === undefined ? "hidden" : ""}>Return to draft</button>
      <button type="button" id="clear-output">Clear</button>
      <button type="button" id="run" class="primary" title="Ctrl+Enter">Run</button>
    </div>
    <div class="dock-body" id="dock-body">
      <textarea id="code" data-lesson="${lesson.id}" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Python code"
        placeholder="# Write Python here, or press Try it on any code in the lesson.&#10;# Ctrl+Enter runs it. Tab indents; press Esc first to Tab out.">${esc(scratch ?? localStorage.getItem("studyline-code:" + lesson.id) ?? "")}</textarea>
      <pre id="output" role="log" aria-label="Output" tabindex="0"></pre>
    </div>
  </section>`;
}
function loadPython(out) {
  python ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = PYODIDE + "pyodide.js";
    script.onload = () => loadPyodide({ indexURL: PYODIDE }).then(resolve, reject);
    script.onerror = () => reject(new Error("Couldn't download Python. Check the internet connection and try again."));
    document.head.append(script);
  }).then((py) => {
    const decoder = new TextDecoder();
    const print = (buf, cls) => { write(document.getElementById("output"), decoder.decode(buf, { stream: true }), cls); return buf.length; };
    py.setStdout({ write: (buf) => print(buf) });
    py.setStderr({ write: (buf) => print(buf, "err") });
    py.setStdin({ stdin: () => {
      const output = document.getElementById("output");
      const asked = output.textContent.split("\n").pop();
      let typed;
      try { typed = prompt(asked || "Python is waiting for input:"); } catch {
        write(output, "\n[input() needs a pop-up box and this browser blocks them. Open the site in Chrome, Edge or Safari, or swap input() for a fixed value while you test.]\n", "err");
        return null;
      }
      if (typed === null) return null;
      write(output, typed + "\n", "in");
      return typed + "\n";
    } });
    return py;
  }).catch((error) => { python = null; throw error; });
  return python;
}
function write(output, text, cls) {
  const span = document.createElement("span");
  if (cls) span.className = cls;
  span.textContent = text;
  output.append(span);
  output.scrollTop = output.scrollHeight;
}
// shortcut: runs on the page's own thread, so an endless loop freezes the tab until it's reloaded; move to a worker if that bites.
async function runCode() {
  const code = document.getElementById("code").value;
  const output = document.getElementById("output");
  const status = document.getElementById("run-status");
  const button = document.getElementById("run");
  if (button.disabled) return;
  button.disabled = true;
  status.textContent = python ? "Running…" : "Loading Python (first run only)…";
  let namespace;
  try {
    const py = await loadPython();
    await py.loadPackagesFromImports(code, { messageCallback: () => {} });
    status.textContent = "Running…";
    await new Promise((resolve) => setTimeout(resolve, 20));
    document.pyodideMplTarget = output;
    namespace = py.globals.get("dict")();
    namespace.set("__name__", "__main__");
    await py.runPythonAsync(code, { globals: namespace, filename: "lab.py" });
    status.textContent = "Finished";
  } catch (error) {
    // Hide Pyodide's own frames so the traceback starts at the student's code.
    write(output, String(error.message || error).replace(/^Traceback[\s\S]*?(?=  File "lab\.py")/, "Traceback (most recent call last):\n") + "\n", "err");
    status.textContent = "Stopped with an error";
  } finally {
    namespace?.destroy();
    button.disabled = false;
  }
}

// ---------------------------------------------------------------- bite-size lessons: one card at a time

const answerOf = (q) => q.kind === "choice" ? q.choices[q.answer] : q.kind === "number" ? `${q.value}${q.unit ? " " + q.unit : ""}` : q.accepted[0];

// A lesson's quick version is "### Heading" sections of bullet points; questions carry "Answer: ...".
function quickSections(md) {
  const sections = [];
  for (const line of md.replace(/\r/g, "").split("\n")) {
    const heading = line.match(/^###\s+(.*)$/);
    if (heading) sections.push({ title: heading[1].trim(), parts: [] });
    else if (sections.length && line.trim()) {
      const parts = sections[sections.length - 1].parts;
      const item = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);
      if (item || !parts.length || /^(Answer|Watch out):/.test(line.trim())) parts.push(item ? item[1] : line.trim());
      else parts[parts.length - 1] += " " + line.trim();
    }
  }
  // An "Answer:" on its own line belongs to the question before it.
  for (const s of sections) {
    s.parts = s.parts.reduce((out, p) => (/^Answer:/.test(p) && out.length ? out[out.length - 1] += " " + p : out.push(p), out), []);
  }
  return sections;
}
function quickChecks(lesson) {
  const pairs = [];
  for (const part of quickSections(lesson.quick || "").flatMap((s) => s.parts).filter((p) => p.includes("Answer:"))) {
    // Some bullets hold several "question? Answer: ..." pairs in a row: the next question is the last sentence ending in "?".
    const pieces = part.split("Answer:");
    let q = pieces[0];
    for (const piece of pieces.slice(1, -1)) {
      const ask = piece.lastIndexOf("?");
      const cut = ask < 0 ? -1 : Math.max(...[". ", "! ", "? "].map((end) => piece.lastIndexOf(end, ask - 1)));
      if (cut < 0) { q += "Answer:" + piece; continue; }
      pairs.push([q, piece.slice(0, cut + 1)]);
      q = piece.slice(cut + 2);
    }
    pairs.push([q, pieces[pieces.length - 1]]);
  }
  return pairs.map(([q, a], n) => ({ id: `${lesson.id}~${n}`, q: q.trim(), a: a.trim() }));
}

// Every phone question is multiple choice. A typed-answer question gets wrong options from near-miss
// numbers, or from other answers in the same unit (then the course).
const NUMERIC = /^([-−+]?\d[\d,]*(?:\.\d+)?)(\s*[a-zA-Zµ°%²³/]*(?:\s[a-zA-Z²³/]+)?)$/;

// Seeded random, so a question's options keep their order while it's on screen.
function seeded(text) {
  let h = 1779033703;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 3432918353), h = (h << 13) | (h >>> 19);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffle = (list, rand = Math.random) => list.map((x) => [rand(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

function multipleChoice(id, right, own, all) {
  const rand = seeded(id);
  let answer = right.trim().replace(/\.$/, ""), wrong;
  const number = answer.match(NUMERIC);
  if (/^(yes|no)$/i.test(answer)) wrong = [/^yes$/i.test(answer) ? "No" : "Yes"];
  else if (number) {
    const value = parseNumber(number[1]), places = (number[1].split(".")[1] || "").length;
    const show = (x) => (x < 0 ? "−" : "") + Math.abs(x).toFixed(places) + number[2];
    answer = show(value);
    wrong = shuffle([...new Set([value * 2, value / 2, -value, value + 1, value - 1, value * 10, value / 10, value + 2, value * 1.5].map(show))]
      .filter((s) => s !== answer), rand).slice(0, 3);
  } else {
    const seen = new Set([answer.toLowerCase()]);
    const pick = (pool) => pool.map((a) => a.trim().replace(/\.$/, ""))
      .filter((a) => !NUMERIC.test(a) && !/^(yes|no)$/i.test(a) && !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase()))
      .sort((a, b) => Math.abs(a.length - answer.length) - Math.abs(b.length - answer.length));
    const near = pick(own);
    wrong = shuffle((near.length >= 3 ? near : [...near, ...pick(all)]).slice(0, 6), rand).slice(0, 3);
  }
  const choices = shuffle([answer, ...wrong], rand);
  return { choices, answer: choices.indexOf(answer) };
}

// "−2, since 4⁻² = 1/16." → "−2": the option stays short and the reason shows after answering.
const shortAnswer = (a) => (a.match(/^(.+?)(?:[,;]\s+(?:since|because|as|so)\b|\.\s)/) || [, a])[1];

function answerPool(course, unit) {
  course.answerPool ??= new Map([...course.units, ...course.revision].map((u) => [u,
    [...u.lessons.flatMap(quickChecks).map((c) => shortAnswer(c.a)), ...u.quiz.questions.filter((q) => q.kind !== "choice").map(answerOf)]]));
  return [course.answerPool.get(unit), [...course.answerPool.values()].flat()];
}

// A quick check ({ id, q, a }) or a quiz question, as { id, prompt, choices, answer, why }.
function asChoice(course, unit, source) {
  if (source.kind === "choice") return { id: source.id, prompt: source.prompt, choices: source.choices, answer: source.answer, why: source.explanation };
  const quiz = Boolean(source.kind);
  const right = quiz ? answerOf(source) : shortAnswer(source.a);
  const why = quiz ? source.explanation : right !== source.a ? source.a : "";
  return { id: source.id, prompt: quiz ? source.prompt : source.q, why, ...multipleChoice(source.id, right, ...answerPool(course, unit).map((pool) => pool.filter((a) => !isCorrect(source, a)))) };
}

const tiles = (card, choice, asking, attr) => `<div class="tiles">${card.choices.map((c, i) => `<button type="button"
  class="tile ${!asking && i === card.answer ? "is-answer" : ""} ${!asking && i === choice && i !== card.answer ? "is-wrong" : ""}"
  data-${attr}="choose" data-value="${i}" aria-pressed="${choice === i}" ${asking ? "" : "disabled"}>${c.includes("\n") ? `<pre><code>${esc(c)}</code></pre>` : inline(c)}</button>`).join("")}</div>`;

function answerBar(card, choice, correct, attr) {
  if (correct === undefined) return `<div class="play-bar"><button type="button" class="primary" data-${attr}="check" ${choice === undefined ? "disabled" : ""}>Check</button></div>`;
  const answer = card.choices[card.answer];
  return `<div class="play-bar ${correct ? "right" : "wrong"}" role="status">
    <p class="verdict" id="verdict">${correct ? "Nice one" : "Not quite"}</p>
    ${correct ? "" : `<div id="right-answer">Answer: ${answer.includes("\n") ? `<pre><code>${esc(answer)}</code></pre>` : inline(answer)}</div>`}
    ${card.why ? `<div class="why">${markdown(card.why)}</div>` : ""}
    <button type="button" class="primary" data-${attr}="continue" aria-describedby="verdict right-answer">Continue</button></div>`;
}

// Teaching cards from the full lesson: each explanation paragraph is a card, each worked example is shown a step at a time.
// Practice, answers and lab-sheet sections are left for the full lesson.
const NOT_TEACHING = /^(paper practice|practice.*|notebook practice|answers|try it)$/i;
function teachCards(body = "") {
  const cards = [];
  for (const section of ("### \n" + body).split(/^###[ \t]*/m).slice(1)) {
    const [head, ...rest] = section.split("\n");
    const paras = rest.join("\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    let title = head.trim();
    if (!title && /^\*\*[^*]+\*\*$/.test(paras[0] || "")) title = paras.shift().slice(2, -2);
    if (!paras.length || NOT_TEACHING.test(title)) continue;
    if (/^worked example/i.test(title)) {
      const parts = paras.flatMap((p) => p.split("\n")).map((l) => l.replace(/^\s*(?:\d+\.|[-*])\s+/, "").trim()).filter(Boolean);
      cards.push({ type: "steps", title, parts, shown: 1 });
    } else paras.forEach((p, n) => cards.push({ type: "idea", title: (title || "Learn") + (paras.length > 1 ? ` (${n + 1}/${paras.length})` : ""), md: p }));
  }
  return cards;
}

// Each quiz question belongs to the lesson it shares the most distinctive words with (words every lesson uses don't count).
const STOP = new Set("about after also and are because been before being between both but can could does each from have into its more most must only other over same should since some such than that the their them then there these they this those through under using very what when where which while will with would your answer".split(" "));
const words = (t) => new Set((String(t).toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(?:es|s)$/, "")));
function relatedQuestions(unit, lesson) {
  unit.questionHome ??= (() => {
    const bags = unit.lessons.map((l) => words(`${l.title} ${l.title} ${l.quick || ""} ${l.body || ""}`));
    const weight = (w) => Math.log((bags.length + 1) / (bags.filter((b) => b.has(w)).length + 0.5));
    return unit.quiz.questions.map((q) => {
      const ws = [...words(`${q.prompt} ${q.explanation || ""} ${(q.choices || []).join(" ")}`)];
      const scores = bags.map((b) => ws.filter((w) => b.has(w)).reduce((t, w) => t + weight(w), 0));
      return { q, scores, home: scores.indexOf(Math.max(...scores)) };
    });
  })();
  const k = unit.lessons.indexOf(lesson);
  const own = unit.questionHome.filter((x) => x.home === k).sort((a, b) => b.scores[k] - a.scores[k]);
  const best = own.length ? own : [...unit.questionHome].sort((a, b) => b.scores[k] - a.scores[k]).slice(0, 1);
  return best.slice(0, 2).map((x) => x.q);
}

function buildCards({ course, unit, lesson }) {
  const cards = [], quick = quickSections(lesson.quick);
  const teach = lesson.kind === "learn" ? teachCards(lesson.body) : [];
  if (teach.length) {
    cards.push(...teach);
    const recap = quick.filter((s) => /^key (ideas|steps)$/i.test(s.title)).flatMap((s) => s.parts);
    if (recap.length) cards.push({ type: "idea", title: "Recap", md: recap.map((p) => `- ${p}`).join("\n") });
  } else for (const s of quick) {
    const notes = s.parts.filter((p) => !p.includes("Answer:"));
    if (/^(example|key steps)$/i.test(s.title) && notes.length) cards.push({ type: "steps", title: s.title, parts: notes, shown: 1 });
    else if (/^key ideas$/i.test(s.title)) notes.forEach((p, n) => cards.push({ type: "idea", title: `Key idea ${n + 1} of ${notes.length}`, md: p }));
    else if (notes.length) cards.push({ type: "idea", title: /^quick check$/i.test(s.title) ? "Remember" : s.title, md: notes.join("\n\n") });
  }
  for (const check of quickChecks(lesson)) cards.push({ type: "mc", eyebrow: "Quick check", ...asChoice(course, unit, check) });
  for (const q of relatedQuestions(unit, lesson)) cards.push({ type: "mc", eyebrow: "Practice question", ...asChoice(course, unit, q) });
  return cards;
}

let player = null;
const meter = (percent, label) => `<div class="bar" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>`;

function playerPage(found) {
  const { course, index, lesson } = found;
  crumbs.innerHTML = `<a href="#/">Courses</a> / <a href="#/c/${course.id}">${esc(course.subjectName)}</a> / ${unitName(index)}`;
  if (!unlocked(course, index)) return lockedPage(course);
  if (!player || player.id !== lesson.id) player = { id: lesson.id, cards: buildCards(found), i: 0, xp: 0 };
  const top = `<div class="player-top">
      <a class="close" href="#/c/${course.id}" aria-label="Close lesson">${icon("back")}</a>
      ${meter(Math.round((player.i / player.cards.length) * 100), "Lesson progress")}
      <button type="button" class="link" data-mode="full">Full lesson</button></div>`;
  const card = player.cards[player.i];
  if (!card) return `<div class="player" ${style(course)}>${top}${finishCard(found)}</div>`;
  if (card.type === "mc") return `<div class="player" ${style(course)}>${top}<div class="play-card"><p class="eyebrow">${card.eyebrow}</p>
    <div class="big">${markdown(card.prompt)}</div>${tiles(card, player.choice, player.correct === undefined, "play")}</div>
    ${answerBar(card, player.choice, player.correct, "play")}</div>`;
  const more = card.type === "steps" && card.shown < card.parts.length;
  const body = card.type === "idea" ? `<div class="big">${markdown(card.md)}</div>`
    : `<ol class="steps big">${card.parts.slice(0, card.shown).map((p) => `<li>${inline(p)}</li>`).join("")}</ol>`;
  return `<div class="player" ${style(course)}>${top}<div class="play-card"><p class="eyebrow">${esc(card.title)}</p>${body}</div>
    <div class="play-bar"><button type="button" class="primary" data-play="${more ? "step" : "continue"}">${more ? "Next step" : "Continue"}</button></div></div>`;
}

function finishCard({ course, lesson }) {
  const next = nextStep(course);
  return `<div class="finish" role="status"><p class="eyebrow">Lesson complete</p><h1>${esc(lesson.title)}</h1>
    <p class="xp">+${player.xp + 10} XP</p><p class="note"><span class="num">${streak()}</span>-day streak</p>
    <div class="play-bar">${next ? `<a class="button primary" href="${next.href}">Next: ${esc(next.title)}</a>` : ""}
      <a class="button" href="#/f/${course.id}">Flashcards</a></div></div>`;
}

function playAction(action, value) {
  const card = player.cards[player.i];
  if (action === "step") card.shown++;
  else if (action === "choose") player.choice = Number(value);
  else if (action === "check") player.correct = player.choice === card.answer;
  else if (action === "continue") {
    if (player.correct) player.xp += 10;
    else if (player.correct === false && !card.retry) player.cards.push({ ...card, retry: true });  // a miss comes back once at the end
    Object.assign(player, { i: player.i + 1, choice: undefined, correct: undefined });
    if (player.i === player.cards.length) {
      const lesson = find(player.id).lesson;
      if (!isDone(lesson)) progress.done[lesson.id] = new Date().toISOString();
      addXp(player.xp + 10);
      save();
    }
  }
  render();
  document.querySelector(".play-bar .primary:not(:disabled)")?.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- endless mode

let endless = null;
function endlessPage(key) {
  const courses = key === "all" ? COURSES : COURSES.filter((c) => c.id === key);
  if (!courses.length) return home();
  crumbs.innerHTML = `<a href="#/">Courses</a> / Endless · ${key === "all" ? "All subjects" : esc(courses[0].subjectName)}`;
  if (!endless || endless.key !== key) {
    // Questions from every unit you've opened (and Revision), in a shuffled bag that refills when empty.
    const pool = courses.flatMap((course) => [...course.units.entries(), ...course.revision.map((u) => [-1, u])]
      .filter(([index]) => unlocked(course, index))
      .flatMap(([, unit]) => [...unit.lessons.flatMap(quickChecks), ...unit.quiz.questions].map((source) => ({ course, unit, source }))));
    endless = { key, pool, bag: [], score: 0, run: 0 };
  }
  if (!endless.card) {
    if (!endless.bag.length) endless.bag = shuffle(endless.pool);
    const { course, unit, source } = endless.bag.pop();
    Object.assign(endless, { course, unit, card: asChoice(course, unit, source), choice: undefined, correct: undefined });
  }
  const { card, course, unit } = endless;
  const best = progress.best[key] || { score: 0, run: 0 };
  return `<div class="player" ${style(course)}>
    <div class="player-top endless-top">
      <a class="close" href="#/" aria-label="Stop endless mode">${icon("back")}</a>
      <span class="stat"><strong class="num">${endless.score}</strong> score</span>
      <span class="stat"><strong class="num">${endless.run}</strong> in a row</span></div>
    <p class="note endless-best">Best score <span class="num">${best.score}</span> · Longest run <span class="num">${best.run}</span> · <span class="num">${streak()}</span>-day streak</p>
    <div class="play-card"><p class="eyebrow">${esc(key === "all" ? course.subjectName : unit.title)}</p>
      <div class="big">${markdown(card.prompt)}</div>${tiles(card, endless.choice, endless.correct === undefined, "endless")}</div>
    ${answerBar(card, endless.choice, endless.correct, "endless")}</div>`;
}
function endlessAction(action, value) {
  if (action === "choose") endless.choice = Number(value);
  else if (action === "check") {
    endless.correct = endless.choice === endless.card.answer;
    endless.score += endless.correct ? 1 : 0;
    endless.run = endless.correct ? endless.run + 1 : 0;
    const best = progress.best[endless.key] || { score: 0, run: 0 };
    progress.best[endless.key] = { score: Math.max(best.score, endless.score), run: Math.max(best.run, endless.run) };
    if (endless.correct) addXp(5);
    save();
  } else if (action === "continue") endless.card = null;
  render();
  document.querySelector(".play-bar .primary:not(:disabled)")?.focus({ preventScroll: true });
  if (action === "continue") window.scrollTo(0, 0);
}

// Days in a row (ending today or yesterday) with any studying: lessons, quizzes, flashcards or endless.
function streak() {
  const day = (iso) => new Date(iso).toLocaleDateString("en-CA");
  const days = new Set([...Object.keys(progress.days), ...[...Object.values(progress.done), ...progress.attempts.map((a) => a.date)].map(day)]);
  const d = new Date();
  if (!days.has(day(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  for (; days.has(day(d)); n++) d.setDate(d.getDate() - 1);
  return n;
}

// ---------------------------------------------------------------- flashcards

let deck = null;
function flashcards(course) {
  const units = [...course.units.entries(), ...course.revision.map((u) => [-1, u])].filter(([index]) => unlocked(course, index));
  return units.flatMap(([, unit]) => [
    ...unit.lessons.flatMap(quickChecks).map((c) => ({ id: c.id, front: c.q, back: c.a, unit: unit.title })),
    ...unit.quiz.questions.filter((q) => q.kind !== "choice").map((q) => ({ id: q.id, front: q.prompt, back: answerOf(q), more: q.explanation, unit: unit.title })),
  ]);
}
function deckPage(course) {
  crumbs.innerHTML = `<a href="#/">Courses</a> / <a href="#/c/${course.id}">${esc(course.subjectName)}</a> / Flashcards`;
  const all = flashcards(course);
  const knownCount = all.filter((c) => progress.known[c.id]).length;
  if (!deck || deck.courseId !== course.id) {
    // Rounds of 20: cards not yet known first (in course order), topped up with a shuffle of known ones.
    const fresh = all.filter((c) => !progress.known[c.id]);
    const known = all.filter((c) => progress.known[c.id]).sort(() => Math.random() - 0.5);
    deck = { courseId: course.id, cards: [...fresh, ...known].slice(0, 20), i: 0, flipped: false, right: 0 };
  }
  const head = `<header class="deck-head"><h1>${esc(course.subjectName)} flashcards</h1>
    <p class="note"><span class="num">${knownCount} of ${all.length}</span> known · from the units you've opened</p></header>`;
  const card = deck.cards[deck.i];
  if (!card) return `<div class="player" ${style(course)}>${head}<div class="finish" role="status"><p class="eyebrow">Round done</p>
    <p class="xp">${deck.right} / ${deck.cards.length}</p><p class="note">knew it first time</p>
    <div class="play-bar"><button type="button" class="primary" data-card="restart">Another round</button><a class="button" href="#/c/${course.id}">Back to the course</a></div></div></div>`;
  return `<div class="player" ${style(course)}>${head}
    <div class="player-top">${meter(Math.round((deck.i / deck.cards.length) * 100), "Round progress")}<span class="num note">${deck.i + 1} / ${deck.cards.length}</span></div>
    <div class="flashcard ${deck.flipped ? "flipped" : ""}" data-card="flip" aria-live="polite">
      <p class="eyebrow">${deck.flipped ? "Answer" : esc(card.unit)}</p>
      <div class="big" id="card-face">${deck.flipped ? markdown(card.back) + (card.more ? `<div class="why">${markdown(card.more)}</div>` : "") : markdown(card.front)}</div>
      ${deck.flipped ? "" : `<p class="hint">Tap the card to flip it</p>`}</div>
    <div class="play-bar">${deck.flipped
      ? `<div class="self"><button type="button" data-card="again">Still learning</button><button type="button" class="primary" data-card="know" aria-describedby="card-face">Knew it</button></div>`
      : `<button type="button" class="primary" data-card="flip">Show answer</button>`}</div></div>`;
}
function cardAction(action) {
  const card = deck.cards[deck.i];
  if (action === "flip") deck.flipped = !deck.flipped;
  else if (action === "restart") deck = null;
  else {
    if (action === "know") { progress.known[card.id] = new Date().toISOString(); if (!card.again) deck.right++; save(); }
    else { delete progress.known[card.id]; save(); if (!card.again) deck.cards.push({ ...card, again: true }); }
    deck.i++;
    deck.flipped = false;
  }
  render();
  document.querySelector(".play-bar .primary")?.focus({ preventScroll: true });
}

// Quick mode is the phone version: on by default on small screens, remembered once chosen.
function quickMode() {
  const saved = localStorage.getItem("studyline-mode");
  return saved ? saved === "quick" : window.matchMedia("(max-width: 700px)").matches;
}


let responses = {};
let marked = null;
function quizPage({ course, unit, index, quiz }) {
  crumbs.innerHTML = `<a href="#/">Courses</a> / <a href="#/c/${course.id}">${esc(course.subjectName)}</a> / ${unitName(index)} quiz`;
  if (!unlocked(course, index)) return lockedPage(course);
  const best = bestPercent(quiz);
  return `<div class="lesson" ${style(course)}>
    ${sidebar(course, quiz.id)}
    <article class="prose">
      <h1>${unitName(index)} quiz: ${esc(unit.title)}</h1>
      <p class="lead">${quiz.questions.length} questions · ${quiz.minutes} min · pass mark ${quiz.passPercent}%${best === null ? "" : ` · your best so far ${best}%`}.
        For number answers you can type things like <code>4.2e-3</code> or <code>4.2 x 10^-3</code>.</p>
      <form id="quiz">${quiz.questions.map((q, n) => questionHTML(q, n, quiz.questions.length)).join("")}
        <div class="actions">
          ${marked ? `<span class="score" tabindex="-1">${marked.score} / ${quiz.questions.length} (${marked.percent}%)</span>
            <span>${marked.percent >= quiz.passPercent ? "Passed. The next unit is open." : `You need ${quiz.passPercent}% to pass. Read the explanations, then try again.`}</span>
            <span class="spacer"></span><button type="button" id="retry">Try again</button>
            ${marked.percent >= quiz.passPercent ? nextUnitLink(course, index) : ""}`
          : `<span class="spacer"></span><button type="submit" class="primary">Mark my answers</button>`}
        </div></form>
    </article></div>`;
}
function nextUnitLink(course, index) {
  const next = index < 0 ? null : course.units[index + 1];
  if (index < 0) return `<a class="button primary" href="#/c/${course.id}">Back to the course</a>`;
  return next ? `<a class="button primary" href="#/l/${next.lessons[0].id}">Start unit ${index + 2} ${icon("arrow")}</a>` : `<a class="button primary" href="#/c/${course.id}">Course finished</a>`;
}
function questionHTML(q, n, total) {
  const r = responses[q.id];
  let field;
  if (q.kind === "choice") {
    field = q.choices.map((c, i) => `<label class="choice"><input type="radio" name="${q.id}" value="${i}" ${r === i ? "checked" : ""} ${marked ? "disabled" : ""}>
      ${c.includes("\n") ? `<pre><code>${esc(c)}</code></pre>` : `<p>${inline(c)}</p>`}</label>`).join("");
  } else {
    field = `<div class="answer"><input type="text" name="${q.id}" value="${esc(r ?? "")}" autocomplete="off" ${marked ? "disabled" : ""}
      aria-label="Answer to question ${n + 1}">${q.unit ? `<span class="unit-label">${esc(q.unit)}</span>` : ""}</div>`;
  }
  let feedback = "";
  if (marked) {
    const right = marked.correct[n];
    const answer = answerOf(q);
    feedback = `<div class="feedback ${right ? "right" : "wrong"}"><strong>${right ? "Correct" : "Not quite"}</strong>
      ${right ? "" : `<br>Answer: ${answer.includes("\n") ? `<pre><code>${esc(answer)}</code></pre>` : inline(answer)}`}
      <div>${markdown(q.explanation)}</div></div>`;
  }
  return `<div class="question" role="group" aria-labelledby="${q.id}-n ${q.id}-prompt"><div class="num" id="${q.id}-n">Question ${n + 1} of ${total}</div><div id="${q.id}-prompt">${markdown(q.prompt)}</div>${field}${feedback}</div>`;
}

function lockedPage(course) {
  return `<h1>This unit is locked</h1><p>Pass the previous unit's quiz to open it.</p><p><a href="#/c/${course.id}">Back to ${esc(course.title)}</a></p>`;
}

function backupPage() {
  crumbs.innerHTML = `<a href="#/">Courses</a> / Sync`;
  const sync = syncConfig()
    ? `<p><strong>Sync is on.</strong> <span id="sync-status" role="status">${esc(syncStatus || "Syncing…")}</span></p>
      <div class="actions"><button type="button" id="sync-now" class="primary">Sync now</button><button type="button" id="sync-off">Turn sync off on this device</button></div>`
    : `<ol>
        <li>On github.com, open Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token (classic).</li>
        <li>Name it "Study Line", set it to never expire (or a date after the holidays) and tick only <strong>gist</strong>. Generate it and copy it.</li>
        <li>Paste it below, on your phone and on the PC. Both then share one private gist in your account.</li>
      </ol>
      <p class="note">The key can only read and write your gists. It's kept in this browser, so only paste it on your own devices.</p>
      <p><input id="sync-token" type="password" autocomplete="off" aria-label="GitHub key" placeholder="ghp_…"></p>
      <div class="actions"><button type="button" id="sync-on" class="primary">Turn sync on</button></div>
      ${syncStatus ? `<p role="status">${esc(syncStatus)}</p>` : ""}`;
  return `<h1>Sync your phone and PC</h1>
    <p class="lead">Lessons done, quiz scores, XP, flashcards and streaks on one device show up on the other.</p>
    ${sync}
    <h2>Back up or restore</h2>
    <p>Copy the text below somewhere safe, or paste a backup in and restore it. Restoring adds to what's here.</p>
    <textarea id="backup" rows="8" aria-label="Progress backup">${esc(JSON.stringify(progress))}</textarea>
    <div class="actions"><button type="button" id="restore">Restore from the text above</button></div>`;
}

// ---------------------------------------------------------------- routing and events

function render() {
  const [, kind, id] = location.hash.split("/");
  let html;
  if (kind === "c") {
    const course = COURSES.find((c) => c.id === id);
    html = course ? coursePage(course) : home();
  } else if (kind === "l" || kind === "q") {
    const found = find(id);
    if (!found) html = home();
    else if (kind === "l" && found.lesson) html = found.lesson.quick && quickMode() ? playerPage(found) : lessonPage(found);
    else if (kind === "q" && found.quiz) {
      if (render.lastQuiz !== id) { responses = {}; marked = null; render.lastQuiz = id; }
      html = quizPage(found);
    } else html = home();
  } else if (kind === "e") {
    html = endlessPage(id);
  } else if (kind === "f") {
    const course = COURSES.find((c) => c.id === id);
    html = course ? deckPage(course) : home();
  } else if (kind === "overview") {
    html = overviewPage();
  } else if (kind === "backup") {
    html = backupPage();
  } else {
    html = home();
  }
  if (kind !== "q") render.lastQuiz = null;
  if (kind !== "l") player = null;
  if (kind !== "f") deck = null;
  if (kind !== "e") endless = null;
  app.innerHTML = html;
  const side = app.querySelector("[data-side]");
  if (side && window.matchMedia("(min-width: 861px)").matches) side.open = true;
  document.title = (app.querySelector("h1")?.textContent || "Courses") + " · Study Line";
}

window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); app.focus({ preventScroll: true }); });

app.addEventListener("click", (event) => {
  const copy = event.target.closest(".copy");
  if (copy) {
    navigator.clipboard?.writeText(copy.nextElementSibling.textContent);
    copy.textContent = "Copied";
    setTimeout(() => { copy.textContent = "Copy"; }, 1200);
    return;
  }
  const play = event.target.closest("[data-play]");
  if (play) { playAction(play.dataset.play, play.dataset.value); return; }
  const more = event.target.closest("[data-endless]");
  if (more) { endlessAction(more.dataset.endless, more.dataset.value); return; }
  const flash = event.target.closest("[data-card]");
  if (flash) { cardAction(flash.dataset.card); return; }
  const tryIt = event.target.closest(".try");
  if (tryIt) {
    const editor = document.getElementById("code");
    editor.value = tryIt.parentElement.querySelector("code").textContent;
    scratchCode.set(editor.dataset.lesson, editor.value);
    document.getElementById("return-draft").hidden = false;
    setDock(true);
    editor.focus();
    return;
  }
  if (event.target.id === "return-draft") {
    const editor = document.getElementById("code");
    scratchCode.delete(editor.dataset.lesson);
    editor.value = localStorage.getItem("studyline-code:" + editor.dataset.lesson) || "";
    event.target.hidden = true;
    editor.focus();
    return;
  }
  if (event.target.id === "dock-toggle") { setDock(event.target.getAttribute("aria-expanded") !== "true"); return; }
  if (event.target.id === "run") { runCode(); return; }
  if (event.target.id === "clear-output") { document.getElementById("output").textContent = ""; document.getElementById("run-status").textContent = ""; return; }
  const mode = event.target.closest("[data-mode]");
  if (mode) {
    localStorage.setItem("studyline-mode", mode.dataset.mode);
    render();
    (app.querySelector('.modes [aria-pressed="true"]') || app).focus({ preventScroll: true });
    return;
  }
  const toggle = event.target.closest("[data-toggle]");
  if (toggle) {
    const id = toggle.dataset.toggle;
    if (progress.done[id]) delete progress.done[id]; else progress.done[id] = new Date().toISOString();
    save();
    render();
    app.querySelector("[data-toggle]").focus({ preventScroll: true });
    return;
  }
  if (event.target.id === "retry") { responses = {}; marked = null; render(); window.scrollTo(0, 0); return; }
  if (event.target.id === "sync-on") {
    const token = document.getElementById("sync-token").value.trim();
    if (!token) return;
    localStorage.setItem(SYNC_KEY, JSON.stringify({ token }));
    syncStatus = "Syncing…";
    render();
    sync();
    return;
  }
  if (event.target.id === "sync-now") { syncStatus = "Syncing…"; showSync(); sync(); return; }
  if (event.target.id === "sync-off") { localStorage.removeItem(SYNC_KEY); syncStatus = ""; render(); return; }
  if (event.target.id === "restore") {
    try {
      const backup = JSON.parse(document.getElementById("backup").value);
      if (!backup.done || !Array.isArray(backup.attempts)) throw new Error("Not a backup");
      progress = merge(progress, shape(backup));
      save();
      location.hash = "#/";
    } catch {
      alert("That text isn't a valid backup.");
    }
  }
});

function setDock(open) {
  localStorage.setItem("studyline-dock", open ? "open" : "closed");
  app.querySelector(".dock").dataset.open = open;
  document.getElementById("dock-toggle").setAttribute("aria-expanded", open);
}

let escaped = false;
app.addEventListener("keydown", (event) => {
  // Enter in an answer box would mark the quiz with the rest unanswered.
  if (event.key === "Enter" && event.target.closest(".answer")) { event.preventDefault(); return; }
  if (event.target.id !== "code") return;
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); runCode(); return; }
  if (event.key === "Escape") { escaped = true; return; }
  if (event.key === "Tab" && !escaped && !event.shiftKey) {
    event.preventDefault();
    event.target.setRangeText("    ", event.target.selectionStart, event.target.selectionEnd, "end");
    event.target.dispatchEvent(new Event("input", { bubbles: true }));
  }
  escaped = false;
});

app.addEventListener("input", (event) => {
  const input = event.target;
  if (input.id === "code") {
    if (scratchCode.has(input.dataset.lesson)) scratchCode.set(input.dataset.lesson, input.value);
    else localStorage.setItem("studyline-code:" + input.dataset.lesson, input.value);
    return;
  }
  if (!input.name) return;
  responses[input.name] = input.type === "radio" ? Number(input.value) : input.value;
});

app.addEventListener("submit", (event) => {
  event.preventDefault();
  const found = find(location.hash.split("/")[2]);
  if (!found || !found.quiz) return;
  const correct = found.quiz.questions.map((q) => isCorrect(q, responses[q.id]));
  const score = correct.filter(Boolean).length;
  const percent = Math.floor((score * 100) / correct.length);
  marked = { correct, score, percent };
  progress.attempts.push({ quizID: found.quiz.id, date: new Date().toISOString(), score, total: correct.length, percent });
  save();
  render();
  app.querySelector(".score").focus();
});

render();
sync();
