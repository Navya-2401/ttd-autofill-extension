const MAX = 10;
let people = [];
let editIndex = -1; // -1 = adding a new person
let pageRows = null; // number of pilgrim rows on the page, null if unknown

const $ = (id) => document.getElementById(id);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function setStatus(text, bad) {
  const s = $("status");
  s.className = bad ? "bad" : "";
  s.textContent = text;
}

function persist(cb) {
  chrome.storage.local.set({ people }, cb);
}

function load() {
  chrome.storage.local.get({ people: null }, (d) => {
    if (d.people) {
      people = d.people;
      start();
      return;
    }
    // One-time import of the old single-person details, if any
    chrome.storage.sync.get({ fname: "", age: "", idProofNumber: "" }, (old) => {
      people = old.fname ? [{ fname: old.fname, age: old.age, idProofNumber: old.idProofNumber }] : [];
      persist(start);
    });
  });
}

function start() {
  render();
  if (!people.length) showForm(-1);
}

const maskId = (n) => (n && n.length > 4 ? "•••• " + n.slice(-4) : n || "");

function move(i, delta) {
  const j = i + delta;
  if (j < 0 || j >= people.length) return;
  [people[i], people[j]] = [people[j], people[i]];
  persist(render);
}

function render() {
  const list = $("list");
  list.textContent = "";

  people.forEach((p, i) => {
    const row = el("div", "person");

    const mv = el("div", "mv");
    const up = el("button", "", "▲");
    up.title = "Move up (higher priority)";
    up.disabled = i === 0;
    up.addEventListener("click", () => move(i, -1));
    const down = el("button", "", "▼");
    down.title = "Move down";
    down.disabled = i === people.length - 1;
    down.addEventListener("click", () => move(i, 1));
    mv.append(up, down);

    const badge = el("div", "badge", String(i + 1));
    if (pageRows !== null && i >= pageRows) {
      badge.classList.add("beyond");
      badge.title = "The page has no pilgrim row for this person";
    }

    const info = el("div", "info");
    info.append(el("div", "nm", p.fname));
    const sub = [p.age ? `${p.age} yrs` : "", p.gender || "", maskId(p.idProofNumber)].filter(Boolean).join(" · ");
    info.append(el("div", "sub", sub || "No other details"));

    const act = el("div", "act");
    const go = el("button", "go", "Fill");
    go.title = `Fill only ${p.fname} into pilgrim row ${i + 1}`;
    go.addEventListener("click", () => fillOne(i));
    const edit = el("button", "", "✎");
    edit.title = "Edit";
    edit.addEventListener("click", () => showForm(i));
    const del = el("button", "del", "✕");
    del.title = "Delete";
    del.addEventListener("click", () => {
      if (!confirm(`Delete ${p.fname}?`)) return;
      people.splice(i, 1);
      persist(() => { render(); if (!people.length) showForm(-1); });
    });
    act.append(go, edit, del);

    row.append(mv, badge, info, act);
    list.append(row);
  });

  const full = people.length >= MAX;
  $("count").textContent = `${people.length} / ${MAX}`;
  $("empty").style.display = people.length ? "none" : "block";
  $("add").style.display = full ? "none" : "block";
  $("full").style.display = full ? "block" : "none";
  updateFillAll();
}

function updateFillAll() {
  const btn = $("fillAll");
  const info = $("rowsInfo");
  const n = people.length;

  btn.disabled = n === 0;
  btn.textContent = n ? `Fill all ${n} ${n === 1 ? "pilgrim" : "pilgrims"}` : "Fill all pilgrims";
  info.className = "";

  if (pageRows === null) {
    info.textContent = n ? "Open the booking page and refresh it if this button does nothing." : "Add at least one pilgrim first.";
  } else if (pageRows === 0) {
    info.textContent = "No pilgrim form found on this page.";
    info.className = "warn";
  } else if (n > pageRows) {
    info.textContent = `This page has ${pageRows} pilgrim rows, so only the first ${pageRows} will be filled.`;
    info.className = "warn";
  } else {
    info.textContent = `This page has ${pageRows} pilgrim rows.`;
  }
}

function showForm(index) {
  editIndex = index;
  const p = index >= 0 ? people[index] : { fname: "", age: "", gender: "", photoIdType: "Aadhaar Card", idProofNumber: "" };
  $("fname").value = p.fname;
  $("age").value = p.age;
  $("gender").value = p.gender || "";
  $("photoIdType").value = p.photoIdType || "Aadhaar Card";
  $("idProofNumber").value = p.idProofNumber;
  $("formTitle").textContent = index >= 0 ? "Edit pilgrim" : "Add pilgrim";
  $("formError").textContent = "";
  $("cancelBtn").style.display = people.length ? "block" : "none";
  $("listView").style.display = "none";
  $("form").style.display = "block";
  setStatus("");
  $("fname").focus();
}

function hideForm() {
  $("form").style.display = "none";
  $("listView").style.display = "block";
  render();
}

$("add").addEventListener("click", () => showForm(-1));
$("cancelBtn").addEventListener("click", hideForm);

$("saveBtn").addEventListener("click", () => {
  const person = {
    fname: $("fname").value.trim(),
    age: $("age").value.trim(),
    gender: $("gender").value,
    photoIdType: $("photoIdType").value.trim(),
    idProofNumber: $("idProofNumber").value.replace(/[\s-]+/g, ""),
  };
  if (!person.fname) {
    $("formError").textContent = "Please enter a name.";
    return;
  }
  if (/aadhaar/i.test(person.photoIdType) && person.idProofNumber && !/^\d{12}$/.test(person.idProofNumber)) {
    $("formError").textContent = "An Aadhaar number has 12 digits.";
    return;
  }
  if (editIndex >= 0) people[editIndex] = person;
  else if (people.length < MAX) people.push(person);
  persist(hideForm);
});

function fillOne(index) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    chrome.runtime.sendMessage({ type: "AUTOFILL", tabId: tabs[0].id, index }, (resp) => {
      if (chrome.runtime.lastError || !resp || !resp.ok) {
        setStatus("Could not start. Refresh the page and try again.", true);
      } else {
        setStatus(`Filling ${resp.name} into pilgrim ${resp.row + 1}...`);
      }
    });
  });
}

$("fillAll").addEventListener("click", () => {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    chrome.runtime.sendMessage({ type: "AUTOFILL_ALL", tabId: tabs[0].id }, (resp) => {
      if (chrome.runtime.lastError || !resp || !resp.ok) {
        setStatus("Could not start. Refresh the page and try again.", true);
      } else {
        const n = pageRows ? Math.min(resp.count, pageRows) : resp.count;
        setStatus(`Filling ${n} ${n === 1 ? "pilgrim" : "pilgrims"}... watch the icon badge.`);
      }
    });
  });
});

function detectRows() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs[0]) return;
    chrome.tabs.sendMessage(tabs[0].id, { type: "COUNT_ROWS" }, (resp) => {
      if (chrome.runtime.lastError || !resp) return; // page not ready / not refreshed
      pageRows = resp.rows;
      render();
    });
  });
}

load();
detectRows();
