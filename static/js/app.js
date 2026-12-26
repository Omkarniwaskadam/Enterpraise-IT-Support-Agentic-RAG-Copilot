(() => {
  "use strict";

  // ==========================================
  // NEXUS - ENTERPRISE IT SUPPORT COPILOT
  // ==========================================

  const $ = (id) => document.getElementById(id);

  const chat = $("chat");
  const workspaceView = $("workspaceView");
  const composerArea = $("composerArea");
  const breadcrumbCurrent = $("breadcrumbCurrent");
  const form = $("chatForm");
  const question = $("question");
  const trace = $("trace");
  const sourceUsed = $("sourceUsed");
  const retrievalStatus = $("retrievalStatus");
  const agentStatus = $("agentStatus");
  const flowCount = $("flowCount");
  const sendButton = $("sendButton");

  if (!chat || !form || !question || !sendButton) {
    console.error("Nexus: Required HTML elements not found.");
    return;
  }

  const welcomeMarkup = $("welcome")?.outerHTML || "";

  const workflowSteps = [
    ["Understand request", "Classify the IT issue"],
    ["Retrieve knowledge", "Search internal sources"],
    ["Evaluate evidence", "Check answer relevance"],
    ["External fallback", "Use web if needed"],
    ["Refine response", "Retry weak retrieval"],
    ["Deliver solution", "Grounded response"]
  ];

  let isSending = false;

  // ==========================================
  // HTML SECURITY
  // ==========================================

  function escapeHtml(value = "") {
    return String(value).replace(/[&<>'"]/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;"
    })[char]);
  }

  // ==========================================
  // CHAT MESSAGES
  // ==========================================

  function addMessage(role, text, source = "", citations = []) {
    const message = document.createElement("article");

    message.className =
      `message ${role === "user" ? "user" : "assistant"}`;

    const safeText = escapeHtml(text || "")
      .replace(/\r?\n/g, "<br>");

    let citationHTML = "";

    if (Array.isArray(citations) && citations.length > 0) {
      citationHTML = `
        <div class="citations">
          <strong>Sources &amp; References</strong>
          ${citations.map((citation) => {

            if (typeof citation === "string") {
              return `<span>${escapeHtml(citation)}</span>`;
            }

            const title = escapeHtml(
              citation.title || citation.url || "Reference"
            );

            const url = citation.url || "";

            if (/^https?:\/\//i.test(url)) {
              return `
                <a href="${escapeHtml(url)}"
                   target="_blank"
                   rel="noopener noreferrer">
                  ${title} ↗
                </a>`;
            }

            return `<span>${title}</span>`;

          }).join("")}
        </div>`;
    }

    const sourceHTML = source
      ? `<div class="answer-source">
           Source · ${escapeHtml(source)}
         </div>`
      : "";

    message.innerHTML = `
      <div class="message-avatar">
        ${role === "user" ? "U" : "✳"}
      </div>

      <div class="bubble">
        ${safeText}
        ${sourceHTML}
        ${citationHTML}
      </div>
    `;

    chat.appendChild(message);

    chat.scrollTo({
      top: chat.scrollHeight,
      behavior: "smooth"
    });
  }

  // ==========================================
  // TYPING ANIMATION
  // ==========================================

  function showTyping() {
    removeTyping();

    const typing = document.createElement("article");

    typing.id = "typingIndicator";
    typing.className = "message assistant";

    typing.innerHTML = `
      <div class="message-avatar">✳</div>

      <div class="bubble">
        <div class="typing">
          <i></i>
          <i></i>
          <i></i>
        </div>
      </div>
    `;

    chat.appendChild(typing);
    chat.scrollTop = chat.scrollHeight;
  }

  function removeTyping() {
    $("typingIndicator")?.remove();
  }

  // ==========================================
  // AGENT EXECUTION TRACE
  // ==========================================

  function mapTraceToSteps(backendTrace) {
    const stepDetails = workflowSteps.map((step) => ({
      title: step[0],
      detail: step[1],
      state: "idle"
    }));

    for (const raw of backendTrace) {
      const line = String(raw || "");
      const lower = line.toLowerCase();

      if (lower.startsWith("router")) {
        stepDetails[0].state = "done";
        stepDetails[0].detail = line;
      } else if (lower.startsWith("private kb retrieval")) {
        stepDetails[1].state = "done";
        stepDetails[1].detail = line;
      } else if (lower.startsWith("kb evidence grade")) {
        stepDetails[2].state = "done";
        stepDetails[2].detail = line;
      } else if (lower.startsWith("web fallback") || lower.startsWith("web evidence grade")) {
        stepDetails[3].state = "done";
        stepDetails[3].detail = line;
      } else if (lower.startsWith("query rewrite")) {
        stepDetails[4].state = "done";
        stepDetails[4].detail = line;
      } else if (
        lower.startsWith("answer generation") ||
        lower.startsWith("direct response") ||
        lower.startsWith("stopped")
      ) {
        stepDetails[5].state = "done";
        stepDetails[5].detail = line;
      }
    }

    return stepDetails;
  }

  function renderTrace(items = [], status = "idle") {
    if (!trace) return;

    const backendTrace = Array.isArray(items) ? items : [];
    const normalized = backendTrace.map((item) => {
      if (typeof item === "string") return item;
      try {
        return JSON.stringify(item);
      } catch {
        return String(item);
      }
    });

    const mapped = status === "complete"
      ? mapTraceToSteps(normalized)
      : workflowSteps.map((step, index) => ({
          title: step[0],
          detail: step[1],
          state: status === "running" && index === 0 ? "active" : "idle"
        }));

    trace.innerHTML = mapped.map((step, index) => {
      const stateText = {
        done: "Done",
        active: "Running",
        idle: "Waiting",
        skipped: "Skipped"
      };
      const icon = step.state === "done" ? "✓" : index + 1;

      return `
        <div class="flow-step ${step.state}">
          <span class="step-icon">${icon}</span>
          <div>
            <b>${escapeHtml(step.title)}</b>
            <small>${escapeHtml(step.detail)}</small>
          </div>
          <span class="step-state">${stateText[step.state] || "Waiting"}</span>
        </div>
      `;
    }).join("");

    const count = mapped.filter((s) => s.state === "done").length;
    if (flowCount) {
      flowCount.textContent = `${count} / ${workflowSteps.length}`;
    }
  }

  // ==========================================
  // UI STATUS
  // ==========================================

  function setBusy(busy) {
    isSending = busy;

    sendButton.disabled = busy;
    question.disabled = busy;

    const label = sendButton.querySelector("span");

    if (label) {
      label.textContent = busy ? "Working…" : "Ask Nexus";
    }

    if (agentStatus) {
      agentStatus.textContent = busy
        ? "Investigating your request..."
        : "Ready to assist";
    }

    if (retrievalStatus && busy) {
      retrievalStatus.textContent = "Agent workflow running";
    }
  }

  function autoResize() {
    question.style.height = "auto";

    question.style.height =
      Math.min(question.scrollHeight, 130) + "px";
  }

  // ==========================================
  // RECENT CONVERSATIONS
  // ==========================================

  function updateRecent(title, fullPrompt = title) {
    const recentList = $("recentList");

    if (!recentList) return;

    const item = document.createElement("button");

    item.type = "button";
    item.className = "recent-item selected";
    item.dataset.prompt = fullPrompt;

    item.innerHTML = `
      <span class="recent-dot"></span>
      ${escapeHtml(title)}
    `;

    recentList.querySelectorAll(".recent-item")
      .forEach((element) => {
        element.classList.remove("selected");
      });

    recentList.prepend(item);

    while (recentList.children.length > 6) {
      recentList.lastElementChild.remove();
    }
  }

  // ==========================================
  // SERVER RESPONSE HANDLING
  // ==========================================

  async function parseResponse(response) {
    const contentType =
      response.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      return response.json();
    }

    const text = await response.text();

    throw new Error(
      text || `Unexpected server response: ${response.status}`
    );
  }

  // ==========================================
  // MAIN AI AGENT FUNCTION
  // ==========================================

  async function askAgent(rawQuestion) {

    const prompt = String(rawQuestion || "").trim();

    if (!prompt || isSending) return;

    // Remove welcome screen
    $("welcome")?.remove();

    // Show user message
    addMessage("user", prompt);

    // Clear input
    question.value = "";
    autoResize();

    // Update interface
    setBusy(true);

    if (sourceUsed) {
      sourceUsed.textContent = "Processing...";
    }

    if (retrievalStatus) {
      retrievalStatus.textContent = "Searching company knowledge";
    }

    renderTrace([], "running");
    showTyping();

    const title = prompt.split("\n")[0];

    updateRecent(
      title.length > 34
        ? title.substring(0, 34) + "..."
        : title,
      prompt
    );

    try {

      // Connect to FastAPI backend
      const response = await fetch("/api/chat", {
        method: "POST",

        headers: {
          "Content-Type": "application/json"
        },

        body: JSON.stringify({
          question: prompt
        })
      });

      const data = await parseResponse(response);

      if (!response.ok) {
        throw new Error(
          data.detail || data.message || "Request failed"
        );
      }

      removeTyping();

      // Read backend response
      const answer =
        data.answer ||
        data.response ||
        "The agent returned an empty response.";

      const source =
        data.source_used || "";

      const citations =
        Array.isArray(data.citations)
          ? data.citations
          : [];

      const agentTrace =
        Array.isArray(data.trace)
          ? data.trace
          : [];

      // Display AI response
      addMessage(
        "assistant",
        answer,
        source,
        citations
      );

      // Update agent activity
      renderTrace(agentTrace, "complete");

      if (sourceUsed) {
        sourceUsed.textContent =
          source || "Not specified";
      }

      if (retrievalStatus) {
        retrievalStatus.textContent =
          "Answer generated successfully";
      }

    } catch (error) {

      removeTyping();

      addMessage(
        "assistant",
        `I couldn't complete your request.

${error.message}

Please check that your backend server is running and try again.`
      );

      renderTrace([], "idle");

      if (sourceUsed) {
        sourceUsed.textContent = "Request failed";
      }

      if (retrievalStatus) {
        retrievalStatus.textContent = "Check server connection";
      }

    } finally {

      setBusy(false);
      question.focus();

    }
  }

  // ==========================================
  // CHAT FORM EVENTS
  // ==========================================

  form.addEventListener("submit", (event) => {

    event.preventDefault();

    askAgent(question.value);

  });

  // Enter = Send
  // Shift + Enter = New line

  question.addEventListener("keydown", (event) => {

    if (event.key === "Enter" && !event.shiftKey) {

      event.preventDefault();

      form.requestSubmit();

    }

  });

  question.addEventListener("input", autoResize);

  // ==========================================
  // SUGGESTION CARDS
  // ==========================================

  chat.addEventListener("click", (event) => {

    const button = event.target.closest("[data-prompt]");

    if (!button) return;

    askAgent(button.dataset.prompt);

  });

  // ==========================================
  // DOCUMENT UPLOAD MODAL
  // ==========================================

  const modal = $("uploadModal");

  function openModal() {

    if (!modal) return;

    modal.classList.remove("hidden");

    setTimeout(() => {
      $("adminKey")?.focus();
    }, 0);

  }

  function closeModal() {

    modal?.classList.add("hidden");

  }

  $("openUpload")?.addEventListener("click", openModal);

  $("attachHint")?.addEventListener("click", openModal);

  $("closeUpload")?.addEventListener("click", closeModal);

  $("modalBackdrop")?.addEventListener("click", closeModal);

  document.addEventListener("keydown", (event) => {

    if (
      event.key === "Escape" &&
      modal &&
      !modal.classList.contains("hidden")
    ) {
      closeModal();
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      switchView("assistant");
      $("newChat")?.click();
    }

  });

  // ==========================================
  // FILE SELECTION
  // ==========================================

  $("fileInput")?.addEventListener("change", (event) => {

    const file = event.target.files[0];

    const label = document.querySelector(".file-drop b");

    if (file && label) {
      label.textContent = file.name;
    }

  });

  // ==========================================
  // UPLOAD COMPANY DOCUMENT
  // ==========================================

  $("uploadBtn")?.addEventListener("click", async () => {

    const file = $("fileInput")?.files?.[0];

    const adminKey =
      $("adminKey")?.value?.trim() || "";

    const status = $("uploadStatus");

    const button = $("uploadBtn");

    if (!file) {

      status.textContent = "Please choose a document first.";

      return;

    }

    const allowedTypes = [
      ".pdf",
      ".txt",
      ".md",
      ".docx"
    ];

    const filename = file.name.toLowerCase();

    if (!allowedTypes.some((ext) => filename.endsWith(ext))) {

      status.textContent = "Unsupported file type.";

      return;

    }

    // Prepare multipart form data
    const formData = new FormData();

    formData.append("file", file);

    button.disabled = true;

    button.textContent = "Indexing document...";

    status.textContent =
      "Uploading and indexing document...";

    try {

      const response = await fetch("/api/ingest", {

        method: "POST",

        headers: {
          "X-Admin-Key": adminKey
        },

        body: formData

      });

      const data = await parseResponse(response);

      if (!response.ok) {

        throw new Error(
          data.detail || data.message || "Upload failed"
        );

      }

      status.textContent =
        `✓ Indexed ${data.file || file.name}` +
        (data.chunks != null
          ? ` · ${data.chunks} chunks created.`
          : ".");

      status.style.color = "#75dfb7";

      if (retrievalStatus) {
        retrievalStatus.textContent = "Knowledge base updated";
      }

      $("fileInput").value = "";

      const label = document.querySelector(".file-drop b");

      if (label) {
        label.textContent = "Click to browse files";
      }

      loadHealth();
      if (currentView === "knowledge") {
        loadKnowledgeView();
      }

    } catch (error) {

      status.textContent =
        `Upload error: ${error.message}`;

      status.style.color = "#ff9b9b";

    } finally {

      button.disabled = false;

      button.innerHTML =
        'Index document <span>→</span>';

    }

  });

  // ==========================================
  // NEW CONVERSATION
  // ==========================================

  $("newChat")?.addEventListener("click", () => {

    if (isSending) return;

    chat.innerHTML = welcomeMarkup;

    question.value = "";

    autoResize();

    if (sourceUsed) {
      sourceUsed.textContent = "Not started";
    }

    if (retrievalStatus) {
      retrievalStatus.textContent = "Waiting for a question";
    }

    if (agentStatus) {
      agentStatus.textContent = "Ready to assist";
    }

    renderTrace([], "idle");

    document.querySelectorAll(".recent-item")
      .forEach((item) => {
        item.classList.remove("selected");
      });

    chat.scrollTo({
      top: 0,
      behavior: "smooth"
    });

    question.focus();

  });

  // ==========================================
  // SIDEBAR NAVIGATION & LIVE VIEWS
  // ==========================================

  let currentView = "assistant";

  function formatBytes(bytes = 0) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatTimestamp(iso = "") {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString();
  }

  async function loadHealth() {
    const kbStatusText = $("kbStatusText");
    const kbStatusBadge = $("kbStatusBadge");
    const footerStatus = $("footerStatus");
    const kbStatusDot = $("kbStatusDot");
    const footerDot = $("footerDot");
    const kbMeterBar = $("kbMeterBar");

    try {
      const response = await fetch("/api/health");
      const data = await parseResponse(response);
      if (!response.ok) throw new Error("Health check failed");

      const count = data.kb_file_count ?? 0;
      const ready = Boolean(data.services?.pinecone_configured);

      if (kbStatusText) {
        kbStatusText.textContent = ready
          ? `Knowledge base ready (${count} files)`
          : "Pinecone API key missing";
      }
      if (kbStatusBadge) {
        kbStatusBadge.textContent = ready ? "READY" : "CHECK CONFIG";
      }
      if (footerStatus) {
        footerStatus.textContent = `All systems operational · ${data.models?.ollama || "ollama"} + ${data.models?.groq || "groq"}`;
      }
      if (kbMeterBar) {
        kbMeterBar.style.width = ready ? "100%" : "35%";
      }
    } catch {
      if (kbStatusText) kbStatusText.textContent = "Backend unreachable";
      if (kbStatusBadge) kbStatusBadge.textContent = "OFFLINE";
      if (footerStatus) footerStatus.textContent = "Server offline";
      if (kbStatusDot) kbStatusDot.style.background = "#ef4444";
      if (footerDot) footerDot.style.background = "#ef4444";
      if (kbMeterBar) kbMeterBar.style.width = "10%";
    }
  }

  async function loadKnowledgeView() {
    if (!workspaceView) return;
    workspaceView.innerHTML = `<div class="panel-page"><p class="muted-line">Loading knowledge base…</p></div>`;
    try {
      const response = await fetch("/api/kb");
      const data = await parseResponse(response);
      if (!response.ok) throw new Error(data.detail || "Failed to load KB");

      const rows = (data.files || []).map((f) => `
        <div class="data-row">
          <div>
            <strong>${escapeHtml(f.name)}</strong>
            <small>${escapeHtml(f.source)} · ${formatBytes(f.size_bytes)} · Updated ${escapeHtml(formatTimestamp(f.modified_at))}</small>
          </div>
          <span class="pill-badge">${escapeHtml(f.extension.replace(".", "").toUpperCase())}</span>
        </div>
      `).join("");

      workspaceView.innerHTML = `
        <div class="panel-page">
          <div class="panel-page-head">
            <div>
              <h2>Knowledge base</h2>
              <p>Index: <code>${escapeHtml(data.index_name || "")}</code> · Namespace: <code>${escapeHtml(data.namespace || "")}</code></p>
            </div>
            <button type="button" class="primary-action" id="kbUploadTrigger">＋ Add document</button>
          </div>
          <div class="data-list">
            ${rows || `<p class="muted-line">No documents found yet. Upload a PDF, TXT, MD, or DOCX file to index it.</p>`}
          </div>
        </div>
      `;

      $("kbUploadTrigger")?.addEventListener("click", openModal);
    } catch (error) {
      workspaceView.innerHTML = `<div class="panel-page"><p class="error-line">Could not load knowledge base: ${escapeHtml(error.message)}</p></div>`;
    }
  }

  async function loadActivityView() {
    if (!workspaceView) return;
    workspaceView.innerHTML = `<div class="panel-page"><p class="muted-line">Loading agent activity…</p></div>`;
    try {
      const response = await fetch("/api/audit?limit=30");
      const data = await parseResponse(response);
      if (!response.ok) throw new Error(data.detail || "Failed to load audit log");

      const rows = (data.items || []).map((item) => {
        const traceText = Array.isArray(item.trace) ? item.trace.join(" → ") : "";
        return `
          <div class="data-row audit-row">
            <div>
              <strong>${escapeHtml(item.question)}</strong>
              <small>${escapeHtml(formatTimestamp(item.created_at))}</small>
              ${traceText ? `<p class="trace-inline">${escapeHtml(traceText)}</p>` : ""}
            </div>
            <span class="pill-badge source-${escapeHtml(item.source_used)}">${escapeHtml(item.source_used)}</span>
          </div>
        `;
      }).join("");

      workspaceView.innerHTML = `
        <div class="panel-page">
          <div class="panel-page-head">
            <div>
              <h2>Agent activity</h2>
              <p>Recent audited queries from SQLite (${data.count || 0} shown).</p>
            </div>
            <button type="button" class="secondary-action" id="refreshAuditBtn">↻ Refresh</button>
          </div>
          <div class="data-list">
            ${rows || `<p class="muted-line">No audited queries yet. Ask a question in AI Assistant to see live traces.</p>`}
          </div>
        </div>
      `;

      $("refreshAuditBtn")?.addEventListener("click", loadActivityView);
    } catch (error) {
      workspaceView.innerHTML = `<div class="panel-page"><p class="error-line">Could not load audit log: ${escapeHtml(error.message)}</p></div>`;
    }
  }

  function loadTicketsView() {
    if (!workspaceView) return;
    workspaceView.innerHTML = `
      <div class="panel-page">
        <div class="panel-page-head">
          <div>
            <h2>Support tickets</h2>
            <p>External ticketing integration (ServiceNow / Jira) is not connected in this local build.</p>
          </div>
          <button type="button" class="primary-action" id="backToChatBtn">Back to AI Assistant</button>
        </div>
        <div class="empty-card">
          <strong>Need to escalate an issue?</strong>
          <p>Use AI Assistant to troubleshoot first. When evidence is insufficient, the agent recommends contacting the IT Service Desk with your error screenshot and priority (P1–P4).</p>
        </div>
      </div>
    `;
    $("backToChatBtn")?.addEventListener("click", () => switchView("assistant"));
  }

  function switchView(view) {
    currentView = view;

    document.querySelectorAll(".nav-item").forEach((nav) => {
      nav.classList.toggle("active", nav.dataset.view === view);
    });

    const labels = {
      assistant: "AI Assistant",
      tickets: "Support tickets",
      knowledge: "Knowledge base",
      activity: "Agent activity"
    };
    if (breadcrumbCurrent) {
      breadcrumbCurrent.textContent = labels[view] || "AI Assistant";
    }

    if (view === "assistant") {
      chat.classList.remove("hidden");
      composerArea?.classList.remove("hidden");
      workspaceView?.classList.add("hidden");
      question.focus();
      return;
    }

    chat.classList.add("hidden");
    composerArea?.classList.add("hidden");
    workspaceView?.classList.remove("hidden");

    if (view === "knowledge") loadKnowledgeView();
    else if (view === "activity") loadActivityView();
    else if (view === "tickets") loadTicketsView();
  }

  document.querySelectorAll(".nav-item").forEach((item) => {
    item.addEventListener("click", (event) => {
      event.preventDefault();
      switchView(item.dataset.view || "assistant");
    });
  });

  $("recentList")?.addEventListener("click", (event) => {
    const item = event.target.closest(".recent-item");
    if (!item) return;
    const promptText = item.dataset.prompt || item.textContent.trim();
    switchView("assistant");
    question.value = promptText;
    autoResize();
    question.focus();
  });

  // Update New Conversation button to also switch back to Assistant view
  $("newChat")?.addEventListener("click", () => {
    switchView("assistant");
  });

  // ==========================================
  // INITIALIZE APPLICATION
  // ==========================================

  renderTrace([], "idle");
  loadHealth();

  if (sourceUsed) {
    sourceUsed.textContent = "Not started";
  }

  if (retrievalStatus) {
    retrievalStatus.textContent = "Waiting for a question";
  }

  if (agentStatus) {
    agentStatus.textContent = "Ready to assist";
  }

  console.log("NEXUS AI Support Copilot initialized successfully.");

})();