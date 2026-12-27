import { COLLECTOR_URL } from './config.js';
import { allTakes, deleteTake } from './store.js';

export const isConnected = Boolean(COLLECTOR_URL);
const RETRY_SECONDS = [5, 15, 30, 60];

class Rejected extends Error {}

async function post(body, timeoutMs) {
  const response = await fetch(COLLECTOR_URL, {
    method: 'POST',
    // text/plain avoids a CORS preflight, which Apps Script cannot answer.
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const reply = await response.json();
  if (reply.ok !== true) throw new Rejected(reply.error || 'The server refused this recording.');
  return reply;
}

function toBase64(buffer) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([buffer]));
  });
}

export async function requestSlot(participantId) {
  return (await post({ action: 'join', participantId }, 8000)).slot;
}

export async function sendTake(take) {
  const reply = await post({ ...take.details, action: 'submit', submissionId: take.submissionId, audio: await toBase64(take.audio) }, 90000);
  if (reply.submissionId !== take.submissionId) throw new Error('The server confirmed a different recording.');
}

export const queuedTakes = async () => (await allTakes()).filter(take => take.status === 'queued');

// Sends queued takes one at a time and keeps retrying. onChange receives { sending, waiting, error }.
export function createUploader({ onConfirmed, onChange }) {
  let draining = false, again = false, failures = 0, timer = 0;

  async function drain() {
    clearTimeout(timer);
    if (!isConnected) return onChange({ sending: false, waiting: (await queuedTakes()).length, error: '' });
    if (draining) { again = true; return; }
    draining = true;
    let error = '';
    let waiting = 0;
    try {
      do {
        again = false;
        error = '';
        const queue = await queuedTakes();
        waiting = queue.length;
        for (const take of queue) {
          onChange({ sending: true, waiting, error: '' });
          try {
            await sendTake(take);
            onConfirmed(take);
            await deleteTake(take.submissionId);
            waiting--;
          } catch (problem) {
            error = problem instanceof Rejected ? problem.message : 'Couldn’t reach the server.';
            if (!(problem instanceof Rejected)) break;
          }
        }
      } while (again);
    } catch {
      error = 'Couldn’t read the recordings saved on this phone.';
    } finally {
      draining = false;
    }
    onChange({ sending: false, waiting, error });
    if (!error) { failures = 0; return; }
    timer = setTimeout(drain, RETRY_SECONDS[Math.min(failures++, RETRY_SECONDS.length - 1)] * 1000);
  }

  addEventListener('online', drain);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) drain(); });
  return drain;
}
