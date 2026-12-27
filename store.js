// Recordings live in IndexedDB until the server confirms them, so a failed upload or a reload never loses one.
function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('cadence-recordings', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('takes', { keyPath: 'submissionId' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run(mode, action) {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('takes', mode);
      const request = action(transaction.objectStore('takes'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export const saveTake = take => run('readwrite', store => store.put(take));
export const deleteTake = submissionId => run('readwrite', store => store.delete(submissionId));
export const allTakes = () => run('readonly', store => store.getAll());

const STATE_KEY = 'cadence-session';

export function loadSession() {
  try { return JSON.parse(localStorage.getItem(STATE_KEY)); } catch { return null; }
}

export function saveSession(session) {
  try { localStorage.setItem(STATE_KEY, JSON.stringify(session)); } catch { /* Storage is blocked: the session still works until the page closes. */ }
}
