// GitHub, live: the pages core's github mapper reads, pulled read-only for one organisation on
// github.com. Built from GitHub's public OpenAPI description (github.com/github/rest-api-description,
// read 2026-12-10) with fictional fixtures. Run against a real org on github.com on 2026-12-10 with
// an owner's classic token (`cmd:gh auth token`): installations, deploy keys and SSO matched the API.
//
// Config: { "org": "contoso", "token": "cmd:gh auth token" }
// GitHub Enterprise Server: add "apiUrl": "https://ghe.example.com/api/v3". Parts the server
// doesn't offer (SSO credential authorizations are github.com only) go on with a note.
// Which token reads what (each part goes on with a note when the token can't):
//   app installations      an org owner's token (classic: admin:read), or an app with org Administration: read
//   fine-grained tokens    a GitHub App installation token only, with org "Personal access tokens": read
//   SSO authorizations     an org owner's token (read:org), on an org using SAML SSO
//   deploy keys            repo Administration: read (classic: repo) on each repository
// So the fullest pull is a GitHub App installation token, from a `cmd:` that prints one.
import { InventoryError, type InputFile } from "@nhi-toolkit/core";
import { optional, type HttpPolicy, type ReadOnlyClient } from "./http.ts";
import type { InstanceConfig, LiveSource } from "./live.ts";

const GITHUB_COM = "https://api.github.com";
const PER_PAGE = 100;
const MAX_PAGES = 1000;
const ORG = /^[A-Za-z0-9-]+$/;
const REPO = /^[A-Za-z0-9._-]+$/;

/** The REST base: api.github.com, or a GitHub Enterprise Server's https://<host>/api/v3. */
function api(config: InstanceConfig): { url: string; host: string } {
  if (config.apiUrl === undefined) return { url: GITHUB_COM, host: "api.github.com" };
  const u = typeof config.apiUrl === "string" && URL.canParse(config.apiUrl) ? new URL(config.apiUrl) : null;
  if (!u || u.protocol !== "https:" || u.search || u.hash || u.username || !/^\/api\/v3\/?$/.test(u.pathname)) {
    throw new InventoryError("github config: apiUrl is a GitHub Enterprise Server's https://<host>/api/v3");
  }
  return { url: `https://${u.host}/api/v3`, host: u.host };
}

function org(config: InstanceConfig): string {
  if (typeof config.org !== "string" || !ORG.test(config.org)) throw new InventoryError("github config: org (the organisation's login) is required");
  return config.org;
}

type Row = Record<string, unknown>;

/** Every page of a list, `page` by `page`; `pick` takes the rows out of a page. */
async function all(client: ReadOnlyClient, url: string, h: Record<string, string>, pick: (d: unknown) => unknown = (d) => d): Promise<Row[]> {
  const rows: Row[] = [];
  for (let page = 1; ; page++) {
    if (page > MAX_PAGES) throw new InventoryError(`github: more than ${MAX_PAGES} pages`);
    const got = pick(await client.get(`${url}${url.includes("?") ? "&" : "?"}per_page=${PER_PAGE}&page=${page}`, h));
    if (!Array.isArray(got)) throw new InventoryError("github: a list didn't answer with an array");
    rows.push(...(got as Row[]));
    if (got.length < PER_PAGE) return rows;
  }
}

const file = (name: string, doc: unknown): InputFile[] => (Array.isArray(doc) && doc.length === 0 ? [] : [{ name, content: JSON.stringify(doc) }]);
const without = (r: Row, ...keys: string[]) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k)));

export const githubLive: LiveSource = {
  policy(config): HttpPolicy {
    org(config);
    if (config.token === undefined) throw new InventoryError("github config: token (e.g. \"cmd:gh auth token\") is required");
    // Actions secrets and variables (names, and variables' values) are never asked for.
    return { hosts: [api(config).host], readPosts: [], denyPaths: [/\/(secrets|variables)(\/|$)/i, /\/access_tokens$/i] };
  },

  async pull(client, config, secret, warn) {
    const o = org(config);
    const h = { authorization: `Bearer ${await secret(String(config.token))}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" };
    const API = api(config).url;
    const base = `${API}/orgs/${o}`;
    const me = (await client.get(base, h)) as Row;
    const out: InputFile[] = file("org.json", { login: me.login, id: me.id, type: me.type });
    // ponytail: a secondary rate limit answers 403, which reads here as "can't" and skips the part with a note; retry on Retry-After if a real org hits it.
    out.push(...await optional(warn, "GitHub", "app installations", "an org owner's token or org Administration: read", async () =>
      file("installations-1.json", { installations: await all(client, `${base}/installations`, h, (d) => (d as Row)?.installations) })));
    out.push(...await optional(warn, "GitHub", "fine-grained tokens", "a GitHub App installation token with org Personal access tokens: read", async () => {
      const pats = await all(client, `${base}/personal-access-tokens`, h);
      const pages = file("personal-access-tokens-1.json", pats);
      // A token with selected repositories: which ones (only their names are kept).
      for (const t of pats.filter((p) => p.repository_selection === "subset")) {
        if (!/^\d+$/.test(String(t.id))) throw new InventoryError("github: a token id that isn't one");
        const repos = (await all(client, `${base}/personal-access-tokens/${String(t.id)}/repositories`, h)).map((r) => ({ name: r.name, full_name: r.full_name }));
        pages.push(...file(`pat-repositories-${String(t.id)}.json`, repos));
      }
      return pages;
    }));
    out.push(...await optional(warn, "GitHub", "SSO credential authorizations", "an org owner's token on an org using SAML SSO", async () =>
      // The last eight characters of each token never leave the pull.
      file("credential-authorizations-1.json", (await all(client, `${base}/credential-authorizations`, h)).map((c) => without(c, "token_last_eight")))));
    out.push(...await optional(warn, "GitHub", "deploy keys", "repo Administration: read", async () => {
      const keys: InputFile[] = [];
      const repos = await all(client, `${base}/repos?type=all`, h);
      // Which repositories are archived, so a key that outlived its repository says so.
      keys.push(...file("repositories.json", repos.map((r) => ({ name: r.name, full_name: r.full_name, archived: r.archived === true }))));
      for (const r of repos) {
        const repo = String(r.name);
        if (!REPO.test(repo)) throw new InventoryError("github: a repository name that isn't one");
        // The public key text isn't needed, so it isn't kept.
        keys.push(...file(`deploy-keys-${repo}.json`, (await all(client, `${API}/repos/${o}/${repo}/keys`, h)).map((k) => without(k, "key"))));
      }
      return keys;
    }));
    return out;
  },
};
