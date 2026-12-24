# Career Operating System

One place to find a job that fits, prepare for it, and see how near you are to an offer.

## How it looks, and why

Every screen is one climbing wall. Each job you save is a hold on it.

| You see | It means |
| --- | --- |
| Colour | How far you have got: white found, yellow looked at, blue applied, pink interview, green offer, grey they said no |
| Size | How well the job fits you |
| Height | How near you are to an offer |

There are four places. **The wall** shows every job and what needs you now. **Find jobs** adds one posting, searches many, or picks
companies. **People** keeps who can help. **You** holds what you have done, what to learn and the settings. Drafts wait in the inbox
until you press send.

- Design file: [Career Operating System in Figma](https://www.figma.com/design/mEjfaIMvgUX5X9UT0fZZSN). The holds, objects, walls and people were made there; the cut-outs are in `public/wall/`.
- Styles: `app/globals.css`. Shared parts: `app/components.tsx`. The wall itself: `app/wall.tsx`.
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
