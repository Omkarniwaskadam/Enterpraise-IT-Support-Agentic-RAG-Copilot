(() => {
  "use strict";

  // ==========================================
  // NEXUS - ENTERPRISE IT SUPPORT COPILOT
  // ==========================================

  const $ = (id) => document.getElementById(id);

  const chat = $("chat");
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

    let completed = 0;
    let activeIndex = -1;

    if (status === "running") {
      activeIndex = 0;
    }

    if (status === "complete" && normalized.length > 0) {
      completed = Math.min(
        normalized.length,
        workflowSteps.length
      );
    }

    trace.innerHTML = workflowSteps.map((step, index) => {

      let state = "idle";

      if (index < completed) {
        state = "done";
      } else if (index === activeIndex && status === "running") {
        state = "active";
      }

      const stateText = {
        done: "Done",
        active: "Running",
        idle: "Waiting"
      };

      const icon = state === "done"
        ? "✓"
        : index + 1;

      return `
        <div class="flow-step ${state}">

          <span class="step-icon">${icon}</span>

          <div>
            <b>${escapeHtml(step[0])}</b>
            <small>${escapeHtml(step[1])}</small>
          </div>

          <span class="step-state">
            ${stateText[state]}
          </span>

        </div>
      `;

    }).join("");

    const count = trace.querySelectorAll(".flow-step.done").length;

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

  function updateRecent(title) {
    const recentList = $("recentList");

    if (!recentList) return;

    const item = document.createElement("button");

    item.type = "button";
    item.className = "recent-item selected";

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
        : title
    );

    try {

      // Connect to existing Flask backend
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
  // SIDEBAR NAVIGATION
  // ==========================================

  document.querySelectorAll(".nav-item")
    .forEach((item) => {

      item.addEventListener("click", (event) => {

        event.preventDefault();

        document.querySelectorAll(".nav-item")
          .forEach((nav) => {
            nav.classList.remove("active");
          });

        item.classList.add("active");

        if (item.dataset.view !== "assistant") {

          addMessage(
            "assistant",
            `${item.textContent.trim()} is a workspace section.

This section needs its own backend route or API integration before it can display live data.`
          );

        }

      });

    });

  // ==========================================
  // INITIALIZE APPLICATION
  // ==========================================

  renderTrace([], "idle");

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