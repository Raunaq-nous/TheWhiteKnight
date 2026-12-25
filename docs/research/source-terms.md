# Which sources a paid product may use (checked 25 December 2026)

Not legal advice. "Page" means the source's own page was read; "summary" means only a search summary could be read, so check the page before relying on it.

| Source | For paying people | Why | Read |
|---|---|---|---|
| Apollo | off | API is for the customer's own business; use in a product needs an agreement | summary, apollo.io/terms/api |
| Remotive | off | jobs may not be shown to collect sign-ups | page, github.com/remotive-com/remote-jobs-api |
| Adzuna | off | revenue-earning use needs a licence | summary, developer.adzuna.com |
| Arbeitnow | off | commercial use by arrangement | page, arbeitnow.com/blog/job-board-api |
| Exa | off | showing results to customers not confirmed; read the terms or ask | not read |
| Workday | off | site terms bar automated reading; whether they cover these boards is unclear | summary |
| Hacker News | off | commercial use barred, second-hand quote | summary |
| Jina Reader | off | free use may be non-commercial | summary |
| FresherFlow, speedyapply, CCF deadlines | off | no licence seen | page |
| ML Contests, CTFtime | off | licence unclear; analysis and mobile apps only | page, summary |
| Himalayas, Jobicy | on | commercial use allowed, with the source named and the link to them | page |
| Remote OK, We Work Remotely | on | link back and name; paid use not mentioned | page, summary |
| Greenhouse, Ashby, Lever, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor, Rippling | on | public boards of employers; no rule against it was found, and no clear yes | mixed |
| Tivrin, InternScan, confs.tech | on | MIT | page |
| Indian institutes | on | public adverts; no policy found | page |
| OpenAlex (CC0), JOSS (CC BY), GitHub search, Open Source Design | on | with conditions; no selling of personal details | mixed |
| OpenRouter | on | own products are allowed; not reselling plain API access | page, openrouter.ai/terms |

The switch list is `lib/server/source-terms.ts`. After a written yes, add the name to SOURCES_CLEARED on the server (for example `SOURCES_CLEARED=exa,jina`) and keep the letter.
