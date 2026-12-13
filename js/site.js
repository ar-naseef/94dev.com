// Sends the website forms to /api/request.
// On the campaign page it also records the optional voice note.

const MAX_SECONDS = 120; // longest voice note: 2 minutes

for (const form of document.querySelectorAll("form[data-request]")) {
  const status = form.querySelector(".form-status");
  const button = form.querySelector("button[type=submit]");
  const voice = setUpVoiceNote(form);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (voice) data.audio = await voice.read();
    if (!data.message.trim() && !data.audio) {
      status.textContent = "Please type your idea or record a voice note.";
      return;
    }

    button.disabled = true;
    status.textContent = "Sending…";
    try {
      const response = await fetch(form.action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error(response.status);
      form.reset();
      voice?.clear();
      status.textContent = form.dataset.thanks;
    } catch {
      status.innerHTML =
        'Your message did not send. Please email <a href="mailto:naseef@94dev.com">naseef@94dev.com</a> instead.';
    } finally {
      button.disabled = false;
    }
  });
}

// Makes the "Record a voice note" button work. Returns null when the form has
// no voice note part, or when the browser cannot record sound.
function setUpVoiceNote(form) {
  const box = form.querySelector(".voice");
  if (!box) return null;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    box.hidden = true;
    return null;
  }

  // First button: record, stop, record again. Second button: delete the voice note.
  const [button, deleteButton] = box.querySelectorAll("button");
  const hint = box.querySelector(".hint");
  const player = box.querySelector("audio");
  const startLabel = button.textContent;
  const startHint = hint.textContent;
  let recorder = null;
  let recording = null; // the finished voice note
  let timer = 0;

  const clear = () => {
    recording = null;
    player.hidden = true;
    player.removeAttribute("src");
    deleteButton.hidden = true;
    button.textContent = startLabel;
    hint.textContent = startHint;
  };

  deleteButton.addEventListener("click", clear);

  button.addEventListener("click", async () => {
    if (recorder?.state === "recording") return recorder.stop();
    if (recording) clear(); // the button said "Record again": the old voice note is replaced

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      hint.textContent = "The microphone is blocked. Please type your idea instead.";
      return;
    }

    const parts = [];
    let seconds = 0;
    recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
    recorder.ondataavailable = (event) => parts.push(event.data);
    recorder.onstop = () => {
      clearInterval(timer);
      stream.getTracks().forEach((track) => track.stop());
      recording = new Blob(parts, { type: recorder.mimeType });
      player.src = URL.createObjectURL(recording);
      player.hidden = false;
      button.textContent = "Record again";
      deleteButton.hidden = false;
      hint.textContent = "Recorded. It will be sent with the form.";
    };
    recorder.start();
    button.textContent = "Stop recording";
    hint.textContent = "Recording… 0:00 of 2:00";
    timer = setInterval(() => {
      seconds += 1;
      hint.textContent = `Recording… ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} of 2:00`;
      if (seconds >= MAX_SECONDS) recorder.stop();
    }, 1000);
  });

  return {
    clear,
    // The voice note as text (a "data URL"), so it can travel inside the form data.
    read: () =>
      recording &&
      new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(recording);
      }),
  };
}
