// Runs in every chatgpt.com tab. Reports this tab's conversation and turn
// boundaries to the background, which forwards only conversations on
// PostPane's watch list. Page structure lives in page.js.
(() => {
  const page = globalThis.PostPanePage;
  // background.js injects this again into tabs already open when the
  // extension is installed, updated or reloaded, and into one that did not
  // say it is there (#507): a copy still running here steps aside, so the
  // page is reported once, and hands over what it was waiting on.
  const prior = globalThis.PostPaneContentStop?.();
  let stopped = false;
  // A copy left behind by a reload is cut off from the extension and every
  // send throws: it stops instead of failing silently on every change.
  const tell = (message) => {
    if (stopped) return;
    try {
      chrome.runtime.sendMessage(message).catch(() => {});
    } catch {
      stop();
    }
  };

  let conversation = page.conversationId(location.href);
  // Only a new chat acquiring its address continues across a URL change.
  // Keep negative evidence (old ids, cut sizes) even if the worker injects
  // between a navigation and the next sample of the outgoing document.
  const kept =
    prior?.conversation && prior.conversation !== conversation ? null : prior;
  let wasStreaming = page.streaming(document);
  let control = wasStreaming ? page.stopControl(document) : null;
  // Observations belong to one prompt in this instance, not a history read.
  let observation = null;
  // Time samples are optional. The prompt owning an answer and the
  // validity of a stability window are not inferred from those samples.
  let pendingPrompt = kept?.pendingPrompt ?? null;
  let pendingUnit = kept?.pendingUnit;
  let blank = kept?.blank;
  let fragment = kept?.fragment;
  let hiddenAtLoss = kept?.hiddenAtLoss;
  let earlier = kept?.earlier;
  // A fragment whose question id vanished is not a pairing. Exclusions
  // follow all three local identities, only for the original wait.
  const cutNodes = prior?.cutNodes ?? new WeakMap();
  const cutUnits = prior?.cutUnits ?? new Map();
  function cutTrace(reply, prompt, length = -1) {
    if (!prompt || !reply) return -1;
    const node = cutNodes.get(reply.node);
    const keys = [];
    if (reply.unit) keys.push(JSON.stringify([prompt, reply.unit]));
    if (reply.messageId)
      keys.push(JSON.stringify([prompt, null, reply.messageId]));
    const limit = Math.max(
      length,
      node?.prompt === prompt ? node.length : -1,
      ...keys.map((key) => cutUnits.get(key) ?? -1),
    );
    if (limit < 0) return -1;
    if (reply.node) cutNodes.set(reply.node, { prompt, length: limit });
    for (const key of keys) {
      if (cutUnits.get(key) === limit) continue;
      cutUnits.set(key, limit);
      if (cutUnits.size > 64) cutUnits.delete(cutUnits.keys().next().value);
    }
    return limit;
  }
  // A stop control can outlive its conversation. Until a fresh cycle,
  // an unchanged history answer on the destination isn't new writing.
  const promptPages = prior?.promptPages ?? new Map();
  // A virtualized list can drop the preceding question for one sample.
  // Retain its page only as a veto, never as a delivery receipt.
  const preceded = prior?.preceded ?? new Map();
  // Two histories may coexist briefly after a URL change. Such an
  // overlap vetoes that pair but cannot anchor later questions.
  const overlap = prior?.overlap ?? new Map();
  // Any later question in distinct slots may be the only one left
  // after the next redraw. Keep this order even without a stop control.
  function observeOrder() {
    if (!promptPages.size && !preceded.size) return;
    const here = page.conversationId(location.href);
    if (!here) return;
    let anchor;
    for (const slot of page.promptOrder(document)) {
      // An inferred relationship only propagates on its original route.
      // This also covers a new history painted before its URL changes.
      // Test every id against earlier slots before advancing the anchor.
      let local = false;
      let other;
      for (const id of slot) {
        const known = promptPages.get(id) ?? preceded.get(id);
        if (known) {
          if (known === here) local = true;
          else if (!preceded.has(id)) other = known;
          continue;
        }
        if (!anchor) continue;
        if (overlap.has(id)) {
          // Returning to the original route can supply new, independent
          // evidence: the earlier slot and its successor are here again.
          if (anchor !== here || overlap.get(id) !== here) continue;
          overlap.delete(id);
        }
        const order = anchor === here ? preceded : overlap;
        order.set(id, anchor);
        if (order.size > 64) order.delete(order.keys().next().value);
      }
      anchor = local ? here : (other ?? anchor);
    }
  }
  observeOrder();
  // The control may precede both the prompt and our first sample.
  // Observe the first pair without binding it to the outgoing URL.
  // The entire stop cycle can fit between two ordinary samples.
  let starting = prior?.starting;
  function startView() {
    const here = page.conversationId(location.href);
    observeOrder();
    const prompt = here && answeredPrompt();
    const reply = prompt && page.lastReply(document, true);
    return reply?.messageId && !page.behind(document)
      ? {
          here,
          prompt,
          messageId: reply.messageId,
          length: size(reply),
        }
      : { here };
  }
  function transition(here, held) {
    if (starting?.here && starting.here !== here) return starting;
    return held ? {} : null;
  }
  let crossing =
    prior && !kept
      ? transition(conversation, prior.wasStreaming && wasStreaming)
      : kept?.crossing;
  function grew(prompt, reply) {
    return (
      !!prompt &&
      !!reply?.messageId &&
      crossing?.prompt === prompt &&
      crossing.messageId === reply.messageId &&
      size(reply) > crossing.length
    );
  }
  function foreign(prompt) {
    const owner =
      promptPages.get(prompt) ?? preceded.get(prompt) ?? overlap.get(prompt);
    return !!owner && owner !== page.conversationId(location.href);
  }
  function locate(prompt) {
    const here = page.conversationId(location.href);
    if (
      crossing ||
      !prompt ||
      !here ||
      here !== conversation ||
      promptPages.has(prompt) ||
      foreign(prompt)
    )
      return;
    promptPages.set(prompt, here);
    if (promptPages.size > 64)
      promptPages.delete(promptPages.keys().next().value);
  }
  // A fresh stop-control cycle may precede the new question by one or
  // more samples. Keep that fact until the pending question changes.
  let restarted =
    kept?.restarted ||
    (wasStreaming && kept?.wasStreaming === false && pendingPrompt);
  function pending(id, keepHistory = false) {
    if (pendingPrompt !== id) {
      if (id) earlier = page.priorTurns(document, id, earlier);
      restarted = null;
      blank = null;
      hiddenAtLoss = null;
    }
    if (!id && !keepHistory) earlier = null;
    locate(id);
    // A named generation on this route is independent evidence. It
    // must still exclude the outgoing turn when the URL changes first.
    if (id && !crossing && promptPages.get(id) === conversation)
      preceded.delete(id);
    pendingPrompt = id;
    pendingUnit = id ? page.promptUnit(document) : null;
    if (fragment?.prompt !== id) fragment = null;
  }
  const answerPrompts = prior?.answerPrompts ?? new Map();
  // The DOM may lose an answer id, replace its node, or reuse a slot
  // for a new answer. Local references can veto a transfer, never prove
  // completion. A fresh explicit id has its own prompt.
  const byNode = prior?.byNode ?? new WeakMap();
  const byUnit = prior?.byUnit ?? new Map();
  const unitOf = (reply) =>
    reply?.unit &&
    JSON.stringify([page.conversationId(location.href), reply.unit]);

  function knownOwner(reply) {
    if (earlier?.answer(reply)) return false;
    if (reply?.messageId) return answerPrompts.get(reply.messageId);
    const node = byNode.get(reply?.node);
    const unit = byUnit.get(unitOf(reply));
    // Conflicting local traces veto every prompt until a real id appears.
    if (node !== undefined && unit !== undefined && node !== unit) return false;
    return node ?? unit;
  }

  function compatible(prompt, reply, waiting = pendingPrompt) {
    if (foreign(prompt) || (waiting && prompt !== waiting)) return false;
    const owner = knownOwner(reply);
    return owner === undefined || owner === prompt;
  }

  function belongs(prompt, reply) {
    return compatible(prompt, reply) && (!crossing || grew(prompt, reply));
  }

  // A disconnect between navigation and the next sample sees the new
  // document's words but may still have the outgoing page's wait.
  function canRecordCut(prompt, reply) {
    const here = page.conversationId(location.href);
    return compatible(
      prompt,
      reply,
      conversation && conversation !== here ? null : pendingPrompt,
    );
  }

  function differentAnswer(reply) {
    return (
      pendingPrompt &&
      fragment?.messageId &&
      reply.messageId &&
      fragment.messageId !== reply.messageId
    );
  }

  // Readings at injection, active checks and mutation observations all
  // contribute to the same per-document exclusions.
  const unresolved = prior?.unresolved ?? new Map();
  const cutSizes = prior?.cutSizes ?? new Map();
  const cutSamples = prior?.cutSamples ?? new Map();
  function remember(prompt, reply) {
    if (stopped || !reply) return;
    // Until the sampled URL catches up, keep only *known* exclusions.
    // Even a historical slot can lose its explicit id in that gap.
    if (conversation && conversation !== page.conversationId(location.href))
      prompt = null;
    const id = reply.messageId;
    // A rejected answer can still be the bridge between two redraws.
    // Carry forward an existing exclusion even in a partial view. Never
    // infer a new pairing there, or transfer it to known history.
    let owner = knownOwner(reply);
    if (
      pendingPrompt &&
      cutUnits.size &&
      (owner === undefined || owner === pendingPrompt)
    )
      cutTrace(reply, pendingPrompt);
    const reliable =
      prompt &&
      !foreign(prompt) &&
      (!pendingPrompt || prompt === pendingPrompt) &&
      !page.behind(document);
    if (owner === undefined) {
      if (!reliable) return;
      owner = prompt;
    }
    // Every reliable reading counts, including the stop edge, takeover,
    // a receipt check or a reread between two regular stream samples.
    if (reliable && owner === prompt && unresolved.has(prompt))
      retainInterrupted(prompt, reply);
    if (reliable && owner === prompt && differentAnswer(reply)) {
      // A temporary id can give way to a real one. Preserve what was
      // actually read for that id, even if it vanishes before the loss.
      const readings = (fragment.readings ??= new Map());
      const text = letters(reply);
      if (text.length >= (readings.get(id)?.length ?? 0))
        readings.set(id, text);
      if (readings.size > 32) readings.delete(readings.keys().next().value);
    } else if (reliable && owner === prompt) {
      locate(prompt);
      const words = letters(reply);
      fragment = {
        prompt,
        readings: fragment?.prompt === prompt ? fragment.readings : undefined,
        messageId:
          id ?? (fragment?.prompt === prompt ? fragment.messageId : null),
        length: Math.max(
          words.length,
          fragment?.prompt === prompt ? fragment.length : 0,
        ),
      };
      if (crossing && (crossing.prompt !== prompt || crossing.messageId !== id))
        crossing = {
          prompt,
          messageId: id,
          length: words.length,
        };
    }
    if (id && !answerPrompts.has(id)) {
      answerPrompts.set(id, owner);
      if (answerPrompts.size > 32)
        answerPrompts.delete(answerPrompts.keys().next().value);
    }
    if (reply.node) byNode.set(reply.node, owner);
    const unit = unitOf(reply);
    if (unit && byUnit.get(unit) !== owner) {
      byUnit.set(unit, owner);
      if (byUnit.size > 32) byUnit.delete(byUnit.keys().next().value);
    }
  }

  // A receipt check or an empty stop may be the first reliable view.
  function readReply() {
    const reply = page.lastReply(document, true);
    if (reply && !stopped) remember(answeredPrompt(), reply);
    return reply;
  }

  let writingCycle = 0;
  let checking = 0;
  function afterPause(check) {
    const cycle = writingCycle;
    checking++;
    setTimeout(() => {
      checking--;
      check(cycle === writingCycle);
    }, 600);
  }
  // Replies that render without a turn here (the history loading after the
  // page) are not news: a reply counts once this page saw a stop button or
  // sent something itself. Put in while one is being written (the extension
  // installed, updated or reloaded), that one is news once it ends (#356).
  // A copy that stepped aside knew which reply it told last, and whether
  // one is due (words it sent, not answered yet): with those, a page that
  // was only slow to answer loses no reply to the script put in again.
  // When first injected mid-answer, done deliberately suppresses the
  // start's prompt id. It does not erase the visible answer's owner.
  const initial = readReply();
  let reported = kept
    ? kept.reported
    : wasStreaming
      ? null
      : (initial?.messageId ?? null);
  // How long that reply was as told: the same one written on since, its end
  // seen again, is told again, whole (#669).
  let reportedChars = kept
    ? (kept.reportedChars ?? Infinity)
    : (initial?.markdown.length ?? 0);
  let expecting = wasStreaming || !!kept?.expecting;
  // This page is not to be gone by until it is loaded again (#669): it says
  // itself that it was cut off; or the machine slept or the network went
  // while an answer was on its way, and what it shows may be the half it
  // got; or words it sent came back to the box. 2026-12-11 an answer cut
  // off by a closed lid was told as done.
  let stale = !!kept?.stale;
  // The stop control can appear before the first scheduled sample.
  // An outage in that gap belongs to this generation, not a prior one.
  let lostAtStart = !wasStreaming && !!kept?.lostAtStart;
  let alarmed = false;
  // The words PostPane last sent here, till they are answered, and whether
  // the box was seen without them since: only then are they back in it.
  let sentWords = kept?.sentWords ?? null;
  let gone = !!kept?.gone;
  // Words are on their way: going in, or send pressed a moment ago, seen to
  // begin or not, and not answered. Loaded again then, the page could take
  // its request with it. Shared with a copy put in as they go: the one that
  // sends them still says how that came out.
  const ON_ITS_WAY = 30000;
  // Over a copy from before that shared nothing: there may be some, and
  // Changhao may be at the page.
  const since = kept ? Date.now() : 0;
  const way = (globalThis.PostPaneWay ??= { going: 0, at: since, used: since });
  // The timer of `readLater` (PP754-P2-05).
  let later = null;
  // Words sent after the document lost its standing are still on their
  // way: the loss does not make it safe to load the page again under them.
  const onTheWay = () =>
    way.going > 0 ||
    ((!stale || (way.doubted && way.at >= way.lostAt)) &&
      Date.now() - way.at < ON_ITS_WAY);
  // A document that lost its connection (or slept with an answer on its
  // way), or moved on from one conversation to another, vouches for
  // nothing it shows from then on: the words, their owner and whether they
  // are whole are read again from a freshly loaded document of the
  // conversation (PP754-P1-37/38/39). Shared by every copy put into this
  // document; only a new document starts clean.
  const doubt = () => {
    way.doubted = true;
    way.lostAt = Date.now();
    stale = true;
  };
  const move = () => {
    way.moved = true;
    doubt();
  };
  if (prior?.conversation && prior.conversation !== conversation) move();
  else if (way.doubted) stale = true;
  // Changhao at the page just now: it is not loaded again under his hands.
  const IN_USE = 60000;
  const using = (event) => {
    if (!event.isTrusted) return;
    way.used = Date.now();
    way.action = (way.action ?? 0) + 1;
    way.touchedAt = way.used;
  };
  const HANDS = ["pointerdown", "keydown", "wheel", "paste", "drop"];
  // A trusted edit made outside an automated paste belongs to the person,
  // even when its words happen to match an earlier review.
  const edited = (event) => {
    if (!event.isTrusted || (way.going && way.action === way.submitAction))
      return;
    const draft = page.editedDraft(event.target);
    if (draft === null) return;
    way.draft = draft;
    using(event);
  };
  window.addEventListener("input", edited, true);
  for (const name of HANDS)
    window.addEventListener(name, using, { capture: true, passive: true });
  const inUse = () =>
    document.visibilityState !== "hidden" && Date.now() - way.used < IN_USE;
  // A page in the background runs its timers once a minute at least; a
  // longer silence is the machine asleep, or the page frozen.
  const BEAT = 20000;
  const SLEPT = 90000;
  // Kept with the document, not this copy: a copy put in after the machine
  // woke still sees the silence before it (PP754-P1-41).
  way.beaten ??= Date.now();
  // The newest prompt known to be answered here (#507 review round 5,
  // P1-04): an answer begins before its prompt is drawn, and the newest
  // prompt on the page is then the one before, answered already. A
  // beginning never names that one; it names its own once drawn.
  // Not handed over (a copy from before this change knows nothing of it, round 6
  // review P1-04) and writing already: the newest prompt shown may be the
  // one before, or this answer's own with its answer begun after it; which,
  // the page cannot tell, so it is taken as answered. A beginning then names
  // no prompt, and is ended by this tab's own end; one drawn later is named.
  let done =
    kept && "done" in kept
      ? kept.done
      : wasStreaming
        ? page.lastPromptId(document)
        : answeredPrompt();
  // The prompt the last beginning named (null: not known yet), and when it
  // was told.
  // How far apart the two reads of an answer stopped empty are (#526).
  const STOP_AGAIN = 2000;
  let begun = null;
  let begunAt = 0;
  let timer = null;

  // A redraw can replace the node, unit and id together. Retain a
  // bounded local comparison for an unchanged fragment of the same
  // question. This never leaves the document or vouches for a reply.
  function letters(reply) {
    return (reply.read ? reply.read() : reply.markdown).replace(/\s/g, "");
  }
  function size(reply) {
    return letters(reply).length;
  }
  function sample(prompt, reply, record = false) {
    if (!prompt || !reply?.markdown) return -1;
    return sampleText(prompt, letters(reply), record);
  }
  function sampleText(prompt, text, record) {
    const key = JSON.stringify([prompt, text]);
    const prior = cutSamples.get(key) ?? -1;
    if (record && prior < text.length) {
      cutSamples.set(key, text.length);
      if (cutSamples.size > 32)
        cutSamples.delete(cutSamples.keys().next().value);
    }
    return prior;
  }
  function markCut(prompt, messageId, length) {
    const keep = (key) => {
      const floor = Math.max(cutSizes.get(key) ?? 0, length);
      cutSizes.delete(key);
      cutSizes.set(key, floor);
      if (cutSizes.size > 64) cutSizes.delete(cutSizes.keys().next().value);
    };
    if (messageId) keep("a:" + messageId);
    if (prompt) keep("q:" + prompt);
  }
  function rememberCut(reply) {
    // The entire answer may be out of the DOM at disconnect. Keep the
    // size from the last reliable writing sample, not an older turn's.
    if (fragment) markCut(fragment.prompt, fragment.messageId, fragment.length);
    for (const [id, text] of fragment?.readings ?? []) {
      markCut(null, id, text.length);
      if (text) sampleText(fragment.prompt, text, true);
    }
    if (!reply) return;
    const owner = knownOwner(reply);
    // An unpaired fragment can veto that answer, never establish its
    // ownership. Only retain a question floor when the waiting question
    // itself is visible before it. Never borrow another turn's length.
    const visible = answeredPrompt();
    if (owner === false || (owner && pendingPrompt && owner !== pendingPrompt))
      return;
    // The entire question may be detached or the numbered placeholder
    // may have changed id. Keep a local exclusion even in that case.
    // A different id and unrelated text in the same slot may both
    // belong to history. Keep its id veto but do not spread its length
    // into the pending answer, even if their opening words coincide.
    const conflict = differentAnswer(reply);
    if (pendingPrompt && (owner === undefined || conflict))
      sample(pendingPrompt, reply, true);
    if (pendingPrompt && !conflict) cutTrace(reply, pendingPrompt, size(reply));
    const prompt = conflict
      ? null
      : (owner ?? (pendingPrompt === visible ? visible : null));
    markCut(prompt, reply.messageId, size(reply));
  }
  function incomplete(reply) {
    const prompt = page.lastPromptId(document);
    const lost = unresolved.get(prompt);
    if (lost && !lost.resumed?.has(reply?.messageId)) return true;
    if (!reply || (!cutSizes.size && !cutUnits.size && !cutSamples.size))
      return false;
    const limit = Math.max(
      cutTrace(reply, prompt),
      sample(prompt, reply),
      cutSizes.get("a:" + reply.messageId) ?? -1,
      cutSizes.get("q:" + prompt) ?? -1,
    );
    return limit >= 0 && size(reply) <= limit;
  }

  // Words may be painted into a disconnected shell before the next
  // sample. At resume keep only a veto, never a new answer owner.
  function retainInterrupted(prompt, reply, resumed = false) {
    const lost = unresolved.get(prompt);
    if (!lost || !reply || !canRecordCut(prompt, reply)) return false;
    const id = reply.messageId;
    if (lost.resumed?.has(id)) return false;
    const text = letters(reply);
    if (!text) return false;
    // An id can briefly replace the interrupted answer in the same
    // slot. Its own words can veto that id, never raise another's floor.
    markCut(null, id, text.length);
    sampleText(prompt, text, true);
    if (resumed && id && lostAtStart) {
      // The renewed cycle has its own lower bound, even if the site
      // replaced the placeholder id. A takeover can precede settle().
      lostAtStart = false;
      if (!wasStreaming) stale = !!way.doubted || navigator.onLine === false;
    }
    if (lost.id && lost.id !== id) {
      // A placeholder may genuinely be renumbered. Allow that id to
      // grow past its own first frame without releasing the original.
      if (resumed && id) {
        const ids = (lost.resumed ??= new Set());
        ids.add(id);
        if (ids.size > 32) ids.delete(ids.values().next().value);
      }
      return false;
    }
    if (id) lost.id = id;
    cutTrace(reply, prompt, text.length);
    return true;
  }
  function observeRestart() {
    // Connectivity is not a generation boundary. First observe the
    // old button leave, then the new cycle and its first visible text.
    if (!unresolved.size || stopped || way.leaving) return;
    const writing = page.streaming(document);
    if (!writing) {
      for (const lost of unresolved.values()) lost.ended = true;
    }
    const prompt = page.lastPromptId(document);
    const lost = unresolved.get(prompt);
    if (!lost || !page.answered(document) || page.behind(document)) return;
    const reply = page.lastReply(document, true);
    const resumed = writing && lost.ended;
    if (!retainInterrupted(prompt, reply, resumed) || !resumed) return;
    unresolved.delete(prompt);
  }
  function cutBeforeSample() {
    const reply = page.lastReply(document, true);
    const prompt = answeredPrompt();
    const latest = prompt ?? page.lastPromptId(document);
    const paired = prompt && reply && canRecordCut(prompt, reply);
    if (latest && (!paired || !size(reply))) {
      unresolved.set(latest, {
        ended: false,
        id: unresolved.get(latest)?.id ?? (paired ? reply.messageId : null),
      });
      if (unresolved.size > 64)
        unresolved.delete(unresolved.keys().next().value);
    }
    if (!reply || (latest && !canRecordCut(latest, reply))) return;
    const length = size(reply);
    markCut(null, reply.messageId, length);
    sample(prompt, reply, true);
    cutTrace(reply, prompt, length);
  }

  /** The way to ChatGPT was lost for a while. */
  function lost(event) {
    if (stopped || way.leaving) return;
    // A missed heartbeat on an idle page may be a throttled background
    // timer, not a loss; with nothing on its way, it vouches for nothing.
    if (event?.type === "offline") doubt();
    // Asleep with anything under way, it vouches for nothing either, and
    // that is settled before the address is compared: an address taken
    // later is exempt as a first one and would hide the sleep (P1-41).
    else if (
      wasStreaming ||
      expecting ||
      lostAtStart ||
      way.going ||
      sentLately() ||
      page.streaming(document) ||
      onTheWay()
    )
      doubt();
    // The current question can be absent or replaced with history at
    // disconnect. Invalidate the restart evidence of every unfinished
    // wait, independently of what the list happens to display.
    if (event?.type === "offline" && unresolved.size) {
      const here = page.conversationId(location.href);
      const active =
        page.streaming(document) ||
        (here === conversation && (wasStreaming || expecting));
      for (const [prompt, previous] of unresolved) {
        // Preserve only an already delivered id on an idle or unrelated
        // page. A new generation of the same question starts from zero.
        const finished = previous.finished;
        const keep = finished && (!active || finished.here !== here);
        unresolved.set(prompt, {
          id: previous.id,
          ended: false,
          ...(keep && { finished, resumed: new Set([finished.id]) }),
        });
      }
    }
    if (conversation !== page.conversationId(location.href)) {
      // URL and DOM need not move together. Capture only a negative
      // observation. Do not settle, announce a start or register any
      // owner here. A missed heartbeat cannot date the loss at all.
      if (event?.type === "offline" && page.streaming(document))
        cutBeforeSample();
      return;
    }
    // A long idle interval alone may predate a completely new answer.
    // Only an actual offline event gives us the DOM at the moment of loss.
    if (
      !wasStreaming &&
      ((event?.type === "offline" && page.streaming(document)) || onTheWay())
    )
      lostAtStart = true;
    if (lostAtStart || wasStreaming || expecting || way.going || sentLately()) {
      doubt();
      if (pendingPrompt && page.behind(document))
        hiddenAtLoss = page.lastPromptId(document);
      // The destination DOM can also precede the address. Until the
      // first stream sample, a disconnect must not assign its question
      // to the outgoing conversation either.
      if (lostAtStart && !pendingPrompt) cutBeforeSample();
      else rememberCut(readReply());
    }
  }
  // Words still on their way at the last beat before a silence: sent no
  // more than `ON_ITS_WAY` before it, or after it. Words sent long before,
  // whose answer was never told as theirs, are not (PP754-P2-07).
  const sentLately = () => !!way.at && way.beaten - way.at < ON_ITS_WAY;
  function beat() {
    const now = Date.now();
    if (now - way.beaten > SLEPT) lost();
    way.beaten = now;
  }
  const beating = setInterval(beat, BEAT);

  function answeredPrompt() {
    return page.answered(document) ? page.lastPromptId(document) : null;
  }

  /** The prompt an answer being written now answers, when the page shows it. */
  function writingFor() {
    if (crossing) return null;
    const id = page.lastPromptId(document);
    // A partial redraw can briefly leave the previous question as the
    // last visible one while the new answer is already being painted.
    if (
      foreign(id) ||
      page.behind(document) ||
      (pendingPrompt && id !== pendingPrompt)
    )
      return null;
    return id && id !== done ? id : null;
  }

  function report() {
    tell({
      type: "page",
      conversation,
      hidden: document.visibilityState === "hidden",
      streaming: wasStreaming,
    });
  }

  function tellStart(extra = {}) {
    begun = writingFor();
    if (begun) pending(begun);
    begunAt = extra.at ?? Date.now();
    tell({
      type: "turn",
      phase: "start",
      conversation,
      title: page.title(document),
      prompt: page.lastPrompt(document),
      promptId: begun,
      ...extra,
      at: begunAt,
    });
  }

  function tellComplete(reply, extra = {}) {
    reported = reply.messageId;
    reportedChars = reply.markdown.length;
    beat();
    const prompt = page.lastPromptId(document);
    expecting = false;
    sentWords = null;
    // Only an answer known whole, to a prompt newer than the one shown when
    // the words went, ends their time on the way: a cut one, or an older
    // turn's drawn again, says nothing of them (PP754-P1-42).
    if (!stale && !(prompt && prompt === way.sentAfter)) way.at = 0;
    remember(prompt, reply);
    // A stable, delivered replacement can be read again after an idle
    // outage. Keep rejecting its displaced placeholder. A later active
    // interruption is still subject to the ordinary cut checks.
    const lost = unresolved.get(prompt);
    if (!stale && lost?.resumed?.has(reply.messageId)) {
      lost.finished = {
        here: page.conversationId(location.href),
        id: reply.messageId,
      };
      lost.resumed = new Set([reply.messageId]);
    }
    if (
      !stale &&
      !extra.reread &&
      prompt &&
      promptPages.get(prompt) === conversation
    )
      preceded.delete(prompt);
    pending(null);
    crossing = null;
    cancelStop();
    lostAtStart = false;
    done = prompt ?? done;
    tell(completion(reply, extra));
    observation = null;
  }

  function completion(reply, extra) {
    const prompt = page.lastPrompt(document);
    // Count visible user turns only. This is never a delivery receipt and a
    // diagnostic failure must not prevent the reply from reaching the host.
    const request =
      extra.webDoneAt && /^【驿窗送审 ([^】\n]+)】/.exec(prompt)?.[1];
    if (request) {
      try {
        const ids = page.marked(document, request).marked;
        if (ids.length && ids.includes(page.lastPromptId(document)))
          extra.webCopies = Math.min(2, ids.length);
      } catch {
        /* no measurement */
      }
    }
    return {
      type: "turn",
      phase: "complete",
      conversation: page.conversationId(location.href),
      title: page.title(document),
      prompt,
      ...(prompt === null && { unreadable: true }),
      // Which prompt it answers, by ChatGPT's id (#410): PostPane holds the
      // answer to the words it sent by it, not by how the page draws them.
      promptId: page.lastPromptId(document),
      reply: reply.markdown,
      messageId: reply.messageId ?? null,
      // Maybe only the half the page got before it was cut off (#669).
      ...(stale && { cut: true }),
      // When the turn it ends began, as told here (#542 round 7): its
      // prompt's, not when this is heard.
      ...(begunAt && begun === page.lastPromptId(document) && { begunAt }),
      at: Date.now(),
      ...extra,
    };
  }

  /** Nothing written after the newest prompt, the page not writing: no
   * reply after it, or only an empty placeholder (#526, G-36). */
  function unwritten() {
    if (page.streaming(document)) return false;
    return !page.answered(document) || !readReply()?.markdown.trim();
  }

  /** The stop button went away on the answer to `prompt`: read twice,
   * `STOP_AGAIN` apart, with nothing written and the same newest prompt,
   * the answer was stopped before a word of it (#526, owner 2026-11-24).
   * Told so, PostPane holds no words back for it; nothing else hears it. */
  let emptyStop = null;
  let stopTimer;
  function cancelStop() {
    clearTimeout(stopTimer);
    emptyStop = null;
  }

  function watchStop(prompt, previous) {
    cancelStop();
    const check = previous
      ? { ...previous }
      : {
          here: page.conversationId(location.href),
          prompt,
          from: pendingPrompt,
          newest: prompt ?? pendingPrompt ?? page.lastPromptId(document),
          began: !prompt || prompt === begun ? begunAt : 0,
        };
    emptyStop = check;
    if (check.from && check.newest && check.newest !== check.from)
      blank = check.newest;
    const cycle = writingCycle;
    const read = (second, delay = 600) => {
      if (emptyStop !== check) return;
      if (
        stopped ||
        way.leaving ||
        cycle !== writingCycle ||
        check.here !== page.conversationId(location.href) ||
        wasStreaming ||
        page.streaming(document)
      )
        return cancelStop();
      // Neither an empty answer nor a change of owner can be established
      // from a partial view. Restart both reads, spacing out long waits.
      if (
        page.behind(document) ||
        page.lastPromptId(document) !== check.newest
      ) {
        stopTimer = setTimeout(read, delay, false, Math.min(delay * 2, BEAT));
        return;
      }
      if (!unwritten()) return cancelStop();
      if (!second) {
        stopTimer = setTimeout(read, STOP_AGAIN, true);
        return;
      }
      cancelStop();
      const { newest, began } = check;
      if (newest && pendingPrompt && pendingPrompt === check.from)
        pending(null, true);
      tell({
        type: "turn",
        phase: "stopped",
        conversation,
        promptId: check.prompt,
        newest,
        prompt: page.lastPrompt(document),
        ...(began && { begunAt: began }),
        at: Date.now(),
      });
    };
    stopTimer = setTimeout(read, 600, false);
  }

  // A click on its scroll-to-bottom button does nothing while the tab is not
  // shown (ChatGPT draws nothing then, #410); it takes effect once the tab is
  // shown, and the newest turn drawn then is told (#544, chatgpt.com
  // 2026-11-30). Clicked again each second for a while, in case one is lost.
  let revealing = null;
  function revealEnd(tries = 10) {
    page.reveal(document);
    clearTimeout(revealing);
    revealing = setTimeout(() => {
      revealing = null;
      if (tries > 1 && expecting && !stopped && page.behind(document))
        revealEnd(tries - 1);
    }, 1000);
  }

  function advances(id, forEmptyStop = false) {
    if (
      !id ||
      id === pendingPrompt ||
      id === done ||
      foreign(id) ||
      promptPages.has(id) ||
      earlier?.questions.has(id) ||
      page.behind(document)
    )
      return false;
    // A still later turn may already follow the blank replacement
    // before the second empty-stop read. It must not wait for that read.
    const later =
      page.followsPrompt(document, pendingPrompt) ||
      (blank && page.followsPrompt(document, blank));
    if (earlier?.oldQuestion(document)) {
      if (!later || !earlier.recycled?.(document)) return false;
      const answer = page.writingAnswer(document, id);
      return (
        !!answer?.messageId &&
        knownOwner(answer) === undefined &&
        size(answer) > 0
      );
    }
    if (later) return true;
    if (
      restarted !== pendingPrompt ||
      id === hiddenAtLoss ||
      !pendingUnit ||
      pendingUnit !== page.promptUnit(document)
    )
      return false;
    // In a reused slot an old answer can linger until the next id is
    // drawn. A known third turn (even under a changed question id) is
    // history, not a replacement. Its control cannot take over our wait.
    const answer = page.writingAnswer(document, id);
    const owner = knownOwner(answer);
    if (owner !== undefined && owner !== pendingPrompt) return false;
    if (!answer || !size(answer)) return forEmptyStop;
    return true;
  }

  function settle() {
    if (stopped) return;
    beat();
    observeOrder();
    const now = page.conversationId(location.href);
    control = page.stopControl(document);
    const streaming = !!control;
    const observedAt = Date.now();
    if (streaming && !wasStreaming) crossing = null;
    if (now !== conversation) {
      cancelStop();
      observation = null;
      if (conversation) {
        // A different existing conversation. Its history isn't a reply
        // to the previous page, and its next turn owns a new wait.
        crossing = transition(now, streaming && wasStreaming);
        writingCycle++;
        pending(null);
        restarted = null;
        begun = done = reported = sentWords = null;
        begunAt = reportedChars = 0;
        wasStreaming = expecting = lostAtStart = alarmed = gone = false;
        move();
      }
      conversation = now;
      report();
      // A new conversation (a relay opens one) gets its address after the
      // reply began on the home page, where the start had no conversation to
      // name: tell it again now that it has one.
      if (now && streaming && wasStreaming) tellStart();
    }
    if (streaming) {
      // Before the first cut receipt settles, a fragment may have filled
      // an empty shell. A reappearing button cannot vouch for that text.
      if (
        !wasStreaming &&
        stale &&
        expecting &&
        (pendingPrompt || begun || done) === page.lastPromptId(document)
      )
        rememberCut(readReply());
      expecting = true;
    }
    // The stop control can precede the next question. Its first
    // sample may even be the stop edge. A different visible id alone
    // (a redraw of an older turn) cannot displace the pending prompt.
    if (streaming && !wasStreaming) restarted = pendingPrompt;
    if (pendingPrompt && expecting) {
      const id = page.lastPromptId(document);
      if (advances(id)) {
        pending(id);
        cancelStop();
      }
    }
    const seen = streaming ? null : readReply();
    // The stop button appeared and disappeared before this sample.
    // Only a growing pair across the navigation can open this wait.
    if (
      !expecting &&
      seen &&
      starting &&
      crossing &&
      belongs(answeredPrompt(), seen)
    ) {
      expecting = true;
      reported = null;
    }
    if (!expecting && !streaming) {
      const id = seen?.messageId ?? reported;
      if (id !== reported) reportedChars = seen?.markdown.length ?? 0;
      reported = id;
      const answered = answeredPrompt();
      done = answered ?? done;
    }
    // Written from here on as the page sees it.
    if (streaming && !wasStreaming) {
      cancelStop();
      writingCycle++;
      stale = !!way.doubted || lostAtStart || navigator.onLine === false;
      lostAtStart = false;
    }
    // Cut off, as the page says; or words drawn as a prompt as send was
    // pressed are back in the box: ChatGPT never had them, or never said so
    // (#669). Told once: PostPane's page is loaded again to see.
    const held = page.holdsOwn(document, sentWords);
    if (!held) gone = true;
    const back = !streaming && gone && held;
    // Broken off as it wrote: no answer either, whatever stands there.
    const ended = (wasStreaming || expecting) && page.broke(document);
    const cut = !streaming && (page.cutOff(document) || ended);
    if (back) sentWords = null;
    if (back || cut) stale = true;
    if (!streaming && (wasStreaming || expecting)) {
      if (stale) rememberCut(seen);
      else if (incomplete(seen)) stale = true;
    }
    if (back || (cut && !alarmed)) tell({ type: "stale", conversation: now });
    alarmed = cut;
    const writing = streaming ? writingFor() : null;
    if (streaming && !wasStreaming) tellStart();
    // Its prompt drawn after the answer began: the beginning is told again,
    // naming it, so its own end is the one that ends it.
    // The same turn: told as beginning when it did.
    else if (writing && writing !== begun)
      tellStart({ again: true, at: begunAt });
    if (streaming) {
      // A script injected during writing can see the answer id only
      // later; even a start that names no prompt must retain this pair.
      const visible = writing || page.lastPromptId(document);
      const answer = visible && page.writingAnswer(document, visible);
      if (visible) remember(visible, answer);
      else readReply();
      observation =
        now && begun && !stale && writing === begun && belongs(writing, answer)
          ? {
              prompt: begun,
              webWritingAt: Date.now(),
              updates: answer?.updates,
            }
          : null;
    } else if (observation) {
      if (stale || observation.prompt !== page.lastPromptId(document))
        observation = null;
      else if (wasStreaming) observation.webDoneAt = observedAt;
    }
    // A finished turn is a stop button that went away, or a reply this page has
    // not reported yet: a background tab may never be sampled mid-stream.
    const fresh =
      expecting && !streaming && (seen?.messageId ?? null) !== reported;
    // Stopped before a word was written (#526): no end comes of it.
    if (!streaming && wasStreaming && !crossing) {
      // A replacement with no answer node may have stopped empty.
      // Check it twice without transferring ownership of any reply.
      const latest = page.lastPromptId(document);
      watchStop(
        pendingPrompt && advances(latest, true)
          ? latest
          : (pendingPrompt ?? begun),
      );
    }
    if (!streaming && (wasStreaming || fresh)) {
      const prompt = page.lastPromptId(document);
      const ended = wasStreaming;
      const observed = observation;
      // The last chunk may still be rendering when the stop button goes away.
      afterPause((stable) => {
        if (
          !stable ||
          stopped ||
          way.leaving ||
          page.streaming(document) ||
          now !== page.conversationId(location.href) ||
          prompt !== page.lastPromptId(document)
        )
          return;
        // Scrolled away from the end (#544), the last reply drawn is an
        // older turn's. One PostPane waits on is drawn by going to the end,
        // and told when it is; Changhao's own turn is left where he reads.
        if (page.behind(document)) {
          if (expecting) revealEnd();
          return;
        }
        const reply = readReply();
        if (!reply) return;
        // Told already, unless it was written on since.
        const again = !!reply.messageId && reply.messageId === reported;
        if (again && !(ended && reply.markdown.length > reportedChars)) return;
        // An empty reply is ChatGPT's placeholder, and one that changed since
        // is still being written: the answer fills the same message id, so
        // reporting either now would lose it. A later change samples again.
        if (
          !seen ||
          !reply.markdown.trim() ||
          reply.markdown !== seen.markdown ||
          reply.messageId !== seen.messageId
        )
          return;
        // A reply before the newest prompt is an older turn's: a stop button
        // seen by mistake must not make it news (#356 P1-02).
        if (!page.answered(document) || !belongs(prompt, reply)) return;
        // A cutoff can appear after the stop edge, before the next ordinary
        // sample. Preserve the existing cut receipt, never certify the words.
        beat();
        if (
          navigator.onLine === false ||
          page.cutOff(document) ||
          page.broke(document)
        ) {
          stale = true;
          if (!alarmed) tell({ type: "stale", conversation: now });
          alarmed = true;
        }
        if (incomplete(reply)) stale = true;
        if (stale) rememberCut(reply);
        const { webWritingAt, webDoneAt } = observed ?? {};
        tellComplete(
          reply,
          observed === observation &&
            !stale &&
            !!reply.messageId &&
            webDoneAt >= webWritingAt
            ? { webWritingAt, webDoneAt }
            : {},
        );
      });
    }
    starting = null;
    wasStreaming = streaming;
  }

  // Sample at most every 400 ms while the page changes, never postponing: a
  // streaming page changes without pause, and a background tab's timers are slow.
  const soon = () => {
    timer ??= setTimeout(() => {
      timer = null;
      settle();
    }, 400);
  };
  const observer = new MutationObserver((records) => {
    if (stopped || way.leaving) return;
    const appeared = !wasStreaming && records.some(page.addedStop);
    const promptChanged = page.redraws(records, (answer) =>
      remember(null, answer),
    );
    if (promptChanged) observeOrder();
    if (unresolved.size) observeRestart();
    if (appeared && page.streaming(document)) starting ??= startView();
    // A throttled background timer can miss the stop edge for seconds.
    // While writing, inspect only the previously observed button. If it
    // was just redrawn, keep the ordinary sampling rate.
    if (wasStreaming && control) {
      if (!control.isConnected || !page.isStop(control))
        control = page.stopControl(document);
      else if (observation?.updates?.(records))
        observation.webWritingAt = Date.now();
    }
    // A resume cancels both natural and requested reads. Even if it
    // ended in this same mutation batch we need a fresh 600ms window.
    const resumed = appeared && (checking > 0 || !!emptyStop);
    if (resumed) {
      restarted = pendingPrompt;
      writingCycle++;
      if (emptyStop) watchStop(emptyStop.prompt, emptyStop);
      observation = null;
    }
    if ((wasStreaming && !control) || resumed) {
      clearTimeout(timer);
      timer = null;
      settle();
    } else soon();
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: page.WATCHED,
    attributeOldValue: true,
  });

  // A page on its way out (the tab loaded again, or moved on) hides as it
  // goes, after `pagehide`: said then, it is taken for the page coming in,
  // which is not there yet (#509, Chromium 156). Back from the cache
  // (`pageshow`), it is there again.
  // The successor shares the in-flight count. Only legacy attempts can
  // finish across reinjection (#670). A traced attempt belongs to the
  // script instance that can answer submitStatus for it.
  way.listening = true;
  way.leaving ??= false;
  const hidden = () => way.leaving || report();
  const left = () => {
    way.leaving = true;
    cancelStop();
    writingCycle++;
    observation = null;
  };
  const back = (event) => {
    way.leaving = false;
    // Kept frozen while away and shown again: what it shows is as old as
    // when it left, and it vouches for nothing until loaded anew (#754).
    if (event.persisted) {
      doubt();
      report();
    }
  };
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", left);
  window.addEventListener("pageshow", back);
  window.addEventListener("offline", lost);
  // The address can leave a conversation and come back between two
  // samples (A to B to A): every move counts, not only the one a sample
  // happens to see.
  // Each move is judged by the address it leaves, as the document shows
  // it then, not by the last sample: a new chat's page may take its first
  // address and move on before any sample (PP754-P1-40). Only the first
  // address the document ever takes is no move.
  way.named ||= !!page.conversationId(location.href);
  const moving = (event) => {
    if (stopped) return;
    const from = page.conversationId(location.href);
    const to = page.conversationId(event.destination?.url ?? "");
    if (from ? to !== from : way.named) move();
    if (to) way.named = true;
  };
  globalThis.navigation?.addEventListener("navigate", moving);

  /** Whether this page shows `conversation`, writes nothing and holds no
   * words of Changhao's in hand: loading it again or closing it loses
   * nothing (#509 round 1 P1-03, #542). `own`: the words PostPane last sent
   * there, which in the box are not his (#669); on a new chat's page, nor
   * are an earlier opening's words chatgpt.com put back, word for word as
   * one of `prints` (#728). Only asked of such a page to close it: one is
   * never loaded again to be read. */
  const idleFor = async (command) => {
    const left =
      command.conversation === null
        ? await page.leftBefore(document, command.prints)
        : "";
    // Looked at after the fingerprint was made: `drafting` holds the box
    // to just what it was (#729 review P1-03).
    return !inUse() && !busyWith(command, left);
  };
  /** Why this page is not idle for `conversation`, as `idleFor` tells:
   * PostPane hears it, so a page that will not be loaded again says why
   * (#702: on 2026-12-12 only a look at the page could tell). `left`: an
   * earlier opening's words found in a new chat's box, as `drafting` takes
   * them (#728). */
  const busyWith = ({ conversation, own }, left = "") =>
    page.conversationId(location.href) !== conversation
      ? "elsewhere"
      : page.streaming(document)
        ? "writing"
        : onTheWay()
          ? "sending"
          : page.drafting(
                document,
                way.draft ? [] : (own ?? sentWords),
                way.draft ? "" : left,
              )
            ? "draft"
            : null;

  // Not loaded again only because words are on their way, a page that
  // vouches for nothing asks to be read again as soon as they are not: else
  // nothing comes back to it before the host's own reread, minutes later
  // (PP754-P2-05).
  const readLater = () => {
    if (later || !stale || stopped) return;
    const check = () => {
      later = null;
      if (stopped || way.leaving) return;
      if (onTheWay()) later = setTimeout(check, 1000);
      else
        tell({
          type: "stale",
          conversation: page.conversationId(location.href),
        });
    };
    later = setTimeout(check, 1000);
  };

  /** Whether ChatGPT can be reached now: loaded again without it, the page
   * would be lost to an error page no script runs in (#669). Any answer
   * will do; nothing of the sign-in goes with the question. */
  const reachable = () =>
    fetch(`${location.origin}/`, {
      method: "HEAD",
      cache: "no-store",
      credentials: "omit",
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    }).then(
      () => true,
      () => false,
    );
  // One read-only receipt per script. Losing the response channel does
  // not authorize another submission. Never cache exception text or words.
  let lastAttempt = null;
  let writing = null;
  function onCommand(command, _sender, reply) {
    // A silence since the last beat is a sleep known before any answer is
    // vouched for (PP754-P1-41).
    beat();
    if (conversation && conversation !== page.conversationId(location.href))
      settle();
    if (command.op === "submitStatus") {
      reply(
        !stopped && lastAttempt?.trace === command.trace
          ? (lastAttempt?.result ?? null)
          : null,
      );
      return false;
    }
    if (command.op === "submit") {
      const traced = typeof command.trace === "string" && command.trace;
      if (traced && !("verify" in command)) {
        const respond = reply;
        const attempt = { trace: command.trace };
        lastAttempt = attempt;
        reply = (result) => {
          const { detail, ...receipt } = result;
          attempt.result = receipt;
          respond(result);
        };
      }
      // Words for a conversation go into no other (#507 review P1-03): the
      // tab may show another since it was asked whether it is there. Looked
      // to here, and by page.js before each thing it does to the box. A
      // conversation of null: words that open one go from a new chat's page
      // only, not one Changhao moved the tab on to (#542 round 4, P1-06).
      const here = () => page.conversationId(location.href);
      const bound = "conversation" in command;
      const opening = command.conversation === null;
      const target =
        opening && page.openingTarget(command.target ?? location.href);
      const shows = () =>
        (!bound || here() === command.conversation) &&
        (!opening ||
          (!!target && page.openingTarget(location.href) === target));
      if (!shows()) {
        reply({ ok: false, reason: "other-conversation", pressed: false });
        return false;
      }
      // A delayed write can arrive after the same request is visible.
      // Even a partial or older occurrence permits only a receipt check.
      const checking = "verify" in command;
      const words = checking ? command.verify : command.text;
      const request = /^【驿窗送审 ([^】\n]+)】(?:\n|$)/.exec(words)?.[1];
      const matches =
        (checking || traced) &&
        request &&
        page.marked(document, request).marked;
      if (checking || matches?.length) {
        const id = page.lastPromptId(document);
        const answer = page.answered(document) && readReply();
        const found =
          bound &&
          command.conversation &&
          !stopped &&
          !way.leaving &&
          !stale &&
          navigator.onLine !== false &&
          !page.cutOff(document) &&
          !page.broke(document) &&
          !page.behind(document) &&
          id &&
          matches?.length === 1 &&
          matches[0] === id &&
          // A prompt alone can be an optimistic echo while offline (#669).
          (!answer || (belongs(id, answer) && !incomplete(answer))) &&
          ((page.streaming(document) && writingFor() === id) ||
            !!answer?.markdown?.trim()) &&
          page.matchesPrompt(document, words);
        // An independent receipt can win while the first command still
        // waits for an editor. Retire only that write, even if its prompt
        // is later scrolled out of the DOM. Never cancel another command.
        if (
          found &&
          checking &&
          command.cancelTrace &&
          writing?.trace === command.cancelTrace &&
          writing.request === request
        )
          writing.controller.abort();
        reply(
          found
            ? { ok: true, promptId: id }
            : { ok: false, reason: "send-failed" },
        );
        return false;
      }
      if (
        traced &&
        (!Number.isSafeInteger(command.until) || Date.now() >= command.until)
      ) {
        reply({ ok: false, reason: "timeout", pressed: false });
        return false;
      }
      const reportStage = (stage) => {
        if (traced) tell({ type: "sendStage", stage, trace: command.trace });
      };
      // Keep this guard across awaits, reinjection and the gap between tries.
      const action = way.action;
      const controller = new AbortController();
      const untouched = () =>
        (!traced ||
          (!stopped &&
            !controller.signal.aborted &&
            // A delayed prompt body can arrive without a change of turn id.
            (!request || !page.marked(document, request).marked.length))) &&
        way.listening &&
        !way.leaving &&
        way.action === action &&
        !(command.retrySince && way.touchedAt >= command.retrySince);
      if (!untouched() || way.going) {
        reply({ ok: false, reason: "busy" });
        return false;
      }
      if (way.draft && page.drafting(document, [])) {
        reply({ ok: false, reason: "draft", pressed: false });
        return false;
      }
      const retry = command.retryTurn;
      const previous = way.retry;
      way.retry = null;
      if (previous) clearTimeout(previous.timer);
      // No retry in a new document, on a changed turn, or from an older
      // content script that could not prove which turn it started on.
      if (
        retry &&
        (!previous ||
          previous.stamp.key !== retry.key ||
          previous.stamp.prompt !== retry.prompt ||
          previous.stamp.answer !== retry.answer ||
          !previous.same())
      ) {
        previous?.close();
        reply({ ok: false, reason: "busy" });
        return false;
      }
      if (!retry) previous?.close();
      // A tab just loaded draws its turns a while after its frame (#782):
      // begun on before that, they would pass for ones come meanwhile.
      const undrawn =
        !retry && !!command.conversation && !page.hasPrompt(document);
      let turn = retry ? previous : null;
      globalThis.PostPaneHome?.abort();
      writing = { trace: command.trace, request, controller };
      way.draft = false;
      way.submitAction = action;
      way.going++;
      const { text, until, own } = command;
      // Opening one, an earlier opening's words chatgpt.com put back in the
      // new chat's box, word for word, are PostPane's too (#728).
      const prints =
        bound && command.conversation === null ? (command.prints ?? []) : [];
      const begin = async () => {
        const refused =
          undrawn &&
          (await page.drawn(
            document,
            until,
            shows,
            untouched,
            controller.signal,
          ));
        if (refused) return refused;
        turn ??= page.watchTurn(document, shows);
        // The newest prompt before these words: its answer drawn again is
        // not theirs (PP754-P1-42).
        way.sentAfter = page.lastPromptId(document);
        return page.submit(
          document,
          text,
          until,
          shows,
          own,
          prints,
          untouched,
          turn,
          reportStage,
          controller.signal,
        );
      };
      begin().then(
        (result) => {
          writing = null;
          way.going--;
          if (result.ok || result.pressed !== false) way.at = Date.now();
          if (result.ok) {
            expecting = true;
            sentWords = command.text;
            gone = !page.holdsOwn(document, sentWords);
            soon();
          }
          if (
            !retry &&
            command.retrySince &&
            !result.ok &&
            result.pressed === false &&
            ["send-failed", "composer-mismatch", "no-composer"].includes(
              result.reason,
            ) &&
            turn.reliable &&
            untouched() &&
            turn.same()
          ) {
            way.retry = turn;
            turn.timer = setTimeout(() => {
              if (way.retry === turn) way.retry = null;
              turn.close();
            }, 30000);
            reply({ ...result, retryTurn: turn.stamp });
          } else {
            turn?.close();
            reply(result);
          }
        },
        (error) => {
          turn?.close();
          writing = null;
          way.going--;
          way.at = Date.now();
          reply({ ok: false, reason: "send-failed", detail: String(error) });
        },
      );
      return true;
    }
    // PostPane heard nothing of a turn it waits on (#356): the newest reply,
    // once written, is told again; it counts once by its message id. One
    // before the newest prompt is an older turn's, never this one's answer.
    // Written means unchanged over the same 600 ms a finished turn waits.
    // `loaded`: the newest prompt shows with its answer after it, or one is
    // being written; a page that shows only a prompt yet (its history still
    // drawing) or nothing is asked again soon.
    if (command.op === "reread" || command.op === "rereadSame") {
      const sibling = command.op === "rereadSame";
      const here = page.conversationId(location.href);
      if (
        command.conversation &&
        page.conversationId(location.href) !== command.conversation
      ) {
        reply({ ok: false, reason: "other-conversation" });
        return false;
      }
      if (page.chatLimited(document)) {
        reply(
          sibling
            ? { ok: false }
            : {
                ok: true,
                loaded: false,
                limited: true,
                told: false,
                streaming: false,
              },
        );
        return false;
      }
      const ready = () => !page.streaming(document) && page.answered(document);
      const seen = readReply();
      const loaded = page.answered(document) || page.streaming(document);
      // What of the page PostPane cannot find (#548): read again, the
      // conversation holds its words.
      const shape = page.shape(document, true);
      const shown = shape.length ? { missing: shape } : {};
      // Not shown, it may have drawn nothing at all (#717: loaded again in a
      // minimized window): what it lacks is then no sign of ChatGPT's page.
      if (shape.length && document.visibilityState === "hidden")
        shown.away = true;
      // The newest prompt, when the page is at the conversation's end: an
      // earlier one of PostPane's says its last words are not there (#669).
      // A virtualized view can identify a reason to check another tab.
      // Never use its visible prompt to certify the newest reply.
      const behind = page.behind(document);
      const visiblePrompt = page.lastPromptId(document);
      const newest = behind ? null : visiblePrompt;
      if (newest) shown.promptId = newest;
      // A reply to the immediately preceding question can remain on
      // screen long after an acknowledged follow-up has finished.
      const previous = command.previous;
      const prior =
        previous?.prompt &&
        previous.prompt === visiblePrompt &&
        previous.current !== visiblePrompt &&
        previous.answer &&
        previous.answer === seen?.messageId &&
        ready() &&
        !page.broke(document) &&
        !page.cutOff(document) &&
        !stale &&
        !way.leaving &&
        !stopped &&
        !way.going &&
        !inUse() &&
        (!way.touchedAt || Date.now() - way.touchedAt >= IN_USE);
      const matches = (current) =>
        !sibling ||
        (!!command.conversation &&
          !!newest &&
          newest === command.promptId &&
          !!current?.messageId &&
          !!command.progress &&
          current.messageId === command.progress.id &&
          current.markdown.length >= command.progress.chars);
      if (
        sibling &&
        (!matches(seen) ||
          !ready() ||
          stale ||
          page.cutOff(document) ||
          page.broke(document) ||
          !seen?.markdown.trim() ||
          shape.some((x) => x !== "composer"))
      ) {
        if (
          prior &&
          command.verifyOnly &&
          command.promptId === previous.current &&
          command.progress?.id &&
          command.progress.id !== previous.answer
        ) {
          reply({
            ok: false,
            previousReply: previous.answer,
            promptId: visiblePrompt,
          });
          return false;
        }
        // A hidden document may have only the question, a blank answer
        // shell, or no history. This can ask for a read-only copy, never
        // attest to an answer. The last reply may predate the question.
        const prompt = visiblePrompt;
        const answered = page.answered(document);
        const partialView =
          behind &&
          prompt === command.promptId &&
          seen?.messageId === command.progress?.id;
        if (
          command.verifyOnly &&
          command.progress?.id &&
          command.promptId &&
          (prompt ? prompt === command.promptId : !seen) &&
          (!answered ||
            !seen?.messageId ||
            seen.messageId === command.progress.id) &&
          (!answered || !seen?.markdown.trim() || partialView) &&
          !page.broke(document) &&
          !page.streaming(document) &&
          !way.leaving &&
          !stopped &&
          !way.going &&
          (!way.touchedAt || Date.now() - way.touchedAt >= IN_USE) &&
          !inUse()
        ) {
          reply({ ok: false, missingView: true, promptId: prompt });
          return false;
        }
        // Distinguish a stuck copy of the exact turn from a different
        // prompt or regeneration. This is never a receipt.
        if (
          matches(seen) &&
          (page.streaming(document) || stale || page.cutOff(document)) &&
          !way.leaving &&
          !stopped &&
          !inUse()
        ) {
          reply({ ok: false, stuck: true, promptId: newest });
          return false;
        }
        reply({ ok: false });
        return false;
      }
      if (
        page.cutOff(document) ||
        (incomplete(seen) && !page.streaming(document))
      )
        stale = true;
      if (stale && !page.streaming(document)) {
        reply({
          ok: true,
          streaming: false,
          told: false,
          loaded,
          stale,
          // Broken off as well: that counts when it cannot be loaded again.
          ...(page.broke(document) && { failed: true }),
          ...shown,
        });
        return false;
      }
      // Loaded so: ChatGPT itself gave this answer up (#669).
      if (!page.streaming(document) && page.broke(document)) {
        reply({ ok: true, streaming: false, told: false, failed: true });
        return false;
      }
      if (!ready() || !seen?.markdown.trim()) {
        // Answered, but the answer is only in the hidden copy (#410): scroll
        // to it, so it is drawn by the next ask. A tab in the background is
        // not drawn at all: `undrawn` asks for it to be put in front.
        const undrawn = ready();
        if (undrawn) page.reveal(document);
        reply({
          ok: true,
          streaming: page.streaming(document),
          told: false,
          loaded,
          ...(undrawn && { undrawn }),
          ...(newest &&
            page.streaming(document) && {
              // A fresh copy may never have seen the old owner. Do not
              // export that owner's answer id as this prompt's progress.
              progress:
                page.answered(document) && belongs(newest, seen)
                  ? {
                      id: seen?.messageId ?? null,
                      chars: seen?.markdown.length ?? 0,
                    }
                  : { id: null, chars: 0 },
            }),
          ...shown,
        });
        return false;
      }
      // Scrolled away from the conversation's end (#544): the reply read as
      // the newest is an older turn's. Brought to its end, a tab in front
      // draws it at once and is asked again shortly (`loaded: false`); one
      // in the background draws nothing new and is put in front (`undrawn`).
      if (page.behind(document)) {
        page.reveal(document);
        const away = document.visibilityState === "hidden";
        reply({
          ok: true,
          streaming: page.streaming(document),
          told: false,
          loaded: away,
          ...(away && { undrawn: true }),
          ...shown,
        });
        return false;
      }
      afterPause((stable) => {
        // Slept or lost while it waited: known before anything is told.
        beat();
        // A read records ownership and length, so invalidate an old
        // callback before inspecting the successor page, not afterwards.
        const current =
          stable &&
          !stopped &&
          !way.leaving &&
          here === page.conversationId(location.href) &&
          newest === page.lastPromptId(document);
        const now = current ? readReply() : null;
        const told =
          current &&
          !stale &&
          navigator.onLine !== false &&
          !page.cutOff(document) &&
          !page.broke(document) &&
          !page.behind(document) &&
          belongs(newest, now) &&
          !incomplete(now) &&
          ready() &&
          matches(now) &&
          now?.messageId === seen.messageId &&
          now.markdown === seen.markdown;
        // The document lost its standing as this read waited: the read is
        // handed to a document loaded again, as it is when that is known
        // first (PP754-P1-43).
        const doubted = !told && current && stale;
        if (sibling && command.verifyOnly) {
          reply(
            told
              ? { verified: completion(now, { reread: true }) }
              : doubted && matches(now)
                ? { ok: false, stuck: true, promptId: newest }
                : { ok: false },
          );
          return;
        }
        if (told) tellComplete(now, { reread: true });
        reply({
          ok: true,
          streaming: page.streaming(document),
          told,
          loaded,
          ...(doubted && { stale: true }),
          ...(told && prior && { previousReply: previous.answer }),
          ...shown,
        });
      });
      return true;
    }
    // Whether this page shows `conversation` opened with the words `text`
    // (#542 round 4, P1-06), with its title and newest prompt's id.
    if (command.op === "opened") {
      const shown = page.conversationId(location.href);
      reply({
        conversation: shown,
        title: page.title(document),
        promptId: page.lastPromptId(document),
        exact: page.exactOpening(document, command.text),
        ours:
          shown === command.conversation &&
          page.opened(
            document,
            command.text,
            command.promptId,
            command.whole === true,
          ),
      });
      return false;
    }
    // Whether this page is there, and which conversation it shows (#507).
    if (command.op === "alive") {
      reply({
        conversation: page.conversationId(location.href),
        hidden: document.visibilityState === "hidden",
      });
      return false;
    }
    // Whether the words sent as `request` are in the conversation (#509):
    // a prompt that begins with a line naming it, among all the page holds
    // (round 1 P1-01). `loaded`: this conversation, with a newest prompt
    // drawn; `promptId`: ChatGPT's id for the one found (P1-02); `twice`:
    // more than one, none taken. See `PostPanePage.marked`.
    if (command.op === "asked") {
      const here = page.conversationId(location.href) === command.conversation;
      // Scrolled away from the end (#544), words newer than every turn
      // drawn are not in the page: brought to it, asked again shortly.
      const away = here && page.behind(document);
      if (away) page.reveal(document);
      const loaded = here && !away && page.hasPrompt(document);
      const found = loaded
        ? page.marked(document, command.request, command.after)
        : { marked: [], anchored: false, unreadable: false };
      reply({
        here,
        loaded,
        there: found.marked.length === 1,
        twice: found.marked.length > 1,
        promptId: found.marked.length === 1 ? found.marked[0] : null,
        anchored: found.anchored,
        unreadable: found.unreadable,
        streaming: page.streaming(document),
      });
      return false;
    }
    // Loads this page again to look (#509 round 1 P1-03), only when it is
    // idle and ChatGPT can be reached: told and done in one go, so nothing
    // starts between the two.
    // Not loaded again, it says why (#702).
    if (command.op === "reload") {
      const why = inUse() ? "in-use" : busyWith(command);
      if (why) {
        if (why === "sending") readLater();
        reply({ reload: false, why });
        return false;
      }
      reachable().then((there) => {
        const why = !there
          ? "offline"
          : stopped
            ? "stopped"
            : inUse()
              ? "in-use"
              : busyWith(command);
        if (why === "sending") readLater();
        reply(why ? { reload: false, why } : true);
        if (!why) location.reload();
      });
      return true;
    }
    // Whether an ended relay's tab may be closed (#542); the extension
    // closes it, and nothing is done to the page here.
    if (command.op === "closable") {
      idleFor(command).then(reply, () => reply(false));
      return true;
    }
    // The daily self-check (#544-6): what of the page PostPane cannot find,
    // and its structure with every word replaced, for a test fixture.
    if (command.op === "snapshot") {
      if (page.chatLimited(document)) {
        reply({ ok: false });
        return false;
      }
      reply({
        ok: true,
        conversation: page.conversationId(location.href),
        hidden: document.visibilityState === "hidden",
        missing: page.shape(document, true),
        html: page.snapshot(document),
      });
      return false;
    }
    if (command.op === "state") {
      reply({
        conversation: page.conversationId(location.href),
        streaming: page.streaming(document),
        hidden: document.visibilityState === "hidden",
        title: page.title(document),
        promptId: page.lastPromptId(document),
        // The prompt being answered, when the page shows it yet (P1-04).
        writingFor: page.streaming(document) ? writingFor() : null,
      });
    }
    return false;
  }
  chrome.runtime.onMessage.addListener(onCommand);

  function stop() {
    stopped = true;
    clearTimeout(later);
    way.listening = false;
    observer.disconnect();
    clearTimeout(timer);
    clearInterval(beating);
    clearTimeout(stopTimer);
    document.removeEventListener("visibilitychange", hidden);
    window.removeEventListener("pagehide", left);
    window.removeEventListener("pageshow", back);
    window.removeEventListener("offline", lost);
    globalThis.navigation?.removeEventListener("navigate", moving);
    window.removeEventListener("input", edited, true);
    for (const name of HANDS)
      window.removeEventListener(name, using, { capture: true });
    try {
      chrome.runtime.onMessage.removeListener(onCommand);
    } catch {
      // Cut off from the extension: nothing left to remove.
    }
    return {
      conversation,
      wasStreaming,
      restarted,
      pendingPrompt,
      pendingUnit,
      blank,
      fragment,
      promptPages,
      preceded,
      overlap,
      starting,
      unresolved,
      crossing,
      hiddenAtLoss,
      earlier,
      emptyStop,
      lostAtStart,
      answerPrompts,
      byNode,
      byUnit,
      cutSizes,
      cutSamples,
      cutNodes,
      cutUnits,
      reported,
      reportedChars,
      expecting,
      done,
      stale,
      sentWords,
      gone,
    };
  }
  globalThis.PostPaneContentStop = stop;

  report();
  const home = globalThis.PostPaneHome;
  if (home && !home.signal.aborted && !kept) {
    const untouched = () =>
      !stopped &&
      !!chrome.runtime?.id &&
      !home.signal.aborted &&
      !way.action &&
      !way.draft &&
      !way.going &&
      !way.leaving &&
      location.href === "https://chatgpt.com/";
    // Snapshot evidence once at arrival. A reply received later must
    // never authorize a change to a draft already sitting on this page.
    chrome.storage.local
      .get("answeredHomes")
      .then(({ answeredHomes }) => {
        if (untouched() && Array.isArray(answeredHomes) && answeredHomes.length)
          return page.restoreHome(document, answeredHomes, untouched);
      })
      .catch(() => {})
      .finally(() => home.abort());
  }
  // Writing already as it begins (loaded mid-answer, or put in again): no
  // change to writing is seen here, so the beginning is told now; PostPane
  // holds words back by it (#507 review round 4, P1-04).
  if (unresolved.size) observeRestart();
  if (wasStreaming && conversation) tellStart({ again: true });
  // The old instance might have seen the stop but not yet completed
  // its stability check. Start a fresh read even without another mutation.
  if ((kept?.expecting || starting) && !way.leaving) soon();
  if (kept?.emptyStop && !wasStreaming)
    watchStop(kept.emptyStop.prompt, kept.emptyStop);
})();
