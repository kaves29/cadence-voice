// iPhone Safari records audio/mp4; other browsers may only offer WebM or Ogg.
const MIME_TYPES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
export const MAX_SECONDS = 120;

export const canRecord = () => Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

// Resolves once recording has started. `finished` resolves with the take, however recording ends.
export async function startRecording() {
  // Safari only starts an audio context created directly inside the tap.
  const Context = window.AudioContext || window.webkitAudioContext;
  const context = Context ? new Context() : null;
  context?.resume().catch(() => {});

  let stream, recorder;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    const mimeType = MIME_TYPES.find(type => MediaRecorder.isTypeSupported(type));
    recorder = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: 96000 });
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    context?.close().catch(() => {});
    throw error;
  }

  let analyser = null;
  if (context) {
    analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
  }
  const samples = new Float32Array(analyser?.fftSize ?? 0);
  const chunks = [];
  let startedAt = performance.now(), seconds = 0, peak = 0, metered = false, interrupted = false;

  function stop() {
    if (recorder.state === 'inactive') return;
    seconds = elapsed();
    recorder.stop();
  }
  function interrupt() {
    if (recorder.state === 'inactive') return;
    interrupted = true;
    stop();
  }
  function onHidden() { if (document.hidden) interrupt(); }
  const elapsed = () => (performance.now() - startedAt) / 1000;

  // A phone call or Siri mutes or ends the track; locking the phone hides the page.
  const [track] = stream.getAudioTracks();
  track.addEventListener('mute', interrupt);
  track.addEventListener('ended', interrupt);
  document.addEventListener('visibilitychange', onHidden);

  let wakeLock = null;
  navigator.wakeLock?.request('screen').then(lock => {
    wakeLock = lock;
    if (recorder.state === 'inactive') lock.release();
  }).catch(() => {});

  const finished = new Promise((resolve, reject) => {
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = async () => {
      seconds ||= elapsed();
      document.removeEventListener('visibilitychange', onHidden);
      // Safari keeps playback quiet while the microphone is open, so release it before listening back.
      stream.getTracks().forEach(each => each.stop());
      context?.close().catch(() => {});
      wakeLock?.release().catch(() => {});
      const mimeType = recorder.mimeType || chunks[0]?.type || '';
      try {
        const audio = await new Blob(chunks, { type: mimeType }).arrayBuffer();
        if (!audio.byteLength) throw new Error('empty recording');
        resolve({ audio, mimeType, seconds, interrupted, silent: metered && peak < .008 });
      } catch (error) { reject(error); }
    };
  });

  recorder.start();
  startedAt = performance.now();
  if (document.hidden) interrupt();

  return {
    stop, finished, elapsed,
    // 0 to 1, roughly how loud the voice is right now.
    level() {
      if (!analyser || context.state !== 'running') return 0;
      analyser.getFloatTimeDomainData(samples);
      const loudness = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
      metered = true;
      peak = Math.max(peak, loudness);
      return Math.min(1, Math.sqrt(loudness * 5));
    },
  };
}
