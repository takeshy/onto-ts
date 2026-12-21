// Both transports delegate all ontology operations to the same review-only browser tools as chat.
export async function openAIEvent(event, send, run, transcript) {
  if (event.type === "error") throw new Error("Realtime · " + (event.error?.code ?? "error"));
  if (event.type === "conversation.item.input_audio_transcription.completed") transcript("user", event.transcript);
  if (event.type === "response.output_audio_transcript.done") transcript("assistant", event.transcript);
  if (event.type !== "response.done") return;
  if (event.response.status === "failed") throw new Error("Realtime response failed");
  if (event.response.status !== "completed") return;
  const calls = event.response.output?.filter(item => item.type === "function_call") ?? [];
  for (const call of calls) {
    let result;
    try { result = await run(call.name, JSON.parse(call.arguments || "{}")); }
    catch { result = { error: "Invalid tool request" }; }
    send({ type: "conversation.item.create",
      item: { type: "function_call_output", call_id: call.call_id, output: JSON.stringify(result) } });
  }
  if (calls.length) send({ type: "response.create" });
}

export async function geminiTools(calls, run) {
  const functionResponses = [];
  for (const { id, name, args } of calls) {
    functionResponses.push({ id, name, response: { result: await run(name, args || {}) } });
  }
  return { toolResponse: { functionResponses } };
}

export function liveSession({ provider, lang, voice, run, transcript, connected, ended, openAIVoiceConfig }) {
  const controller = new AbortController();
  const { signal } = controller;
  let mic, peer, channel, speaker, socket, capture, playback, processor, next = 0, muted = false;
  let pendingLanguageUpdates = 0;
  const playing = new Set();
  const timedOut = () => stop(new Error(lang === "ja" ? "接続がタイムアウトしました。" : "Connection timed out."));
  let timeout = setTimeout(timedOut, 45000), started = false;
  function ready() {
    clearTimeout(timeout);
    if (signal.aborted || started) return;
    started = true;
    connected();
  }
  function silence() {
    for (const source of playing) source.stop();
    playing.clear();
    next = 0;
  }
  function stop(error) {
    if (signal.aborted) return;
    controller.abort();
    clearTimeout(timeout);
    mic?.getTracks().forEach(t => t.stop());
    channel?.close();
    peer?.close();
    if (speaker) { speaker.pause(); speaker.srcObject = null; }
    socket?.close();
    processor?.disconnect();
    silence();
    capture?.close();
    playback?.close();
    ended(error);
  }
  async function authorize(sdp) {
    const response = await fetch("/api/live", { method: "POST", signal,
      headers: { "Content-Type": "application/json", "X-Onto-Studio": "1" },
      body: JSON.stringify({ provider: provider.id, lang, voice, sdp }) });
    if (!response.ok) throw new Error("Live · HTTP " + response.status);
    return response.json();
  }
  function updateLanguage() {
    if (signal.aborted || channel?.readyState !== "open") return;
    // Wait for the session instructions to take effect before sending speech.
    mic.getAudioTracks()[0].enabled = false;
    if (started && !pendingLanguageUpdates) timeout = setTimeout(timedOut, 15000);
    pendingLanguageUpdates++;
    channel.send(JSON.stringify({ type: "session.update", session: openAIVoiceConfig(lang) }));
  }
  async function openai() {
    peer = new RTCPeerConnection();
    speaker = new Audio();
    speaker.autoplay = true;
    peer.ontrack = ({ streams }) => {
      if (signal.aborted) return;
      speaker.srcObject = streams[0];
      speaker.play().catch(stop);
    };
    peer.onconnectionstatechange = () => {
      if (["failed", "closed", "disconnected"].includes(peer.connectionState)) stop();
    };
    const track = mic.getAudioTracks()[0];
    track.enabled = false;
    peer.addTrack(track, mic);
    channel = peer.createDataChannel("oai-events");
    channel.onopen = updateLanguage;
    channel.onclose = () => stop();
    channel.onerror = () => stop(new Error("Realtime data channel error"));
    channel.onmessage = async e => {
      if (signal.aborted) return;
      try {
        const event = JSON.parse(e.data);
        if (event.type === "session.updated" && pendingLanguageUpdates) {
          pendingLanguageUpdates--;
          if (!pendingLanguageUpdates) {
            track.enabled = !muted;
            ready();
          }
        }
        await openAIEvent(event, msg => {
          if (!signal.aborted) channel.send(JSON.stringify(msg));
        }, run, transcript);
      } catch (error) { stop(error); }
    };
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    const answer = await authorize(offer.sdp);
    signal.throwIfAborted();
    await peer.setRemoteDescription({ type: "answer", sdp: answer.sdp });
  }
  function play(encoded) {
    const raw = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const data = new Int16Array(raw.buffer);
    const buffer = playback.createBuffer(1, data.length, 24000);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) samples[i] = data[i] / 32768;
    const source = playback.createBufferSource();
    source.buffer = buffer;
    source.connect(playback.destination);
    playing.add(source);
    source.onended = () => playing.delete(source);
    next = Math.max(playback.currentTime, next);
    source.start(next);
    next += buffer.duration;
  }
  async function gemini() {
    await capture.audioWorklet.addModule("/recorder.js");
    signal.throwIfAborted();
    const { token, setup } = await authorize();
    signal.throwIfAborted();
    processor = new AudioWorkletNode(capture, "studio-recorder");
    const url = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
    socket = new WebSocket(url + "?access_token=" + encodeURIComponent(token));
    socket.binaryType = "arraybuffer";
    const send = data => { if (!signal.aborted && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data)); };
    socket.onopen = () => send({ setup });
    socket.onclose = event => stop(event.wasClean ? undefined : new Error("Gemini Live · " + event.code));
    socket.onerror = () => stop(new Error("Gemini Live connection failed"));
    let input = "", output = "";
    socket.onmessage = async e => {
      if (signal.aborted) return;
      try {
        const msg = JSON.parse(typeof e.data === "string" ? e.data : new TextDecoder().decode(e.data));
        if (msg.error) throw new Error("Gemini Live · " + msg.error.code);
        if (msg.setupComplete) {
          processor.port.onmessage = ({ data }) => {
            if (!muted) send({ realtimeInput: { audio: {
              mimeType: "audio/pcm;rate=16000", data: btoa(String.fromCharCode(...new Uint8Array(data))),
            } } });
          };
          capture.createMediaStreamSource(mic).connect(processor).connect(capture.destination);
          ready();
        }
        if (msg.toolCall) send(await geminiTools(msg.toolCall.functionCalls, run));
        const content = msg.serverContent;
        if (!content) return;
        input += content.inputTranscription?.text ?? "";
        output += content.outputTranscription?.text ?? "";
        for (const part of content.modelTurn?.parts ?? []) {
          if (part.inlineData?.mimeType?.startsWith("audio/pcm")) play(part.inlineData.data);
        }
        if (content.interrupted) silence();
        if (content.turnComplete || content.interrupted) {
          if (input) transcript("user", input);
          if (output) transcript("assistant", output);
          input = output = "";
        }
      } catch (error) { stop(error); }
    };
  }
  async function start() {
    if (provider.live === "gemini") {
      playback = new AudioContext();
      capture = new AudioContext({ sampleRate: 16000 });
      await Promise.all([capture.resume(), playback.resume()]);
    }
    signal.throwIfAborted();
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
    if (signal.aborted) { mic.getTracks().forEach(t => t.stop()); return; }
    mic.getAudioTracks()[0].onended = () => stop();
    await (provider.live === "openai" ? openai() : gemini());
  }
  start().catch(stop);
  return {
    stop,
    setLanguage(nextLang) {
      if (lang === nextLang || signal.aborted) return;
      lang = nextLang;
      // Gemini binds the system instruction and speech locale to a single-use token.
      if (provider.live === "gemini") return stop();
      updateLanguage();
    },
    mute(value) {
      muted = value;
      mic?.getAudioTracks().forEach(t => { t.enabled = !muted && !pendingLanguageUpdates; });
      if (muted && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    },
  };
}
