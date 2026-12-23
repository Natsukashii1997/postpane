// Everything that depends on chatgpt.com's page structure lives here, so a
// redesign is fixed in one file. Pure DOM helpers; no extension APIs.
(() => {
  const SEL = {
    assistant: '[data-chatgpt-search-unit-key$=":assistant"]',
    user: "[data-user-message-bubble]",
    // A prompt's whole turn: one ChatGPT made a long paste into an attachment
    // has no bubble, only the file (#410, 2026-11-19).
    prompt:
      '[data-chatgpt-search-unit-key$=":user"], [data-user-message-bubble]',
    // An answer ChatGPT writes as a document shows in a 「写作」 block, an
    // editable ProseMirror of its own before the composer (#702,
    // 2026-12-12): not the composer, and not a message being edited.
    writing: '[data-testid="chatgpt-writing-block"]',
    // The widget a writing block comes in, which draws the follow-up
    // suggestions beside it, twice: as buttons, and as plain text (seen on
    // the real page 2026-12-12, #707 review P1-01).
    writingWidget: '[data-client-defined-widget="writing_block"]',
    // A writing block's text: not its label 「写作」 above, nor the
    // suggestions (#706).
    writingText: "[data-markdown-copy-content]",
    // In the form, as send and stop are (#703 review P2-03): no other
    // editable box on the page is taken for it.
    composer:
      'form .ProseMirror[contenteditable="true"]:not([data-testid="chatgpt-writing-block"] *)',
    // With the site in Codex mode, a new chat's box stands in no form (#756,
    // seen 2026-12-21); a conversation's still does (#758, 2026-12-23). Words
    // put there would go to Codex: it is looked for only to say so, and for
    // words of Changhao's (`drafting`), never written in. Not a message being
    // edited, in its turn.
    codexBox:
      '.ProseMirror[contenteditable="true"]:not(form *, [data-testid="chatgpt-writing-block"] *, [data-chatgpt-search-unit-key] *, [data-message-author-role] *)',
    send: 'form button[type="submit"]',
    stop: '[data-testid="stop-button"], form button[type="button"][aria-label]',
    // ChatGPT's own button that brings the conversation's end back (#544).
    toEnd:
      'button[class*="scroll-to-bottom"], button[aria-label="滚动到底部"], button[aria-label="Scroll to bottom"]',
    // 「连接已中断，正在等待完整答复」, under a turn the page was cut off in
    // (#669, seen 2026-12-11): it stays till the page is loaded again.
    cutOff: ".text-chatgpt-recovery",
    // 「出了点问题，请重试」, in the turn ChatGPT broke off (#669).
    turn: "[data-content-search-turn-key]",
    broke: '[role="alert"]',
    // What is attached beside the words in the composer (#669).
    files: "[data-composer-attachments] > *",
    skip: ".sr-only, button, svg, [role=status], h4[data-conversation-role]",
    // Each message's ids, the prompt's last (#410).
    ids: "[data-chatgpt-search-message-ids]",
    prose:
      "p, li, h1, h2, h3, h5, h6, table, blockquote, [data-d-component=text]",
  };
  const STOP_LABELS = [
    "停止",
    "停止生成",
    "停止流式传输",
    "Stop",
    "Stop generating",
    "Stop streaming",
  ];

  /** The page the site shows, of the copies it holds: a project's
   * conversation opened at `/c/<id>` is moved to its project's address, and
   * the page drawn first stays before the one shown, not displayed (#782,
   * seen 2026-12-23). It stands as it was left, takes words, and sends none.
   * `all` finds what `selector` does but in such a copy, `one` the first of
   * it. With none displayed, or a single one, nothing is left out. */
  function all(doc, selector) {
    const found = [...doc.querySelectorAll(selector)];
    if (!found.length) return found;
    const inCopy = copied(doc);
    return found.filter((node) => !inCopy(node));
  }
  /** Whether a node stands in a copy not displayed, beside a page that is. */
  function copied(doc) {
    const pages = [...doc.querySelectorAll("main")];
    if (pages.length < 2) return () => false;
    const copies = pages.filter((page) => !page.checkVisibility());
    if (copies.length === pages.length) return () => false;
    return (node) => copies.some((copy) => copy.contains(node));
  }
  const one = (doc, selector) => all(doc, selector)[0] ?? null;

  /** `/c/<id>` or `/g/<project>/c/<id>`. */
  function conversationId(url) {
    const match = /\/c\/([0-9a-f]{8}-[0-9a-f-]{8,})/i.exec(
      new URL(url).pathname,
    );
    return match ? match[1] : null;
  }

  // This is the conversation's load error, not an error inside an answer.
  // An unfamiliar alert or a changed page must still get the normal check.
  function chatLimited(doc) {
    if (
      one(doc, [SEL.composer, SEL.turn, SEL.prompt, SEL.assistant].join(", "))
    )
      return false;
    return all(doc, `main ${SEL.broke}`).some((notice) => {
      const retry = notice.nextElementSibling;
      return (
        notice.textContent.trim() ===
          "由于受到临时限制，此聊天暂时无法加载。请稍后重试。" &&
        retry?.matches('button[type="button"]') &&
        retry.textContent.trim() === "再试一次"
      );
    });
  }

  // A new conversation has no id yet. Bind to the requested entry page,
  // not any other page with no conversation. Projects may refresh their
  // human-readable slug, but retain their full 32-hex id.
  function openingTarget(href) {
    let url;
    try {
      url = new URL(href);
    } catch {
      return null;
    }
    if (url.origin !== "https://chatgpt.com") return null;
    if (url.pathname === "/") return "/";
    const project = /^\/g\/([\w%-]+)\/project\/?$/.exec(url.pathname)?.[1];
    return /^g-p-[\da-f]{32}(?=-|$)/.exec(project)?.[0] ?? project ?? null;
  }

  const isStop = (button) =>
    button.matches('[data-testid="stop-button"]') ||
    (button.matches("form button[type=button]") &&
      STOP_LABELS.includes(button.getAttribute("aria-label")));
  const stopControl = (doc) => all(doc, SEL.stop).find(isStop);
  const streaming = (doc) => !!stopControl(doc);
  // A button can enter and leave the writing state before the observer
  // runs. Its final DOM state alone loses that pulse.
  function addedStop(record) {
    if (record.type === "attributes") {
      const { target, attributeName, oldValue } = record;
      return (
        isStop(target) ||
        (attributeName === "data-testid" && oldValue === "stop-button") ||
        (attributeName === "aria-label" &&
          target.matches("button") &&
          STOP_LABELS.includes(oldValue)) ||
        (attributeName === "type" &&
          oldValue === "button" &&
          target.matches("button") &&
          STOP_LABELS.includes(target.getAttribute("aria-label")))
      );
    }
    return (
      record.type === "childList" &&
      [...record.addedNodes].some(
        (node) =>
          node.nodeType === 1 &&
          (isStop(node) ||
            streaming(node) ||
            (node.matches("button") &&
              STOP_LABELS.includes(node.getAttribute("aria-label")))),
      )
    );
  }

  /** Whether the page says its connection was cut off: the answer it shows
   * may be the half it got, and a prompt it shows may never have gone. */
  const cutOff = (doc) => !!one(doc, SEL.cutOff);

  /** Whether ChatGPT broke off the newest turn with an error: what it wrote
   * till then is no answer, and nothing more comes of it. */
  function broke(doc) {
    const turn = newestPrompt(doc)?.node.closest(SEL.turn);
    return !!turn?.querySelector(SEL.broke);
  }

  function title(doc) {
    const text = (doc.title || "")
      .replace(/\s*[-|–]\s*ChatGPT\s*$/i, "")
      .trim();
    return text === "ChatGPT" ? "" : text;
  }

  // The page holds the conversation twice (#410): first a hidden copy with
  // every turn in order (answers not drawn), then the drawn one, which only
  // keeps the turns near the view. The last node in the page can so be an
  // older turn's. Order is each message's first place in the page (its key);
  // of its copies the last, the drawn one when there is one, is read.
  const UNIT = "data-chatgpt-search-unit-key";
  const IDS = "data-chatgpt-search-message-ids";

  const WATCHED = ["aria-label", "data-testid", "type", UNIT, IDS];

  /** The newest of `selector`'s messages, by conversation order, and where
   * it stands in that order. A node outside any unit is a message of its own. */
  function newest(doc, selector, shows = () => true) {
    const order = new Map();
    const keyOf = (node) =>
      node.closest(`[${UNIT}]`)?.getAttribute(UNIT) ?? node;
    // One order for prompts and replies alike, so their places compare.
    for (const node of all(doc, `[${UNIT}], ${SEL.user}, ${SEL.assistant}`)) {
      const key = keyOf(node);
      if (!order.has(key)) order.set(key, order.size);
    }
    let found = null;
    for (const node of all(doc, selector)) {
      if (!shows(node)) continue;
      const place = order.get(keyOf(node));
      if (!found || place >= found.place) found = { node, place };
    }
    return found;
  }

  // Only the observer requests these document-local references. Keep
  // them out of the public answer shape and all messages to the worker.
  const sourceOf = (node) => ({ node, unit: node.getAttribute(UNIT) });

  // Keep the connections between answer slots while their ids are
  // missing. Several replacements can share one mutation batch, before
  // the next stream sample. Never read words or infer a prompt here.
  function redraws(records, visit) {
    let promptChanged = false;
    function inspect(node, record) {
      if (node.matches(SEL.prompt)) promptChanged = true;
      if (!node.matches(SEL.assistant)) return;
      const source = sourceOf(node);
      const last = (ids) => ids?.trim().split(/\s+/).at(-1);
      // Preserve known ids before they disappear, even if the new
      // element and key arrived before the observer could sample them.
      if (record?.attributeName === IDS && record.oldValue)
        visit({ ...source, messageId: last(record.oldValue) });
      const messageId = last(node.getAttribute(IDS));
      if (
        record?.attributeName === UNIT &&
        record.oldValue?.endsWith(":assistant")
      )
        visit({ node, unit: record.oldValue, messageId });
      visit({ ...source, messageId });
    }
    for (const record of records) {
      if (record.attributeName === UNIT || record.attributeName === IDS)
        inspect(record.target, record);
      if (record.type !== "childList") continue;
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        inspect(node);
        for (const child of node.querySelectorAll(
          SEL.assistant + ", " + SEL.prompt,
        ))
          inspect(child);
      }
    }
    return promptChanged;
  }

  function lastReply(doc, withSource = false) {
    const node = newest(doc, SEL.assistant)?.node;
    if (!node) return null;
    const ids = (node.getAttribute(IDS) || "").split(/\s+/).filter(Boolean);
    // A writing block whose text cannot be found: no answer is read, as one
    // not written yet, and the page check says why (#707 review P1-02).
    const markdownOf = unreadWriting(node) ? "" : markdown(node);
    return {
      messageId: ids[ids.length - 1] || null,
      markdown: markdownOf,
      ...(withSource && sourceOf(node)),
    };
  }

  /** The writing blocks in `node` (itself, or its widget's), each its text. */
  function writingTexts(node) {
    const found = node.matches(SEL.writing)
      ? [node]
      : [...node.querySelectorAll(SEL.writing)];
    return found
      .map((block) => block.querySelector(SEL.writingText))
      .filter(Boolean);
  }
  /** Whether a writing block in `node` has no text PostPane can find, or a
   * writing widget holds no block it can tell (#707 review round 2 P1-03):
   * either way its answer is not known. A widget's own text, but for its
   * block's, is never the answer (its suggestions; review round 2 P2-03). */
  function unreadWriting(node) {
    const widgets = [...node.querySelectorAll(SEL.writingWidget)];
    return (
      widgets.some((widget) => !widget.querySelector(SEL.writing)) ||
      [...node.querySelectorAll(SEL.writing)].some(
        (block) => !block.querySelector(SEL.writingText),
      )
    );
  }

  /** A prompt's own words on the page, leaving out what only screen
   * readers or buttons say (「你说：」, the copy button). */
  function shownText(node) {
    let text = "";
    const walker = node.ownerDocument.createTreeWalker(
      node,
      NodeFilter.SHOW_TEXT,
    );
    while (walker.nextNode()) {
      if (!walker.currentNode.parentElement?.closest(SEL.skip))
        text += walker.currentNode.textContent;
    }
    return text.trim();
  }

  // The newest user unit counts even without text (#431): skipping it
  // would pair its answer with an older prompt. A file name is not its words.
  const newestPrompt = (doc) => newest(doc, SEL.prompt);
  const hasPrompt = (doc) => !!newestPrompt(doc);

  function lastPrompt(doc) {
    const node = newestPrompt(doc)?.node;
    if (!node) return null;
    const bubble = node.matches(SEL.user) ? node : node.querySelector(SEL.user);
    return bubble?.textContent.trim() || null;
  }

  // A sent prompt rendered as Markdown can lose its code delimiters.
  // Put *only paired* marks back on matching DOM code nodes in a detached
  // copy. Never strip an arbitrary fence line, or compare just a prefix.
  function matchesPrompt(doc, text) {
    const words = (value) => (value ?? "").replace(/\s/g, "");
    if (words(lastPrompt(doc)) === words(text)) return true;
    const node = newestPrompt(doc)?.node;
    const bubble = node?.matches(SEL.user)
      ? node
      : node?.querySelector(SEL.user);
    if (!bubble || !text.includes("`")) return false;
    const copy = bubble.cloneNode(true);
    const codes = [...copy.querySelectorAll("code")];
    if (!codes.length) return false;
    const source = text.replace(/\r\n/g, "\n");
    const pattern = /^```([\w.+-]*)[ \t]*\n([^`]*?)\n```[ \t]*$|`([^`\n]+)`/gm;
    let index = 0,
      end = 0;
    for (const part of source.matchAll(pattern)) {
      const code = codes[index++];
      if (!code || source.slice(end, part.index).includes("`")) return false;
      const fenced = part[3] === undefined;
      if (!!code.closest("pre") !== fenced) return false;
      const language = [...code.classList].find((name) =>
        name.startsWith("language-"),
      );
      if (fenced && language && language !== "language-" + part[1])
        return false;
      const shown = code.textContent.replace(/\r\n/g, "\n");
      if (
        fenced
          ? shown !== part[2] && shown !== part[2] + "\n"
          : shown !== part[3]
      )
        return false;
      code.replaceWith(part[0]);
      end = part.index + part[0].length;
    }
    return (
      index === codes.length &&
      !source.slice(end).includes("`") &&
      words(copy.textContent) === words(source)
    );
  }

  /** ChatGPT's message id of the newest prompt (#410): the one thing that
   * ties an answer to the words it answers however the page draws them. */
  function promptIdOf(node) {
    const turn = node?.closest(`[${UNIT}]`);
    const ids = (turn?.getAttribute(IDS) || "").split(/\s+/).filter(Boolean);
    return ids[ids.length - 1] || null;
  }

  // Capture existing turns at a beginning. A historical answer may
  // later move after the new question or lose its id while offline.
  // A new explicit id remains independent of the node it reuses.
  function priorTurns(doc, prompt, prior) {
    // A replacement can precede the next answer by several paints.
    // Preserve exclusions while a turn is unresolved, even if the
    // entire historical page is temporarily absent from the DOM.
    const questions = prior?.questions ?? new Set();
    const unnamed = prior?.unnamed ?? new WeakSet();
    const original = prior?.original ?? new WeakMap();
    const unnamedText = prior?.unnamedText ?? new Set();
    for (const node of all(doc, SEL.prompt)) {
      const id = promptIdOf(node);
      if (id) questions.add(id);
      else {
        const slot = node.closest(`[${UNIT}]`) ?? node;
        unnamed.add(slot);
        if (node.matches(SEL.user) && node.textContent.trim()) {
          unnamedText.add(node.textContent.trim());
          if (!original.has(slot)) original.set(slot, slot.getAttribute(UNIT));
        }
      }
    }
    const ids = prior?.ids ?? new Set(),
      keys = prior?.keys ?? new Set(),
      nodes = prior?.nodes ?? new WeakSet();
    const current = writingAnswer(doc, prompt);
    for (const node of all(doc, SEL.assistant)) {
      const unit = node.getAttribute(UNIT);
      const id = node.getAttribute(IDS)?.trim().split(/\s+/).at(-1);
      if (
        current &&
        (node === current.node ||
          unit === current.unit ||
          (id && id === current.messageId))
      )
        continue;
      nodes.add(node);
      if (unit) keys.add(unit);
      if (id) ids.add(id);
    }
    return {
      questions,
      unnamed,
      original,
      unnamedText,
      // Reusing a historical element is not reusing its question. The
      // caller additionally requires order and a distinct, new answer.
      recycled: (doc) => {
        const slot = newestPrompt(doc)?.node.closest(`[${UNIT}]`);
        const before = original.get(slot);
        const unit = slot?.getAttribute(UNIT);
        const text = lastPrompt(doc);
        return !!(
          before &&
          unit &&
          before !== unit &&
          text &&
          !unnamedText.has(text)
        );
      },
      oldQuestion: (doc) => {
        const node = newestPrompt(doc)?.node;
        return (
          unnamed.has(node?.closest(`[${UNIT}]`) ?? node) ||
          unnamedText.has(lastPrompt(doc))
        );
      },
      ids,
      keys,
      nodes,
      answer: (reply) =>
        reply?.messageId
          ? ids.has(reply.messageId)
          : nodes.has(reply?.node) || keys.has(reply?.unit),
    };
  }

  function lastPromptId(doc) {
    return promptIdOf(newestPrompt(doc)?.node);
  }

  // A turn and its bubble occupy a single place. Keep every known id
  // during a redraw, without imposing order within a duplicated slot.
  function promptOrder(doc) {
    const slots = new Map();
    for (const node of all(doc, SEL.prompt)) {
      const id = promptIdOf(node);
      if (!id) continue;
      const slot = node.closest(`[${UNIT}]`).getAttribute(UNIT);
      if (!slot) continue;
      if (!slots.has(slot)) slots.set(slot, new Set());
      slots.get(slot).add(id);
    }
    return slots.values();
  }

  // An earlier turn may temporarily be the last one drawn. Only move
  // forward if both prompts are present in distinct conversation slots.
  function followsPrompt(doc, previous) {
    const earlier = newest(
      doc,
      SEL.prompt,
      (node) => promptIdOf(node) === previous,
    );
    const latest = newestPrompt(doc);
    return !!earlier && !!latest && earlier.place < latest.place;
  }

  const promptUnit = (doc) =>
    newestPrompt(doc)?.node.closest(`[${UNIT}]`)?.getAttribute(UNIT);

  // Cache only during a sampled generation. A text mutation can refine
  // the writing time without walking the conversation for every token.
  function writingAnswer(doc, promptId) {
    const prompt = newestPrompt(doc);
    const turn = prompt?.node.closest(`[${UNIT}]`);
    if (turn?.getAttribute(IDS)?.trim().split(/\s+/).at(-1) !== promptId)
      return null;
    const reply = newest(doc, SEL.assistant);
    if (!reply || reply.place <= prompt.place) return null;
    const question = turn.getAttribute(IDS);
    const answer = reply.node.getAttribute(IDS);
    return {
      ...sourceOf(reply.node),
      read: () => markdown(reply.node),
      messageId: answer?.trim().split(/\s+/).at(-1),
      updates: (records) =>
        turn.isConnected &&
        turn.getAttribute(IDS) === question &&
        reply.node.isConnected &&
        reply.node.getAttribute(IDS) === answer &&
        records.some(
          (record) =>
            record.type !== "attributes" && reply.node.contains(record.target),
        ),
    };
  }

  /** Whether the newest reply comes after the newest prompt: one sent but not
   * answered yet leaves the reply before it as the last one (#356). A reply
   * with no prompt drawn yet (the history loading) answers nothing known. */
  function answered(doc) {
    const reply = newest(doc, SEL.assistant);
    const prompt = newestPrompt(doc);
    return !!reply && !!prompt && reply.place > prompt.place;
  }

  /** Where PostPane's words sent as `request` stand in the conversation
   * (#509 round 1 P1-01, P1-02), over every prompt the page holds, not only
   * the newest: Changhao may have asked something after them.
   * - `marked`: ChatGPT's id (or null) of each turn whose words begin with
   *   the line naming `request`;
   * - `anchored`: prompt `after` (the one before them that PostPane knows
   *   went in) is on the page, so the history reaches back past them;
   * - `unreadable`: a prompt after it shows no words of its own: one
   *   ChatGPT made an attachment (#410), or one not drawn yet, with no
   *   bubble or an empty one (round 2 P1-01). They may be in it, unseen. */
  function marked(doc, request, after) {
    const mark = bare(`${OWN}${request}】`);
    const order = new Map();
    const turns = new Map();
    const keyOf = (node) =>
      node.closest(`[${UNIT}]`)?.getAttribute(UNIT) ?? node;
    for (const node of all(doc, `[${UNIT}], ${SEL.user}, ${SEL.assistant}`)) {
      const key = keyOf(node);
      if (!order.has(key)) order.set(key, order.size);
    }
    const bubbleOf = (node) =>
      node.matches(SEL.user) ? node : node.querySelector(SEL.user);
    // A prompt's own words: its bubble's, none when it has no bubble or an
    // empty one (round 2 P1-01: a turn still drawing is not another's).
    const wordsOf = (node) => {
      const bubble = bubbleOf(node);
      return bubble ? bare(shownText(bubble)) : "";
    };
    // Every prompt's turn, words or not (round 2 P1-01): of its copies the
    // last with words, else the last.
    for (const node of all(doc, SEL.prompt)) {
      const key = keyOf(node);
      if (!turns.has(key) || wordsOf(node) || !wordsOf(turns.get(key)))
        turns.set(key, node);
    }
    const idsOf = (node) =>
      (node?.getAttribute(IDS) || "").split(/\s+/).filter(Boolean);
    const idOf = (node) => idsOf(node.closest(`[${UNIT}]`)).pop() ?? null;
    const anchor = after
      ? all(doc, SEL.ids).find((node) => idsOf(node).includes(after))
      : null;
    const from = anchor ? order.get(keyOf(anchor)) : Infinity;
    const shown = [...turns.entries()];
    return {
      marked: shown
        .filter(([, node]) => wordsOf(node).startsWith(mark))
        .map(([, node]) => idOf(node)),
      anchored: !!anchor,
      unreadable: shown.some(
        ([key, node]) => order.get(key) > from && !wordsOf(node),
      ),
    };
  }

  // A manual edit: null outside the composer, false once emptied.
  function editedDraft(target) {
    const box = target?.closest?.(SEL.composer);
    return box ? !!bare(box.textContent) : null;
  }

  /** Whether Changhao has something in hand on the page (#509 round 1
   * P1-03, round 2 P1-03): words in the composer; send lit with the box
   * empty, which is a file or image waiting beside it (as `submit` reads it,
   * #429), whatever ChatGPT draws it as; or a prompt being edited, in a
   * textarea or an editable box of its turn. Loading the page again would
   * lose it. PostPane's own words, `own`, left in the box just as they were
   * put there (they came back, unsent, #669) are not his: they light send
   * as well. Not with a file beside them, which is. Nor, on a new chat's
   * page, are an earlier opening's words chatgpt.com put back, when the
   * box still holds just what the caller found to be them (`left`, as
   * `leftBefore` gives it, #728). Every composer counts: a conversation the
   * site moved to its project's address keeps a hidden copy, with a box of
   * its own, before the one shown (#758, seen 2026-12-23). With none there,
   * so does the box of the site's Codex mode (a new chat's page), whose
   * words are never PostPane's; beside a composer such a box is a document
   * open there. */
  function drafting(doc, own, left = "") {
    const boxes = [...doc.querySelectorAll(SEL.composer)];
    const codex = boxes.length ? [] : [...doc.querySelectorAll(SEL.codexBox)];
    const filled = (box) => !!bare(box.textContent);
    if (codex.some(filled) || (codex.length && doc.querySelector(SEL.files)))
      return true;
    const words = boxes.filter(filled);
    const editing = ["textarea", '[contenteditable="true"]']
      .flatMap((field) => [
        `[${UNIT}] ${field}`,
        `[data-message-author-role] ${field}`,
      ])
      .join(", ");
    const inCopy = copied(doc);
    const ours = (box) =>
      holdsOwn(doc, own, box) ||
      still(box, left) ||
      (inCopy(box) && tagged(box));
    // Lit with the box of its own page empty, the one shown or the copy's.
    const lone = (send) =>
      ready(send) && !words.some((box) => inCopy(box) === inCopy(send));
    const his =
      !words.every(ours) ||
      (words.length > 0 && !!doc.querySelector(SEL.files)) ||
      [...doc.querySelectorAll(SEL.send)].some(lone);
    const edited = [...doc.querySelectorAll(editing)].some(
      (field) => !field.closest(SEL.writing),
    );
    return his || edited;
  }

  /** Whether a box's words begin with the line naming a request of
   * PostPane's, whole. No proof in the box shown (`holdsOwn`); in the hidden
   * copy, where nobody sees them to send or delete, they are words a move
   * left there, and would keep the tab from ever loading again (#782). */
  const tagged = (box) =>
    new RegExp(`^${bare(OWN)}[^】]+】`).test(bare(box.textContent));

  /** Whether all the composer holds is PostPane's: one of `own`, the words it
   * put in here, spaces aside; whole, or its beginning with the line naming
   * its request whole (named to the millisecond). One rule wherever words in
   * the box are taken for PostPane's (#669): words alike, or beginning as
   * PostPane's do, are no proof (#507 round 4, P2-03), and are Changhao's. */
  function holdsOwn(doc, own, box = one(doc, SEL.composer)) {
    const held = box ? bare(box.textContent) : "";
    return (
      !!held &&
      [own ?? []]
        .flat()
        .some(
          (text) =>
            held === bare(text) ||
            (named(text) &&
              held.startsWith(bare(text.split("\n", 1)[0])) &&
              bare(text).startsWith(held)),
        )
    );
  }

  /** The fingerprint of `text`, spaces aside: SHA-256, in hex (#728). The
   * extension keeps these of the words it opens conversations with, not the
   * words; background.js makes them the same way (`print`). */
  async function print(text) {
    const held = bare(text ?? "");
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

  // Only plain text, or a paragraph per line, exactly as sent. No
  // trimming or collapsing spaces. Preserve rich drafts and file tiles.
  function homeText(box) {
    const text = (n) => n.nodeType === Node.TEXT_NODE;
    // Chrome's editor preserves a literal paste inside this unstyled
    // span. Other elements may be user formatting or attachments.
    const plain = (node) =>
      [...node.childNodes].every(
        (c) =>
          text(c) ||
          (c.nodeName === "SPAN" &&
            c.hasAttribute("data-prompt-literal-paste") &&
            c.attributes.length === 1 &&
            [...c.childNodes].every(text)),
      );
    if (plain(box)) return box.textContent;
    const lines = [...box.childNodes];
    return lines.every((n) => n.nodeName === "P" && plain(n))
      ? lines.map((n) => n.textContent).join("\n")
      : null;
  }

  function exactOpening(doc, text) {
    const node = newestPrompt(doc)?.node;
    const bubble = node?.matches(SEL.user)
      ? node
      : node?.querySelector(SEL.user);
    // The user bubble wraps its text in layout divs. Only unwrap a
    // single uninterrupted chain, never drop a branch or a sibling.
    let inner = bubble;
    while (
      inner?.childNodes.length === 1 &&
      inner.firstChild.nodeName === "DIV"
    )
      inner = inner.firstChild;
    return !!inner && homeText(inner) === text;
  }

  async function restoreHome(doc, list, untouched) {
    const box = await waitFor(
      () => {
        if (!untouched()) return true;
        const next = one(doc, SEL.composer);
        return next?.textContent && next;
      },
      10000,
      doc,
    );
    if (!untouched() || !box || box === true) return;
    const text = homeText(box);
    if (!text || text.length < 12) return;
    const current = () =>
      untouched() &&
      box.isConnected &&
      all(doc, SEL.composer).length === 1 &&
      one(doc, SEL.composer) === box &&
      (doc.activeElement === doc.body || doc.activeElement === box) &&
      !hasPrompt(doc) &&
      !lastReply(doc) &&
      !streaming(doc) &&
      !one(doc, SEL.files) &&
      homeText(box) === text;
    if (!current()) return;
    const hash = await exactPrint(text);
    const proven = () =>
      list.some(
        (v) =>
          v?.hash === hash &&
          Number.isSafeInteger(v.at) &&
          v.at < performance.timeOrigin &&
          v.at <= Date.now() &&
          Date.now() - v.at < 86400000,
      );
    if (!current() || !proven()) return;
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (!current() || !proven()) return;
    box.focus({ preventScroll: true });
    if (!current() || doc.activeElement !== box) return;
    const selection = doc.getSelection();
    selection.selectAllChildren(box);
    if (
      !current() ||
      !proven() ||
      doc.activeElement !== box ||
      !box.contains(selection.anchorNode) ||
      !box.contains(selection.focusNode)
    )
      return;
    doc.execCommand("delete", false);
  }

  /** Whether all a new chat's box holds is, spaces aside, the very words
   * PostPane opened a conversation with before, one of `prints` (#728):
   * chatgpt.com keeps what is in a new chat's box and puts it back on the
   * next new chat's page, words sent from there included (2026-12-14: a
   * review sent and answered at 12:21 was back in the box of every new chat
   * after). One character more or less, words beginning as PostPane's do,
   * a request named as PostPane names one (#729 review P1-01, P1-02): they
   * are Changhao's. Only for a new chat's page: in a conversation PostPane's
   * words are the ones it put in there (`holdsOwn`). What the box held,
   * spaces aside, when it was so; "" when not. The fingerprint takes a
   * moment to make, and words typed meanwhile are his (#729 review P1-03):
   * whoever acts on it looks again first that the box holds just that
   * (`still`). */
  async function leftBefore(doc, prints) {
    if (!prints?.length) return "";
    const box = one(doc, SEL.composer);
    const held = box ? bare(box.textContent) : "";
    const found = await print(held);
    return found && prints.includes(found) ? held : "";
  }

  /** Whether `box` holds just `left`, spaces aside: words `leftBefore`
   * found to be an earlier opening's, not changed since (#729 review
   * P1-03). */
  const still = (box, left) =>
    !!left &&
    !!box &&
    box.isConnected &&
    // The box on the page now, not one drawn over meanwhile (round 3).
    box === one(box.ownerDocument, SEL.composer) &&
    bare(box.textContent) === left;

  /** The box the conversation scrolls in, and its last drawn turn. */
  function scroller(doc) {
    const drawn = all(doc, `[${UNIT}]`).pop();
    for (let node = drawn?.parentElement; node; node = node.parentElement) {
      if (
        node.scrollHeight > node.clientHeight &&
        /auto|scroll/.test(doc.defaultView.getComputedStyle(node).overflowY)
      )
        return { box: node, drawn };
    }
    return null;
  }

  /** Whether the page is scrolled away from the conversation's end with its
   * newest turns not drawn (#544, 2026-11-29): ChatGPT draws only the turns
   * near the view, and a tab that saw them come in keeps no hidden copy, so
   * the last turn in the page is then an older one. Room for a screenful
   * and more below the last drawn turn, and the view not at the end. */
  function behind(doc) {
    const found = scroller(doc);
    if (!found) return false;
    const { box, drawn } = found;
    const below = box.scrollHeight - box.scrollTop - box.clientHeight;
    if (below <= box.clientHeight / 2) return false;
    const end =
      drawn.getBoundingClientRect().bottom -
      box.getBoundingClientRect().top +
      box.scrollTop;
    return box.scrollHeight - end > box.clientHeight;
  }

  /** Scrolls the conversation to its end, so the newest answer is drawn when
   * only the hidden copy holds it (#410), or the view left it (#544). By
   * ChatGPT's own scroll-to-bottom button when there is one: a box scrolled
   * by hand is put back by the page (seen 2026-11-30). Whether there was a
   * way to scroll. */
  function reveal(doc) {
    const button = one(doc, SEL.toEnd);
    if (button) {
      button.click();
      return true;
    }
    const found = scroller(doc);
    if (found) found.box.scrollTop = found.box.scrollHeight;
    return !!found;
  }

  // --- Markdown ------------------------------------------------------------

  function inline(node) {
    let out = "";
    for (const child of node.childNodes) {
      if (child.nodeType === 3) out += child.textContent;
      else if (child.nodeType !== 1 || child.matches(SEL.skip)) continue;
      else if (child.matches("br")) out += "\n";
      else if (child.matches("code, [data-d-component=code]"))
        out += "`" + child.textContent + "`";
      else if (child.matches("strong, b, [data-d-default-strong]"))
        out += "**" + inline(child) + "**";
      else if (child.matches("em, i")) out += "*" + inline(child) + "*";
      else if (child.matches("a[href]"))
        out += `[${inline(child)}](${child.getAttribute("href")})`;
      else out += inline(child);
    }
    return out;
  }

  function codeBlock(wrapper) {
    const out = [];
    for (const content of wrapper.querySelectorAll(".cm-content")) {
      const lines = [...content.querySelectorAll(".cm-line")].map(
        (line) => line.textContent,
      );
      out.push(
        fence(
          content.getAttribute("data-language") || "",
          lines.length ? lines.join("\n") : content.textContent,
        ),
      );
    }
    if (out.length) return out;
    for (const pre of wrapper.matches("pre")
      ? [wrapper]
      : wrapper.querySelectorAll("pre")) {
      const code = pre.querySelector("code") || pre;
      const named = /language-([\w+-]+)/.exec(code.className || "");
      out.push(
        fence(
          named ? named[1] : headerLanguage(wrapper, pre),
          code.textContent.replace(/\n$/, ""),
        ),
      );
    }
    return out;
  }

  // The `pre` rendering puts the language in the block header ("Bash").
  function headerLanguage(wrapper, pre) {
    if (wrapper === pre) return "";
    const walker = wrapper.ownerDocument.createTreeWalker(wrapper, 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (pre.contains(node) || node.parentElement?.closest("button")) continue;
      const word = node.textContent.trim();
      if (/^[\w+#.-]{1,20}$/.test(word)) return word.toLowerCase();
    }
    return "";
  }

  const fence = (language, code) => "```" + language + "\n" + code + "\n```";

  function isCode(node) {
    if (node.matches(".cm-editor, pre")) return true;
    return (
      !!node.querySelector(".cm-editor, pre") && !node.querySelector(SEL.prose)
    );
  }

  function blocks(node, depth) {
    const out = [];
    for (const child of node.children) {
      if (child.matches(SEL.skip)) continue;
      // A writing block, or its widget: the block's text alone. Text not
      // found is not read at all (#707 review P1-02): `lastReply` tells it.
      if (child.matches(SEL.writing) || child.matches(SEL.writingWidget)) {
        for (const text of writingTexts(child))
          out.push(...blocks(text, depth));
        continue;
      }
      if (isCode(child)) out.push(...codeBlock(child));
      else if (child.matches("ul, ol")) out.push(list(child, depth));
      else if (child.matches("h1, h2, h3, h4, h5, h6"))
        out.push(
          "#".repeat(Number(child.tagName[1])) + " " + inline(child).trim(),
        );
      else if (child.matches("p")) out.push(inline(child).trim());
      else if (child.matches("blockquote"))
        out.push(blocks(child, depth).join("\n\n").replace(/^/gm, "> "));
      else if (child.matches("hr")) out.push("---");
      else if (child.matches("table")) out.push(table(child));
      else if (child.children.length) out.push(...blocks(child, depth));
      else if (child.textContent.trim()) out.push(child.textContent.trim());
    }
    return out.filter(Boolean);
  }

  function list(node, depth) {
    const lines = [];
    let n = 1;
    for (const item of node.children) {
      if (!item.matches("li")) continue;
      const nested = [...item.children].filter((c) => c.matches("ul, ol"));
      const own = [...item.childNodes].filter((c) => !nested.includes(c));
      const text = own
        .map((c) =>
          c.nodeType === 1
            ? c.matches(SEL.skip)
              ? ""
              : inline(c)
            : c.textContent,
        )
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      lines.push(
        "  ".repeat(depth) + (node.matches("ol") ? `${n++}. ` : "- ") + text,
      );
      for (const sub of nested) lines.push(list(sub, depth + 1));
    }
    return lines.join("\n");
  }

  function table(node) {
    const rows = [...node.querySelectorAll("tr")].map((tr) =>
      [...tr.children].map((cell) => inline(cell).replace(/\s+/g, " ").trim()),
    );
    if (!rows.length) return "";
    const line = (cells) => "| " + cells.join(" | ") + " |";
    return [
      line(rows[0]),
      line(rows[0].map(() => "---")),
      ...rows.slice(1).map(line),
    ].join("\n");
  }

  function markdown(node) {
    return blocks(node, 0)
      .join("\n\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  // --- Composer ------------------------------------------------------------

  function sendReady(doc) {
    const button = one(doc, SEL.send);
    return button && ready(button) ? button : null;
  }
  const ready = (button) =>
    !button.disabled && button.getAttribute("aria-disabled") !== "true";

  async function waitFor(check, ms, doc = document, signal) {
    const until = Date.now() + ms;
    const first = check();
    if (first) return first;
    if (ms <= 0) return null;
    return new Promise((resolve, reject) => {
      let timer;
      const cancel = () => finish(null);
      const finish = (value, error) => {
        signal?.removeEventListener("abort", cancel);
        observer.disconnect();
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(value);
      };
      const probe = () => {
        try {
          // A delayed timer or DOM change cannot extend this wait.
          if (Date.now() >= until) return finish(null);
          const value = check();
          if (value) finish(value);
        } catch (error) {
          finish(null, error);
        }
      };
      const observer = new MutationObserver(probe);
      observer.observe(doc, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
      const expire = () => {
        if (Date.now() < until) timer = setTimeout(expire, until - Date.now());
        else finish(null);
      };
      timer = setTimeout(expire, ms);
      if (signal?.aborted) cancel();
      else signal?.addEventListener("abort", cancel, { once: true });
    });
  }

  const bare = (text) => text.replace(/\s/g, "");

  /** chatgpt.com turns one paste of somewhere between 8000 and 10000
   * characters into an attachment (#429, 2026-11-19: 8000 stayed text, 10000
   * did not). */
  const PIECE = 6000;
  const GLUE = 1000;

  /** `text` in pieces of at most `max` characters, cut after a line where it
   * can be: a line longer than `max` is cut within, never inside a character
   * of two UTF-16 units (an emoji) nor between a CR and its LF. A piece of
   * only spaces and line breaks is not cut off: it goes with the next words,
   * a few characters over `max`, so every piece shows it went in; only a run
   * of them longer than `GLUE` more is cut off by itself (#435 review P2-02),
   * so no piece nears the attachment length. */
  function pieces(text, max = PIECE) {
    const out = [];
    let piece = "";
    for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
      for (let at = 0, end; at < line.length; at = end) {
        end = Math.min(at + max, line.length);
        if (end < line.length && /[\uD800-\uDBFF\r]/.test(line[end - 1]))
          end -= 1;
        const part = line.slice(at, end);
        if (
          piece.length + part.length > max &&
          (bare(piece) || piece.length + part.length > max + GLUE)
        ) {
          out.push(piece);
          piece = "";
        }
        piece += part;
      }
    }
    if (piece) out.push(piece);
    return out;
  }

  /** Pastes `text` at the end of the box a piece at a time; paste keeps its
   * paragraphs. Whether each piece went in whole: the box grew by all of its
   * characters, spaces aside (the page takes a paste as typed, #429). */
  async function paste(
    doc,
    box,
    text,
    wait = waitFor,
    timely = () => {},
    put = {},
  ) {
    let written = "";
    for (const piece of pieces(text)) {
      timely();
      if (
        one(doc, SEL.composer) !== box ||
        one(doc, SEL.files) ||
        streaming(doc) ||
        bare(box.textContent) !== written
      )
        return false;
      written += bare(piece);
      const data = new DataTransfer();
      data.setData("text/plain", piece);
      const event = new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      });
      const selection = doc.getSelection();
      timely();
      selection.selectAllChildren(box);
      timely();
      selection.collapseToEnd();
      timely();
      box.dispatchEvent(event);
      put.box = box;
      put.written = (put.written ?? "") + piece;
      if (
        !(await wait(
          () => bare(box.textContent).length >= written.length,
          3000,
        )) ||
        bare(box.textContent) !== written
      )
        return false;
    }
    return true;
  }

  /** Words that did not go, send never pressed for them: they are not in
   * the conversation, and PostPane lets them go again (#466). */
  const unsent = (reason) => ({ ok: false, reason, pressed: false });

  /** Thrown by a wait that ends out of the time a sending has; and when the
   * page no longer shows the conversation the words are for. */
  const LATE = Symbol("late");
  const ELSEWHERE = Symbol("elsewhere");
  const INTERRUPTED = Symbol("interrupted");

  // Capture before waiting for the editor. A stop button may come and go
  // entirely while the worker is bringing the tab forward. Keep observing
  // until the retry ends, including a pulse within one mutation batch.
  function watchTurn(doc, shows = () => true) {
    const prompt = lastPromptId(doc);
    const latest = () => newest(doc, SEL.assistant)?.node;
    const answerId = (node) =>
      node?.getAttribute(IDS)?.trim().split(/\s+/).at(-1) || null;
    const reply = latest();
    const question = newestPrompt(doc)?.node.closest(`[${UNIT}]`);
    const answer = answerId(reply);
    const empty =
      !hasPrompt(doc) && !reply && !conversationId(doc.location.href);
    const reliable = empty || (!!prompt && !!answer && answered(doc));
    let changed = streaming(doc);
    const stop = (node) =>
      node.nodeType === 1 &&
      (node.matches('[data-testid="stop-button"]') ||
        (node.matches("button") &&
          STOP_LABELS.includes(node.getAttribute("aria-label"))) ||
        streaming(node));
    const observe = (records) => {
      if (changed) return;
      for (const r of records) {
        if (
          r.type === "attributes"
            ? r.attributeName === IDS
              ? (r.target === question || r.target === reply) &&
                r.oldValue !== r.target.getAttribute(IDS)
              : r.attributeName === "aria-label"
                ? STOP_LABELS.includes(r.oldValue) ||
                  STOP_LABELS.includes(r.target.getAttribute("aria-label"))
                : r.oldValue === "stop-button" ||
                  r.target.getAttribute("data-testid") === "stop-button"
            : [...r.addedNodes, ...r.removedNodes].some(stop)
        ) {
          changed = true;
          break;
        }
      }
    };
    // Even a trip to another project and back may redraw the composer
    // without changing a prompt or triggering a trusted input event.
    const view = doc.defaultView;
    const leave = () => (changed = true);
    const moved = () => {
      if (!shows()) leave();
    };
    view.navigation?.addEventListener("currententrychange", moved);
    view.addEventListener("pagehide", leave);
    const observer = new MutationObserver(observe);
    observer.observe(doc.documentElement, {
      childList: true,
      subtree: true,
      attributeFilter: ["aria-label", "data-testid", IDS],
      attributeOldValue: true,
    });
    const stamp = {
      key: crypto.getRandomValues(new Uint32Array(4)).join("-"),
      prompt,
      answer,
    };
    return {
      stamp,
      reliable,
      same() {
        observe(observer.takeRecords());
        return (
          !changed &&
          shows() &&
          !streaming(doc) &&
          lastPromptId(doc) === prompt &&
          answerId(latest()) === answer &&
          (!empty || (!hasPrompt(doc) && !latest()))
        );
      },
      close() {
        observer.disconnect();
        view.navigation?.removeEventListener("currententrychange", moved);
        view.removeEventListener("pagehide", leave);
      },
    };
  }

  /** Waits for a conversation's page to draw its turns (#782). The real site
   * showed an empty `main` for some 600 ms, then the turns and the composer
   * together, and for a project's conversation opened at `/c/<id>` moved to
   * the project's address 160 ms after, drawing the page anew (2026-12-23):
   * that move, and the turns of the page then shown, are waited for as well.
   * Resolves to the answer when the words are not to go: the page left the
   * conversation meanwhile and came back (as `watchTurn` has it), it is no
   * longer `untouched`, or turns it had shown are not drawn again. Else to null: what the page then
   * lacks, or that it shows another conversation, `submit` says. */
  async function drawn(doc, until, shows, untouched, signal) {
    const view = doc.defaultView;
    let left = false;
    const leave = () => (left = true);
    const moved = () => {
      if (!shows()) leave();
    };
    view.navigation?.addEventListener("currententrychange", moved);
    view.addEventListener("pagehide", leave);
    const prompted = () => hasPrompt(doc);
    const settled = () =>
      !doc.location.pathname.startsWith("/c/") &&
      prompted() &&
      (answered(doc) || streaming(doc));
    const wait = (check, ms) =>
      waitFor(
        // Looked to at each change: the same words gone in by hand, or found
        // drawn, may be out of sight again once the site moves the page.
        () => left || (left = !untouched()) || check(),
        Math.max(0, Math.min(ms, until - 2000 - Date.now())),
        doc,
        signal,
      );
    try {
      await wait(() => prompted() || one(doc, SEL.composer), 15000);
      const seen = await wait(prompted, 2000);
      if (seen) {
        await wait(settled, 1500);
        await wait(prompted, 15000);
      }
      if (!shows() || signal?.aborted) return null;
      if (left || !untouched()) return { ok: false, reason: "busy" };
      return seen && !prompted() ? unsent("page-unavailable") : null;
    } finally {
      view.navigation?.removeEventListener("currententrychange", moved);
      view.removeEventListener("pagehide", leave);
    }
  }

  /** Puts `text` in the composer and presses send. Resolves `{ok, reason?}`;
   * not ok, `pressed` says whether send was pressed (then they may have
   * gone all the same); ok, `promptId`, ChatGPT's id of the prompt it
   * became, once the page shows it (#410). Send is pressed by `until` or not
   * at all (#466 review P1-01): PostPane stops waiting for word, and what is
   * said after of words not pressed is not heard, so the waits before the
   * press end by then, and out of time nothing is pressed. Nor is the box
   * touched again (#466 review P1-02): `timely` ends the try out of time,
   * looked to when asked, after each wait, and right before each thing
   * done to the box. The moment the time is up is out of it, as the extension
   * counts (#466 review P2-03). With `shows`, whether the page still shows
   * the conversation the words are for, the try ends the same way once it
   * does not (#507 review P1-03): the page may be moved to another
   * conversation while the words go in, and they are not sent into that
   * one. While still in time, only words proven to be ours in that very
   * editor may be taken back (`takeBack`, #754). On a moved page, `left`
   * reports a possible residue. Past the cutoff even cleanup is read-only.
   * `own`: the words
   * PostPane put in here before, which may be emptied out; any others in the
   * box are Changhao's, and then nothing is put in (#669). `prints`: the
   * words open a conversation, from a new chat's page, where the words of
   * an earlier opening with one of these fingerprints, put back by
   * chatgpt.com, are PostPane's too (`leftBefore`, #728). */
  async function submit(
    doc,
    text,
    until = Infinity,
    shows = () => true,
    own = [],
    prints = [],
    untouched = () => true,
    turn,
    stage = () => {},
    signal,
  ) {
    const put = { stage, area: area(doc) };
    const timely = () => {
      if (!untouched()) throw INTERRUPTED;
      if (Date.now() >= until) throw LATE;
      if (!shows()) throw ELSEWHERE;
      if (turn && !turn.same()) throw INTERRUPTED;
      // The last DOM scan itself can cross the cutoff.
      if (Date.now() >= until) throw LATE;
    };
    const wait = async (check, ms, spare = 0) => {
      const got = await waitFor(
        check,
        Math.max(0, Math.min(ms, until - spare - Date.now())),
        doc,
        signal,
      );
      timely();
      return got;
    };
    try {
      timely();
      return await press(doc, text, wait, timely, put, shows, own, prints);
    } catch (error) {
      // The person may already have sent it. Do not undo their edit or
      // claim that no send occurred, even if our own click never ran.
      if (![INTERRUPTED, LATE, ELSEWHERE].includes(error)) throw error;
      const moved = put.box && !shows();
      const left =
        moved &&
        (error === ELSEWHERE
          ? takeBack(doc, put, untouched, until)
          : !!bare(one(doc, SEL.composer)?.textContent ?? ""));
      const reason = error === LATE ? "timeout" : "other-conversation";
      const result =
        error === INTERRUPTED ? { ok: false, reason: "busy" } : unsent(reason);
      return { ...result, ...(left && { left }) };
    }
  }

  /** The first line PostPane's words begin with in a conversation that
   * holds a review: 「【驿窗送审 <request>】」, the request naming when they
   * went (the host's `handoff/sending/book_unsure.rs`, `TAG_OPEN`). */
  const OWN = "【驿窗送审 ";

  // A different project, including a move between home and a project,
  // must never authorize a cleanup, even if the editor node was reused.
  const area = (doc) =>
    doc.location.origin +
    doc.location.pathname.replace(/\/c\/[0-9a-f-]+\/?$/i, "");

  // The exact submitted piece(s), preserving spaces and blank lines. A
  // native insertText may draw the next lines as unstyled divs.
  function putExactly(box, written) {
    const plain = homeText(box);
    if (plain !== null) return plain === written;
    return (
      [...box.querySelectorAll("*")].every(
        (n) =>
          (n.tagName === "DIV" || n.tagName === "BR") && !n.attributes.length,
      ) && box.innerText === written + (written.endsWith("\n") ? "\n" : "")
    );
  }

  function takeBack(doc, { box, written, area: original }, untouched, until) {
    if (!bare(one(doc, SEL.composer)?.textContent ?? "")) return false;
    const ours = () =>
      Date.now() < until &&
      untouched() &&
      doc.defaultView.document === doc &&
      area(doc) === original &&
      box.isConnected &&
      all(doc, SEL.composer).length === 1 &&
      one(doc, SEL.composer) === box &&
      !one(doc, SEL.files) &&
      !streaming(doc) &&
      named(written) &&
      putExactly(box, written) &&
      Date.now() < until;
    if (!ours()) return true;
    box.focus({ preventScroll: true });
    const selection = doc.getSelection();
    if (!selection || doc.activeElement !== box || !ours()) return true;
    selection.selectAllChildren(box);
    if (
      doc.activeElement !== box ||
      !box.contains(selection.anchorNode) ||
      !box.contains(selection.focusNode) ||
      !ours()
    )
      return true;
    doc.execCommand("delete", false);
    return !!bare(box.textContent);
  }

  async function press(
    doc,
    text,
    wait,
    timely,
    put = {},
    shows = () => true,
    own = [],
    prints = [],
  ) {
    const initialPrompt = lastPromptId(doc);
    if (streaming(doc)) return unsent("busy");
    // Given up before the cutoff, the page still gets to say send was never
    // pressed; at the cutoff itself the worker stops listening and takes it
    // as not known (#758). A hidden tab's timer may wake a second late.
    const find = () => one(doc, SEL.composer);
    const box = await wait(find, 15000, 2000);
    if (lastPromptId(doc) !== initialPrompt)
      return { ok: false, reason: "busy" };
    if (!box)
      return unsent(one(doc, SEL.codexBox) ? "codex-mode" : "no-composer");
    timely();
    box.focus();
    // PostPane's words of an earlier turn, which ChatGPT kept, would go out in
    // front of these (#410): the box is emptied first, and send is waited
    // off, so the button they lit is not taken for these words'. On a new
    // chat's page, so are an earlier opening's, word for word (#728). Any
    // other words there are Changhao's: they stay, and these do not go
    // (#669).
    const left = bare(box.textContent) ? await leftBefore(doc, prints) : "";
    timely();
    // The box drawn anew while the fingerprint was made (#729 review round
    // 3): nothing is done to either; a second try looks at the new one.
    if (one(doc, SEL.composer) !== box) return unsent("composer-mismatch");
    // Read now, after the fingerprint was made: what is emptied next is
    // what was looked at, with nothing done to the page in between.
    const held = bare(box.textContent);
    const ours = () =>
      one(doc, SEL.composer) === box &&
      bare(box.textContent) === held &&
      (holdsOwn(doc, [own, text].flat()) || still(box, left)) &&
      !one(doc, SEL.files);
    if (held && !ours()) return unsent("draft");
    if (held) {
      put.stage("writing");
      timely();
      // What is emptied is the box just looked at (round 3).
      box.focus();
      timely();
      doc.execCommand("selectAll", false);
      timely();
      if (!ours() || streaming(doc)) return unsent("composer-mismatch");
      timely();
      doc.execCommand("delete", false);
      await wait(() => !sendReady(doc), 2000);
    }
    // Send lit with the box empty: an attachment an earlier try left beside
    // the box, which emptying it does not reach, would go out with these
    // words and be reviewed in their place (#429).
    const files = () => !!one(doc, SEL.files);
    if (
      sendReady(doc) ||
      files() ||
      bare(box.textContent) ||
      one(doc, SEL.composer) !== box
    )
      return unsent("composer-mismatch");
    // The fallback can be replaced by a restored draft of the same
    // length. Hold both paths to the actual words (#734).
    const holding = () => bare(box.textContent) === bare(text);
    const sameBox = () =>
      one(doc, SEL.composer) === box && lastPromptId(doc) === initialPrompt;
    const changed = () => {
      if (lastPromptId(doc) !== initialPrompt)
        return { ok: false, reason: "busy" };
      if (streaming(doc))
        return holding() && sameBox()
          ? unsent("busy")
          : { ok: false, reason: "busy" };
      // The editor itself was replaced after the paste. Only the same
      // unsent words in the new editor can use the existing retry.
      if (!sameBox()) {
        const next = one(doc, SEL.composer);
        // Or the site moved the conversation as the words went in (#782):
        // all that was put in stands in the copy it hides, which sends
        // nothing, though the page shown has no box drawn yet. Fewer words
        // there may have been sent.
        const hidden =
          copied(doc)(box) && bare(box.textContent) === bare(put.written ?? "");
        return !files() &&
          (hidden || (next && bare(next.textContent) === bare(text)))
          ? unsent("composer-mismatch")
          : { ok: false, reason: "busy" };
      }
      return files() ? unsent("composer-mismatch") : null;
    };
    if (!held) put.stage("writing");
    timely();
    const pasted = await paste(doc, box, text, wait, timely, put);
    const afterPaste = changed();
    if (afterPaste) return afterPaste;
    let button = pasted
      ? await wait(() => holding() && sendReady(doc), 3000)
      : null;
    if (!button) {
      // Send lit with the words not in the box: something else is in the
      // composer, such as a paste ChatGPT made an attachment (#429). Sent,
      // the page would show no words to know the answer by.
      timely();
      const beforeTyping = changed();
      if (beforeTyping) return beforeTyping;
      if (sendReady(doc) || !bare(text).startsWith(bare(box.textContent)))
        return unsent("composer-mismatch");
      box.focus();
      timely();
      doc.execCommand("selectAll", false);
      timely();
      if (
        !sameBox() ||
        files() ||
        streaming(doc) ||
        !bare(text).startsWith(bare(box.textContent))
      )
        return { ok: false, reason: "busy" };
      timely();
      doc.execCommand("insertText", false, text);
      put.written = text;
      button = await wait(() => sendReady(doc), 5000);
    }
    if (!button) return unsent("send-failed");
    if (!holding()) return unsent("composer-mismatch");
    // An answer begun since the words started going in (review P1-04): a
    // page just loaded may not have drawn yet that one is being written.
    if (streaming(doc)) return unsent("busy");
    const before = lastPromptId(doc);
    // Away from the conversation's end, a prompt newer than `before` may not
    // be drawn: one drawn after it later is not these words' for that.
    const last = newestPrompt(doc)?.node.closest(`[${UNIT}]`);
    const anchor =
      last && !behind(doc)
        ? { id: before, key: last.getAttribute(UNIT) }
        : null;
    const fresh = !conversationId(doc.location.href);
    timely();
    const beforeClick = changed();
    if (beforeClick) return beforeClick;
    if (sendReady(doc) !== button || !holding())
      return unsent("composer-mismatch");
    put.stage("clicking");
    timely();
    button.click();
    put.stage("clicked");
    const started = await waitFor(
      // Still whole in a copy the site hid meanwhile, they were not taken:
      // the send button of the page shown says nothing of them (#782).
      () =>
        streaming(doc) || (!sendReady(doc) && !(copied(doc)(box) && holding())),
      5000,
      doc,
    );
    if (!started) return { ok: false, reason: "send-failed", pressed: true };
    // The prompt the words became: read only while the page shows what it
    // did as send was pressed (#542 review round 5, P1-06). Moved on since,
    // the newest prompt is another conversation's, not these words'.
    const moved = {};
    // On a new chat's page, a file ChatGPT made of the words has nothing on
    // it to know it by: the last one shown there alone, until the page moves
    // on or the time is out, not the first (#665 round 2, P2-01). `opened`
    // holds it to the newest prompt of the conversation it came to.
    let file = null;
    const known = await waitFor(
      () => {
        if (!shows()) return moved;
        if (fresh) file = loneFile(doc, before);
        return became(doc, text, before, anchor);
      },
      3000,
      doc,
    );
    const promptId = known && known !== moved ? known : file;
    return promptId ? { ok: true, promptId } : { ok: true };
  }

  /** ChatGPT's id of the prompt `text` became, send pressed while `before`
   * was the newest drawn; null while the page does not show it. Another id than `before` is not enough (#544, 2026-12-02): drawn again
   * after send, a page showed an old prompt for a moment, its id was kept as
   * the words', and their answer was never taken. So the newest prompt shows
   * the words: as `begins` tells them, or whole when they name no request
   * (the daily self-check's). A long paste ChatGPT made a file (#410) shows
   * its name only: it stands after `anchor`, still drawn. A prompt with no
   * words yet is asked again. */
  function became(doc, text, before, anchor) {
    const found = newestPrompt(doc);
    const id = lastPromptId(doc);
    if (!id || id === before) return null;
    if (pasted(found.node)) {
      const last = anchor && placeOf(doc, anchor);
      return Number.isInteger(last) && found.place > last ? id : null;
    }
    const words = promptWords(found.node);
    const ours = named(text) ? begins(words, text) : just(words, text);
    return ours ? id : null;
  }

  /** The id of the only prompt on the page when it shows a pasted file only,
   * and is not `before`. */
  function loneFile(doc, before) {
    const id = lastPromptId(doc);
    const alone = promptCount(doc) === 1 && pasted(newestPrompt(doc).node);
    return alone && id !== before ? id : null;
  }

  /** How many prompts the page holds, copies of one counted once. */
  function promptCount(doc) {
    const keyOf = (node) =>
      node.closest(`[${UNIT}]`)?.getAttribute(UNIT) ?? node;
    return new Set(all(doc, SEL.prompt).map(keyOf)).size;
  }

  /** The words a prompt's node shows: its bubble's, else its own; "" with
   * none drawn (yet). */
  function promptWords(node) {
    const bubble = node.matches(SEL.user) ? node : node.querySelector(SEL.user);
    return shownText(bubble ?? node);
  }

  /** Whether a prompt shows only the file ChatGPT made of a long paste:
   * 「粘贴的文本 (1).txt文档」 or "Pasted text.txt Document" (the host's
   * `desk_belongs.rs` `attached`). */
  function pasted(node) {
    const turn = node.closest(`[${UNIT}]`) ?? node;
    const reader = [...turn.querySelectorAll(".sr-only")];
    const said = reader.reduce(
      (text, one) => text.replace(one.textContent, ""),
      turn.textContent,
    );
    const name = bare(said);
    return (
      /^(粘贴的文本|pastedtext)/i.test(name) &&
      name.includes(".txt") &&
      name.length <= 60
    );
  }

  /** Where the prompt that was `{id, key}` (its message id, else its unit's
   * key) stands in the conversation's order; null when it is not drawn. */
  function placeOf(doc, { id, key }) {
    const has = (node) =>
      id
        ? (node.getAttribute(IDS) || "").split(/\s+/).includes(id)
        : node.getAttribute(UNIT) === key;
    return newest(doc, `[${UNIT}]`, has)?.place ?? null;
  }

  /** Whether `text`, sent on a new chat's page, is the prompt of the
   * conversation this page shows (#542 review round 4, P1-06): Changhao may
   * have moved the tab on to one of his own meanwhile. Its newest prompt is
   * `promptId`, the one the words became as the page that sent them showed
   * it; with that known, nothing else counts (round 5). Not known: it holds
   * one prompt only, whose words begin as these do. One with no words of its own (ChatGPT made a long paste an
   * attachment, #410) is no proof. `whole`: the words name no request but
   * are one of a kind (the daily self-check's, dated): the one prompt is
   * just these, whole (#544). */
  function opened(doc, text, promptId, whole = false) {
    if (promptId) return lastPromptId(doc) === promptId;
    if (promptCount(doc) !== 1) return false;
    const words = promptWords(newestPrompt(doc).node);
    return whole ? just(words, text) : begins(words, text);
  }

  /** Whether the words a prompt shows, `shown`, begin as `text` does: its
   * first `HEAD` characters (#542 review round 5), as the page draws them
   * (`plain`). Only words whose first line names their request (`named`) can
   * be told so: words alike are not proof they are these (round 6, owner
   * 2026-11-27 「甲」), nor that line quoted with others after it (#665 round
   * 1, P1-02). No words is no proof. */
  function begins(shown, text) {
    if (!named(text)) return false;
    return [true, false].some((fences) =>
      plain(shown, fences).startsWith(plain(text, fences).slice(0, HEAD)),
    );
  }
  const HEAD = 100;

  /** Whether a prompt shows just `text`, whole. */
  const just = (shown, text) => !!plain(shown) && plain(shown) === plain(text);

  /** Words without what the page draws its own way (the host's
   * `desk_belongs.rs` `bare`): spaces; inline code's marks (#544, 2026-12-05:
   * an opening with one in its first 100 characters was never confirmed);
   * and, `fences` false, a code block's fence lines. */
  function plain(text, fences = true) {
    return (text ?? "")
      .split("\n")
      .filter((line) => fences || !line.trimStart().startsWith("```"))
      .join("")
      .replace(/[\s`]/g, "");
  }

  /** Whether `text`'s first line names the request it went as:
   * 「【驿窗送审 <request>】」. */
  const named = (text) => {
    const first = (text ?? "").split("\n", 1)[0];
    return (
      first.startsWith(OWN) &&
      first.endsWith("】") &&
      first.length > OWN.length + 1
    );
  };

  /** Page check (#548): what PostPane reads that this page cannot find, by
   * name; empty when all is there. Each is looked for as the rest of this
   * file looks for it, so a check that passes is one the reads pass.
   * - `composer`: no box to put words in. Not the send button: an empty
   *   composer shows a voice button in its place (seen 2026-11-27), and
   *   sending says so itself (`send-failed`);
   * With `held`, the conversation is known to hold a prompt of PostPane's:
   * - `turns`: no prompt at all;
   * - `prompt-ids`: no message ids (answers are taken by them, #410);
   * - `answers`, `bubbles`: two prompts or more, and no answer, or no
   *   prompt words, among them.
   * A page still drawing its history may lack its turns a moment: PostPane
   * acts only on what two reads minutes apart find. */
  function shape(doc, held = false) {
    const missing = [];
    if (!one(doc, SEL.composer)) missing.push("composer");
    if (!held) return missing;
    if (!one(doc, SEL.prompt)) return [...missing, "turns"];
    if (!one(doc, SEL.ids)) missing.push("prompt-ids");
    const prompts = new Set(
      all(doc, SEL.prompt).map(
        (node, i) => node.closest(`[${UNIT}]`)?.getAttribute(UNIT) ?? i,
      ),
    );
    if (prompts.size >= 2 && !one(doc, SEL.assistant)) missing.push("answers");
    if (prompts.size >= 2 && !one(doc, SEL.user)) missing.push("bubbles");
    // The newest answer in a writing block whose text is not found (#707).
    const answer = newest(doc, SEL.assistant)?.node;
    if (answer && unreadWriting(answer)) missing.push("writing");
    return missing;
  }

  /** The page's structure for the daily self-check (#544-6), kept on this
   * machine as a test fixture: what the reads here rely on, with every word
   * replaced by a placeholder. Scripts, styles, pictures' insides and form
   * values go; attributes stay only where they are structure (class, id,
   * role, type, data-*, contenteditable, aria-hidden, a button's label).
   * Words held in attributes are replaced too: a button's label (on the
   * real page they name projects, and quote a chat's words), and a data-*
   * value that is not plain ASCII or that names something by its attribute
   * (2026-11-30, the first real copy held project names in both). Ids and
   * markers the reads use are ASCII, and stay. */
  function snapshot(doc) {
    const root = doc.body.cloneNode(true);
    const dropped = "script, style, noscript, template, link, iframe, img";
    for (const node of root.querySelectorAll(dropped)) node.remove();
    for (const svg of root.querySelectorAll("svg")) svg.replaceChildren();
    const kept = (node, name) =>
      [
        "class",
        "id",
        "role",
        "type",
        "contenteditable",
        "aria-hidden",
      ].includes(name) ||
      name.startsWith("data-") ||
      (name === "aria-label" && node.tagName === "BUTTON");
    const worded = (name, value) =>
      name === "aria-label" ||
      (name.startsWith("data-") &&
        (/[^\x20-\x7e]/.test(value) ||
          /label|title|name|preview|tooltip/i.test(name)));
    for (const node of [root, ...root.querySelectorAll("*")])
      for (const { name, value } of [...node.attributes])
        if (!kept(node, name)) node.removeAttribute(name);
        else if (worded(name, value)) node.setAttribute(name, "字");
    const walker = doc.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT,
    );
    const words = [];
    while (walker.nextNode()) words.push(walker.currentNode);
    for (const node of words) {
      if (node.nodeType === Node.COMMENT_NODE) node.remove();
      else if (node.data.trim())
        node.data = "字".repeat(Math.min(node.data.trim().length, 12));
    }
    return `<!doctype html><html><body>${root.innerHTML}</body></html>`;
  }

  globalThis.PostPanePage = {
    SEL,
    WATCHED,
    shape,
    chatLimited,
    snapshot,
    conversationId,
    openingTarget,
    isStop,
    addedStop,
    stopControl,
    streaming,
    cutOff,
    broke,
    title,
    lastReply,
    lastPrompt,
    matchesPrompt,
    hasPrompt,
    lastPromptId,
    promptOrder,
    followsPrompt,
    priorTurns,
    promptUnit,
    redraws,
    writingAnswer,
    answered,
    marked,
    opened,
    begins,
    drafting,
    editedDraft,
    holdsOwn,
    print,
    leftBefore,
    restoreHome,
    exactOpening,
    reveal,
    behind,
    markdown,
    watchTurn,
    drawn,
    submit,
  };
})();
