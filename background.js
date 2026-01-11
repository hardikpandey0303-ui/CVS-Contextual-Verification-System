console.log("CVS: background service worker loaded");

const TRUSTED_SOURCES = new Set([
  "Reuters", "Associated Press", "AP News", "AFP", "BBC", "BBC News",
  "NPR", "PBS", "The New York Times", "New York Times", "The Guardian",
  "The Wall Street Journal", "WSJ", "Bloomberg", "Al Jazeera", "Euronews",
  "Deutsche Welle", "DW", "France 24", "CBC", "ABC News", "CBS News",
  "NBC News", "CNN", "Financial Times", "The Economist", "TIME",
  "Scientific American", "Nature", "Science", "The Atlantic", "ProPublica",
  "The Indian Express", "Times of India", "The Times of India", "News18",
  "Firstpost", "WION", "Mint", "NDTV", "Hindustan Times", "CNBCTV18", "India Today"
]);

let analysisCache = new Map();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "VERIFY_ARTICLE") {
    const tabId = sender.tab ? sender.tab.id : null;
    if (tabId) {
      // Reset analysis for this tab
      analysisCache.set(tabId, { verdict: "Scanning...", explanation: "Checking global news wires..." });
      verifyWithRealTimeNews(message.title, message.claims, tabId);
    }
  } else if (message.type === "GET_ANALYSIS") {
    // Popup requests analysis for a specific tab
    const result = analysisCache.get(message.tabId);
    sendResponse(result || null);
  }
  return true;
});

async function verifyWithRealTimeNews(title, claims, tabId) {
  try {
    console.log(`CVS: Scanning wires for: "${title}" (Tab: ${tabId})`);

    // Bing News RSS Search
    const searchUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(title)}&format=RSS`;
    const response = await fetch(searchUrl);
    const xmlText = await response.text();

    const items = [...xmlText.matchAll(/<item>([\s\S]*?)<\/item>/g)];

    // Parse RSS Items
    const wireStories = [];
    for (const match of items) {
      const itemContent = match[1];

      const titleMatch = itemContent.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/) || itemContent.match(/<title>(.*?)<\/title>/);
      const itemTitle = titleMatch ? titleMatch[1] : "Unknown Title";

      const linkMatch = itemContent.match(/<link>(.*?)<\/link>/);
      const link = linkMatch ? linkMatch[1] : "#";

      // Try to get description for claim matching
      const descMatch = itemContent.match(/<description>([\s\S]*?)<\/description>/);
      const description = descMatch ? descMatch[1] : "";

      // Source extraction
      let sourceName = "Unknown";

      // Strat 1: Check for Bing's specific <News:Source> tag
      const bingSourceMatch = itemContent.match(/<News:Source>(.*?)<\/News:Source>/i);

      // Strat 2: Check for standard <source> tag (with or without attributes)
      const stdSourceMatch = itemContent.match(/<source[^>]*>(.*?)<\/source>/i);

      if (bingSourceMatch) {
        sourceName = bingSourceMatch[1];
      } else if (stdSourceMatch) {
        sourceName = stdSourceMatch[1];
      } else {
        // Strat 3: Title suffix fallback "Headline - SourceName"
        const lastDashIndex = itemTitle.lastIndexOf(" - ");
        if (lastDashIndex !== -1) {
          sourceName = itemTitle.substring(lastDashIndex + 3).trim();
        }
      }

      wireStories.push({
        title: itemTitle,
        description: description.replace(/<!\[CDATA\[|\]\]>/g, ""),
        source: sourceName,
        url: link,
        fullText: (itemTitle + " " + description).toLowerCase()
      });
    }

    // --- Claim Verification Logic ---
    const results = claims.map(claim => {
      // Extract significant words
      const keywords = claim.toLowerCase().split(/\W+/).filter(w => w.length > 4);

      // Find stories that contain at least 40% of the keywords
      const corroborating = wireStories.filter(story => {
        const matches = keywords.filter(word => story.fullText.includes(word));
        return keywords.length > 0 && (matches.length / keywords.length) > 0.4;
      });

      // Filter for TRUSTED
      const trustedMatches = corroborating.filter(s => {
        const lowerSource = s.source.toLowerCase().trim();
        // Check if any trusted source substring is in the source name, OR if source name is in trusted list
        return Array.from(TRUSTED_SOURCES).some(ts => {
          const lowerTs = ts.toLowerCase();
          return lowerSource.includes(lowerTs) || lowerTs.includes(lowerSource);
        });
      });

      // Dedupe
      const uniqueSourceMap = new Map();
      trustedMatches.forEach(s => uniqueSourceMap.set(s.source, s));
      const uniqueSources = Array.from(uniqueSourceMap.values());

      return {
        claimText: claim,
        status: uniqueSources.length > 0 ? "Verified" : (corroborating.length > 0 ? "Potential" : "Unverified"),
        sources: uniqueSources.length > 0 ? uniqueSources : corroborating.slice(0, 2)
      };
    });

    // Overall Verdict
    const mainClaim = results[0];
    let verdict = "Unclear";
    let explanation = "Main headline not found in trusted sources.";

    if (mainClaim && mainClaim.status === "Verified") {
      verdict = "Trusted";
      explanation = `Main claim corroborated by ${mainClaim.sources.length} trusted sources.`;
    } else if (mainClaim && mainClaim.status === "Potential") {
      verdict = "Skeptical";
      explanation = "Main claim found in other sources, but not in trusted whitelist.";
    }

    const finalResult = {
      verdict,
      explanation,
      claims: results,
      timestamp: Date.now()
    };

    // Store in cache for this tab
    analysisCache.set(tabId, finalResult);

    // Broadcast to popup if open (include tabId so popup can filter)
    chrome.runtime.sendMessage({ type: "ANALYSIS_COMPLETE", tabId: tabId, data: finalResult });

    console.log(`CVS Analysis for Tab ${tabId}:`, finalResult);

  } catch (error) {
    console.error("CVS verification error:", error);
    // On error, try to set an error state
    analysisCache.set(tabId, { verdict: "Error", explanation: "Unable to connect to news wires." });
  }
}
