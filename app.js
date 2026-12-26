/* Bookverse — клиентский движок: структура книги, grounded-цитаты, шторка спойлера.
   Ничего не уходит из браузера: разбор и анализ целиком на клиенте. */

const $ = (s) => document.querySelector(s);
const STOP = new Set([
  ...("и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по только ее мне было вот от меня еще нет о из ему теперь когда даже ну ли если уже или ни быть был него до вас нибудь опять уж вам ведь там потом себя ничего ей может они тут где есть надо ней для мы тебя их чем была сам чтоб без будто чего раз тоже себе под будет ж тогда кто этот того потому этого какой совсем ним здесь этом один почти мой тем чтобы нее сейчас были куда зачем всех никогда можно при наконец два об другой хоть после над больше тот через эти нас про всего них какая много разве три эту моя впрочем хорошо свою этой перед иногда лучше чуть том нельзя такой им более всегда конечно всю между это очень также свой всё свои своя своих который которые которая которое которых это этого этом эта эти этих им их ими ей ею его её оно они мы вы ты я").split(/\s+/),
  // английские стоп-слова: книги на английском — такой же целевой язык, как русский
  ...("the a an and or but if then than that this these those there here of in on at to for from by with without about into over under after before between during while when where why how all any both each few more most other some such no nor not only own same so too very can will just should now i you he she it we they me him her us them my your his its our their what which who whom whose been being have has had having do does did doing would could may might must shall am is are was were be one two three also as up down out off again further once because until against among within upon whose").split(/\s+/),
]);

const state = { book: null, gate: 1, tab: "recap", fileName: "" };

/* ---------------- версия сборки ---------------- */
fetch("version.json", { cache: "no-store" })
  .then((r) => (r.ok ? r.json() : null))
  .then((v) => { $("#ver").textContent = (v && v.version) || "dev"; })
  .catch(() => { $("#ver").textContent = "dev"; });

/* ---------------- разбор текста ---------------- */
// «Глава 3», «Chapter 12», «Chapter One», «Part IV», «Book Two» — два языка сразу
const CH_RE = /^\s*(?:глава|часть|chapter|part|book)\s+([0-9]{1,3}|[ivxlcdm]{1,7}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b[\s.:—–-]*(.*)$/i;
// самостоятельные заголовки без номера
const SECTION_RE = /^\s*(prologue|epilogue|interlude|foreword|afterword|пролог|эпилог|интермедия|предисловие|послесловие)\b[\s.:—–-]*(.*)$/i;

function fromFB2(raw) {
  const doc = new DOMParser().parseFromString(raw, "application/xml");
  if (doc.querySelector("parsererror")) return null;
  const secs = [...doc.querySelectorAll("body > section")];
  if (!secs.length) return null;
  const paras = [];
  secs.forEach((s) => {
    const t = s.querySelector(":scope > title");
    const title = t ? t.textContent.replace(/\s+/g, " ").trim() : "";
    paras.push(title ? `Глава. ${title}` : "Глава.");
    [...s.querySelectorAll("p")].forEach((p) => {
      const x = p.textContent.replace(/\s+/g, " ").trim();
      if (x) paras.push(x);
    });
  });
  return paras.join("\n\n");
}

function splitChapters(raw) {
  const lines = raw.split(/\r?\n/);
  const chs = [];
  let cur = null, buf = [], explicit = 0;
  const flush = () => {
    const text = buf.join("\n").trim();
    if (text) chs.push({ title: cur?.title ?? "", text });
    buf = [];
  };
  for (const line of lines) {
    const m = line.match(CH_RE);
    const sec = line.match(SECTION_RE);
    const md = line.match(/^#{1,3}\s+(.+)$/);
    if (m) {
      flush();
      const num = m[1], rest = (m[2] || "").trim().replace(/^[.:—–-]\s*/, "");
      cur = { title: rest || `Глава ${num}` };
      explicit++;
    } else if (sec) {
      flush();
      const rest = (sec[2] || "").trim().replace(/^[.:—–-]\s*/, "");
      const name = sec[1].charAt(0).toUpperCase() + sec[1].slice(1).toLowerCase();
      cur = { title: rest ? `${name}. ${rest}` : name };
      explicit++;
    } else if (md && md[1].length < 90) {
      flush();
      cur = { title: md[1].trim() };
      explicit++;
    } else {
      buf.push(line);
    }
  }
  flush();

  let confidence = 0.5;
  if (explicit >= 3) confidence = 0.95;
  else if (explicit >= 1) confidence = 0.7;

  // нет заголовков вовсе — режем по абзацам на блоки
  if (chs.length <= 1) {
    const blocks = raw.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
    const per = Math.max(6, Math.ceil(blocks.length / 8));
    const out = [];
    for (let i = 0; i < blocks.length; i += per) {
      out.push({ title: `Фрагмент ${out.length + 1}`, text: blocks.slice(i, i + per).join("\n\n") });
    }
    if (out.length) return { chapters: out, confidence: 0.5 };
  }
  return { chapters: chs.length ? chs : [{ title: "Книга", text: raw.trim() }], confidence };
}

const ABBR = /\b(т\.\s?е|т\.\s?д|т\.\s?к|г|гг|др|проч|см|напр|стр|рис|англ|нем|лат|им|ул|д|кв|тыс|млн|млрд)\.\s/gi;

function sentencesOf(text) {
  const safe = text.replace(ABBR, (m) => m.replace(/\.\s?/, "§§"));
  return safe
    .split(/(?<=[.!?…])\s+(?=[«"„(A-ZА-ЯЁ0-9])/u)
    .map((s) => s.replace(/§§/g, ". ").replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 25 && s.length < 600);
}

function words(text) {
  return (text.toLowerCase().match(/[а-яёa-z]{3,}/gi) || []).filter((w) => !STOP.has(w));
}

function buildBook(raw, name) {
  const parsed = splitChapters(raw);
  const chapters = parsed.chapters.map((c, ci) => {
    const paras = c.text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
    const sents = [];
    paras.forEach((p, pi) => sentencesOf(p).forEach((s, si) => sents.push({ text: s, ch: ci, para: pi, si })));
    return { i: ci, title: c.title, paras, sents };
  });
  // язык книги: по соотношению кириллицы и латиницы — от него зависит список стоп-слов
  const cyr = (raw.match(/[а-яё]/gi) || []).length;
  const lat = (raw.match(/[a-z]/gi) || []).length;
  const lang = cyr >= lat ? "ru" : "en";
  return { name, chapters, confidence: parsed.confidence, chars: raw.length, lang };
}

/* ---------------- анализ ---------------- */
function idf(book) {
  const df = new Map();
  book.chapters.forEach((c) => {
    const seen = new Set();
    c.sents.forEach((s) => words(s.text).forEach((w) => { if (!seen.has(w)) { seen.add(w); df.set(w, (df.get(w) || 0) + 1); } }));
  });
  const N = Math.max(1, book.chapters.length);
  const m = new Map();
  df.forEach((v, k) => m.set(k, Math.log(N / v) + 1));
  return m;
}

function scoreSentences(book, upto) {
  const idfv = idf(book);
  const tf = new Map();
  book.chapters.slice(0, upto + 1).forEach((c) => c.sents.forEach((s) => words(s.text).forEach((w) => tf.set(w, (tf.get(w) || 0) + 1))));
  const out = [];
  book.chapters.slice(0, upto + 1).forEach((c) => {
    c.sents.forEach((s) => {
      const ws = words(s.text);
      if (!ws.length) return;
      let sc = 0;
      ws.forEach((w) => { sc += (tf.get(w) || 0) * (idfv.get(w) || 1); });
      sc /= Math.sqrt(ws.length);
      if (/^[«"„]?—/.test(s.text)) sc *= 0.75;          // реплики — обычно не тезис
      if (s.si === 0) sc *= 1.12;                        // первая фраза абзаца весомее
      if (/\d/.test(s.text)) sc *= 1.05;                 // цифры и даты — информативны
      out.push({ ...s, score: sc });
    });
  });
  return out.sort((a, b) => b.score - a.score);
}

const NAMES_TAIL = /(?:ович|евич|овна|евна|ична|ыч|ич)$/;
// частые русские имена: имя в начале фразы тоже считается (иначе половина упоминаний теряется)
const FIRST_NAMES = new Set(("илья мария анна пётр сергей алексей иван николай михаил андрей дмитрий александр елена ольга татьяна наталья софья вера надежда любовь екатерина ксения владимир павел борис фёдор аркадий виктор юрий григорий степан антон кирилл максим роман тимур артём егор никита олег семён тарас яков марк лука матвей захар глеб платон всеволод данила василий валерий геннадий константин игнат юлия ирина марина светлана людмила галина зоя раиса дарья лидия нелли эмма карина алиса полина софия " +
  // английские имена — второй целевой язык
  "james john robert michael william david richard joseph thomas charles christopher daniel matthew anthony donald mark paul steven andrew kenneth george joshua kevin brian edward ronald timothy jason jeffrey ryan jacob gary nicholas eric stephen jonathan larry justin scott brandon benjamin samuel gregory frank alexander raymond patrick jack dennis jerry tyler aaron henry adam douglas nathan peter zachary kyle walter harold jeremy ethan carl keith roger gerald christian terry sean arthur austin noah lawrence jesse joe bryan billy jordan albert dylan bruce willie gabriel alan juan logan wayne ralph roy eugene randy vincent russell elijah louis bobby philip johnny " +
  "mary patricia jennifer linda elizabeth barbara susan jessica sarah karen nancy margaret lisa betty dorothy sandra ashley kimberly donna emily michelle carol amanda melissa deborah stephanie rebecca laura sharon cynthia kathleen amy shirley angela helen anna brenda pamela nicole samantha katherine emma ruth christine catherine debra rachel carolyn janet virginia maria heather diane julie joyce victoria kelly christina joan evelyn lauren judith olivia frances martha cheryl megan andrea hannah jacqueline ann jean alice kathryn gloria teresa doris sara janice julia marie madison grace judy theresa beverly denise marilyn amber danielle rose brittany diana abigail natalie jane lori alexis tiffany kayla " +
  "harry hermione ron albus severus frodo sam gandalf aragorn elizabeth darcy jane bingley edward bella katniss peeta holden caulfield scout atticus jay gatsby nick carraway huckleberry tom sawyer ishmael ahab sherlock watson").split(/\s+/));
const SURNAME_RE = /(?:ов|ев|ёв|ин|ын|ский|ская|цкий|ко|ук|юк|ян|швили|дзе)$/;

function extractCharacters(book, upto = book.chapters.length - 1) {
  // кандидатов ищем по всей книге (иначе имя, стоящее в начале фраз, не набирает статистику),
  // а считаем упоминания только в открытых главах — так шторка ничего не выдаёт
  const rowsAll = [];
  book.chapters.forEach((c, ci) => {
    c.sents.forEach((s) => {
      const toks = s.text.match(/[А-ЯЁA-Z][а-яёa-z'-]{2,}/g) || [];
      if (toks.length) rowsAll.push({ ci, toks });
    });
  });
  const rows = rowsAll.filter((r) => r.ci <= upto);

  // имена, устойчиво стоящие внутри фразы (для английского — основной сигнал: John said, "…", said Mary)
  const midCount = new Map();
  rowsAll.forEach(({ toks }) => {
    for (let i = 1; i < toks.length; i++) {
      const low = toks[i].toLowerCase();
      if (STOP.has(low)) continue;
      midCount.set(toks[i], (midCount.get(toks[i]) || 0) + 1);
    }
  });
  // пары «Имя Фамилия» (Mira Kessler) — если пара повторяется, оба слова считаем именем,
  // иначе имя, стоящее только в начале фразы, теряется
  const pairCount = new Map();
  rowsAll.forEach(({ toks }) => {
    for (let i = 0; i + 1 < toks.length; i++) {
      const a = toks[i], b = toks[i + 1];
      if (STOP.has(a.toLowerCase()) || STOP.has(b.toLowerCase())) continue;
      if (a.length < 3 || b.length < 3) continue;
      pairCount.set(`${a}|${b}`, (pairCount.get(`${a}|${b}`) || 0) + 1);
    }
  });
  const paired = new Set();
  pairCount.forEach((n, key) => {
    if (n < 2) return;
    key.split("|").forEach((t) => paired.add(t));
  });
  const contextual = new Set([...midCount].filter(([, n]) => n >= 2).map(([t]) => t));
  paired.forEach((t) => contextual.add(t));
  // слово, которое регулярно стоит в начале фраз (Mira brought the key…), — тоже имя;
  // порог 3 отсекает случайные «The/Inside», а стоп-слова отсекаются явно
  const initialCount = new Map();
  rowsAll.forEach(({ toks }) => {
    const t = toks[0];
    if (!t || STOP.has(t.toLowerCase())) return;
    initialCount.set(t, (initialCount.get(t) || 0) + 1);
  });
  initialCount.forEach((n, t) => { if (n >= 3) contextual.add(t); });

  const nameKind = (t) => {
    const low = t.toLowerCase();
    if (STOP.has(low)) return null;
    if (FIRST_NAMES.has(low)) return "first";
    if (NAMES_TAIL.test(t)) return "patronymic";
    if (t.length >= 5 && SURNAME_RE.test(t)) return "surname";
    if (contextual.has(t)) return "context";
    return null;
  };

  const recs = new Map();
  rows.forEach(({ ci, toks }) => {
    let i = 0;
    while (i < toks.length) {
      if (!nameKind(toks[i])) { i++; continue; }
      // склеиваем «Имя Отчество Фамилия» / «First Last» в одну метку
      const parts = [toks[i]];
      while (i + 1 < toks.length && parts.length < 3 && nameKind(toks[i + 1])) { parts.push(toks[++i]); }
      const label = parts.join(" ");
      const key = parts[0].slice(0, 5).toLowerCase();
      if (!recs.has(key)) recs.set(key, { label, per: new Array(book.chapters.length).fill(0), total: 0 });
      const r = recs.get(key);
      r.per[ci] += 1;
      r.total += 1;
      if (label.length > r.label.length) r.label = label;
      i++;
    }
  });
  return [...recs.values()].filter((r) => r.total >= 2).sort((a, b) => b.total - a.total).slice(0, 10);
}

/* ---------------- рендер ---------------- */
// Политика XSS: весь пользовательский текст (название файла, заголовки глав, абзацы, имена)
// проходит через esc() перед вставкой в innerHTML; шаблоны содержат только статичную разметку.
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function renderRail() {
  const book = state.book;
  const ul = $("#chapters");
  ul.innerHTML = "";
  book.chapters.forEach((c, i) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    const locked = i > state.gate - 1;
    b.className = locked ? "locked" : "";
    b.innerHTML = `<span class="n">${String(i + 1).padStart(2, "0")}</span><span class="t">${esc(c.title || "Без названия")}</span>`;
    b.setAttribute("aria-current", i === state.gate - 1 ? "true" : "false");
    b.title = locked ? "За шторкой" : c.title;
    b.onclick = () => { state.gate = i + 1; syncGate(); };
    li.appendChild(b);
    ul.appendChild(li);
  });
  // на узком экране список глав — горизонтальный: подкручиваем к активной главе
  const cur = ul.querySelector('[aria-current="true"]');
  if (cur && window.matchMedia("(max-width: 900px)").matches) {
    cur.scrollIntoView({ inline: "center", block: "nearest" });
  }
}

function cardFor(s, extraClass = "") {
  const ch = state.book.chapters[s.ch];
  return `<article class="card ${extraClass}">
    <blockquote>${esc(s.text)}</blockquote>
    <div class="meta"><span>${esc(ch.title)}</span><span>·</span><span>абзац ${s.para + 1}</span>
      <button data-jump="${s.ch}" data-para="${s.para}">к источнику</button></div>
  </article>`;
}

function renderRecap() {
  const book = state.book, top = scoreSentences(book, state.gate - 1);
  const byCh = new Map();
  top.forEach((s) => { if (!byCh.has(s.ch)) byCh.set(s.ch, []); if (byCh.get(s.ch).length < 2) byCh.get(s.ch).push(s); });
  let html = "";
  [...byCh.keys()].sort((a, b) => a - b).forEach((ci) => {
    const items = byCh.get(ci).sort((a, b) => a.para - b.para || a.si - b.si);
    html += items.map((s) => cardFor(s)).join("");
  });
  const next = state.gate; // глава сразу за шторкой
  if (next < book.chapters.length) {
    html += `<article class="card redacted">
      <blockquote>Дальше — глава ${next + 1}, «${esc(book.chapters[next].title)}».</blockquote>
      <div class="meta"><span class="tag">закрыто шторкой</span><button data-open="gate">поднять шторку</button></div>
    </article>`;
  }
  $("#p-recap").innerHTML = html || `<p class="empty-hint">Пока нечего показать — в выбранных главах мало текста.</p>`;
}

function renderCondensate() {
  const book = state.book;
  const k = Math.min(12, Math.max(5, Math.round(book.chapters.length * 1.6)));
  const top = scoreSentences(book, state.gate - 1).slice(0, k).sort((a, b) => a.ch - b.ch || a.para - b.para);
  $("#p-cond").innerHTML = top.map((s) => cardFor(s)).join("") ||
    `<p class="empty-hint">В выбранных главах нет фраз, которые можно свести в тезисы.</p>`;
}

function renderChars() {
  const book = state.book, list = extractCharacters(book, state.gate - 1);
  const max = list.length ? Math.max(...list.map((r) => Math.max(...r.per, 1))) : 1;
  const html = list.map((r) => {
    const bars = r.per.map((v, i) => {
      const beyond = i > state.gate - 1;
      const h = v && !beyond ? Math.max(3, Math.round((v / max) * 16)) : 2;
      const cls = beyond ? "off" : v ? "on" : "";
      const t = beyond ? `глава ${i + 1}: за шторкой` : `глава ${i + 1}: ${v} упом.`;
      return `<i class="${cls}" style="height:${h}px" title="${t}"></i>`;
    }).join("");
    return `<div class="char"><span class="name">${esc(r.label)}</span><span class="bars">${bars}</span><span class="cnt">${r.total}</span></div>`;
  }).join("");
  $("#p-chars").innerHTML = html
    ? `<p class="empty-hint" style="padding-bottom:6px">Столбики — упоминания по главам (слева направо), справа — всего в открытых главах.</p>${html}`
    : `<p class="empty-hint">Имён пока не нашлось: нужно больше текста или диалогов.</p>`;
}

function renderText(keepScroll) {
  const book = state.book, panel = $("#p-text");
  const prev = keepScroll ? panel.scrollTop : 0;
  let html = "";
  book.chapters.forEach((c, i) => {
    html += `<h4 id="ch-${i}">${String(i + 1).padStart(2, "0")} · ${esc(c.title)}</h4>`;
    if (i > state.gate - 1) {
      html += `<div class="locked-block">${'<div class="bar"></div>'.repeat(Math.min(6, Math.max(3, c.paras.length)))}</div>`;
    } else {
      c.paras.forEach((p, pi) => {
        html += `<p id="p-${i}-${pi}">${esc(p)}</p>`;
      });
    }
  });
  panel.innerHTML = html;
  if (keepScroll) panel.scrollTop = prev;
}

function renderStatus() {
  const b = state.book;
  const conf = b.confidence >= 0.9 ? "высокая" : b.confidence >= 0.7 ? "средняя" : "низкая (по абзацам)";
  $("#status").innerHTML = `<span><b>${esc(b.name)}</b></span>
    <span>глав: <b>${b.chapters.length}</b></span>
    <span>уверенность структуры: <b>${conf}</b></span>
    <span>язык: <b>${b.lang === "ru" ? "русский" : "английский"}</b></span>
    <span>знаков: <b>${b.chars.toLocaleString("ru-RU")}</b></span>
    <span class="ok">файл не покидал браузер</span>
    <span class="right"><a href="report.html" style="color:#726E64;font-size:12.5px">отчёт проекта</a></span>`;
}

function syncGate() {
  const book = state.book;
  $("#gate").max = book.chapters.length;
  $("#gate").value = state.gate;
  $("#gateOut").textContent = `${state.gate} / ${book.chapters.length}`;
  $("#gateNote").textContent = state.gate < book.chapters.length
    ? `Дальше главы ${state.gate} — только штрих.`
    : "Шторка открыта до конца книги.";
  renderRail(); renderRecap(); renderCondensate(); renderChars(); renderText(true);
}

function showTab(name) {
  state.tab = name;
  ["recap", "cond", "chars", "text"].forEach((t) => {
    const btn = $(`#tab-${t}`), panel = $(`#p-${t}`);
    const on = t === name;
    btn.setAttribute("aria-selected", on ? "true" : "false");
    panel.hidden = !on;
  });
  if (name === "text") renderText(true);
}

/* ---------------- события ---------------- */
function openBook(book) {
  state.book = book; state.gate = Math.min(1, book.chapters.length);
  $("#start").style.display = "none";
  $("#ws").classList.add("on");
  $("#btnReset").hidden = false;
  $("#btnUploadTop").hidden = false;
  $("#err").textContent = "";
  syncGate(); renderStatus(); showTab("recap");
}

function fail(msg) { $("#err").textContent = msg; }

async function handleFile(file) {
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) return fail("Файл больше 8 МБ — попробуйте разбить книгу на части.");
  const raw = await file.text();
  let text = raw;
  if (/\.fb2$/i.test(file.name) || /<FictionBook/i.test(raw.slice(0, 400))) {
    const conv = fromFB2(raw);
    if (!conv) return fail("FB2 не разобрался: файл повреждён или это не FB2.");
    text = conv;
  }
  if (text.trim().length < 200) return fail("Текста слишком мало — нужно хотя бы несколько абзацев.");
  state.fileName = file.name;
  openBook(buildBook(text, file.name));
}

$("#file").addEventListener("change", (e) => handleFile(e.target.files[0]));
async function openDemo(url, label, failMsg) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) return fail(failMsg);
  openBook(buildBook(await r.text(), label));
}
$("#btnDemo").addEventListener("click", () =>
  openDemo("sample.txt", "Демо: Заречная (5 глав)", "Демо-книга недоступна."));
$("#btnDemoEn").addEventListener("click", () =>
  openDemo("sample-en.txt", "Demo: The Ferry (5 chapters)", "English demo book is unavailable."));
$("#btnPaste").addEventListener("click", () => {
  $("#paste").hidden = false; $("#pasteRow").hidden = false; $("#paste").focus();
});
$("#btnPasteCancel").addEventListener("click", () => { $("#paste").hidden = true; $("#pasteRow").hidden = true; $("#paste").value = ""; });
$("#btnPasteGo").addEventListener("click", () => {
  const t = $("#paste").value.trim();
  if (t.length < 200) return fail("Вставьте текст длиннее 200 символов.");
  openBook(buildBook(t, "Вставленный текст"));
});
$("#btnReset").addEventListener("click", () => {
  state.book = null;
  $("#ws").classList.remove("on");
  $("#start").style.display = "";
  $("#btnReset").hidden = true;
  $("#btnUploadTop").hidden = true;
  $("#paste").hidden = true; $("#pasteRow").hidden = true;
  $("#file").value = "";
});
$("#gate").addEventListener("input", (e) => { state.gate = Number(e.target.value); syncGate(); });
["recap", "cond", "chars", "text"].forEach((t) => $(`#tab-${t}`).addEventListener("click", () => showTab(t)));

document.addEventListener("click", (e) => {
  const j = e.target.closest("[data-jump]");
  if (j) {
    showTab("text");
    const ch = Number(j.dataset.jump), para = Number(j.dataset.para);
    const el = document.getElementById(`p-${ch}-${para}`);
    if (el) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      el.querySelectorAll("mark").forEach((m) => m.replaceWith(...m.childNodes));
      const html = el.innerHTML;
      el.innerHTML = `<mark>${html}</mark>`;
      setTimeout(() => { const m = el.querySelector("mark"); if (m) m.replaceWith(...m.childNodes); }, 2600);
    }
    return;
  }
  const g = e.target.closest("[data-open]");
  if (g) { state.gate = Math.min(state.book.chapters.length, state.gate + 1); syncGate(); }
});

async function copyText(md) {
  try { await navigator.clipboard.writeText(md); return true; } catch (e) { /* нет Clipboard API — ниже fallback */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = md; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch (e) { return false; }
}

function copyFallback(md) {
  const box = document.createElement("div");
  box.className = "modal";
  box.innerHTML = `<div class="modal-box"><h4>Рекап в Markdown</h4>
    <textarea readonly spellcheck="false"></textarea>
    <div class="row"><button class="btn small" type="button">Закрыть</button></div></div>`;
  document.body.appendChild(box);
  const ta = box.querySelector("textarea");
  ta.value = md;              // через property, не через HTML — данные не интерпретируются
  ta.focus(); ta.select();
  box.querySelector("button").onclick = () => box.remove();
  box.addEventListener("click", (e) => { if (e.target === box) box.remove(); });
}

$("#btnCopy").addEventListener("click", async () => {
  if (!state.book) return;
  const top = scoreSentences(state.book, state.gate - 1);
  const byCh = new Map();
  top.forEach((s) => { if (!byCh.has(s.ch)) byCh.set(s.ch, []); if (byCh.get(s.ch).length < 2) byCh.get(s.ch).push(s); });
  let md = `# Рекап: ${state.book.name}\n\n`;
  [...byCh.keys()].sort((a, b) => a - b).forEach((ci) => {
    md += `## ${state.book.chapters[ci].title}\n`;
    byCh.get(ci).forEach((s) => { md += `> ${s.text}\n\n`; });
  });
  const ok = await copyText(md);
  if (!ok) copyFallback(md);
  // insertAdjacentHTML здесь только со статичными строками — пользовательских данных нет
  $("#status").insertAdjacentHTML("beforeend", ok
    ? `<span class="ok">рекап скопирован</span>`
    : `<span class="err">не удалось скопировать</span>`);
});

/* drag & drop */
const drop = $("#drop");
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("drag"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("drag"); }));
drop.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) handleFile(f); });
