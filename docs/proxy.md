# The link proxy

Browsers stop a page from reading another site's files unless that site allows it, and many don't. So caca asks the site itself first, and if that fails, asks its own server for `GET /proxy?url=…`. Git repos on such a site are listed and read the same way, one request at a time, waiting when the limits below are reached.

It is only for that. It fetches whatever address a stranger types, from inside your network, so what it refuses matters more than what it does. `test/proxy.test.js` has a case for each of these; add one with anything you change.

**It only reaches the public internet.** `addresses.js` lists what is refused: this machine, private networks, link-local addresses (which include the clouds' metadata service), and IPv6 forms with an IPv4 address inside. A name is looked up once, every address it has must be public, and the connection goes to exactly those, so a name can't change its answer in between. The address actually connected to is checked again. Each redirect goes through all of this from the start.

**It only fetches files.** `http` and `https`, ports 80 and 443, `GET`, no user names or passwords. Web pages are refused.

**It only serves its own site.** A browser says which site is asking in `Sec-Fetch-Site`, which pages can't change. Something that isn't a browser can claim anything, which is what the limits are for.

**It has limits.**

| | |
| --- | --- |
| Size | 500 MB, or `PROXY_MAX_MB` |
| Time | 15 minutes in all, 20 seconds with nothing arriving |
| Redirects | 5 |
| For each visitor | 30 links a minute, 4 at once |
| For everyone | 32 at once |

**It passes nothing on.** No cookies, sign-ins or addresses go to the site (so a file that needs a sign-in, such as one uploaded to atlantis, has to be downloaded and dropped in), and only the file, its size and its name come back.

**What it sends can't run.** The file arrives as a plain download with a policy that turns off scripts, so opening a `/proxy` address in a tab can't run anything as this site.

Nothing is stored or logged.
