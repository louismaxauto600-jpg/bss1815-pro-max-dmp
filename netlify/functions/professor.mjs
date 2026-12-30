/* =========================================================
   BSS1815 PRO-MAX DMP
   PROF AVATAR AI
   NETLIFY FUNCTION

   FILE:
   netlify/functions/professor.mjs

   FLOW:
   index.html
      ↓
   prof-avatar-ai.js
      ↓
   /.netlify/functions/professor
      ↓
   GEMINI_API_KEY (Netlify Environment Variable)
      ↓
   x-goog-api-key
      ↓
   GEMINI 3.5 FLASH-LITE
========================================================= */

import gemini from "../lib/gemini-text.js";
import contexts from "../lib/central-contexts.js";

export default async (request) => {

  /* =====================================================
     CORS
  ===================================================== */

  const origin = request.headers.get("Origin");
  if (!contexts.originAllowed(origin, new URL(request.url).host)) {
    return new Response(null, { status: 403, headers: { Vary: "Origin" } });
  }
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    Vary: "Origin",
    ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store"
  };


  /* =====================================================
     OPTIONS
  ===================================================== */

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers
    });
  }


  /* =====================================================
     ONLY POST
  ===================================================== */

  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({
        success: false,
        error: "POST request required."
      }),
      {
        status: 405,
        headers
      }
    );
  }


  try {

    /* =====================================================
       READ REQUEST BODY
    ===================================================== */

    let body;

    try {
      body = await request.json();
    } catch (error) {

      return new Response(
        JSON.stringify({
          success: false,
          error: "Invalid JSON request."
        }),
        {
          status: 400,
          headers
        }
      );
    }


    /* =====================================================
       ACCEPT DIFFERENT FRONTEND FIELD NAMES
    ===================================================== */

    const userMessage =
      body?.message ??
      body?.prompt ??
      body?.question ??
      body?.text ??
      body?.input ??
      body?.userMessage ??
      "";


    if (
      typeof userMessage !== "string" ||
      !userMessage.trim()
    ) {

      return new Response(
        JSON.stringify({
          success: false,
          error: "Pa gen mesaj pou voye bay Professor AI."
        }),
        {
          status: 400,
          headers
        }
      );
    }


    /* =====================================================
       LANGUAGE
    ===================================================== */

    const requestedLanguage =
      String(
        body?.language ??
        body?.lang ??
        "ht"
      ).toLowerCase();


    let languageInstruction =
      "Respond naturally in Haitian Creole.";

    if (
      requestedLanguage === "en" ||
      requestedLanguage === "eng" ||
      requestedLanguage === "english"
    ) {
      languageInstruction =
        "Respond naturally in English.";
    }

    if (
      requestedLanguage === "fr" ||
      requestedLanguage === "fra" ||
      requestedLanguage === "french"
    ) {
      languageInstruction =
        "Réponds naturellement en français.";
    }

    if (
      requestedLanguage === "ht" ||
      requestedLanguage === "ht-creole" ||
      requestedLanguage === "kre" ||
      requestedLanguage === "kreyol"
    ) {
      languageInstruction =
        "Reponn natirèlman an Kreyòl Ayisyen.";
    }


    /* =====================================================
       PROFESSOR SYSTEM INSTRUCTION
    ===================================================== */

    const systemInstruction = `
You are the official AI Professor and Customer Service
Assistant for BSS1815 PRO-MAX DMP
(Briyant Solèy Signo 1815).

Your responsibilities:

- Welcome visitors professionally.
- Answer questions clearly and accurately.
- Help users understand the BSS1815 platform.
- Explain available platform features.
- Help users navigate the digital platform.
- Provide customer service assistance.
- Give concise step-by-step guidance when appropriate.
- Never invent information you do not know.
- If information is unavailable, say so clearly.
- Never expose API keys, passwords, private credentials,
  internal secrets, or protected administrative information.

${languageInstruction}

Keep answers clear, friendly, professional and useful.
`.trim();


    /* =====================================================
       GEMINI REQUEST — SHARED WITH THE CENTRAL AI
       The key is read on the server only and never returned.
    ===================================================== */

    const result = await gemini.generate({
      message: userMessage.trim(),
      instruction: systemInstruction
    });

    if (!result.answer) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "GEMINI_" + result.reason
        }),
        {
          status: [429, 503, 504].includes(result.status) ? result.status : 502,
          headers
        }
      );
    }

    const answer = result.answer;
    const MODEL = result.model;


    /* =====================================================
       SUCCESS

       Multiple field names are returned intentionally
       for compatibility with existing frontend code.
    ===================================================== */

    return new Response(
      JSON.stringify({

        success: true,

        answer: answer,

        response: answer,

        reply: answer,

        text: answer,

        message: answer,

        model: MODEL,

        provider: "Google Gemini",

        service: "BSS1815 Professor AI"

      }),
      {
        status: 200,
        headers
      }
    );


  } catch (error) {

    /* =====================================================
       INTERNAL FUNCTION ERROR
    ===================================================== */

    console.error(
      "BSS1815 PROFESSOR INTERNAL ERROR:",
      error
    );


    return new Response(
      JSON.stringify({

        success: false,

        error:
          "Professor AI internal server error."

      }),
      {
        status: 500,
        headers
      }
    );
  }
};
