<script src="camera-bridge.js"></script>
/* Snowtex Engineering - live camera for the app (GitHub front page)
   Google blocks a live camera view inside Apps Script pages, so the camera
   runs HERE (this page is allowed to use it) and each photo is handed back
   to the app. If anything fails, the app keeps its normal "Take photo" button. */
(function() {

    var ALLOWED = /^https:\/\/([a-z0-9-]+\.)*(googleusercontent\.com|google\.com)$/i;   // where the app runs
    var MAX_SIDE = 1600, QUALITY = 0.85;

    var overlay, video, stream, facing = "environment", session = null;     // session = { win, origin, req, remaining, taken }

    function send(type, extra) {
        if (!session || !session.win) return;
        var msg = { snowtex: 1, type: type, req: session.req };
        for (var k in extra) msg[k] = extra[k];
        try { session.win.postMessage(msg, session.origin); } catch (e) {}
    }

    function build() {
        if (overlay) return;
        var css = document.createElement("style");
        css.textContent =
            "#camOv{position:fixed;inset:0;z-index:100;background:#000;display:none;flex-direction:column;color:#fff;font-family:'Segoe UI',Roboto,Arial,sans-serif}" +
            "#camOv.show{display:flex}" +
            "#camOv video{flex:1 1 auto;min-height:0;width:100%;object-fit:contain;background:#000}" +
            "#camOv .top{position:absolute;top:0;left:0;right:0;display:flex;justify-content:space-between;align-items:center;padding:calc(10px + env(safe-area-inset-top)) 14px 10px;background:linear-gradient(#000a,#0000);font-size:14px}" +
            "#camOv .bar{flex:0 0 auto;display:flex;align-items:center;justify-content:space-around;padding:14px 10px calc(18px + env(safe-area-inset-bottom));background:#000}" +
            "#camOv button{border:0;font:inherit;cursor:pointer;color:#fff}" +
            "#camOv .round{width:46px;height:46px;border-radius:50%;background:#ffffff2a;font-size:20px}" +
            "#camOv .shot{width:72px;height:72px;border-radius:50%;background:#fff;border:5px solid #ffffff88;background-clip:padding-box}" +
            "#camOv .shot:disabled{opacity:.35}" +
            "#camOv .done{border-radius:999px;background:#16A34A;padding:12px 22px;font-weight:700;font-size:15px}" +
            "#camOv .msg{position:absolute;left:16px;right:16px;top:50%;transform:translateY(-50%);text-align:center;font-size:15px;line-height:1.5}" +
            "#camOv .flash{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none;transition:opacity .25s}" +
            "#camOv .flash.on{opacity:.8;transition:none}";
        document.head.appendChild(css);
        overlay = document.createElement("div");
        overlay.id = "camOv";
        overlay.innerHTML =
            '<video playsinline autoplay muted></video>' +
            '<div class="top"><span id="camCount"></span><button type="button" class="round" id="camX" aria-label="Close">✕</button></div>' +
            '<div class="msg" id="camMsg"></div><div class="flash" id="camFlash"></div>' +
            '<div class="bar"><button type="button" class="round" id="camFlip" aria-label="Switch camera">🔄</button>' +
            '<button type="button" class="shot" id="camShot" aria-label="Take photo"></button>' +
            '<button type="button" class="done" id="camDone">Done</button></div>';
        document.body.appendChild(overlay);
        video = overlay.querySelector("video");
        document.getElementById("camX").onclick = close;
        document.getElementById("camDone").onclick = close;
        document.getElementById("camShot").onclick = shoot;
        document.getElementById("camFlip").onclick = function() { facing = facing === "environment" ? "user" : "environment"; start(); };
        document.addEventListener("keydown", function(e) { if (e.key === "Escape" && session) close(); });
    }

    function count() {
        document.getElementById("camCount").textContent = "📷 " + session.taken + " taken · " + Math.max(0, session.remaining - session.taken) + " more allowed";
        document.getElementById("camShot").disabled = session.taken >= session.remaining;
    }

    function stop() {
        if (stream) { stream.getTracks().forEach(function(t) { t.stop(); }); stream = null; }
        if (video) video.srcObject = null;
    }

    function fail(error) {
        var name = error && error.name || "";
        var text = name === "NotAllowedError" || name === "SecurityError"
            ? "The camera is blocked. Allow the camera for this app in your phone's settings, then try again."
            : name === "NotFoundError" || name === "OverconstrainedError"
                ? "No camera was found on this device."
                : "The camera could not be started.";
        document.getElementById("camMsg").textContent = text;
        send("camera-error", { reason: name || "error", text: text });
    }

    function start() {
        stop();
        document.getElementById("camMsg").textContent = "";
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { fail({ name: "NotFoundError" }); return; }
        navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
            .then(function(s) { stream = s; video.srcObject = s; return video.play(); })
            .catch(fail);
    }

    function shoot() {
        if (!session || !video || !video.videoWidth || session.taken >= session.remaining) return;
        var k = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
        var c = document.createElement("canvas");
        c.width = Math.round(video.videoWidth * k);
        c.height = Math.round(video.videoHeight * k);
        c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
        var flash = document.getElementById("camFlash");
        flash.classList.add("on"); setTimeout(function() { flash.classList.remove("on"); }, 60);
        session.taken++;
        send("photo", { dataUrl: c.toDataURL("image/jpeg", QUALITY), n: session.taken });
        count();
    }

    function open(win, origin, req, remaining) {
        build();
        session = { win: win, origin: origin, req: req, remaining: Math.max(1, Number(remaining) || 1), taken: 0 };
        overlay.classList.add("show");
        count();
        start();
    }

    function close() {
        if (!session) return;
        stop();
        overlay.classList.remove("show");
        send("camera-closed", { taken: session.taken });
        session = null;
    }

    window.addEventListener("message", function(event) {
        var d = event.data;
        if (!d || d.snowtex !== 1 || !ALLOWED.test(event.origin || "")) return;
        if (d.type === "hello") {
            // the app asks "is there a live camera here?"
            try { event.source.postMessage({ snowtex: 1, type: "front", camera: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) }, event.origin); } catch (e) {}
        } else if (d.type === "camera") {
            open(event.source, event.origin, String(d.req || ""), d.remaining);
        }
    });

})();
