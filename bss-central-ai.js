// One browser client for the central AI. No API secrets here.
window.bssCentralAI = (() => {
  "use strict";
  const ENDPOINT = "/.netlify/functions/central-ai";
  const RETRY = new Set([500, 502, 503, 504]);
  const TEXT = {
    ht: {
      busy: "Gen twòp demann kounye a. Tann yon minit epi eseye ankò.",
      timeout: "Repons lan pran twòp tan. Eseye ankò.",
      network: "Pa gen koneksyon ak sèvis la. Verifye entènèt ou epi eseye ankò.",
      origin: "Adrès sit sa a poko otorize pou itilize AI santral la.",
      config: "Sèvis AI a bezwen entèvansyon administratè a.",
      other: "Repons lan pa rive. Eseye ankò."
    },
    fr: {
      busy: "Trop de demandes en ce moment. Attendez une minute, puis réessayez.",
      timeout: "La réponse prend trop de temps. Réessayez.",
      network: "Connexion au service impossible. Vérifiez votre réseau, puis réessayez.",
      origin: "L’adresse de ce site n’est pas autorisée à utiliser l’IA centrale.",
      config: "Le service IA nécessite une intervention de l’administrateur.",
      other: "Réessayez, la réponse n’est pas arrivée."
    },
    en: {
      busy: "Too many requests right now. Wait a minute, then try again.",
      timeout: "The answer is taking too long. Try again.",
      network: "Could not reach the service. Check your connection, then try again.",
      origin: "This site address is not authorized to use the central AI.",
      config: "The AI service needs attention from the administrator.",
      other: "No reply received. Try again."
    }
  };
  const failure = code => Object.assign(Error(code), { code });
  function wait(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(failure("TIMEOUT"));
      const timer = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => { clearTimeout(timer); reject(failure("TIMEOUT")); }, { once: true });
    });
  }
  // Resolves to the central answer, or rejects with an Error carrying `code`.
  // One retry, only when the service itself failed to answer.
  async function ask(payload, { signal, timeout = 55000 } = {}) {
    const control = new AbortController();
    const stop = () => control.abort();
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted) stop();
    const timer = setTimeout(stop, timeout);
    try {
      for (let last = false; ; last = true) {
        let response, data = null;
        try {
          response = await fetch(ENDPOINT, {
            method: "POST", cache: "no-store", signal: control.signal,
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify(payload)
          });
          data = await response.json().catch(() => null);
        } catch {
          if (control.signal.aborted) throw failure("TIMEOUT");
        }
        if (response?.ok && data?.success === true && typeof data.answer === "string" && data.answer.trim()) return data;
        const code = typeof data?.error === "string" ? data.error : response ? "HTTP_" + response.status : "NETWORK";
        const settled = /AUTH_FAILED|BILLING|NOT_CONFIGURED|REGION|INVALID/.test(code);
        if (last || settled || (response && !RETRY.has(response.status))) throw failure(code);
        await wait(1200, control.signal);
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
  }
  function message(error, language) {
    const code = String(error?.code || "");
    const kind = /RATE_LIMIT|HTTP_429/.test(code) ? "busy"
      : /TIMEOUT|HTTP_504/.test(code) ? "timeout"
      : code === "NETWORK" ? "network"
      : code === "ORIGIN_NOT_ALLOWED" ? "origin"
      : /AUTH_FAILED|BILLING|NOT_CONFIGURED|REGION/.test(code) ? "config" : "other";
    return (TEXT[language] || TEXT.ht)[kind] + (/^[A-Z0-9_]{1,60}$/.test(code) ? " (" + code + ")" : "");
  }
  return Object.freeze({ ask, message });
})();
