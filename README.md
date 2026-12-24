# Yearless

Experience is not years. It is what you have faced, and what you still know because of it.

One place to run a whole career: what you have done, what to learn next, the work that fits, and the people who can help.

## How it looks, and why

A career is a climb. In **Jobs**, each job you save is a hold on a wall.

| You see | It means |
| --- | --- |
| Colour | How far you have got: white found, yellow looked at, blue applied, coral interview, green offer, grey they said no |
| Size | How well the job fits you |
| Height | How near you are to an offer |

There are six places.

| Place | What it does |
| --- | --- |
| **Today** | Where you are heading, and four moves: one at work, one to remember, one moment to try, one person to write to |
| **Play** | Career moments to practise. Choose, then see this week and three years on. Your range counts the kinds of moment you have met, never the years |
| **Learn** | A book written for you. Each line fades as you forget it, and it asks you just before it is gone |
| **Jobs** | The wall, the list, one posting or many, and the companies you like |
| **People** | Who can help, and when you last wrote |
| **You** | What you have done, your wins, what you want, and the settings |

Drafts wait in the inbox until you press send.

Day is nearly white and night is black. Orange marks the thing to do now, and nothing else on a page of work. The logo is
a Y and a fork in the road: the lit arm is the way you choose. The name lives in `lib/brand.ts`.

### How the book works

`app/api/learn` writes a chapter from the reader's own profile. With an Exa key it reads a few pages first, and keeps a quote only when
those exact words are on the page. Without one, each line says it was not checked. `lib/memory.ts` works out what you still know.

### Inviting someone

In Settings, the owner types a first name and gets a link to `/welcome`, a page made for that person with things to try. Each code works
once. Invited people cannot open the owner's files in `persona/`.

- Design file: [The design file in Figma](https://www.figma.com/design/mEjfaIMvgUX5X9UT0fZZSN). The holds, objects, walls and people were made there; the cut-outs are in `public/wall/`.
- Styles: `app/globals.css`. Shared parts: `app/components.tsx`. The wall itself: `app/jobs/wall.tsx`.
- Typefaces: Gabarito for headings, Geist for everything else.

## Run it

```bash
npm install
npm run dev
```

It needs `SESSION_SECRET` in the environment. See `DEPLOYMENT.md` for the rest.

## A copy anyone can try

`node demo/build.mjs <output folder>` makes a copy of the app that needs no server and no sign-in. It holds an invented person and
invented companies (`demo/sample.js`), and nothing is sent anywhere. It stops if the owner's own email or phone is found in the result.

## Earlier versions

`studio/` holds an earlier plain-files prototype called Next Move, with invented people and jobs. Older screens of the app are on the `classic-ui` branch.
