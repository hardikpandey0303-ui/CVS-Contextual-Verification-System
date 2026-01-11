console.log("CVS: content script loaded");

// Listen for requests to re-scan (important for SPAs like Twitter)
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === "EXTRACT_CONTENT") {
    extractContent();
    sendResponse({ status: "Extracting started" });
  }
});

function extractContent() {
  console.log("CVS: Extracting content...");

  let title = document.title;
  let textContent = "";
  // Check for Twitter/X
  let isTwitter = window.location.hostname.includes("twitter.com") || window.location.hostname.includes("x.com");

  if (isTwitter) {
    // Twitter/X Specific Extraction
    // Try to find the main tweet element. 
    // On a specific tweet page, it's usually the tweetText.
    const tweetElement = document.querySelector('[data-testid="tweetText"]');

    if (tweetElement) {
      textContent = tweetElement.innerText;
      // Synthesize a title for context
      title = "Tweet: " + textContent.substring(0, 50) + "...";
    } else {
      // Fallback: Try to grab the first article text
      const firstArticle = document.querySelector('article');
      if (firstArticle) {
        textContent = firstArticle.innerText;
        title = "X Post Content";
      } else {
        textContent = document.body.innerText.substring(0, 500);
      }
    }
  } else {
    // --- Standard News Site Extraction ---
    const article = document.querySelector('article') || document.querySelector('main') || document.body;

    // Strategy: Look for semantic paragraphs
    const paragraphs = Array.from(article.querySelectorAll('p'));

    // Sort by length to find the "meat" of the article
    const sortedParas = paragraphs.filter(p => p.innerText.length > 50).sort((a, b) => b.innerText.length - a.innerText.length);

    if (sortedParas.length > 0) {
      textContent = sortedParas.slice(0, 5).map(p => p.innerText).join(" ");
    } else {
      textContent = article.innerText;
    }

    // Use page title if available
    title = document.querySelector("h1")?.innerText || document.title;
  }

  // --- Claim Heuristics ---
  // 1. Title is slightly weighted as the main claim
  // 2. First 3 sentences of the text
  const sentences = textContent.split(/[.!?]+/).map(s => s.trim()).filter(s => s.length > 40); // Filter short/noise

  const claims = [
    title,
    ...sentences.slice(0, 3)
  ].filter(c => c && c.length > 10);

  console.log("CVS: Extracted Claims", claims);

  // Send to Background
  chrome.runtime.sendMessage({
    type: "VERIFY_ARTICLE",
    title: title,
    claims: claims
  });
}

// Run immediately on load (for standard sites) works, 
// for SPAs the popup will trigger extractContent via message
extractContent();
