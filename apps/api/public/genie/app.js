const TOKEN_KEY = "twiggy_genie_token";
const ORDER_KEY = "twiggy_genie_order_id";
const HISTORY_LIMIT = 20;
const TRACK_POLL_MS = 5000;
const MAX_QUANTITY = 10;
const SESSION_ENDED_MESSAGE =
  "Your session has ended. Start a demo or sign in again.";
const DEMO_PROFILE = {
  diet: "veg",
  allergens: [],
  city: "Bengaluru",
  budget: 600,
};

const CUISINES = [
  "South Indian",
  "Chinese",
  "Biryani",
  "Street Food",
  "Healthy",
  "Desserts",
  "North Indian",
  "Seafood",
];

const CUISINE_ART_THEME = Object.freeze({
  "South Indian": "south-indian",
  Chinese: "chinese",
  Biryani: "biryani",
  "Street Food": "street-food",
  Healthy: "healthy",
  Desserts: "desserts",
  "North Indian": "north-indian",
  Seafood: "seafood",
});

const ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "egg",
  "gluten",
  "soy",
  "shellfish",
  "sesame",
  "fish",
];

const ALLERGEN_LABELS = {
  peanut: "Peanut",
  tree_nut: "Tree nut",
  dairy: "Dairy",
  egg: "Egg",
  gluten: "Gluten",
  soy: "Soy",
  shellfish: "Shellfish",
  sesame: "Sesame",
  fish: "Fish",
};

const DIET_LABELS = {
  veg: "Veg",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-veg",
};

const DIET_HEADLINE_LABELS = {
  veg: "Veg",
  nonveg: "Non-veg",
  jain: "Jain",
  egg: "Egg",
};

const CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
];

const ORDER_STEPS = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

const ORDER_STATUS_LABELS = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for Delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

function isTerminalOrderStatus(status) {
  return status === "DELIVERED" || status === "CANCELLED";
}

const elements = {
  authStatus: document.getElementById("auth-status"),
  startDemo: document.getElementById("start-demo"),
  tokenForm: document.getElementById("token-form"),
  tokenInput: document.getElementById("token-input"),
  connectButton: document.getElementById("connect-button"),
  authForm: document.getElementById("auth-form"),
  authEmail: document.getElementById("auth-email"),
  authPassword: document.getElementById("auth-password"),
  authAddress: document.getElementById("auth-address"),
  authCity: document.getElementById("auth-city"),
  authDiet: document.getElementById("auth-diet"),
  authBudget: document.getElementById("auth-budget"),
  authFormStatus: document.getElementById("auth-form-status"),
  loginButton: document.getElementById("login-button"),
  signupButton: document.getElementById("signup-button"),
  profileCard: document.getElementById("profile-card"),
  profileDiet: document.getElementById("profile-diet"),
  profileCity: document.getElementById("profile-city"),
  profileBudget: document.getElementById("profile-budget"),
  profileAllergens: document.getElementById("profile-allergens"),
  disconnectButton: document.getElementById("disconnect-button"),
  chatStatus: document.getElementById("chat-status"),
  genieContext: document.getElementById("genie-context"),
  messages: document.getElementById("messages"),
  tracePanel: document.getElementById("trace-panel"),
  traceList: document.getElementById("trace-list"),
  chatForm: document.getElementById("chat-form"),
  messageInput: document.getElementById("message-input"),
  sendButton: document.getElementById("send-button"),
  cartStatus: document.getElementById("cart-status"),
  cartItems: document.getElementById("cart-items"),
  cartTotal: document.getElementById("cart-total"),
  connectionCard: document.getElementById("connection-card"),
  citySelect: document.getElementById("city-select"),
  searchForm: document.getElementById("search-form"),
  searchInput: document.getElementById("search-input"),
  searchButton: document.getElementById("search-button"),
  cartButton: document.getElementById("cart-button"),
  cartCount: document.getElementById("cart-count"),
  cartDrawer: document.getElementById("cart-drawer"),
  cartBackdrop: document.getElementById("cart-backdrop"),
  cartClose: document.getElementById("cart-close"),
  cartClear: document.getElementById("cart-clear"),
  cartSubtotal: document.getElementById("cart-subtotal"),
  cartAskGenie: document.getElementById("cart-ask-genie"),
  cartPreview: document.getElementById("cart-preview"),
  cartPreviewTotal: document.getElementById("cart-preview-total"),
  cartPreviewWarning: document.getElementById("cart-preview-warning"),
  cartPreviewAction: document.getElementById("cart-preview-action"),
  cartConfirm: document.getElementById("cart-confirm"),
  heroTalkGenie: document.getElementById("hero-talk-genie"),
  heroBrowse: document.getElementById("hero-browse"),
  cuisineChips: document.getElementById("cuisine-chips"),
  clearCuisine: document.getElementById("clear-cuisine"),
  restaurantSection: document.getElementById("restaurants-section"),
  restaurantSummary: document.getElementById("restaurant-summary"),
  filtersForm: document.getElementById("filters-form"),
  filterPrice: document.getElementById("filter-price"),
  filterRating: document.getElementById("filter-rating"),
  filterEta: document.getElementById("filter-eta"),
  filterOpen: document.getElementById("filter-open"),
  filtersClear: document.getElementById("filters-clear"),
  restaurantStatus: document.getElementById("restaurant-status"),
  restaurantLoading: document.getElementById("restaurant-loading"),
  restaurantEmpty: document.getElementById("restaurant-empty"),
  restaurantError: document.getElementById("restaurant-error"),
  restaurantErrorText: document.getElementById("restaurant-error-text"),
  restaurantRetry: document.getElementById("restaurant-retry"),
  restaurantReset: document.getElementById("restaurant-reset"),
  restaurantGrid: document.getElementById("restaurant-grid"),
  menuSection: document.getElementById("menu-section"),
  menuBack: document.getElementById("menu-back"),
  menuTitle: document.getElementById("menu-title"),
  menuMeta: document.getElementById("menu-meta"),
  menuDescription: document.getElementById("menu-description"),
  menuBadges: document.getElementById("menu-badges"),
  menuStatus: document.getElementById("menu-status"),
  menuLoading: document.getElementById("menu-loading"),
  menuError: document.getElementById("menu-error"),
  menuErrorText: document.getElementById("menu-error-text"),
  menuRetry: document.getElementById("menu-retry"),
  menuDishes: document.getElementById("menu-dishes"),
  profileViewStatus: document.getElementById("profile-view-status"),
  profileForm: document.getElementById("profile-form"),
  profileAddressInput: document.getElementById("profile-address-input"),
  profileDietSelect: document.getElementById("profile-diet-select"),
  profileCitySelect: document.getElementById("profile-city-select"),
  profileBudgetInput: document.getElementById("profile-budget-input"),
  profileAllergensOptions: document.getElementById(
    "profile-allergens-options",
  ),
  profileStatus: document.getElementById("profile-status"),
  profileSave: document.getElementById("profile-save"),
  profileRetry: document.getElementById("profile-retry"),
  trackForm: document.getElementById("track-form"),
  trackOrderId: document.getElementById("track-order-id"),
  trackButton: document.getElementById("track-button"),
  trackStatus: document.getElementById("track-status"),
  trackError: document.getElementById("track-error"),
  trackErrorText: document.getElementById("track-error-text"),
  trackRetry: document.getElementById("track-retry"),
  trackContent: document.getElementById("track-content"),
  trackOrderIdLabel: document.getElementById("track-order-id-label"),
  trackStatusBadge: document.getElementById("track-status-badge"),
  trackTimeline: document.getElementById("track-timeline"),
  trackItems: document.getElementById("track-items"),
  trackTotal: document.getElementById("track-total"),
  trackEta: document.getElementById("track-eta"),
  trackRestaurant: document.getElementById("track-restaurant"),
  historyRefresh: document.getElementById("history-refresh"),
  historyStatus: document.getElementById("history-status"),
  historyList: document.getElementById("history-list"),
  chatExamples: document.getElementById("chat-examples"),
  chatErrorRetry: document.getElementById("chat-error-retry"),
  chatRetry: document.getElementById("chat-retry"),
  micButton: document.getElementById("mic-button"),
  globalStatus: document.getElementById("global-status"),
  conversationStatus: document.getElementById("conversation-status"),
  conversationSearch: document.getElementById("conversation-search"),
  conversationList: document.getElementById("conversation-list"),
  conversationEmpty: document.getElementById("conversation-empty"),
  newConversation: document.getElementById("new-conversation"),
  cartPageStatus: document.getElementById("cart-page-status"),
  cartPageCount: document.getElementById("cart-page-count"),
  cartPageTotal: document.getElementById("cart-page-total"),
  cartPageOpen: document.getElementById("cart-page-open"),
  cartPageGenie: document.getElementById("cart-page-genie"),
  cartPageDiscover: document.getElementById("cart-page-discover"),
  navLogin: document.getElementById("nav-login"),
  navSignup: document.getElementById("nav-signup"),
};

const hasFullUi = Boolean(
  elements.restaurantGrid &&
    elements.restaurantStatus &&
    elements.cuisineChips &&
    elements.cartDrawer,
);

let currentToken = "";
let connected = false;
let busy = false;
let history = [];
let activeConversationId = "";
let conversations = [];
let restaurantById = new Map();
let conversationRequestId = 0;
let conversationSearchTimer = null;
let intentionalVoiceStop = false;
let currentProfile = null;
let currentCart = { restaurantId: null, items: [], total: 0 };
let cartItemCount = 0;
let cartBusy = false;
let cartIsOpen = false;
let currentPreview = null;
let highValueAcknowledged = false;
let lastCartFocus = null;
let activeCuisine = "";
let activeRestaurant = null;
let activeDishes = [];
let restaurantRequestId = 0;
let menuRequestId = 0;
let trackRequestId = 0;
let historyRequestId = 0;
let profileSaving = false;
let trackBusy = false;
let trackedOrderId = "";
let trackTimer = null;
let trackStreamController = null;
let trackStreamToken = 0;
let trackStreamActive = false;
let lastChatMessage = "";
let voiceRecognition = null;
let voiceListening = false;
const MENU_CACHE_TTL_MS = 60 * 1000;
const menuCache = new Map();
const restaurantNameById = new Map();

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function netStatus(element, text) {
  if (element) {
    element.textContent = text;
  }
}

function netHidden(element, hidden) {
  if (element) {
    element.hidden = hidden;
  }
}

function safeSetAttribute(element, name, value) {
  if (element && typeof element.setAttribute === "function") {
    element.setAttribute(name, value);
  }
}

function safeToggleClass(element, className, force) {
  if (element && element.classList) {
    element.classList.toggle(className, force);
  }
}

function scrollBehavior() {
  return typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
}

function makeNode(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function on(element, eventName, handler) {
  if (element && typeof element.addEventListener === "function") {
    element.addEventListener(eventName, handler);
  }
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function parseSseData(raw, onEvent) {
  const lines = raw.split("\n");
  const data = lines
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).replace(/^ /, ""))
    .join("\n");
  if (!data || data === "[DONE]") {
    return;
  }
  try {
    onEvent(JSON.parse(data));
  } catch {
    return;
  }
}

async function consumeSse(response, onEvent) {
  const body = response.body;
  if (!body || typeof body.getReader !== "function") {
    const text = typeof response.text === "function" ? await response.text() : "";
    const normalized = text.replace(/\r\n/g, "\n");
    for (const block of normalized.split("\n\n")) {
      parseSseData(block, onEvent);
    }
    return;
  }
  const reader = body.getReader();
  const decoder =
    typeof TextDecoder !== "undefined" ? new TextDecoder() : null;
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    const decoded =
      typeof value === "string"
        ? value
        : decoder
          ? decoder.decode(value, { stream: true })
          : "";
    buffer = (buffer + decoded).replace(/\r\n/g, "\n");
    let separator = buffer.indexOf("\n\n");
    while (separator >= 0) {
      const block = buffer.slice(0, separator);
      buffer = buffer.slice(separator + 2);
      parseSseData(block, onEvent);
      separator = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) {
    parseSseData(buffer, onEvent);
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

function formatRating(value) {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(1)
    : "—";
}

function formatDistance(value) {
  return typeof value === "number" && Number.isFinite(value)
    ? `${value} km`
    : "—";
}

function formatAllergenList(list) {
  if (!Array.isArray(list)) {
    return "none";
  }
  const labels = list
    .filter((item) => typeof item === "string")
    .map((item) => ALLERGEN_LABELS[item] || item);
  return labels.length > 0 ? labels.join(", ") : "none";
}

function dietLabel(value) {
  return typeof value === "string" && DIET_LABELS[value]
    ? DIET_LABELS[value]
    : "—";
}

function showGlobalStatus(text) {
  netStatus(elements.globalStatus, text);
}

function setAuthStatus(text) {
  netStatus(elements.authStatus, text);
}

function setChatStatus(text) {
  netStatus(elements.chatStatus, text);
}

function setCartStatus(text) {
  netStatus(elements.cartStatus, text);
}

function setRestaurantStatus(text) {
  netStatus(elements.restaurantStatus, text);
}

function setMenuStatus(text) {
  netStatus(elements.menuStatus, text);
}

function setProfileStatus(text) {
  netStatus(elements.profileStatus, text);
}

function setProfileViewStatus(text) {
  netStatus(elements.profileViewStatus, text);
}

function setTrackStatus(text) {
  netStatus(elements.trackStatus, text);
}

function syncControls() {
  if (!elements.startDemo) {
    return;
  }
  elements.startDemo.disabled = busy;
  elements.connectButton.disabled = busy;
  elements.tokenInput.disabled = busy;
  elements.startDemo.hidden = connected;
  elements.tokenForm.hidden = connected;
  elements.profileCard.hidden = !connected;
  if (elements.navLogin) elements.navLogin.hidden = connected;
  if (elements.navSignup) elements.navSignup.hidden = connected;
  elements.messageInput.disabled = !connected || busy;
  elements.sendButton.disabled = !connected || busy;

  if (!hasFullUi) {
    return;
  }

  netHidden(elements.connectionCard, connected);
  netHidden(elements.profileForm, !connected);
  if (elements.cartClear) {
    elements.cartClear.disabled =
      !connected || cartBusy || busy || cartItemCount === 0;
  }
  if (elements.cartAskGenie) {
    elements.cartAskGenie.disabled =
      !connected || cartBusy || busy || cartItemCount === 0;
  }
  if (elements.cartPreviewAction) {
    elements.cartPreviewAction.disabled =
      !connected || cartBusy || busy || cartItemCount === 0;
  }
  if (elements.cartConfirm) {
    elements.cartConfirm.disabled =
      !connected || cartBusy || busy || !currentPreview;
  }
  if (elements.profileSave) {
    elements.profileSave.disabled = !connected || profileSaving || busy;
  }
  if (elements.profileRetry) {
    elements.profileRetry.disabled = !connected || profileSaving;
  }
  if (elements.trackButton) {
    elements.trackButton.disabled = !connected || trackBusy;
  }
  if (elements.trackOrderId) {
    elements.trackOrderId.disabled = !connected || trackBusy;
  }
  if (elements.trackRetry) {
    elements.trackRetry.disabled = !connected || trackBusy;
  }
  if (elements.micButton) {
    elements.micButton.disabled = !connected || busy;
  }
  if (elements.chatRetry) {
    elements.chatRetry.disabled = !connected || busy || !lastChatMessage;
  }
}

function setBusy(value) {
  busy = value;
  syncControls();
}

function setChatRetryVisible(visible) {
  netHidden(elements.chatErrorRetry, !visible);
  syncControls();
}

function resetMessages() {
  elements.messages.replaceChildren();
}

function renderStoredMessages(messages) {
  resetMessages();
  for (const message of messages) {
    if (
      message &&
      (message.role === "user" || message.role === "assistant") &&
      typeof message.content === "string"
    ) {
      appendMessage(message.role, message.content);
    }
  }
}

function speechSupported() {
  return (
    typeof window !== "undefined" &&
    Boolean(window.speechSynthesis) &&
    typeof window.SpeechSynthesisUtterance === "function"
  );
}

function speakMessage(text) {
  if (!speechSupported()) {
    return;
  }
  const utterance = new window.SpeechSynthesisUtterance(text);
  utterance.lang = /[\u0900-\u097f]/.test(text) ? "hi-IN" : "en-IN";
  utterance.rate = 1;
  try {
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  } catch {
    return;
  }
}

function appendSpeakControl(container, text) {
  if (!container || !speechSupported()) {
    return;
  }
  const speak = document.createElement("button");
  speak.type = "button";
  speak.className = "message-speak";
  speak.textContent = "Read aloud";
  speak.setAttribute("aria-label", "Read this reply aloud");
  on(speak, "click", () => speakMessage(text));
  container.append(speak);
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
    if (role === "assistant") {
      appendSpeakControl(article, text);
    }
  }

  elements.messages.append(article);
  elements.messages.scrollTop = elements.messages.scrollHeight;
}

async function loadGenieContext(token) {
  if (!elements.genieContext) {
    return;
  }
  try {
    const response = await fetch("/api/genie/context", {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      return;
    }
    const data = await readJson(response);
    if (!data || typeof data !== "object" || currentToken !== token) {
      return;
    }
    const greeting = typeof data.greeting === "string" ? data.greeting : "";
    const prompt = typeof data.prompt === "string" ? data.prompt : "";
    if (greeting && prompt) {
      elements.genieContext.textContent = `${greeting}. ${prompt}`;
    }
  } catch {
    return;
  }
}

function navigationPath(view) {
  if (view === "discover") return "/app/discover";
  if (view === "genie") return activeConversationId
    ? `/app/genie/${encodeURIComponent(activeConversationId)}`
    : "/app/genie";
  if (view === "cart") return "/app/cart";
  if (view === "track") return "/app/orders";
  if (view === "profile") return "/app/profile";
  return "/app/discover";
}

function viewForPath(pathname) {
  if (pathname === "/" || pathname === "/app" || pathname === "/app/discover" || pathname.startsWith("/app/restaurants")) return "discover";
  if (pathname === "/app/genie" || pathname.startsWith("/app/genie/")) return "genie";
  if (pathname === "/app/cart") return "cart";
  if (pathname === "/app/orders" || pathname.startsWith("/app/orders/")) return "track";
  if (pathname === "/app/profile" || pathname === "/app/settings" || pathname === "/app/addresses") return "profile";
  return "discover";
}

function navigateTo(view, replace = false) {
  const path = navigationPath(view);
  if (window.location && window.history && window.location.pathname !== path) {
    window.history[replace ? "replaceState" : "pushState"]({}, "", path);
  }
  setView(view, false);
}

function openPublicAuth(mode) {
  const path = mode === "signup" ? "/signup" : "/login";
  if (window.history && window.location?.pathname !== path) {
    window.history.pushState({}, "", path);
  }
  if (elements.connectionCard?.scrollIntoView) {
    elements.connectionCard.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
  }
  if (mode === "signup") {
    elements.authPassword?.setAttribute("autocomplete", "new-password");
    setAuthStatus("Create your account to save your profile, cart, and order history.");
  } else {
    elements.authPassword?.setAttribute("autocomplete", "current-password");
    setAuthStatus("Sign in to restore your profile, cart, saved chats, and orders.");
  }
  elements.authEmail?.focus();
}

function syncBrowserRoute() {
  const pathname = window.location?.pathname ?? "/";
  const protectedPath = pathname.startsWith("/app");
  if (protectedPath && !connected) {
    sessionStorage.setItem("twiggy_genie_return_to", pathname);
    window.history.replaceState({}, "", "/");
    setView("discover", false);
    setAuthStatus("Sign in or start a guest session to continue. Browse after connecting.");
    return;
  }
  const conversationMatch = /^\/app\/genie\/([^/]+)$/.exec(pathname);
  const restaurantMatch = /^\/app\/restaurants\/([^/]+)$/.exec(pathname);
  const orderMatch = /^\/app\/orders\/([^/]+)$/.exec(pathname);
  if (conversationMatch && connected) {
    void openConversation(decodeURIComponent(conversationMatch[1]), false);
  } else {
    if (viewForPath(pathname) !== "genie") activeConversationId = "";
    setView(viewForPath(pathname), false);
    if (orderMatch && connected) {
      trackedOrderId = decodeURIComponent(orderMatch[1]);
      if (elements.trackOrderId) elements.trackOrderId.value = trackedOrderId;
      sessionStorage.setItem(ORDER_KEY, trackedOrderId);
      void loadTrackedOrder(true);
    }
    if (restaurantMatch && connected) {
      const id = decodeURIComponent(restaurantMatch[1]);
      const restaurant = restaurantById.get(id);
      if (restaurant) void openRestaurant(restaurant, false);
      else void loadRestaurants().then(() => {
        const loaded = restaurantById.get(id);
        if (loaded) void openRestaurant(loaded, false);
      });
    }
  }
}

function appendStreamingMessage() {
  const article = document.createElement("article");
  article.className = "message message-assistant";
  const label = document.createElement("span");
  label.className = "message-role";
  label.textContent = "Genie";
  const paragraph = document.createElement("p");
  paragraph.className = "message-text";
  paragraph.textContent = "";
  article.append(label, paragraph);
  elements.messages.append(article);
  return paragraph;
}

function renderTrace(toolCalls) {
  elements.traceList.replaceChildren();

  if (Array.isArray(toolCalls)) {
    for (const trace of toolCalls) {
      if (!trace || typeof trace !== "object") {
        continue;
      }
      const item = document.createElement("li");
      const summary =
        typeof trace.summary === "string" && trace.summary
          ? trace.summary
          : "tool call";
      if (typeof trace.name === "string" && trace.name) {
        const status =
          typeof trace.status === "number" ? ` (${trace.status})` : "";
        item.textContent = `${trace.name}${status}: ${summary}`;
      } else {
        item.textContent = summary;
      }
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
  } else {
    elements.profileDiet.textContent = dietLabel(profile.diet);
    elements.profileCity.textContent =
      typeof profile.city === "string" ? profile.city : "—";
    elements.profileBudget.textContent = formatRupees(profile.budget);
    elements.profileAllergens.textContent = formatAllergenList(
      profile.allergens,
    );
  }
  syncProfileForm(profile && typeof profile === "object" ? profile : null);
}

function syncProfileForm(profile) {
  if (!hasFullUi || !elements.profileForm) {
    return;
  }
  if (!profile) {
    if (elements.profileAddressInput) elements.profileAddressInput.value = "";
    elements.profileBudgetInput.value = "";
    if (elements.profileAllergensOptions) {
      const inputs = elements.profileAllergensOptions.querySelectorAll(
        'input[type="checkbox"]',
      );
      for (const checkbox of inputs) {
        checkbox.checked = false;
      }
    }
    return;
  }
  if (elements.profileAddressInput) {
    elements.profileAddressInput.value = typeof profile.address === "string" ? profile.address : "";
  }
  if (DIET_LABELS[profile.diet] && elements.profileDietSelect) {
    elements.profileDietSelect.value = profile.diet;
  }
  if (CITIES.includes(profile.city) && elements.profileCitySelect) {
    elements.profileCitySelect.value = profile.city;
  }
  if (elements.profileBudgetInput) {
    elements.profileBudgetInput.value =
      typeof profile.budget === "number" ? String(profile.budget) : "";
  }
  if (elements.profileAllergensOptions) {
    const selected = new Set(
      Array.isArray(profile.allergens)
        ? profile.allergens.filter((item) => typeof item === "string")
        : [],
    );
    const inputs = elements.profileAllergensOptions.querySelectorAll(
      'input[type="checkbox"]',
    );
    for (const checkbox of inputs) {
      checkbox.checked = selected.has(checkbox.value);
    }
  }
}

function updateCartIndicators() {
  if (elements.cartCount) {
    elements.cartCount.textContent = String(cartItemCount);
    safeSetAttribute(
      elements.cartCount,
      "aria-label",
      `${cartItemCount} ${cartItemCount === 1 ? "item" : "items"} in cart`,
    );
  }
  if (elements.cartSubtotal) {
    elements.cartSubtotal.textContent = formatRupees(currentCart.total);
  }
  if (elements.cartTotal) {
    elements.cartTotal.textContent = formatRupees(currentCart.total);
  }
  if (elements.cartButton) {
    safeSetAttribute(
      elements.cartButton,
      "aria-label",
      `Open cart, ${cartItemCount} ${cartItemCount === 1 ? "item" : "items"}`,
    );
  }
  if (typeof document.querySelectorAll === "function") {
    for (const count of document.querySelectorAll("[data-cart-count]")) {
      count.textContent = String(cartItemCount);
    }
  }
  if (elements.cartPageCount) {
    elements.cartPageCount.textContent = `${cartItemCount} ${cartItemCount === 1 ? "item" : "items"}`;
  }
  if (elements.cartPageTotal) {
    elements.cartPageTotal.textContent = formatRupees(currentCart.total);
  }
  if (elements.cartPageOpen) {
    elements.cartPageOpen.disabled = !connected || cartItemCount === 0 || cartBusy;
  }
  if (elements.cartPageStatus) {
    elements.cartPageStatus.textContent = connected
      ? cartItemCount === 0
        ? "Your cart is empty. Discover a restaurant or ask Genie for ideas."
        : "Your cart is up to date with the server."
      : "Sign in or start a guest session to use a personal cart.";
  }
  if (hasFullUi) {
    syncControls();
  }
}

function renderCart(cart) {
  resetCartPreview();
  elements.cartItems.replaceChildren();
  const items =
    cart && typeof cart === "object" && Array.isArray(cart.items)
      ? cart.items
      : [];
  const restaurantId =
    cart &&
    typeof cart === "object" &&
    typeof cart.restaurantId === "string"
      ? cart.restaurantId
      : null;
  const total =
    cart && typeof cart === "object" && typeof cart.total === "number"
      ? cart.total
      : 0;

  currentCart = { restaurantId, items, total };
  cartItemCount = 0;
  for (const item of items) {
    if (
      item &&
      typeof item === "object" &&
      typeof item.quantity === "number" &&
      Number.isFinite(item.quantity)
    ) {
      cartItemCount += item.quantity;
    }
  }

  if (items.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "Cart is empty.";
    elements.cartItems.append(empty);
    elements.cartTotal.textContent = "₹0";
    updateCartIndicators();
    return;
  }

  for (const item of items) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const row = document.createElement("li");
    const top = makeNode("div", "cart-line-top");
    const name = makeNode(
      "span",
      "cart-line-name",
      typeof item.name === "string" ? item.name : "Item",
    );
    const quantity =
      typeof item.quantity === "number" ? item.quantity : 0;
    const lineTotal =
      typeof item.lineTotal === "number"
        ? formatRupees(item.lineTotal)
        : "—";
    const totalLabel = makeNode("span", "cart-line-total", lineTotal);
    top.append(name, totalLabel);
    row.append(top);

    const meta = makeNode(
      "span",
      "cart-line-meta",
      `${quantity} × ${formatRupees(item.price)} each`,
    );
    row.append(meta);

    if (hasFullUi && typeof item.dishId === "string") {
      const controls = makeNode("div", "cart-line-controls");
      const minus = makeNode("button", "qty-button", "−");
      minus.type = "button";
      minus.disabled = quantity <= 1 || cartBusy;
      safeSetAttribute(minus, "aria-label", `Decrease ${item.name} quantity`);
      on(minus, "click", () => {
        void updateCartItem(item.dishId, quantity - 1);
      });
      const value = makeNode("span", "qty-value", String(quantity));
      const plus = makeNode("button", "qty-button", "+");
      plus.type = "button";
      plus.disabled = quantity >= MAX_QUANTITY || cartBusy;
      safeSetAttribute(plus, "aria-label", `Increase ${item.name} quantity`);
      on(plus, "click", () => {
        void updateCartItem(item.dishId, quantity + 1);
      });
      const remove = makeNode("button", "cart-remove", "Remove");
      remove.type = "button";
      remove.disabled = cartBusy;
      safeSetAttribute(remove, "aria-label", `Remove ${item.name} from cart`);
      on(remove, "click", () => {
        void updateCartItem(item.dishId, 0);
      });
      controls.append(minus, value, plus, remove);
      row.append(controls);
    }

    elements.cartItems.append(row);
  }

  elements.cartTotal.textContent = formatRupees(total);
  updateCartIndicators();
}

function resetCartPreview() {
  currentPreview = null;
  highValueAcknowledged = false;
  netHidden(elements.cartPreview, true);
  netHidden(elements.cartPreviewWarning, true);
  if (elements.cartPreviewWarning) {
    elements.cartPreviewWarning.textContent = "";
  }
  if (elements.cartConfirm) {
    elements.cartConfirm.disabled = true;
    elements.cartConfirm.textContent = "Confirm and place order";
  }
}

function updateCartPreviewView() {
  if (!currentPreview) {
    netHidden(elements.cartPreview, true);
    if (elements.cartConfirm) {
      elements.cartConfirm.disabled = true;
    }
    return;
  }

  netHidden(elements.cartPreview, false);
  if (elements.cartPreviewTotal) {
    elements.cartPreviewTotal.textContent = formatRupees(currentPreview.total);
  }
  const warnings = [];
  if (currentPreview.overBudget) {
    const budget =
      typeof currentPreview.budget === "number"
        ? ` of ${formatRupees(currentPreview.budget)}`
        : "";
    warnings.push(`This order is over your budget${budget}.`);
  }
  if (currentPreview.requiresHighValueAck) {
    warnings.push(
      highValueAcknowledged
        ? "High-value total acknowledged. Confirm once more to place the order."
        : "This is a high-value order above ₹2000. A second confirmation is required.",
    );
  }
  if (elements.cartPreviewWarning) {
    elements.cartPreviewWarning.textContent = warnings.join(" ");
    netHidden(elements.cartPreviewWarning, warnings.length === 0);
  }
  if (elements.cartConfirm) {
    const needsHighValueStep =
      currentPreview.requiresHighValueAck && !highValueAcknowledged;
    elements.cartConfirm.textContent = needsHighValueStep
      ? "Acknowledge high-value order"
      : "Confirm and place order";
    elements.cartConfirm.disabled = !connected || cartBusy || busy;
  }
}

async function previewCartOrder() {
  if (
    !hasFullUi ||
    !connected ||
    cartBusy ||
    busy ||
    cartItemCount === 0
  ) {
    return;
  }
  cartBusy = true;
  resetCartPreview();
  syncControls();
  setCartStatus("Preparing preview...");
  try {
    const response = await fetch("/api/orders/preview", {
      method: "POST",
      headers: { authorization: `Bearer ${currentToken}` },
    });
    const payload = await readJson(response);
    if (!response.ok) {
      if (response.status === 401) {
        clearSession(SESSION_ENDED_MESSAGE);
        return;
      }
      throw new ApiError(
        errorFromPayload(payload, "Could not preview your order"),
        response.status,
      );
    }
    if (
      !payload ||
      typeof payload !== "object" ||
      typeof payload.confirmationId !== "string" ||
      typeof payload.total !== "number" ||
      !Number.isFinite(payload.total)
    ) {
      throw new ApiError("Could not preview your order", 500);
    }
    currentPreview = {
      confirmationId: payload.confirmationId,
      total: payload.total,
      requiresHighValueAck: payload.requiresHighValueAck === true,
      overBudget: payload.overBudget === true,
      budget: typeof payload.budget === "number" ? payload.budget : null,
    };
    highValueAcknowledged = false;
    setCartStatus("Preview ready. Confirm to place the order.");
  } catch (error) {
    resetCartPreview();
    setCartStatus(errorMessage(error));
  } finally {
    cartBusy = false;
    syncControls();
    updateCartPreviewView();
  }
}

async function confirmPreviewedOrder() {
  if (
    !hasFullUi ||
    !connected ||
    !currentPreview ||
    cartBusy ||
    busy
  ) {
    return;
  }
  if (currentPreview.requiresHighValueAck && !highValueAcknowledged) {
    highValueAcknowledged = true;
    setCartStatus(
      "High-value total acknowledged. Confirm once more to place the order.",
    );
    updateCartPreviewView();
    syncControls();
    return;
  }

  const preview = currentPreview;
  const body = { confirmationId: preview.confirmationId };
  if (preview.requiresHighValueAck) {
    body.acknowledgeHighValue = true;
  }
  if (preview.overBudget) {
    body.acknowledgeOverBudget = true;
  }

  cartBusy = true;
  syncControls();
  updateCartPreviewView();
  setCartStatus("Placing order...");
  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${currentToken}`,
      },
      body: JSON.stringify(body),
    });
    const payload = await readJson(response);
    if (!response.ok) {
      if (response.status === 401) {
        clearSession(SESSION_ENDED_MESSAGE);
        return;
      }
      throw new ApiError(
        errorFromPayload(payload, "Could not place order"),
        response.status,
      );
    }
    const order =
      payload && typeof payload === "object" ? payload.order : null;
    if (!order || typeof order.id !== "string") {
      throw new ApiError("Could not place order", 500);
    }

    resetCartPreview();
    renderCart(null);
    setCartStatus("Order placed.");
    showGlobalStatus(`Order ${order.id} placed.`);
    trackedOrderId = order.id;
    sessionStorage.setItem(ORDER_KEY, order.id);
    if (elements.trackOrderId) {
      elements.trackOrderId.value = order.id;
    }
    closeCartDrawer();
    setView("track");
  } catch (error) {
    resetCartPreview();
    const text = errorMessage(error);
    setCartStatus(text);
    showGlobalStatus(text);
  } finally {
    cartBusy = false;
    syncControls();
    updateCartPreviewView();
    if (activeRestaurant) {
      renderMenuDishes();
    }
  }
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

async function fetchMenuPayload(restaurantId) {
  const response = await fetch(
    `/api/restaurants/${encodeURIComponent(restaurantId)}/menu`,
    {
      headers: { authorization: `Bearer ${currentToken}` },
    },
  );
  const payload = await readJson(response);
  if (!response.ok) {
    throw new ApiError(
      errorFromPayload(payload, "Could not load menu"),
      response.status,
    );
  }
  return payload;
}

function getCachedMenuPayload(restaurantId) {
  const entry = menuCache.get(restaurantId);
  if (!entry) {
    return null;
  }
  if (Date.now() >= entry.expiresAt) {
    menuCache.delete(restaurantId);
    return null;
  }
  return entry.payload;
}

async function getMenuPayload(restaurantId, force = false) {
  if (!force) {
    const cached = getCachedMenuPayload(restaurantId);
    if (cached) {
      return cached;
    }
  }
  const payload = await fetchMenuPayload(restaurantId);
  menuCache.set(restaurantId, {
    payload,
    expiresAt: Date.now() + MENU_CACHE_TTL_MS,
  });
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
    if (hasFullUi && activeRestaurant) {
      renderMenuDishes();
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      showSessionEnded();
      return;
    }
    setCartStatus(errorMessage(error));
  }
}

async function loadConversations() {
  if (!connected || !elements.conversationList) return;
  const requestId = ++conversationRequestId;
  if (elements.conversationStatus) elements.conversationStatus.textContent = "Loading saved conversations…";
  try {
    const query = elements.conversationSearch?.value.trim() ?? "";
    const response = await fetch(`/api/genie/conversations${query ? `?q=${encodeURIComponent(query)}` : ""}`, {
      headers: { authorization: `Bearer ${currentToken}` },
    });
    const payload = await readJson(response);
    if (!response.ok) throw new ApiError(errorFromPayload(payload, "Could not load conversations"), response.status);
    if (requestId !== conversationRequestId || !connected) return;
    conversations = Array.isArray(payload.conversations) ? payload.conversations : [];
    renderConversations();
    if (elements.conversationStatus) {
      elements.conversationStatus.textContent = `${conversations.length} saved ${conversations.length === 1 ? "conversation" : "conversations"}`;
    }
  } catch (error) {
    if (requestId === conversationRequestId && elements.conversationStatus) {
      elements.conversationStatus.textContent = errorMessage(error);
    }
  }
}

function renderConversations() {
  if (!elements.conversationList) return;
  elements.conversationList.replaceChildren();
  netHidden(elements.conversationEmpty, conversations.length !== 0);
  for (const conversation of conversations) {
    const item = document.createElement("li");
    item.className = "conversation-item";
    if (conversation.id === activeConversationId) item.classList.add("is-active");
    const open = document.createElement("button");
    open.type = "button";
    open.className = "conversation-open";
    open.textContent = conversation.title || "New conversation";
    open.setAttribute("aria-current", conversation.id === activeConversationId ? "page" : "false");
    on(open, "click", () => void openConversation(conversation.id));
    const meta = makeNode("span", "conversation-meta", `${conversation.messageCount} messages · ${new Date(conversation.updatedAt).toLocaleDateString()}`);
    const actions = makeNode("div", "conversation-actions");
    const rename = makeNode("button", "text-button", "Rename");
    rename.type = "button";
    rename.setAttribute("aria-label", `Rename ${conversation.title}`);
    on(rename, "click", () => void renameConversation(conversation));
    const remove = makeNode("button", "text-button danger-text", "Delete");
    remove.type = "button";
    remove.setAttribute("aria-label", `Delete ${conversation.title}`);
    on(remove, "click", () => void removeConversation(conversation));
    actions.append(rename, remove);
    item.append(open, meta, actions);
    elements.conversationList.append(item);
  }
}

async function createConversation() {
  if (!connected) return;
  try {
    const response = await fetch("/api/genie/conversations", {
      method: "POST",
      headers: { authorization: `Bearer ${currentToken}` },
    });
    const payload = await readJson(response);
    if (!response.ok) throw new ApiError(errorFromPayload(payload, "Could not start a conversation"), response.status);
    activeConversationId = payload.conversation.id;
    history = [];
    resetMessages();
    appendMessage("assistant", "Hi! What are you craving today?");
    setView("genie");
    await loadConversations();
    elements.messageInput?.focus();
  } catch (error) {
    if (elements.conversationStatus) elements.conversationStatus.textContent = errorMessage(error);
  }
}

async function openConversation(id, updateRoute = true) {
  if (!connected) return;
  const requestId = ++conversationRequestId;
  try {
    const response = await fetch(`/api/genie/conversations/${encodeURIComponent(id)}`, {
      headers: { authorization: `Bearer ${currentToken}` },
    });
    const payload = await readJson(response);
    if (!response.ok) throw new ApiError(errorFromPayload(payload, "Could not open conversation"), response.status);
    if (requestId !== conversationRequestId || !connected) return;
    activeConversationId = payload.conversation.id;
    history = (payload.messages ?? []).map((message) => ({ role: message.role, content: message.content }));
    renderStoredMessages(payload.messages ?? []);
    setView("genie", updateRoute);
    renderConversations();
    elements.messageInput?.focus();
  } catch (error) {
    if (elements.conversationStatus) elements.conversationStatus.textContent = errorMessage(error);
  }
}

async function renameConversation(conversation) {
  const title = window.prompt("Rename this conversation", conversation.title);
  if (title === null || !title.trim()) return;
  try {
    const response = await fetch(`/api/genie/conversations/${encodeURIComponent(conversation.id)}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${currentToken}`, "content-type": "application/json" },
      body: JSON.stringify({ title: title.trim() }),
    });
    const payload = await readJson(response);
    if (!response.ok) throw new ApiError(errorFromPayload(payload, "Could not rename conversation"), response.status);
    await loadConversations();
  } catch (error) {
    if (elements.conversationStatus) elements.conversationStatus.textContent = errorMessage(error);
  }
}

async function removeConversation(conversation) {
  if (!window.confirm(`Delete “${conversation.title}”? This cannot be undone.`)) return;
  try {
    const response = await fetch(`/api/genie/conversations/${encodeURIComponent(conversation.id)}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${currentToken}` },
    });
    if (!response.ok) {
      const payload = await readJson(response);
      throw new ApiError(errorFromPayload(payload, "Could not delete conversation"), response.status);
    }
    if (activeConversationId === conversation.id) {
      activeConversationId = "";
      history = [];
      resetMessages();
      showWelcome();
      window.history.replaceState({}, "", "/app/genie");
    }
    await loadConversations();
  } catch (error) {
    if (elements.conversationStatus) elements.conversationStatus.textContent = errorMessage(error);
  }
}

function showSessionEnded() {
  clearSession(SESSION_ENDED_MESSAGE);
}

function stopTrackStream() {
  trackStreamToken += 1;
  if (trackStreamController) {
    try {
      trackStreamController.abort();
    } catch {
      // Stream cancellation is best effort.
    }
    trackStreamController = null;
  }
  trackStreamActive = false;
}

function stopTrackPolling() {
  if (trackTimer !== null) {
    clearTimeout(trackTimer);
    trackTimer = null;
  }
  stopTrackStream();
}

function closeCartDrawer() {
  if (!hasFullUi || !elements.cartDrawer) {
    return;
  }
  cartIsOpen = false;
  safeToggleClass(elements.cartDrawer, "is-open", false);
  safeSetAttribute(elements.cartDrawer, "aria-hidden", "true");
  netHidden(elements.cartBackdrop, true);
  safeSetAttribute(elements.cartButton, "aria-expanded", "false");
  safeToggleClass(document.body, "cart-open", false);
  if (
    lastCartFocus &&
    typeof lastCartFocus.focus === "function" &&
    lastCartFocus.isConnected !== false
  ) {
    lastCartFocus.focus();
  }
  lastCartFocus = null;
}

function stopVoiceInput() {
  if (voiceRecognition && typeof voiceRecognition.stop === "function") {
    try {
      voiceRecognition.stop();
    } catch {
      voiceRecognition = null;
    }
  }
  voiceRecognition = null;
  voiceListening = false;
  updateMicButton();
}

function updateMicButton() {
  if (!elements.micButton) {
    return;
  }
  safeSetAttribute(
    elements.micButton,
    "aria-pressed",
    voiceListening ? "true" : "false",
  );
  safeSetAttribute(
    elements.micButton,
    "aria-label",
    voiceListening ? "Stop voice input" : "Start voice input",
  );
  safeToggleClass(elements.micButton, "is-listening", voiceListening);
}

function clearSession(message) {
  if (
    hasFullUi &&
    typeof window !== "undefined" &&
    window.location?.pathname.startsWith("/app") &&
    window.history
  ) {
    sessionStorage.setItem("twiggy_genie_return_to", window.location.pathname);
    window.history.replaceState({}, "", "/");
  }
  stopTrackPolling();
  stopVoiceInput();
  if (speechSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Speech cancellation is best effort.
    }
  }
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(ORDER_KEY);
  currentToken = "";
  connected = false;
  busy = false;
  history = [];
  currentProfile = null;
  currentCart = { restaurantId: null, items: [], total: 0 };
  cartItemCount = 0;
  cartBusy = false;
  profileSaving = false;
  trackBusy = false;
  trackedOrderId = "";
  lastChatMessage = "";
  activeRestaurant = null;
  activeDishes = [];
  restaurantRequestId += 1;
  menuRequestId += 1;
  trackRequestId += 1;
  historyRequestId += 1;
  menuCache.clear();
  restaurantNameById.clear();

  renderProfile(null);
  renderCart(null);
  renderOrderHistory([]);
  resetMessages();
  renderTrace([]);
  setCartStatus("");
  setChatStatus("Start demo or connect a token to chat.");
  if (elements.genieContext) {
    elements.genieContext.textContent = "";
  }
  setAuthStatus(message || "Start a demo or connect with your token.");

  if (hasFullUi) {
    setChatRetryVisible(false);
    setRestaurantStatus("Start demo or connect a token to discover restaurants.");
    setMenuStatus("");
    setProfileStatus("");
    setProfileViewStatus(
      "Start demo or connect a token to view and edit your profile.",
    );
    setTrackStatus("");
    closeCartDrawer();
    closeMenuView();
    netHidden(elements.restaurantLoading, true);
    netHidden(elements.restaurantEmpty, true);
    netHidden(elements.restaurantError, true);
    netHidden(elements.menuLoading, true);
    netHidden(elements.menuError, true);
    netHidden(elements.trackContent, true);
    netHidden(elements.trackError, true);
    netHidden(elements.profileRetry, true);
    if (elements.restaurantGrid) {
      elements.restaurantGrid.replaceChildren();
    }
    if (elements.menuDishes) {
      elements.menuDishes.replaceChildren();
    }
    if (elements.restaurantSummary) {
      elements.restaurantSummary.textContent = "";
    }
    if (elements.trackOrderId) {
      elements.trackOrderId.value = "";
    }
    if (elements.searchInput) {
      elements.searchInput.value = "";
    }
    if (elements.profileBudgetInput) {
      elements.profileBudgetInput.value = "";
    }
    setView("discover");
  }

  syncControls();
}

function showWelcome() {
  resetMessages();
  appendMessage(
    "assistant",
    "Hi! Tell me what you would like to eat. I can search restaurants, check menus, build your cart, and preview an order before you confirm.",
  );
}

async function loadRestaurants() {
  if (!hasFullUi) {
    return;
  }
  if (!connected) {
    setRestaurantStatus(
      "Start demo or connect a token to discover restaurants.",
    );
    elements.restaurantGrid.replaceChildren();
    netHidden(elements.restaurantLoading, true);
    netHidden(elements.restaurantEmpty, true);
    netHidden(elements.restaurantError, true);
    netStatus(elements.restaurantSummary, "");
    return;
  }

  const requestId = (restaurantRequestId += 1);
  activeRestaurant = null;
  activeDishes = [];
  closeMenuView();
  netHidden(elements.restaurantSection, false);
  netHidden(elements.menuSection, true);
  netHidden(elements.restaurantError, true);
  netHidden(elements.restaurantEmpty, true);
  netHidden(elements.restaurantLoading, false);
  elements.restaurantGrid.replaceChildren();
  setRestaurantStatus("Loading restaurants...");
  netStatus(elements.restaurantSummary, "");

  try {
    const params = buildRestaurantQuery();
    const response = await fetch(`/api/restaurants?${params.toString()}`, {
      headers: { authorization: `Bearer ${currentToken}` },
    });
    const payload = await readJson(response);
    if (requestId !== restaurantRequestId) {
      return;
    }
    if (!response.ok) {
      if (response.status === 401) {
        clearSession(SESSION_ENDED_MESSAGE);
        return;
      }
      throw new ApiError(
        errorFromPayload(payload, "Could not load restaurants"),
        response.status,
      );
    }

    let list =
      payload && Array.isArray(payload.restaurants)
        ? payload.restaurants.filter((item) => item && typeof item === "object")
        : [];
    restaurantById = new Map(list.map((restaurant) => [restaurant.id, restaurant]));

    const selectedDiet = selectedDietFilter();
    if (selectedDiet !== "all" && list.length > 0) {
      setRestaurantStatus(
        `Checking ${DIET_HEADLINE_LABELS[selectedDiet] || selectedDiet} menus for ${list.length} restaurants...`,
      );
      list = await filterByDiet(list, selectedDiet, requestId);
      if (requestId !== restaurantRequestId || !connected) {
        return;
      }
    }

    if (requestId !== restaurantRequestId || !connected) {
      return;
    }

    renderRestaurantList(list);
    netHidden(elements.restaurantEmpty, list.length > 0);
    netHidden(elements.restaurantError, true);
    netStatus(
      elements.restaurantSummary,
      list.length === 0
        ? "0 restaurants"
        : `${list.length} ${list.length === 1 ? "restaurant" : "restaurants"}${
            selectedDiet !== "all"
              ? ` · ${DIET_HEADLINE_LABELS[selectedDiet] || selectedDiet}`
              : ""
          }`,
    );
    setRestaurantStatus(
      list.length === 0
        ? "No restaurants found. Try clearing filters or choosing another city."
        : "",
    );
  } catch (error) {
    if (requestId !== restaurantRequestId) {
      return;
    }
    if (error instanceof ApiError && error.status === 401) {
      clearSession(SESSION_ENDED_MESSAGE);
      return;
    }
    netStatus(elements.restaurantSummary, "");
    setRestaurantStatus("");
    netHidden(elements.restaurantEmpty, true);
    netStatus(
      elements.restaurantErrorText,
      errorMessage(error),
    );
    netHidden(elements.restaurantError, false);
    elements.restaurantGrid.replaceChildren();
  } finally {
    if (requestId === restaurantRequestId) {
      netHidden(elements.restaurantLoading, true);
    }
  }
}

function buildRestaurantQuery() {
  const params = new URLSearchParams();
  const q = elements.searchInput ? elements.searchInput.value.trim() : "";
  if (q) {
    params.set("q", q);
  }
  if (activeCuisine) {
    params.set("cuisine", activeCuisine);
  }
  const city =
    (elements.citySelect && elements.citySelect.value) ||
    (currentProfile && currentProfile.city) ||
    "";
  if (city) {
    params.set("city", city);
  }
  if (elements.filterPrice && elements.filterPrice.value) {
    params.set("priceBand", elements.filterPrice.value);
  }
  if (elements.filterRating && elements.filterRating.value) {
    params.set("minRating", elements.filterRating.value);
  }
  if (elements.filterEta && elements.filterEta.value) {
    params.set("maxEta", elements.filterEta.value);
  }
  if (elements.filterOpen && elements.filterOpen.checked) {
    params.set("openOnly", "true");
  }
  params.set("limit", "50");
  return params;
}

function selectedDietFilter() {
  if (!elements.filtersForm) {
    return "all";
  }
  const checked = elements.filtersForm.querySelector(
    'input[name="dietFilter"]:checked',
  );
  return checked && typeof checked.value === "string" ? checked.value : "all";
}

function menuMatchesDiet(dishes, diet) {
  const list = Array.isArray(dishes) ? dishes : [];
  if (diet === "veg") {
    return list.some((dish) => dish && dish.diet === "veg");
  }
  if (diet === "nonveg") {
    return list.some((dish) => dish && dish.diet === "nonveg");
  }
  if (diet === "jain") {
    return list.some(
      (dish) =>
        dish && dish.diet === "veg" && dish.jainFriendly === true,
    );
  }
  if (diet === "egg") {
    return list.some((dish) => dish && dish.diet === "egg");
  }
  return true;
}

async function restaurantMatchesDiet(restaurant, diet) {
  try {
    const payload = await getMenuPayload(restaurant.id);
    return menuMatchesDiet(payload ? payload.dishes : [], diet);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      clearSession(SESSION_ENDED_MESSAGE);
      return false;
    }
    return false;
  }
}

async function filterByDiet(list, diet, requestId) {
  const results = new Array(list.length).fill(false);
  let cursor = 0;
  const workerCount = Math.min(6, list.length);
  const workers = [];
  for (let worker = 0; worker < workerCount; worker += 1) {
    workers.push(
      (async () => {
        while (connected && requestId === restaurantRequestId) {
          const index = cursor;
          cursor += 1;
          if (index >= list.length) {
            return;
          }
          results[index] = await restaurantMatchesDiet(list[index], diet);
        }
      })(),
    );
  }
  await Promise.all(workers);
  return list.filter((_, index) => results[index]);
}

function renderCuisineChips() {
  if (!hasFullUi || !elements.cuisineChips) {
    return;
  }
  elements.cuisineChips.replaceChildren();
  for (const cuisine of CUISINES) {
    const button = makeNode(
      "button",
      `cuisine-chip${activeCuisine === cuisine ? " is-active" : ""}`,
    );
    button.type = "button";
    safeSetAttribute(
      button,
      "aria-pressed",
      activeCuisine === cuisine ? "true" : "false",
    );
    const dot = makeNode("span", "cuisine-chip-dot");
    dot.setAttribute("aria-hidden", "true");
    const label = makeNode("span", "", cuisine);
    button.append(dot, label);
    on(button, "click", () => {
      activeCuisine = activeCuisine === cuisine ? "" : cuisine;
      renderCuisineChips();
      if (connected) {
        void loadRestaurants();
      }
    });
    elements.cuisineChips.append(button);
  }
  netHidden(elements.clearCuisine, !activeCuisine);
}

function renderRestaurantList(list) {
  elements.restaurantGrid.replaceChildren();
  for (const restaurant of list) {
    const id = typeof restaurant.id === "string" ? restaurant.id : "";
    const name =
      typeof restaurant.name === "string" ? restaurant.name : "Restaurant";
    if (id) {
      restaurantNameById.set(id, name);
    }
    const article = makeNode("article", "restaurant-card");
    const art = makeNode("span", "restaurant-art");
    art.dataset.cuisine = CUISINE_ART_THEME[restaurant.cuisine] || "default";
    art.setAttribute("aria-hidden", "true");
    const top = makeNode("div", "restaurant-card-top");
    const titleWrap = makeNode("div");
    const title = makeNode("h3", "", name);
    const tags = makeNode("div", "restaurant-tags");
    if (typeof restaurant.cuisine === "string") {
      tags.append(makeNode("span", "", restaurant.cuisine));
    }
    if (typeof restaurant.city === "string") {
      tags.append(makeNode("span", "", `· ${restaurant.city}`));
    }
    titleWrap.append(title, tags);

    const isOpen = restaurant.isOpen === true;
    const openPill = makeNode(
      "span",
      `pill ${isOpen ? "is-open" : "is-closed"}`,
      isOpen ? "Open now" : "Closed",
    );
    top.append(titleWrap, openPill);
    article.append(art, top);

    if (typeof restaurant.description === "string") {
      article.append(
        makeNode(
          "p",
          "restaurant-card-description",
          restaurant.description,
        ),
      );
    }

    const metaRow = makeNode("div", "restaurant-meta-row");
    metaRow.append(
      makeNode("span", "", `Rating ${formatRating(restaurant.rating)}`),
      makeNode("span", "", `ETA ${restaurant.etaMinutes ?? "—"} min`),
      makeNode("span", "", `${formatDistance(restaurant.distanceKm)} away`),
      makeNode("span", "", `Price band ${restaurant.priceBand ?? "—"}`),
    );
    article.append(metaRow);

    const button = makeNode("button", "button secondary", "View menu");
    button.type = "button";
    on(button, "click", () => {
      void openRestaurant(restaurant);
    });
    article.append(button);
    elements.restaurantGrid.append(article);
  }
}

function closeMenuView() {
  if (!hasFullUi) {
    return;
  }
  activeRestaurant = null;
  activeDishes = [];
  netHidden(elements.menuSection, true);
  netHidden(elements.restaurantSection, false);
  netHidden(elements.menuLoading, true);
  netHidden(elements.menuError, true);
  setMenuStatus("");
}

async function openRestaurant(restaurant, updateRoute = true) {
  if (!hasFullUi || !connected || !restaurant) {
    return;
  }
  if (updateRoute) {
    const path = `/app/restaurants/${encodeURIComponent(restaurant.id)}`;
    if (window.location && window.history && window.location.pathname !== path) window.history.pushState({}, "", path);
  }
  activeRestaurant = restaurant;
  activeDishes = [];
  netHidden(elements.restaurantSection, true);
  netHidden(elements.menuSection, false);
  netHidden(elements.menuError, true);
  netHidden(elements.menuLoading, true);
  netStatus(elements.menuTitle, restaurant.name || "Restaurant menu");
  netStatus(
    elements.menuMeta,
    [restaurant.cuisine, restaurant.city].filter(Boolean).join(" · "),
  );
  netStatus(elements.menuDescription, restaurant.description || "");
  if (elements.menuBadges) {
    elements.menuBadges.replaceChildren();
  }
  setMenuStatus("Loading menu...");
  if (typeof elements.menuSection.scrollIntoView === "function") {
    elements.menuSection.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  }
  await loadMenu(restaurant, false);
}

async function loadMenu(restaurant, force) {
  if (!hasFullUi || !connected || !restaurant) {
    return;
  }
  activeRestaurant = restaurant;
  const requestId = (menuRequestId += 1);
  netHidden(elements.menuError, true);
  netHidden(elements.menuLoading, false);
  netStatus(elements.menuStatus, "Loading menu...");
  elements.menuDishes.replaceChildren();

  let payload = !force ? getCachedMenuPayload(restaurant.id) : null;
  if (payload) {
    renderMenuData(payload);
    return;
  }

  try {
    payload = await getMenuPayload(restaurant.id, force);
    if (requestId !== menuRequestId) {
      return;
    }
    renderMenuData(payload);
  } catch (error) {
    if (requestId !== menuRequestId) {
      return;
    }
    if (error instanceof ApiError && error.status === 401) {
      clearSession(SESSION_ENDED_MESSAGE);
      return;
    }
    setMenuStatus("");
    netStatus(elements.menuErrorText, errorMessage(error));
    netHidden(elements.menuError, false);
  } finally {
    if (requestId === menuRequestId) {
      netHidden(elements.menuLoading, true);
    }
  }
}

function renderMenuData(payload) {
  const restaurant =
    payload && payload.restaurant && typeof payload.restaurant === "object"
      ? payload.restaurant
      : activeRestaurant;
  if (restaurant) {
    activeRestaurant = { ...(activeRestaurant || {}), ...restaurant };
  }
  activeDishes =
    payload && Array.isArray(payload.dishes)
      ? payload.dishes.filter((dish) => dish && typeof dish === "object")
      : [];

  const current = activeRestaurant || {};
  netStatus(elements.menuTitle, current.name || "Restaurant menu");
  netStatus(
    elements.menuMeta,
    [current.cuisine, current.city].filter(Boolean).join(" · "),
  );
  netStatus(elements.menuDescription, current.description || "");
  if (elements.menuBadges) {
    elements.menuBadges.replaceChildren();
    if (typeof current.etaMinutes === "number") {
      elements.menuBadges.append(
        makeNode("span", "pill", `ETA ${current.etaMinutes} min`),
      );
    }
    if (typeof current.isOpen === "boolean") {
      elements.menuBadges.append(
        makeNode(
          "span",
          `pill ${current.isOpen ? "is-open" : "is-closed"}`,
          current.isOpen ? "Open now" : "Closed",
        ),
      );
    }
    if (typeof current.rating === "number") {
      elements.menuBadges.append(
        makeNode("span", "pill", `Rating ${formatRating(current.rating)}`),
      );
    }
  }
  setMenuStatus("");
  netHidden(elements.menuError, true);
  netHidden(elements.menuLoading, true);
  renderMenuDishes();
}

function allowedDietsForProfile(profileDiet) {
  if (profileDiet === "nonveg") return ["veg", "egg", "nonveg"];
  if (profileDiet === "eggetarian") return ["veg", "egg"];
  return ["veg"];
}

function dishBlockReason(dish, restaurant) {
  if (!currentProfile) {
    return "profile unavailable";
  }
  if (
    currentCart.restaurantId &&
    restaurant &&
    restaurant.id &&
    currentCart.restaurantId !== restaurant.id
  ) {
    return "cart already has items from another restaurant";
  }
  if (
    !allowedDietsForProfile(currentProfile.diet).includes(dish.diet)
  ) {
    return `dish not allowed: ${currentProfile.diet} profile cannot order ${dish.diet} dish`;
  }
  if (currentProfile.diet === "jain" && dish.jainFriendly === false) {
    return "dish not allowed: dish is not Jain-friendly";
  }
  const dishAllergens = Array.isArray(dish.allergens)
    ? dish.allergens.filter((item) => typeof item === "string")
    : [];
  const conflicts = (Array.isArray(currentProfile.allergens)
    ? currentProfile.allergens
    : []
  )
    .filter((allergen) => dishAllergens.includes(allergen))
    .sort();
  if (conflicts[0] !== undefined) {
    return `dish not allowed: dish contains ${conflicts[0]}`;
  }
  if (restaurant && restaurant.isOpen === false) {
    return "restaurant closed";
  }
  const existing = currentCart.items.find((item) => item.dishId === dish.id);
  const existingQuantity =
    existing && typeof existing.quantity === "number" ? existing.quantity : 0;
  if (existingQuantity >= MAX_QUANTITY) {
    return "quantity: must be at most 10";
  }
  return "";
}

function renderMenuDishes() {
  if (!hasFullUi || !elements.menuDishes) {
    return;
  }
  elements.menuDishes.replaceChildren();
  if (activeDishes.length === 0) {
    const empty = makeNode(
      "li",
      "state-card",
      "No dishes are available for this restaurant.",
    );
    elements.menuDishes.append(empty);
    return;
  }

  for (const dish of activeDishes) {
    const reason = dishBlockReason(dish, activeRestaurant);
    const card = makeNode(
      "li",
      `dish-card${reason ? " is-blocked" : ""}`,
    );
    const art = makeNode("span", "dish-art");
    art.dataset.cuisine = CUISINE_ART_THEME[activeRestaurant?.cuisine] || "default";
    art.setAttribute("aria-hidden", "true");
    const copy = makeNode("div", "dish-card-copy");
    const top = makeNode("div", "dish-topline");
    const title = makeNode(
      "h3",
      "",
      typeof dish.name === "string" ? dish.name : "Dish",
    );
    const price = makeNode("span", "dish-price", formatRupees(dish.price));
    top.append(title, price);
    copy.append(top);

    const tags = makeNode("div", "dish-tags");
    tags.append(
      makeNode("span", "pill", DIET_LABELS[dish.diet] || dish.diet || "—"),
    );
    tags.append(
      makeNode(
        "span",
        "pill",
        dish.jainFriendly === true ? "Jain-friendly" : "Not Jain-friendly",
      ),
    );
    copy.append(tags);

    const spice =
      typeof dish.spiceLevel === "number" ? `${dish.spiceLevel}/5` : "—";
    const prep =
      typeof dish.prepMinutes === "number"
        ? `${dish.prepMinutes} min`
        : "—";
    copy.append(
      makeNode(
        "p",
        "dish-meta",
        `Spice ${spice} · Prep ${prep} · Rating ${formatRating(dish.rating)} · Allergens: ${formatAllergenList(dish.allergens)}`,
      ),
    );

    if (reason) {
      copy.append(makeNode("p", "dish-blocked-reason", reason));
    }

    const button = makeNode(
      "button",
      "button primary",
      reason ? "Unavailable" : "Add to cart",
    );
    button.type = "button";
    button.disabled = Boolean(reason) || cartBusy || busy || !connected;
    if (reason) {
      button.title = reason;
    }
    if (!reason) {
      on(button, "click", () => {
        void addDishToCart(dish);
      });
    }
    copy.append(button);
    card.append(art, copy);
    elements.menuDishes.append(card);
  }
}

async function addDishToCart(dish) {
  if (
    !hasFullUi ||
    !connected ||
    !dish ||
    typeof dish.id !== "string" ||
    cartBusy ||
    busy
  ) {
    return;
  }
  cartBusy = true;
  syncControls();
  renderMenuDishes();
  const dishName = typeof dish.name === "string" ? dish.name : "Item";
  setMenuStatus(`Adding ${dishName}...`);
  try {
    const response = await fetch("/api/cart/items", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${currentToken}`,
      },
      body: JSON.stringify({ dishId: dish.id, quantity: 1 }),
    });
    const payload = await readJson(response);
    if (!response.ok) {
      if (response.status === 401) {
        clearSession(SESSION_ENDED_MESSAGE);
        return;
      }
      throw new ApiError(
        errorFromPayload(payload, "Could not add item to cart"),
        response.status,
      );
    }
    renderCart(payload);
    setCartStatus("Added to cart.");
    setMenuStatus(`${dishName} added to cart.`);
    showGlobalStatus(`${dishName} added to cart.`);
  } catch (error) {
    const text = errorMessage(error);
    setCartStatus(text);
    setMenuStatus(text);
    showGlobalStatus(text);
  } finally {
    cartBusy = false;
    syncControls();
    if (activeRestaurant) {
      renderMenuDishes();
    }
  }
}

async function updateCartItem(dishId, quantity) {
  if (
    !hasFullUi ||
    !connected ||
    typeof dishId !== "string" ||
    cartBusy ||
    busy
  ) {
    return;
  }
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY) {
    setCartStatus("Quantity must be between 0 and 10.");
    return;
  }
  cartBusy = true;
  syncControls();
  setCartStatus(quantity === 0 ? "Removing item..." : "Updating cart...");
  try {
    const response = await fetch(
      `/api/cart/items/${encodeURIComponent(dishId)}`,
      {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${currentToken}`,
        },
        body: JSON.stringify({ quantity }),
      },
    );
    const payload = await readJson(response);
    if (!response.ok) {
      if (response.status === 401) {
        clearSession(SESSION_ENDED_MESSAGE);
        return;
      }
      throw new ApiError(
        errorFromPayload(payload, "Could not update cart"),
        response.status,
      );
    }
    renderCart(payload);
    setCartStatus(quantity === 0 ? "Item removed." : "Cart updated.");
    showGlobalStatus(quantity === 0 ? "Item removed." : "Cart updated.");
  } catch (error) {
    const text = errorMessage(error);
    setCartStatus(text);
    showGlobalStatus(text);
  } finally {
    cartBusy = false;
    syncControls();
    renderCart(currentCart);
    if (activeRestaurant) {
      renderMenuDishes();
    }
  }
}

async function clearCart() {
  if (!hasFullUi || !connected || cartBusy || busy) {
    return;
  }
  cartBusy = true;
  syncControls();
  setCartStatus("Clearing cart...");
  try {
    const response = await fetch("/api/cart", {
      method: "DELETE",
      headers: { authorization: `Bearer ${currentToken}` },
    });
    const payload = await readJson(response);
    if (!response.ok) {
      if (response.status === 401) {
        clearSession(SESSION_ENDED_MESSAGE);
        return;
      }
      throw new ApiError(
        errorFromPayload(payload, "Could not clear cart"),
        response.status,
      );
    }
    renderCart(payload);
    setCartStatus("Cart cleared.");
    showGlobalStatus("Cart cleared.");
  } catch (error) {
    setCartStatus(errorMessage(error));
  } finally {
    cartBusy = false;
    syncControls();
    renderCart(currentCart);
    if (activeRestaurant) {
      renderMenuDishes();
    }
  }
}

function openCartDrawer() {
  if (!hasFullUi || !elements.cartDrawer) {
    return;
  }
  lastCartFocus = document.activeElement;
  cartIsOpen = true;
  safeToggleClass(elements.cartDrawer, "is-open", true);
  safeSetAttribute(elements.cartDrawer, "aria-hidden", "false");
  netHidden(elements.cartBackdrop, false);
  safeSetAttribute(elements.cartButton, "aria-expanded", "true");
  safeToggleClass(document.body, "cart-open", true);
  if (elements.cartClose && typeof elements.cartClose.focus === "function") {
    elements.cartClose.focus();
  }
}

async function reloadProfile() {
  if (!hasFullUi || !connected || profileSaving || !currentToken) {
    return;
  }
  profileSaving = true;
  syncControls();
  setProfileStatus("Reloading profile...");
  netHidden(elements.profileRetry, true);
  try {
    const profile = await fetchProfile(currentToken);
    if (!connected) {
      return;
    }
    currentProfile = profile;
    renderProfile(profile);
    setProfileStatus("Profile loaded.");
    setProfileViewStatus("Profile loaded.");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      clearSession(SESSION_ENDED_MESSAGE);
      return;
    }
    setProfileStatus(errorMessage(error));
    netHidden(elements.profileRetry, false);
  } finally {
    profileSaving = false;
    syncControls();
  }
}

async function handleProfileSubmit(event) {
  event.preventDefault();
  if (!hasFullUi || !connected || profileSaving || busy) {
    return;
  }
  const diet = elements.profileDietSelect.value;
  const city = elements.profileCitySelect.value;
  const address = elements.profileAddressInput?.value.trim() ?? "";
  const budgetText = elements.profileBudgetInput.value.trim();
  const budget = Number(budgetText);
  if (!DIET_LABELS[diet]) {
    setProfileStatus("Choose a valid diet.");
    return;
  }
  if (!CITIES.includes(city)) {
    setProfileStatus("Choose a valid city.");
    return;
  }
  if (address.length < 5 || address.length > 200) {
    setProfileStatus("Enter a delivery address between 5 and 200 characters.");
    return;
  }
  if (
    budgetText === "" ||
    !Number.isInteger(budget) ||
    budget < 1 ||
    budget > 100000
  ) {
    setProfileStatus("Budget must be a whole number between 1 and 100000.");
    return;
  }
  const allergens = Array.from(
    elements.profileAllergensOptions.querySelectorAll(
      'input[type="checkbox"]:checked',
    ),
  )
    .map((checkbox) => checkbox.value)
    .filter((value) => ALLERGENS.includes(value));

  const previousCity = currentProfile ? currentProfile.city : "";
  profileSaving = true;
  syncControls();
  setProfileStatus("Saving profile...");
  setProfileViewStatus("Saving profile...");
  try {
    const response = await fetch("/api/profile", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${currentToken}`,
      },
      body: JSON.stringify({ address, diet, city, budget, allergens }),
    });
    const payload = await readJson(response);
    if (!response.ok) {
      if (response.status === 401) {
        clearSession(SESSION_ENDED_MESSAGE);
        return;
      }
      throw new ApiError(
        errorFromPayload(payload, "Could not save profile"),
        response.status,
      );
    }
    currentProfile = payload;
    renderProfile(payload);
    setProfileStatus("Profile saved.");
    setProfileViewStatus("Profile saved.");
    netHidden(elements.profileRetry, true);
    showGlobalStatus("Profile saved.");
    resetCartPreview();
    if (elements.citySelect && CITIES.includes(payload.city)) {
      elements.citySelect.value = payload.city;
    }
    if (activeRestaurant) {
      renderMenuDishes();
    }
    if (
      typeof payload.city === "string" &&
      payload.city !== previousCity &&
      connected
    ) {
      void loadRestaurants();
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      clearSession(SESSION_ENDED_MESSAGE);
      return;
    }
    const text = errorMessage(error);
    setProfileStatus(text);
    setProfileViewStatus(text);
    netHidden(elements.profileRetry, false);
  } finally {
    profileSaving = false;
    syncControls();
  }
}

function stopTrackPollingIfLeaving(view) {
  if (view !== "track") {
    stopTrackPolling();
  }
}

function scheduleTrackPoll() {
  if (trackTimer !== null) {
    clearTimeout(trackTimer);
    trackTimer = null;
  }
  if (
    !hasFullUi ||
    !connected ||
    !trackedOrderId ||
    trackStreamActive ||
    document.body.dataset.view !== "track"
  ) {
    return;
  }
  trackTimer = setTimeout(() => {
    trackTimer = null;
    void loadTrackedOrder(false);
  }, TRACK_POLL_MS);
}

function renderTrackedOrder(order) {
  if (!hasFullUi || !order || typeof order !== "object") {
    return;
  }
  const status =
    typeof order.status === "string" ? order.status : "PLACED";
  const statusText = ORDER_STATUS_LABELS[status] || status;
  const orderId = typeof order.id === "string" ? order.id : trackedOrderId;
  netStatus(elements.trackOrderIdLabel, orderId || "Order");
  if (elements.trackStatusBadge) {
    elements.trackStatusBadge.textContent = statusText;
    elements.trackStatusBadge.className = `status-badge${
      status === "CANCELLED"
        ? " is-cancelled"
        : status === "DELIVERED"
          ? " is-delivered"
          : ""
    }`;
  }

  if (elements.trackTimeline) {
    elements.trackTimeline.replaceChildren();
    const steps =
      status === "CANCELLED" ? ["PLACED", "CANCELLED"] : ORDER_STEPS;
    const activeIndex =
      status === "CANCELLED" ? 1 : ORDER_STEPS.indexOf(status);
    steps.forEach((step, index) => {
      const isDone = status === "CANCELLED" ? true : index <= activeIndex;
      const isCurrent =
        status === "CANCELLED" ? index === 1 : index === activeIndex;
      const item = makeNode(
        "li",
        `timeline-step${isDone ? " is-done" : ""}${
          isCurrent ? " is-current" : ""
        }`,
        ORDER_STATUS_LABELS[step] || step,
      );
      if (isCurrent) {
        safeSetAttribute(item, "aria-current", "step");
      }
      elements.trackTimeline.append(item);
    });
  }

  if (elements.trackItems) {
    elements.trackItems.replaceChildren();
    const items = Array.isArray(order.items) ? order.items : [];
    if (items.length === 0) {
      elements.trackItems.append(makeNode("li", "", "No item details available."));
    } else {
      for (const item of items) {
        if (!item || typeof item !== "object") {
          continue;
        }
        const itemName =
          typeof item.name === "string" ? item.name : "Item";
        const quantity =
          typeof item.quantity === "number" ? item.quantity : 0;
        const lineTotal =
          typeof item.lineTotal === "number"
            ? formatRupees(item.lineTotal)
            : formatRupees(
                typeof item.price === "number"
                  ? item.price * quantity
                  : undefined,
              );
        elements.trackItems.append(
          makeNode("li", "", `${itemName} × ${quantity} — ${lineTotal}`),
        );
      }
    }
  }

  netStatus(elements.trackTotal, formatRupees(order.total));
  netStatus(
    elements.trackEta,
    typeof order.etaMinutes === "number"
      ? `${order.etaMinutes} min`
      : "—",
  );
  const restaurantName =
    typeof order.restaurantName === "string" && order.restaurantName
      ? order.restaurantName
      : typeof order.restaurantId === "string"
        ? restaurantNameById.get(order.restaurantId) || order.restaurantId
        : "—";
  netStatus(elements.trackRestaurant, restaurantName);
  netHidden(elements.trackContent, false);
  netHidden(elements.trackError, true);
}

function trackStatusMessage(status, live) {
  const label = ORDER_STATUS_LABELS[status] || status || "Updated";
  if (isTerminalOrderStatus(status)) {
    return `Order status: ${label}. This order is complete.`;
  }
  return live
    ? `Order status: ${label}. Live updates connected.`
    : `Order status: ${label}. Updates every 5 seconds.`;
}

function startTrackStream(orderId) {
  if (
    typeof fetch !== "function" ||
    typeof AbortController === "undefined" ||
    !orderId
  ) {
    return;
  }
  stopTrackStream();
  const token = trackStreamToken;
  const controller = new AbortController();
  trackStreamController = controller;

  const fallBackToPolling = () => {
    if (token !== trackStreamToken) {
      return;
    }
    if (trackStreamController === controller) {
      trackStreamController = null;
    }
    trackStreamActive = false;
    if (
      !connected ||
      trackedOrderId !== orderId ||
      document.body.dataset.view !== "track"
    ) {
      return;
    }
    const label =
      (elements.trackStatusBadge && elements.trackStatusBadge.textContent) ||
      "Updated";
    setTrackStatus(`Order status: ${label}. Updates every 5 seconds.`);
    scheduleTrackPoll();
  };

  void (async () => {
    try {
      const response = await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/stream`,
        {
          headers: {
            authorization: `Bearer ${currentToken}`,
            accept: "text/event-stream",
          },
          signal: controller.signal,
        },
      );
      if (
        token !== trackStreamToken ||
        !connected ||
        trackedOrderId !== orderId ||
        document.body.dataset.view !== "track"
      ) {
        return;
      }
      if (!response.ok) {
        if (response.status === 401) {
          clearSession(SESSION_ENDED_MESSAGE);
          return;
        }
        fallBackToPolling();
        return;
      }
      const contentType =
        response.headers && typeof response.headers.get === "function"
          ? response.headers.get("content-type") || ""
          : "";
      if (!contentType.toLowerCase().includes("text/event-stream")) {
        fallBackToPolling();
        return;
      }
      trackStreamActive = true;
      if (trackTimer !== null) {
        clearTimeout(trackTimer);
        trackTimer = null;
      }
      let latestStatus = "";
      await consumeSse(response, (event) => {
        if (
          token !== trackStreamToken ||
          !connected ||
          trackedOrderId !== orderId ||
          document.body.dataset.view !== "track"
        ) {
          return;
        }
        if (
          !event ||
          typeof event !== "object" ||
          (event.type !== "snapshot" && event.type !== "status") ||
          !event.order ||
          typeof event.order !== "object"
        ) {
          return;
        }
        renderTrackedOrder(event.order);
        latestStatus =
          typeof event.order.status === "string" ? event.order.status : "";
        setTrackStatus(trackStatusMessage(latestStatus, true));
      });
      if (token !== trackStreamToken) {
        return;
      }
      if (isTerminalOrderStatus(latestStatus)) {
        trackStreamController = null;
        trackStreamActive = false;
        return;
      }
      fallBackToPolling();
    } catch {
      fallBackToPolling();
    }
  })();
}

async function loadTrackedOrder(showLoading) {
  if (!hasFullUi || !connected || !trackedOrderId || trackBusy) {
    return;
  }
  const requestId = (trackRequestId += 1);
  trackBusy = true;
  syncControls();
  if (showLoading) {
    setTrackStatus("Loading order...");
  }
  netHidden(elements.trackError, true);
  let succeeded = false;
  let terminal = false;
  try {
    const response = await fetch(
      `/api/orders/${encodeURIComponent(trackedOrderId)}`,
      {
        headers: { authorization: `Bearer ${currentToken}` },
      },
    );
    const payload = await readJson(response);
    if (requestId !== trackRequestId || !connected) {
      return;
    }
    if (!response.ok) {
      if (response.status === 401) {
        clearSession(SESSION_ENDED_MESSAGE);
        return;
      }
      throw new ApiError(
        errorFromPayload(payload, "Could not load order"),
        response.status,
      );
    }
    renderTrackedOrder(payload);
    const status = typeof payload?.status === "string" ? payload.status : "";
    terminal = isTerminalOrderStatus(status);
    if (terminal) {
      stopTrackPolling();
    }
    setTrackStatus(trackStatusMessage(status, false));
    if (!terminal && showLoading) {
      startTrackStream(trackedOrderId);
    }
    succeeded = true;
  } catch (error) {
    if (requestId !== trackRequestId) {
      return;
    }
    if (error instanceof ApiError && error.status === 401) {
      clearSession(SESSION_ENDED_MESSAGE);
      return;
    }
    const text = errorMessage(error);
    setTrackStatus("");
    netStatus(elements.trackErrorText, text);
    netHidden(elements.trackError, false);
  } finally {
    if (requestId === trackRequestId) {
      trackBusy = false;
      syncControls();
      if (succeeded && connected && !terminal) {
        scheduleTrackPoll();
      }
    }
  }
}

function renderOrderHistory(orders) {
  if (!elements.historyList) {
    return;
  }
  elements.historyList.replaceChildren();
  if (!Array.isArray(orders) || orders.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "No orders yet. Place an order with Genie to see it here.";
    elements.historyList.append(empty);
    return;
  }
  for (const order of orders) {
    if (!order || typeof order !== "object" || typeof order.id !== "string") {
      continue;
    }
    const item = document.createElement("li");
    item.className = "history-item";
    const summary = document.createElement("div");
    summary.className = "history-summary";
    const title = makeNode(
      "strong",
      "history-order-id",
      order.id,
    );
    const status =
      typeof order.status === "string" && ORDER_STATUS_LABELS[order.status]
        ? ORDER_STATUS_LABELS[order.status]
        : "Placed";
    const meta = makeNode(
      "span",
      "history-meta",
      `${status} - ${formatRupees(order.total)} - ${order.items?.length ?? 0} item(s)`,
    );
    const placed = makeNode(
      "span",
      "history-date",
      typeof order.placedAt === "string" ? order.placedAt : "",
    );
    summary.append(title, meta, placed);
    const button = makeNode("button", "text-button", "Track");
    button.type = "button";
    safeSetAttribute(button, "aria-label", `Track order ${order.id}`);
    on(button, "click", () => {
      stopTrackPolling();
      trackedOrderId = order.id;
      sessionStorage.setItem(ORDER_KEY, order.id);
      if (elements.trackOrderId) {
        elements.trackOrderId.value = order.id;
      }
      void loadTrackedOrder(true);
    });
    item.append(summary, button);
    elements.historyList.append(item);
  }
}

async function loadOrderHistory() {
  if (!connected || !hasFullUi || !elements.historyList) {
    return;
  }
  const requestId = historyRequestId + 1;
  historyRequestId = requestId;
  if (elements.historyStatus) {
    elements.historyStatus.textContent = "Loading order history...";
  }
  try {
    const response = await fetch("/api/orders", {
      headers: { authorization: `Bearer ${currentToken}` },
    });
    const payload = await readJson(response);
    if (!response.ok) {
      throw new ApiError(
        errorFromPayload(payload, "Could not load order history"),
        response.status,
      );
    }
    if (requestId !== historyRequestId || !connected) {
      return;
    }
    const orders = Array.isArray(payload) ? payload : [];
    renderOrderHistory(orders);
    if (elements.historyStatus) {
      elements.historyStatus.textContent =
        orders.length === 0
          ? "No orders yet."
          : `${orders.length} ${orders.length === 1 ? "order" : "orders"} found.`;
    }
  } catch (error) {
    if (requestId !== historyRequestId) {
      return;
    }
    if (error instanceof ApiError && error.status === 401) {
      showSessionEnded();
      return;
    }
    if (elements.historyStatus) {
      elements.historyStatus.textContent = errorMessage(error);
    }
  }
}

async function handleTrackSubmit(event) {
  event.preventDefault();
  if (!hasFullUi || trackBusy) {
    return;
  }
  const value = elements.trackOrderId
    ? elements.trackOrderId.value.trim()
    : "";
  if (!value) {
    setTrackStatus("Enter an order ID to track.");
    return;
  }
  if (!connected) {
    setTrackStatus("Start demo or connect a token to track an order.");
    return;
  }
  stopTrackPolling();
  trackedOrderId = value;
  sessionStorage.setItem(ORDER_KEY, value);
  netHidden(elements.trackContent, true);
  await loadTrackedOrder(true);
}

function setView(view, syncRoute = true) {
  if (!hasFullUi) {
    return;
  }
  const allowed = ["discover", "genie", "cart", "track", "profile"];
  const target = allowed.includes(view) ? view : "discover";
  stopTrackPollingIfLeaving(target);
  document.body.dataset.view = target;

  const panels = document.querySelectorAll("[data-view-panel]");
  for (const panel of panels) {
    panel.hidden = panel.dataset.viewPanel !== target;
  }

  const geniePanel = document.getElementById("genie-panel");
  if (geniePanel) geniePanel.hidden = target !== "genie";

  const navButtons = document.querySelectorAll("[data-view-target]");
  for (const button of navButtons) {
    const active = button.dataset.viewTarget === target;
    safeToggleClass(button, "is-active", active);
    if (active) {
      safeSetAttribute(button, "aria-current", "page");
    } else if (typeof button.removeAttribute === "function") {
      button.removeAttribute("aria-current");
    }
  }

  if (target === "track") {
    if (connected) {
      void loadOrderHistory();
    }
    if (trackedOrderId && connected) {
      void loadTrackedOrder(true);
    } else if (!trackedOrderId) {
      setTrackStatus(
        connected
          ? "Enter an order ID to start tracking."
          : "Start demo or connect a token to track an order.",
      );
    }
  }
  if (target === "cart") {
    if (connected) {
      void refreshCart();
      if (window.innerWidth > 980 && !cartIsOpen) openCartDrawer();
    }
  }
  if (target === "genie" && connected) {
    void loadConversations();
  }
  if (target === "profile" && !connected) {
    setProfileViewStatus(
      "Start demo or connect a token to view and edit your profile.",
    );
  }
  if (syncRoute && window.location && window.history) {
    const path = navigationPath(target);
    if (window.location && window.history && window.location.pathname !== path) {
      window.history.pushState({}, "", path);
    }
  }
}

function resetDiscoveryFilters(includeSearch) {
  if (!hasFullUi) {
    return;
  }
  if (elements.filtersForm) {
    const all = elements.filtersForm.querySelector(
      'input[name="dietFilter"][value="all"]',
    );
    if (all) {
      all.checked = true;
    }
  }
  if (elements.filterPrice) {
    elements.filterPrice.value = "";
  }
  if (elements.filterRating) {
    elements.filterRating.value = "";
  }
  if (elements.filterEta) {
    elements.filterEta.value = "";
  }
  if (elements.filterOpen) {
    elements.filterOpen.checked = false;
  }
  if (includeSearch) {
    if (elements.searchInput) {
      elements.searchInput.value = "";
    }
    activeCuisine = "";
    renderCuisineChips();
  }
  if (connected) {
    void loadRestaurants();
  }
}

function setupVoiceInput() {
  if (!hasFullUi || !elements.micButton) {
    return;
  }
  const Recognition =
    globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  if (typeof Recognition !== "function") {
    elements.micButton.hidden = true;
    return;
  }
  elements.micButton.hidden = false;
  updateMicButton();
  on(elements.micButton, "click", () => {
    if (voiceListening && voiceRecognition) {
      intentionalVoiceStop = true;
      if (typeof voiceRecognition.stop === "function") {
        voiceRecognition.stop();
      }
      return;
    }
    if (!connected) {
      setChatStatus("Start demo or connect a token to chat.");
      return;
    }
    if (busy) {
      return;
    }
    try {
      const recognition = new Recognition();
      intentionalVoiceStop = false;
      voiceRecognition = recognition;
      voiceListening = true;
      updateMicButton();
      recognition.lang = currentProfile?.language === "hi-IN" ? "hi-IN" : "en-IN";
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      let finalTranscript = "";
      let interimTranscript = "";
      recognition.onresult = (event) => {
        const results = event && event.results ? event.results : [];
        interimTranscript = "";
        for (let index = event.resultIndex ?? 0; index < results.length; index += 1) {
          const result = results[index];
          const transcript = result?.[0]?.transcript;
          if (typeof transcript !== "string") continue;
          if (result.isFinal) finalTranscript += `${transcript} `;
          else interimTranscript += transcript;
        }
        const preview = `${finalTranscript}${interimTranscript}`.trim();
        if (preview) elements.messageInput.value = preview;
        if (interimTranscript) setChatStatus("Listening… review the transcript before sending.");
        else if (finalTranscript.trim()) setChatStatus("Voice input captured. Review and send.");
      };
      recognition.onerror = () => {
        voiceRecognition = null;
        voiceListening = false;
        updateMicButton();
        setChatStatus("Voice input was not available. Please type instead.");
      };
      recognition.onend = () => {
        voiceRecognition = null;
        voiceListening = false;
        updateMicButton();
        if (connected && finalTranscript.trim()) {
          elements.messageInput.value = finalTranscript.trim();
          elements.messageInput.focus();
          setChatStatus("Voice input captured. Review the transcript, edit if needed, then send.");
        } else if (connected && intentionalVoiceStop) {
          setChatStatus("Voice capture stopped. You can review or edit any captured words.");
        } else if (connected && chatStatusText().startsWith("Listening")) {
          setChatStatus("No speech was captured. Check microphone permission and try again.");
        }
        intentionalVoiceStop = false;
      };
      setChatStatus("Listening...");
      recognition.start();
    } catch {
      voiceRecognition = null;
      voiceListening = false;
      updateMicButton();
      setChatStatus("Voice input was not available. Please type instead.");
    }
  });
}

function chatStatusText() {
  return elements.chatStatus ? elements.chatStatus.textContent : "";
}

function buildAllergenOptions() {
  if (!hasFullUi || !elements.profileAllergensOptions) {
    return;
  }
  elements.profileAllergensOptions.replaceChildren();
  for (const allergen of ALLERGENS) {
    const label = makeNode("label", "allergen-option");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = "allergens";
    input.value = allergen;
    const text = makeNode(
      "span",
      "",
      ALLERGEN_LABELS[allergen] || allergen,
    );
    label.append(input, text);
    elements.profileAllergensOptions.append(label);
  }
}

function setupUi() {
  buildAllergenOptions();
  renderCuisineChips();
  setupVoiceInput();

  elements.citySelect.value = "Bengaluru";
  elements.profileCitySelect.value = "Bengaluru";
  setProfileViewStatus(
    "Start demo or connect a token to view and edit your profile.",
  );
  setTrackStatus("Enter an order ID to start tracking.");
  setRestaurantStatus(
    "Start demo or connect a token to discover restaurants.",
  );
  netHidden(elements.connectionCard, false);
  netHidden(elements.profileForm, true);
  netHidden(elements.profileRetry, true);
  netHidden(elements.chatErrorRetry, true);
  netHidden(elements.cartBackdrop, true);

  on(elements.newConversation, "click", () => void createConversation());
  on(elements.navLogin, "click", () => openPublicAuth("login"));
  on(elements.navSignup, "click", () => openPublicAuth("signup"));
  on(elements.conversationSearch, "input", () => {
    if (conversationSearchTimer !== null) clearTimeout(conversationSearchTimer);
    conversationSearchTimer = setTimeout(() => void loadConversations(), 180);
  });
  on(elements.cartPageOpen, "click", () => {
    openCartDrawer();
  });
  on(elements.cartPageGenie, "click", () => navigateTo("genie"));
  on(elements.cartPageDiscover, "click", () => navigateTo("discover"));

  const storedOrder = sessionStorage.getItem(ORDER_KEY);
  if (storedOrder) {
    elements.trackOrderId.value = storedOrder;
    trackedOrderId = storedOrder;
  }

  on(elements.searchForm, "submit", (event) => {
    event.preventDefault();
    if (!connected) {
      setView("discover");
      setRestaurantStatus(
        "Start demo or connect a token to search restaurants.",
      );
      if (elements.startDemo && typeof elements.startDemo.focus === "function") {
        elements.startDemo.focus();
      }
      return;
    }
    setView("discover");
    void loadRestaurants();
  });

  on(elements.citySelect, "change", () => {
    if (connected) {
      setView("discover");
      void loadRestaurants();
    } else {
      setRestaurantStatus(
        "Start demo or connect a token to discover restaurants.",
      );
    }
  });

  on(elements.filtersForm, "submit", (event) => {
    event.preventDefault();
    if (connected) {
      void loadRestaurants();
    }
  });
  on(elements.filtersForm, "change", () => {
    if (connected) {
      void loadRestaurants();
    }
  });
  on(elements.filtersClear, "click", () => {
    resetDiscoveryFilters(true);
  });
  on(elements.restaurantReset, "click", () => {
    resetDiscoveryFilters(true);
  });
  on(elements.restaurantRetry, "click", () => {
    void loadRestaurants();
  });
  on(elements.clearCuisine, "click", () => {
    activeCuisine = "";
    renderCuisineChips();
    if (connected) {
      void loadRestaurants();
    }
  });

  on(elements.menuBack, "click", () => {
    closeMenuView();
    if (elements.restaurantSection && typeof elements.restaurantSection.scrollIntoView === "function") {
      elements.restaurantSection.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    }
  });
  on(elements.menuRetry, "click", () => {
    if (activeRestaurant) {
      void loadMenu(activeRestaurant, true);
    }
  });

  on(elements.cartButton, "click", () => {
    if (cartIsOpen) {
      closeCartDrawer();
    } else {
      if (window.location?.pathname.startsWith("/app")) navigateTo("cart");
      openCartDrawer();
    }
  });
  on(elements.cartClose, "click", closeCartDrawer);
  on(elements.cartBackdrop, "click", closeCartDrawer);
  on(elements.cartClear, "click", () => {
    void clearCart();
  });
  on(elements.cartAskGenie, "click", () => {
    if (!connected || busy) {
      return;
    }
    closeCartDrawer();
    if (window.innerWidth <= 980) {
      setView("genie");
    }
    elements.messageInput.value = "Preview my order.";
    if (elements.chatForm) {
      elements.chatForm.requestSubmit();
    }
  });
  on(elements.cartPreviewAction, "click", () => {
    void previewCartOrder();
  });
  on(elements.cartConfirm, "click", () => {
    void confirmPreviewedOrder();
  });
  on(document, "keydown", (event) => {
    if (event.key === "Escape" && cartIsOpen) {
      closeCartDrawer();
    }
  });

  on(elements.profileForm, "submit", (event) => {
    void handleProfileSubmit(event);
  });
  on(elements.profileRetry, "click", () => {
    void reloadProfile();
  });

  on(elements.trackForm, "submit", (event) => {
    void handleTrackSubmit(event);
  });
  on(elements.trackRetry, "click", () => {
    if (trackedOrderId) {
      stopTrackPolling();
      void loadTrackedOrder(true);
    }
  });
  on(elements.historyRefresh, "click", () => {
    if (connected) {
      void loadOrderHistory();
    } else {
      setTrackStatus("Start demo or connect a token to view order history.");
    }
  });

  on(elements.heroTalkGenie, "click", () => {
    if (!connected) {
      setChatStatus("Start demo or connect a token to chat.");
      if (elements.startDemo && typeof elements.startDemo.scrollIntoView === "function") {
        elements.startDemo.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
      }
      if (elements.startDemo && typeof elements.startDemo.focus === "function") {
        elements.startDemo.focus();
      }
      return;
    }
    if (window.innerWidth <= 980) {
      setView("genie");
    }
    if (elements.messageInput && typeof elements.messageInput.focus === "function") {
      elements.messageInput.focus();
    }
  });
  on(elements.heroBrowse, "click", () => {
    setView("discover");
    if (elements.restaurantSection && typeof elements.restaurantSection.scrollIntoView === "function") {
      elements.restaurantSection.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    }
    if (!connected) {
      setRestaurantStatus(
        "Start demo or connect a token to discover restaurants.",
      );
    }
  });

  const navButtons = document.querySelectorAll("[data-view-target]");
  for (const button of navButtons) {
    on(button, "click", () => {
      const target = button.dataset.viewTarget;
      navigateTo(target);
      if (target === "genie" && connected && !busy) {
        if (elements.messageInput && typeof elements.messageInput.focus === "function") {
          elements.messageInput.focus();
        }
      }
      if (target === "discover" && activeRestaurant) {
        closeMenuView();
      }
    });
  }

  const promptButtons = document.querySelectorAll("[data-prompt]");
  for (const button of promptButtons) {
    on(button, "click", () => {
      const prompt = button.dataset.prompt || "";
      if (!connected) {
        setChatStatus("Start demo or connect a token to chat.");
        return;
      }
      if (busy) {
        return;
      }
      elements.messageInput.value = prompt;
      if (elements.chatForm) {
        elements.chatForm.requestSubmit();
      }
    });
  }

  const brand = document.querySelector(".brand");
  on(brand, "click", (event) => {
    event.preventDefault();
    navigateTo("discover");
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  });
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
  currentProfile = profile;
  lastChatMessage = "";
  renderProfile(profile);
  renderTrace([]);
  renderCart(null);
  showWelcome();
  setAuthStatus("Connected.");
  setChatStatus("Genie is ready.");
  await loadGenieContext(tokenValue);
  setCartStatus("");
  setChatRetryVisible(false);

  if (hasFullUi) {
    if (profile && CITIES.includes(profile.city)) {
      elements.citySelect.value = profile.city;
    }
    setProfileViewStatus("Profile loaded.");
    setProfileStatus("");
    syncProfileForm(profile);
  }

  syncControls();
  await refreshCart();
  if (hasFullUi && connected) {
    await loadRestaurants();
    await loadOrderHistory();
    await loadConversations();
  }
  const intended = sessionStorage.getItem("twiggy_genie_return_to");
  if (intended?.startsWith("/app") && typeof window !== "undefined" && window.history) {
    sessionStorage.removeItem("twiggy_genie_return_to");
    window.history.replaceState({}, "", intended);
    syncBrowserRoute();
  } else if (typeof window !== "undefined" && window.history && (window.location?.pathname === "/" || window.location?.pathname === "/guest")) {
    window.history.replaceState({}, "", "/app");
    syncBrowserRoute();
  }
  return true;
}

async function submitAuth(mode) {
  if (busy || !elements.authForm) {
    return;
  }
  const email =
    elements.authEmail && typeof elements.authEmail.value === "string"
      ? elements.authEmail.value.trim()
      : "";
  const password =
    elements.authPassword && typeof elements.authPassword.value === "string"
      ? elements.authPassword.value
      : "";
  const address =
    elements.authAddress && typeof elements.authAddress.value === "string"
      ? elements.authAddress.value.trim()
      : "";
  const city =
    elements.authCity && typeof elements.authCity.value === "string"
      ? elements.authCity.value
      : DEMO_PROFILE.city;
  const diet =
    elements.authDiet && typeof elements.authDiet.value === "string"
      ? elements.authDiet.value
      : DEMO_PROFILE.diet;
  const budget = Number(elements.authBudget?.value ?? DEMO_PROFILE.budget);
  if (!email || !password) {
    setAuthFormStatus("Enter your email and password.");
    return;
  }
  if (mode === "signup") {
    if (password.length < 8) {
      setAuthFormStatus("Password must be at least 8 characters.");
      return;
    }
    if (address.length < 5) {
      setAuthFormStatus("Enter a delivery address (at least 5 characters).");
      return;
    }
    if (!Number.isInteger(budget) || budget < 1 || budget > 100000) {
      setAuthFormStatus("Budget must be a whole number between 1 and 100000.");
      return;
    }
  }
  setBusy(true);
  setAuthStatus(mode === "signup" ? "Creating account..." : "Logging in...");
  setAuthFormStatus("");
  try {
    const body =
      mode === "signup"
        ? { email, password, address, city, diet, allergens: [], budget }
        : { email, password };
    const response = await fetch(
      mode === "signup" ? "/api/auth/signup" : "/api/auth/login",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    const payload = await readJson(response);
    if (!response.ok) {
      throw new ApiError(
        errorFromPayload(
          payload,
          mode === "signup"
            ? "Could not create account"
            : "Could not log in",
        ),
        response.status,
      );
    }
    if (!payload || typeof payload.token !== "string" || !payload.token) {
      throw new ApiError("Authentication response did not include a token", response.status);
    }
    const ok = await activateSession(payload.token);
    if (ok) {
      if (elements.authPassword) {
        elements.authPassword.value = "";
      }
      setAuthFormStatus(
        mode === "signup" ? "Account created and signed in." : "Logged in.",
      );
    }
  } catch (error) {
    const message = errorMessage(error);
    setAuthStatus(message);
    setAuthFormStatus(message);
  } finally {
    setBusy(false);
  }
}

function setAuthFormStatus(text) {
  if (elements.authFormStatus) {
    elements.authFormStatus.textContent = text;
  }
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

  if (hasFullUi && !activeConversationId) {
    try {
      const created = await fetch("/api/genie/conversations", {
        method: "POST",
        headers: { authorization: `Bearer ${currentToken}` },
      });
      const createdPayload = await readJson(created);
      if (!created.ok) throw new ApiError(errorFromPayload(createdPayload, "Could not save this conversation"), created.status);
      activeConversationId = createdPayload.conversation.id;
      if (typeof window !== "undefined" && window.history) {
        window.history.replaceState({}, "", navigationPath("genie"));
      }
    } catch (error) {
      setChatStatus(errorMessage(error));
      appendMessage("notice", "Your message was not sent because the conversation could not be saved.");
      return;
    }
  }

  const outgoingHistory = history.slice(-HISTORY_LIMIT);
  lastChatMessage = message;
  appendMessage("user", message);
  elements.messageInput.value = "";
  renderTrace([]);
  setChatRetryVisible(false);
  setBusy(true);
  setChatStatus("Genie is thinking...");

  try {
    const response = await fetch("/api/genie/chat/stream", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "text/event-stream",
        authorization: `Bearer ${currentToken}`,
      },
      body: JSON.stringify({
        message,
        ...(activeConversationId ? { conversationId: activeConversationId } : {}),
        history: outgoingHistory,
      }),
    });
    if (!response.ok) {
      const payload = await readJson(response);
      if (response.status === 401) {
        showSessionEnded();
        return;
      }
      throw new ApiError(
        errorFromPayload(payload, "Genie request failed"),
        response.status,
      );
    }

    let assistantParagraph = null;
    let streamedReply = "";
    let completed = null;
    const liveTraces = [];
    await consumeSse(response, (event) => {
      if (!event || typeof event !== "object") {
        return;
      }
      if (event.type === "start") {
        setChatStatus("Genie is working...");
        if (!assistantParagraph) {
          assistantParagraph = appendStreamingMessage();
        }
        return;
      }
      if (event.type === "tool" && event.tool) {
        liveTraces.push(event.tool);
        renderTrace(liveTraces);
        if (!assistantParagraph) {
          assistantParagraph = appendStreamingMessage();
        }
        return;
      }
      if (event.type === "delta" && typeof event.text === "string") {
        if (!assistantParagraph) {
          assistantParagraph = appendStreamingMessage();
        }
        streamedReply += event.text;
        assistantParagraph.textContent = streamedReply;
        elements.messages.scrollTop = elements.messages.scrollHeight;
        return;
      }
      if (event.type === "done") {
        completed = event;
        return;
      }
      if (event.type === "error") {
        throw new ApiError(
          typeof event.error === "string" && event.error
            ? event.error
            : "Genie request failed",
          502,
        );
      }
    });

    if (!completed || typeof completed.reply !== "string") {
      throw new ApiError("Genie stream ended before the reply completed", 502);
    }
    const reply = completed.reply.length > 0 ? completed.reply : "(No reply)";
    if (!assistantParagraph) {
      assistantParagraph = appendStreamingMessage();
    }
    assistantParagraph.textContent = reply;
    appendSpeakControl(assistantParagraph.parentNode, reply);
    renderTrace(Array.isArray(completed.toolCalls) ? completed.toolCalls : []);
    history.push({ role: "user", content: message });
    history.push({ role: "assistant", content: reply });
    history = history.slice(-HISTORY_LIMIT);
    void loadConversations();
    lastChatMessage = "";
    await refreshCart();
    if (connected) {
      setChatStatus("Genie is ready.");
      if (hasFullUi) {
        void loadOrderHistory();
      }
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      showSessionEnded();
      return;
    }
    appendMessage("notice", errorMessage(error));
    if (activeConversationId) {
      const refreshed = await fetch(`/api/genie/conversations/${encodeURIComponent(activeConversationId)}`, {
        headers: { authorization: `Bearer ${currentToken}` },
      }).then(readJson).catch(() => null);
      if (Array.isArray(refreshed?.messages)) {
        history = refreshed.messages.map((entry) => ({ role: entry.role, content: entry.content }));
      }
    }
    setChatStatus("Request failed. You can try again.");
    if (hasFullUi) {
      setChatRetryVisible(true);
    }
  } finally {
    setBusy(false);
  }
}

async function handleDisconnect() {
  const token = currentToken;
  clearSession("Signed out.");
  if (!token) {
    return;
  }
  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
  } catch {
    return;
  }
}

on(elements.startDemo, "click", startDemo);
on(elements.tokenForm, "submit", handleTokenConnect);
on(elements.loginButton, "click", () => {
  void submitAuth("login");
});
on(elements.signupButton, "click", () => {
  void submitAuth("signup");
});
if (elements.authForm) {
  on(elements.authForm, "submit", (event) => {
    event.preventDefault();
    void submitAuth("login");
  });
}
on(elements.chatForm, "submit", sendMessage);
on(elements.disconnectButton, "click", handleDisconnect);
on(elements.messageInput, "keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    elements.chatForm.requestSubmit();
  }
});
if (hasFullUi) {
  on(elements.chatRetry, "click", () => {
    if (!connected || busy || !lastChatMessage) {
      return;
    }
    elements.messageInput.value = lastChatMessage;
    if (elements.chatForm) {
      elements.chatForm.requestSubmit();
    }
  });
}

async function init() {
  if (hasFullUi) {
    setupUi();
    if (typeof window !== "undefined" && window.addEventListener) on(window, "popstate", syncBrowserRoute);
  }
  let initialPath = typeof window !== "undefined" ? window.location?.pathname ?? "/" : "/";
  if (hasFullUi && initialPath.startsWith("/app") && !sessionStorage.getItem(TOKEN_KEY)) {
    sessionStorage.setItem("twiggy_genie_return_to", initialPath);
    if (window.history) {
      window.history.replaceState({}, "", "/");
      initialPath = "/";
    }
  }
  syncControls();
  if (hasFullUi) setView(viewForPath(initialPath), false);
  if (hasFullUi && (initialPath === "/login" || initialPath === "/signup")) {
    openPublicAuth(initialPath === "/signup" ? "signup" : "login");
  }
  if (hasFullUi) {
    renderCart(null);
  }
  const stored = sessionStorage.getItem(TOKEN_KEY);
  if (!stored) {
    if (initialPath === "/guest") {
      await startDemo();
      return;
    }
    return;
  }
  setBusy(true);
  await activateSession(stored);
  if (connected && hasFullUi) syncBrowserRoute();
  setBusy(false);
}

init();
