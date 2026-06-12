// ============================================================
//  SensationalLove — Main App Logic
// ============================================================

// ---- Firebase Config ----
const firebaseConfig = {
  apiKey: "AIzaSyDsxXo3YRBV-S7O2id88EWcL4l-yBz5ZuY",
  authDomain: "sensationallove-bc08d.firebaseapp.com",
  databaseURL: "https://sensationallove-bc08d-default-rtdb.firebaseio.com",
  projectId: "sensationallove-bc08d",
  storageBucket: "sensationallove-bc08d.firebasestorage.app",
  messagingSenderId: "561462785888",
  appId: "1:561462785888:web:ac8011ecb1fbe36016d005"
};

// ---- Cloudinary Config ----
const CLOUD = {
  name: "dkmalg5kj",
  preset: "sensationallove",
  url: () => `https://api.cloudinary.com/v1_1/${CLOUD.name}/upload`
};

// ---- Allowed Users ----
const ALLOWED_EMAILS = ["raymond@sensationallove.app", "anne@sensationallove.app"];

// ---- State ----
let currentUser = null;
let partnerName = "";
let partnerEmail = "";
let messagesRef = null;
let presenceRef = null;
let typingRef = null;
let typingTimer = null;
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;
let peerConnection = null;
let localStream = null;
let remoteStream = null;
let callTimer = null;
let callSeconds = 0;
let currentCallType = null;
let currentFileType = null;
let viewOnceTimer = null;

// ---- Emoji List ----
const EMOJIS = ["😊","😂","🥰","😍","🤗","😘","💕","❤️","🧡","💚","💛","💜","🖤","🤍","💯","🔥","✨","🌹","🌸","🎉","🙏","👏","🤝","💪","👋","🫂","😭","😅","🤣","😎","🤩","🥳","😴","🤔","😏","😉","🫶","💌","💋","🌙","⭐","🌈","🦋","🌻","🍀","🎵","🎶","🏆","🎁"];

// ---- Init ----
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.database();

window.addEventListener("load", () => {
  registerSW();
  buildEmojiGrid();
  setTimeout(() => {
    auth.onAuthStateChanged(user => {
      hideSplash();
      if (user) {
        if (isAllowed(user.email)) {
          initUser(user);
        } else {
          auth.signOut();
          showScreen("auth-screen");
          showToast("Access denied. Only Raymond & Anne can use this app.");
        }
      } else {
        showScreen("auth-screen");
      }
    });
  }, 1800);
});

// ---- SW ----
function registerSW() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

// ---- Auth ----
function isAllowed(email) {
  return true; // Allow any 2 users; tighten after creating accounts
}

async function handleLogin() {
  const email = document.getElementById("auth-email").value.trim();
  const password = document.getElementById("auth-password").value;
  const err = document.getElementById("auth-error");
  const spinner = document.getElementById("login-spinner");
  const text = document.getElementById("login-text");
  err.classList.add("hidden");
  if (!email || !password) { showAuthError("Please fill in all fields."); return; }
  text.textContent = "";
  spinner.classList.remove("hidden");
  try {
    await auth.signInWithEmailAndPassword(email, password);
  } catch (e) {
    if (e.code === "auth/user-not-found" || e.code === "auth/wrong-password" || e.code === "auth/invalid-credential") {
      try {
        await auth.createUserWithEmailAndPassword(email, password);
      } catch (e2) {
        showAuthError(friendlyError(e2));
      }
    } else {
      showAuthError(friendlyError(e));
    }
  } finally {
    spinner.classList.add("hidden");
    text.textContent = "Sign In";
  }
}

function friendlyError(e) {
  if (e.code === "auth/invalid-email") return "Invalid email address.";
  if (e.code === "auth/weak-password") return "Password must be at least 6 characters.";
  if (e.code === "auth/too-many-requests") return "Too many attempts. Try again later.";
  return "Something went wrong. Please try again.";
}

function showAuthError(msg) {
  const el = document.getElementById("auth-error");
  el.textContent = msg;
  el.classList.remove("hidden");
}

function togglePassword() {
  const inp = document.getElementById("auth-password");
  inp.type = inp.type === "password" ? "text" : "password";
}

async function signOut() {
  hideMenu();
  setOffline();
  await auth.signOut();
  showScreen("auth-screen");
}

// ---- Init User ----
function initUser(user) {
  currentUser = user;
  const isRaymond = user.email.toLowerCase().includes("raymond") || user.email.toLowerCase().includes("ray");
  const myName = isRaymond ? "Raymond" : "Anne";
  partnerName = isRaymond ? "Anne" : "Raymond";
  partnerEmail = isRaymond ? "anne@" : "raymond@";

  // Update UI
  document.getElementById("partner-name").textContent = partnerName;
  document.getElementById("partner-avatar").textContent = partnerName[0];
  document.getElementById("call-avatar").textContent = partnerName[0];
  document.getElementById("call-name").textContent = partnerName;
  document.getElementById("menu-avatar").textContent = myName[0];
  document.getElementById("menu-name").textContent = myName;
  document.getElementById("menu-email").textContent = user.email;
  document.getElementById("incoming-avatar").textContent = partnerName[0];
  document.getElementById("incoming-name").textContent = partnerName;
  document.getElementById("typing-name").textContent = partnerName;

  showScreen("app");
  setupPresence();
  listenMessages();
  listenTyping();
  listenCalls();
  requestNotificationPermission();
}

// ---- Presence ----
function setupPresence() {
  const uid = currentUser.uid;
  presenceRef = db.ref(`presence/${uid}`);
  presenceRef.set({ online: true, lastSeen: Date.now() });
  presenceRef.onDisconnect().set({ online: false, lastSeen: Date.now() });

  // Listen to partner presence
  db.ref("presence").on("value", snap => {
    const all = snap.val() || {};
    const myUid = currentUser.uid;
    let partnerOnline = false;
    Object.entries(all).forEach(([uid, data]) => {
      if (uid !== myUid && data.online) partnerOnline = true;
    });
    const statusEl = document.getElementById("partner-status");
    statusEl.textContent = partnerOnline ? "online" : "last seen recently";
    statusEl.style.color = partnerOnline ? "#80ffb8" : "rgba(255,255,255,0.6)";
  });
}

function setOffline() {
  if (presenceRef) presenceRef.set({ online: false, lastSeen: Date.now() });
}

// ---- Messages ----
function listenMessages() {
  messagesRef = db.ref("messages");
  messagesRef.on("child_added", snap => {
    const msg = snap.val();
    renderMessage(msg, snap.key);
    scrollToBottom();
    // Mark as read
    if (msg.uid !== currentUser.uid && !msg.read) {
      db.ref(`messages/${snap.key}/read`).set(true);
    }
  });
  messagesRef.on("child_changed", snap => {
    const msg = snap.val();
    updateMessageStatus(snap.key, msg);
  });
}

function renderMessage(msg, key) {
  const mine = msg.uid === currentUser.uid;
  const row = document.createElement("div");
  row.className = `msg-row ${mine ? "mine" : "theirs"}`;
  row.dataset.key = key;

  const bubble = document.createElement("div");
  bubble.className = "bubble";

  let content = "";

  if (msg.type === "text") {
    content = `<span>${escapeHtml(msg.text)}</span>`;
  } else if (msg.type === "image") {
    if (msg.viewOnce) {
      const opened = msg.viewedBy && msg.viewedBy[currentUser.uid];
      content = `<div class="view-once-badge ${opened ? 'opened' : ''}" onclick="openViewOnce('${key}', '${msg.url}', 'image')">
        <i class="fa fa-eye${opened ? '-slash' : ''}"></i>
        <span>${opened ? 'Opened' : 'View once photo'}</span>
      </div>`;
    } else {
      content = `<img src="${msg.url}" onclick="openMedia('${msg.url}', 'image')" loading="lazy"/>`;
    }
  } else if (msg.type === "video") {
    if (msg.viewOnce) {
      const opened = msg.viewedBy && msg.viewedBy[currentUser.uid];
      content = `<div class="view-once-badge ${opened ? 'opened' : ''}" onclick="openViewOnce('${key}', '${msg.url}', 'video')">
        <i class="fa fa-eye${opened ? '-slash' : ''}"></i>
        <span>${opened ? 'Opened' : 'View once video'}</span>
      </div>`;
    } else {
      content = `<video src="${msg.url}" controls playsinline></video>`;
    }
  } else if (msg.type === "voice") {
    content = `<div class="voice-bubble">
      <button class="voice-play" onclick="playVoice('${msg.url}', this)"><i class="fa fa-play"></i></button>
      <div class="voice-waveform"><canvas width="120" height="28"></canvas></div>
      <span class="voice-duration">${msg.duration || "0:00"}</span>
    </div>`;
  } else if (msg.type === "file") {
    content = `<a href="${msg.url}" target="_blank" style="color:var(--green-mid);text-decoration:none;">
      <i class="fa fa-file"></i> ${msg.fileName || "File"}
    </a>`;
  }

  const time = formatTime(msg.ts);
  const ticks = mine ? `<span class="tick ${msg.read ? 'read' : ''}">✓✓</span>` : "";

  bubble.innerHTML = `${content}<div class="bubble-meta">${time}${ticks}</div>`;
  row.appendChild(bubble);
  document.getElementById("messages").appendChild(row);
  drawWaveforms();
}

function updateMessageStatus(key, msg) {
  const row = document.querySelector(`[data-key="${key}"]`);
  if (!row) return;
  const tick = row.querySelector(".tick");
  if (tick && msg.read) tick.classList.add("read");
}

async function sendMessage() {
  const input = document.getElementById("msg-input");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  autoResize(input);
  toggleSendMic();
  clearTyping();

  await messagesRef.push({
    uid: currentUser.uid,
    type: "text",
    text,
    ts: Date.now(),
    read: false
  });
}

// ---- Typing ----
function listenTyping() {
  typingRef = db.ref(`typing/${currentUser.uid}`);
  db.ref("typing").on("value", snap => {
    const all = snap.val() || {};
    let partnerTyping = false;
    Object.entries(all).forEach(([uid, val]) => {
      if (uid !== currentUser.uid && val) partnerTyping = true;
    });
    document.getElementById("typing-indicator").classList.toggle("hidden", !partnerTyping);
  });
}

function onTyping(el) {
  autoResize(el);
  toggleSendMic();
  if (typingRef) typingRef.set(true);
  clearTimeout(typingTimer);
  typingTimer = setTimeout(clearTyping, 2500);
}

function clearTyping() {
  if (typingRef) typingRef.set(false);
}

function handleEnter(e) {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
}

// ---- Voice Recording ----
async function startRecording() {
  if (isRecording) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = e => audioChunks.push(e.data);
    mediaRecorder.onstop = uploadVoiceNote;
    mediaRecorder.start();
    isRecording = true;
    document.getElementById("mic-btn").classList.add("recording");
  } catch {
    showToast("Microphone access denied");
  }
}

function stopRecording() {
  if (!isRecording || !mediaRecorder) return;
  mediaRecorder.stop();
  mediaRecorder.stream.getTracks().forEach(t => t.stop());
  isRecording = false;
  document.getElementById("mic-btn").classList.remove("recording");
}

async function uploadVoiceNote() {
  const blob = new Blob(audioChunks, { type: "audio/webm" });
  const duration = await getAudioDuration(blob);
  const url = await uploadToCloudinary(blob, "video"); // cloudinary uses video for audio
  if (!url) return;
  await messagesRef.push({
    uid: currentUser.uid,
    type: "voice",
    url,
    duration: formatDuration(duration),
    ts: Date.now(),
    read: false
  });
}

function getAudioDuration(blob) {
  return new Promise(resolve => {
    const audio = new Audio(URL.createObjectURL(blob));
    audio.onloadedmetadata = () => resolve(audio.duration);
    audio.onerror = () => resolve(0);
  });
}

function formatDuration(secs) {
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function playVoice(url, btn) {
  const audio = new Audio(url);
  audio.play();
  const icon = btn.querySelector("i");
  icon.className = "fa fa-pause";
  audio.onended = () => { icon.className = "fa fa-play"; };
}

function drawWaveforms() {
  document.querySelectorAll(".voice-waveform canvas").forEach(canvas => {
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#128C7E";
    ctx.lineWidth = 2;
    for (let x = 0; x < canvas.width; x += 5) {
      const h = Math.random() * 20 + 4;
      ctx.beginPath();
      ctx.moveTo(x, (canvas.height - h) / 2);
      ctx.lineTo(x, (canvas.height + h) / 2);
      ctx.stroke();
    }
  });
}

// ---- File Upload ----
function pickFile(accept, type) {
  currentFileType = type;
  const input = document.getElementById("file-input");
  input.accept = accept;
  input.click();
  hideAttachMenu();
}

async function handleFileUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = "";

  const isViewOnce = currentFileType === "image" || currentFileType === "video";
  const confirmVO = isViewOnce && confirm("Send as view once? (tap OK for view once, Cancel for normal)");

  showUploadProgress(0, `Uploading ${currentFileType}...`);
  const resourceType = currentFileType === "video" ? "video" : currentFileType === "image" ? "image" : "raw";
  const url = await uploadToCloudinary(file, resourceType, (p) => showUploadProgress(p, `Uploading... ${p}%`));
  hideUploadProgress();
  if (!url) return;

  const msgData = {
    uid: currentUser.uid,
    type: currentFileType,
    url,
    ts: Date.now(),
    read: false,
    fileName: file.name
  };
  if (confirmVO) {
    msgData.viewOnce = true;
    msgData.viewedBy = {};
  }
  await messagesRef.push(msgData);
}

async function uploadToCloudinary(file, resourceType = "image", onProgress = null) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("upload_preset", CLOUD.preset);
  formData.append("resource_type", resourceType);

  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `https://api.cloudinary.com/v1_1/${CLOUD.name}/${resourceType}/upload`);
    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(Math.round(e.loaded / e.total * 100));
      };
    }
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText);
        resolve(data.secure_url || null);
      } catch { resolve(null); }
    };
    xhr.onerror = () => { showToast("Upload failed"); resolve(null); };
    xhr.send(formData);
  });
}

function showUploadProgress(pct, label) {
  document.getElementById("upload-progress").classList.remove("hidden");
  document.getElementById("upload-fill").style.width = pct + "%";
  document.getElementById("upload-label").textContent = label;
}

function hideUploadProgress() {
  document.getElementById("upload-progress").classList.add("hidden");
}

// ---- View Once ----
function openViewOnce(key, url, type) {
  const already = false; // will check
  db.ref(`messages/${key}/viewedBy/${currentUser.uid}`).set(true);
  const overlay = document.getElementById("view-once-overlay");
  const content = document.getElementById("view-once-content");
  content.innerHTML = type === "image"
    ? `<img src="${url}" />`
    : `<video src="${url}" controls autoplay playsinline></video>`;
  overlay.classList.remove("hidden");
  // Auto-close after 10s for images
  if (type === "image") {
    clearTimeout(viewOnceTimer);
    viewOnceTimer = setTimeout(closeViewOnce, 10000);
  }
}

function closeViewOnce() {
  document.getElementById("view-once-overlay").classList.add("hidden");
  document.getElementById("view-once-content").innerHTML = "";
  clearTimeout(viewOnceTimer);
}

function openMedia(url, type) {
  const overlay = document.getElementById("view-once-overlay");
  const content = document.getElementById("view-once-content");
  content.innerHTML = type === "image"
    ? `<img src="${url}" />`
    : `<video src="${url}" controls autoplay playsinline></video>`;
  overlay.classList.remove("hidden");
}

// ---- WebRTC Calls ----
const ICE_SERVERS = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ]
};

function listenCalls() {
  db.ref(`calls/${currentUser.uid}`).on("value", snap => {
    const data = snap.val();
    if (!data) return;
    if (data.status === "incoming") {
      showIncomingCall(data);
    } else if (data.status === "accepted") {
      handleCallAccepted(data);
    } else if (data.status === "ended") {
      handleCallEnded();
    }
  });
}

async function startVoiceCall() {
  await initiateCall("voice");
}

async function startVideoCall() {
  await initiateCall("video");
}

async function initiateCall(type) {
  currentCallType = type;
  showCallScreen(type);
  document.getElementById("call-status").textContent = "Calling...";
  document.getElementById("call-timer").classList.add("hidden");

  localStream = await navigator.mediaDevices.getUserMedia({
    audio: true,
    video: type === "video"
  }).catch(() => null);

  if (!localStream) { showToast("Camera/mic access denied"); endCall(); return; }

  if (type === "video") {
    document.getElementById("local-video").srcObject = localStream;
    document.getElementById("local-video").classList.remove("hidden");
  }

  peerConnection = new RTCPeerConnection(ICE_SERVERS);
  localStream.getTracks().forEach(t => peerConnection.addTrack(t, localStream));

  remoteStream = new MediaStream();
  peerConnection.ontrack = e => {
    e.streams[0].getTracks().forEach(t => remoteStream.addTrack(t));
    document.getElementById("remote-video").srcObject = remoteStream;
    if (type === "video") document.getElementById("remote-video").classList.remove("hidden");
  };

  peerConnection.onicecandidate = e => {
    if (e.candidate) {
      db.ref(`calls/${currentUser.uid}/iceCandidates`).push(e.candidate.toJSON());
    }
  };

  const offer = await peerConnection.createOffer();
  await peerConnection.setLocalDescription(offer);

  // Notify partner
  const partnerUid = await getPartnerUid();
  if (partnerUid) {
    db.ref(`calls/${partnerUid}`).set({
      status: "incoming",
      type,
      from: currentUser.uid,
      offer: { type: offer.type, sdp: offer.sdp }
    });
  }
}

async function showIncomingCall(data) {
  currentCallType = data.type;
  document.getElementById("incoming-type").textContent = data.type === "video" ? "Video Call" : "Voice Call";
  document.getElementById("incoming-call").classList.remove("hidden");
  showCallScreen(data.type);

  // Store offer for later
  window._incomingOffer = data.offer;
  window._callFrom = data.from;
}

async function acceptCall() {
  document.getElementById("incoming-call").classList.add("hidden");
  document.getElementById("call-status").textContent = "Connecting...";

  localStream = await navigator.mediaDevices.getUserMedia({
    audio: true,
    video: currentCallType === "video"
  }).catch(() => null);

  if (!localStream) { showToast("Camera/mic access denied"); endCall(); return; }

  if (currentCallType === "video") {
    document.getElementById("local-video").srcObject = localStream;
    document.getElementById("local-video").classList.remove("hidden");
  }

  peerConnection = new RTCPeerConnection(ICE_SERVERS);
  localStream.getTracks().forEach(t => peerConnection.addTrack(t, localStream));

  remoteStream = new MediaStream();
  peerConnection.ontrack = e => {
    e.streams[0].getTracks().forEach(t => remoteStream.addTrack(t));
    document.getElementById("remote-video").srcObject = remoteStream;
    if (currentCallType === "video") document.getElementById("remote-video").classList.remove("hidden");
  };

  peerConnection.onicecandidate = e => {
    if (e.candidate) {
      db.ref(`calls/${currentUser.uid}/iceCandidates`).push(e.candidate.toJSON());
    }
  };

  await peerConnection.setRemoteDescription(new RTCSessionDescription(window._incomingOffer));
  const answer = await peerConnection.createAnswer();
  await peerConnection.setLocalDescription(answer);

  db.ref(`calls/${window._callFrom}`).update({
    status: "accepted",
    answer: { type: answer.type, sdp: answer.sdp }
  });

  startCallTimer();
  document.getElementById("call-status").textContent = currentCallType === "video" ? "Video call" : "Voice call";
}

async function handleCallAccepted(data) {
  if (!peerConnection || !data.answer) return;
  await peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer));

  // Listen for ICE candidates from partner
  const partnerUid = await getPartnerUid();
  if (partnerUid) {
    db.ref(`calls/${partnerUid}/iceCandidates`).on("child_added", snap => {
      peerConnection.addIceCandidate(new RTCIceCandidate(snap.val()));
    });
  }

  startCallTimer();
  document.getElementById("call-status").textContent = currentCallType === "video" ? "Video call" : "Voice call";
  document.getElementById("call-info").style.opacity = "0";
}

function declineCall() {
  document.getElementById("incoming-call").classList.add("hidden");
  if (window._callFrom) {
    db.ref(`calls/${window._callFrom}`).update({ status: "ended" });
  }
  db.ref(`calls/${currentUser.uid}`).remove();
  hideCallScreen();
}

async function endCall() {
  stopCallTimer();
  if (localStream) localStream.getTracks().forEach(t => t.stop());
  if (peerConnection) peerConnection.close();
  peerConnection = null;
  localStream = null;

  const partnerUid = await getPartnerUid();
  if (partnerUid) db.ref(`calls/${partnerUid}`).update({ status: "ended" });
  db.ref(`calls/${currentUser.uid}`).remove();
  hideCallScreen();
}

function handleCallEnded() {
  stopCallTimer();
  if (localStream) localStream.getTracks().forEach(t => t.stop());
  if (peerConnection) peerConnection.close();
  peerConnection = null;
  db.ref(`calls/${currentUser.uid}`).remove();
  hideCallScreen();
}

function showCallScreen(type) {
  document.getElementById("call-screen").classList.remove("hidden");
  document.getElementById("chat-screen").classList.add("hidden");
  document.getElementById("cam-btn").classList.toggle("hidden", type === "voice");
}

function hideCallScreen() {
  document.getElementById("call-screen").classList.add("hidden");
  document.getElementById("chat-screen").classList.remove("hidden");
  document.getElementById("local-video").classList.add("hidden");
  document.getElementById("remote-video").classList.add("hidden");
  document.getElementById("call-info").style.opacity = "1";
  document.getElementById("call-timer").classList.add("hidden");
  document.getElementById("call-status").textContent = "Calling...";
}

function startCallTimer() {
  callSeconds = 0;
  document.getElementById("call-timer").classList.remove("hidden");
  callTimer = setInterval(() => {
    callSeconds++;
    document.getElementById("call-timer").textContent = formatDuration(callSeconds);
  }, 1000);
}

function stopCallTimer() {
  clearInterval(callTimer);
  callSeconds = 0;
}

let isMuted = false;
let isCamOff = false;

function toggleMute() {
  isMuted = !isMuted;
  if (localStream) localStream.getAudioTracks().forEach(t => t.enabled = !isMuted);
  const btn = document.getElementById("mute-btn");
  btn.innerHTML = `<i class="fa fa-microphone${isMuted ? '-slash' : ''}"></i>`;
  btn.classList.toggle("off", isMuted);
}

function toggleCamera() {
  isCamOff = !isCamOff;
  if (localStream) localStream.getVideoTracks().forEach(t => t.enabled = !isCamOff);
  const btn = document.getElementById("cam-btn");
  btn.innerHTML = `<i class="fa fa-video${isCamOff ? '-slash' : ''}"></i>`;
  btn.classList.toggle("off", isCamOff);
}

function toggleSpeaker() {
  const vid = document.getElementById("remote-video");
  vid.muted = !vid.muted;
  const btn = document.getElementById("speaker-btn");
  btn.innerHTML = `<i class="fa fa-volume-${vid.muted ? 'mute' : 'up'}"></i>`;
  btn.classList.toggle("off", vid.muted);
}

async function getPartnerUid() {
  const snap = await db.ref("presence").once("value");
  const all = snap.val() || {};
  const keys = Object.keys(all).filter(k => k !== currentUser.uid);
  return keys[0] || null;
}

// ---- Notifications ----
async function requestNotificationPermission() {
  if ("Notification" in window) {
    await Notification.requestPermission();
  }
}

function showPushNotification(title, body) {
  if (Notification.permission === "granted" && document.hidden) {
    new Notification(title, { body, icon: "icons/icon-192.png" });
  }
}

// ---- Utilities ----
function showScreen(id) {
  ["splash", "auth-screen", "app"].forEach(s => {
    document.getElementById(s).classList.add("hidden");
  });
  document.getElementById(id).classList.remove("hidden");
}

function hideSplash() {
  const splash = document.getElementById("splash");
  splash.style.opacity = "0";
  setTimeout(() => splash.classList.add("hidden"), 500);
}

function scrollToBottom() {
  const el = document.getElementById("messages");
  el.scrollTop = el.scrollHeight;
}

function autoResize(el) {
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, 100) + "px";
}

function toggleSendMic() {
  const hasText = document.getElementById("msg-input").value.trim().length > 0;
  document.getElementById("send-btn").classList.toggle("hidden", !hasText);
  document.getElementById("mic-btn").classList.toggle("hidden", hasText);
}

function formatTime(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function escapeHtml(str) {
  return str.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

function showToast(msg, duration = 3000) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  setTimeout(() => t.classList.add("hidden"), duration);
}

function buildEmojiGrid() {
  const grid = document.getElementById("emoji-grid");
  EMOJIS.forEach(em => {
    const btn = document.createElement("button");
    btn.textContent = em;
    btn.onclick = () => {
      document.getElementById("msg-input").value += em;
      toggleSendMic();
      toggleEmojiPicker();
    };
    grid.appendChild(btn);
  });
}

function toggleEmojiPicker() {
  document.getElementById("emoji-picker").classList.toggle("hidden");
  document.getElementById("attach-menu").classList.add("hidden");
}

function showAttachMenu() {
  document.getElementById("attach-menu").classList.toggle("hidden");
  document.getElementById("emoji-picker").classList.add("hidden");
}

function hideAttachMenu() {
  document.getElementById("attach-menu").classList.add("hidden");
}

function showMenu() {
  document.getElementById("side-menu").classList.remove("hidden");
  document.getElementById("menu-overlay").classList.remove("hidden");
}

function hideMenu() {
  document.getElementById("side-menu").classList.add("hidden");
  document.getElementById("menu-overlay").classList.add("hidden");
}

function clearChat() {
  if (!confirm("Clear all messages? This can't be undone.")) return;
  db.ref("messages").remove();
  document.getElementById("messages").innerHTML = '<div class="day-divider"><span>Today</span></div>';
  hideMenu();
}

// Close menus on outside click
document.addEventListener("click", (e) => {
  if (!e.target.closest(".attach-btn") && !e.target.closest(".attach-menu")) {
    document.getElementById("attach-menu")?.classList.add("hidden");
  }
  if (!e.target.closest(".emoji-btn") && !e.target.closest(".emoji-picker")) {
    document.getElementById("emoji-picker")?.classList.add("hidden");
  }
});
