document.addEventListener("DOMContentLoaded", () => {
  const contentDiv = document.getElementById("content");

  // Get active tab ID first
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const currentTab = tabs[0];
    if (!currentTab) return;
    const tabId = currentTab.id;

    // Trigger explicit extraction for THIS tab
    chrome.tabs.sendMessage(tabId, { type: "EXTRACT_CONTENT" }, (response) => {
      if (chrome.runtime.lastError) {
        // Content script is likely orphaned or not injected
        contentDiv.innerHTML = `
          <div class="verdict-card" style="color:var(--status-red); border-color:var(--status-red)">
            <div class="verdict-large h-red">Connection Failed</div>
            <div class="verdict-sub">The extension updated, but the page hasn't.</div>
          </div>
          <div style="text-align:center; margin-top:20px;">
            <p style="color:var(--text-muted); margin-bottom:15px;">Please reload this webpage to reactivate the verification system.</p>
            <button id="btn-reload-page" style="background:var(--bg-card-hover); border:1px solid var(--accent-primary); color:var(--accent-primary); padding:8px 16px; border-radius:6px; cursor:pointer;">Reload Page</button>
          </div>
        `;
        document.getElementById("btn-reload-page").addEventListener("click", () => {
          chrome.tabs.reload(tabId);
          window.close(); // Close popup so user sees the reload
        });
      }
    });

    // Listen for real-time updates tailored for THIS tab
    chrome.runtime.onMessage.addListener((message) => {
      // Check if message is intended for this tab
      if (message.type === "ANALYSIS_COMPLETE" && message.tabId === tabId) {
        renderAnalysis(message.data);
      }
    });

    // Request existing data for THIS tab
    chrome.runtime.sendMessage({ type: "GET_ANALYSIS", tabId: tabId }, analysis => {
      renderAnalysis(analysis);
    });
  });

  // Refresh Button Logic
  document.getElementById("btn-refresh").addEventListener("click", () => {
    window.location.reload();
  });

  function renderAnalysis(analysis) {
    if (!analysis) {
      // Keep loading spinner
      return;
    }

    // Determine Verdict Visuals
    let verdictClass = "h-red";
    let verdictTitle = "Unclear / Unverified";
    let cardBorderColor = "var(--status-red)";

    if (analysis.verdict === "Trusted") {
      verdictClass = "h-green";
      verdictTitle = "Trusted Consensus";
      cardBorderColor = "var(--status-green)";
    } else if (analysis.verdict === "Supported") {
      verdictClass = "h-yellow";
      verdictTitle = "Single Source";
      cardBorderColor = "var(--status-yellow)";
    } else if (analysis.verdict === "Skeptical") {
      verdictClass = "h-orange";
      verdictTitle = "Skeptical Source";
      cardBorderColor = "var(--status-orange)";
    }

    // Render Claims
    let claimsHtml = "";
    if (analysis.claims && analysis.claims.length > 0) {
      claimsHtml = `<div class="section-label" style="margin-top:20px; animation-delay: 0.2s;">Analysis Breakdown</div>` +
        analysis.claims.map((claim, index) => {

          let icon = "✖";
          let textClass = "h-red";
          let sourcesHtml = `<div class="sources-panel"><div style="color:var(--text-muted); font-size:0.9em; font-style:italic;">No reliable corroboration found.</div></div>`;

          if (claim.status === "Verified") {
            icon = "✔";
            textClass = "h-green";
          } else if (claim.status === "Potential") {
            icon = "⚠";
            textClass = "h-yellow";
            sourcesHtml = `<div class="sources-panel"><div style="color:var(--status-yellow); font-size:0.9em;">Found in general news wires, but not in Trusted Sources.</div></div>`;
          }

          if (claim.sources && claim.sources.length > 0) {
            sourcesHtml = `<div class="sources-panel">${claim.sources.map(s => `
              <a href="${s.url}" target="_blank" class="source-chip">
                <div class="source-meta">
                  <span class="s-name">${s.source}</span>
                  <span class="s-title">${s.title}</span>
                </div>
              </a>
            `).join("")
              }</div>`;
          }

          const openAttr = index === 0 ? "open" : "";
          const delayStyle = `animation-delay: ${0.2 + (index * 0.1)}s;`;

          return `
          <details ${openAttr} style="${delayStyle}">
            <summary>
              <div class="claim-icon-wrapper ${textClass}">${icon}</div>
              <div class="claim-content ${textClass}">${claim.claimText}</div>
              <div class="expand-arrow">▼</div>
            </summary>
            ${sourcesHtml}
          </details>
        `;
        }).join("");
    } else {
      claimsHtml = `<div style="text-align:center; padding:30px; opacity:0.6;">Unable to extract verifiable claims from this page.</div>`;
    }

    contentDiv.innerHTML = `
      <div class="verdict-card" style="color:${cardBorderColor}">
        <div class="verdict-large ${verdictClass}">${verdictTitle}</div>
        <div class="verdict-sub">${analysis.explanation}</div>
      </div>
      
      ${claimsHtml}
    `;
  }
});
