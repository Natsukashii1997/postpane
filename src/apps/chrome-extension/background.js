// Bridges chatgpt.com tabs and PostPane over Chrome Native Messaging.
// Protocol: docs/chatgpt-channel.md. Every conversation's turns are reported
// (#145); only conversations on PostPane's watch list are sent to.
const HOST = "com.postpane.chatgpt";
const HOME = "https://chatgpt.com/";
const GROUP = "驿窗接力";

let port = null;
// Whether PostPane was heard on this port: there is one at once, whether or
// not PostPane runs behind it (#544).
let reached = false;
let retry = 5000;
let watched = new Set();
let awaiting = new Map();
const pages = new Map(); // tabId -> {conversation, hidden}
const opening = new Map(); // tabId -> requestId
// Only explicit page reports. During a reload a late state/alive reply
// can put the outgoing document straight back in pages (#746).
const reports = new Map();
const waiters = new Map(); // tabId -> [resolve]

// --- Native port -------------------------------------------------------------

function connect() {
  listed = false;
  try {
    port = chrome.runtime.connectNative(HOST);
  } catch (error) {
    showState(error?.message);
    return reconnect();
  }
  reached = false;
  showState("connecting");
  port.onMessage.addListener((message) => {
    hear();
    return onHost(message);
  });
  port.onDisconnect.addListener(() => {
    const said = chrome.runtime.lastError?.message;
    port = null;
    awaiting.clear();
    listed = false;
    showState(said ?? "");
    reconnect();
  });
  post({
    type: "hello",
    version: chrome.runtime.getManifest().version,
    extensionId: chrome.runtime.id,
  });
  retry = 5000;
  // PostPane (started again) knows of no tab yet, nor of any answer being
  // written: each says again.
  resync();
}

/** PostPane is there: it says which conversations it watches as soon as it
 * is connected to (`attach`). Told while it was away, in order (#544, gap
 * 13): not before, a port to a PostPane not running takes every word and
 * closes, and they were lost (gap 39). */
function hear() {
  if (reached) return;
  reached = true;
  for (const message of held.splice(0)) post(message);
}

function reconnect() {
  setTimeout(connect, retry);
  retry = Math.min(retry * 2, 60000);
}

// What a page or a late answer told while PostPane was away (#544, gap
// 13): an answer done, words gone in, a chat opened. Kept in order, at most
// HELD_MOST, the oldest going first, and told once PostPane is back, heard
// on the new port (`hear`). A worker stopped meanwhile keeps none of it: reads
// again find those answers (#433).
const HELD_MOST = 20;
const held = [];
const holds = (message) =>
  (message.type === "turn" && message.phase === "complete") ||
  ((message.type === "sent" || message.type === "opened") &&
    message.ok === true);

function post(message) {
  try {
    if (!port || (!reached && holds(message))) throw new Error("not connected");
    port.postMessage(message);
  } catch {
    // Reconnect handles the port; what is worth telling waits for it.
    if (holds(message)) {
      held.push(message);
      held.splice(0, Math.max(0, held.length - HELD_MOST));
    }
  }
}

async function onHost(message) {
  switch (message.type) {
    case "watch":
      watched = new Set(message.conversations || []);
      ended = new Set(message.ended || []);
      endedRelays = new Set(message.endedRelays || []);
      live = new Set(message.live || []);
      updateAwaiting(message.awaiting, message.previousTurns);
      closeEnded();
      listed = true;
      showState();
      cacheWatch();
      await setShadow(message.shadow === true);
      statusSoon();
      break;
    case "open":
    case "send":
      return dispatch(message);
    case "focus":
      await using(message.conversation, () => focus(message.conversation));
      break;
    case "reread":
      await using(message.conversation, () =>
        reread(message.conversation, message.anew === true, true),
      );
      break;
    case "snapshot": {
      const { conversation, requestId } = message;
      const found = await using(conversation, () => snapshotOf(conversation));
      post({ type: "snapshot", requestId, conversation, ...found });
      break;
    }
    case "find": {
      const { conversation, request, after, look } = message;
      const found = await using(conversation, () =>
        find(conversation, request, after),
      );
      // Which look this answers, as PostPane numbered it (#701): two may be
      // out at once and answer in any order.
      const which = Number.isInteger(look) && { look };
      post({ type: "found", conversation, request, ...found, ...which });
      break;
    }
  }
}

/** The daily self-check (#544-6): the page check and a copy of the page's
 * structure, from the tab showing `conversation`. */
async function snapshotOf(conversation) {
  const tabId = tabFor(conversation);
  if (tabId === null) return { ok: false, error: "no-tab" };
  const said = await by(Date.now() + ASK_BY, () =>
    chrome.tabs.sendMessage(tabId, { op: "snapshot" }),
  ).catch(() => null);
  if (said?.ok !== true || said.conversation !== conversation)
    return { ok: false, error: "unanswered" };
  return said;
}

// --- Tabs --------------------------------------------------------------------

function tabFor(conversation) {
  for (const [tabId, page] of pages)
    if (page.conversation === conversation) return tabId;
  return null;
}

/** Resolves once the content script in `tabId` reports, or null after `ms`. */
function ready(tabId, ms, test = () => true, known = pages, listen) {
  const page = known.get(tabId);
  if (page && test(page)) return Promise.resolve(page);
  return new Promise((resolve) => {
    const done = (value) => {
      clearTimeout(timer);
      const list = (waiters.get(tabId) || []).filter((w) => w !== check);
      list.length ? waiters.set(tabId, list) : waiters.delete(tabId);
      resolve(value);
    };
    const check = (page) => test(page) && done(page);
    waiters.set(tabId, [...(waiters.get(tabId) || []), check]);
    listen?.(done);
    const timer = setTimeout(() => done(null), ms);
  });
}

async function group(tabId) {
  await chromeSays(async () => {
    try {
      const tab = await chrome.tabs.get(tabId);
      const [existing] = await chrome.tabGroups.query({
        title: GROUP,
        windowId: tab.windowId,
      });
      if (existing)
        await chrome.tabs.group({ tabIds: [tabId], groupId: existing.id });
      else {
        const groupId = await chrome.tabs.group({ tabIds: [tabId] });
        await chrome.tabGroups.update(groupId, {
          title: GROUP,
          color: "yellow",
          collapsed: false,
        });
      }
    } catch {
      /* grouping is cosmetic */
    }
    return true;
  });
}

/** How long a sending has to get to pressing send. PostPane waits
 * `SEND_TIME` (30 s) for word of it, and what is said after that of words
 * never pressed is not heard: they would be kept as not known to have gone
 * (#466 review P1-01). So less than that, with room for the answer to get
 * back; a test holds the two apart. */
const PRESS_BY = 25000;

/** What `step` comes to, true when to nothing. With `until`, null when
 * there is no time left to begin it, when it fails (thrown, too), or when it
 * is not done by then: nothing on the way to pressing send may outlast the
 * time a sending has, and what is late is not gone on from (#466 review
 * P1-02). Late, the step itself is not undone. */
function by(until, step) {
  if (!until) return step().then((value) => value ?? true);
  return new Promise((done) => {
    const left = until - Date.now();
    if (left <= 0) return done(null);
    const timer = setTimeout(() => done(null), left);
    new Promise((came) => came(step()))
      .then(
        (value) => done(Date.now() >= until ? null : (value ?? true)),
        () => done(null),
      )
      .finally(() => clearTimeout(timer));
  });
}

/** What a second failed try says, with what the two say of send together
 * (#466 review P1-03): pressed when either was; not pressed only when both
 * say so; else left out. A try that does not say (the page threw) may have
 * pressed, and "not pressed" lets the same words go again. */
function both(first, second) {
  const { pressed, ...told } = second;
  if (first.left) told.left = true;
  if (first.pressed === true || pressed === true)
    return { ...told, pressed: true };
  if (first.pressed === false && pressed === false)
    return { ...told, pressed: false };
  return told;
}

// The same native request can be delivered twice before the first one
// finishes. Only that call may write. A trace names one attempt in one tab,
// never an authorization to send. All measurements are best effort.
const inFlight = new Set();
const actions = new Map();
const answerClocks = new Map();
// An answer may finish while proof of its prompt is still in flight.
// Retain only the observation times, never its text or a delivery right.
const earlyClocks = new Map();
function rememberClock(map, key, value) {
  map.set(key, value);
  while (map.size > 256) map.delete(map.keys().next().value);
}
const clockKey = (conversation, prompt) =>
  JSON.stringify([conversation, prompt]);

function measure(kind, requestId) {
  const started = Date.now();
  const seen = new Set();
  const mark = (phase, observedAt) => {
    if (phase === "clicked" && seen.has(phase)) phase = "extra-click";
    if (!requestId || seen.has(phase)) return;
    seen.add(phase);
    post({
      type: "sendProgress",
      kind,
      requestId,
      phase,
      elapsedMs: Math.max(0, (observedAt ?? Date.now()) - started),
      ...(observedAt !== undefined && { observedAt }),
    });
  };
  return {
    started,
    until: started + PRESS_BY,
    mark,
    finish(result, conversation) {
      if (!result.ok) {
        mark(result.pressed === false ? "unsent" : "uncertain");
        return;
      }
      if (
        seen.has("retrying") ||
        seen.has("checking") ||
        seen.has("disconnected")
      )
        mark("recovered");
      mark("confirmed");
      if (!conversation || !result.promptId) return;
      const key = clockKey(conversation, result.promptId);
      const early = earlyClocks.get(key);
      earlyClocks.delete(key);
      const timing = { mark, started, requestId };
      if (early && early.now >= started) reportClock(timing, early);
      else rememberClock(answerClocks, key, timing);
    },
  };
}

function webClock(m) {
  if (
    m.phase !== "complete" ||
    m.cut ||
    m.reread ||
    !m.promptId ||
    !m.messageId ||
    !m.reply?.trim()
  )
    return;
  const key = clockKey(m.conversation, m.promptId);
  const timing = answerClocks.get(key);
  const sample = {
    a: m.webWritingAt,
    b: m.webDoneAt,
    now: Date.now(),
    request: /^【驿窗送审 ([^】\n]{1,256})】/.exec(m.prompt)?.[1],
    copies: m.webCopies,
  };
  if (!timing) {
    if (inFlight.size && !earlyClocks.has(key))
      rememberClock(earlyClocks, key, sample);
    return;
  }
  answerClocks.delete(key);
  reportClock(timing, sample);
}
function reportClock(timing, { a, b, now, request, copies }) {
  if (request && request === timing.requestId) {
    if (copies === 1) timing.mark("web-single");
    if (copies === 2) timing.mark("web-duplicate");
  }
  if (
    Number.isSafeInteger(a) &&
    Number.isSafeInteger(b) &&
    timing.started <= a &&
    a <= b &&
    b <= now
  ) {
    timing.mark("web-writing", a);
    timing.mark("web-done", b);
  }
  timing.mark("web-received", now);
}

async function dispatch(message) {
  const { requestId, type, conversation, text, project } = message;
  if (requestId && inFlight.has(requestId)) return;
  if (requestId) inFlight.add(requestId);
  const timing = measure(type, requestId);
  const isOpen = type === "open";
  const sent = isOpen ? { begun: generation } : sending(conversation);
  try {
    timing.mark("opening");
    const result = isOpen
      ? await open(text, project, requestId, timing)
      : await using(conversation, () => send(conversation, text, timing));
    const destination = isOpen ? result.conversation : conversation;
    timing.finish(result, destination);
    post({ type: isOpen ? "opened" : "sent", requestId, ...result });
    wrote(destination, result, sent);
    // Never pass a cut early answer to the host. Once the same opening
    // has been confirmed, ask the page again without repeating the send.
    if (
      isOpen &&
      result.ok &&
      result.promptId &&
      timing.cut === clockKey(destination, result.promptId)
    )
      again(destination);
  } finally {
    inFlight.delete(requestId);
    if (!inFlight.size) earlyClocks.clear();
  }
}

// Page announcements can precede listener attachment or disappear with
// an old port. Ask this tab directly too. Never inject into or activate a
// page in this path. A ping alone is not proof of delivery.
function openingPage(tabId, ms, address, timing) {
  const accepts = (p) => !address || !!p.conversation;
  if (timing.closed) return Promise.resolve(null);
  const until = Date.now() + ms;
  let finish, timer;
  const probe = async () => {
    if (!finish) return;
    timing.mark("slow");
    const state = await shown(tabId, Math.min(until, Date.now() + ALIVE_BY));
    if (!finish) return;
    if (state && accepts(state)) {
      timing.mark("checking");
      return finish(state);
    }
    if (!state) timing.mark("disconnected");
    if (Date.now() < until) timer = setTimeout(probe, 3000);
  };
  return ready(tabId, ms, accepts, pages, (done) => {
    finish = done;
    timing.cancel = () => done(null);
    // Chrome may not report the document even when the content script is
    // answering. On a fast page the event wins and cancels this timer.
    timer = setTimeout(probe, 1500);
  }).finally(() => {
    finish = null;
    timing.cancel = null;
    clearTimeout(timer);
  });
}

function openingGone(tabId) {
  const timing = opening.get(tabId);
  if (!timing) return;
  timing.closed = true;
  timing.mark("disconnected");
  timing.cancel?.();
}

// Chrome may lose the response to the original message while the content
// script still runs. An independent enquiry can only read that attempt or
// verify the unique tagged, latest, whole prompt being answered.
async function inspectAttempt(tabId, command, timing, noteRisk) {
  const { until, trace, text } = command;
  timing.mark("slow");
  const check = (message) =>
    by(Math.min(until, Date.now() + ALIVE_BY), async () => {
      const receipt = await chrome.tabs.sendMessage(tabId, message);
      if (message.op === "submitStatus") noteRisk(receipt);
      return receipt;
    });
  const status = await check({ op: "submitStatus", trace });
  if (status?.ok === false) {
    timing.mark("checking");
    return status;
  }
  // A cached "ok" may mean only that the button became disabled. Never
  // authorize another click or trust a prompt prefix after losing the port.
  if (status?.ok === true) {
    timing.mark("checking");
    const unknown = { ok: false, reason: "unconfirmed" };
    if (!tagged(text))
      return command.conversation
        ? unknown
        : { ...unknown, unverifiable: true };
    if (!command.conversation) {
      // openIn will wait for the address and require full page proof.
      return { ...unknown, expectedPrompt: status.promptId };
    }
    const proof = await check(verify(command.conversation, text, trace));
    return proof?.ok &&
      proof.promptId &&
      (!status.promptId || proof.promptId === status.promptId)
      ? { ok: true, promptId: proof.promptId }
      : unknown;
  }
  if (!tagged(text)) return;
  const page = await shown(tabId, Math.min(until, Date.now() + ALIVE_BY));
  if (!page) {
    timing.mark("disconnected");
    return;
  }
  const conversation = page.conversation;
  if (
    !conversation ||
    (command.conversation && command.conversation !== conversation)
  )
    return;
  timing.mark("checking");
  const proof = await check(verify(conversation, text, trace));
  if (proof?.ok && proof.promptId)
    return {
      ok: true,
      promptId: proof.promptId,
      proofConversation: conversation,
    };
}

const tagged = (text) => /^【驿窗送审 [^】\n]+】(?:\n|$)/.test(text);
const verify = (conversation, text, cancelTrace) => ({
  ...(cancelTrace && { cancelTrace }),
  op: "submit",
  conversation,
  verify: text,
  until: 0,
});

async function tryPage(tabId, ask, timing) {
  const { until } = ask;
  if (timing.closed || Date.now() >= until)
    return { ok: false, reason: "timeout", pressed: false };
  const trace = crypto.randomUUID();
  timing.trace = trace;
  const command = { ...ask, trace };
  let draftRisk = false;
  const noteRisk = (value) => {
    if (value?.left === true) draftRisk = true;
  };
  actions.set(trace, {
    tabId,
    mark(phase) {
      if (phase === "writing") draftRisk = true;
      timing.mark(phase);
    },
  });
  let timer;
  try {
    const result = await by(
      until,
      () =>
        new Promise((resolve) => {
          timing.cancel = () => resolve({ ok: false, reason: "tab-closed" });
          // If Chrome closes just the response port, look now. Share an
          // in-flight enquiry with the slow-response timer.
          let enquiry;
          const inspect = async (fallback) => {
            if (!actions.has(trace)) return;
            enquiry ??= inspectAttempt(tabId, command, timing, noteRisk);
            const found = await enquiry;
            enquiry = null;
            if (!actions.has(trace)) return;
            if (found || fallback) return resolve(found ?? fallback);
            if (Date.now() < until) timer = setTimeout(() => inspect(), 2500);
          };
          timer = setTimeout(() => inspect(), 1500);
          Promise.resolve()
            .then(() => chrome.tabs.sendMessage(tabId, command))
            .then(
              async (value) => {
                noteRisk(value);
                if (value == null)
                  return inspect({ ok: false, reason: "timeout" });
                // The verified read can stop a pending writer. Its resulting
                // refusal must not win a race with that same proof.
                if (enquiry && !value.ok && value.pressed !== false) {
                  const found = await enquiry;
                  if (found?.ok) return resolve(found);
                }
                resolve(value);
              },
              () => inspect({ ok: false, reason: "tab-closed" }),
            );
        }),
    );
    // No authority survives the deadline, only a warning about a possible
    // draft. Even an unresponsive writer may already have filled the box.
    if (!result)
      return { ok: false, reason: "timeout", ...(draftRisk && { left: true }) };
    if (!result.ok && result.pressed === undefined && draftRisk)
      return { ...result, left: true };
    return result;
  } finally {
    timing.cancel = null;
    actions.delete(trace);
    clearTimeout(timer);
  }
}

/** Retry in front only when the page knows it never clicked (#732).
 * A missed acknowledgement is not permission for a second click. */
async function submit(tabId, text, timing, conversation, own, prints, target) {
  if (typeof timing === "number")
    timing = { ...measure("send"), until: timing };
  const { until: askUntil, started } = timing;
  const ask = {
    op: "submit",
    text,
    retrySince: started,
    until: askUntil,
    conversation,
    ...(target && { target }),
    ...(own && { own }),
    ...(prints?.length && { prints }),
  };
  timing.mark("submitting");
  const { retryTurn, ...first } = await tryPage(tabId, ask, timing);
  if (
    first.ok ||
    !["send-failed", "composer-mismatch", "no-composer"].includes(first.reason)
  )
    return first;
  if (first.pressed === false && (!retryTurn?.key || first.left)) return first;
  if (first.pressed !== false && !conversation) return first;
  // Give the existing page a chance to draw the receipt in front. The
  // focus change and both phases share the original worker budget.
  const front = await by(askUntil, () =>
    chrome.tabs.update(tabId, { active: true }),
  );
  if (!front) return first;
  if (first.pressed !== false) {
    // New chats are proven by address and prompt in openIn. For an
    // existing chat the second phase of submit is read-only. No text to
    // send, no time to press even under an older copy of page.js.
    timing.mark("checking");
    const proof = await by(askUntil, () =>
      chrome.tabs.sendMessage(tabId, verify(conversation, text, timing.trace)),
    );
    return proof?.ok
      ? proof
      : both(
          first,
          proof && proof !== true ? proof : { ok: false, reason: "tab-closed" },
        );
  }
  timing.mark("retrying");
  return tryPage(tabId, { ...ask, retryTurn }, timing);
}

// The host owns this list. A cache write cannot annul a verified send.
function cacheWatch() {
  chrome.storage.local.set({ watched: [...watched] }).catch(() => {});
}

async function open(text, project, request, timing = measure("open", request)) {
  const tab = await chromeSays(() =>
    chrome.tabs.create({ url: project || HOME, active: false }),
  );
  if (!tab) return { ok: false, reason: "timeout", pressed: false };
  opening.set(tab.id, timing);
  if (text?.length >= 12) {
    homes.set(tab.id, {
      expected: exactPrint(text).catch(() => null),
      at: Date.now(),
    });
    while (homes.size > PRINTS_MOST) homes.delete(homes.keys().next().value);
  }
  await group(tab.id);
  let result = { ok: false };
  try {
    return (result = await openIn(
      tab,
      text,
      CHECK.test(request ?? ""),
      timing,
      project || HOME,
    ));
  } finally {
    opening.delete(tab.id);
    if (!result.ok) homes.delete(tab.id);
    // Whose it is: a handoff whose opening failed knows no conversation, and
    // its tab is closed by this once it ended (#542 review P1-01); a
    // conversation only when the words may have gone into it, and it shows
    // them (round 4, P1-06).
    await by(Date.now() + ALIVE_BY, () =>
      own(tab.id, request, {
        conversation: result.ok ? result.conversation : null,
        text: result.ok || result.pressed !== false ? text : null,
      }),
    );
  }
}

/** The daily self-check's openings (the host's `self_check/checks.rs`): its
 * words name no request (what it says was settled with the owner,
 * 2026-11-30) but hold the day, and nothing else says just them. */
const CHECK = /^check-/;

/** Puts `text` into the new chat in `tab` and waits for its conversation:
 * the page a new chat's still, and the conversation it comes to one that
 * shows the words (#542 review round 4, P1-06), not one Changhao moved the
 * tab on to meanwhile. */
async function openIn(tab, text, whole, timing, target) {
  const first = await openingPage(
    tab.id,
    Math.max(0, timing.until - Date.now()),
    false,
    timing,
  );
  if (!first) return { ok: false, reason: "page-unavailable", pressed: false };
  timing.mark("ready");
  if (first.conversation)
    return { ok: false, reason: "other-conversation", pressed: false };
  const entry = await goingOut(text, null);
  // Words of an earlier opening chatgpt.com put back in the new chat's box,
  // word for word, are emptied out (#728); these may come back as well.
  const prints = await openedPrints();
  await keepPrint(text);
  const { expectedPrompt, unverifiable, ...result } = await submit(
    tab.id,
    text,
    timing,
    null,
    undefined,
    prints,
    target,
  );
  if (result.pressed === false) outOf(entry);
  if (!result.ok && (result.pressed === false || unverifiable)) return result;
  // A clicked opening whose acknowledgement was lost may still get its
  // address. Only the existing proof of these words can turn it into success.
  // Pressed, and no address in time: the words may be in a new chat all the
  // same, so a retry is not to send them blind (#544, gap 3).
  timing.mark("confirming");
  // Keep the original listener eligible for a late reply. An intermediate
  // unknown is diagnostic, never a failed handoff or permission to resend.
  const uncertain = !result.ok && tagged(text);
  if (uncertain) timing.mark("checking");
  const page = result.proofConversation
    ? { conversation: result.proofConversation }
    : await openingPage(tab.id, 60000, true, timing);
  if (!page && !result.ok) return result;
  if (!page) return { ok: false, reason: "timeout", pressed: true };
  if (Date.now() >= timing.until) timing.mark("late");
  const state = await proven(
    tab.id,
    page.conversation,
    text,
    result.promptId ?? expectedPrompt,
    whole,
    PROVE_TRIES,
    uncertain,
    timing.trace,
  );
  if (!state && uncertain) return result;
  if (!state) return { ok: false, reason: "unconfirmed", pressed: true };
  // Its prompt, as the page that sent it, or the one prompt showing the
  // words, has it (round 4 and 5, P1-05).
  const own = result.promptId ?? state.promptId;
  if (own) outOf(entry);
  await ownPrompt(page.conversation, own, entry.at);
  watched.add(page.conversation);
  cacheWatch();
  statusSoon();
  // The prompt's id ties its answer to it (#410); a new conversation's
  // page may only show it once it has its address.
  const promptId = result.promptId ?? state.promptId ?? null;
  const home = homes.get(tab.id);
  if (
    home &&
    result.ok &&
    state.exact === true &&
    promptId &&
    state.promptId === promptId
  ) {
    home.promptId = promptId;
    home.conversation = page.conversation;
    saveAnswered(tab.id).catch(() => {});
  } else homes.delete(tab.id);
  return {
    ok: true,
    conversation: page.conversation,
    title: state.title || "",
    ...(promptId && { promptId }),
  };
}

/** How many times, how far apart, a page just opened is asked whether it
 * shows the words it was opened with: it may not have drawn them yet. */
const PROVE_TRIES = 10;
const PROVE_PAUSE = 500;

/** What `tabId`'s page says as it shows `conversation` holding `text` as
 * its prompt (`promptId` when known; `whole`, see `PostPanePage.opened`):
 * its title and the prompt's id; null
 * when it says otherwise, or nothing, `tries` times asked. */
async function proven(
  tabId,
  conversation,
  text,
  promptId,
  whole = false,
  tries = PROVE_TRIES,
  strict = false,
  cancelTrace,
) {
  const ask = {
    op: "opened",
    conversation,
    text,
    ...(promptId && { promptId }),
    ...(whole && { whole }),
  };
  // OPEN_TIME covers 25s to press + 60s for the URL + 9s proof +
  // 1.5s for ownership reads and 2s for tab bookkeeping. Neither read
  // may start after the proof deadline or return a late success.
  const proofBy = Date.now() + 9000;
  const read = (message) =>
    by(Math.min(proofBy, Date.now() + ALIVE_BY), () =>
      chrome.tabs.sendMessage(tabId, message),
    );
  for (let n = 0; n < tries && Date.now() < proofBy; n++) {
    if (n) {
      if (Date.now() + PROVE_PAUSE >= proofBy) break;
      await new Promise((resolve) => setTimeout(resolve, PROVE_PAUSE));
    }
    const said = await read(ask);
    if (said?.ours === true) {
      if (!strict) return said;
      const proof = await read(verify(conversation, text, cancelTrace));
      if (
        proof?.ok &&
        proof.promptId &&
        (!promptId || proof.promptId === promptId) &&
        (!said.promptId || proof.promptId === said.promptId)
      )
        return { ...said, promptId: proof.promptId };
    }
    if (said && said !== true && said.conversation !== conversation)
      return null;
  }
  return null;
}

/** How long a page has to say it is there (#507); and, when it did not, to
 * take a script and say so asked a second time. */
const ALIVE_BY = 2000;
const ALIVE_AGAIN_BY = 8000;

/** How many tabs may show one conversation before no more is made for it:
 * the one that says nothing, and one in its place. */
const TABS_MOST = 2;

/** How long a tab Chrome made late (past the time of the one who asked for
 * it) is waited for to show its conversation, while none other is made. */
const MADE_BY = 15000;

/** What the page in `tabId` says of itself, asked by `until`: the
 * conversation it shows (null: none) and whether it is hidden; undefined
 * when it says nothing by then. */
async function shown(tabId, until) {
  const said = await by(until, () =>
    chrome.tabs.sendMessage(tabId, { op: "alive" }),
  );
  return said && said !== true
    ? { conversation: said.conversation ?? null, hidden: !!said.hidden }
    : undefined;
}

/** Puts the content scripts in `tabId` by `until`: "in", "refused" when
 * Chrome will not, and null when it is not done by then. Refused is not the
 * same as not done in time: a frozen page takes the script once it runs
 * again, and till then nothing comes back. */
function scripted(tabId, until) {
  return by(until, () =>
    chrome.scripting
      .executeScript({ target: { tabId }, files: ["page.js", "content.js"] })
      .then(
        () => "in",
        () => "refused",
      ),
  );
}

/** Whether Chrome says no page is loaded in `tab`: it discarded it, or it
 * has no live main frame (`status: "unloaded"`: its page crashed, or its
 * loading was put off as a session was restored; Chromium's
 * `ExtensionTabUtil::GetLoadingStatus`, round 4 review). */
const unloaded = (tab) => !!tab && (tab.discarded || tab.status === "unloaded");

/** How a tab that may show `conversation` stands, asked whether it is there
 * (#507). A tab Chrome discarded says nothing (and has a new id: the one it
 * had is listed still, and is no tab's): words to one came back
 * `tab-closed`, or not at all, and were kept as not known to have gone.
 * - "there": its page answers, and shows the conversation;
 * - "stale": no page of the conversation runs in it, so loading it again
 *   ends nothing: it is at the conversation's address, and Chrome itself
 *   says nothing is loaded in it (`unloaded`: discarded, or its page
 *   crashed). A script refused is not that (review round 3, P1-01): Chrome
 *   refuses one as the tab's document gives way to another, which is alive;
 *   and why it refused is not gone by;
 * - "away": anything else, and it is left as it is (review P1-01): no such
 *   tab, another conversation (it is listed for that one, then) or another
 *   site by now, or a page that says nothing even asked a second time with
 *   a script put in, or that takes none (frozen, busy, on its way in). That
 *   page may be writing an answer, which loading it again would
 *   end; what it last said of that is not gone by, since a restarted worker
 *   has not heard it. A page cut off from the extension (reloaded) answers
 *   once it has the script, and so does one that was only slow. */
async function stands(tabId, conversation, until) {
  // Chrome tells a tab's address only at chatgpt.com: a listed tab that
  // went to another site (nothing says so) has none, and is not this
  // extension's to load again.
  const tab = async () => {
    const tab = await by(until, () => chrome.tabs.get(tabId));
    return tab?.url?.includes(`/c/${conversation}`) ? tab : null;
  };
  let said = await shown(tabId, Math.min(until, Date.now() + ALIVE_BY));
  if (said === undefined) {
    const before = await tab();
    if (!before) return "away";
    if (unloaded(before)) return "stale";
    const again = Math.min(until, Date.now() + ALIVE_AGAIN_BY);
    // Refused, as Chrome has the tab now: it may have unloaded it since.
    if ((await scripted(tabId, again)) === "refused")
      return unloaded(await tab()) ? "stale" : "away";
    said = await shown(tabId, again);
  }
  if (!said) return "away";
  // Listed as it says, if it was not: a worker that restarted may not have
  // heard from it, and one that moved on says so only as its page changes.
  if (pages.get(tabId)?.conversation !== said.conversation) {
    pages.set(tabId, said);
    statusSoon();
  }
  return said.conversation === conversation ? "there" : "away";
}

/** Loads `tabId` again (#507), that tab and no other showing the same
 * conversation (review P2-01): true once its page reports showing
 * `conversation`, by `until`; false when it does not by then (begun or
 * not: out of time it may load again all the same); null when it cannot be
 * loaded again (no such tab). */
async function loadAgain(tabId, conversation, until) {
  const previous = reports.get(tabId);
  pages.delete(tabId);
  const begun = await by(until, () =>
    chrome.tabs.reload(tabId).then(
      () => "begun",
      () => "refused",
    ),
  );
  if (begun === "refused") return null;
  const page =
    begun && (await afterReload(tabId, conversation, until, previous));
  return !!page && Date.now() < until;
}

/** The tabs open at chatgpt.com that show `conversation` by their address,
 * or are on their way to it (`pendingUrl`: a tab just made has no address
 * till its page commits, and Chrome finds none by a query for one; round 4
 * review P2-02); null when Chrome does not say by `until`: not none. */
async function tabsAt(conversation, until) {
  const tabs = await by(until, () => chrome.tabs.query({}));
  const at = (tab) =>
    [tab.url, tab.pendingUrl].some((url) =>
      url?.includes(`/c/${conversation}`),
    );
  return Array.isArray(tabs) ? tabs.filter(at) : null;
}

/** The tab being made for each conversation: two looking for a tab at once
 * (a sending and a read) do not each make one. Till its page reports or the
 * time for it is up, and till Chrome has said what came of the tab asked
 * for, however long that takes (review P2-02): out of time, the one who
 * asked goes on without it, and Chrome may make it all the same. */
const making = new Map();

/** A tab whose page says, by `until`, that it shows `conversation` (#507):
 * `tabId`, with `reloaded` when it was loaded again and `made` when it was
 * made for it. None by then: no `tabId`.
 *
 * Each tab that may show it is asked, the listed ones first, then the ones
 * at its address (a discarded tab is listed under the id it had). A stale
 * one is loaded again; any other that is not there is passed over and left
 * as it is, and dropped from the list (its page reports again when it can).
 * With none left one is made, unless `TABS_MOST` show the conversation
 * already: then PostPane hears the words did not go, or the read reached
 * nothing, and asks again later. */
async function reach(conversation, until, makeMissing = true) {
  const passed = new Set();
  const next = async () => {
    for (const [tabId, page] of pages)
      if (page.conversation === conversation && !passed.has(tabId))
        return tabId;
    // Chrome not saying which are open: not known whether one is there.
    const open = await tabsAt(conversation, until);
    if (!open) return undefined;
    return open.find((tab) => !passed.has(tab.id))?.id ?? null;
  };
  for (;;) {
    const tabId = await next();
    if (tabId === undefined || Date.now() >= until) return {};
    if (tabId === null) {
      // One being made for it is waited for, and asked like any other.
      const other = making.get(conversation);
      if (!other) break;
      await by(until, () => other);
      continue;
    }
    const how = await stands(tabId, conversation, until);
    if (Date.now() >= until) return {};
    if (how === "there") return { tabId };
    passed.add(tabId);
    // One that answered is listed by now as showing what it does.
    if (pages.get(tabId)?.conversation === conversation) pages.delete(tabId);
    if (how !== "stale") continue;
    const again = await loadAgain(tabId, conversation, until);
    if (again) return { tabId, reloaded: true };
    if (again === false) return { reloaded: true };
  }
  if (!makeMissing) return {};
  return makeOnce(conversation, until);
}

function makeOnce(conversation, until, allow) {
  if (making.has(conversation)) return {};
  // Said at once, before anything is waited for: another looking for a tab
  // meanwhile waits for this one.
  const asked = {};
  const made = make(conversation, until, asked, allow);
  const done = made.then(() => asked.till).catch(() => {});
  making.set(conversation, done);
  done.then(
    () => making.get(conversation) === done && making.delete(conversation),
  );
  return made;
}

/** Makes a tab for `conversation`, in its group, unless `TABS_MOST` show it
 * already, or Chrome does not say how many do: `{tabId, made}` once its
 * page reports, by `until`; `{made}` when it does not by then; `{}` when
 * none was made. `asked.till`: till Chrome has answered for the tab, and
 * the tab it made, if any, shows the conversation or `MADE_BY` is up, to
 * wait on past `until`: a tab just made has no address yet, and is not
 * found at the conversation's (review P2-02). */
async function make(conversation, until, asked = {}, allow) {
  const open = await tabsAt(conversation, until);
  if (!open || open.length >= TABS_MOST || (allow && !allow(open))) return {};
  if (Date.now() >= until) return {};
  const url = `${HOME}c/${conversation}`;
  const loaded = (p) => p.conversation === conversation;
  const answered = new Promise((came) =>
    came(chrome.tabs.create({ url, active: false })),
  ).then(
    (tab) => tab,
    () => false,
  );
  asked.till = answered.then((tab) => tab && ready(tab.id, MADE_BY, loaded));
  const tab = await by(until, () => answered);
  // Out of time, Chrome may make it all the same.
  if (tab === false) return {};
  const made = { made: true };
  if (!tab) return made;
  if (!(await by(until, () => group(tab.id)))) return made;
  if (!(await ready(tab.id, until - Date.now(), loaded))) return made;
  return Date.now() < until ? { tabId: tab.id, ...made } : made;
}

async function send(conversation, text, timing = measure("send")) {
  // Not begun: send was not pressed (#466).
  if (!watched.has(conversation))
    return { ok: false, reason: "not-watched", pressed: false };
  const { until } = timing;
  // No tab that says it shows the conversation, made, grouped and loaded in
  // time: the page is not asked, so send was not pressed (a page there all
  // the same is not asked late).
  const { tabId } = await reach(conversation, until);
  if (tabId === undefined)
    return { ok: false, reason: "timeout", pressed: false };
  // A prompt of these words is the extension's (round 4, P1-05).
  const entry = await goingOut(text, conversation);
  const own = await ownWords(conversation);
  await keepWords(conversation, text);
  timing.mark("ready");
  const result = await submit(tabId, text, timing, conversation, own);
  delete result.proofConversation;
  if (result.promptId) await keepWords(conversation, text, result.promptId);
  if (result.promptId || result.pressed === false) outOf(entry);
  await ownPrompt(conversation, result.promptId, entry.at);
  return result;
}

// The words put in each conversation's box, till they are answered (#669):
// still in it, or back in it unsent, they are PostPane's, not a draft of
// Changhao's. With ChatGPT's id of the prompt they became, when known. For
// this worker only, never on disk: they are whole.
const WORDS_MOST = 10;
// One authoritative snapshot per worker. Apply edits in order, but never
// pin that queue to a Chrome storage Promise. A stale write that finally
// lands must write back the newest snapshot, not its own old contents.
const CACHE_BY = 1500;
function cachedList(read, write) {
  let current = null;
  let tail = Promise.resolve();
  const load = (until = Date.now() + CACHE_BY) =>
    by(until, read).then((value) => (Array.isArray(value) ? value : null));
  const flush = async (snapshot) => {
    try {
      await write(snapshot, () => current === snapshot);
    } catch {
      // A cache failure must not become a send failure.
    }
    if (snapshot !== current) await flush(current);
  };
  return {
    async get() {
      // Ownership requires a fresh read consistent with our latest edits.
      // While a removal is queued or a late write is being repaired, fail closed.
      const until = Date.now() + CACHE_BY;
      const pending = tail;
      if (!(await by(until, () => pending))) return [];
      const saved = await load(until);
      if (!saved || pending !== tail) return [];
      if (current && JSON.stringify(current) !== JSON.stringify(saved))
        return [];
      return saved;
    },
    edit(change) {
      const apply = async () => {
        const before = current ?? (await load());
        if (!before) return;
        const next = change(before);
        if (next === before) return;
        current = next;
        await by(Date.now() + CACHE_BY, () => flush(next));
      };
      tail = tail.then(apply).catch(() => {});
      // Even a caller behind another edit has a single bounded wait.
      return by(Date.now() + CACHE_BY, () => tail);
    },
  };
}

// The session-only intent is written separately, before the list. A
// service worker restarting in the middle of a removal or late write must
// not use the previous list as proof that a draft is ours. Legacy lists
// have neither stamp. Even two equal stamps from a previous worker are
// insufficient: its first write to revoke them could have failed. Only
// accept a stamp this live worker issued. No text goes to persistent storage.
let draftStamp;
const drafts = cachedList(
  async () => {
    const got = await chrome.storage.session.get([
      "words",
      "wordsIntent",
      "wordsSaved",
    ]);
    return draftStamp &&
      got.wordsIntent === draftStamp &&
      got.wordsSaved === draftStamp
      ? (got.words ?? [])
      : [];
  },
  async (words, latest) => {
    const stamp = crypto.randomUUID();
    draftStamp = stamp;
    await chrome.storage.session.set({ wordsIntent: stamp });
    if (latest())
      await chrome.storage.session.set({ words, wordsSaved: stamp });
  },
);
function keepWords(conversation, text, promptId = null) {
  return drafts.edit((words) => {
    const others = words.filter(
      ([id, kept]) => id !== conversation || kept !== text,
    );
    return [...others, [conversation, text, promptId]].slice(-WORDS_MOST);
  });
}
function dropWords(conversation, promptId, ended) {
  return drafts.edit((words) => {
    const left = words.filter(
      ([id, , became]) =>
        id !== conversation || !(ended || (became && became === promptId)),
    );
    return left.length === words.length ? words : left;
  });
}
async function ownWords(conversation) {
  return (await drafts.get())
    .filter(([id]) => id === conversation)
    .map(([, text]) => text);
}

// Opening fingerprints are persistent. Read again before the first edit
// (#729), and never replace an unreadable list with just the latest item.
const PRINTS_MOST = 20;
const fingerprints = cachedList(
  async () =>
    (await chrome.storage.local.get("openedPrints")).openedPrints ?? [],
  (openedPrints) => chrome.storage.local.set({ openedPrints }),
);
const openedPrints = () => fingerprints.get();
async function keepPrint(text) {
  const made = await print(text);
  if (!made) return;
  return fingerprints.edit((kept) =>
    [...kept.filter((print) => print !== made), made].slice(-PRINTS_MOST),
  );
}
/** `text`'s fingerprint, spaces aside, as page.js makes it (`print`). */
async function print(text) {
  const held = (text ?? "").replace(/\s/g, "");
  if (!held) return null;
  return exactPrint(held);
}
async function exactPrint(text) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

// The opening and its first reply can arrive in either order. The older
// pre-submit fingerprints never authorize an edit in a person's new tab.
const homes = new Map();
const answered = cachedList(
  async () =>
    (await chrome.storage.local.get("answeredHomes")).answeredHomes ?? [],
  (answeredHomes) => chrome.storage.local.set({ answeredHomes }),
);
async function saveAnswered(id) {
  const h = homes.get(id);
  if (!h?.promptId || !h.reply) return;
  homes.delete(id);
  const r = h.reply;
  if (
    h.promptId !== r.promptId ||
    h.conversation !== r.conversation ||
    Date.now() - h.at > 2 * 60 * 60 * 1000
  )
    return;
  const hash = await h.expected;
  if (!hash) return;
  const at = Date.now();
  await answered.edit((list) =>
    [...list.filter((v) => v?.hash !== hash), { hash, at }].slice(-PRINTS_MOST),
  );
}

/** The tab showing `conversation`: as reported, else by its address. */
async function tabShowing(conversation) {
  const known = tabFor(conversation);
  if (known !== null) return known;
  const tabs = await chromeSays(() => chrome.tabs.query({ url: `${HOME}*` }));
  if (!tabs) return undefined;
  return (
    tabs.find((tab) => tab.url?.includes(`/c/${conversation}`))?.id ?? null
  );
}

// PostPane heard nothing of a turn it waits on (#356): the tab tells its
// newest reply again. A tab whose script was cut off (the extension
// reloaded) gets one first; a closed one stays closed (#433). What the
// read found, and how the tab stood, goes back to PostPane (#457).
// `anew`: of its page loaded again first, whatever it shows (#669).
async function reread(conversation, anew = false, scheduled = false) {
  if (!watched.has(conversation)) return;
  const wait = awaiting.get(conversation);
  const { previousReply, ...found } = await readAgain(conversation, anew);
  const expected =
    wait && wait === awaiting.get(conversation) ? wait.prompt : null;
  if (wait && !expected) return;
  const behind =
    found.outcome === "told" &&
    !!wait?.previous &&
    found.promptId === wait.previous.prompt &&
    previousReply === wait.previous.answer;
  const current =
    expected && (behind || !found.promptId || expected === found.promptId);
  const missing =
    current && (behind || ["unloaded", "undrawn"].includes(found.outcome));
  const verify =
    current &&
    !found.heldBy &&
    (missing ||
      (found.promptId &&
        ["streaming", "stale", "waiting"].includes(found.outcome)));
  const report = () =>
    post({ type: "reread", conversation, ...found, ...(anew && { anew }) });
  // A chat ChatGPT limits for now (#737) is told at once. Reading its data
  // too would only add to what is limited.
  if (found.heldBy === "limited") return report();
  // Two consecutive undrawn reports can pause the host. Give this
  // scheduled verification its chance first, never post a stale failure
  // over the verified turn. Other reads still report immediately.
  if (!missing) report();
  const follow = verify && wait.cue ? followSignal(conversation, wait) : null;
  const reading = shadowRead(
    conversation,
    "reread",
    // The host still gets its original report for #699 if verification
    // fails. Only the check of the waiting prompt sees a missing view.
    { pageOutcome: behind ? "undrawn" : found.outcome },
    current &&
      (scheduled || !ledger[conversation + ":" + expected]?.includes("reread"))
      ? expected
      : undefined,
  );
  if (missing) {
    // A storage write can hang even when the page and network have
    // their own timeouts. Never make reporting depend on it forever.
    await by(Date.now() + READ_BY + REACH_BY + 4 * ASK_BY, () =>
      Promise.allSettled([follow, reading]),
    );
    if (awaiting.get(conversation) === wait) report();
  } else follow?.catch(() => {});
}

/** What reading `conversation` again found (`outcome`) and how its tab
 * stood. The tab is one that says it shows the conversation (`reach`: a
 * script put in one cut off, a discarded one loaded again, one made when
 * none is there), so the read is of this conversation and no other (#507
 * review P2-01). */
async function readAgain(conversation, anew = false) {
  const at = await reach(conversation, Date.now() + REACH_BY, false);
  const reloaded = at.reloaded && { reloaded: true };
  if (at.tabId === undefined) {
    if (at.made) return { outcome: "unopened", ...reloaded };
    // No tab shows it and none is being made: it was closed (#544, said so
    // when the wait ends, not "no answer"). One there not answering as this
    // conversation (signed out, an error page) is `unreachable`.
    const open = making.has(conversation)
      ? null
      : await tabsAt(conversation, Date.now() + ASK_BY);
    const shown = [...pages.values()].some(
      (page) => page.conversation === conversation,
    );
    const closed = open?.length === 0 && !shown;
    return { outcome: closed ? "closed" : "unreachable", ...reloaded };
  }
  const { tabId } = at;
  const stood = await standing(tabId);
  // One that has not drawn its history yet (just opened) is asked again
  // shortly, a few times. A page that says nothing in `ASK_BY`, or shows
  // another conversation by now, counts as not answering.
  const ask = () =>
    by(Date.now() + ASK_BY, () =>
      chrome.tabs.sendMessage(tabId, {
        op: "reread",
        conversation,
        ...(wait?.previous && { previous: wait.previous }),
      }),
    ).then((said) => (said === true || said?.ok === false ? null : said));
  const settled = async () => {
    let answer = await ask();
    for (
      let tries = 0;
      answer?.loaded === false && !answer.limited && tries < REREAD_TRIES;
      tries++
    ) {
      await new Promise((resolve) => setTimeout(resolve, REREAD_PAUSE));
      answer = await ask();
    }
    return answer;
  };
  const wait = awaiting.get(conversation);
  let answer = anew && !at.reloaded ? null : await settled();
  if (
    wait &&
    wait === awaiting.get(conversation) &&
    wait.prompt === answer?.promptId &&
    answer.progress?.id
  ) {
    const before =
      wait.progress?.id === answer.progress.id ? wait.progress.chars : 0;
    wait.progress = {
      id: answer.progress.id,
      chars: Math.max(before, answer.progress.chars),
    };
  }
  // A page gone bad reads the same however often it is asked, and was told
  // as ChatGPT's page having changed (#669, 2026-12-11): loaded again once,
  // it shows what ChatGPT has. Not while it writes or holds Changhao's
  // words, nor without the network: then it is not known what is there.
  let held = false;
  const why = {};
  // A chat ChatGPT limits for now (#737) keeps its notice up however long
  // the limit is over: loaded again once too. First another tab of it is
  // asked for the answer awaited, which costs ChatGPT nothing (#770 review).
  // Not when checked anew (#669): that other tab was not loaded again.
  if (!anew && answer?.limited && wait?.prompt)
    answer = (await toldElsewhere(tabId, conversation, wait.prompt)) ?? answer;
  // No composer is required for a read. Trying to reload a writing
  // page would be refused, also skipping the safe sibling/redraw checks.
  const readingStream =
    answer?.streaming &&
    answer.promptId &&
    answer.progress &&
    !answer.stale &&
    answer.loaded &&
    answer.missing?.every((part) => part === "composer");
  if ((anew || (doubtful(answer) && !readingStream)) && !at.reloaded) {
    held = !(await loadIdle(tabId, conversation, Date.now() + REACH_BY, why));
    // Not loaded again for a read `anew`: whether it writes, it says still.
    if (!held || anew) answer = await (held ? ask() : settled());
    if (!held) at.reloaded = true;
  }
  // Not known which prompt is awaited: another tab's answer may be an older
  // one's, so it is asked only once loading again did not help.
  if (!anew && answer?.limited && !wait?.prompt)
    answer = (await toldElsewhere(tabId, conversation)) ?? answer;
  // Loaded again in the background, it may draw nothing (L-96).
  const blank =
    !!at.reloaded && doubtful(answer) && !answer.streaming && !answer.limited;
  // A hidden page can keep its stop button long after another copy
  // has drawn the answer. Never reload or resubmit in this branch.
  let redraw = false;
  if (!anew && !held && answer?.streaming && answer.promptId && !stood.active) {
    const other = await answeredElsewhere(tabId, conversation, answer);
    if (other) answer = other;
    else redraw = stood.hidden && shouldRedraw(tabId, conversation, answer);
  } else {
    stillStreams.delete(tabId);
  }
  const hidden = !!answer?.undrawn || blank || redraw;
  let fronted = hidden && !stood.active;
  if (hidden) {
    const redrawn = await drawnInFront(
      tabId,
      ask,
      !!redraw,
      redraw || undefined,
    );
    if (redrawn) answer = redrawn;
    else if (redraw) fronted = false;
  }
  // An explicit limit is no evidence of a redesign, nor of a page to bring
  // in front. The host's normal backoff says when to look again.
  if (answer?.limited)
    return {
      outcome: "unloaded",
      heldBy: "limited",
      ...stood,
      fronted,
      ...(at.reloaded && { reloaded: true }),
    };
  const missing = answer?.missing?.length && { missing: answer.missing };
  return {
    outcome: held && answer ? heldOutcome(answer) : outcomeOf(answer),
    ...(held && why.why && { heldBy: why.why }),
    ...stood,
    fronted,
    ...(at.reloaded && { reloaded: true }),
    ...missing,
    // The newest prompt there: one of PostPane's before its last says that
    // one is not (#669).
    ...(answer?.promptId && { promptId: answer.promptId }),
    ...(answer?.previousReply && { previousReply: answer.previousReply }),
  };
}

// Ask only another already listed document. The content script matches
// the conversation, prompt and any visible answer id before AND after
// settling. The manifest grants no new access and no tab is created.
async function answeredElsewhere(tabId, conversation, answer) {
  const other = [...pages].find(
    ([id, p]) => id !== tabId && p.conversation === conversation,
  );
  if (!other || !answer.progress?.id) return null;
  const proof = await by(Date.now() + ASK_BY, () =>
    chrome.tabs.sendMessage(other[0], {
      op: "rereadSame",
      conversation,
      promptId: answer.promptId,
      progress: answer.progress,
    }),
  );
  return proof?.told && proof.promptId === answer.promptId ? proof : null;
}

// What another listed tab of the conversation says, its answer told, for a
// tab limited for now. Only an answer to `prompt` when it is known: a tab
// left at an older turn must not keep the limited one from loading again.
// PostPane holds it to the words it waits on, as with any read.
async function toldElsewhere(tabId, conversation, prompt) {
  const other = [...pages].find(
    ([id, p]) => id !== tabId && p.conversation === conversation,
  );
  if (!other) return null;
  const said = await by(Date.now() + ASK_BY, () =>
    chrome.tabs.sendMessage(other[0], { op: "reread", conversation }),
  );
  return said?.told && (!prompt || said.promptId === prompt) ? said : null;
}

// No visible change is a reason to ask the renderer, never proof of
// completion. Limit a redraw to once per 20 minutes of unchanged output.
const stillStreams = new Map();
function shouldRedraw(tabId, conversation, answer) {
  if (!answer.progress) return false;
  const key = JSON.stringify([
    conversation,
    answer.promptId,
    answer.progress.id,
    answer.progress.chars,
  ]);
  const previous = stillStreams.get(tabId);
  const now = Date.now();
  if (previous?.key !== key) {
    stillStreams.set(tabId, { key, next: now + 10 * 60000 });
    return false;
  }
  if (now < previous.next) return false;
  // The user may be working in the window. Claim the cooldown only
  // when actually about to try, and only for this unchanged answer.
  return () => {
    if (stillStreams.get(tabId) !== previous || Date.now() < previous.next)
      return false;
    previous.next = Date.now() + 20 * 60000;
    return true;
  };
}

/** Whether what a page answered a read is not to be gone by until it is
 * loaded again (#669): it says so itself (`stale`), shows no answer to its
 * newest prompt, or cannot find something PostPane reads. The composer alone
 * is not that once the answer is told: a tab in the background may not draw
 * it (L-96). */
function doubtful(answer) {
  if (!answer) return false;
  const missing = (answer.missing ?? []).filter(
    (part) => !(answer.told && part === "composer"),
  );
  return !!answer.stale || answer.loaded === false || missing.length > 0;
}
/** How long a read has to get to a tab that shows the conversation. */
const REACH_BY = 45000;
const ASK_BY = 10000;

/** Whether the words sent as `request` are in `conversation` (#509):
 * PostPane heard no word that they went in. A tab that shows the
 * conversation is found as for sending (`reach`), and loaded again unless
 * it just was, or was made, so it shows what ChatGPT has; then every prompt
 * it holds is read, not only the newest (round 1 P1-01): the words begin
 * with a line naming their request.
 * - `{outcome: "there", promptId}`: one prompt begins so, with ChatGPT's id
 *   for it when the page has one (P1-02);
 * - "absent": read twice a moment apart, none does, the page holds prompt
 *   `after` (the last PostPane knows went in, so the history reaches back
 *   past the words), every prompt after it shows its words, and no answer
 *   is being written. Without `after` known, never absent;
 * - "unread": it cannot be told (no tab to read, the page not loaded or
 *   not drawn, two prompts naming the request, an answer on its way).
 * Words not known to have gone in often did, and their answer is being
 * written: a page is loaded again only when it says, at that moment, that
 * it shows the conversation, writes nothing and holds no words of
 * Changhao's in hand (#507 review P1-01, #509 round 1 P1-03). Any other is
 * left as it is: "unread", and PostPane looks again later. */
async function find(conversation, request, after) {
  const unread = { outcome: "unread" };
  if (!watched.has(conversation)) return unread;
  const at = await reach(conversation, Date.now() + REACH_BY);
  if (at.tabId === undefined) return unread;
  const { tabId } = at;
  const ask = () =>
    by(Date.now() + ASK_BY, () =>
      chrome.tabs.sendMessage(tabId, {
        op: "asked",
        conversation,
        request,
        after,
      }),
    ).then((said) => (said === true ? null : said));
  if (!at.reloaded && !at.made) {
    // Not loaded again, it says why, as for a read (#705).
    const held = {};
    const again = await loadIdle(
      tabId,
      conversation,
      Date.now() + REACH_BY,
      held,
    );
    if (!again) return { ...unread, ...(held.why && { heldBy: held.why }) };
  }
  const pause = () =>
    new Promise((resolve) => setTimeout(resolve, REREAD_PAUSE));
  let first = await ask();
  for (
    let tries = 0;
    first && first.loaded === false && tries < REREAD_TRIES;
    tries++
  ) {
    await pause();
    first = await ask();
  }
  const there = (said) =>
    said?.loaded && said.there && !said.twice
      ? { outcome: "there", promptId: said.promptId ?? null }
      : null;
  if (!first?.loaded || first.twice) return unread;
  if (there(first)) return there(first);
  await pause();
  const second = await ask();
  if (second?.twice) return unread;
  if (there(second)) return there(second);
  const sure = (said) =>
    !!after &&
    said?.loaded &&
    said.anchored &&
    !said.unreadable &&
    !said.streaming;
  return sure(first) && sure(second) ? { outcome: "absent" } : unread;
}

/** Loads tab `tabId` again to look (#509 round 1 P1-03): its page does it
 * itself, only when it shows `conversation`, writes nothing and holds no
 * draft (`reload`). Whether its new page reported, showing the
 * conversation, by `until`. A page that would not, or says nothing (gone
 * as it loads, or hung), is waited for as one loading. */
async function loadIdle(tabId, conversation, until, held = {}) {
  const own = await ownWords(conversation);
  // resync restores the tab list, not the identity of its current document.
  // Ask Chrome, then address that precise document even across navigation.
  const frames = await by(Math.min(until, Date.now() + ALIVE_BY), () =>
    chrome.scripting.executeScript({
      target: { tabId },
      func: function identifyDocument() {},
    }),
  );
  const documentId = frames?.[0]?.documentId;
  if (!documentId) {
    held.why = "silent";
    return false;
  }
  const listed = pages.get(tabId);
  const previous = reports.get(tabId);
  pages.delete(tabId);
  const said = await by(until, () =>
    chrome.tabs.sendMessage(
      tabId,
      { op: "reload", conversation, own },
      { documentId },
    ),
  );
  // Not loaded again, and why (#702); a page from before that says only no.
  if (said === false || said?.reload === false) {
    held.why = said?.why ?? "busy";
    // As it was: its page is there still.
    if (listed && !pages.has(tabId)) pages.set(tabId, listed);
    return false;
  }
  const page = await afterReload(
    tabId,
    conversation,
    until,
    previous,
    documentId,
  );
  const back = !!page && Date.now() < until;
  // `by` gives null for no word in time (#703 review P2-01).
  if (!back) held.why = said === null ? "silent" : "not-back";
  return back;
}

// A fresh report can arrive before the reload call resolves. Keep it even
// across a resync, but never accept the old document changing visibility.
function afterReload(tabId, conversation, until, previous, current) {
  const fresh = (page) =>
    page !== previous &&
    (!current || (!!page.documentId && page.documentId !== current)) &&
    page.conversation === conversation &&
    (!previous?.documentId ||
      (!!page.documentId && page.documentId !== previous.documentId));
  return ready(tabId, until - Date.now(), fresh, reports);
}

/** The same of a page that was not to be loaded again: not to be gone by
 * (`stale`), but that ChatGPT broke its answer off shows as it is (#669). */
const heldOutcome = (answer) =>
  answer.streaming ? "streaming" : answer.failed ? "failed" : "stale";

/** What a read's answer comes to: told, or why not. */
function outcomeOf(answer) {
  if (!answer) return "unreachable";
  // Still writing, it was not loaded again: what it lacks is looked to once
  // it is done (#669).
  if (answer.streaming) return "streaming";
  // ChatGPT broke this answer off with an error (#669).
  if (answer.failed) return "failed";
  // A page not shown whose newest turn is not known to be in (`loaded`:
  // neither answered nor written; #717, 2026-12-13: loaded again in a
  // minimized window, put in front of it as well, it drew nothing): what it
  // lacks says nothing of ChatGPT's page. Shown, the same reads `changed`.
  if (answer.loaded === false && answer.away) return "unloaded";
  // The page cannot find what PostPane reads (#548), loaded again as well:
  // whatever else it said rests on reading it.
  if (answer.missing?.length && doubtful(answer)) return "changed";
  if (answer.told) return "told";
  if (answer.undrawn) return "undrawn";
  if (answer.loaded === false) return "unloaded";
  // Not answered yet, or the answer still changing.
  return "waiting";
}

/** How long Chrome has to say how a tab stands, or to put one in front,
 * when a read is on its way (review P2-04): past it the read goes on
 * without. */
const CHROME_BY = 3000;
/** What Chrome answers `ask` of its tabs or windows; null when it fails or
 * does not by `CHROME_BY`. */
const chromeSays = (ask) => by(Date.now() + CHROME_BY, ask);

/** How `tabId` stood: hidden as its page last said, in front of its window,
 * its window minimized; what Chrome does not say in time counts as not. */
async function standing(tabId) {
  const tab = await chromeSays(() => chrome.tabs.get(tabId));
  const window =
    tab && (await chromeSays(() => chrome.windows.get(tab.windowId)));
  return {
    hidden: !!pages.get(tabId)?.hidden,
    active: !!tab?.active,
    minimized: window?.state === "minimized",
  };
}
const REREAD_TRIES = 5;
const REREAD_PAUSE = 2000;

// ChatGPT draws nothing new in a tab in the background (#410, 2026-11-19: an
// answer stayed undrawn until the tab was shown). One answered but not drawn
// is put in front of its window for a moment and asked again; the tab that
// was in front comes back, unless the person moved on meanwhile. The window
// itself is not raised: one off screen still draws nothing (#457). What the
// page last answered in front; null when it was not asked there.
async function drawnInFront(tabId, ask, backgroundOnly = false, claim) {
  // Every tab made active from here on, before anything is asked of Chrome
  // (round 7 review P2-05): those of its window but this one are the
  // person's doing. Its window is known only once Chrome says, so they are
  // kept till then.
  const seen = [];
  const onActivated = (info) => seen.push(info);
  chrome.tabs.onActivated.addListener(onActivated);
  try {
    const tab = await chromeSays(() => chrome.tabs.get(tabId));
    if (!tab || tab.active) return null;
    const chosen = () =>
      seen.filter((i) => i.windowId === tab.windowId && i.tabId !== tabId);
    const moved = () => chosen().length > 0;
    const active = { active: true };
    // Whether its window had the focus: put back only while that is as it was.
    const focused = async () =>
      (await chromeSays(() => chrome.windows.get(tab.windowId)))?.focused;
    const before = await focused();
    if (backgroundOnly && before !== false) return null;
    const fronts = await chromeSays(() =>
      chrome.tabs.query({ ...active, windowId: tab.windowId }),
    );
    // The person chose a tab meanwhile: this one is not put over it.
    if (!Array.isArray(fronts) || moved()) return null;
    const front = fronts.find((t) => t.active);
    if (backgroundOnly && (!front || (await focused()) !== false || moved()))
      return null;
    // Not known to be in front in time, it is not read as if it were. The
    // ask is not over for that: Chrome may still put it in front.
    if (claim && !claim()) return null;
    const putting = Promise.resolve()
      .then(() => chrome.tabs.update(tabId, active))
      .catch(() => null);
    const put = await chromeSays(() => putting);
    // The person moved in its window from the start (#518, owner
    // 2026-11-24): nothing is put back, theirs not either, and nothing is
    // read. Who made the last move is not guessed: Chrome does not say, and
    // a guess put tabs over the person's choice (#507 review P2-05). The
    // ChatGPT tab may stay in front; the person moves it.
    if (moved()) return null;
    // Not in front in time: watched `LATE_PUT` more. Come with the window
    // untouched, the tab that was in front comes back (#518).
    if (!put) {
      const late = await by(Date.now() + LATE_PUT, () => putting);
      if (late && front && !moved())
        await chromeSays(() => chrome.tabs.update(front.id, active));
      return null;
    }
    let answer = null;
    for (let tries = 0; put && tries < FRONT_TRIES && !answer?.told; tries++) {
      await new Promise((resolve) => setTimeout(resolve, FRONT_PAUSE));
      answer = (await ask().catch(() => null)) ?? answer;
    }
    // Put back only with no other tab of the window made active meanwhile,
    // this tab known to be in front of its window still, and the window's
    // focus known to be as it was: the person may have moved on, to another
    // tab, window or app, or come to this window, and not known, nothing is
    // moved (round 4 to 7 review P2-05). A tab in front of its window is no
    // sign the window is. Asked to the front with no word back, it may come
    // late: then it stays, rather than the two moves crossing. Looked at last,
    // right before the move back: a choice made while Chrome was asked counts.
    const after = await focused();
    const now = await chromeSays(() => chrome.tabs.get(tabId));
    const still = now?.active && !moved();
    if (front && still && typeof before === "boolean" && after === before)
      await chromeSays(() => chrome.tabs.update(front.id, active));
    return answer;
  } finally {
    chrome.tabs.onActivated.removeListener(onActivated);
  }
}
const FRONT_TRIES = 3;
const FRONT_PAUSE = 1500;
/** How long a put in front not answered in time is watched (#518). */
const LATE_PUT = 10000;

async function focus(conversation) {
  const tabId = tabFor(conversation);
  if (tabId === null) {
    return !!(await chromeSays(() =>
      chrome.tabs.create({ url: `${HOME}c/${conversation}`, active: true }),
    ));
  }
  const tab = await chromeSays(() =>
    chrome.tabs.update(tabId, { active: true }),
  );
  if (!tab) return false;
  return !!(await chromeSays(() =>
    chrome.windows.update(tab.windowId, { focused: true }),
  ));
}

// --- Ended relays' tabs (#542) -------------------------------------------------

/** The conversations PostPane says every handoff of which ended: their tabs
 * in the relay group are closed (#542). Every relay opened one and none was
 * closed: on 2026-11-25 Changhao's swap stood at 21–25 GB. */
let ended = new Set();
/** The handoffs PostPane says ended (#542 review P1-01): a tab one of them
 * opened is closed by it too, though its opening failed and no
 * conversation was ever known of it. */
let endedRelays = new Set();
/** The conversations a handoff not ended has: a tab of one is kept,
 * whatever opened it (review round 2, P2-09). */
let live = new Set();
/** The conversations being sent to, looked for, read or brought forward
 * now, by how many: a tab of one is not closed meanwhile. */
const inUse = new Map();

/** Which handoff's opening each conversation came of, as the tab `open`
 * made showed it when the opening was over: a handoff whose opening failed
 * knows none of them (#542 review P1-01). Kept in local storage, past the
 * browser starting again (round 2, P1-01 path C), the newest `STRAYS_MOST`. */
let strays = {};
const STRAYS_MOST = 200;
const straysRead = chrome.storage.local
  .get("strays")
  .then((kept) => (strays = { ...kept?.strays, ...strays }))
  .catch(() => {});
/** The tabs `open` made that showed no conversation when the opening was
 * over, by id: the handoff, the path they were at and when. Session storage,
 * which the browser empties as it starts again, when tab ids begin again
 * too: such a tab is not known then, and is not closed. */
let blank = {};
const blankRead = (chrome.storage.session?.get("blank") ?? Promise.resolve({}))
  .then((kept) => (blank = { ...kept?.blank, ...blank }))
  .catch(() => {});
/** The tabs `open` made whose tab Chrome did not say how it stood when the
 * opening was over, by id, with the request and what shows its
 * conversation is the handoff's: noted as soon as it does (round 3, P2-12). */
const unowned = new Map();

/** The conversations Changhao went on with himself after their relays
 * ended: their tabs are his now, and not closed (round 3, P2-11, owner
 * 2026-11-27). By conversation, each prompt of his not let go by when it
 * began (`{[promptId]: at}`, the newest `ASK_IDS`): one told late does not
 * stand in for another (round 7). Local storage, the newest `STRAYS_MOST`. */
let taken = {};
const takenRead = chrome.storage.local
  .get("taken")
  .then((kept) => (taken = { ...kept?.taken, ...taken }))
  .catch(() => {});

/** The prompts the extension is known to have put into each conversation,
 * by ChatGPT's id, the newest `ASK_IDS` (round 4, P1-05): known by the page
 * that sent them, as it still showed the conversation (`page.js` `press`),
 * or by their words (`heads`). Local storage, the newest `STRAYS_MOST`
 * conversations. */
let asks = {};
const ASK_IDS = 20;
const asksRead = chrome.storage.local
  .get("asks")
  .then((kept) => (asks = { ...kept?.asks, ...asks }))
  .catch(() => {});
/** What the extension sent, whose prompt is not known yet (round 5): the
 * words' first `HEAD` characters as the page draws them (`plain`), with and
 * without fence lines, the conversation they went into (null: one opened
 * with them), and when they began to go. A prompt beginning so there is the
 * extension's: an opening's only where none of the extension's is known yet
 * (#665 round 1, P1-02); no other is, however it came or when (not the next one heard of, nor one in
 * a tab being opened). The newest `HEADS_MOST`, a week at most. */
let heads = [];
const HEAD = 100;
const HEADS_MOST = 50;
const HEADS_FOR = 7 * 24 * 60 * 60 * 1000;
// Those past their week are let go as they are read, too (round 6), and
// those of before 0.2.22, which do not say where they went: they could be
// taken for another conversation's (#665 round 2, P1-02).
const headsRead = chrome.storage.local
  .get("heads")
  .then(
    (kept) =>
      (heads = [
        ...(kept?.heads ?? []).filter(
          (h) => "conversation" in h && Date.now() - h.at < HEADS_FOR,
        ),
        ...heads,
      ]),
  )
  .catch(() => {});
/** Words without what the page draws its own way: `page.js` `plain`. */
const drawn = (text, fences = true) =>
  (text ?? "")
    .split("\n")
    .filter((line) => fences || !line.trimStart().startsWith("```"))
    .join("")
    .replace(/[\s`]/g, "");

/** Notes that `text` begins to go, into `conversation` (null: a new one);
 * what it was noted as. Only words whose
 * first line names their request (「【驿窗送审 <request>】」, PostPane's
 * `book::tagged`) are noted: others alike are no proof (round 6, owner
 * 2026-11-27 「甲」). */
async function goingOut(text, conversation) {
  const loaded = await by(Date.now() + 1500, () => headsRead);
  const first = (text ?? "").split("\n", 1)[0];
  const named = /^【驿窗送审 [^】\n]+】$/.test(first);
  const entry = {
    head: named ? drawn(text).slice(0, HEAD) : "",
    unfenced: named ? drawn(text, false).slice(0, HEAD) : "",
    conversation,
    at: Date.now(),
  };
  if (!entry.head || !loaded) return entry;
  heads = [...heads.filter((h) => entry.at - h.at < HEADS_FOR), entry].slice(
    -HEADS_MOST,
  );
  chrome.storage.local.set({ heads }).catch(() => {});
  return entry;
}
/** The words noted as `entry` are not waited for any more: they did not
 * go, or their prompt is known. */
function outOf(entry) {
  if (!heads.includes(entry)) return;
  heads = heads.filter((h) => h !== entry);
  chrome.storage.local.set({ heads }).catch(() => {});
}
/** What of `heads` a prompt showing `words` in `conversation` is: the one
 * it begins as; none when two or more do, which of them is not known
 * (round 6). */
function headOf(words, conversation) {
  const shown = drawn(words);
  if (!shown) return undefined;
  const open = drawn(words, false);
  const there = (h) =>
    h.conversation === null
      ? !asks[conversation]?.length
      : h.conversation === conversation;
  const like = heads.filter(
    (h) =>
      there(h) &&
      (shown.startsWith(h.head) || (h.unfenced && open.startsWith(h.unfenced))),
  );
  return like.length === 1 ? like[0] : undefined;
}

/** The prompts of Changhao's whose hold on their conversation a prompt of
 * the extension's after them let go (round 6, P2-11), by conversation,
 * the newest `ASK_IDS`: told of again later (its answer done or stopped,
 * from another tab), they do not take it back. Local storage. */
let freed = {};
const freedRead = chrome.storage.local
  .get("freed")
  .then((kept) => (freed = { ...kept?.freed, ...freed }))
  .catch(() => {});
/** By conversation, when the latest words of the extension's known to be in
 * it began to go (round 8, P2-11): a prompt of Changhao's told of first only
 * after that, but begun before it, as its page says, is let go too. One
 * whose beginning is not known still holds it. Local storage, the newest
 * `STRAYS_MOST`. */
let ownedSince = {};
const ownedSinceRead = chrome.storage.local
  .get("ownedSince")
  .then((kept) => (ownedSince = { ...kept?.ownedSince, ...ownedSince }))
  .catch(() => {});

/** Prompt `promptId` in `conversation` is the extension's, its words begun
 * to go at `since`: noted; and a conversation Changhao went on with before
 * then is a relay's again (P2-11). One he went on with since is still his:
 * whose came last is not known (round 5). */
async function ownPrompt(conversation, promptId, since) {
  if (!conversation || !promptId) return;
  if (
    !(await by(Date.now() + 1500, () =>
      Promise.all([asksRead, takenRead, freedRead, ownedSinceRead]),
    ))
  )
    return;
  const ids = (asks[conversation] ?? []).filter((id) => id !== promptId);
  delete asks[conversation];
  asks[conversation] = [...ids, promptId].slice(-ASK_IDS);
  const all = Object.keys(asks);
  for (const old of all.slice(0, Math.max(0, all.length - STRAYS_MOST)))
    delete asks[old];
  chrome.storage.local.set({ asks }).catch(() => {});
  if (!(ownedSince[conversation] >= since)) {
    delete ownedSince[conversation];
    ownedSince[conversation] = since;
    const owned = Object.keys(ownedSince);
    for (const old of owned.slice(0, Math.max(0, owned.length - STRAYS_MOST)))
      delete ownedSince[old];
    chrome.storage.local.set({ ownedSince }).catch(() => {});
  }
  // His prompts begun before these words: let go; any begun after stand.
  const his = Object.entries(taken[conversation] ?? {});
  letGo(
    conversation,
    his.filter(([, at]) => at < since).map(([id]) => id),
  );
}

/** Changhao's prompts `ids` in `conversation` hold it no more, and are not
 * his again when told of again, from whichever tab (`freed`, round 9). */
function letGo(conversation, ids) {
  if (!ids.length) return;
  const mine = taken[conversation] ?? {};
  if (ids.some((id) => id in mine)) {
    const left = Object.entries(mine).filter(([id]) => !ids.includes(id));
    if (left.length) taken[conversation] = Object.fromEntries(left);
    else delete taken[conversation];
    chrome.storage.local.set({ taken }).catch(() => {});
  }
  const gone = (freed[conversation] ?? []).filter((id) => !ids.includes(id));
  delete freed[conversation];
  freed[conversation] = [...gone, ...ids].slice(-ASK_IDS);
  const freedAll = Object.keys(freed);
  for (const old of freedAll.slice(
    0,
    Math.max(0, freedAll.length - STRAYS_MOST),
  ))
    delete freed[old];
  chrome.storage.local.set({ freed }).catch(() => {});
}

/** Whether `conversation` is one a relay has, or had. */
const relays = (conversation) =>
  watched.has(conversation) ||
  live.has(conversation) ||
  ended.has(conversation) ||
  conversation in strays;

/** A prompt was begun, answered or stopped in `conversation`: one the
 * extension is not known to have put in is Changhao's own, and the
 * conversation his (round 3, P2-11; round 4 and 5, P1-05). Told by the
 * prompt's id and words, not by when it came: whether its relay ended may
 * be said before or after. A stopped answer whose beginning did not name
 * its prompt names the newest. One with no id tells nothing. */
async function goneOn(message) {
  const { conversation, phase } = message;
  const promptId =
    message.promptId ?? (phase === "stopped" ? message.newest : null);
  if (!["start", "complete", "stopped"].includes(phase)) return;
  if (!conversation || !promptId) return;
  await Promise.all([
    asksRead,
    headsRead,
    straysRead,
    takenRead,
    freedRead,
    ownedSinceRead,
  ]);
  if (asks[conversation]?.includes(promptId)) return;
  // Only a relay's conversation is looked at: words alike elsewhere take no
  // head away (round 6).
  if (!relays(conversation)) return;
  const head = headOf(message.prompt, conversation);
  if (head) {
    outOf(head);
    return ownPrompt(conversation, promptId, head.at);
  }
  // One whose hold was let go is not his again by being told again.
  if (freed[conversation]?.includes(promptId)) return;
  // When it began, as its page told it (a start's `at`, an end's
  // `begunAt`); else as heard, later than it was: let go later, not sooner.
  const told = phase === "start" ? message.at : message.begunAt;
  // Begun, as its page says, before words of the extension's since known to
  // be there: let go already, though first told of now (round 8); and so for
  // good, whatever another tab tells of it, before or after (round 9).
  if (Number.isFinite(told) && told < ownedSince[conversation])
    return letGo(conversation, [promptId]);
  const mine = taken[conversation] ?? {};
  const at = Math.min(
    Number.isFinite(told) ? told : Date.now(),
    mine[promptId] ?? Infinity,
  );
  if (mine[promptId] === at) return;
  const prompts = Object.entries({ ...mine, [promptId]: at })
    .sort(([, a], [, b]) => a - b)
    .slice(-ASK_IDS);
  delete taken[conversation];
  taken[conversation] = Object.fromEntries(prompts);
  const all = Object.keys(taken);
  for (const old of all.slice(0, Math.max(0, all.length - STRAYS_MOST)))
    delete taken[old];
  chrome.storage.local.set({ taken }).catch(() => {});
}

function keepStray(conversation, relay) {
  delete strays[conversation];
  strays[conversation] = relay;
  const all = Object.keys(strays);
  for (const old of all.slice(0, Math.max(0, all.length - STRAYS_MOST)))
    delete strays[old];
  chrome.storage.local.set({ strays }).catch(() => {});
}
function keepBlank() {
  chrome.storage.session?.set({ blank }).catch(() => {});
}

/** Notes whose tab `tabId` is, made by `open` under `request` ("<handoff
 * id>~<try>"), and looks at the ended relays' tabs again: it was passed over
 * while it opened (round 2, P1-01 path A). A conversation it shows is the
 * handoff's only as `proof` has it (round 4, P1-06): the one the opening
 * came to; or, `text` that may have gone, one whose page shows them as its
 * prompt. Any other is one Changhao moved the tab on to, and kept. */
async function own(tabId, request, proof = {}) {
  await noteOwner(tabId, request, proof);
  closeEnded();
}

/** Notes whose tab `tabId` is, as it stands now; false when Chrome does not
 * say (round 3, P2-12: not known is not gone), and it is tried again. */
async function noteOwner(tabId, request, proof) {
  const relay = request?.split("~")[0];
  if (!relay) return true;
  const tab = await tabNow(tabId);
  if (tab === undefined) {
    unowned.set(tabId, [request, proof]);
    return false;
  }
  unowned.delete(tabId);
  if (!tab) return true;
  const conversation = conversationOf(tab);
  await Promise.all([straysRead, blankRead]);
  if (conversation) {
    const shown =
      conversation === proof.conversation ||
      (!!proof.text &&
        !!(await proven(tabId, conversation, proof.text, null, false, 1)));
    if (shown) keepStray(conversation, relay);
  } else if (chatgptPath(tab) !== null) {
    blank[tabId] = { relay, path: chatgptPath(tab) };
    keepBlank();
  }
  return true;
}

/** `tabId` as Chrome has it; null when there is no such tab; undefined
 * when Chrome does not say in `CHROME_BY`, or fails for another reason. */
function tabNow(tabId) {
  return new Promise((done) => {
    const timer = setTimeout(() => done(undefined), CHROME_BY);
    chrome.tabs
      .get(tabId)
      .then(done, (error) =>
        done(/no tab/i.test(String(error?.message)) ? null : undefined),
      )
      .finally(() => clearTimeout(timer));
  });
}

/** A blank tab's page said it shows a conversation: whether that came of
 * the opening or of Changhao going to another cannot be told (round 3,
 * P1-04), so the tab is not known as the handoff's any more, and kept. */
function unblank(tabId, conversation) {
  if (!conversation || !(tabId in blank)) return;
  delete blank[tabId];
  keepBlank();
}

/** Runs `work` on `conversation` with its tabs kept open meanwhile; done,
 * they are looked at again (round 2, P2-10). */
async function using(conversation, work) {
  inUse.set(conversation, (inUse.get(conversation) ?? 0) + 1);
  try {
    return await work();
  } finally {
    const left = inUse.get(conversation) - 1;
    left ? inUse.set(conversation, left) : inUse.delete(conversation);
    if (!left) closeEnded();
  }
}

let closing = null;
let closeAgain = false;
/** How soon tabs that could not be closed are looked at again, while none
 * of the things that may let them be (an answer done, a page back, another
 * tab in front, work on it done) is heard of (#542 review P2-04). */
const CLOSE_AGAIN_MS = 5 * 60 * 1000;
let closeLater = null;
/** Closes the tabs of ended relays that may be closed now; asked again while
 * it runs, it runs once more after. */
function closeEnded() {
  if (!ended.size && !endedRelays.size) return;
  if (closing) {
    closeAgain = true;
    return;
  }
  closing = closeSome()
    .catch(() => true)
    .then((left) => {
      clearTimeout(closeLater);
      closeLater = left ? setTimeout(closeEnded, CLOSE_AGAIN_MS) : null;
    })
    .finally(() => {
      closing = null;
      if (closeAgain) {
        closeAgain = false;
        closeEnded();
      }
    });
}

/** The path of a chatgpt.com address a tab shows or is on its way to; null
 * at any other site. */
function chatgptPath(tab) {
  try {
    const url = new URL(tab.pendingUrl || tab.url || "");
    return url.origin === HOME.slice(0, -1) ? url.pathname : null;
  } catch {
    return null;
  }
}

/** The conversation a tab shows or is on its way to, if it is a chatgpt.com
 * conversation's address, a project's too (#542 review P2-05): where it goes
 * first, then where it is. */
function conversationOf(tab) {
  const path = chatgptPath(tab);
  return path?.match(/^(?:\/g\/[^/]+)?\/c\/([0-9a-f-]+)\/?$/)?.[1] ?? null;
}

/** What `tabId`'s page answers `message` with in `ALIVE_BY`; undefined when
 * it says nothing (an older script that does not know the question answers
 * nothing too). */
function pageSays(tabId, message) {
  return new Promise((done) => {
    const timer = setTimeout(() => done(undefined), ALIVE_BY);
    chrome.tabs
      .sendMessage(tabId, message)
      .then(done, () => done(undefined))
      .finally(() => clearTimeout(timer));
  });
}

/** Whether `tab` is to be closed, as it stands; "page" when only its page
 * saying it is still the blank one opened can tell. In the relay group,
 * not in front, not being opened, its conversation in no work now nor a
 * handoff's not ended; and the tab of a conversation that ended, or of one
 * an ended handoff's opening came to, or a blank tab an ended handoff
 * opened still at the same chatgpt.com path. No conversation is not the
 * same as the one it had none of (round 2, P1-03): another site, or a tab
 * not known as blank, is kept. */
function due(tab, relay) {
  if (!relay.has(tab.groupId) || tab.active || opening.has(tab.id))
    return false;
  const conversation = conversationOf(tab);
  if (conversation) {
    if (inUse.has(conversation) || live.has(conversation)) return false;
    if (taken[conversation]) return false;
    return ended.has(conversation) || endedRelays.has(strays[conversation]);
  }
  const mine = blank[tab.id];
  if (!mine || !endedRelays.has(mine.relay)) return false;
  return chatgptPath(tab) === mine.path && "page";
}

/** Closes each tab `due` says is to be: one Chrome unloaded holds no page,
 * and is closed when its conversation says whose it is; another only when
 * its page says it shows what it did, writes nothing and holds no words not
 * sent. Tabs outside the group, his own, are not looked at. Whether any was
 * left that may be closed later, or Chrome did not say. */
async function closeSome() {
  const groups = await chromeSays(() =>
    chrome.tabGroups.query({ title: GROUP }),
  );
  // Chrome not saying is not "no group" (round 2, P2-04).
  if (!Array.isArray(groups)) return true;
  if (!groups.length) return false;
  const relay = new Set(groups.map((group) => group.id));
  const tabs = await chromeSays(() => chrome.tabs.query({}));
  if (!Array.isArray(tabs)) return true;
  let left = false;
  // Tabs whose owner Chrome did not let be noted yet (round 3, P2-12).
  for (const [tabId, [request, proof]] of [...unowned])
    if (!(await noteOwner(tabId, request, proof))) left = true;
  await Promise.all([straysRead, blankRead, takenRead]);
  const close = async (tab, how) => {
    if (unloaded(tab)) {
      // A blank tab unloaded cannot say it is still the one opened.
      if (how === "page") return;
    } else {
      const shown = conversationOf(tab);
      const said = await pageSays(tab.id, {
        op: "closable",
        conversation: shown,
        own: await ownWords(shown),
        // A new chat's page may hold an earlier opening's words (#728).
        ...(shown === null && { prints: await openedPrints() }),
      });
      if (said !== true) return (left = true);
    }
    // As it stands now: brought forward, or taken on, since it was asked.
    const now = await chromeSays(() => chrome.tabs.get(tab.id));
    if (!now) return (left = true);
    if (!due(now, relay)) return;
    if (!(await chromeSays(() => chrome.tabs.remove(tab.id)))) left = true;
  };
  await Promise.all(
    tabs
      .map((tab) => [tab, due(tab, relay)])
      .filter(([, how]) => how)
      .map(([tab, how]) => close(tab, how)),
  );
  return left;
}

// A tab of an ended relay left in front is closed once Changhao makes
// another of its window active.
chrome.tabs.onActivated.addListener(() => closeEnded());

// --- Toolbar icon (#712) -----------------------------------------------------

// The extension works only by PostPane's watch list, told first on every
// connection (`attach`): coloured once it came on this port, grey till then,
// the title saying why. Told again as the port opens, the list comes and the
// port closes; Chrome keeps what was set while the worker sleeps.
let listed = false;
let iconShown = null;
const ICON_SIZES = [16, 32, 48, 128];
const icons = (suffix) =>
  Object.fromEntries(
    ICON_SIZES.map((size) => [size, `icons/${size}${suffix}.png`]),
  );

/** Why the extension does not work, from what Chrome said as the port
 * failed or closed: "connecting" while it is open and PostPane has not told
 * its list yet. */
function trouble(said) {
  if (said === "connecting") return "正在连接驿窗，还没收到驿窗的名单";
  if (/not found/i.test(said))
    return "Chrome 找不到驿窗的转接程序：驿窗没装好，或没在驿窗设置「智能体插件」里登记 ChatGPT 插件。插件会自动重连";
  if (/forbidden/i.test(said))
    return "驿窗的转接程序不认这个插件（登记的插件编号对不上）。插件会自动重连";
  if (/exited/i.test(said))
    return "驿窗没开，或和驿窗的连接断了。插件会自动重连";
  return `连不上驿窗${said ? `（Chrome：${said}）` : ""}。插件会自动重连`;
}

/** The icon and title for now: `said` is what Chrome said, while not
 * `listed`. */
function showState(said = "") {
  const { name, version } = chrome.runtime.getManifest();
  const title = listed
    ? `${name} ${version}\n正常：已连上驿窗，名单里 ${watched.size} 个会话`
    : `${name} ${version}\n有问题：${trouble(said)}`;
  const state = `${listed}\n${title}`;
  if (state === iconShown || !chrome.action) return;
  iconShown = state;
  // Not set (the worker going away): set again next time.
  const told = (call) => {
    try {
      Promise.resolve(call()).catch(() => (iconShown = null));
    } catch {
      iconShown = null;
    }
  };
  told(() => chrome.action.setIcon({ path: icons(listed ? "" : "-gray") }));
  told(() => chrome.action.setTitle({ title }));
}

// --- Status ------------------------------------------------------------------

let statusTimer = null;
function statusSoon() {
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    const conversations = [...watched].map((id) => {
      const tabId = tabFor(id);
      return {
        id,
        open: tabId !== null,
        hidden: tabId !== null && !!pages.get(tabId).hidden,
      };
    });
    post({ type: "tabs", conversations });
  }, 1000);
}

// --- Shadow read of ChatGPT's own data (#488) --------------------------------

// While PostPane's shadow switch is on, a reply is also read from the data
// chatgpt.com loads for itself (data.js, in the page's own world), and what
// that found is recorded. A trusted finish may prompt a DOM recheck only.
// Each prompt is read at most three times, each on something that happened:
// the page reported its reply, PostPane had it read again, 20 s after it was
// sent; a read is one request, or two when the prompt is further back. Only
// watched conversations, only while PostPane is connected. The page is
// called through chrome.scripting and answers the same way: nothing goes
// over the page's own messages, and what comes back is checked field by
// field before it is told (#488 review P1-01).
const DATA_SCRIPT = {
  id: "postpane-data",
  js: ["data.js"],
  matches: [`${HOME}*`],
  runAt: "document_start",
  world: "MAIN",
};
// Registered with it, in the same call: leaves a mark in the extension's own
// world of each page loaded with data.js, the evidence a read is trusted on
// (review round 4, P1-01).
const MARK_SCRIPT = {
  id: "postpane-mark",
  js: ["mark.js"],
  matches: [`${HOME}*`],
  runAt: "document_start",
  world: "ISOLATED",
};
const SCRIPTS = [DATA_SCRIPT, MARK_SCRIPT];
const IDS = SCRIPTS.map((script) => script.id);
const WRITING_AFTER = 20000;
// A read these answer pauses every read (#544, in place of #488's stop for
// good): signed out (401) until the page signs in anew, refused or too many
// (403, 429) for an hour, then one read tries again.
const HALT = [401, 403, 429];
const PAUSE = 60 * 60 * 1000;
// Reads and pages kept at most: the oldest go first.
const KEEP = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v) => typeof v === "string" && UUID.test(v);
const SALT = /^[0-9a-f]{32}$/;
const MARK = /^[0-9a-f]{16}$/;
let shadow = false;
// Reads paused: `{ status, at, until }` (403, 429), `{ status: 401, at,
// mark }` with the mark the page's sign-in left when it was refused; null
// while reading. The marks are made with `salt`, kept with the stops: a mark
// says only whether a sign-in is the same one, nothing of it leaves the
// page. One read tries at a time (`trying`).
let pause = null;
let salt = null;
let trying = false;
let stopsGeneration = -1;
const unread = new Set(); // conversations a read failed on: not read again
// Moved on by every switching: work begun before stops at its next step,
// and a switch-off waits for all of it (review P1-02).
let generation = 0;
const inflight = new Set();
// Kept so a restarted worker reads nothing twice (review P1-03, P2-05):
// what was read, `conversation:prompt` -> the whys; the prompt PostPane's
// words became in each conversation; and the pages data.js was put into
// after they loaded (`late`) or found a handle in already (`conflict`). Not
// restored, nothing is registered, put in or read, and none of it is
// written over.
let ledger = {};
let prompts = {};
let docs = {};
let ledgerOk = false;
const plain = (v) =>
  v === undefined || (!!v && typeof v === "object" && !Array.isArray(v));
const restored = chrome.storage.local
  .get(["shadowLedger", "shadowPrompts", "shadowDocs"])
  .then((kept) => {
    if (![kept.shadowLedger, kept.shadowPrompts, kept.shadowDocs].every(plain))
      return;
    ledger = kept.shadowLedger ?? {};
    prompts = kept.shadowPrompts ?? {};
    docs = kept.shadowDocs ?? {};
    ledgerOk = true;
  })
  .catch(() => {});
// The reads due 20 s after words went out: none outlives a switching
// (review round 4, P2-08).
const timers = new Set();
// Words sent, by conversation: only the latest one's prompt is kept as the
// conversation's (review P2-09).
const sends = new Map();

/** Keeps `work` among what a switch-off waits for. */
function track(work) {
  inflight.add(work);
  const done = () => inflight.delete(work);
  work.then(done, done);
  return work;
}

/** Drops the oldest of `kept` beyond KEEP. */
function trim(kept) {
  const names = Object.keys(kept);
  for (const name of names.slice(0, Math.max(0, names.length - KEEP)))
    delete kept[name];
}

/** Switches the shadow read, as PostPane says with each list. On: data.js
 * goes into chatgpt.com pages as they load, and into the ones open now;
 * until it is in all it could be, the switch-on is tried again with each
 * list (review P2-03). Off: it no longer goes in, and every copy in a page
 * is stopped; until each is known stopped, the switch-off is tried again
 * with each list (review P1-02). What was switched is what this extension
 * kept. */
function setShadow(on) {
  // What was begun before stops at once; the switching itself waits its turn,
  // so a switch-off never runs beside a switch-on (review P1-02).
  if (on !== shadow) {
    generation++;
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  }
  shadow = on;
  const gen = generation;
  const next = switching.then(() => applyShadow(on, gen));
  switching = next.catch(() => {});
  return next;
}
let switching = Promise.resolve();

/** Does what `setShadow(on)` asked, as of switching `gen`. Switched again
 * since, at any step, it stops there: the later switching does it (review
 * round 4, P1-02). A switch-off takes data.js out whenever anything of it
 * may be registered, whatever was kept. */
async function applyShadow(on, gen) {
  const stale = () => gen !== generation;
  await restored;
  if (stale()) return;
  const kept = await chrome.storage.local.get([
    "shadow",
    "shadowStops",
    "shadowDisarm",
    "shadowArm",
  ]);
  if (stale()) return;
  const was = kept.shadow === true;
  // On since before (a restarted worker told again): its stops still hold.
  // Restore once per switch. Replacing the in-memory pause on every
  // watch breaks the identity of the one permitted probe, and a stale
  // storage read could roll back a new refusal while it is being saved.
  if (on && was && stopsGeneration !== gen) {
    pause = pauseKept(kept.shadowStops);
    salt = SALT.test(kept.shadowStops?.salt ?? "")
      ? kept.shadowStops.salt
      : null;
    unread.clear();
    for (const id of kept.shadowStops?.unread ?? []) unread.add(id);
  }
  if (on !== was) {
    pause = null;
    salt = null;
    unread.clear();
    await chrome.storage.local.set({
      shadow: on,
      shadowStops: stops(),
      ...(on
        ? { shadowArm: { pending: true, all: true } }
        : { shadowDisarm: { pending: true } }),
    });
    if (stale()) return;
  }
  stopsGeneration = gen;
  // Registered again with each list; pages only as many as are left.
  if (on) {
    const left = !was
      ? { all: true }
      : kept.shadowArm?.pending
        ? kept.shadowArm
        : { failed: [] };
    await track(arm(left, gen));
  } else if (was || kept.shadowDisarm?.pending || (await registeredAny()))
    await disarm();
}

/** Whether anything of data.js is registered; not known counts as yes. */
async function registeredAny() {
  try {
    return (
      (await chrome.scripting.getRegisteredContentScripts({ ids: IDS }))
        .length > 0
    );
  } catch {
    return true;
  }
}

/** Registers data.js, and puts it into the pages `left` names (all, or the
 * ones it could not go into before). A discarded tab runs no page, and
 * loads with it registered. */
async function arm(left, gen) {
  const begun = gen;
  const stale = () => begun !== generation || !shadow;
  if (stale()) return;
  // What was read not known: nothing goes into any page, not even as it
  // loads; one registered before is taken out, and each copy in a page
  // stopped. Until both are known done, it is tried again with each list
  // (review P1-03, round 4).
  if (!ledgerOk) {
    const unregistered = await unregister();
    const { failed, unlisted } = await everyPage({ func: stopInPage });
    const live = failed.filter((tab) => !tab.discarded).map((tab) => tab.id);
    await chrome.storage.local.set({
      shadowArm: {
        pending: true,
        ledger: false,
        unregistered,
        failed: live,
        ...(unlisted && { unlisted: true }),
        at: Date.now(),
      },
    });
    return;
  }
  let registered = false;
  try {
    const there = await chrome.scripting.getRegisteredContentScripts({
      ids: IDS,
    });
    if (stale()) return;
    // Both or neither: data.js is not registered without its mark.
    if (there.length !== IDS.length) {
      if (there.length)
        await chrome.scripting.unregisterContentScripts({
          ids: there.map((script) => script.id),
        });
      if (stale()) return;
      await chrome.scripting.registerContentScripts(SCRIPTS);
    }
    registered = true;
  } catch {
    // Not registered: tried again.
  }
  if (stale()) return;
  const only = left?.all ? null : new Set(left?.failed ?? []);
  const failed = [];
  const tabs = await chromeSays(() => chrome.tabs.query({ url: `${HOME}*` }));
  if (!tabs) {
    await chrome.storage.local.set({
      shadowArm: {
        pending: true,
        registered,
        failed: [],
        unlisted: true,
        at: Date.now(),
      },
    });
    return;
  }
  for (const tab of tabs) {
    if (stale()) return;
    if (only && !only.has(tab.id)) continue;
    if (!(await putIn(tab.id, begun)) && !tab.discarded) failed.push(tab.id);
  }
  if (stale()) return;
  await chrome.storage.local.set({
    shadowArm: {
      pending: !registered || failed.length > 0,
      registered,
      failed,
      at: Date.now(),
    },
  });
}

/** Puts data.js into the page in `tabId` now, after it loaded: what it reads
 * there is not trusted, and from a page that had a handle already nothing
 * is taken (review P1-01). Not once switched since `begun`, nor while what
 * was kept is not known. Whether it went in. */
async function putIn(tabId, begun) {
  if (begun !== generation || !shadow || !ledgerOk) return false;
  const ran = await chromeSays(() =>
    chrome.scripting.executeScript({
      target: { tabId },
      files: DATA_SCRIPT.js,
      world: "MAIN",
    }),
  );
  const there = ran?.[0];
  if (!there) return false;
  if (there.documentId) {
    delete docs[there.documentId];
    docs[there.documentId] = there.result === "installed" ? "late" : "conflict";
    trim(docs);
    await chrome.storage.local.set({ shadowDocs: docs });
  }
  return true;
}

/** Runs `what` in the page's own world of every chatgpt.com tab: the
 * results, by tab, and the tabs it could not run in. */
async function everyPage(what) {
  const done = {};
  const failed = [];
  // Tabs not known: as if none could be reached (review round 5, P1-04).
  let tabs;
  try {
    tabs = await chromeSays(() => chrome.tabs.query({ url: `${HOME}*` }));
    if (!tabs) return { done, failed, unlisted: true };
  } catch {
    return { done, failed, unlisted: true };
  }
  for (const tab of tabs) {
    const ran = await chromeSays(() =>
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "MAIN",
        ...what,
      }),
    );
    if (ran) done[tab.id] = ran[0]?.result ?? null;
    else failed.push(tab);
  }
  return { done, failed };
}

/** Takes data.js out: no longer put into pages, and stopped in each one
 * open now. Stopping cuts short the reads on their way; once every read and
 * putting-in begun before the switch went off has ended, each page is
 * stopped again, for any copy those put in. A tab it could not reach that
 * is discarded has no page running, and loads without it; any other is
 * tried again later. */
async function disarm() {
  // Kept first, whatever started it: a worker stopped from here on takes
  // data.js out again when it starts (review round 5, P1-04).
  await chrome.storage.local.set({
    shadowDisarm: { pending: true, at: Date.now() },
  });
  await unregister();
  await everyPage({ func: stopInPage });
  await Promise.allSettled([...inflight]);
  // Whatever those registered or put in meanwhile is taken out too.
  const unregistered = await unregister();
  const { done, failed, unlisted } = await everyPage({ func: stopInPage });
  const live = failed.filter((tab) => !tab.discarded).map((tab) => tab.id);
  const pending = !unregistered || live.length > 0 || !!unlisted;
  await chrome.storage.local.set({
    shadowDisarm: {
      pending,
      unregistered,
      failed: live,
      ...(unlisted && { unlisted: true }),
      at: Date.now(),
    },
  });
  const stopped = Object.values(done).filter((r) => r?.stopped).length;
  post({
    type: "shadow",
    why: "off",
    at: Date.now(),
    outcome: pending ? "disarm-pending" : "disarmed",
    tabs: Object.keys(done).length,
    stopped,
    failed: live.length,
    unregistered,
  });
}

/** Takes data.js's registering (and its mark's) out: whether it is known
 * gone. */
async function unregister() {
  try {
    const there = await chrome.scripting.getRegisteredContentScripts({
      ids: IDS,
    });
    if (there.length)
      await chrome.scripting.unregisterContentScripts({
        ids: there.map((script) => script.id),
      });
    return !(await chrome.scripting.getRegisteredContentScripts({ ids: IDS }))
      .length;
  } catch {
    return false; // Left registered: tried again.
  }
}

// Run in the page's own world: no closure, only what is passed. The handle
// is found by its name, a property of the window nothing in the page can
// change once there; not through anything the page could swap, such as
// Symbol.for (review P1-01).
function stopInPage() {
  return window.__postpaneData?.stop() ?? { absent: true };
}
function readInPage(conversation, promptId) {
  const there = window.__postpaneData;
  return there ? there.read(conversation, promptId) : { outcome: "no-script" };
}
// Run in the extension's own world in the page, out of the page's reach:
// the token of data.js's sign mark.js kept as this page loaded, if any.
function loadedWithData() {
  const token = globalThis.postpaneDataToken;
  return typeof token === "string" ? token : null;
}
// Run in the page's own world: the handle's proof for `nonce`.
function proveInPage(nonce) {
  return window.__postpaneData?.prove?.(nonce) ?? null;
}
const TOKEN = /^[0-9a-f]{32}$/;
const hex = (bytes) =>
  [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

/** Whether what the page in `tabId`, document `documentId`, said can be
 * trusted (review P1-01, new cycle round 2): mark.js kept the token of
 * data.js's sign in that very document as it loaded, data.js was not put in
 * after, and the page's handle proves it knows that token, for a nonce made
 * now. A sign another extension put in comes with no token a handle of the
 * page could prove. Not known, not trusted. */
async function trustedPage(tabId, documentId) {
  if (!documentId || docs[documentId]) return false;
  const target = { tabId, documentIds: [documentId] };
  const marked = await chromeSays(() =>
    chrome.scripting.executeScript({ target, func: loadedWithData }),
  );
  const token =
    marked?.[0]?.documentId === documentId ? marked[0].result : null;
  if (typeof token !== "string" || !TOKEN.test(token)) return false;
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  const proved = await chromeSays(() =>
    chrome.scripting.executeScript({
      target,
      world: "MAIN",
      func: proveInPage,
      args: [nonce],
    }),
  );
  if (proved?.[0]?.documentId !== documentId) return false;
  const expected = hex(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`${token}:${nonce}`),
    ),
  );
  return proved[0].result === expected;
}

const stops = () => ({ paused: pause, unread: [...unread], salt });

/** The pause `kept` holds, if it is one. A worker of before #544 kept only
 * `halted`: paused an hour from now, as a refusal is. */
function pauseKept(kept) {
  const was = kept?.paused;
  const time = (v) => Number.isInteger(v) && v > 0;
  if (was?.status === 401 && time(was.at) && MARK.test(was.mark ?? ""))
    return { status: 401, at: was.at, mark: was.mark };
  if ((was?.status === 403 || was?.status === 429) && time(was.until))
    return { status: was.status, at: was.at, until: was.until };
  if (kept?.halted === true) {
    const at = Date.now();
    return { status: null, at, until: at + PAUSE };
  }
  return null;
}

// Run in the page's own world: the mark its sign-in makes with `salt`.
function markInPage(salt) {
  return window.__postpaneData?.marked?.(salt) ?? null;
}

/** The mark of the sign-in the page in `tabId` holds now, or null. */
async function markOf(tabId) {
  if (tabId === null) return null;
  if (!salt) {
    salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    await chrome.storage.local.set({ shadowStops: stops() });
  }
  const ran = await chromeSays(() =>
    chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: markInPage,
      args: [salt],
    }),
  );
  const mark = ran?.[0]?.result;
  return typeof mark === "string" && MARK.test(mark) ? mark : null;
}

/** Whether a read of `conversation` may go while paused, as the one that
 * tries again: a refusal's hour is over, or the page shows it signed in
 * anew since it was signed out. */
async function mayTry(conversation, probe) {
  if (probe.status !== 401) return Date.now() >= probe.until;
  const mark = await markOf(await tabShowing(conversation));
  return mark !== null && mark !== probe.mark;
}

/** Reads pause, as `status` says; PostPane is told, and logs it. */
async function paused(status, tabId) {
  const at = Date.now();
  pause =
    status === 401
      ? { status, at, mark: (await markOf(tabId)) ?? "0".repeat(16) }
      : { status, at, until: at + PAUSE };
  await chrome.storage.local.set({ shadowStops: stops() });
  post({
    type: "shadow",
    why: "pause",
    outcome: "paused",
    status,
    at,
    ...(pause.until ? { until: pause.until } : {}),
  });
}

/** A read tried while paused was not refused: reads go on, PostPane is
 * told, and logs it. */
async function resumed() {
  const was = pause;
  pause = null;
  await chrome.storage.local.set({ shadowStops: stops() });
  post({
    type: "shadow",
    why: "pause",
    outcome: "resumed",
    at: Date.now(),
    ...(Number.isInteger(was?.status) ? { status: was.status } : {}),
  });
}

/** Words went out to `conversation`: the prompt they became is the one its
 * reads look for, and the data is read once while the answer is written,
 * for that prompt, whatever was sent after (review P2-05). Words whose
 * prompt is not known leave none, and that read says so. */
async function wrote(conversation, result, sent = {}) {
  if (!result.ok || !conversation) return;
  await restored;
  // Off, or switched while the words went out: nothing is kept (review
  // P2-08); nor what the store holds not known.
  if (!shadow || !ledgerOk || sent.begun !== generation) return;
  const promptId = isId(result.promptId) ? result.promptId : null;
  // Words sent later came back first: theirs stays the conversation's.
  if (sent.ticket === undefined || sends.get(conversation) === sent.ticket) {
    if (promptId) prompts[conversation] = promptId;
    else delete prompts[conversation];
    trim(prompts);
    await chrome.storage.local.set({ shadowPrompts: prompts });
  }
  if (!shadow || sent.begun !== generation) return;
  // Read 20 s on only if not switched meanwhile (review round 4, P2-08).
  const timer = setTimeout(() => {
    timers.delete(timer);
    if (shadow && sent.begun === generation)
      shadowRead(conversation, "writing", {}, promptId);
  }, WRITING_AFTER);
  timers.add(timer);
}

/** What words going out to `conversation` now are, for `wrote`. */
function sending(conversation) {
  const ticket = (sends.get(conversation) ?? 0) + 1;
  if (conversation) sends.set(conversation, ticket);
  return { ticket: conversation ? ticket : undefined, begun: generation };
}

/** Reads `conversation` from the data, once per prompt for each `why`, and
 * with bounded follow-ups while still waiting (#734). Reports `beside` (what the page made of it).
 * The prompt is `named`, else the one the page's reply answers, else the
 * one PostPane's words became. It is marked read before it is read. A read
 * that failed ends the reads of that conversation; one signed out, refused
 * or over a limit pauses them all (`paused`), till one read tried again is
 * not refused, or the switch goes off and on. With no prompt known, nothing
 * is read. */
function shadowRead(conversation, why, beside = {}, named) {
  return track(readShadow(conversation, why, beside, named));
}

/** data.js can make two reads (TURNS=2, then WIDE=10 for an older prompt).
 * Allow 30 s per request plus 5 s to parse and fingerprint the responses. */
const READ_BY = 65000;

async function readShadow(conversation, why, beside, named) {
  const begun = generation;
  await restored;
  if (!shadow || !port || begun !== generation || stopsGeneration !== begun)
    return;
  if (!watched.has(conversation) || unread.has(conversation)) return;
  if (!pause) return readOnce(conversation, why, beside, named, begun);
  // Paused: one read at a time tries again, once it may; not refused, the
  // reads go on (#544).
  if (trying) return;
  trying = true;
  try {
    const probe = pause;
    if (!(await mayTry(conversation, probe))) return;
    if (begun !== generation || !shadow || !port || pause !== probe) return;
    await readOnce(conversation, why, beside, named, begun);
  } finally {
    trying = false;
  }
}

// Authorization comes only from the host. Keep the same object while
// the same wait continues, invalidate pending work even on pause/resume.
function updateAwaiting(pairs = [], previousTurns = []) {
  // This is a hint about a *specific* accepted answer, never evidence
  // for the current one. Do not infer it from cached prompts or lengths.
  const priors = new Map();
  for (const tuple of previousTurns ?? []) {
    if (!Array.isArray(tuple) || tuple.length !== 4) continue;
    const [id, current, prompt, answer] = tuple;
    if (!tuple.every(isId) || current === prompt) continue;
    priors.set(id, priors.has(id) ? null : { current, prompt, answer });
  }
  const next = new Map();
  for (const [id, prompt] of pairs) {
    if (!isId(id) || !isId(prompt) || !watched.has(id) || !live.has(id))
      continue;
    if (next.has(id)) {
      next.set(id, null);
      continue;
    }
    const old = awaiting.get(id);
    const prior = priors.get(id);
    const previous = prior?.current === prompt ? prior : undefined;
    if (old?.prompt === prompt) {
      // A refreshed watch must not reset the creation or retry budget.
      // Invalidate pending proofs if the pair has been withdrawn.
      if (
        old.previous?.prompt !== previous?.prompt ||
        old.previous?.answer !== previous?.answer
      )
        old.previous = undefined;
      next.set(id, old);
    } else next.set(id, { prompt, previous });
  }
  awaiting = next;
}

// The ledger survives worker suspension. Use only scheduled rereads,
// with no new polling loop. The first 8 follow-ups are at least 2 min
// apart, then at least 10 min, never more than 18 additional reads.
function reserveRead(whys, why, check, now) {
  if (!whys.includes(why)) return [...whys, why];
  // "complete" records a page report, not acceptance by the desk. The
  // desk can withdraw a partial answer and renew the same wait (#669).
  // Keep every prior reservation so renewal never resets the budget.
  if (!check || why !== "reread") return;
  const times = whys.filter(
    (w) => typeof w === "string" && w.startsWith("check@"),
  );
  if (!times.length || times.length >= 19) return;
  const last = Number(times.at(-1).slice(6));
  if (
    !Number.isFinite(last) ||
    now - last < (times.length <= 8 ? 2 : 10) * 60000
  )
    return;
  return [...whys, "check@" + now];
}

function finishedSignal(answer, prompt) {
  const f = answer.final;
  return (
    answer.trusted === true &&
    answer.status === 200 &&
    answer.outcome === "read" &&
    answer.askFound &&
    answer.exchange &&
    answer.written &&
    answer.asked === prompt &&
    answer.prompt === prompt &&
    isId(f?.id) &&
    f.chars > 0 &&
    f.status === "finished_successfully" &&
    f.complete === true &&
    f.endTurn === true &&
    f.finish === "stop"
  );
}

// The data supplies no words and never advances the handoff. If the
// only tab confirms the same turn is stuck, give the DOM one fresh,
// inactive copy. Never reload it, activate it, or reopen a closed tab.
async function checkPage(conversation, wait, messageId, current) {
  const previous = wait.previous;
  const usable = () =>
    current() &&
    previous === wait.previous &&
    messageId !== previous?.answer &&
    (!wait.progress || wait.progress.id === messageId);
  const ask = async (id) => {
    if (!usable()) return null;
    const proof = await by(Date.now() + ASK_BY, () =>
      chrome.tabs.sendMessage(id, {
        op: "rereadSame",
        conversation,
        promptId: wait.prompt,
        progress: { id: messageId, chars: wait.progress?.chars || 1 },
        verifyOnly: true,
        ...(previous && { previous }),
      }),
    );
    // The host can withdraw the wait during the content script's 600 ms
    // stability check. Only a still-current response may be handed on.
    if (!usable() || pages.get(id)?.conversation !== conversation) return null;
    // A content script from before verifyOnly already sent its own turn.
    // Do not ask it twice or fabricate a turn from its acknowledgement.
    if (proof?.told === true && proof.promptId === wait.prompt) return true;
    const msg = proof?.verified;
    if (
      msg?.type === "turn" &&
      msg.phase === "complete" &&
      msg.reread &&
      !msg.cut &&
      msg.conversation === conversation &&
      msg.promptId === wait.prompt &&
      msg.messageId === messageId &&
      typeof msg.reply === "string" &&
      msg.reply.trim() &&
      msg.reply.length >= (wait.progress?.chars || 1)
    ) {
      onPage(msg, { tab: { id } });
      return true;
    }
    if (
      (previous &&
        proof?.previousReply === previous.answer &&
        proof.promptId === previous.prompt) ||
      (proof?.missingView === true &&
        (!proof.promptId || proof.promptId === wait.prompt)) ||
      (proof?.stuck && proof.promptId === wait.prompt)
    )
      return "stuck";
    return false;
  };
  let stuck;
  for (const [id, page] of [...pages]) {
    if (page.conversation !== conversation) continue;
    const result = await ask(id);
    if (result === true) return true;
    if (result === "stuck") stuck = id;
  }
  if (stuck === undefined || !usable() || wait.made) return false;
  const allow = (open) => {
    if (
      !usable() ||
      open.length !== 1 ||
      open[0].id !== stuck ||
      open[0].active !== false ||
      open[0].pendingUrl ||
      pages.get(stuck)?.conversation !== conversation
    )
      return false;
    return true;
  };
  const { tabId, made } = await makeOnce(
    conversation,
    Date.now() + REACH_BY,
    allow,
  );
  // Definite refusal leaves the next scheduled check a chance. A timed
  // out create may yet deliver its tab, so it consumes the single slot.
  if (made) wait.made = true;
  if (tabId === undefined) return false;
  for (let n = 0; n < 3 && usable(); n++) {
    if (n) await new Promise((resolve) => setTimeout(resolve, REREAD_PAUSE));
    if ((await ask(tabId)) === true) return true;
  }
  return false;
}

// Only retry the DOM, and only alongside the next ordinary rereads.
// A fresh page may initially have an address but no visible history.
async function followSignal(conversation, wait) {
  if (wait?.checking) return wait.checking;
  if (!wait?.cue || !wait.cue.current() || wait.attempts >= 3) return;
  wait.attempts++;
  const { id, current } = wait.cue;
  wait.checking = using(conversation, () =>
    checkPage(conversation, wait, id, current),
  );
  try {
    if (await wait.checking) wait.cue = null;
  } finally {
    wait.checking = null;
  }
}

/** One read, as `readShadow` says; what it found, once told. */
async function readOnce(conversation, why, beside, named, begun) {
  const pausedAs = pause;
  const told = { type: "shadow", conversation, why, at: Date.now(), ...beside };
  // What was read is not known: nothing is read (review P1-03).
  if (!ledgerOk) return post({ ...told, outcome: "ledger-unavailable" });
  const fromPage = isId(beside.pagePromptId) ? beside.pagePromptId : null;
  // Of a conversation with no prompt known yet, the page's is kept for its
  // later reads; a late reply of an earlier prompt changes nothing.
  if (fromPage && !prompts[conversation]) prompts[conversation] = fromPage;
  const promptId =
    named !== undefined ? named : (fromPage ?? prompts[conversation] ?? null);
  const key = `${conversation}:${promptId ?? "none"}`;
  const whys = ledger[key] ?? [];
  const wait = awaiting.get(conversation);
  const check =
    wait &&
    wait.prompt === promptId &&
    (why === "writing" ||
      (why === "reread" &&
        named === promptId &&
        ["streaming", "undrawn", "stale", "waiting", "unloaded"].includes(
          beside.pageOutcome,
        )));
  // A permitted probe still spends the ordinary per-prompt budget.
  // Only the same wait AFTER recovery may use it to check the page.
  const eligible = () =>
    check &&
    shadow &&
    generation === begun &&
    !!port &&
    awaiting.get(conversation) === wait &&
    !unread.has(conversation);
  const mayRead = () => eligible() && pause === pausedAs;
  const current = () => eligible() && !pause;
  const repeated = whys.includes(why);
  if (
    repeated &&
    mayRead() &&
    why === "reread" &&
    !whys.some((w) => typeof w === "string" && w.startsWith("check@"))
  ) {
    // Legacy or paused first read: start a cooldown, without an extra request.
    ledger[key] = [...whys, "check@" + told.at];
    await chrome.storage.local.set({ shadowLedger: ledger });
    return;
  }
  const reserved = reserveRead(whys, why, mayRead() && !wait?.checked, told.at);
  if (!reserved) return;
  if (why === "reread" && check && !repeated) reserved.push("check@" + told.at);
  delete ledger[key];
  ledger[key] = reserved;
  trim(ledger);
  await chrome.storage.local.set({
    shadowLedger: ledger,
    shadowPrompts: prompts,
  });
  told.asked = promptId;
  const gone = () => begun !== generation || !shadow;
  const withdrawn = () =>
    gone() || pause !== pausedAs || (repeated && !mayRead());
  const superseded = () => post({ ...told, outcome: "superseded" });
  if (withdrawn()) return superseded();
  if (!promptId) return post({ ...told, outcome: "no-prompt" });
  const tabId = await tabShowing(conversation);
  if (withdrawn()) return superseded();
  if (tabId === null) return post({ ...told, outcome: "no-tab" });
  const ran = await by(Date.now() + READ_BY, () =>
    chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: readInPage,
      args: [conversation, promptId],
    }),
  );
  if (gone()) return superseded();
  const there = ran?.[0];
  let answer = there
    ? summary(there.result, promptId)
    : { outcome: "unreachable" };
  // What a page with a handle not this file's own says is not taken.
  // A page with no data.js said nothing of its own.
  if (there && docs[there.documentId] === "conflict")
    answer = { outcome: "conflict" };
  else if (there && answer.outcome !== "no-script") {
    answer.trusted = await trustedPage(tabId, there.documentId);
    if (gone()) return superseded();
  }
  // A page open since before the switch went on, missed when it was turned
  // on: data.js is put in now, and hears the page's sign-in on its next
  // request. What it reads there is not trusted.
  if (answer.outcome === "no-script") await putIn(tabId, begun);
  // Refused: every read pauses, unless a read beside this one paused them
  // first. Any other failure ends the reads of this conversation.
  const refused = answer.outcome === "http" && HALT.includes(answer.status);
  if (!refused && (answer.outcome === "http" || answer.outcome === "error")) {
    unread.add(conversation);
    await chrome.storage.local.set({ shadowStops: stops() });
  }
  post({ ...told, ...answer });
  if (pause === pausedAs) {
    if (refused) await paused(answer.status, tabId);
    else if (pausedAs && Number.isInteger(answer.status)) await resumed();
  }
  if (current() && !wait.checked && finishedSignal(answer, promptId)) {
    wait.checked = true;
    wait.cue = { id: answer.final.id, current };
    wait.attempts = 0;
    await followSignal(conversation, wait);
  }
  return answer;
}

// What a page may say of a read: these fields, of these kinds, and nothing
// else. Anything else makes it `invalid`, naming the fields (review P1-01).
// Kinds of a message are the words data.js names, or `other`.
const KINDS = {
  role: ["user", "assistant", "system", "tool"],
  channel: ["final", "analysis", "commentary"],
  status: [
    "finished_successfully",
    "in_progress",
    "finished_partial_completion",
  ],
  type: [
    "text",
    "thoughts",
    "reasoning_recap",
    "code",
    "multimodal_text",
    "execution_output",
  ],
  finish: ["stop", "max_tokens", "interrupted"],
};
const WORD = /^[a-z][a-z0-9_-]{0,39}$/i;
const count = (v) => Number.isInteger(v) && v >= 0 && v <= 1e9;
const flag = (v) => typeof v === "boolean";
const maybe = (test) => (v) => v === null || test(v);
const oneOf = (known) => maybe((v) => known.includes(v) || v === "other");
const OUTCOMES = [
  "read",
  "http",
  "error",
  "unreadable",
  "no-login",
  "other-conversation",
  "stopped",
  "limited",
  "no-script",
  "failed",
];
const SUMMARY = {
  outcome: (v) => OUTCOMES.includes(v),
  status: (v) => Number.isInteger(v) && v >= 100 && v <= 599,
  turns: (v) => v === 2 || v === 10,
  tries: (v) => v === 1 || v === 2,
  bytes: count,
  ms: count,
  hidden: flag,
  login: (v) => v === "same" || v === "other",
  messages: count,
  more: flag,
  asyncStatus: (v) => v === null || v === "other",
  asked: maybe(isId),
  askFound: flag,
  prompt: maybe(isId),
  after: count,
  exchange: maybe(flag),
  written: flag,
  missing: (v) =>
    Array.isArray(v) &&
    v.length <= 8 &&
    v.every((m) => typeof m === "string" && /^[a-z_.[\]]{1,48}$/i.test(m)),
  last: maybe((v) =>
    fits(v, {
      role: oneOf(KINDS.role),
      channel: oneOf(KINDS.channel),
      status: oneOf(KINDS.status),
      type: oneOf(KINDS.type),
    }),
  ),
  final: maybe((v) =>
    fits(v, {
      id: isId,
      status: oneOf(KINDS.status),
      endTurn: maybe(flag),
      complete: maybe(flag),
      finish: oneOf(KINDS.finish),
      chars: count,
      sha: (x) => typeof x === "string" && /^[0-9a-f]{16}$/.test(x),
    }),
  ),
};
const fits = (value, shape) =>
  !!value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.entries(value).every(([key, v]) => shape[key]?.(v));

/** What a page said of a read of `promptId`, if it is a summary and only
 * that: of the prompt asked, and found only as that one. */
function summary(raw, promptId) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return { outcome: "invalid", fields: [] };
  const bad = Object.entries(raw)
    .filter(([key, v]) => !SUMMARY[key]?.(v))
    .map(([key]) => (WORD.test(key) ? key : "?"));
  if ("asked" in raw && raw.asked !== promptId) bad.push("asked");
  if (raw.askFound === true && raw.prompt !== promptId) bad.push("askFound");
  if (bad.length || !("outcome" in raw))
    return { outcome: "invalid", fields: [...new Set(bad)].slice(0, 8) };
  return JSON.parse(JSON.stringify(raw));
}

// --- Content scripts ---------------------------------------------------------

chrome.runtime.onMessage.addListener(onPage);
function onPage(message, sender) {
  const tabId = sender.tab?.id;
  if (tabId === undefined) return;
  if (message.type === "sendStage") {
    const action = actions.get(message.trace);
    if (
      action?.tabId === tabId &&
      ["writing", "clicking", "clicked"].includes(message.stage)
    )
      action.mark(message.stage);
    return;
  }
  if (message.type === "page") {
    const page = {
      conversation: message.conversation,
      hidden: message.hidden,
      documentId: sender.documentId,
    };
    reports.set(tabId, page);
    pages.set(tabId, page);
    for (const check of waiters.get(tabId) || []) check(page);
    statusSoon();
    // A blank tab showing a conversation is not known as the handoff's (#542).
    unblank(tabId, message.conversation);
    // A page back, or moved on: an ended relay's may be closed now (#542).
    closeEnded();
  } else if (message.type === "turn") {
    // A new chat's first start, before it has an address, says nothing yet.
    if (!message.conversation) return;
    // The watch list can lag the first reply. A cut answer never goes
    // to an opening or relay, never drops a draft, and never ends a wait.
    // Keep personal chat reporting for identifiable non-relay words only.
    const pending = opening.get(tabId);
    if (message.cut) {
      if (watched.has(message.conversation)) {
        goneOn(message).catch(() => {});
        again(message.conversation);
        return;
      }
      if (pending && message.promptId)
        pending.cut = clockKey(message.conversation, message.promptId);
      if (pending || !message.prompt?.trim() || tagged(message.prompt)) return;
    } else if (
      pending?.cut &&
      message.phase === "complete" &&
      message.reply?.trim() &&
      pending.cut === clockKey(message.conversation, message.promptId)
    ) {
      pending.cut = null;
    }
    const home = homes.get(tabId);
    if (
      home &&
      !home.reply &&
      message.phase === "complete" &&
      !message.cut &&
      !message.reread &&
      message.promptId &&
      message.messageId &&
      message.prompt &&
      message.reply?.trim()
    ) {
      home.reply = {
        conversation: message.conversation,
        promptId: message.promptId,
      };
      saveAnswered(tabId).catch(() => {});
    }
    const wait = awaiting.get(message.conversation);
    if (
      wait &&
      ((message.phase === "complete" && message.promptId === wait.prompt) ||
        (message.phase === "start" &&
          message.promptId &&
          message.promptId !== wait.prompt))
    )
      awaiting.delete(message.conversation);
    // Answered, they are in the conversation: in the box, they would be his.
    if (message.phase === "complete")
      dropWords(message.conversation, message.promptId, !message.reread);
    // Which tab told it: a beginning whose prompt is not known yet is ended
    // only by the same tab's end (#507 review round 5, P1-04).
    const { webCopies, ...turn } = message;
    post({ ...turn, tab: tabId });
    webClock(message);
    // Asked by Changhao, not by PostPane: his tab now (#542); and an answer
    // done, its tab writes no more, and may be closed now, once that is known.
    goneOn(message)
      .catch(() => {})
      .then(() => {
        if (message.phase !== "start") closeEnded();
      });
    // A verified recovery already read this exact final signal. Do
    // not hit the server again immediately after it lifted a limit.
    const verifiedHere =
      message.reread &&
      wait?.checked &&
      wait.prompt === message.promptId &&
      wait.cue?.id === message.messageId;
    if (message.phase === "complete" && !verifiedHere)
      shadowRead(message.conversation, "complete", {
        pagePromptId: message.promptId ?? null,
        pageMessageId: message.messageId ?? null,
        pageChars: (message.reply ?? "").length,
      });
  } else if (message.type === "stale" && watched.has(message.conversation))
    // Words PostPane sent are back in the box: what the page shows is not
    // to be gone by (#669).
    again(message.conversation);
}

/** Reads `conversation` again, not asked by PostPane to: one read at a
 * time, however many signs the page gives of having been cut off. */
const rereading = new Set();
async function again(conversation) {
  if (rereading.has(conversation)) return;
  rereading.add(conversation);
  try {
    await using(conversation, () => reread(conversation));
  } finally {
    rereading.delete(conversation);
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  openingGone(tabId);
  homes.delete(tabId);
  stillStreams.delete(tabId);
  reports.delete(tabId);
  pages.delete(tabId);
  if (tabId in blank) {
    delete blank[tabId];
    keepBlank();
  }
  unowned.delete(tabId);
  statusSoon();
});

// A tab Chrome discards gets a new id (#507, Chromium 156): the one it had
// is no tab's from then on.
chrome.tabs.onReplaced.addListener((added, removed) => {
  openingGone(removed);
  stillStreams.delete(removed);
  reports.delete(removed);
  pages.delete(removed);
  // Still the handoff's, under the id Chrome gave it (#542).
  if (removed in blank) {
    blank[added] = blank[removed];
    delete blank[removed];
    keepBlank();
  }
  if (unowned.has(removed)) {
    unowned.set(added, unowned.get(removed));
    unowned.delete(removed);
  }
  statusSoon();
});

chrome.tabs.onUpdated.addListener((tabId, change) => {
  // A tab navigating away from chatgpt.com no longer runs our content script.
  if (change.url && !change.url.startsWith(HOME)) {
    openingGone(tabId);
    reports.delete(tabId);
    pages.delete(tabId);
    statusSoon();
  }
});

// A restarted worker has lost its tab map; ask the tabs already open, all at
// once and each for `ALIVE_BY`: one that says nothing (frozen) does not keep
// the rest from being listed (#507 review P1-01).
async function resync() {
  const tabs = await chromeSays(() => chrome.tabs.query({ url: `${HOME}*` }));
  if (!tabs) {
    statusSoon();
    return;
  }
  const ask = async (tab) => {
    const state = await by(Date.now() + ALIVE_BY, () =>
      chrome.tabs.sendMessage(tab.id, { op: "state" }),
    );
    if (!state || state === true) return;
    pages.set(tab.id, {
      conversation: state.conversation,
      hidden: state.hidden,
    });
    // Writing as this worker or PostPane starts again: PostPane forgot, and
    // holds words back by it (#507 review round 4, P1-04).
    if (state.streaming && state.conversation)
      post({
        type: "turn",
        phase: "start",
        conversation: state.conversation,
        title: state.title ?? "",
        promptId: state.writingFor ?? null,
        tab: tab.id,
        at: Date.now(),
        again: true,
      });
  };
  await Promise.all(tabs.map(ask));
  statusSoon();
}

// Installing, updating or reloading the extension gives the chatgpt.com tabs
// already open no content script, and cuts the old one off: replies in them
// went unreported until the tab was reloaded (#206). Put one in each; a tab
// that cannot take it (discarded, still loading) gets one when it loads.
chrome.runtime.onInstalled.addListener(async () => {
  // All at once, and each for so long: a frozen tab's is not done till it
  // runs again, and does not keep the rest waiting (#507 review P1-02).
  const tabs = await chromeSays(() => chrome.tabs.query({ url: `${HOME}*` }));
  if (!tabs) return;
  const until = Date.now() + ALIVE_AGAIN_BY;
  await Promise.all(tabs.map((tab) => scripted(tab.id, until)));
  resync();
});

chrome.storage.local.get("watched").then(({ watched: saved }) => {
  if (saved && !watched.size) watched = new Set(saved);
});
connect();
