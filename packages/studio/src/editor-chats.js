import { button, el, iconButton } from "./editor-controls.js";

// Keep the index small even for long chats. A transaction commits both records together.
export function browserChats() {
  let connection;
  function open() {
    return connection ??= new Promise((resolve, reject) => {
      const request = indexedDB.open("onto-ts-studio-chats", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("threads", { keyPath: "id" });
        request.result.createObjectStore("messages");
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = undefined; };
        resolve(db);
      };
    });
  }
  async function transact(mode, run) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["threads", "messages"], mode);
      const result = run(tx.objectStore("threads"), tx.objectStore("messages"));
      tx.oncomplete = () => resolve(result.result);
      tx.onabort = () => reject(tx.error);
    });
  }
  return {
    list: () => transact("readonly", threads => threads.getAll()),
    read: id => transact("readonly", (_, messages) => messages.get(id)),
    save: (thread, entries, previousTime) => transact("readwrite", (threads, messages) => {
      // A stale tab must not recreate a deleted chat or overwrite a newer reply.
      const existing = threads.get(thread.id);
      existing.onsuccess = () => {
        if (existing.result?.time !== previousTime) return threads.transaction.abort();
        threads.put(thread);
        messages.put(entries, thread.id);
      };
      return existing;
    }),
    remove: id => transact("readwrite", (threads, messages) => {
      threads.delete(id);
      return messages.delete(id);
    }),
    close() { connection?.then(db => db.close(), () => {}); connection = undefined; },
  };
}

export function chatThread(provider, file, folder, prompt) {
  return {
    id: crypto.randomUUID(), title: prompt.trim().replace(/\s+/g, " ").slice(0, 100),
    name: provider.name ?? provider.id, model: provider.model, origin: provider.origin,
    live: !!provider.live, file, folder,
  };
}

export function matchingProvider(thread, providers, file, folder) {
  if (thread.live || thread.file !== file || thread.folder !== folder) return;
  return providers?.find(p => !p.live && (p.name ?? p.id) === thread.name &&
    p.model === thread.model && p.origin === thread.origin);
}

export function openChats({ store, ja, active, select, clear, removed }) {
  const dialog = el("dialog", "studio-dialog chat-dialog");
  dialog.setAttribute("aria-labelledby", "chat-history-title");
  const heading = el("h2", "", ja ? "チャット履歴" : "Chat history");
  heading.id = "chat-history-title";
  const header = el("div", "studio-line");
  header.append(heading, button(ja ? "閉じる" : "Close", "", () => dialog.close()));
  const list = el("div", "chat-list");
  const error = el("p", "fail");
  error.setAttribute("role", "alert");
  const fail = () => { error.textContent = ja ? "履歴を操作できませんでした。" : "Could not access chat history."; };
  dialog.append(header, el("p", "", ja
    ? "会話と Live の文字起こしをこのブラウザに保存します。同じ文書とモデルでチャットを再開できます。"
    : "Chats and Live transcripts are saved in this browser. Resume chats with the same document and model."), list, error);
  const empty = () => {
    if (!list.children.length) list.append(el("p", "", ja ? "チャット履歴はありません。" : "No saved chats."));
  };
  const date = new Intl.DateTimeFormat(ja ? "ja" : "en", { dateStyle: "medium", timeStyle: "short" });
  store.list().then(threads => {
    for (const thread of threads.sort((a, b) => b.time - a.time)) {
      const row = el("div", "chat-row");
      const title = thread.title || (ja ? "無題" : "Untitled");
      const open = button("", "quiet chat-open", async () => {
        if (thread.id === active) return dialog.close();
        try {
          const messages = await store.read(thread.id);
          if (!messages) return fail();
          if (!dialog.open) return;
          dialog.close();
          select(thread, messages);
        } catch { fail(); }
      }, title);
      if (thread.id === active) open.setAttribute("aria-current", "true");
      open.append(el("strong", "", title), el("small", "", [date.format(thread.time), thread.file,
        thread.name + " · " + thread.model].join("  /  ")));
      const remove = iconButton("remove", (ja ? "削除 " : "Delete ") + title, async () => {
        if (!confirm(ja ? "「" + title + "」を削除しますか？" : 'Delete "' + title + '"?')) return;
        try {
          await store.remove(thread.id);
          removed?.(thread.id);
          if (active === thread.id) clear();
          row.remove();
          empty();
        } catch { fail(); }
      });
      row.append(open, remove);
      list.append(row);
    }
    empty();
  }).catch(fail);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
