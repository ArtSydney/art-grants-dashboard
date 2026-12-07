/* ArtSydney · Open calls. Loads data.json and shows open calls as a deadline
   timeline (default), a list, or a calendar. Filters apply to all three. */

const CATS = ["Prize","Grant","Residency","Commission","Fellowship","Scholarship","Award","Other"];
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
               (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const SOON_DAYS = 7;
const PER_BUCKET = 8;
const BATCH = 24;
const CAL_GRID_QUERY = "(min-width:700px)";
const FALLBACK_DISCIPLINES = ["Painting","Drawing","Sculpture","Photography","Printmaking",
  "Ceramics","Textiles","Illustration","Digital/New Media","Installation","Mixed Media"];
let WILDCARDS = ["Visual Arts","Multidisciplinary"];

// Dates are Sydney dates whatever the viewer's timezone.
function sydneyToday(){
  const p = new Intl.DateTimeFormat("en-CA", {timeZone:"Australia/Sydney", year:"numeric", month:"2-digit", day:"2-digit"})
    .formatToParts(new Date()).reduce((a, x) => (a[x.type] = x.value, a), {});
  return p.year + "-" + p.month + "-" + p.day;
}
const TODAY = sydneyToday();

const state = {
  items:[], filtered:[], rendered:0, view:"timeline",
  search:"", location:"all", sort:"deadline",
  quick:new Set(), datedOnly:false, showClosed:false,
  cats:new Set(), forms:new Set(), expanded:new Set(),
};
const $ = (s) => document.querySelector(s);

init();

async function init(){
  wire();
  let disciplines = FALLBACK_DISCIPLINES;
  try{
    const res = await fetch("data.json");
    if(!res.ok) throw new Error(res.status);
    const data = await res.json();
    state.items = data.items || [];
    if(Array.isArray(data.disciplines) && data.disciplines.length) disciplines = data.disciplines;
    if(Array.isArray(data.wildcards)) WILDCARDS = data.wildcards;
    if(data.generated){
      const stamp = new Date(data.generated).toLocaleString("en-AU", {timeZone:"Australia/Sydney", weekday:"short", day:"numeric", month:"short", hour:"numeric", minute:"2-digit"});
      $("#foot-updated").textContent = "Updated " + stamp;
    }
  }catch(e){
    $("#meta").textContent = "Couldn't load the latest listings. Reload, or try again shortly.";
  }
  buildCategoryChips();
  buildChips("#discipline-chips", disciplines, state.forms);
  const v = location.hash.replace("#", "");
  setView(["list", "calendar"].includes(v) ? v : "timeline");
}

/* ── dates ─────────────────────────────────────────────────────────────── */
function daysLeft(s){
  if(!s) return null;
  const d = new Date(s + "T00:00:00"), t = new Date(TODAY + "T00:00:00");
  return isNaN(d) ? null : Math.round((d - t) / 86400000);
}
function fmt(s, o){ const d = new Date(s + "T00:00:00"); return isNaN(d) ? "" : d.toLocaleDateString("en-AU", o || {day:"numeric", month:"short"}); }
function whenText(item){
  const n = daysLeft(item.deadline);
  if(n === null) return {text:"No deadline listed", soon:false};
  const date = fmt(item.deadline, {weekday:"short", day:"numeric", month:"short"});
  if(n < 0) return {text:"Closed " + date, soon:false};
  if(n === 0) return {text:"Closes today", soon:true};
  if(n === 1) return {text:"Closes tomorrow · " + date, soon:true};
  return {text:date + " · " + n + " days left", soon:n <= SOON_DAYS};
}
function addDays(s, n){
  const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n);
  return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
}

/* ── filtering ─────────────────────────────────────────────────────────── */
function isClosed(item){
  if(item.status === "closed") return true;
  const n = daysLeft(item.deadline);
  return n !== null && n < 0;
}
const isFree = (i) => String(i.entry_fee || "").toLowerCase() === "free";
function matchesForms(item){
  if(!state.forms.size) return true;
  const forms = item.art_forms || [];
  if(forms.some((f) => WILDCARDS.includes(f))) return true;
  return forms.some((f) => state.forms.has(f));
}
function catOf(item){ return CATS.includes(item.category) ? item.category : "Other"; }
function passes(item){
  if(state.showClosed ? !isClosed(item) : isClosed(item)) return false;
  if(state.cats.size && !state.cats.has(catOf(item))) return false;
  if(!matchesForms(item)) return false;
  if(state.location !== "all" && item.location_scope !== state.location) return false;
  if(state.quick.has("eligible") && item.au_eligibility !== "eligible") return false;
  if(state.quick.has("free") && !isFree(item)) return false;
  if(state.quick.has("money") && !item.amount) return false;
  if(state.quick.has("soon")){ const n = daysLeft(item.deadline); if(n === null || n < 0 || n > SOON_DAYS) return false; }
  if(state.datedOnly && !item.deadline) return false;
  if(state.search){
    const hay = (item.title + " " + item.source + " " + (item.description || item.summary || "")).toLowerCase();
    if(!hay.includes(state.search)) return false;
  }
  return true;
}
function amountValue(item){
  const m = String(item.amount || "").replace(/,/g, "").match(/\d+/g);
  return m ? Math.max.apply(null, m.map(Number)) : -1;
}
function sortItems(list){
  const s = state.view === "list" ? state.sort : "deadline";
  return list.slice().sort((a,b) => {
    if(s === "newest") return String(b.first_seen || "").localeCompare(String(a.first_seen || ""));
    if(s === "amount") return amountValue(b) - amountValue(a);
    if(s === "title")  return String(a.title || "").localeCompare(String(b.title || ""));
    const r = (a.deadline || "9999-12-31").localeCompare(b.deadline || "9999-12-31");
    return r || amountValue(b) - amountValue(a);
  });
}

/* ── render ────────────────────────────────────────────────────────────── */
function render(){
  state.filtered = sortItems(state.items.filter(passes));
  const n = state.filtered.length;
  const open = state.items.filter((i) => !isClosed(i)).length;
  $("#headline").textContent = open + " open calls";
  $("#result-count").textContent = n === open && !state.showClosed ? "" :
    n + (n === 1 ? " matches" : " match") + " your filters";
  $("#empty").hidden = n > 0;
  updateFilterCount();
  if(state.view === "timeline") renderTimeline();
  if(state.view === "list") renderList();
  if(state.view === "calendar") renderCalendar();
}

function tagsHtml(item){
  let t = "";
  if(item.amount) t += '<span class="tag money">' + esc(item.amount) + "</span>";
  t += '<span class="tag">' + esc(catOf(item)) + "</span>";
  if(isFree(item)) t += '<span class="tag free">Free entry</span>';
  if(item.au_eligibility === "unclear") t += '<span class="tag unclear">Check eligibility</span>';
  return '<div class="tags">' + t + "</div>";
}
function callCard(item, full){
  const w = whenText(item);
  const el = document.createElement("article");
  el.className = "call as-card";
  const title = item.link
    ? '<a href="' + safeLink(item.link) + '" target="_blank" rel="noopener">' + esc(item.title) + "</a>"
    : esc(item.title);
  const desc = full ? blurb(item) : "";
  const forms = full ? (item.art_forms || []).filter((f) => !WILDCARDS.includes(f)).slice(0, 3) : [];
  el.innerHTML =
    '<div class="call-when' + (w.soon ? " soon" : "") + '">' + esc(w.text) + "</div>" +
    "<h3>" + title + "</h3>" +
    '<div class="src">' + esc(item.source || "") + (forms.length ? " · " + esc(forms.join(", ")) : "") + "</div>" +
    (desc ? '<p class="desc">' + esc(desc) + "</p>" : "") +
    tagsHtml(item) +
    (full && item.deadline && !isClosed(item) ?
      '<div class="call-foot"><details class="cal-menu"><summary class="as-btn small">Add deadline to calendar</summary><div class="cal-menu-list">' +
      '<a href="' + buildGoogleCalUrl(item) + '"' + (IS_IOS ? "" : ' target="_blank" rel="noopener"') + ">Google Calendar</a>" +
      '<button type="button" data-ics>Apple or Outlook (.ics)</button></div></details>' +
      (item.link ? '<a class="as-btn small" href="' + safeLink(item.link) + '" target="_blank" rel="noopener">Open listing</a>' : "") +
      "</div>" : "");
  const ics = el.querySelector("[data-ics]");
  if(ics) ics.addEventListener("click", () => { downloadSingleIcs(item); ics.closest("details").open = false; });
  return el;
}
document.addEventListener("click", (e) => {
  document.querySelectorAll("details.cal-menu[open]").forEach((d) => { if(!d.contains(e.target)) d.open = false; });
});
function blurb(item){
  if(item.description) return item.description;
  const s = String(item.summary || "").trim();
  return s.length <= 180 ? s : s.slice(0, 180).replace(/\s+\S*$/, "") + "…";
}

// Buckets: this week, next week, the rest of this month, each later month,
// then listings with no deadline.
function buckets(){
  const out = [];
  const add = (key, title, sub, cls) => { const b = {key, title, sub, cls, items:[]}; out.push(b); return b; };
  const now = add("now", "This week", fmt(TODAY) + " – " + fmt(addDays(TODAY, 6)), "now");
  const next = add("next", "Next week", fmt(addDays(TODAY, 7)) + " – " + fmt(addDays(TODAY, 13)), "next");
  const months = {};
  const undated = {key:"none", title:"No deadline listed", sub:"Rolling or unconfirmed", cls:"", items:[]};
  const thisMonth = TODAY.slice(0, 7), thisYear = TODAY.slice(0, 4);
  state.filtered.forEach((i) => {
    const n = daysLeft(i.deadline);
    if(n === null){ undated.items.push(i); return; }
    if(n < 0){ (months.closed = months.closed || {key:"closed", title:"Closed", sub:"", cls:"", items:[]}).items.push(i); return; }
    if(n <= 6){ now.items.push(i); return; }
    if(n <= 13){ next.items.push(i); return; }
    const m = i.deadline.slice(0, 7);
    if(!months[m]){
      const d = new Date(m + "-01T00:00:00");
      const name = d.toLocaleDateString("en-AU", {month:"long"}) + (m.slice(0, 4) !== thisYear ? " " + m.slice(0, 4) : "");
      months[m] = {key:m, title:m === thisMonth ? "Later in " + name : name, sub:"", cls:"", items:[]};
    }
    months[m].items.push(i);
  });
  Object.keys(months).sort().forEach((k) => { if(k !== "closed") out.push(months[k]); });
  if(months.closed) out.unshift(months.closed);
  if(undated.items.length) out.push(undated);
  return out.filter((b) => b.items.length || b.key === "now");
}
function renderTimeline(){
  const box = $("#timeline");
  box.innerHTML = "";
  if(!state.filtered.length) return;
  buckets().forEach((b) => {
    const sec = document.createElement("section");
    sec.className = "bucket " + b.cls;
    sec.setAttribute("aria-label", b.title);
    const count = b.items.length;
    sec.innerHTML = '<div class="bucket-head"><h2>' + esc(b.title) + "</h2><span>" +
      (b.sub ? esc(b.sub) + " · " : "") + count + (count === 1 ? " call" : " calls") + "</span></div>";
    if(!count) sec.insertAdjacentHTML("beforeend", '<p class="fsub" style="margin:4px 2px">Nothing closes this week.</p>');
    const show = state.expanded.has(b.key) ? b.items : b.items.slice(0, PER_BUCKET);
    show.forEach((i) => sec.appendChild(callCard(i, false)));
    if(count > show.length){
      const more = document.createElement("button");
      more.type = "button"; more.className = "bucket-more";
      more.textContent = "Show " + (count - show.length) + " more";
      more.addEventListener("click", () => { state.expanded.add(b.key); renderTimeline(); });
      sec.appendChild(more);
    }
    box.appendChild(sec);
  });
}

function renderList(){
  state.rendered = 0;
  $("#grid").innerHTML = "";
  renderMore();
}
function renderMore(){
  const slice = state.filtered.slice(state.rendered, state.rendered + BATCH);
  const frag = document.createDocumentFragment();
  slice.forEach((i) => frag.appendChild(callCard(i, true)));
  $("#grid").appendChild(frag);
  state.rendered += slice.length;
}
new IntersectionObserver((e) => {
  if(e[0].isIntersecting && state.view === "list" && state.rendered < state.filtered.length) renderMore();
}, {rootMargin:"800px"}).observe($("#sentinel"));

function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function safeLink(url){
  try{ const u = new URL(url); return (u.protocol === "https:" || u.protocol === "http:") ? esc(url) : "#"; }
  catch(e){ return "#"; }
}

/* ── controls ──────────────────────────────────────────────────────────── */
function buildCategoryChips(){
  const box = $("#category-chips"); box.innerHTML = "";
  const counts = {};
  state.items.filter((i) => !isClosed(i)).forEach((i) => { counts[catOf(i)] = (counts[catOf(i)] || 0) + 1; });
  CATS.filter((c) => counts[c]).forEach((c) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "as-chip";
    b.innerHTML = esc(c) + '<span class="n">' + counts[c] + "</span>";
    b.setAttribute("aria-pressed", state.cats.has(c));
    b.addEventListener("click", () => {
      state.cats.has(c) ? state.cats.delete(c) : state.cats.add(c);
      b.setAttribute("aria-pressed", state.cats.has(c)); render();
    });
    box.appendChild(b);
  });
}
function buildChips(sel, labels, set){
  const box = $(sel); box.innerHTML = "";
  labels.forEach((label) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "as-chip"; b.textContent = label;
    b.setAttribute("aria-pressed", set.has(label));
    b.addEventListener("click", () => {
      set.has(label) ? set.delete(label) : set.add(label);
      b.setAttribute("aria-pressed", set.has(label)); render();
    });
    box.appendChild(b);
  });
}
function updateFilterCount(){
  const n = state.forms.size + (state.location !== "all" ? 1 : 0) + (state.datedOnly ? 1 : 0) + (state.showClosed ? 1 : 0);
  const b = $("#filter-count"); b.hidden = n === 0; b.textContent = n;
  $("#sheet-apply").textContent = "Show " + state.filtered.length + " result" + (state.filtered.length === 1 ? "" : "s");
}
function clearAll(){
  state.cats.clear(); state.forms.clear(); state.quick.clear(); state.expanded.clear();
  state.location = "all"; state.datedOnly = false; state.showClosed = false; state.search = "";
  $("#search").value = ""; $("#location").value = "all"; $("#dated-only").checked = false; $("#show-closed").checked = false;
  document.querySelectorAll("[data-quick]").forEach((b) => b.setAttribute("aria-pressed", "false"));
  buildCategoryChips();
  document.querySelectorAll("#discipline-chips .as-chip").forEach((b) => b.setAttribute("aria-pressed", "false"));
  render();
}

let searchTimer, lastFocus = null;
function wire(){
  $("#search").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    const v = e.target.value.toLowerCase().trim();
    searchTimer = setTimeout(() => { state.search = v; render(); }, 140);
  });
  $("#sort").addEventListener("change", (e) => { state.sort = e.target.value; render(); });
  $("#location").addEventListener("change", (e) => { state.location = e.target.value; render(); });
  $("#dated-only").addEventListener("change", (e) => { state.datedOnly = e.target.checked; render(); });
  $("#show-closed").addEventListener("change", (e) => { state.showClosed = e.target.checked; render(); });
  document.querySelectorAll("[data-quick]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.quick;
    state.quick.has(k) ? state.quick.delete(k) : state.quick.add(k);
    b.setAttribute("aria-pressed", state.quick.has(k)); render();
  }));
  document.querySelectorAll(".view-btn").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
  $("#open-filters").addEventListener("click", () => {
    lastFocus = document.activeElement; updateFilterCount();
    $("#sheet-backdrop").hidden = false; $("#sheet").hidden = false; document.body.style.overflow = "hidden"; $("#sheet-close").focus();
  });
  const closeSheet = () => { $("#sheet").hidden = true; $("#sheet-backdrop").hidden = true; document.body.style.overflow = ""; if(lastFocus) lastFocus.focus(); };
  $("#sheet-close").addEventListener("click", closeSheet);
  $("#sheet-apply").addEventListener("click", closeSheet);
  $("#sheet-backdrop").addEventListener("click", closeSheet);
  $("#sheet-clear").addEventListener("click", clearAll);
  $("#empty-clear").addEventListener("click", clearAll);
  $("#cal-popup-close").addEventListener("click", closePopup);
  $("#popup-backdrop").addEventListener("click", closePopup);
  $("#cal-prev").addEventListener("click", () => stepMonth(-1));
  $("#cal-next").addEventListener("click", () => stepMonth(1));
  document.addEventListener("keydown", (e) => {
    if(e.key !== "Escape") return;
    if(!$("#sheet").hidden) closeSheet();
    if(!$("#cal-overlay").hidden) closePopup();
  });
  const toTop = $("#to-top");
  toTop.addEventListener("click", () => window.scrollTo({top:0, behavior:"smooth"}));
  window.addEventListener("scroll", () => { toTop.hidden = window.scrollY < 900; }, {passive:true});
  matchMedia(CAL_GRID_QUERY).addEventListener("change", () => { if(state.view === "calendar") renderCalendar(); });
}
function setView(v){
  state.view = v;
  document.querySelectorAll(".view-btn").forEach((b) => b.setAttribute("aria-selected", b.dataset.view === v));
  $("#panel-timeline").hidden = v !== "timeline";
  $("#panel-list").hidden = v !== "list";
  $("#panel-calendar").hidden = v !== "calendar";
  $("#sort-wrap").hidden = v !== "list";
  history.replaceState(null, "", v === "timeline" ? location.pathname + location.search : "#" + v);
  render();
}

/* ── calendar ──────────────────────────────────────────────────────────── */
const calState = {year:Number(TODAY.slice(0, 4)), month:Number(TODAY.slice(5, 7)) - 1};
const DOW = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
function stepMonth(d){
  calState.month += d;
  if(calState.month < 0){ calState.month = 11; calState.year--; }
  if(calState.month > 11){ calState.month = 0; calState.year++; }
  renderCalendar();
}
function ymd(d){ return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0"); }
function deadlineIndex(){
  const idx = {};
  state.filtered.forEach((i) => { if(i.deadline) (idx[i.deadline] = idx[i.deadline] || []).push(i); });
  return idx;
}
function renderCalendar(){
  const wide = matchMedia(CAL_GRID_QUERY).matches;
  $("#cal-toolbar").hidden = !wide;
  wide ? renderMonthGrid() : renderAgenda();
}
function renderMonthGrid(){
  const idx = deadlineIndex();
  const first = new Date(calState.year, calState.month, 1);
  $("#cal-month-label").textContent = first.toLocaleDateString("en-AU", {month:"long", year:"numeric"});
  const startDow = (first.getDay() + 6) % 7;
  const days = new Date(calState.year, calState.month + 1, 0).getDate();
  let html = '<div class="cal-grid">';
  DOW.forEach((d) => { html += '<div class="cal-dow">' + d + "</div>"; });
  const cells = Math.ceil((startDow + days) / 7) * 7;
  for(let i = 0; i < cells; i++){
    const num = i - startDow + 1;
    const d = new Date(calState.year, calState.month, num);
    const key = ymd(d), evs = idx[key] || [];
    html += '<div class="cal-cell' + (num >= 1 && num <= days ? "" : " other-month") + (key === TODAY ? " today" : "") +
      (evs.length ? " has-events" : "") + '" data-date="' + key + '"' +
      (evs.length ? ' tabindex="0" role="button" aria-label="' + esc(fmt(key, {weekday:"long", day:"numeric", month:"long"}) + ", " + evs.length + " deadlines") + '"' : "") +
      '><div class="cal-day-num">' + d.getDate() + "</div>";
    evs.slice(0, 3).forEach((e) => { html += '<span class="cal-dot open">' + esc(e.title) + "</span>"; });
    if(evs.length > 3) html += '<span class="cal-more">+' + (evs.length - 3) + " more</span>";
    html += "</div>";
  }
  $("#cal-body").innerHTML = html + "</div>";
  $("#cal-body").querySelectorAll(".cal-cell.has-events").forEach((c) => {
    const open = () => openPopup(c.dataset.date, idx[c.dataset.date]);
    c.addEventListener("click", open);
    c.addEventListener("keydown", (e) => { if(e.key === "Enter" || e.key === " "){ e.preventDefault(); open(); } });
  });
}
function renderAgenda(){
  const idx = deadlineIndex();
  const dates = Object.keys(idx).filter((d) => d >= TODAY).sort();
  if(!dates.length){ $("#cal-body").innerHTML = '<div class="empty"><p>No dated deadlines match your filters.</p></div>'; return; }
  const box = document.createElement("div"); box.className = "cal-agenda";
  dates.forEach((key) => {
    const head = document.createElement("div"); head.className = "agenda-head";
    head.innerHTML = "<span>" + esc(fmt(key, {weekday:"short", day:"numeric", month:"short"})) + '</span><span class="agenda-n">' + idx[key].length + "</span>";
    box.appendChild(head);
    idx[key].forEach((i) => box.appendChild(callCard(i, true)));
  });
  $("#cal-body").innerHTML = ""; $("#cal-body").appendChild(box);
}
function openPopup(key, items){
  lastFocus = document.activeElement;
  $("#cal-popup-title").textContent = fmt(key, {weekday:"long", day:"numeric", month:"long"});
  const body = $("#cal-popup-body"); body.innerHTML = "";
  items.forEach((i) => body.appendChild(callCard(i, true)));
  $("#cal-overlay").hidden = false; document.body.style.overflow = "hidden";
  $("#cal-popup-close").focus();
}
function closePopup(){ $("#cal-overlay").hidden = true; document.body.style.overflow = ""; if(lastFocus) lastFocus.focus(); }

/* ── calendar export ───────────────────────────────────────────────────── */
function icsEscape(s){ return String(s || "").replace(/\\/g,"\\\\").replace(/;/g,"\\;").replace(/,/g,"\\,").replace(/\n/g,"\\n"); }
function slugify(s){ return String(s).toLowerCase().replace(/[^a-z0-9]+/g,"-").slice(0,50); }
// Built by hand: percent-encoding the slash in dates= hangs Google Calendar.
function buildGoogleCalUrl(item){
  const date = String(item.deadline || "").replace(/-/g, "");
  const next = addDays(item.deadline, 1).replace(/-/g, "");
  const details = [item.source, item.category, item.amount, item.link].filter(Boolean).join(" | ");
  const base = IS_IOS ? "comgooglecalendar://calendar/render?action=TEMPLATE" : "https://calendar.google.com/calendar/render?action=TEMPLATE";
  return base + "&text=" + encodeURIComponent("Deadline: " + item.title) + "&dates=" + date + "/" + next +
    "&details=" + encodeURIComponent(details) + (item.link ? "&location=" + encodeURIComponent(item.link) : "");
}
function buildIcs(item){
  const stamp = new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  return ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//ArtSydney//Open calls//EN","CALSCALE:GREGORIAN","METHOD:PUBLISH","BEGIN:VEVENT",
    "UID:opencalls-" + (item.id || slugify(item.title)) + "@artsydney", "DTSTAMP:" + stamp,
    "DTSTART;VALUE=DATE:" + item.deadline.replace(/-/g, ""), "DTEND;VALUE=DATE:" + addDays(item.deadline, 1).replace(/-/g, ""),
    "SUMMARY:" + icsEscape("Deadline: " + item.title),
    "DESCRIPTION:" + icsEscape([item.source, item.category, item.amount, item.link].filter(Boolean).join(" | ")),
    item.link ? "URL:" + item.link : null,
    "BEGIN:VALARM","TRIGGER:-P7D","ACTION:DISPLAY","DESCRIPTION:" + icsEscape("Deadline in 7 days: " + item.title),"END:VALARM",
    "END:VEVENT","END:VCALENDAR"].filter(Boolean).join("\r\n");
}
function downloadSingleIcs(item){
  const url = URL.createObjectURL(new Blob([buildIcs(item)], {type:"text/calendar;charset=utf-8"}));
  if(IS_IOS){ window.location.href = url; }
  else{ const a = document.createElement("a"); a.href = url; a.download = item.deadline + "-" + slugify(item.title) + ".ics"; a.click(); }
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
