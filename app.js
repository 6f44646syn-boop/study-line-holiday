// Study Line holiday courses, PC version. Data comes from courses.js (built by tools/build_site.py).
// Marking and unlocking match StudyCore/HolidayCourses.swift.
"use strict";

const COURSES = window.COURSES || [];
const STORE_KEY = "studyline-holiday-v1";
const TERM_ONE = new Date("2027-01-27T00:00:00+09:30");

// ---------------------------------------------------------------- progress (saved in this browser)

function loadProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY)) || {};
    return { done: saved.done || {}, attempts: saved.attempts || [] };
  } catch {
    return { done: {}, attempts: [] };
  }
}
let progress = loadProgress();
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(progress)); }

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
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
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
      <p class="lead">Get ahead before Year 11. Pass each unit's quiz (80%) to open the next one. Lessons open as a quick 10-minute version on your phone and in full on the PC.</p>
      <p class="overall"><strong>${hours(totalDone)} of ${hours(total)} hours done</strong> · ${daysToTerm()} days until Term 1 · <a href="#/overview">Subject overview</a></p>
    </header>
    <ol class="courses">${COURSES.map((c) => {
      const next = nextStep(c);
      return `<li class="course-row" ${style(c)}>
        <div class="course-name">
          <h2><a href="#/c/${c.id}"><span class="dot" aria-hidden="true"></span>${esc(c.subjectName)}</a></h2>
          <p>${next ? `Next: ${esc(next.title)}` : "Course finished"}</p>
        </div>
        <div class="course-progress">
          ${bar(c)}
          <p><span class="num">${hours(doneMinutes(c))} of ${hours(totalMinutes(c))} h</span> · ${pace(c, true)}</p>
        </div>
        ${next ? `<a class="button primary" href="${next.href}">Continue ${icon("arrow")}</a>`
          : `<a class="button" href="#/c/${c.id}">Review</a>`}
      </li>`;
    }).join("")}</ol>
    <p class="note">Progress is saved in this browser only. <a href="#/backup">Back up or restore progress</a>.</p>`;
}

// Every subject's units on one page; each unit opens its first lesson (or the course page while it's locked).
function overviewPage() {
  crumbs.innerHTML = `<a href="#/">Courses</a> / Overview`;
  const link = (course, unit, index) => {
    const open = unlocked(course, index);
    const mark = !open ? "lock" : passed(unit.quiz) ? "done" : "todo";
    const minutes = unit.quiz.minutes + unit.lessons.reduce((t, l) => t + l.minutes, 0);
    return `<li><a href="${open ? `#/l/${unit.lessons[0].id}` : `#/c/${course.id}`}">
      <span class="tick ${mark === "done" ? "done" : ""}">${icon(mark)}</span>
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
        <span class="tick ${isDone(l) ? "done" : ""}">${icon(isDone(l) ? "done" : "todo")}</span>
        <span class="title">${esc(l.title)}</span>
        <span class="kind">${kindTag(l.kind)}<span class="num">${l.minutes} min</span></span>`)).join("")}
      ${row(`#/q/${unit.quiz.id}`, `
        <span class="tick ${passed(unit.quiz) ? "done" : ""}">${icon(passed(unit.quiz) ? "done" : "quiz")}</span>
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
        ? `<li class="unit-link"><a href="#/l/${unit.lessons[0].id}"><span class="tick ${passed(unit.quiz) ? "done" : ""}">${icon(passed(unit.quiz) ? "done" : "todo")}</span>${label}</a></li>`
        : `<li class="unit-link locked"><span><span class="tick">${icon("lock")}</span>${label}</span></li>`;
    }
    return `<li class="unit-current"><p>${label}</p><ol>
      ${unit.lessons.map((l) => `<li><a href="#/l/${l.id}" ${l.id === hereID ? 'aria-current="page"' : ""}>
        <span class="tick ${isDone(l) ? "done" : ""}">${icon(isDone(l) ? "done" : "todo")}</span>${esc(l.title)}</a></li>`).join("")}
      <li><a href="#/q/${unit.quiz.id}" ${unit.quiz.id === hereID ? 'aria-current="page"' : ""}>
        <span class="tick ${passed(unit.quiz) ? "done" : ""}">${icon(passed(unit.quiz) ? "done" : "quiz")}</span>Unit quiz</a></li>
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
        <button type="button" data-mode="quick" aria-pressed="${quickMode()}">Quick · 10 min</button>
        <button type="button" data-mode="full" aria-pressed="${!quickMode()}">Full · ${lesson.minutes} min</button></div>` : ""}
      ${lesson.quick && quickMode() ? markdown(lesson.quick, runnable) + `<p class="note">This is the quick version for revising on the go. Switch to Full for the whole lesson and its practice set.</p>` : markdown(lesson.body, runnable)}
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
function dockOpen() {
  const saved = localStorage.getItem("studyline-dock");
  return saved ? saved === "open" : window.matchMedia("(min-width: 861px)").matches;
}
function dock(lesson) {
  const open = dockOpen();
  return `<section class="dock" data-open="${open}" aria-label="Python terminal">
    <div class="dock-bar">
      <button type="button" id="dock-toggle" aria-expanded="${open}" aria-controls="dock-body">Python terminal</button>
      <span id="run-status" class="note" role="status"></span>
      <span class="spacer"></span>
      <button type="button" id="clear-output">Clear</button>
      <button type="button" id="run" class="primary" title="Ctrl+Enter">Run</button>
    </div>
    <div class="dock-body" id="dock-body">
      <textarea id="code" data-lesson="${lesson.id}" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Python code"
        placeholder="# Write Python here, or press Try it on any code in the lesson.&#10;# Ctrl+Enter runs it. Tab indents; press Esc first to Tab out.">${esc(localStorage.getItem("studyline-code:" + lesson.id) || "")}</textarea>
      <pre id="output" aria-label="Output" tabindex="0"></pre>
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
          ${marked ? `<span class="score">${marked.score} / ${quiz.questions.length} (${marked.percent}%)</span>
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
    const answer = q.kind === "choice" ? q.choices[q.answer] : q.kind === "number" ? `${q.value}${q.unit ? " " + q.unit : ""}` : q.accepted[0];
    feedback = `<div class="feedback ${right ? "right" : "wrong"}"><strong>${right ? "Correct" : "Not quite"}</strong>
      ${right ? "" : `<br>Answer: ${answer.includes("\n") ? `<pre><code>${esc(answer)}</code></pre>` : inline(answer)}`}
      <div>${markdown(q.explanation)}</div></div>`;
  }
  return `<div class="question"><div class="num">Question ${n + 1} of ${total}</div>${markdown(q.prompt)}${field}${feedback}</div>`;
}

function lockedPage(course) {
  return `<h1>This unit is locked</h1><p>Pass the previous unit's quiz to open it.</p><p><a href="#/c/${course.id}">Back to ${esc(course.title)}</a></p>`;
}

function backupPage() {
  crumbs.innerHTML = `<a href="#/">Courses</a> / Backup`;
  return `<h1>Back up or restore progress</h1>
    <p class="lead">Progress lives in this browser. Copy the text below somewhere safe, or paste a backup in and restore it.</p>
    <textarea id="backup" rows="10" aria-label="Progress backup">${esc(JSON.stringify(progress))}</textarea>
    <div class="actions"><button type="button" id="restore" class="primary">Restore from the text above</button></div>`;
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
    else if (kind === "l" && found.lesson) html = lessonPage(found);
    else if (kind === "q" && found.quiz) {
      if (render.lastQuiz !== id) { responses = {}; marked = null; render.lastQuiz = id; }
      html = quizPage(found);
    } else html = home();
  } else if (kind === "overview") {
    html = overviewPage();
  } else if (kind === "backup") {
    html = backupPage();
  } else {
    html = home();
  }
  if (kind !== "q") render.lastQuiz = null;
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
  const tryIt = event.target.closest(".try");
  if (tryIt) {
    const editor = document.getElementById("code");
    editor.value = tryIt.parentElement.querySelector("code").textContent;
    localStorage.setItem("studyline-code:" + editor.dataset.lesson, editor.value);
    setDock(true);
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
    return;
  }
  const toggle = event.target.closest("[data-toggle]");
  if (toggle) {
    const id = toggle.dataset.toggle;
    if (progress.done[id]) delete progress.done[id]; else progress.done[id] = new Date().toISOString();
    save();
    render();
    return;
  }
  if (event.target.id === "retry") { responses = {}; marked = null; render(); window.scrollTo(0, 0); return; }
  if (event.target.id === "restore") {
    try {
      const restored = JSON.parse(document.getElementById("backup").value);
      progress = { done: restored.done || {}, attempts: restored.attempts || [] };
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
  if (input.id === "code") { localStorage.setItem("studyline-code:" + input.dataset.lesson, input.value); return; }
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
});

render();
