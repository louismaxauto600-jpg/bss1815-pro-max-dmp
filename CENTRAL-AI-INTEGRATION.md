# Central AI integration

Every project uses one API: `POST /.netlify/functions/central-ai` on `https://bss1815pro-maxdmp.com`.
No external project needs an AI, voice or avatar key.

## Embed (recommended, no CORS setup)

```html
<iframe title="BSS1815 AI" loading="lazy" referrerpolicy="no-referrer"
  src="https://bss1815pro-maxdmp.com/ai-center?project=PROJECT&amp;school=SCHOOL&amp;lang=fr&amp;embed=1"
  style="width:100%;height:530px;border:1px solid #ff7900;border-radius:15px;background:#000"></iframe>
```

`lang` is `ht`, `fr` or `en`.

| Project | URL parameters | Role |
| --- | --- | --- |
| BSS Community | `project=bss1815` | Customer service |
| PRO-MAX FM | `project=pro-max-fm` | Customer service |
| Maximax | `project=maximax` | Customer service |
| Léogâne Info | `project=leogane-info` | Customer service |
| DDN | `project=ddn` | Customer service |
| Beat Lab | `project=beat-lab` | Customer service; professor when the Professor tool is chosen |
| Académie | `project=academy&school=General%20Academy` | Professor |
| Real Estate | `project=academy&school=Real%20Estate%20School` | Professor |
| Insurance | `project=academy&school=Insurance%20School` | Professor |
| Technology | `project=academy&school=School%20of%20Technology` | Professor |
| Journalism | `project=academy&school=Journalism%20School` | Professor |
| AI School | `project=academy&school=Beat%20Maker%20AI%20School` | Professor |

Short links also work: `project=real-estate`, `insurance`, `technology`, `journalism`, `ai-school`.
This embed shows the AI Center with Prof Avatar for the chosen project.

## Customer Service embed (text only)

Customer Service has no video, voice or avatar. Projects that need it use:

```html
<iframe title="BSS1815 Customer Service" loading="lazy" referrerpolicy="no-referrer"
  src="https://bss1815pro-maxdmp.com/customer-service?embed=1&amp;lang=fr"
  style="width:100%;height:760px;border:1px solid #ff7900;border-radius:15px;background:#000"></iframe>
```

## Direct API

A site calling the API from its own page must have its exact origin in the central project's
`AI_ALLOWED_ORIGINS` variable (comma separated). Then:

```json
{ "message": "…", "project": "academy", "school": "Journalism School",
  "language": "fr", "role": "professor", "mode": "tutor", "provider": "professor" }
```

`role` is `professor` or `customer-service`. Success returns `success: true`, `answer` and the
`provider` that really answered. Failures return `success: false` and a fixed `error` code.

## Voice (Prof Avatar only)

Listening requires a signed-in BSS account with a verified email. Browsers may block that sign-in
inside an iframe on another domain; text still works.

## LiveAvatar (prepared, off)

It stays off until all of these are decided and set by the owner on the central project:

- `LIVEAVATAR_API_KEY`: a key from app.liveavatar.com. An ordinary HeyGen key does not work.
- `LIVEAVATAR_AVATAR_ID`, or `PROF_AVATAR_IDS` as JSON, e.g. `{"academy":"…","academy:journalism school":"…"}`.
- `PROF_AVATAR_LIVE_ENABLED=true`
- An access policy. Today the server accepts only signed temporary pilot access.
- `PROF_AVATAR_PAID_ENABLED=true` for paid sessions. Without it, only one-minute sandbox sessions run,
  and they show LiveAvatar's public test avatar, not Prof Avatar.
