const fs = require("fs");
const path = require("path");

const source = fs.readFileSync(
    path.join(__dirname, "..", "javascript", "live-preview-popout.js"),
    "utf8"
);
const match = source.match(/<script>\s*([\s\S]*?)\s*<\/script>/);

if (!match) throw new Error("Popup script not found");

const popupScript = match[1].replace(
    "${config}",
    JSON.stringify({sessionId: "test", channelName: "test"})
);
const popupFactory = new Function("window", "document", "BroadcastChannel", "setInterval", popupScript);

function fakeElement() {
    return {
        classList: {toggle() {}},
        lastElementChild: {textContent: ""},
        src: "",
        style: {},
        textContent: ""
    };
}

const ids = [
    "sd-lpp-image",
    "sd-lpp-empty",
    "sd-lpp-connection",
    "sd-lpp-status",
    "sd-lpp-progress",
    "sd-lpp-eta",
    "sd-lpp-detail"
];
const elements = Object.fromEntries(ids.map((id) => [id, fakeElement()]));
const documentListeners = {};
const windowListeners = {};
const sentMessages = [];
let messageHandler = null;

class FakeBroadcastChannel {
    addEventListener(type, handler) {
        if (type === "message") messageHandler = handler;
    }

    postMessage(message) {
        sentMessages.push(message);
    }

    close() {}
}

const fakeDocument = {
    hidden: false,
    addEventListener(type, handler) {
        documentListeners[type] = handler;
    },
    getElementById(id) {
        return elements[id];
    }
};
const fakeWindow = {
    addEventListener(type, handler) {
        windowListeners[type] = handler;
    },
    close() {}
};

popupFactory(fakeWindow, fakeDocument, FakeBroadcastChannel, () => 1);

if (!messageHandler) throw new Error("Popup message handler was not installed");
if (sentMessages[0]?.type !== "popup-ready") throw new Error("Initial popup-ready was not sent");

messageHandler({
    data: {
        type: "preview-state",
        sessionId: "test",
        payload: {status: "generating", progressPercent: 42, etaSeconds: 12, imageSrc: "data:image/png;base64,first"}
    }
});
if (elements["sd-lpp-progress"].textContent !== "42%") throw new Error("Progress was not rendered");
if (elements["sd-lpp-eta"].textContent !== "ETA 12s") throw new Error("ETA was not rendered");

messageHandler({
    data: {
        type: "preview-state",
        sessionId: "test",
        payload: {status: "generating", progressPercent: null, etaSeconds: null, imageSrc: "data:image/png;base64,second"}
    }
});
if (elements["sd-lpp-progress"].textContent !== "42%") throw new Error("Missing progress erased the last valid value");
if (elements["sd-lpp-eta"].textContent !== "ETA 12s") throw new Error("Missing ETA erased the last valid value");

if (!documentListeners.visibilitychange || !windowListeners.focus || !windowListeners.pageshow) {
    throw new Error("Popup recovery listeners were not installed");
}

console.log("popup syntax and state merge tests OK");
