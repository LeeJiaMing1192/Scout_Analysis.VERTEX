// Where you came from, so Back and Save return you there (not to a fixed
// screen). The app only uses #hash addresses; this keeps the last few.
//   Data checks → open a match → Save → back on Data checks
//   Team page   → Back                → the Teams table

const stack = [];
let replacing; // set while an entry is replaced (not added)
let shown = null;

// Called by the router on every screen change.
export function noteVisit(hash) {
  // Each history entry remembers the screen before it, the first time it's shown.
  if (!history.state || !('back' in history.state)) {
    history.replaceState({ ...history.state, back: replacing !== undefined ? replacing : shown }, '');
  }
  replacing = undefined;
  shown = hash;
  if (stack.at(-1) === hash) return;      // the same screen redrawn
  if (stack.at(-2) === hash) stack.pop(); // went back one step
  else stack.push(hash);
  if (stack.length > 30) stack.shift();
}

// The screen before this one, or `fallback` when the app was opened here.
export function backHref(fallback) {
  return stack.at(-2) ?? fallback;
}

// After a save or delete: go back the way Back does, so the phone's back
// gesture can't land on the screen just left.
export function returnTo(fallback) {
  const target = backHref(fallback);
  if (history.state?.back === target) history.back();
  else replaceWith(target);
}

// Swap this screen for another without adding to history.
export function replaceWith(hash) {
  replacing = history.state?.back ?? null;
  location.replace(hash);
}

// A link to the screen right before this one goes back in history instead
// of adding an entry (otherwise the back gesture would loop).
export function backLinksUseHistory(e) {
  const a = e.target.closest?.('a[href^="#"]');
  if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const back = history.state?.back;
  if (!back || a.getAttribute('href') !== back) return;
  e.preventDefault();
  history.back();
}

// Redraw the current screen (same address).
export const redraw = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
