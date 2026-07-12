(function sdLivePreviewPopout() {
    "use strict";

    const PREFIX = "[SD-LPP]";
    const DEBUG = false;
    const SESSION_KEY = "sd-lpp-session-id";
    const BUTTON_ID = "sd-lpp-open-button";
    const TOAST_ID = "sd-lpp-toast";
    const HEARTBEAT_INTERVAL_MS = 3000;
    const DOM_FALLBACK_DELAY_MS = 5000;
    const DOM_RESCAN_INTERVAL_MS = 2500;
    const PROGRESS_PATH = "/internal/progress";

    function logDebug(message, details) {
        if (!DEBUG) return;
        if (details === undefined) {
            console.debug(PREFIX, message);
        } else {
            console.debug(PREFIX, message, details);
        }
    }

    function createSessionId() {
        try {
            if (window.crypto && typeof window.crypto.randomUUID === "function") {
                return window.crypto.randomUUID();
            }
        } catch (error) {
            logDebug("crypto.randomUUID() failed", error);
        }

        return [Date.now().toString(36), Math.random().toString(36).slice(2, 12)].join("-");
    }

    function getSessionId() {
        try {
            const existing = window.sessionStorage.getItem(SESSION_KEY);
            if (existing) return existing;

            const created = createSessionId();
            window.sessionStorage.setItem(SESSION_KEY, created);
            return created;
        } catch (error) {
            logDebug("sessionStorage is unavailable", error);
            return createSessionId();
        }
    }

    function getUiRoot() {
        try {
            if (typeof window.gradioApp === "function") return window.gradioApp();
        } catch (error) {
            logDebug("gradioApp() failed", error);
        }
        return document;
    }

    function isProgressUrl(value) {
        try {
            let rawUrl = "";
            if (typeof value === "string") rawUrl = value;
            else if (typeof URL !== "undefined" && value instanceof URL) rawUrl = value.href;
            else if (typeof Request !== "undefined" && value instanceof Request) rawUrl = value.url;
            else if (value && typeof value.url === "string") rawUrl = value.url;
            if (!rawUrl) return false;
            return new URL(rawUrl, window.location.href).pathname.includes(PROGRESS_PATH);
        } catch (error) {
            return false;
        }
    }

    function isSafeImageSource(value) {
        if (typeof value !== "string" || value.length === 0) return false;
        return /^(data:image\/(?:png|jpe?g|webp|gif);base64,|blob:|https?:)/i.test(value);
    }

    function finiteNumber(value) {
        if (value === null || value === undefined || value === "") return null;
        const number = typeof value === "number" ? value : Number(value);
        return Number.isFinite(number) ? number : null;
    }

    function clamp(value, minimum, maximum) {
        return Math.min(maximum, Math.max(minimum, value));
    }

    if (window.__sdLpp && typeof window.__sdLpp.ensureUi === "function") {
        window.__sdLpp.ensureUi();
        return;
    }

    const sessionId = getSessionId();
    const channelName = `sd-lpp-${sessionId}`;
    const previewState = {
        status: "idle",
        imageSrc: null,
        progressPercent: null,
        etaSeconds: null,
        textInfo: "",
        source: null,
        updatedAt: Date.now()
    };

    let channel = null;
    let popupWindow = null;
    let lastBroadcastImageSrc = null;
    let lastTransportUpdateAt = 0;
    let interruptRequested = false;
    let skipRequested = false;
    let domReadTimeout = null;
    const observedElements = new Map();
    const imageTouchedAt = new WeakMap();

    function openChannel() {
        try {
            channel = new BroadcastChannel(channelName);
            channel.addEventListener("message", (event) => {
                const message = event.data;
                if (!message || message.sessionId !== sessionId) return;
                if (message.type === "popup-ready") broadcastState(true);
            });
        } catch (error) {
            channel = null;
            console.warn(PREFIX, "BroadcastChannel could not be created.", error);
        }
    }

    function postMessage(message) {
        if (!channel) return false;
        try {
            channel.postMessage(message);
            return true;
        } catch (error) {
            console.warn(PREFIX, "BroadcastChannel message failed.", error);
            return false;
        }
    }

    function broadcastState(forceImage) {
        const payload = {
            status: previewState.status,
            progressPercent: previewState.progressPercent,
            etaSeconds: previewState.etaSeconds,
            textInfo: previewState.textInfo,
            source: previewState.source,
            updatedAt: previewState.updatedAt
        };

        const imageChanged = previewState.imageSrc !== lastBroadcastImageSrc;
        if (forceImage || imageChanged) payload.imageSrc = previewState.imageSrc;

        if (postMessage({type: "preview-state", sessionId, payload}) && imageChanged) {
            lastBroadcastImageSrc = previewState.imageSrc;
        }
    }

    function setState(changes, options) {
        const next = Object.assign({}, changes);
        if (next.imageSrc !== undefined && !isSafeImageSource(next.imageSrc)) delete next.imageSrc;

        let changed = false;
        for (const [key, value] of Object.entries(next)) {
            if (previewState[key] !== value) {
                previewState[key] = value;
                changed = true;
            }
        }

        if (!changed && !(options && options.forceBroadcast)) return;
        previewState.updatedAt = Date.now();
        broadcastState(Boolean(options && options.forceImage));
    }

    function deriveStatus(response) {
        if (response.queued === true) return "queued";
        if (response.active === true) return "generating";
        if (response.completed === true) return interruptRequested ? "interrupted" : "completed";
        if (interruptRequested && previewState.status === "generating") return "interrupted";

        const text = typeof response.textinfo === "string" ? response.textinfo.toLowerCase() : "";
        if (text.includes("queue")) return "queued";
        if (text.includes("waiting")) return "waiting";
        return previewState.status === "generating" ? "waiting" : previewState.status;
    }

    function handleProgressResponse(response, source) {
        try {
            if (!response || typeof response !== "object") return;

            const knownFields = ["progress", "eta", "eta_relative", "live_preview", "active", "queued", "completed", "textinfo"];
            if (!knownFields.some((key) => Object.prototype.hasOwnProperty.call(response, key))) return;

            lastTransportUpdateAt = Date.now();
            if (response.active === true) {
                interruptRequested = false;
                skipRequested = false;
            }

            const changes = {status: deriveStatus(response), source};
            const progress = finiteNumber(response.progress);
            const eta = finiteNumber(response.eta !== undefined ? response.eta : response.eta_relative);

            if (progress !== null) {
                const normalized = progress > 1 && progress <= 100 ? progress : progress * 100;
                changes.progressPercent = clamp(normalized, 0, 100);
            }
            if (eta !== null) changes.etaSeconds = Math.max(0, eta);
            if (typeof response.textinfo === "string") changes.textInfo = response.textinfo;
            if (isSafeImageSource(response.live_preview)) changes.imageSrc = response.live_preview;
            if (changes.status === "completed") {
                changes.progressPercent = 100;
                changes.etaSeconds = 0;
            }

            logDebug("Progress received", {
                source,
                imageLength: changes.imageSrc ? changes.imageSrc.length : 0,
                progress: changes.progressPercent
            });
            setState(changes);
        } catch (error) {
            logDebug("Progress response inspection failed", error);
        }
    }

    window.__sdLppHandleProgressResponse = handleProgressResponse;

    function installFetchAdapter() {
        if (window.__sdLppFetchInstalled || typeof window.fetch !== "function") return;
        const originalFetch = window.fetch;

        window.fetch = async function sdLppFetchAdapter(...args) {
            const response = await originalFetch.apply(this, args);
            try {
                if (isProgressUrl(args[0])) {
                    response.clone().json()
                        .then((data) => {
                            if (typeof window.__sdLppHandleProgressResponse === "function") {
                                window.__sdLppHandleProgressResponse(data, "fetch");
                            }
                        })
                        .catch((error) => logDebug("Progress JSON parsing failed", error));
                }
            } catch (error) {
                logDebug("Progress fetch inspection failed", error);
            }
            return response;
        };

        window.__sdLppFetchInstalled = true;
    }

    function installXhrAdapter() {
        if (window.__sdLppXhrInstalled || typeof XMLHttpRequest === "undefined") return;
        const originalOpen = XMLHttpRequest.prototype.open;
        const originalSend = XMLHttpRequest.prototype.send;

        XMLHttpRequest.prototype.open = function sdLppXhrOpen(method, url, ...rest) {
            try {
                this.__sdLppRequestUrl = url;
            } catch (error) {
                logDebug("XHR URL capture failed", error);
            }
            return originalOpen.call(this, method, url, ...rest);
        };

        XMLHttpRequest.prototype.send = function sdLppXhrSend(...args) {
            try {
                if (isProgressUrl(this.__sdLppRequestUrl)) {
                    this.addEventListener("loadend", () => {
                        try {
                            if (this.status < 200 || this.status >= 300) return;
                            let data = null;
                            if (this.responseType === "json") data = this.response;
                            else if (this.responseType === "" || this.responseType === "text") data = JSON.parse(this.responseText);
                            if (data && typeof window.__sdLppHandleProgressResponse === "function") {
                                window.__sdLppHandleProgressResponse(data, "xhr");
                            }
                        } catch (error) {
                            logDebug("XHR progress inspection failed", error);
                        }
                    }, {once: true});
                }
            } catch (error) {
                logDebug("XHR progress listener failed", error);
            }
            return originalSend.apply(this, args);
        };

        window.__sdLppXhrInstalled = true;
    }

    function elementIsVisible(element) {
        if (!element || !element.isConnected) return false;
        if (element.offsetParent !== null) return true;
        try {
            const style = window.getComputedStyle(element);
            return style.position === "fixed" && style.display !== "none" && style.visibility !== "hidden";
        } catch (error) {
            return false;
        }
    }

    function markTouchedImages(mutations) {
        const now = Date.now();
        for (const mutation of mutations) {
            if (mutation.target instanceof HTMLImageElement) imageTouchedAt.set(mutation.target, now);
            for (const node of mutation.addedNodes || []) {
                if (!(node instanceof Element)) continue;
                if (node instanceof HTMLImageElement) imageTouchedAt.set(node, now);
                node.querySelectorAll("img").forEach((image) => imageTouchedAt.set(image, now));
            }
        }
    }

    function scheduleDomRead(mutations) {
        if (mutations) markTouchedImages(mutations);
        if (domReadTimeout !== null) return;
        domReadTimeout = window.setTimeout(() => {
            domReadTimeout = null;
            readDomFallback();
        }, 30);
    }

    function parseDomProgress(root) {
        const progressBars = Array.from(root.querySelectorAll(".progressDiv"));
        const visible = progressBars.filter(elementIsVisible);
        const container = (visible.length ? visible : progressBars).at(-1);
        if (!container) return null;

        const progressElement = container.querySelector(".progress") || container;
        const text = (progressElement.textContent || container.textContent || "").trim();
        const width = finiteNumber((progressElement.style.width || "").replace("%", ""));
        const textProgress = text.match(/(\d+(?:\.\d+)?)\s*%/);
        const etaMatch = text.match(/ETA\s*:?\s*(?:(\d+):)?(\d+)(?::(\d+))?\s*s?/i);
        let etaSeconds = null;

        if (etaMatch) {
            if (etaMatch[3] !== undefined) etaSeconds = Number(etaMatch[1] || 0) * 3600 + Number(etaMatch[2]) * 60 + Number(etaMatch[3]);
            else if (etaMatch[1] !== undefined) etaSeconds = Number(etaMatch[1]) * 60 + Number(etaMatch[2]);
            else etaSeconds = Number(etaMatch[2]);
        }

        return {
            progressPercent: width !== null ? clamp(width, 0, 100) : (textProgress ? clamp(Number(textProgress[1]), 0, 100) : null),
            etaSeconds,
            textInfo: text
        };
    }

    function findLatestPreviewImage(root) {
        const images = Array.from(root.querySelectorAll(".livePreview img"))
            .filter((image) => isSafeImageSource(image.currentSrc || image.src));
        if (!images.length) return null;

        images.sort((left, right) => {
            const visibilityDifference = Number(elementIsVisible(left)) - Number(elementIsVisible(right));
            if (visibilityDifference !== 0) return visibilityDifference;
            const touchedDifference = (imageTouchedAt.get(left) || 0) - (imageTouchedAt.get(right) || 0);
            if (touchedDifference !== 0) return touchedDifference;
            const relation = left.compareDocumentPosition(right);
            return relation & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
        });
        return images.at(-1);
    }

    function readDomFallback(force) {
        if (!force && Date.now() - lastTransportUpdateAt <= DOM_FALLBACK_DELAY_MS) return;
        try {
            const root = getUiRoot();
            const image = findLatestPreviewImage(root);
            const progress = parseDomProgress(root);
            if (!image && !progress) return;

            const changes = {source: "dom"};
            if (image) changes.imageSrc = image.currentSrc || image.src;
            if (progress) {
                changes.status = "generating";
                changes.textInfo = progress.textInfo;
                if (progress.progressPercent !== null) changes.progressPercent = progress.progressPercent;
                if (progress.etaSeconds !== null) changes.etaSeconds = progress.etaSeconds;
            }
            setState(changes);
        } catch (error) {
            logDebug("DOM fallback failed", error);
        }
    }

    function refreshDomObservers() {
        try {
            for (const [element, observer] of observedElements) {
                if (!element.isConnected) {
                    observer.disconnect();
                    observedElements.delete(element);
                }
            }

            const root = getUiRoot();
            const selector = [
                "#txt2img_gallery_container",
                "#img2img_gallery_container",
                "#txt2img_results",
                "#img2img_results",
                ".livePreview",
                ".progressDiv"
            ].join(",");

            root.querySelectorAll(selector).forEach((element) => {
                const target = element.classList.contains("progressDiv") && element.parentElement ? element.parentElement : element;
                if (observedElements.has(target)) return;
                const observer = new MutationObserver(scheduleDomRead);
                observer.observe(target, {childList: true, subtree: true, attributes: true, attributeFilter: ["src", "style"]});
                observedElements.set(target, observer);
            });
            readDomFallback();
        } catch (error) {
            logDebug("DOM observer refresh failed", error);
        }
    }

    function showToast(message) {
        try {
            let toast = document.getElementById(TOAST_ID);
            if (!toast) {
                toast = document.createElement("div");
                toast.id = TOAST_ID;
                Object.assign(toast.style, {
                    position: "fixed", right: "18px", bottom: "72px", zIndex: "10001",
                    maxWidth: "360px", padding: "10px 14px", borderRadius: "8px",
                    background: "#7f1d1d", color: "#fff", boxShadow: "0 8px 24px #0008",
                    font: "13px/1.45 system-ui, sans-serif"
                });
                document.body.appendChild(toast);
            }
            toast.textContent = message;
            toast.hidden = false;
            window.setTimeout(() => { if (toast) toast.hidden = true; }, 6000);
        } catch (error) {
            window.alert(`${PREFIX} ${message}`);
        }
    }

    function popupHtml() {
        const config = JSON.stringify({sessionId, channelName}).replace(/</g, "\\u003c");
        return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Stable Diffusion Live Preview</title>
<style>
:root{color-scheme:dark;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#0b0d12;color:#eef2ff}
*{box-sizing:border-box}html,body,#sd-lpp-app{width:100%;height:100%;margin:0;overflow:hidden}
#sd-lpp-app{display:grid;grid-template-rows:minmax(0,1fr) auto;background:radial-gradient(circle at 50% 35%,#182033,#0b0d12 70%)}
#sd-lpp-stage{min-height:0;display:grid;place-items:center;padding:18px;position:relative}
#sd-lpp-image{display:none;width:100%;height:100%;object-fit:contain;object-position:center}
#sd-lpp-empty{max-width:34rem;text-align:center;color:#98a2b8;font-size:clamp(14px,2vw,18px);line-height:1.65;padding:24px}
#sd-lpp-statusbar{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;align-items:center;gap:10px 18px;padding:13px 16px;background:#111827f2;border-top:1px solid #ffffff18;box-shadow:0 -8px 30px #0005;min-height:58px}
#sd-lpp-connection{display:flex;align-items:center;gap:8px;color:#cbd5e1;white-space:nowrap}.dot{width:9px;height:9px;border-radius:50%;background:#eab308;box-shadow:0 0 10px currentColor}.connected .dot{background:#22c55e}
#sd-lpp-status{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#sd-lpp-progress,#sd-lpp-eta{font-variant-numeric:tabular-nums;white-space:nowrap;color:#dbeafe}
#sd-lpp-detail{grid-column:1/-1;color:#94a3b8;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-height:1em}
@media(max-width:560px){#sd-lpp-statusbar{grid-template-columns:1fr auto}#sd-lpp-connection{grid-column:1/-1}#sd-lpp-eta{text-align:right}}
</style></head><body><div id="sd-lpp-app"><main id="sd-lpp-stage"><img id="sd-lpp-image" alt="Stable Diffusion live preview"><div id="sd-lpp-empty">ライブプレビューを待っています。<br>画像が無効な場合も進捗とETAは表示されます。</div></main><footer id="sd-lpp-statusbar"><div id="sd-lpp-connection"><span class="dot"></span><span>接続待機中</span></div><div id="sd-lpp-status">待機中</div><div id="sd-lpp-progress">--%</div><div id="sd-lpp-eta">ETA --</div><div id="sd-lpp-detail"></div></footer></div>
<script>
(() => {
    "use strict";

    const config = ${config};
    window.__sdLppPopupSessionId = config.sessionId;

    const labels = {
        idle: "待機中",
        generating: "生成中",
        queued: "キュー待ち",
        completed: "完了",
        interrupted: "中断",
        waiting: "待機中",
        error: "エラー"
    };
    let state = {status: "idle", imageSrc: null, progressPercent: null, etaSeconds: null, textInfo: ""};
    let lastHeartbeat = 0;
    let lastReadyRequest = 0;
    let channel = null;

    const image = document.getElementById("sd-lpp-image");
    const empty = document.getElementById("sd-lpp-empty");
    const connection = document.getElementById("sd-lpp-connection");
    const status = document.getElementById("sd-lpp-status");
    const progress = document.getElementById("sd-lpp-progress");
    const eta = document.getElementById("sd-lpp-eta");
    const detail = document.getElementById("sd-lpp-detail");

    function formatEta(value) {
        if (!Number.isFinite(value)) return "ETA --";
        const seconds = Math.max(0, Math.floor(value));
        if (seconds >= 3600) return "ETA " + String(Math.floor(seconds / 3600)).padStart(2, "0") + ":" + String(Math.floor(seconds / 60) % 60).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
        if (seconds >= 60) return "ETA " + String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
        return "ETA " + seconds + "s";
    }

    function setConnected(value) {
        connection.classList.toggle("connected", value);
        connection.lastElementChild.textContent = value ? "接続中" : "接続待機中";
    }

    function mergeState(payload) {
        const next = Object.assign({}, payload);
        if (!Number.isFinite(next.progressPercent)) delete next.progressPercent;
        if (!Number.isFinite(next.etaSeconds)) delete next.etaSeconds;
        state = Object.assign(state, next);
    }

    function render() {
        status.textContent = labels[state.status] || state.status || "待機中";
        progress.textContent = Number.isFinite(state.progressPercent) ? Math.round(state.progressPercent) + "%" : "--%";
        eta.textContent = formatEta(state.etaSeconds);
        detail.textContent = state.textInfo || "";
        if (typeof state.imageSrc === "string" && state.imageSrc) {
            if (image.src !== state.imageSrc) image.src = state.imageSrc;
            image.style.display = "block";
            empty.style.display = "none";
        }
    }

    function requestLatest() {
        if (!channel) return;
        const now = Date.now();
        if (now - lastReadyRequest < 250) return;
        lastReadyRequest = now;
        channel.postMessage({type: "popup-ready", sessionId: config.sessionId});
    }

    try {
        channel = new BroadcastChannel(config.channelName);
        channel.addEventListener("message", (event) => {
            const message = event.data;
            if (!message || message.sessionId !== config.sessionId) return;
            if (message.type === "heartbeat") {
                lastHeartbeat = Date.now();
                setConnected(true);
            } else if (message.type === "preview-state" && message.payload) {
                mergeState(message.payload);
                render();
            }
        });
        requestLatest();
    } catch (error) {
        status.textContent = "通信を開始できません";
        detail.textContent = "BroadcastChannelを利用できません。";
    }

    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) requestLatest();
    });
    window.addEventListener("focus", requestLatest);
    window.addEventListener("pageshow", requestLatest);
    setInterval(() => {
        setConnected(lastHeartbeat > 0 && Date.now() - lastHeartbeat < 10000);
    }, 1000);
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") window.close();
        if (event.key.toLowerCase() === "f") {
            image.style.objectFit = image.style.objectFit === "cover" ? "contain" : "cover";
        }
    });
    window.addEventListener("beforeunload", () => {
        if (channel) channel.close();
    });
    render();
})();
</script></body></html>`;
    }

    function openPopup() {
        try {
            popupWindow = window.open("", `sd-live-preview-popout-${sessionId}`, "popup=yes,width=900,height=900,resizable=yes");
            if (!popupWindow) {
                showToast("ポップアップがブロックされました。このサイトのポップアップを許可してください。");
                return;
            }

            let initialized = false;
            try {
                initialized = popupWindow.__sdLppPopupSessionId === sessionId && Boolean(popupWindow.document.getElementById("sd-lpp-app"));
            } catch (error) {
                logDebug("Existing popup inspection failed", error);
            }

            if (!initialized) {
                popupWindow.document.open();
                popupWindow.document.write(popupHtml());
                popupWindow.document.close();
            }
            popupWindow.focus();
            window.setTimeout(() => broadcastState(true), 0);
        } catch (error) {
            console.warn(PREFIX, "Popout window could not be opened.", error);
            showToast("別ウインドウを開けませんでした。ブラウザのポップアップ設定を確認してください。");
        }
    }

    function ensureButton() {
        if (!document.body) return;
        let button = document.getElementById(BUTTON_ID);
        if (button) return button;

        button = document.createElement("button");
        button.id = BUTTON_ID;
        button.type = "button";
        button.textContent = "Live Preview ↗";
        button.title = "ライブプレビューを別ウインドウで開く";
        Object.assign(button.style, {
            position: "fixed", right: "18px", bottom: "18px", zIndex: "10000",
            padding: "10px 15px", border: "1px solid #ffffff33", borderRadius: "9px",
            background: "#1f2937", color: "#f8fafc", boxShadow: "0 6px 20px #0007",
            font: "600 13px/1.2 system-ui, sans-serif", cursor: "pointer"
        });
        button.addEventListener("mouseenter", () => { button.style.background = "#334155"; });
        button.addEventListener("mouseleave", () => { button.style.background = "#1f2937"; });
        button.addEventListener("click", openPopup);
        document.body.appendChild(button);
        return button;
    }

    function handleActionClick(event) {
        try {
            const button = event.target instanceof Element ? event.target.closest("button") : null;
            if (!button || !button.id) return;
            if (button.id === "txt2img_interrupt" || button.id === "img2img_interrupt") {
                interruptRequested = true;
                setState({status: "interrupted", textInfo: "Interrupt requested"});
            } else if (button.id === "txt2img_skip" || button.id === "img2img_skip") {
                skipRequested = true;
                setState({textInfo: "Skip requested"});
            }
        } catch (error) {
            logDebug("Generation action inspection failed", error);
        }
    }

    function ensureUi() {
        ensureButton();
        refreshDomObservers();
    }

    openChannel();
    installFetchAdapter();
    installXhrAdapter();
    document.addEventListener("click", handleActionClick, true);

    if (typeof window.onUiLoaded === "function") window.onUiLoaded(ensureUi);
    if (typeof window.onAfterUiUpdate === "function") window.onAfterUiUpdate(ensureUi);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ensureUi, {once: true});
    else ensureUi();

    window.setInterval(() => {
        postMessage({type: "heartbeat", sessionId, timestamp: Date.now()});
    }, HEARTBEAT_INTERVAL_MS);
    window.setInterval(ensureUi, DOM_RESCAN_INTERVAL_MS);

    window.addEventListener("beforeunload", () => {
        try {
            for (const observer of observedElements.values()) observer.disconnect();
            if (channel) channel.close();
        } catch (error) {
            logDebug("Cleanup failed", error);
        }
    });

    window.__sdLpp = {
        sessionId,
        channelName,
        previewState,
        ensureUi,
        openPopup,
        handleProgressResponse
    };
})();
