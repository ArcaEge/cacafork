# Hosting

## Docker

```sh
docker run -d -p 8080:8080 ghcr.io/hackclub/caca:latest
```

The image has the site, the [link proxy](proxy.md) and the [price lookup](prices.md), for `amd64` and `arm64`. `docker-compose.yml` runs it locked down: it writes nothing and needs no rights.

| Tag | |
| --- | --- |
| `latest` | the newest `main` |
| `sha-abc1234` | one commit |
| `0.1.0` | one version |

| Setting | |
| --- | --- |
| `PORT` | 8080 |
| `PROXY` | `off` serves the site without the proxy |
| `LCSC` | `off` looks up no [prices at LCSC](prices.md) |
| `PROXY_MAX_MB` | the biggest file the proxy fetches, 500. Files go through as they come, so a bigger limit takes no more memory |
| `TRUST_PROXY` | how many reverse proxies stand in front, 0 |

**Behind a reverse proxy, set `TRUST_PROXY`** (1 for just nginx, Caddy or Traefik). It is how the server tells visitors apart. Left at 0, everyone shares one visitor's limits. Set too high, visitors can make up who they are.

The container needs to reach the internet for the proxy and the prices. If your network lets it reach other machines of yours, the proxy refuses their private addresses, but a firewall rule as well does no harm.

`GET /health` answers `ok`.

## As static files

Every [release](https://github.com/ArcaEge/caca/releases) has the built site as `caca-site.zip`. Unpack it on any static host, in any folder. For the newest `main`, take `caca-site` from its [Build run](https://github.com/ArcaEge/caca/actions/workflows/build.yml), or build it yourself, into `site/dist`:

```sh
npm install
npm run build
```

The build asks GitHub who has contributed, for the start page. Set `GITHUB_TOKEN` if it gets no answer; without one the page leaves the names out.

Nothing else is needed: no special headers, no rewrites. Links from sites that keep other pages out can't be opened there, and the page says to download the file instead. Repos on GitHub, GitLab, Bitbucket and Codeberg open without the proxy. [LCSC's prices](prices.md) can't be looked up, and a parts list says so.

### GitHub Pages

In the repo's settings, under Pages, set the source to GitHub Actions. From then on every push to `main` puts the site there. Until then that step is skipped.
