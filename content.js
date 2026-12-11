// My Autofill - content.js
// Keyboard shortcuts (typing itself is done by background.js):
//   Alt + Shift + A     -> fill ALL saved people into their pilgrim rows
//   Alt + Shift + 1..9  -> fill person 1..9 into the matching row, Alt + Shift + 0 -> person 10
//   Alt + Shift + F     -> fill the person used last
document.addEventListener("keydown", (e) => {
  if (!(e.altKey && e.shiftKey)) return;

  try {
    if (e.code === "KeyA") {
      chrome.runtime.sendMessage({ type: "AUTOFILL_ALL" });
      return;
    }
    const m = /^Digit([0-9])$/.exec(e.code);
    if (m) {
      const n = Number(m[1]);
      chrome.runtime.sendMessage({ type: "AUTOFILL", index: n === 0 ? 9 : n - 1 });
    } else if (e.code === "KeyF") {
      chrome.runtime.sendMessage({ type: "AUTOFILL" });
    }
  } catch (err) {}
});

// The popup asks how many pilgrim rows this page has
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "COUNT_ROWS") {
    sendResponse({ rows: document.querySelectorAll('input[name="fname"]').length });
  }
});
