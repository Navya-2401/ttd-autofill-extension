// My Autofill - background.js (v7, fast batch fill)
// Uses Chrome DevTools Protocol input events, which are trusted (identical to real
// keyboard/mouse input), so the site's form state updates.
// The form has several pilgrim rows that share the same field names, so every field
// is looked up by (name, row index).
//
// Speed: instead of finishing one pilgrim at a time, the fill runs in phases across
// ALL pilgrims (names+ages -> genders -> ID types -> ID numbers). All waiting happens
// inside the page (polling every 30 ms), so there are no fixed pauses.

let busy = false;
let runId = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const js = (v) => JSON.stringify(v);
const cdp = (tabId, method, params = {}) => chrome.debugger.sendCommand({ tabId }, method, params);

// JS expression (as a string) for the input `name` in pilgrim row `row`
const fieldJs = (name, row) => `document.querySelectorAll('input[name="${name}"]')[${row}]`;

function setBadge(text, color) {
  chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setBadgeText({ text });
}

// Runs an expression in the page (awaits promises) and returns its value
async function evalv(tabId, expression) {
  const r = await cdp(tabId, "Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  return r && r.result ? r.result.value : undefined;
}

// Real mouse click at viewport coordinates
async function clickAt(tabId, x, y) {
  await cdp(tabId, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await cdp(tabId, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await cdp(tabId, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}

// Waits (inside the page) until the field exists and is enabled, then scrolls it into view
function waitReady(tabId, name, row, needEditable, timeout) {
  const f = fieldJs(name, row);
  return evalv(
    tabId,
    `new Promise((res) => {
      const t0 = Date.now();
      (function chk() {
        const e = ${f};
        if (e && !e.disabled && ${needEditable ? "!e.readOnly" : "true"}) {
          e.scrollIntoView({ block: 'center', behavior: 'instant' });
          return res(true);
        }
        if (Date.now() - t0 > ${timeout}) return res(false);
        setTimeout(chk, 30);
      })();
    })`
  );
}

async function typeField(tabId, name, row, text, timeout) {
  if (!(await waitReady(tabId, name, row, true, timeout))) return false;
  await evalv(tabId, `(() => { const e = ${fieldJs(name, row)}; e.focus(); e.select(); return true; })()`);
  await cdp(tabId, "Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
  await cdp(tabId, "Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
  await cdp(tabId, "Input.insertText", { text });
  return true;
}

// Polls (inside the page) for the visible option with this text near this row's dropdown
function findOptionExpr(name, row, text) {
  return `new Promise((res) => {
    const t0 = Date.now();
    const find = () => {
      const input = ${fieldJs(name, row)};
      if (!input) return null;
      const want = ${js(text)}.trim().toLowerCase();
      const visible = (n) => {
        const r = n.getBoundingClientRect(); const s = getComputedStyle(n);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
      };
      const scopes = [input.parentElement, input.parentElement.parentElement, document.body];
      for (const scope of scopes) {
        const leaves = [...scope.querySelectorAll('*')].filter((n) =>
          n !== input && !['LABEL', 'SUP', 'IMG', 'SCRIPT', 'STYLE'].includes(n.tagName) &&
          n.children.length === 0 && n.textContent.trim() && visible(n));
        const m = leaves.find((n) => n.textContent.trim().toLowerCase() === want) ||
                  leaves.find((n) => n.textContent.trim().toLowerCase().startsWith(want));
        if (m) {
          m.scrollIntoView({ block: 'nearest', behavior: 'instant' });
          const r = m.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
      }
      return null;
    };
    (function chk() {
      const r = find();
      if (r) return res(r);
      if (Date.now() - t0 > 1500) return res(null);
      setTimeout(chk, 30);
    })();
  })`;
}

// Opens a custom dropdown with a real click and clicks the option with the given text
async function selectDropdown(tabId, name, row, text) {
  const f = fieldJs(name, row);
  if (!(await waitReady(tabId, name, row, false, 3000))) return false;

  const cur = await evalv(tabId, `${f}.value`);
  if (cur && cur.trim().toLowerCase() === text.trim().toLowerCase()) return true;

  const c = await evalv(
    tabId,
    `(() => { const r = ${f}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`
  );
  if (!c) return false;
  await clickAt(tabId, c.x, c.y);

  const opt = await evalv(tabId, findOptionExpr(name, row, text));
  if (!opt) {
    const html = await evalv(tabId, `${f}.parentElement.lastElementChild.outerHTML`);
    console.warn(`[Autofill] row ${row + 1} ${name}: option "${text}" not found. List HTML:`, html);
    return false;
  }
  await clickAt(tabId, opt.x, opt.y);
  await sleep(50); // let the site close the list and store the choice
  return true;
}

// Runs fn for each job; one failing row never stops the others
async function eachJob(jobs, myId, label, fn) {
  for (const j of jobs) {
    if (myId !== runId) return false;
    try {
      await fn(j);
    } catch (e) {
      console.warn(`[Autofill] row ${j.row + 1} ${label} failed:`, e);
    }
  }
  return true;
}

const norm = (s) => String(s || "").trim().toLowerCase();
const digits = (s) => String(s || "").replace(/[\s-]/g, "");

// Reads every filled row back from the page and lists what did not stick
async function verify(tabId, jobs) {
  const rows = await evalv(
    tabId,
    `(() => {
      const g = (n, i) => { const e = document.querySelectorAll('input[name="' + n + '"]')[i]; return e ? e.value : null; };
      return ${js(jobs.map((j) => j.row))}.map((i) => ({
        fname: g('fname', i), age: g('age', i), gender: g('gender', i),
        photoIdType: g('photoIdType', i), idProofNumber: g('idProofNumber', i),
      }));
    })()`
  );
  const failed = [];
  jobs.forEach((j, k) => {
    const p = j.person;
    const v = (rows && rows[k]) || {};
    const bad = [];
    if (p.fname && norm(v.fname) !== norm(p.fname)) bad.push("name");
    if (p.age && String(v.age || "").trim() !== String(p.age).trim()) bad.push("age");
    if (p.gender && norm(v.gender) !== norm(p.gender)) bad.push("gender");
    if (p.photoIdType && norm(v.photoIdType) !== norm(p.photoIdType)) bad.push("ID type");
    if (p.idProofNumber && digits(v.idProofNumber) !== digits(p.idProofNumber)) bad.push("ID number");
    if (bad.length) failed.push({ row: j.row + 1, name: p.fname, fields: bad });
  });
  return failed;
}

// Fills all jobs ({ person, row }) phase by phase
async function fillJobs(tabId, jobs, myId) {
  const t0 = Date.now();

  await eachJob(jobs, myId, "name/age", async (j) => {
    if (j.person.fname) await typeField(tabId, "fname", j.row, j.person.fname, 3000);
    if (j.person.age) await typeField(tabId, "age", j.row, String(j.person.age), 3000);
  });
  await eachJob(jobs, myId, "gender", async (j) => {
    if (j.person.gender) await selectDropdown(tabId, "gender", j.row, j.person.gender);
  });
  await eachJob(jobs, myId, "ID type", async (j) => {
    if (j.person.photoIdType) await selectDropdown(tabId, "photoIdType", j.row, j.person.photoIdType);
  });
  await eachJob(jobs, myId, "ID number", async (j) => {
    // Photo ID Number unlocks right after the ID type is chosen
    if (j.person.idProofNumber) await typeField(tabId, "idProofNumber", j.row, j.person.idProofNumber, 4000);
  });

  // Leave the last field so the site validates it
  await evalv(tabId, `document.activeElement && document.activeElement.blur(); true`);
  await sleep(100);

  const failed = await verify(tabId, jobs);
  console.log(`[Autofill] done in ${((Date.now() - t0) / 1000).toFixed(1)}s, ${jobs.length - failed.length}/${jobs.length} rows complete`);
  failed.forEach((f) => console.warn(`[Autofill] pilgrim ${f.row} (${f.name}) did not fill: ${f.fields.join(", ")}`));
  return { total: jobs.length, failed };
}

// One run at a time; attaches the debugger, shows a badge, always cleans up
async function withSession(tabId, work) {
  const myId = ++runId;
  while (busy) await sleep(50); // a previous run notices the new id and exits
  if (myId !== runId) return;

  busy = true;
  setBadge("...", "#2563eb");

  let attached = false;
  try {
    try {
      await chrome.debugger.attach({ tabId }, "1.3");
      attached = true;
    } catch (e) {
      if (!/already attached/i.test(String(e.message))) throw e;
    }

    const result = await work(myId);

    if (myId === runId) {
      if (result && result.failed && result.failed.length) {
        setBadge(String(result.failed.length) + "!", "#d97706");
        setTimeout(() => { if (!busy) chrome.action.setBadgeText({ text: "" }); }, 8000);
      } else {
        setBadge("OK", "#16a34a");
        setTimeout(() => { if (!busy) chrome.action.setBadgeText({ text: "" }); }, 3000);
      }
    }
  } catch (e) {
    console.error("[Autofill] error:", e);
    setBadge("ERR", "#dc2626");
    setTimeout(() => { if (!busy) chrome.action.setBadgeText({ text: "" }); }, 5000);
  } finally {
    if (attached) {
      try { await chrome.debugger.detach({ tabId }); } catch (e) {}
    }
    busy = false;
  }
}

const countRows = (tabId) => evalv(tabId, `document.querySelectorAll('input[name="fname"]').length`);

// Fills the given people (array of { person, row })
function runJobs(tabId, jobs) {
  return withSession(tabId, async (myId) => {
    const rows = await countRows(tabId);
    if (!rows) throw new Error("No pilgrim rows found on this page.");
    const usable = jobs.filter((j) => j.row < rows);
    if (usable.length < jobs.length) {
      console.warn(`[Autofill] the page has only ${rows} pilgrim rows; skipping ${jobs.length - usable.length} person(s).`);
    }
    return await fillJobs(tabId, usable, myId);
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  const tabId = msg.tabId || (sender.tab && sender.tab.id);

  if (msg.type === "AUTOFILL") {
    chrome.storage.local.get({ people: [], lastUsed: 0 }, (d) => {
      const index = Number.isInteger(msg.index) ? msg.index : d.lastUsed;
      const person = d.people[index];
      if (!tabId || !person) {
        sendResponse({ ok: false });
        return;
      }
      chrome.storage.local.set({ lastUsed: index });
      runJobs(tabId, [{ person, row: index }]); // person N fills pilgrim row N
      sendResponse({ ok: true, name: person.fname, row: index });
    });
    return true; // keep the message channel open for the async response
  }

  if (msg.type === "AUTOFILL_ALL") {
    chrome.storage.local.get({ people: [] }, (d) => {
      if (!tabId || !d.people.length) {
        sendResponse({ ok: false });
        return;
      }
      runJobs(tabId, d.people.map((person, row) => ({ person, row })));
      sendResponse({ ok: true, count: d.people.length });
    });
    return true;
  }
});
