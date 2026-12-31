# The site and its link proxy in one image. See docs/hosting.md.
# Built on the machine's own architecture whichever one the image is for, as the
# site comes out the same: Node crashes and hangs when it is run emulated.
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /caca
COPY package.json package-lock.json ./
COPY viewer/package.json viewer/
COPY site/package.json site/
COPY boards/package.json boards/
RUN npm ci --no-audit --no-fund --ignore-scripts
# The newest unc, whatever the lock file has. Asking npm which that is here has a
# build that would reuse this step run it again after a release.
ADD https://registry.npmjs.org/@arcaege/unc/latest /tmp/unc.json
RUN npm run latest
COPY boards boards
COPY viewer viewer
COPY site site
# The start page names the people who made it, asked of GitHub here. COMMIT has it
# asked again for each commit, and the token, if there is one, gets a surer answer.
ARG COMMIT
RUN --mount=type=secret,id=github_token GITHUB_TOKEN="$(cat /run/secrets/github_token 2>/dev/null)" npm run build

# The server uses nothing but Node itself, so nothing is installed here. Nothing is
# run either (no RUN), so other architectures need no emulator.
FROM node:22-alpine
WORKDIR /caca
ENV NODE_ENV=production PORT=8080
COPY LICENSE package.json ./
COPY server server
COPY --from=build /caca/site/dist site/dist
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO /dev/null "http://127.0.0.1:$PORT/health" || exit 1
CMD ["node", "server/server.js"]
