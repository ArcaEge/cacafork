# Working on caca

caca previews CAD files in the browser. [unc](https://github.com/ArcaEge/unc) reads the files; this draws them. The site is static, with an optional small server that also fetches links browsers can't.

## Where things are

- `viewer/`: the viewer, published as `@arcaege/caca` and used by atlantis too. Plain ES modules with no build step but for `boards/`, so a page can serve them as they are
- `boards/`: reads circuit boards, mostly code borrowed from Hack Club's fart (`boards/NOTICES.md`). `npm run boards` builds it into `viewer/src/boards/reader.js`, which is not committed
- `site/`: the site, built with Vite
- `server/`: serves the built site and the link proxy
- `test/`: Node tests, and `test/browser/` for the ones that need a browser

## Commands

```sh
npm install
npm run dev             # the site, without the proxy
npm run boards          # the board reader; dev, build and test do it too
npm run build           # -> site/dist
npm start               # the built site with the proxy
npm test
npm run test:browser    # needs `npx playwright install chromium` and a build; the media tests also try Firefox and Chrome if they are there
node test/hosts.js      # opens real repos on real git sites; or run Hosts in the Actions tab
```

GitHub only builds what is pushed and runs no tests, so run them before every push.

Commits have Arca as author and committer (`git log --author=Arca -1` shows the name and address to use), and Claude as co-author, with a `Co-Authored-By` line at the end of the message.

## Rules

- **The viewer knows nothing about its page.** It works inside the element it is given, takes words and icons as options and colours as CSS variables, and never fetches anything itself, but for 3Dconnexion's driver on the same computer, and that only where the browser won't ask about it, or is Chromium on a Mac.
- **What `viewer/src/index.js` exports is used by atlantis**, which takes the newest version at each build. Don't change or remove an option without a new major version.
- **Icons and markup are fixed text.** Anything from a file goes in with `textContent`.
- **The proxy fetches what strangers ask for.** Read `docs/proxy.md` before touching it, and keep a test for every case it refuses.
- Never add real CAD files, or anything from one, to the repo. Tests make their own. The bracket in the README's pictures is made up too, by `test/pictures/bracket.py`.
- Update the page in `docs/` that describes what you changed, in the same commit.

## Style

Four spaces, single quotes, semicolons. Comments are full sentences saying why. Text people see is short, in sentence case, and says what to do next.
