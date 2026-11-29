/* =====================================================
   BSS1815 PRO-MAX DMP
   PROF AVATAR — PRIVATE PILOT ACCESS
   FILE: netlify/functions/prof-avatar-pilot.js
   VERSION: 1.0.0
   ===================================================== */

"use strict";

const {
  createHash,
  timingSafeEqual
} = require("node:crypto");

const PROJECTS = {

  bss1815: "BSS1815 COMMUNITY",

  "pro-max-fm": "PRO-MAX FM 106.5 FM",

  maximax: "MAXIMAX MULTI SERVICES",

  academy: "PRO-MAX ACADÉMIE",

  "beat-lab": "PRO-MAX BEAT LAB",

  "leogane-info": "LÉOGÂNE INFO",

  ddn: "DEVAN DEVAN NÈT"

};

const SCHOOLS = [

  "General Academy",
  "Real Estate School",
  "Insurance School",
  "Journalism School",
  "Beat Maker AI School"

];

const HEADERS = {

  "Content-Type": "text/html; charset=utf-8",

  "Cache-Control": "no-store, private",

  "Referrer-Policy": "no-referrer",

  "X-Content-Type-Options": "nosniff",

  "X-Frame-Options": "DENY",

  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"

};

/* SECURITY */

const escape = s => String(s).replace(
  /[&<>"']/g,
  c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c])
);

const hash = s =>
  createHash("sha256").update(s).digest();

/* PRIVATE ACCESS PAGE */

function page(statusCode, content) {

  return {

    statusCode,

    headers: HEADERS,

    body: `<!doctype html>
<html lang="ht">

<meta charset="utf-8">

<meta name="viewport"
content="width=device-width,initial-scale=1">

<title>PROF AVATAR — PRIVATE PILOT</title>

<style>

body{
background:#000;
color:#ffac57;
font:16px Arial;
max-width:650px;
margin:50px auto;
padding:20px
}

h1{color:#ff7900}

label{
display:block;
margin:16px 0 5px
}

input,select,textarea,button{
box-sizing:border-box;
width:100%;
padding:12px;
background:#190900;
color:#ffac57;
border:1px solid #ff7900;
border-radius:8px;
font:inherit
}

button{
margin-top:20px;
background:#ff7900;
color:#000;
font-weight:bold
}

textarea{height:130px}

a{color:#ffac57}

</style>

<h1>BSS1815 PRO-MAX DMP</h1>

<h2>PROF AVATAR — PRIVATE PILOT</h2>

${content}

<p>
<a href="/ai-center.html">
Retounen nan AI CENTER
</a>
</p>

</html>`

  };

}

/* AUTHORIZATION FORM */

function form() {

  return `

<form method="post" autocomplete="off">

<label>Kòd prive PILOT</label>

<input
type="password"
name="code"
required
maxlength="256"
autocomplete="off">

<label>Pwojè</label>

<select name="project">

${Object.entries(PROJECTS).map(
  ([k,v]) =>
  `<option value="${k}">${escape(v)}</option>`
).join("")}

</select>

<label>Lekòl (pou ACADÉMIE sèlman)</label>

<select name="school">

<option value="">—</option>

${SCHOOLS.map(
  s => `<option>${escape(s)}</option>`
).join("")}

</select>

<button type="submit">
KREYE AKSÈ TANPORÈ
</button>

</form>`;

}

/* MAIN NETLIFY HANDLER */

exports.handler = async event => {

  if (!["GET", "POST"].includes(event.httpMethod)) {

    return page(405, "Metòd pa otorize.");

  }

  const env = process.env;

  const code = env.PROF_AVATAR_PILOT_CODE || "";

  /* SECURITY CONFIGURATION */

  if (

    env.PROF_AVATAR_PILOT_ENABLED !== "true" ||

    env.PROF_AVATAR_PAID_ENABLED === "true" ||

    code.length < 32 ||

    Buffer.byteLength(
      env.PROF_AVATAR_ACCESS_SECRET || ""
    ) < 32

  ) {

    return page(
      503,
      "PILOT poko konfigire oswa mòd peye aktive."
    );

  }

  if (event.httpMethod === "GET") {

    return page(200, form());

  }

  /* VERIFY REQUEST ORIGIN */

  const headers = Object.fromEntries(

    Object.entries(event.headers || {}).map(

      ([k,v]) => [k.toLowerCase(),v]

    )

  );

  let origin;

  try {

    origin = new URL(

      env.URL ||
      "https://bss1815promaxdmp.com"

    ).origin;

  } catch {

    return page(503, "URL platfòm envalid.");

  }

  if (headers.origin !== origin) {

    return page(403, "Orijin pa otorize.");

  }

  if (

    !String(headers["content-type"] || "")
      .startsWith("application/x-www-form-urlencoded")

  ) {

    return page(415, "Fòma pa sipòte.");

  }

  if (

    typeof event.body !== "string" ||

    event.body.length > 4096 ||

    event.isBase64Encoded

  ) {

    return page(400, "Fòm envalid.");

  }

  const data = new URLSearchParams(event.body);

  /* PRIVATE CODE VALIDATION */

  if (

    !timingSafeEqual(

      hash(data.get("code") || ""),

      hash(code)

    )

  ) {

    return page(403, "Aksè refize.");

  }

  /* PROJECT AND SCHOOL VALIDATION */

  const project = data.get("project") || "";

  const school = data.get("school") || "";

  if (

    !Object.hasOwn(PROJECTS, project) ||

    (

      project === "academy"

        ? !SCHOOLS.includes(school)

        : school !== ""

    )

  ) {

    return page(400, "Pwojè oswa lekòl envalid.");

  }

  /* CONNECT EXISTING CENTRAL ACCESS SYSTEM */

  try {

    const { issueAccess } = await import(
      "../lib/prof-avatar-access.js"
    );

    const result = await issueAccess({

      subject: "private-pilot",

      project,

      school,

      ttl: 300

    });

    const token =

      typeof result === "string"

        ? result

        : result?.token;

    if (

      typeof token !== "string" ||

      !token.includes(".")

    ) {

      throw Error("Invalid token");

    }

    /* TEMPORARY AUTHORIZED ACCESS */

    return page(

      200,

      `<p>

      Aksè tanporè: ${escape(PROJECTS[project])}

      ${school ? " — " + escape(school) : ""}.

      Valab pou 5 minit.

      </p>

      <textarea readonly aria-label="Token">${escape(token)}</textarea>

      <p>

      Kopye token an. Nan AI CENTER, chwazi menm
      pwojè a ak menm lekòl la, epi kole token an
      lè PROF AVATAR LIVE mande aksè.

      </p>`

    );

  } catch {

    return page(

      500,

      "Sistèm aksè a pa ka kreye token. Verifye prof-avatar-access.js ak konfigirasyon sèvè a."

    );

  }

};

/* =====================================================
   END — PROF AVATAR PRIVATE ACCESS
   BSS1815 PRO-MAX DMP
   ===================================================== */
