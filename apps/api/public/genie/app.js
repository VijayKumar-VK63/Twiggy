const TOKEN_KEY = "twiggy_genie_token";
const HISTORY_LIMIT = 20;
const DEMO_PROFILE = {
  diet: "veg",
  allergens: [],
  city: "Bengaluru",
  budget: 600,
};

const elements = {
  authStatus: document.getElementById("auth-status"),
  startDemo: document.getElementById("start-demo"),
  tokenForm: document.getElementById("token-form"),
  tokenInput: document.getElementById("token-input"),
  connectButton: document.getElementById("connect-button"),
  profileCard: document.getElementById("profile-card"),
  profileDiet: document.getElementById("profile-diet"),
  profileCity: document.getElementById("profile-city"),
  profileBudget: document.getElementById("profile-budget"),
  profileAllergens: document.getElementById("profile-allergens"),
  disconnectButton: document.getElementById("disconnect-button"),
  chatStatus: document.getElementById("chat-status"),
  messages: document.getElementById("messages"),
  tracePanel: document.getElementById("trace-panel"),
  traceList: document.getElementById("trace-list"),
  chatForm: document.getElementById("chat-form"),
  messageInput: document.getElementById("message-input"),
  sendButton: document.getElementById("send-button"),
  cartStatus: document.getElementById("cart-status"),
  cartItems: document.getElementById("cart-items"),
  cartTotal: document.getElementById("cart-total"),
};

let currentToken = "";
let connected = false;
let busy = false;
let history = [];

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function errorFromPayload(payload, fallback) {
  if (
    payload &&
    typeof payload === "object" &&
    typeof payload.error === "string" &&
    payload.error.trim()
  ) {
    return payload.error;
  }
  return fallback;
}

function errorMessage(error) {
  return error instanceof Error && error.message
    ? error.message
    : "Something went wrong. Please try again.";
}

function formatRupees(value) {
  return typeof value === "number" && Number.isFinite(value)
    ? `₹${value}`
    : "—";
}

function syncControls() {
  elements.startDemo.disabled = busy;
  elements.connectButton.disabled = busy;
  elements.tokenInput.disabled = busy;
  elements.startDemo.hidden = connected;
  elements.tokenForm.hidden = connected;
  elements.profileCard.hidden = !connected;
  elements.messageInput.disabled = !connected || busy;
  elements.sendButton.disabled = !connected || busy;
}

function setBusy(value) {
  busy = value;
  syncControls();
}

function setAuthStatus(text) {
  elements.authStatus.textContent = text;
}

function setChatStatus(text) {
  elements.chatStatus.textContent = text;
}

function setCartStatus(text) {
  elements.cartStatus.textContent = text;
}

function resetMessages() {
  elements.messages.replaceChildren();
}

function appendMessage(role, text) {
  const article = document.createElement("article");
  article.className = `message message-${role}`;

  if (role === "notice") {
    const paragraph = document.createElement("p");
    paragraph.className = "message-text";
    paragraph.textContent = text;
    article.append(paragraph);
  } else {
    const label = document.createElement("span");
    label.className = "message-role";
    label.textContent = role === "user" ? "You" : "Genie";
    const paragraph = document.createElement("p");
    paragraph.className = "message-text";
    paragraph.textContent = text;
    article.append(label, paragraph);
  }

  elements.messages.append(article);
  elements.messages.scrollTop = elements.messages.scrollHeight;
}

function renderTrace(toolCalls) {
  elements.traceList.replaceChildren();

  if (Array.isArray(toolCalls)) {
    for (const trace of toolCalls) {
      if (!trace || typeof trace !== "object") {
        continue;
      }
      const item = document.createElement("li");
      item.textContent =
        typeof trace.summary === "string" && trace.summary
          ? trace.summary
          : "tool call";
      elements.traceList.append(item);
    }
  }

  const hasTrace = elements.traceList.childElementCount > 0;
  elements.tracePanel.hidden = !hasTrace;
  if (!hasTrace) {
    elements.tracePanel.open = false;
  }
}

function renderProfile(profile) {
  if (!profile || typeof profile !== "object") {
    elements.profileDiet.textContent = "—";
    elements.profileCity.textContent = "—";
    elements.profileBudget.textContent = "—";
    elements.profileAllergens.textContent = "—";
    return;
  }

  elements.profileDiet.textContent =
    typeof profile.diet === "string" ? profile.diet : "—";
  elements.profileCity.textContent =
    typeof profile.city === "string" ? profile.city : "—";
  elements.profileBudget.textContent = formatRupees(profile.budget);
  const allergens = Array.isArray(profile.allergens)
    ? profile.allergens.filter((item) => typeof item === "string")
    : [];
  elements.profileAllergens.textContent =
    allergens.length > 0 ? allergens.join(", ") : "none";
}

function renderCart(cart) {
  elements.cartItems.replaceChildren();
  const items =
    cart && typeof cart === "object" && Array.isArray(cart.items)
      ? cart.items
      : [];

  if (items.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "Cart is empty.";
    elements.cartItems.append(empty);
    elements.cartTotal.textContent = "₹0";
    return;
  }

  for (const item of items) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const row = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = typeof item.name === "string" ? item.name : "Item";
    const meta = document.createElement("span");
    meta.className = "cart-line-meta";
    const quantity =
      typeof item.quantity === "number" ? String(item.quantity) : "?";
    const lineTotal =
      typeof item.lineTotal === "number"
        ? formatRupees(item.lineTotal)
        : "—";
    meta.textContent = `${quantity} × ${lineTotal}`;
    row.append(name, meta);
    elements.cartItems.append(row);
  }

  elements.cartTotal.textContent = formatRupees(cart.total);
}

async function fetchProfile(tokenValue) {
  const response = await fetch("/api/profile", {
    headers: { authorization: `Bearer ${tokenValue}` },
  });
  const payload = await readJson(response);
  if (!response.ok) {
    throw new ApiError(
      errorFromPayload(payload, "Could not load profile"),
      response.status,
    );
  }
  return payload;
}

async function refreshCart() {
  if (!currentToken) {
    return;
  }
  try {
    const response = await fetch("/api/cart", {
      headers: { authorization: `Bearer ${currentToken}` },
    });
    const payload = await readJson(response);
    if (!response.ok) {
      throw new ApiError(
        errorFromPayload(payload, "Could not load cart"),
        response.status,
      );
    }
    renderCart(payload);
    setCartStatus("");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      showSessionEnded();
      return;
    }
    setCartStatus(errorMessage(error));
  }
}

function showSessionEnded() {
  clearSession("Your session has ended. Start a demo or sign in again.");
}

function clearSession(message) {
  sessionStorage.removeItem(TOKEN_KEY);
  currentToken = "";
  connected = false;
  busy = false;
  history = [];
  renderProfile(null);
  renderCart(null);
  resetMessages();
  renderTrace([]);
  setCartStatus("");
  setChatStatus("Start demo or connect a token to chat.");
  setAuthStatus(message || "Start a demo or connect with your token.");
  syncControls();
}

function showWelcome() {
  resetMessages();
  appendMessage(
    "assistant",
    "Hi! Tell me what you would like to eat. I can search restaurants, check menus, build your cart, and preview an order before you confirm.",
  );
}

async function activateSession(tokenValue) {
  let profile;
  try {
    profile = await fetchProfile(tokenValue);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      if (sessionStorage.getItem(TOKEN_KEY) === tokenValue) {
        sessionStorage.removeItem(TOKEN_KEY);
      }
      showSessionEnded();
    } else if (error instanceof ApiError && error.status === 400) {
      if (sessionStorage.getItem(TOKEN_KEY) === tokenValue) {
        sessionStorage.removeItem(TOKEN_KEY);
      }
      clearSession("That token is not valid. Start a demo or try another token.");
    } else {
      clearSession(errorMessage(error));
    }
    return false;
  }

  currentToken = tokenValue;
  sessionStorage.setItem(TOKEN_KEY, tokenValue);
  connected = true;
  history = [];
  renderProfile(profile);
  renderTrace([]);
  renderCart(null);
  showWelcome();
  setAuthStatus("Connected.");
  setChatStatus("Genie is ready.");
  setCartStatus("");
  syncControls();
  await refreshCart();
  return true;
}

async function startDemo() {
  if (busy) {
    return;
  }
  setBusy(true);
  setAuthStatus("Creating demo profile...");
  try {
    const response = await fetch("/api/eval/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(DEMO_PROFILE),
    });
    const payload = await readJson(response);
    if (!response.ok) {
      throw new ApiError(
        errorFromPayload(payload, "Could not start demo"),
        response.status,
      );
    }
    if (!payload || typeof payload.token !== "string" || !payload.token) {
      throw new ApiError("Could not start demo", response.status);
    }
    await activateSession(payload.token);
  } catch (error) {
    setAuthStatus(errorMessage(error));
  } finally {
    setBusy(false);
  }
}

async function handleTokenConnect(event) {
  event.preventDefault();
  if (busy) {
    return;
  }
  const value = elements.tokenInput.value.trim();
  if (!value) {
    setAuthStatus("Enter a token to connect.");
    return;
  }
  setBusy(true);
  setAuthStatus("Checking token...");
  const ok = await activateSession(value);
  if (ok) {
    elements.tokenInput.value = "";
  }
  setBusy(false);
}

async function sendMessage(event) {
  event.preventDefault();
  if (!connected || busy) {
    return;
  }
  const message = elements.messageInput.value.trim();
  if (!message) {
    return;
  }
  if (message.length > 2000) {
    setChatStatus("Message must be at most 2000 characters.");
    return;
  }

  const outgoingHistory = history.slice(-HISTORY_LIMIT);
  appendMessage("user", message);
  elements.messageInput.value = "";
  renderTrace([]);
  setBusy(true);
  setChatStatus("Genie is thinking...");

  try {
    const response = await fetch("/api/genie/chat", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${currentToken}`,
      },
      body: JSON.stringify({ message, history: outgoingHistory }),
    });
    const payload = await readJson(response);
    if (!response.ok) {
      if (response.status === 401) {
        showSessionEnded();
        return;
      }
      throw new ApiError(
        errorFromPayload(payload, "Genie request failed"),
        response.status,
      );
    }

    const reply =
      payload &&
      typeof payload.reply === "string" &&
      payload.reply.length > 0
        ? payload.reply
        : "(No reply)";
    appendMessage("assistant", reply);
    renderTrace(payload ? payload.toolCalls : []);
    history.push({ role: "user", content: message });
    history.push({ role: "assistant", content: reply });
    history = history.slice(-HISTORY_LIMIT);
    await refreshCart();
    setChatStatus("Genie is ready.");
  } catch (error) {
    appendMessage("notice", errorMessage(error));
    setChatStatus("Request failed. You can try again.");
  } finally {
    setBusy(false);
  }
}

function handleDisconnect() {
  clearSession("Disconnected.");
}

async function init() {
  syncControls();
  const stored = sessionStorage.getItem(TOKEN_KEY);
  if (!stored) {
    return;
  }
  setBusy(true);
  await activateSession(stored);
  setBusy(false);
}

elements.startDemo.addEventListener("click", startDemo);
elements.tokenForm.addEventListener("submit", handleTokenConnect);
elements.chatForm.addEventListener("submit", sendMessage);
elements.disconnectButton.addEventListener("click", handleDisconnect);
elements.messageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    elements.chatForm.requestSubmit();
  }
});

init();
