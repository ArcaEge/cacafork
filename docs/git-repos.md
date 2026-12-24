# Git repos

Paste a repo's address and caca lists its files. It asks the site for the list, not for the repo, so a big repo opens as fast as a small one, and a file is downloaded when it is opened. Only its Markdown files are downloaded ahead, up to 30, to find links to Onshape designs. The one design a repo is for opens by itself. A repo of several shows its readme.

## Addresses

All of these are the same repo:

```
https://github.com/ArcaEge/caca
https://github.com/ArcaEge/caca.git
github.com/ArcaEge/caca
git@github.com:ArcaEge/caca.git
ssh://git@github.com/ArcaEge/caca.git
```

The address of a branch, tag, commit or folder opens that. One of a single file opens the file, which `links.js` does.

`repos.js` knows a site by its name, by what its addresses look like (`/-/tree/` is GitLab, `/src/branch/` is Gitea or Forgejo), or by the `.git`. Anything else with an address like a repo's is tried as a file first. If that gives a web page, caca asks the site whether it is Gitea, Forgejo or GitLab.

## Sites

| | How it is listed | |
| --- | --- | --- |
| GitHub | in one answer, up to 100,000 files | 60 repos an hour for one network. After that caca gets the repo's zip through the [proxy](proxy.md) |
| GitLab, gitlab.com or your own | 100 files at a time | gives no sizes, so the list shows none |
| Gitea and Forgejo, such as Codeberg | 1000 files at a time | codeberg.org and gitea.com let other pages in. Most that people run themselves don't, so they need the proxy |
| Bitbucket | 100 files at a time | |

Where files come some at a time, the list stops at about 10,000. The address of a folder lists the rest.

`node test/hosts.js` opens a real repo on each, and so does Hosts in the Actions tab.

## What to know

- **Private repos** can't be opened. caca has no way to sign in, and doesn't want your password. Download the repo as a zip and drop that in
- **Git LFS**: a repo holds a note in place of a big file. caca follows it to the file
- **Submodules** are left out, and the line at the top says how many. Links between files are left out too
- **Zips in a repo** are folders in the list. Small ones, 10 MB together, are downloaded as the repo opens, and any other when you click it
