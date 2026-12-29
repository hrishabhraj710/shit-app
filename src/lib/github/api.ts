export interface GitHubTokenResponse {
  access_token?: string;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

export async function exchangeCodeForToken(params: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}): Promise<GitHubTokenResponse> {
  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'shit-app' },
    body: JSON.stringify({
      client_id: params.clientId,
      client_secret: params.clientSecret,
      code: params.code,
      redirect_uri: params.redirectUri,
    }),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as GitHubTokenResponse;
  if (!res.ok) {
    return { error: data.error || 'github_oauth_failed', error_description: data.error_description || `GitHub token exchange failed (${res.status})` };
  }
  return data;
}

export async function fetchGitHubViewer(token: string): Promise<{ login: string; avatar_url?: string } | null> {
  const res = await fetch('https://api.github.com/user', {
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'shit-app', 'X-GitHub-Api-Version': '2022-11-28' },
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as { login?: string; avatar_url?: string } | null;
  if (!data?.login) return null;
  return { login: data.login, avatar_url: data.avatar_url };
}

export async function revokeGitHubToken(token: string): Promise<void> {
  const clientId = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  if (!clientId || !clientSecret) return;
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  // Best-effort revoke; ignore failures (token may already be invalid).
  await fetch(`https://api.github.com/applications/${encodeURIComponent(clientId)}/token`, {
    method: 'DELETE',
    headers: { Accept: 'application/vnd.github+json', Authorization: `Basic ${basic}`, 'User-Agent': 'shit-app', 'Content-Type': 'application/json' },
    body: JSON.stringify({ access_token: token }),
  }).catch(() => undefined);
}

export async function listViewerRepos(token: string, page = 1, perPage = 50): Promise<Array<{ id: number; name: string; full_name: string; owner: { login: string }; private: boolean; default_branch?: string; html_url?: string; description?: string | null; updated_at?: string; pushed_at?: string }>> {
  const url = new URL('https://api.github.com/user/repos');
  url.searchParams.set('per_page', String(Math.min(100, Math.max(1, perPage))));
  url.searchParams.set('page', String(page));
  url.searchParams.set('sort', 'updated');
  // Only list public repositories: classic OAuth with read:user cannot read private repos,
  // and SH!T never ingests private repositories via classic OAuth tokens.
  url.searchParams.set('visibility', 'public');
  url.searchParams.set('affiliation', 'owner,collaborator,organization_member');
  const res = await fetch(url.toString(), {
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'shit-app', 'X-GitHub-Api-Version': '2022-11-28' },
    cache: 'no-store',
  });
  if (res.status === 401 || res.status === 403) {
    const err = new Error(`GitHub repo listing unauthorized (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  if (!res.ok) throw new Error(`GitHub repo listing failed (${res.status})`);
  const data = (await res.json().catch(() => [])) as Array<{ id: number; name: string; full_name: string; owner: { login: string }; private: boolean; default_branch?: string; html_url?: string; description?: string | null; updated_at?: string; pushed_at?: string }>;
  return Array.isArray(data) ? data : [];
}

export async function fetchRepoMeta(token: string, owner: string, repo: string): Promise<{ id: number; name: string; full_name: string; private: boolean; default_branch: string; owner: { login: string }; html_url?: string; description?: string | null; updated_at?: string; pushed_at?: string }> {
  const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'shit-app', 'X-GitHub-Api-Version': '2022-11-28' },
    cache: 'no-store',
  });
  if (!res.ok) {
    const err = new Error(`GitHub repo metadata failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return (await res.json()) as { id: number; name: string; full_name: string; private: boolean; default_branch: string; owner: { login: string }; html_url?: string; description?: string | null; updated_at?: string; pushed_at?: string };
}

export async function fetchRepoTree(
  token: string,
  owner: string,
  repo: string,
  sha: string
): Promise<{ tree: Array<{ path: string; type: string; size?: number; sha?: string }>; truncated: boolean }> {
  const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(sha)}?recursive=1`, {
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'shit-app', 'X-GitHub-Api-Version': '2022-11-28' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`GitHub tree fetch failed (${res.status})`);
  const data = (await res.json().catch(() => ({}))) as {
    tree?: Array<{ path: string; type: string; size?: number; sha?: string }>;
    truncated?: boolean;
  };
  return { tree: Array.isArray(data.tree) ? data.tree : [], truncated: Boolean(data.truncated) };
}

export async function fetchRepoFileText(token: string, owner: string, repo: string, path: string, ref: string): Promise<string | null> {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/vnd.github.raw+json', Authorization: `Bearer ${token}`, 'User-Agent': 'shit-app', 'X-GitHub-Api-Version': '2022-11-28' },
    cache: 'no-store',
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub file fetch failed (${res.status}) for ${path}`);
  const text = await res.text();
  // Guard against binary-ish payloads.
  if (text.includes('\u0000')) return null;
  return text;
}


export async function fetchRepoCommitSha(token: string, owner: string, repo: string, ref: string): Promise<string> {
  const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(ref)}`, {
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'shit-app', 'X-GitHub-Api-Version': '2022-11-28' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`GitHub commit lookup failed (${res.status})`);
  const data = (await res.json().catch(() => ({}))) as { sha?: string };
  if (!data.sha) throw new Error('GitHub commit SHA missing');
  return data.sha;
}
