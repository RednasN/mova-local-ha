// queue.js — sequential apply with a time-bounded 409 retry.
// The backend returns 409 "waiting for the robot to upload the edited map"
// while the /9 freshness gate is closed (it clears on re-upload or after 120 s).
// api/map exposes no /9 version, so we retry on a timer, not on live_frame_id.
export async function runQueue(edits, {
  api,
  report = () => {},
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  timeoutMs = 120000,
  retryDelayMs = 4000,
}) {
  const maxRetries = Math.max(1, Math.floor(timeoutMs / retryDelayMs));
  for (let index = 0; index < edits.length; index++) {
    const edit = edits[index];
    let attempt = 0;
    for (;;) {
      report({ index, total: edits.length, phase: attempt === 0 ? 'sending' : 'waiting', edit, attempt });
      try {
        await api.send(edit);
        break; // success -> next edit
      } catch (err) {
        // only the "robot still uploading the edited map" gate is transient; every other 409
        // (task open, wrong map, customised cleaning off, nothing moved, ...) is permanent.
        if (err && err.status === 409 && /waiting for the robot to upload/i.test(err.message || '') && attempt < maxRetries) {
          attempt++;
          await sleep(retryDelayMs);
          continue; // retry the same edit
        }
        report({ index, total: edits.length, phase: 'error', edit, error: err });
        return { done: false, failedIndex: index, error: err };
      }
    }
  }
  report({ index: edits.length, total: edits.length, phase: 'done' });
  return { done: true };
}
